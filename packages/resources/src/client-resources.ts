/**
 * ClientResources — the Client's half of the Resources plane, which a `NebulaClient` composes as a
 * node composes `Resources`.
 *
 * It holds what a Client does with resources: the `resources` and `orgTree` APIs an app calls, the
 * store the conflict-outcome engine writes through, and the state behind the host's pushes. The
 * pushes themselves arrive at `@mesh()`-decorated methods on `NebulaClient`, which forward here, so
 * nothing on this object is reachable from the wire.
 *
 * It talks through its Client: every call goes out on the Client's `lmz`, every result handler is
 * a continuation rooted at the Client, and the Client hands it each connection state
 * ({@link ClientResources.onConnectionStateChange}) and its stop ({@link ClientResources.onStopped}).
 * The session itself (the token, the active scope, logout, impersonation, profiles) is `MeshClient`'s.
 */

import { debug } from '@lumenize/debug';
import { hasDominionOver } from '@lumenize/mesh/client';
import type { ClientContinuation, ConnectionState } from '@lumenize/mesh/client';
import type { AuthClaims } from '@lumenize/mesh/client';
import { isOntologyStaleError, NodeNotFoundError, OutOfSyncError, PermissionDeniedError, TransactionRefusedError } from './errors';
import { InvalidArgumentError, createQuotaExceededError, createTimeoutError, DEFAULT_CALLASYNC_TIMEOUT_MS } from '@lumenize/mesh/client';
import type { OntologyStaleError } from './errors';
import { decideStale } from './stale-decision';
import { guardFor, readReloadGuard, writeReloadGuard } from './reload-guard';
import type { StaleAction } from './stale-decision';
import {
  createConflictOutcomeEngine,
  type ConflictOutcomeEngine,
  type CreatedMeta,
  type EngineOp,
  type RefusedResource,
  type ResourceHandler,
  type ServerBatchResponse,
  type ServerCopy,
  type ServerResourceResult,
  type Snapshot as EngineSnapshot,
  type TransactionOutcome,
  type TransactionResourceResolution,
  type WriteRefusedEnd,
} from './frontend/conflict-outcome';
import type { ConflictResolverVerdict } from './frontend/text-merge';
import type { QueueSubmission } from './frontend/debounce';
import type { OperationDescriptor as WireOp, TransactionError, TransactionResult, Snapshot } from './snapshots';
import type { PushMessage, QueryDescriptor, QueryPage, QueryReadResult, ListCall, ReadCall, SubscriberEntry, SubscriberRosterPayload, SyncPage, SyncRequest, SyncResourceEntry, SyncSubscription } from './query-hash';
import { canonicalQueryHash, LARGE_QUERY_BYTES, READ_MEMBERS, storedFormOf, storedHashOf, SYNC_SUBSCRIPTIONS_MAX } from './query-hash';
import { writerNote, writerPathIn } from './query/writer-note';
import { QueryError } from './query/errors';
import { applyMergePatch, postprocess, preprocess, stringify } from '@lumenize/structured-clone';
import type { JsonValue, MergePatch } from '@lumenize/structured-clone';
import { buildOrgTreeView, getEffectivePermission, nodeOf, ORG_TREE_QUERY, resolvePermission } from './org-ops';
import type { OrgNodes, OrgNodeValue, PermissionTier, NodeGrant, EnsureNodeResult } from './org-ops';
import type { FileTicketsAnswer, FileTicketsRequest, NodeInvitee, NodeInviteAck, ResourcesRequests } from './resources';
import { ClientFiles } from './client-files';
// Type-only: the Client this composes into, whose forwarders every result handler is rooted at.
import type { NebulaClient } from './nebula-client';
import { resourceKey, resourceKeyOf } from './resource-key';
import type { MeshNodeAddress, MeshNodeTarget, MeshNodeTier, ResourceKey } from './resource-key';

const log = debug('lumenize.nebula-client');

export type { MeshNodeAddress, MeshNodeTarget, MeshNodeTier, ResourceKey };
/** The Client's own mesh node, the one hosting its connection, whose address the connection gives. */
const OWN = Symbol('the Client\'s own mesh node');
type MeshNodeRef = MeshNodeAddress | typeof OWN;

/**
 * What a call waiting for the Client's own binding rejects with when the Client is disconnected
 * first: the `AbortError` Mesh rejects a call it had queued with, in Mesh's own words.
 */
function disconnectedBeforeAccept(): Error {
  const error = new Error('MeshClient disconnected before the callAsync result arrived');
  error.name = 'AbortError';
  return error;
}

/** A promise settled from outside, with a handler attached so a rejection nobody waits on is not unhandled. */
function newWait<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (err: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/**
 * `wait` under the bound a `callAsync` has, for a call that waits before it can be sent: it
 * rejects with `TimeoutError` after `timeoutMs`, Mesh's default when absent, and with the signal's
 * reason on an abort. `0` or `Infinity` waits without a bound. It resolves with the value and the
 * time left, which the call then passes on, so the wait and the call share one bound.
 */
function boundedWait<T>(wait: Promise<T>, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<{ value: T; timeoutMs: number }> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_CALLASYNC_TIMEOUT_MS;
  const bounded = timeoutMs > 0 && Number.isFinite(timeoutMs);
  const signal = options?.signal;
  if (signal?.aborted) {
    // The wait is left with nobody listening, and its own rejection must not go unhandled.
    wait.catch(() => {});
    return Promise.reject(signal.reason);
  }
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    let waiting = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = (): void => { if (stop()) reject(signal!.reason); };
    // Whichever of the three comes first ends the wait, and the other two then do nothing.
    const stop = (): boolean => {
      if (!waiting) return false;
      waiting = false;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      return true;
    };
    if (bounded) timer = setTimeout(() => { if (stop()) reject(createTimeoutError(`No answer within ${timeoutMs} ms`)); }, timeoutMs);
    // As `AbortSignal.timeout` does in `callAsync`, the timer holds no Node process open.
    (timer as { unref?: () => void } | undefined)?.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
    wait.then(
      (value) => { if (stop()) resolve({ value, timeoutMs: bounded ? Math.max(1, timeoutMs - (Date.now() - startedAt)) : timeoutMs }); },
      (err) => { if (stop()) reject(err); },
    );
  });
}

// The conflict-outcome engine (`./frontend/conflict-outcome`) owns the resolution vocabulary.
// ClientResources instantiates it, injects a store adapter (the factory swaps in a Vue-reactive
// one), and re-exports its types as the public surface. api-reference.md is the contract.
export type { TransactionOutcome, TransactionResourceResolution, ResourceHandler, ConflictResolverVerdict };

/**
 * The surface every node that hosts this client's Resources serves, whatever its class: a Star, a
 * Galaxy or a Universe answers `resources` the same way through its one `@mesh()`-decorated getter.
 */
interface ResourcesHostNode {
  readonly resources: ResourcesRequests;
}
/**
 * Public operation descriptor (the engine op shape): `typeName` on every op;
 * `ifUnchangedSince` optional (auto-derived from the local store when omitted — the
 * subset still required by the server is supplied at submit time). The *wire*
 * op (`./resources`) omits `typeName` on every op but a create — the server reads it
 * from the current snapshot — so `#buildMeshOps` strips it on the way out.
 */
export type OperationDescriptor = EngineOp;

/**
 * A `using`-compatible subscription handle returned by
 * {@link NebulaClient.resources.subscribe}. `snapshot` resolves once the first server answer for
 * `(rt, rid)` has joined a step and that step is applied, with the copy it left, which can be a
 * later version than the answer (later updates write through to bound state but do not re-resolve it).
 * `[Symbol.dispose]()` is per-handle (idempotent); the server-side subscription releases when the
 * **last** handle for `(rt, rid)` disposes (refcounted — mirrors the factory's auto-subscribe).
 * api-reference § client.resources.subscribe is the contract.
 *
 * **A subscriber who cannot read the resource is refused** (ADR-026). Its `snapshot` rejects with
 * `PermissionDeniedError` naming the node, which is what a page needs to offer to ask for access
 * (ADR-008). A subscription that loses `read` after it was made ends: `readError` holds the same Error,
 * `onChange` fires once, and a later grant does not bring it back. The page subscribes again.
 */
export interface ResourceSubscription extends Disposable {
  /** The first answer: the snapshot; `null` for an id nothing holds yet, whose create is then
   *  pushed; or `null` from `createAndSubscribe` disposed before its create landed. Rejects for a
   *  refused subscribe: a resource this subscriber cannot read, or a wrong type. */
  readonly snapshot: Promise<Snapshot | null>;
  /** The `PermissionDeniedError` that ended the subscription, once it has; absent while it is alive. */
  readonly readError?: Error;
  /** Register a callback fired once, when the subscription ends for losing `read`. */
  onChange(cb: () => void): void;
}

/** The host's answer to a resource subscriber who cannot read it: the node, and nothing from the
 *  snapshot. The Client turns it into a `PermissionDeniedError`. */
export interface ResourceDenied {
  deniedNodes: string[];
}

function isResourceDenied(result: unknown): result is ResourceDenied {
  return typeof result === 'object' && result !== null && !(result instanceof Error)
    && Array.isArray((result as { deniedNodes?: unknown }).deniedNodes) && !('meta' in result);
}

/**
 * One resource's entry in the reactive store, at `store.resources[typeName][resourceId]`, written by
 * the subscription that holds it. For a resource its person cannot read, the entry holds the
 * `PermissionDeniedError` as `readError`, naming the node, and no `value` or `meta`: it keeps nothing
 * they cannot read, and with no `meta.validFrom` a `v-model` write to it submits nothing.
 */
export interface ResourceStoreEntry {
  /** The resource's value; absent for a resource its person cannot read. */
  value?: unknown;
  /** The snapshot's metadata; absent for a resource its person cannot read, so `meta.validFrom` is too. */
  meta?: Snapshot['meta'];
  /** The `PermissionDeniedError` naming the node its person cannot read the resource under. */
  readError?: Error;
}

/** The Error a subscription the host denied ends with: the tier `read`, at the node it named. */
function deniedError(deniedNodes: string[]): PermissionDeniedError {
  return new PermissionDeniedError('read', deniedNodes[0] ?? '');
}

/**
 * A `using`-compatible query-subscription handle returned by each subscribe call, such as
 * {@link NebulaClient.resources.subscribeCurrent}. The tab holds the whole result: each result's
 * snapshot fills its entry at `store.resources.<typeName>[id]`, the entry every other read of a
 * resource uses, and the handle holds the ids. A commit that touches the result arrives in the
 * batch its message starts. `[Symbol.dispose]()` is per-handle; the query leaves the list when the
 * LAST handle releases.
 */
export interface QuerySubscription extends Disposable {
  /** Resolves once the whole result is held. Rejects for a query the host refuses, and with
   *  `PermissionDeniedError` naming the query's node for a person who cannot read it. */
  readonly ready: Promise<void>;
  /** The ids of every result, in no order, once the whole result is held: `undefined` before the
   *  answer and whenever `readError` is set, and `[]` for no results. A page sorts its own copy. */
  readonly resourceIds: string[] | undefined;
  /** The Error the host refused the query with, a `PermissionDeniedError` when its person may not
   *  read the query's node, or the one that ended the subscription once they lost `read` there;
   *  absent while it is alive. A later grant does not bring it back. */
  readonly readError?: Error;
  /** Register a callback fired on every change to the result, and once when it ends. */
  onChange(cb: () => void): void;
}

/**
 * A `using`-compatible handle for a query's roster: who is subscribed to the query's data right
 * now, without subscribing to the data. A roster is read only here, as a live query's result is
 * read from its own handle. `ready` resolves on the first roster and rejects if the query is
 * refused. `[Symbol.dispose]()` releases `unsubscribeCurrentSubscribers` on the last handle
 * (refcounted).
 */
export interface SubscriberListSubscription extends Disposable {
  readonly ready: Promise<void>;
  /** Everyone subscribed to the query's data, one entry a person, kept current as people join and leave. */
  readonly subscribers: SubscriberEntry[];
  /** Called on every change to `subscribers`. */
  onChange(cb: () => void): void;
}

/** Internal per-watcher state, keyed by canonical `queryHash` (refcounted across handles). */
interface QuerySubscriberEntry {
  query: QueryDescriptor;
  subscribers: SubscriberEntry[];
  listeners: Set<() => void>;
  refcount: number;
  ready: { promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void; settled: boolean };
}

/** The hash of the tree's query, the key of the entry a tab holds the tree under. */
const TREE_HASH = storedHashOf('current', ORG_TREE_QUERY);

/** A query's `ready` before any read has settled it. */
function pendingReady(): QueryEntry['ready'] {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject, settled: false };
}

interface QueryEntry {
  /** The call that opened it, which writes its clause into {@link query} on the host. */
  call: ListCall;
  /** The query as its caller gave it. Its hash is of the query as the call stores it. */
  query: QueryDescriptor;
  queryHash: string;
  resourceIds: Set<string>;
  /** The `PermissionDeniedError` the subscription ended with; set only once the entry has left
   *  {@link ClientResources}'s map of live queries. */
  readError?: Error;
  /** True once a batch's step brought its whole result; until then each batch reads it whole, and
   *  the handles' `resourceIds` reads `undefined`. */
  answered?: boolean;
  refcount: number;
  ready: { promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void; settled: boolean };
  /** What the last batch that read it whole was refused with, until a `ready` handed out after it resolves. */
  refusal?: unknown;
  listeners: Set<() => void>;
}

/** What a batch owes the callers that asked for it, which a batch that replaces it inherits. */
interface BatchOwed {
  /** The id of each refused resource the batch reads once. */
  readOnce: Set<string>;
  /** Resolves with each read-once member's answer, by its id, once the batch's step is applied, and
   *  rejects with why it could not be. */
  done: { promise: Promise<Map<string, Snapshot | ResourceDenied | null>>; resolve: (value: Map<string, Snapshot | ResourceDenied | null>) => void; reject: (err: unknown) => void };
}

function newOwed(): BatchOwed {
  return { readOnce: new Set(), done: newWait() };
}

/**
 * One batch at one host: the list of subscriptions as it stood at the send, each page's answer as
 * it lands, and what it owes its callers. A batch the Client no longer runs drops every answer it
 * gets.
 */
interface Batch {
  owed: BatchOwed[];
  /** Each page the host has answered, in order. */
  pages: SyncPage[];
}

/** One query's answer, gathered across a batch's pages. */
interface SyncQueryAnswer {
  deniedNodes?: string[];
  refused?: Error;
  readWhole?: boolean;
  entered: Set<string>;
  left: Set<string>;
  snapshots: QueryReadResult['snapshots'];
}

export interface OntologyStaleInfo {
  reason: 'ontology-stale';
  clientVersion: string;
  currentVersion: string;
}

/**
 * What a page framed in Studio hands `onShouldRefreshUI` when Studio names a build other than the
 * one the page was served (ADR-024's build version). `clientVersion` is the `buildVersion` in the
 * page's `nebula-scope` meta, `''` when it names none; `currentVersion` is the build `.dev` serves
 * now. The page's client calls the hook at most once from one build to another in a tab.
 */
export interface BuildStaleInfo {
  reason: 'build-stale';
  clientVersion: string;
  currentVersion: string;
}

/**
 * Per-call options for `client.resources.transaction()`. The `TransactionOutcome` it resolves with
 * when every op committed, and the per-resource `TransactionResourceResolution`s delivered to
 * handlers and carried by a `TransactionRefusedError`, are the conflict-outcome engine's
 * vocabulary (re-exported above; api-reference is the contract).
 */
export interface TransactionOptions {
  /** Override the constructor's `ontologyVersion` for this call (admin/scripting only). */
  ontologyVersion?: string;
  /**
   * Per-call resolution handlers, **keyed by `resourceId`** (api-reference
   * § onTransactionResourceResolution). A listed resource's handler layers in
   * front of its per-type handler; resources absent from the map fall through
   * to their per-type handler automatically (no defensive `rid` filtering).
   */
  onTransactionResourceResolution?: Record<string, ResourceHandler>;
  /**
   * Per-call override for the max recursive `'use-this'` retries before
   * `'retries-exhausted'`. Falls back to the per-type value, then 5.
   */
  maxRetries?: number;
}

/** Per-call options for `client.resources.read()`. */
export interface ReadOptions {
  /** Override the constructor's `ontologyVersion` for this call. */
  ontologyVersion?: string;
}

/** Bounded retry for a `checking` OntologyStaleError — the host asked its source what is current
 *  inside the refused op's call context; an install typically lands within a round trip, so a few
 *  short retries cover it without masking a genuinely stale client. A batch answered `checking`
 *  past them sends nothing more, and the close after the install starts the batch that fills it. */
const CHECKING_RETRY_LIMIT = 4;
const CHECKING_RETRY_DELAY_MS = 400;

/** How many batches with one host may fail in a row before the Client stops with an
 *  `OutOfSyncError`. A timeout while connected counts, and so does a refused page that leaves
 *  something to send again. */
const BATCH_FAILURE_LIMIT = 3;

/** From how many batches in a row a dropped connection cut off at one host the Client logs each
 *  cut-off at `error`, and the store adds its toast. A cut-off counts toward no stop. */
export const BATCHES_CUT_OFF_NOTICE = 3;

type SubscribeKey = string; // `resourceKey(node, resourceId)`

/** One live resource subscription, which each of its handles reads and holds on to. */
interface ResourceAccess {
  /** False until the first readable answer, so a denial before it rejects and never fires `onChange`. */
  answered: boolean;
  /** The `PermissionDeniedError` that ended it; once set, the map no longer holds this object. */
  readError?: Error;
  listeners: Set<() => void>;
}

/** A resource subscribe still awaiting the step of the first batch that names it. */
interface PendingSubscribe {
  resolve: (snapshot: Snapshot | null) => void;
  reject: (error: unknown) => void;
}

/**
 * The store-effect seam the conflict-outcome engine drives. The factory
 * (`@lumenize/resources/frontend`) injects a Vue-reactive implementation via
 * {@link NebulaClient.bindStore}; headless NebulaClient (Node tests, admin
 * scripting) uses the default in-memory one so transactions resolve without a
 * UI store. Every effect but `onBatchesCutOff` names the resource by its {@link ResourceKey}, which
 * carries the mesh node that holds it, absent for the Client's own. `rt` is the resource's `typeName`, and the
 * Client's own entries sit at the store path `resources.{typeName}.{rid}`.
 */
export interface NebulaStoreAdapter {
  /** Current (optimistic) value + the version the engine submits against. */
  readResource(rt: string, at: ResourceKey): { value: unknown; validFrom?: string };
  /** Conflict `use-server`: adopt the server snapshot's value + meta. */
  applyServer(rt: string, at: ResourceKey, snapshot: Snapshot): void;
  /** Commit: advance the cached `meta.validFrom` to the moment the commit wrote at. */
  applyCommit(rt: string, at: ResourceKey, validFrom: string): void;
  /** Terminal failure: restore the pre-write value (`undefined` removes a
   *  rolled-back optimistic create). */
  rollbackTo(rt: string, at: ResourceKey, value: unknown): void;
  /** Broadcast push (held mid-edit by the engine): write the snapshot through. */
  applyFanout(rt: string, at: ResourceKey, snapshot: Snapshot): void;
  /** Whether its person can read the resource: `undefined` once a snapshot arrives, which clears
   *  the entry's `readError`, or the `PermissionDeniedError` that refused them. An Error drops the
   *  entry's `value` and `meta`, so with no `meta.validFrom` no edit can submit against it. */
  applyError(rt: string, at: ResourceKey, error: Error | undefined): void;
  /** The host holds nothing under the id, as `read` resolving `null` says: the entry reads `null`,
   *  whatever it held, and a later snapshot replaces it. The engine calls it only while no write of
   *  this client's is pending there. */
  applyAbsent(rt: string, at: ResourceKey): void;
  /** `use-this`: paint the merged verdict value (a fresh optimistic write). */
  applyResolvedValue(rt: string, at: ResourceKey, value: unknown): void;
  /** Explicit-transaction op value + baseline version (create/update paint). A create also passes the
   *  node and type it named, which the entry's `meta` then holds as a pushed snapshot's does. */
  applyOptimistic(rt: string, at: ResourceKey, value: unknown, validFrom: string, created?: CreatedMeta): void;
  /** An op's value with nothing of the store left in it, so it can be cloned and sent. */
  detach(value: unknown): unknown;
  /** A store write ended without committing, and was not a lost conflict: the entry holds `error`
   *  as `writeError` until a write to it commits, and the store may tell the person. `end` names
   *  how it ended. Never called for a write the page awaited through `transaction()`. */
  onWriteRefused(rt: string, at: ResourceKey, error: Error, end: WriteRefusedEnd): void;
  /** The most batches in a row a dropped connection cut off at any one mesh node, each time that
   *  changes. It names no resource, and the store mirrors it to `lmz.connection.batchesCutOff`. */
  onBatchesCutOff(count: number): void;
  /** A handle the Client hands out from a subscribe call: a resource's, a list's or a roster's.
   *  The store factory disposes it when the Vue effect scope active at the call ends, since the
   *  Client itself has no Vue dependency. The store's own subscribes pass through here too, and
   *  the store leaves those alone. */
  onHandle?(handle: Disposable): void;
}

/**
 * Default in-memory store adapter for headless NebulaClient (no UI store). Holds
 * the optimistic resource state so the engine's reads/commits/rollbacks have
 * somewhere to land. The factory replaces this with a Vue-reactive adapter.
 */
function createInMemoryStoreAdapter(): NebulaStoreAdapter {
  const m = new Map<string, { value: unknown; validFrom?: string }>();
  const upsertValue = (at: ResourceKey, value: unknown) => {
    const e = m.get(at.key);
    if (e) e.value = value;
    else m.set(at.key, { value });
  };
  return {
    readResource: (_rt, at) => m.get(at.key) ?? { value: undefined, validFrom: undefined },
    applyServer: (_rt, at, snap) => m.set(at.key, { value: snap.value, validFrom: snap.meta.validFrom }),
    applyFanout: (_rt, at, snap) => m.set(at.key, { value: snap.value, validFrom: snap.meta.validFrom }),
    applyError: (_rt, at, error) => {
      if (error) m.delete(at.key);
    },
    applyAbsent: (_rt, at) => { m.delete(at.key); },
    applyCommit: (_rt, at, validFrom) => {
      const e = m.get(at.key);
      if (e) e.validFrom = validFrom;
    },
    rollbackTo: (_rt, at, value) => {
      if (value === undefined) m.delete(at.key);
      else upsertValue(at, value);
    },
    applyResolvedValue: (_rt, at, value) => upsertValue(at, value),
    applyOptimistic: (_rt, at, value, validFrom) => m.set(at.key, { value, validFrom }),
    detach: (value) => value,
    onWriteRefused: () => {},
    onBatchesCutOff: () => {},
  };
}

/** What a {@link ClientResources} is built with: the parts of `NebulaClientConfig` that are its own. */
export interface ClientResourcesOptions {
  /** The app version every call to the Client's own mesh node carries; absent until a build lands an ontology. */
  ontologyVersion?: string;
  /** The binding of the mesh node at each tier, which `at('galaxy')` resolves through: `UNIVERSE`,
   *  `GALAXY` and `STAR` where absent. */
  tierBindings?: Partial<Record<MeshNodeTier, string>>;
  /** How long a subscribe waits for its first push; Mesh's default when absent. */
  subscribeTimeoutMs?: number;
  /** Called when the host names a version other than this page's, at most once from one version
   *  to another in a tab: a guard records in {@link sessionStorage} the version it reloaded for
   *  and the one the page ran. */
  onShouldRefreshUI?: (info: OntologyStaleInfo | BuildStaleInfo) => void;
  /** Where the reload guard records the reload it last asked for: the Client's own
   *  `sessionStorage` option, else the page's. */
  sessionStorage?: Storage;
  /** How the Client stops for good with an Error of the plane's own, an `OutOfSyncError` when its
   *  batches with a host keep failing. `NebulaClient` passes its protected `stop`. */
  stop: (error: Error) => void;
  /** Where `resources.files` moves a file's bytes: the Client's own `baseUrl` and `fetch`, else the
   *  page's origin and the global `fetch`. */
  http?: { baseUrl?: string; fetch?: typeof fetch };
}

/** The `sessionStorage` key the ontology reload guard writes (`ReloadGuard`). */
const RELOADED_FOR_KEY = 'lmz.ontology-reloaded-for';

/** The page's `sessionStorage`, or nothing outside a browser or where reading it throws, as a
 *  sandboxed frame's does. */
function pageSessionStorage(): Storage | undefined {
  try { return (globalThis as { sessionStorage?: Storage }).sessionStorage; } catch { return undefined; }
}

/**
 * A handle for a subscribe the page refused at the call (ADR-026): its Promise has already
 * rejected, and it holds nothing, sends nothing, never fires `onChange`, and disposes as a no-op.
 */
function refusedResourceHandle(err: unknown): ResourceSubscription {
  return { snapshot: Promise.reject(err), onChange: () => {}, [Symbol.dispose]: () => {} };
}

/** {@link refusedResourceHandle} for a list. */
function refusedQueryHandle(err: unknown): QuerySubscription {
  return { ready: Promise.reject(err), resourceIds: undefined, onChange: () => {}, [Symbol.dispose]: () => {} };
}

/** {@link refusedResourceHandle} for a query's roster. */
function refusedRosterHandle(err: unknown): SubscriberListSubscription {
  return { ready: Promise.reject(err), subscribers: [], onChange: () => {}, [Symbol.dispose]: () => {} };
}

/**
 * One op of a refused atomic batch, as the engine reads it. The host discloses one class of
 * refusal (step precedence), so an op it names no error for was sound and sunk by another.
 */
function resultOfOp(err: TransactionError | undefined): ServerResourceResult {
  if (!err) return { result: 'sibling-refused' };
  switch (err.type) {
    case 'conflict': return { result: 'conflict' };
    case 'validation': return { result: 'validation-failed', errors: err.errors };
    case 'permission': return { result: 'permission-denied', nodeId: err.nodeId, permission: err.requiredTier };
    case 'deleted': return { result: 'deleted' };
  }
}

/** The list as a batch's first page sends it. `readOnce` holds the id of each refused resource
 *  the batch reads once, since the tab holds it by no query and no subscribe: it is answered whole,
 *  and leaves no row at the host. */
interface SentList {
  queries: Array<{ entry: QueryEntry; whole: boolean }>;
  byId: Array<{ typeName: string; resourceId: string; whole: boolean }>;
  readOnce: string[];
}

/** Whether a batch's entry denies or refuses its subscription. */
function deniesOrRefuses(answer: object | undefined): boolean {
  return answer !== undefined && ('deniedNodes' in answer || 'refused' in answer);
}

/**
 * The subscriptions a batch's page names. The first page names the whole list. With `first`, a
 * later page names only what that page admitted, and names whole each query it answered
 * `readWhole`, as the host reads it from then on.
 */
function subscriptionsOf(sent: SentList, first?: SyncPage): SyncSubscription[] {
  const whole = (yes: boolean) => (yes ? { whole: true as const } : {});
  const subscriptions: SyncSubscription[] = [];
  for (const { entry, whole: wanted } of sent.queries) {
    const answer = first?.queries[entry.queryHash];
    if (deniesOrRefuses(answer)) continue;
    const readWhole = wanted || (answer !== undefined && 'readWhole' in answer && answer.readWhole === true);
    subscriptions.push({ query: storedFormOf(entry.call, entry.query), ...whole(readWhole) });
  }
  for (const { resourceId, whole: wanted } of sent.byId) {
    if (!deniesOrRefuses(first?.resources[resourceId])) subscriptions.push({ resourceId, ...whole(wanted) });
  }
  for (const resourceId of sent.readOnce) {
    if (!deniesOrRefuses(first?.resources[resourceId])) subscriptions.push({ resourceId, readOnce: true });
  }
  return subscriptions;
}

/** Each query's entry across a batch's pages, as one answer. */
function gatherQueries(pages: SyncPage[]): Map<string, SyncQueryAnswer> {
  const answers = new Map<string, SyncQueryAnswer>();
  for (const page of pages) {
    for (const [queryHash, entry] of Object.entries(page.queries)) {
      let answer = answers.get(queryHash);
      if (!answer) answers.set(queryHash, answer = { entered: new Set(), left: new Set(), snapshots: [] });
      if ('deniedNodes' in entry) { answer.deniedNodes = entry.deniedNodes; continue; }
      if ('refused' in entry) { answer.refused = entry.refused; continue; }
      if (entry.readWhole) answer.readWhole = true;
      for (const id of entry.entered ?? []) answer.entered.add(id);
      for (const id of entry.left ?? []) answer.left.add(id);
      answer.snapshots.push(...(entry.snapshots ?? []));
    }
  }
  return answers;
}

/** What a batch read once for each refused resource: its snapshot, `null` where nothing holds the
 *  id, or the node that denied it. */
function readOnceAnswers(resources: Record<string, SyncResourceEntry>, readOnce: string[]): Map<string, Snapshot | ResourceDenied | null> {
  const answers = new Map<string, Snapshot | ResourceDenied | null>();
  for (const resourceId of readOnce) {
    const answer = resources[resourceId];
    if (answer && 'snapshot' in answer) answers.set(resourceId, answer.snapshot);
    else if (answer && 'deniedNodes' in answer) answers.set(resourceId, { deniedNodes: answer.deniedNodes });
  }
  return answers;
}

/** `snapshot` with the merge patches applied, each cut from its encoding as the host stores it. */
function patched(snapshot: Snapshot, patches: MergePatch[]): Snapshot {
  let encoding = { value: preprocess(snapshot.value), meta: snapshot.meta } as unknown as JsonValue;
  for (const patch of patches) encoding = applyMergePatch(encoding, patch);
  const { value, meta } = encoding as unknown as { value: unknown; meta: Snapshot['meta'] };
  return { value: postprocess(value as never), meta };
}

/**
 * Where a Client's own mesh node's address is learned, which every {@link MeshNodeResources} of the
 * Client reads. The binding arrives when the first connection is accepted and the scope with the
 * first token, so a call made sooner waits here.
 */
class OwnAddress {
  readonly #client: NebulaClient;
  /** The binding of the mesh node hosting this Client, `'GALAXY'` on an app's page, once its first
   *  connection was accepted. Mesh's `lmz.bindingName` throws before then, so it is read only there. */
  #bindingName?: string;
  /** What a call waits on until {@link #bindingName} is known. It rejects when the Client is
   *  disconnected or stops first, and a fresh one then takes its place. */
  #wait = newWait<string>();
  /** The reason the Client stopped for good, until its next connect. */
  #stoppedWith?: Error;
  /** The wait a disconnect is about to reject, which a stop arriving just after names its reason on. */
  #rejecting?: { reason?: Error };

  constructor(client: NebulaClient) {
    this.#client = client;
  }

  onConnectionStateChange(state: ConnectionState): void {
    if (state === 'connecting') this.#stoppedWith = undefined;
    if (state === 'connected' && this.#bindingName === undefined) {
      this.#bindingName = this.#client.lmz.bindingName;
      this.#wait.resolve(this.#bindingName);
    }
    // The Client was disconnected, or stopped, before any connection was accepted. Mesh rejects
    // the calls it queued, and the calls waiting here for the binding reject the same way. A stop
    // names its reason through `onStopped`, which runs just after this, hence the microtask. The
    // wait is replaced at once, so a call made after a connect in this same task waits on the new one.
    if (state === 'disconnected' && this.#bindingName === undefined) {
      const wait = this.#wait;
      const rejecting: { reason?: Error } = {};
      this.#wait = newWait<string>();
      this.#rejecting = rejecting;
      queueMicrotask(() => {
        if (this.#rejecting === rejecting) this.#rejecting = undefined;
        wait.reject(rejecting.reason ?? disconnectedBeforeAccept());
      });
    }
  }

  onStopped(error: Error): void {
    this.#stoppedWith = error;
    if (this.#rejecting) this.#rejecting.reason = error;
  }

  /** The address, once both its parts are known; `undefined` until then. */
  known(): MeshNodeAddress | undefined {
    const instanceName = this.#client.activeScope;
    return this.#bindingName !== undefined && instanceName !== undefined ? { bindingName: this.#bindingName, instanceName } : undefined;
  }

  /**
   * The address, or the wait for it. The wait rejects when the Client is disconnected or stops
   * first, with the Error a call Mesh had queued rejects with.
   */
  resolve(): MeshNodeAddress | Promise<MeshNodeAddress> {
    const known = this.known();
    if (known) return known;
    if (this.#bindingName === undefined && this.#stoppedWith) return Promise.reject(this.#stoppedWith);
    return Promise.all([this.#wait.promise, this.#client.activeScopeKnown])
      .then(([bindingName, scope]) => ({ bindingName, instanceName: scope }));
  }
}

/**
 * What a Client keeps for one mesh node: its subscriptions and live queries, its tree, its pending
 * writes and per-type registrations, its roster watchers and its batches. The Client's own mesh
 * node has one, and each other mesh node a page reaches through `client.at` gets one of its own, so
 * nothing kept for one is ever read for another. {@link ClientResources} holds them all.
 */
class MeshNodeResources {
  readonly #client: NebulaClient;
  /** The mesh node this is for: the Client's own, or another by its address. */
  readonly #node: MeshNodeRef;
  readonly #ownAddress: OwnAddress;
  /** The page's version at the Client's own mesh node, absent until a build lands an ontology —
   *  see `NebulaClientConfig.ontologyVersion`. Always absent at any other mesh node, whose calls
   *  carry none. */
  #ontologyVersion?: string;
  /** Retries used per roster subscribe, keyed `roster:` plus its query hash, while its host asks
   *  what is current — see {@link #onPushStale}. */
  #checkingAttempts = new Map<string, number>();
  #sessionStorage?: Storage;
  /** Ceiling on a subscribe's wait for its first push; Mesh's default when absent. */
  #subscribeTimeoutMs?: number;
  #onShouldRefreshUI?: (info: OntologyStaleInfo | BuildStaleInfo) => void;

  /** Store adapter the conflict-outcome engine drives; the factory swaps in a
   *  Vue-reactive one via {@link bindStore}, headless uses the in-memory
   *  default. One adapter serves every mesh node of the Client. */
  #storeAdapter: NebulaStoreAdapter;

  /** Conflict-outcome engine (debounce queue + resolution). */
  #engine: ConflictOutcomeEngine;


  /**
   * Runtime connection-state listener registered by the factory — it mirrors state into
   * `store.lmz.connection.*`. Single-handler; a later call replaces it.
   */
  #connectionStateListener: ((state: ConnectionState) => void) | null = null;

  /**
   * The resources the tab subscribes to by id: half of the list every batch names, beside
   * {@link #queryEntries}. A dispose takes an entry off it, and the next batch drops its row.
   */
  #subscriptionRegistry = new Map<SubscribeKey, { resourceType: string; resourceId: string }>();

  /**
   * Per-`(rt, rid)` subscription-handle refcount. Both `using` handles from
   * `resources.subscribe(...)` and the factory's auto-subscribe (one held handle
   * per component-bound resource) increment it; each `[Symbol.dispose]()` /
   * standalone `unsubscribe` decrements. The subscription leaves the list only when the
   * count reaches zero (the last interested party released), so component bindings and
   * explicit handles both keep it open.
   */
  #subscribeRefcount = new Map<SubscribeKey, number>();
  /**
   * Per-`(rt, rid)` state of a live subscription, shared by every handle of the resource. Created
   * with the first handle, and dropped with the last or when a denial ends the subscription.
   */
  #resourceAccess = new Map<SubscribeKey, ResourceAccess>();

  /** Resource subscribes not yet settled, by key, each settled by the step of the first batch that
   *  names its key. A batch names a key with any here whole. */
  #pendingSubscribes = new Map<SubscribeKey, PendingSubscribe[]>();

  /**
   * Active query subscriptions, keyed by the locally-computed canonical `queryHash`. Shared across
   * handles of the same query (refcounted) — see {@link QueryEntry}.
   */
  #queryEntries = new Map<string, QueryEntry>();

  /**
   * The server's copy of each resource a live query holds or the tab subscribes to by id, by its
   * key: the snapshot a patch is cut from, and what a refused write is given as the server's. The
   * store's entry is not it, since an edit in progress writes the entry first. A patched copy
   * reaches the store as a resource push does. Only a batch's step writes it, so every copy is as of
   * {@link #moment}.
   */
  #held = new Map<string, Snapshot>();
  /** The moment everything the tab holds from this mesh node is as of, but for its pending edits:
   *  the end moment of the last batch whose step was applied. Absent until a step first moves it. */
  #moment: string | undefined;
  /** How many live queries hold each resource, by its key, so the store subscribes to a resource only while none does. */
  #holdCount = new Map<string, { typeName: string; count: number }>();
  #onHoldChange: ((typeName: string, resourceId: string, held: boolean) => void) | null = null;
  /** The batch running at this host, if any. One runs at a time: a batch asked for meanwhile
   *  waits for its step, and then names the list as it stands. */
  #batch: Batch | undefined;
  /** Whether the list changed, or something else asked for a batch, since the last one started. */
  #batchOwed = false;
  /** What the next batch to start owes its callers. */
  #next: BatchOwed = newOwed();
  /** What batches a cut-off or a failure ended owed their callers, which the next batch inherits. */
  #carried: BatchOwed[] = [];
  /** The latest moment a message named while a batch ran, judged after its step. */
  #latestHeard: string | undefined;
  /** Whether the host may hold rows of this tab's: a page of a batch was answered here, or a batch
   *  was cut off or timed out after its send. A batch then goes even with nothing to name, which
   *  drops them. A host that only refused holds none. */
  #mayHoldRows = false;
  /** Whether this mesh node's writes are held, from a batch's send to its step. */
  #writesHeld = false;
  /** The Error the Client stopped with, until it connects again: a subscribe made meanwhile rejects
   *  with it, as a call made then does. */
  #stoppedWith: Error | undefined;
  /** Stops the Client for good; see `ClientResourcesOptions.stop`. */
  readonly #stopClient: (error: Error) => void;
  /** See `ClientResourcesOptions.http`. */
  readonly #http: ClientResourcesOptions['http'];
  /**
   * How many batches with this host failed in a row. A wait a disconnect ended is no failure, nor
   * is a refusal that leaves nothing to send again. The count carries across a reconnect, and a batch whose step is applied sets it to zero. At
   * `BATCH_FAILURE_LIMIT` the Client stops, and the stop sets it to zero, so a page that
   * connects again counts afresh.
   */
  #batchFailures = 0;
  /**
   * How many batches with this host a dropped connection cut off in a row. Whatever ends the hold
   * on writes sets it back to zero, a batch's step or a stop, since the store's toast says writes
   * are held. It counts toward no stop, since a reload reads everything whole, more than the batch
   * that kept being cut off. A new connection leaves it, and a reload starts it afresh.
   */
  #batchesCutOff = 0;
  /** Tells the Client's composite that {@link #batchesCutOff} changed. */
  readonly #onCutOffsChange: () => void;
  /** This Client's own handle on the tree's query, once it has needed the tree. */
  #treeHandle: QuerySubscription | undefined;

  /**
   * Active roster subscriptions, keyed by canonical `queryHash` (refcounted, and each sent again on
   * every new connection). Each holds the latest roster its handles read.
   */
  #querySubscriberEntries = new Map<string, QuerySubscriberEntry>();

  /**
   * Ephemeral assistant-progress streams, keyed by `assistantMessageId`.
   * Accumulates the transient `handleStreamChunk` pushes for the
   * in-flight reply — a **deliberate ephemeral cache** (client-side, not a DO, so
   * mutable instance state is fine): loss on reload/disconnect just drops the live
   * animation; the durable `Message` arrives via the query sub regardless. Reconciled
   * (dropped) when the durable Message lands in `applyResourceUpdate` — so the UI
   * renders the durable content, never a duplicate. No pending-Promise dependency.
   */
  #streamingMessages = new Map<string, { text: string; replyTo?: string }>();
  /** `replyTo` is the id of the USER message whose turn is streaming, and the first of them for a
   *  turn that answers several. The chunk rides a broadcast to the whole chat, so a consumer that
   *  wants its own turn alone has to compare it against the posts that turn answers. */
  readonly #streamHooks = new Set<(messageId: string, progress: string, replyTo?: string) => void>();

  constructor(
    client: NebulaClient, node: MeshNodeRef, ownAddress: OwnAddress, storeAdapter: NebulaStoreAdapter,
    options: ClientResourcesOptions, onCutOffsChange: () => void,
  ) {
    this.#client = client;
    this.#onCutOffsChange = onCutOffsChange;
    this.#node = node;
    this.#ownAddress = ownAddress;
    this.#storeAdapter = storeAdapter;
    this.#ontologyVersion = node === OWN ? options.ontologyVersion : undefined;
    this.#subscribeTimeoutMs = options.subscribeTimeoutMs;
    this.#onShouldRefreshUI = options.onShouldRefreshUI;
    this.#sessionStorage = options.sessionStorage ?? pageSessionStorage();
    this.#stopClient = options.stop;
    this.#http = options.http;
    // The engine over the store adapter and the mesh submit. Store effects delegate to
    // `#storeAdapter`, read fresh each call so `bindStore` can swap it. The engine's structural
    // `Snapshot` ({ value, meta.validFrom }) is satisfied at runtime by the real wire snapshots it
    // forwards, so the adapter casts recover the meta.
    this.#engine = createConflictOutcomeEngine({
      submitBatch: (subs, signal) => this.#meshSubmit(subs, signal),
      serverCopies: (refused, latestMoment) => this.#serverCopies(refused, latestMoment),
      keyOf: (rid) => this.#key(rid),
      readResource: (rt, rid) => this.#storeAdapter.readResource(rt, this.#at(rid)),
      applyServer: (rt, rid, snap) => this.#storeAdapter.applyServer(rt, this.#at(rid), snap as unknown as Snapshot),
      applyFanout: (rt, rid, snap) => this.#storeAdapter.applyFanout(rt, this.#at(rid), snap as unknown as Snapshot),
      applyAbsent: (rt, rid) => this.#storeAdapter.applyAbsent(rt, this.#at(rid)),
      applyCommit: (rt, rid, validFrom) => this.#storeAdapter.applyCommit(rt, this.#at(rid), validFrom),
      rollbackTo: (rt, rid, value) => this.#storeAdapter.rollbackTo(rt, this.#at(rid), value),
      applyResolvedValue: (rt, rid, value) => this.#storeAdapter.applyResolvedValue(rt, this.#at(rid), value),
      applyOptimistic: (rt, rid, value, validFrom, created) => this.#storeAdapter.applyOptimistic(rt, this.#at(rid), value, validFrom, created),
      detach: (value) => this.#storeAdapter.detach(value),
      onWriteRefused: (rt, rid, error, end) => this.#storeAdapter.onWriteRefused(rt, this.#at(rid), error, end),
      logError: (message, data) => log.error(message, data),
    });
  }

  /** This mesh node as a key names it: absent for the Client's own. */
  get #keyNode(): MeshNodeAddress | undefined {
    return this.#node === OWN ? undefined : this.#node;
  }

  /** This mesh node as a continuation carries it back: `''` for the Client's own, else `GALAXY/acme.crm`. */
  get #nodeKey(): string {
    return this.#node === OWN ? '' : `${this.#node.bindingName}/${this.#node.instanceName}`;
  }

  /** The key every map here files a resource of this mesh node under. */
  #key(resourceId: string): string {
    return resourceKey(this.#keyNode, resourceId);
  }

  /** {@link #key} with its parts, as the store adapter takes it. */
  #at(resourceId: string): ResourceKey {
    return resourceKeyOf(this.#keyNode, resourceId);
  }

  /** The version a call to this mesh node carries when it names no type of an app's: the page's
   *  at the Client's own mesh node, and none at any other. */
  get #version(): string | undefined {
    return this.#ontologyVersion || undefined;
  }

  /**
   * The version a call naming `typeName` carries. A platform type needs none, so it carries what
   * this mesh node's calls carry. A type of an app's needs the page's version, and is refused with
   * `InvalidArgumentError` where there is none: at another mesh node, or on a Client built with none.
   */
  #versionFor(operation: string, typeName: unknown): string | undefined {
    if (this.#version !== undefined || typeof typeName !== 'string' || typeName.startsWith('_')) return this.#version;
    return this.requireOntologyVersion(operation);
  }

  /** The tree's door at this mesh node, carrying what its calls carry. */
  #treeDoor() {
    return this.#client.ctn<ResourcesHostNode>().resources.orgTree(this.#version);
  }

  // ─── What the Client hands over ───────────────────────────────────────────

  /**
   * Every connection state the Client passes through. A drop cuts off the batch running, which
   * keeps no page, and holds the writes it held until the next batch's step. Every connection, the
   * first included, starts a batch from the tab's moment with no wait, and sends each roster the tab
   * watches, since no roster is sent while the Client is away. It also sends again each transaction
   * sent on the connection that dropped: an answer for it may have been one the host could not
   * deliver, and the host answers a repeat of one that committed with the moment it committed at
   * (ADR-005). That covers a reconnect and an explicit `disconnect()` then `connect()` alike, and the
   * list is kept across both.
   */
  onConnectionStateChange(state: ConnectionState): void {
    if (state === 'connecting') this.#stoppedWith = undefined;
    if (state !== 'connected' && this.#batch) {
      this.#mayHoldRows = true;
      this.#countCutOff(this.#batch);
      this.#cutOff(this.#batch);
    }
    // Gate the engine's submission queue: not-'connected' suspends flush + timers (a blip never
    // rolls back); 'connected' replays held and in-flight work.
    this.#engine.setConnectionState(state);
    if (state === 'connected') {
      this.#engine.resendInFlight();
      // On a microtask, so after the Client sends what it queued while away, as `MeshClient` restores
      // a profile: an unsubscribe queued then reaches the host ahead of a subscribe of the same query.
      queueMicrotask(() => this.#sendRosters());
      this.#batchOwed = true;
      this.#startBatch();
    }
    // The factory's listener mirrors state into store.lmz.connection.* (it also replays the
    // current state once at creation, so factory and connect ordering do not matter).
    this.#connectionStateListener?.(state);
  }

  /**
   * The Client stopped for good, its session ended, its host deleted or its batches failing, and
   * its waiting calls have rejected. A write made offline and still held would wait for a connection that will not come,
   * so the engine sends each now and the Client refuses it, which rolls it back and rejects its
   * transaction with the Client's reason. A refused write waiting on a batch rejects too, and so
   * does the `ready` of each subscription still waiting for its first answer, or made before the
   * Client connects again.
   */
  onStopped(error: Error): void {
    this.#batchFailures = 0;
    this.#setCutOffs(0);
    this.#stoppedWith = error;
    if (this.#batch) this.#cutOff(this.#batch);
    this.#refuseOwed(error);
    // The engine lifts the hold, and every write it kept is sent and refused with the stop's reason.
    this.#engine.clientStopped();
    this.#writesHeld = false;
  }

  /**
   * Settle the engine: flush pending debounced writes and every open submission. Nothing submits
   * after this resolves. `NebulaClient.dispose()` calls it before disconnecting.
   */
  async dispose(): Promise<void> {
    await this.#engine.dispose();
  }

  /** This mesh node's address. The Client's own is known once its first connection was accepted
   *  and its first token arrived, and a call made sooner waits ({@link OwnAddress.resolve}). */
  #addressOf(): MeshNodeAddress | Promise<MeshNodeAddress> {
    return this.#node === OWN ? this.#ownAddress.resolve() : this.#node;
  }

  /**
   * A one-way call to this mesh node; one to the Client's own made before its address is known waits
   * for it. Every one is a roster's subscribe or unsubscribe, so `onRefused` hears only an Error:
   * a subscribe's goes to the push handler a host-reported error uses, and an unsubscribe's is
   * logged.
   */
  #hostCall(remote: unknown, onRefused: ClientContinuation<any>, onUnsendable?: (err: Error) => void): void {
    // `lmz.call` throws for a continuation it cannot send, a function in an argument say, and a
    // caller with something to undo hears it through `onUnsendable`, as the argument's refusal.
    const send = (to: MeshNodeAddress): void => {
      try {
        this.#client.lmz.call(to.bindingName, to.instanceName, remote as never, onRefused, { onErrorOnly: true });
      } catch (err) {
        if (!onUnsendable) throw err;
        onUnsendable(err instanceof Error && err.name === 'InvalidArgumentError'
          ? err : new InvalidArgumentError((err as Error).message, { cause: err }));
      }
    };
    const to = this.#addressOf();
    if (!(to instanceof Promise)) {
      send(to);
      return;
    }
    // The Client went away before its address was known, so nothing is sent, and the caller hears
    // why: the stop's own Error, or the disconnect's.
    to.then(send, (err: Error) => {
      if (onUnsendable) onUnsendable(err);
      else log.debug('call not sent', { error: err });
    });
  }

  /**
   * The hash of a query as `call` stores it on its host ({@link storedFormOf}), or the refusal of a
   * query no host could run: `QueryError` for one that is no object or whose filter names a path
   * the call's clause fixes, `InvalidArgumentError` for a filter holding a value no message can
   * carry, such as a `Symbol`. Thrown inside a public method's own refusal path, so it never
   * escapes at the call.
   */
  #hashOf(call: ReadCall, query: QueryDescriptor): string {
    if (typeof query !== 'object' || query === null) {
      // The host's own words for the same refusal, so a page reads one message from either side.
      throw new QueryError('A query names a type, a node and a filter: { typeName, nodeId, filter }');
    }
    const stored = storedFormOf(call, query);
    try {
      return canonicalQueryHash(stored);
    } catch (err) {
      throw new InvalidArgumentError(`A query's filter holds a value no message can carry: ${(err as Error).message}`, { cause: err });
    }
  }

  // A roster subscribe's result handler, sent `onErrorOnly` and reached through the Client's
  // forwarder of the same name. A refusal goes to the push handler a host-reported error uses, so
  // the watcher's `ready` rejects at once. An unsubscribe's refusal goes to the Client's
  // `logRefusal`.

  onRosterSubscribeRefused(queryHash: string, result?: unknown): void {
    if (result instanceof Error) this.handleQuerySubscribersUpdate(queryHash, result);
  }

  /**
   * {@link #hostCall}, awaiting the answer. `options` go to `callAsync` as given. A read passes
   * `idempotent`, and so does a write that only creates what is absent: a new socket sends either
   * again when its answer may have been lost. Any other write leaves it off, since a repeat landing
   * late could undo a change someone made meanwhile. A call whose address is known is sent in the
   * caller's own task. One that waits for the address waits under the call's own `timeoutMs` and
   * `signal`, and is sent with the time left.
   */
  #hostCallAsync<T = any>(remote: unknown, options?: { timeoutMs?: number; signal?: AbortSignal; idempotent?: boolean }): Promise<T> {
    const send = (to: MeshNodeAddress, opts = options): Promise<T> =>
      this.#client.lmz.callAsync<T>(to.bindingName, to.instanceName, remote as never, opts) as Promise<T>;
    const to = this.#addressOf();
    if (!(to instanceof Promise)) return send(to);
    return boundedWait(to, options).then(({ value, timeoutMs }) => send(value, { ...options, timeoutMs }));
  }

  /** {@link #hostCallAsync} to the Client's own mesh node, for `NebulaClient.callOwnMeshNode`. */
  callOwnMeshNode<T>(remote: unknown, options?: { timeoutMs?: number; signal?: AbortSignal; idempotent?: boolean }): Promise<T> {
    return this.#hostCallAsync<T>(remote, options);
  }

  /**
   * Inject the UI store the engine writes through — the factory's Vue-reactive
   * adapter, replacing the headless in-memory default. Call once before the
   * first transaction. The engine reads `#storeAdapter` fresh on every effect,
   * so swapping the field suffices (no engine rebuild).
   */
  bindStore(adapter: NebulaStoreAdapter): void {
    this.#storeAdapter = adapter;
  }

  /**
   * The factory's connection-state listener, which mirrors state into `store.lmz.connection.*`.
   * Single-handler; a later call replaces it.
   */
  setConnectionStateListener(handler: ((state: ConnectionState) => void) | null): void {
    this.#connectionStateListener = handler;
  }

  /**
   * Flush pending debounced writes immediately (component unmount / input blur
   * / explicit). No args flushes every resource. In-flight keys flush on
   * release; while disconnected the write path stays held until reconnect.
   * Delegates to the conflict-outcome engine's debounce queue.
   */
  flush(resourceType?: string, resourceId?: string): void {
    this.#engine.flush(resourceType, resourceId);
  }

  // ─── Serial mesh-submit gate ──────────────────────────────────────────────

  /**
   * The engine's `submitBatch` hook: submit a batch as one atomic mesh transaction via `callAsync`
   * and resolve with the raw server facts. The submit-gate is RETIRED — `callAsync` correlates
   * each transaction by its own `callId`, so concurrent independent-resource batches run in parallel
   * (the engine's per-resource queue still serializes same-resource writes, and each op's named
   * version keeps a write from committing twice — ADR-005). Ontology-stale arrives as a RETURNED `OntologyStaleError`,
   * which `callAsync` rejects with as it does any Error outcome; it is caught here and becomes
   * `{ontologyStale}`, and any other Error stays the engine's infrastructure-error.
   *
   * The call sets no time limit, since the engine's own timeout runs only while connected and a
   * write waits while the Client is offline (ADR-026). `signal` ends the wait once the engine stops
   * waiting: the write settled, or a reconnect past the host's grace period sent it again. A RESULT
   * that never arrives on an open connection ends in the engine's timeout, which rolls the write
   * back and reports it `retryable`; resubmitting is the app's call, as the platform docs tell it.
   */
  async #meshSubmit(subs: QueueSubmission[], signal: AbortSignal): Promise<ServerBatchResponse> {
    let version = this.#version;
    for (const sub of subs) version = this.#versionFor('transaction', sub.rt);
    // Ontology-stale is a version-skew signal, not an infrastructure error, so it is answered here
    // rather than thrown on; any other Error stays the engine's infrastructure-error. A send the
    // engine stopped waiting for is not sent again on a `checking` answer.
    const outcome = await this.#versioned(() => this.#hostCallAsync(this.#client.ctn<ResourcesHostNode>().resources.transaction(version, this.#buildMeshOps(subs)),
      { timeoutMs: 0, signal },
    ), () => !signal.aborted);
    if ('stale' in outcome) {
      return { ontologyStale: { clientVersion: outcome.stale.clientVersion || version || '', currentVersion: outcome.stale.currentVersion } };
    }
    return this.#mapTransactionResult(outcome.value, subs);
  }

  /**
   * Send a request-and-answer op — a transaction, a read, a query read or a node invite — and decide a stale
   * answer (ADR-024). A `checking` answer, given while the host asks what is current, sends the op
   * again shortly, up to its retries. Every stale answer is decided in {@link #handleStale}, so a
   * page on an old build reloads, once from one version to another. `stillWanted` is asked when an
   * answer arrives and again before each repeat: an op nothing wants any more is not sent again.
   */
  async #versioned<T>(send: () => Promise<T>, stillWanted?: () => boolean): Promise<{ value: T } | { stale: OntologyStaleError }> {
    for (let attempt = 0; ; attempt++) {
      let result: unknown;
      try { result = await send(); } catch (e) { result = e; }
      if (!isOntologyStaleError(result)) {
        if (result instanceof Error) throw result;
        return { value: result as T };
      }
      // An op nothing wants any more is neither sent again nor decided: a `checking` answer says
      // only that the host is moving, which says nothing here.
      if (stillWanted && !stillWanted()) return { stale: result };
      if (this.#handleStale(result, attempt < CHECKING_RETRY_LIMIT) === 'retry') {
        log.debug('checking answered, sent again shortly', { client: this.#client.lmz.instanceName, attempt: attempt + 1 });
        await new Promise((r) => setTimeout(r, CHECKING_RETRY_DELAY_MS));
        // The wait can outlast what wanted the op, and a repeat sent then would reach the host
        // after whatever replaced it: a batch's page after the new connection's batch.
        if (stillWanted && !stillWanted()) return { stale: result };
        continue;
      }
      return { stale: result };
    }
  }


  /** Turn queue submissions into wire ops. A submission carrying an explicit
   *  `op` (transactionOps) becomes that op (typeName stripped on every op but a
   *  create — the server reads it from the current snapshot); a bare submission
   *  (debounced write) is an `update` whose typeName IS its resourceType. */
  #buildMeshOps(subs: QueueSubmission[]): Record<string, WireOp> {
    const ops: Record<string, WireOp> = {};
    for (const s of subs) {
      const op = s.op as EngineOp | undefined;
      ops[s.rid] = op ? this.#engineOpToWire(op, s.ifUnchangedSince) : { op: 'update', ifUnchangedSince: s.ifUnchangedSince, value: s.value };
    }
    return ops;
  }

  #engineOpToWire(op: EngineOp, baseline: string): WireOp {
    switch (op.op) {
      case 'create': return { op: 'create', typeName: op.typeName, nodeId: op.nodeId, value: op.value };
      case 'update': return { op: 'update', ifUnchangedSince: op.ifUnchangedSince ?? baseline, value: op.value };
      case 'move':   return { op: 'move', ifUnchangedSince: op.ifUnchangedSince ?? baseline, nodeId: op.nodeId };
      case 'delete': return { op: 'delete', ifUnchangedSince: op.ifUnchangedSince ?? baseline };
      case 'undelete': return { op: 'undelete', ifUnchangedSince: op.ifUnchangedSince ?? baseline, value: op.value };
    }
  }

  /** Map the server's atomic `TransactionResult` to the engine's per-resource
   *  `ServerBatchResponse` (same order as the submitted batch). A non-stale
   *  thrown Error rejects the submit promise, and with it the transaction. */
  #mapTransactionResult(result: TransactionResult, subs: QueueSubmission[]): ServerBatchResponse {
    if (result.ok) {
      // One moment for the whole transaction: every resource in it committed there.
      return { resources: subs.map(() => ({ result: 'committed', validFrom: result.validFrom })) };
    }
    const latestMoment = result.latestMoment;
    return { resources: subs.map((s) => {
      const r = resultOfOp(result.errors[s.rid]);
      return latestMoment === undefined ? r : { ...r, latestMoment };
    }) };
  }

  /** Send each roster the tab watches, on a connection whose host may hold none of their rows:
   *  each roster arrives again through {@link handleQuerySubscribersUpdate}. */
  #sendRosters(): void {
    for (const [queryHash, entry] of this.#querySubscriberEntries) this.#sendRoster(queryHash, entry);
  }

  /**
   * Send a roster's subscribe, once the Client is connected. The next connection sends every roster
   * the tab watches, so a copy queued while away would go twice. A stopped Client sends it on, and
   * its queue refuses it at once.
   */
  #sendRoster(queryHash: string, entry: QuerySubscriberEntry): void {
    if (this.#client.connectionState !== 'connected' && !this.#stoppedWith) return;
    this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.subscribeCurrentSubscribers(this.#version, entry.query),
      this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(this.#nodeKey, queryHash),
      (err) => {
        // A query that cannot be sent holds nothing: no later subscribe joins it, and no
        // connection sends it again.
        if (this.#querySubscriberEntries.get(queryHash) === entry) this.#querySubscriberEntries.delete(queryHash);
        entry.ready.settled = true;
        entry.ready.reject(err);
      });
  }

  /**
   * @internal Test-only — sends a batch now, as a new connection does, for tests that exercise
   * what one batch does without dropping the socket first.
   */
  _batchForTest(): void { this.#owe(); }

  // Built before the constructor's body runs: every member is a closure, and none runs until called.
  readonly #resources = this.#buildResources();
  readonly #orgTree = this.#buildOrgTree();

  /** Resource namespace — entry point for subscribe / read / transaction. `NebulaClient.resources`
   *  is the Client's own mesh node's. */
  get api() {
    return this.#resources;
  }

  /** The tree's namespace for this mesh node. `NebulaClient.orgTree` is the Client's own mesh node's. */
  get orgTree() {
    return this.#orgTree;
  }

  #buildResources() {
    const resources = {
      /**
       * The factory's debounced v-model path: enqueue a debounced update of the
       * resource's CURRENT (optimistic) store value. The optimistic paint has
       * already landed in the store (the factory's synced-state middleware writes
       * the value first, then calls this); `write` only drives WHEN the
       * transaction submits — quiet/maxWait windows, serial-per-resource
       * buffering, connection gating. `preWriteValue` is the first-divergence
       * baseline (the value the store held before the first keystroke of the
       * burst). Delegates to the engine's debounce queue.
       */
      write: (
        resourceType: string,
        resourceId: string,
        opts?: { quietMs?: number; preWriteValue?: unknown },
      ): void => {
        this.#engine.write(resourceType, resourceId, opts);
      },

      /**
       * Subscribe to a resource. Returns a `using`-compatible
       * {@link ResourceSubscription} handle synchronously; the resource joins the list
       * at once, and the next batch to start names it. `.snapshot` resolves once that
       * batch's step is applied, with the copy the step left (later updates write
       * through to bound state but do not re-resolve). A resource the tab already
       * holds resolves with its copy. Each call increments the per-`(rt, rid)` handle
       * refcount; `[Symbol.dispose]()` decrements (per-handle, idempotent), and the
       * resource leaves the list only when the last handle releases.
       */
      subscribe: (resourceType: string, resourceId: string): ResourceSubscription => {
        const refused = this.#refuseResourceSubscribe('subscribe', resourceType, resourceId);
        if (refused) return refused;
        this.#holdResource(resourceType, resourceId);
        return this.#handedOut(this.#resourceHandle(resourceType, resourceId, this.#subscribeResource(resourceType, resourceId)));
      },

      /**
       * Create a resource and subscribe to it in one call. Returns a `using`-compatible
       * {@link ResourceSubscription} **synchronously** — refcount + `[Symbol.dispose]`
       * behave exactly as {@link resources.subscribe} — but the resource joins the list
       * only once the `create` transaction commits, so `.snapshot` resolves with the
       * freshly-created snapshot, where a plain `subscribe` made first would resolve
       * `null` and then hear the create. If the create does
       * NOT commit (already exists, permission, validation), `.snapshot` **rejects**
       * with the transaction's Error — use plain `subscribe` for a resource that already exists.
       *
       * Pure client-side sequencing over the two existing primitives (`transaction`
       * then `subscribe`); no special server path, and both go to the mesh node the
       * surface names, as its every other resource call does. Disposing before the
       * create lands cancels the pending subscription (the already-submitted create
       * is not unwound). A create that does not commit rejects `.snapshot` with the
       * transaction's own Error.
       */
      createAndSubscribe: (
        resourceType: string,
        resourceId: string,
        nodeId: string,
        value: unknown,
      ): ResourceSubscription => {
        const refused = this.#refuseResourceSubscribe('createAndSubscribe', resourceType, resourceId, nodeId);
        if (refused) return refused;
        this.#holdResource(resourceType, resourceId);
        let disposed = false;
        const snapshot = (async (): Promise<Snapshot | null> => {
          // A create that did not commit rejects `snapshot` with the transaction's own Error.
          await resources.transaction({
            [resourceId]: { op: 'create', typeName: resourceType, nodeId, value },
          });
          if (disposed) return null; // disposed before the create landed — don't arm the subscription
          return this.#subscribeResource(resourceType, resourceId);
        })();
        return this.#handedOut(this.#resourceHandle(resourceType, resourceId, snapshot, () => { disposed = true; }));
      },

      /**
       * Ad-hoc read of a resource. Each call gets its own `requestId`; concurrent
       * reads to the same `(rt, rid)` are independently correlated. Does NOT
       * write to bound state — `read` is for scripting / ad-hoc inspection.
       * Use `subscribe` for reactive UIs.
       */
      read: (resourceType: string, resourceId: string, options?: ReadOptions): Promise<Snapshot | null> => {
        return this.#readResource(resourceType, resourceId, options);
      },

      /**
       * Read once the current resources a query names: every result's snapshot as it stood when the
       * read began, by latest write, oldest first, or none. A long result arrives in pages, and this
       * resolves after the last. Nothing is subscribed, so nothing arrives later, and the snapshots
       * do NOT enter the store. Subscribe to what stays on screen and can change
       * (`subscribeCurrent`); read once what will not change or will not stay. Rejects, never
       * throws (ADR-026): with `PermissionDeniedError` naming the query's node for a person who
       * cannot read it, with `QueryError` for a query either side refuses, and with
       * `InvalidArgumentError` for a type of an app's where the call carries no version.
       */
      queryCurrent: async (query: QueryDescriptor): Promise<QueryReadResult> => this.#queryOnce('current', query),

      /** {@link queryCurrent} of each resource's latest snapshot, a tombstone or not. */
      queryLatest: async (query: QueryDescriptor): Promise<QueryReadResult> => this.#queryOnce('latest', query),

      /** {@link queryCurrent} of each deleted resource, as its tombstone. */
      queryDeleted: async (query: QueryDescriptor): Promise<QueryReadResult> => this.#queryOnce('deleted', query),

      /**
       * {@link queryCurrent} of every snapshot the filter matches, past versions and tombstones
       * among them: the call adds no clause, so its filter says which. A filter that names neither
       * `resourceId` nor `'meta.latest': true` reads the type's whole history under the node, and
       * sets `allowScan`.
       */
      querySnapshots: async (query: QueryDescriptor): Promise<QueryReadResult> => this.#queryOnce('snapshots', query),

      /**
       * Submit a transaction. Resolves `{ kind: 'committed', resources }` only when every op
       * committed, and rejects otherwise (ADR-026): with `TransactionRefusedError` carrying each op's
       * fate when the host refused one or a conflict did not end with the caller's value written, a
       * `TimeoutError`, the send's own Error, an `OntologyStaleError`, or an `InvalidArgumentError` for
       * an op other than a create that names no version and has none in the local store. Per-resource
       * detail is delivered first to the per-type `onTransactionResourceResolution` handler (or the
       * per-call override). `ops` is keyed by `resourceId`.
       *
       * A write made while offline stays pending by design, with no timeout running, and settles
       * after the connection returns (ADR-026 § *A write waits while the Client is offline*).
       */
      transaction: (
        ops: Record<string, OperationDescriptor>,
        options?: TransactionOptions,
      ): Promise<TransactionOutcome> => {
        // An empty transaction commits nothing, so it settles at once; sent through the queue it
        // would occupy no key and never conclude.
        if (typeof ops !== 'object' || ops === null) {
          return Promise.reject(new InvalidArgumentError('transaction takes its ops keyed by resource id, and this is no object'));
        }
        if (Object.keys(ops).length === 0) return Promise.resolve({ kind: 'committed', resources: {} });
        try {
          this.#refuseVersionOption('transaction', options);
          for (const op of Object.values(ops)) this.#versionFor('transaction', op?.typeName);
        } catch (err) {
          return Promise.reject(err);
        }
        const engineOps: Record<string, { rt: string } & EngineOp> = {};
        for (const [rid, op] of Object.entries(ops)) {
          // resourceType === typeName (the store path is resources.{typeName}.{rid}). The engine
          // derives each version and rejects an op with none before anything paints.
          engineOps[rid] = { rt: op?.typeName, ...op } as { rt: string } & EngineOp;
        }
        return this.#engine.transactionOps(engineOps, {
          onTransactionResourceResolution: options?.onTransactionResourceResolution,
          maxRetries: options?.maxRetries,
        });
      },

      /**
       * Register a per-type resolution handler (api-reference
       * § onTransactionResourceResolution) — replaces the shipped `onETagConflict`.
       * The handler returns a `ConflictResolverVerdict` on `'conflict-pending'`
       * and reacts to terminal branches for UX side-effects. Later registrations
       * replace earlier ones (per-type, single handler).
       */
      onTransactionResourceResolution: (
        resourceType: string,
        handler: ResourceHandler,
        options?: { maxRetries?: number },
      ): void => {
        this.#engine.onTransactionResourceResolution(resourceType, handler, { maxRetries: options?.maxRetries });
      },

      /**
       * Runtime per-type debounce override (quiet / maxWait windows). Normal
       * config is ontology-declared; this is the escape hatch.
       */
      transactionDebounce: (
        resourceType: string,
        opts: { quietMs?: number; maxWaitMs?: number },
      ): void => {
        this.#engine.transactionDebounce(resourceType, opts);
      },

      /**
       * Release a subscription. **Equivalent to one `[Symbol.dispose]()`** on a
       * {@link ResourceSubscription} handle — decrements the per-`(rt, rid)` handle
       * refcount, and the resource leaves the list only when the last handle releases.
       * Use this standalone form when the subscribe and release sites legitimately
       * differ; otherwise prefer the `using` handle.
       */
      unsubscribe: (resourceType: string, resourceId: string): void => {
        this.#disposeSubscription(resourceId);
      },

      /**
       * Subscribe to the current resources of one type under one node that match a filter, such as
       * `{ typeName: 'Deal', nodeId, filter: { 'value.stage': 'open' } }`. Returns a
       * `using`-compatible {@link QuerySubscription} synchronously, keyed by the canonical
       * `queryHash` the client computes itself. The query joins the list at once, the next batch
       * reads its whole result in pages, and `ready` resolves once that batch's step holds it, each
       * snapshot in the store's entry for its resource. A later batch brings what changed. A query
       * the host refuses rejects `ready` with the host's message, and a subscribe made after that
       * refusal reads the query again under a `ready` of its own. A person who cannot read the
       * query's node is refused with `PermissionDeniedError` naming it. One who loses `read` later
       * ends the subscription, with that Error as the handle's `readError`. Refcounted: the query
       * leaves the list when its last handle's `[Symbol.dispose]()` runs.
       */
      subscribeCurrent: (query: QueryDescriptor): QuerySubscription => this.#handedOut(this.#subscribeList('current', query)),

      /** {@link subscribeCurrent} of each resource's latest snapshot, a tombstone or not. */
      subscribeLatest: (query: QueryDescriptor): QuerySubscription => this.#handedOut(this.#subscribeList('latest', query)),

      /**
       * {@link subscribeCurrent} of each deleted resource, as its tombstone, which sits in the store
       * at its type and id. A delete enters it and an undelete leaves it, with the change that
       * caused it.
       */
      subscribeDeleted: (query: QueryDescriptor): QuerySubscription => this.#handedOut(this.#subscribeList('deleted', query)),

      /**
       * Invite people onto nodes of this host's org tree. Each invitee names every grant the invite
       * gives them, `{ email, grants: [{ nodeId, permission }] }`: DAG grants, never `scopeAdmin`. The
       * caller needs `admin` at each node named. Distinct from the Client's own `invite`, which
       * reaches the Registry and invites into a SCOPE; the `resources.` prefix tells them apart. Resolves with the submission ack; each invitee's row
       * reaches the members panel through its query subscription. Retried while the host installs its
       * ontology, which it answers before writing anything.
       */
      invite: (invitees: NodeInvitee[]): Promise<NodeInviteAck> =>
        this.#inviteToNodes(invitees),

      /**
       * Erase a `.dev` Star's test data: every Resource, node, grant and subscription, and the
       * installed ontology. Memberships survive, so a persona is still a member afterwards, with
       * no grants. The caller needs dominion over the Star, and any other Star refuses. This
       * client's own subscriptions are dropped with the rest, and it takes them again.
       */
      resetDevData: (): Promise<void> =>
        this.#hostCallAsync<void>(this.#client.ctn<ResourcesHostNode>().resources.resetDevData()),

      /**
       * The permission the person on this page holds at `nodeId` of the page's own mesh node,
       * worked out in the tab with no call, from the tree and the claims the Client holds:
       * `'admin'` everywhere for one who holds dominion over the page's host, as the host lets such
       * an admin act with no grant; otherwise their best grant at the node or above it, a grant to
       * `anyone` counted beside their own. `undefined` until this tab holds the tree, before the
       * first token included, so a page waits rather than decides. `null` where they hold nothing,
       * and where the tree has no such node. It answers for the page's own mesh node alone, since that is
       * the one tree the Client holds; a call to another mesh node is made and left to fail. Read
       * inside a `computed`, it follows the store's tree. The host still checks every call, so this
       * decides what a page offers and never what a call may do.
       */
      /**
       * A file's bytes, stored and read back through the page's own host (`client-files.ts`). Only
       * the Client's own mesh node signs a ticket the page's host takes, so no surface `at` hands
       * back carries it.
       */
      files: {
        upload: (...args: Parameters<ClientFiles['upload']>) => this.#clientFiles().upload(...args),
        url: (...args: Parameters<ClientFiles['url']>) => this.#clientFiles().url(...args),
      },

      permissionAt: (nodeId: string): PermissionTier | null | undefined => {
        const claims = this.#client.claims as Readonly<AuthClaims> | null;
        const nodes = this.#treeSource ? this.#treeSource() : this.#treeNodes();
        if (!claims?.sub || !nodes) return undefined;
        const view = buildOrgTreeView(nodes);
        if (!nodeOf(view, nodeId)) return null;
        if (this.#holdsDominionHere(claims as AuthClaims)) return 'admin';
        return getEffectivePermission(view, claims.sub, nodeId);
      },
    };
    return resources;
  };

  /** The queries already told that their filter names who last wrote a resource, by hash. */
  readonly #writerWarned = new Set<string>();

  #files?: ClientFiles;

  /** `resources.files`, built at its first use. */
  #clientFiles(): ClientFiles {
    return this.#files ??= new ClientFiles({
      tickets: (request) => this.#fileTickets(request),
      whenWritesSettle: (resourceId) => this.#engine.whenSettled(resourceId),
      origin: () => {
        const base = this.#http?.baseUrl ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
        if (!base) throw new InvalidArgumentError('resources.files needs the Client\'s baseUrl outside a browser');
        return base.replace(/\/$/, '');
      },
      fetch: (input, init) => (this.#http?.fetch ?? fetch)(input, init),
    });
  }

  /** `resources.files.tickets` at this mesh node, under the page's version (ADR-024). Each repeat signs afresh, so it is idempotent. */
  async #fileTickets(request: FileTicketsRequest): Promise<FileTicketsAnswer> {
    const version = this.#version;
    const outcome = await this.#versioned(() => this.#hostCallAsync<FileTicketsAnswer>(
      this.#client.ctn<ResourcesHostNode>().resources.files.tickets(version, request), { idempotent: true }));
    if ('stale' in outcome) throw outcome.stale;
    return outcome.value;
  }

  /**
   * Say in the page's console, once per query, that a filter naming `meta.recordedClaims.sub` or
   * `.profileId` answers who last changed a resource and never whose it is. The host says the same
   * when it refuses such a filter for want of an index; this reaches the one that compiles.
   */
  #warnWriterFilter(queryHash: string, query: QueryDescriptor): void {
    const path = writerPathIn(query?.filter);
    if (path === undefined) return;
    if (this.#writerWarned.has(queryHash)) return;
    this.#writerWarned.add(queryHash);
    console.warn(`A query of ${query.typeName} filters by ${writerNote(path)}`);
  }

  /**
   * Hold `query` live as `call` reads it: the body every subscribe call shares. A query either
   * side would refuse answers a handle whose `ready` has rejected, so nothing here throws.
   */
  #subscribeList(call: ListCall, query: QueryDescriptor): QuerySubscription {
    let queryHash: string;
    try {
      queryHash = this.#hashOf(call, query);
      this.#versionFor(READ_MEMBERS[call].subscribe, query.typeName);
    } catch (err) {
      return refusedQueryHandle(err);
    }
    let entry = this.#queryEntries.get(queryHash);
    const full = entry ? undefined : this.#refuseFull();
    if (full) return refusedQueryHandle(full);
    this.#warnWriterFilter(queryHash, query);
    if (!entry) {
      entry = { call, query, queryHash, resourceIds: new Set(), refcount: 0, ready: pendingReady(), listeners: new Set() };
      this.#queryEntries.set(queryHash, entry);
      this.#owe();
    }
    entry.refcount++;
    const e = entry;
    const ready = this.#readyFor(e);
    let disposed = false;
    return {
      ready,
      get resourceIds() { return e.answered && !e.readError ? [...e.resourceIds] : undefined; },
      get readError() { return e.readError; },
      onChange: (cb: () => void): void => { if (!e.readError) e.listeners.add(cb); },
      [Symbol.dispose]: (): void => {
        if (disposed) return; // per-handle idempotent
        disposed = true;
        this.#disposeQuerySubscription(e);
      },
    };
  }

  /**
   * The `ready` a caller asking for a query now waits on. When the batch that last read the query
   * whole was refused, the caller gets a `ready` of its own, and a batch reads it again. A handle
   * handed out before the refusal keeps its rejection.
   */
  #readyFor(entry: QueryEntry): Promise<void> {
    if (entry.refusal !== undefined && entry.ready.settled) {
      entry.ready = pendingReady();
      this.#owe();
    }
    return entry.ready.promise;
  }

  /**
   * Read a query once as `call` reads it, a page at a time, until a page carries no cursor, and
   * answer every result by latest write, oldest first. Past {@link LARGE_QUERY_BYTES} received it
   * warns in the page's console, where the person whose page is slow looks, measuring each value
   * as the host stores it. Throws what {@link #hashOf} throws, which the async caller rejects with.
   */
  async #queryOnce(call: ReadCall, query: QueryDescriptor): Promise<QueryReadResult> {
    this.#warnWriterFilter(this.#hashOf(call, query), query);
    const version = this.#versionFor(READ_MEMBERS[call].query, query.typeName);
    const snapshots: QueryReadResult['snapshots'] = [];
    let cursor: string | undefined;
    let bytes = 0;
    do {
      const page = cursor;
      const door = this.#client.ctn<ResourcesHostNode>().resources;
      const outcome = await this.#versioned(() => this.#hostCallAsync<QueryPage>(door[READ_MEMBERS[call].query](version, query, page), { idempotent: true }));
      if ('stale' in outcome) throw outcome.stale;
      // A person who cannot read the node is refused, naming it (ADR-008, ADR-026).
      if (outcome.value.deniedNodes) throw new PermissionDeniedError('read', query.nodeId);
      const before = bytes;
      for (const snapshot of outcome.value.snapshots) {
        snapshots.push(snapshot);
        bytes += stringify(snapshot.value).length;
      }
      if (before <= LARGE_QUERY_BYTES && bytes > LARGE_QUERY_BYTES) {
        console.warn(
          `A query read of ${query.typeName} under the node ${query.nodeId} has received ${bytes} bytes, `
          + 'which takes seconds to arrive. Keep a list to what the page shows, with its filter or by querying at a lower node');
      }
      cursor = outcome.value.cursor;
    } while (cursor);
    snapshots.sort((a, b) => (a.meta.validFrom < b.meta.validFrom ? -1 : a.meta.validFrom > b.meta.validFrom ? 1
      : a.resourceId < b.resourceId ? -1 : a.resourceId > b.resourceId ? 1 : 0));
    return { snapshots };
  }

  async #inviteToNodes(invitees: NodeInvitee[]): Promise<NodeInviteAck> {
    const version = this.#version;
    const outcome = await this.#versioned(() => this.#hostCallAsync<NodeInviteAck>(this.#client.ctn<ResourcesHostNode>().resources.invite(version, invitees)));
    if ('stale' in outcome) throw outcome.stale;
    return outcome.value;
  }

  /**
   * Org/permission-tree MUTATIONS (api-reference § client.orgTree), and two reads, `getState()` and
   * `checkPermission()`. A page reads the tree as the `_OrgNode` resources of the tree's query,
   * which its store holds read-only.
   * Each mutator fires a resilient `call()`
   * ({@link #orgTreeMutate} → `callAsync`) through the host's `resources` door, where a stale
   * answer is decided as a data-op's is ({@link #treeCall}), and returns a
   * resilient Promise — reject-on-failure, NO optimistic local write-through (the node's own
   * push, sent to the writer's tab too, is the only store update path). `callAsync`
   * holds the Promise in-heap keyed by callId and its delivery re-resolves to the
   * current socket, so a WS reconnect or tab freeze no longer strands it (a
   * local Promise over one-way fire + re-resolvable fire-back, NOT a socket-bound
   * awaited RPC); a lost RESULT rejects on `callAsync`'s default timeout rather
   * than hanging, and a reload reads the tree again.
   * `ensureNode` takes a **client-supplied** nodeId (a v4 UUID) and creates the node only where
   * that id is absent, so a dropped or repeated call is safe: a new socket sends it again, and it
   * resolves with the node as it stands, rejecting only where no node can be there (ADR-026). The
   * other mutators are not sent again, since a repeat landing late could undo a change someone else
   * made while this Client was away.
   */
  #buildOrgTree() {
    const orgTree = {
      ensureNode: (nodeId: string, parentNodeId: string, slug: string, label: string, grants?: NodeGrant[]): Promise<EnsureNodeResult> =>
        this.#orgTreeMutate(this.#treeDoor().ensureNode(nodeId, parentNodeId, slug, label, grants), { idempotent: true }),
      addEdge: (parentNodeId: string, childNodeId: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().addEdge(parentNodeId, childNodeId)),
      removeEdge: (parentNodeId: string, childNodeId: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().removeEdge(parentNodeId, childNodeId)),
      reparentNode: (childNodeId: string, oldParentId: string, newParentId: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().reparentNode(childNodeId, oldParentId, newParentId)),
      deleteNode: (nodeId: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().deleteNode(nodeId)),
      undeleteNode: (nodeId: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().undeleteNode(nodeId)),
      renameNode: (nodeId: string, newSlug: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().renameNode(nodeId, newSlug)),
      relabelNode: (nodeId: string, newLabel: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().relabelNode(nodeId, newLabel)),
      setPermission: (nodeId: string, targetSub: string, level: PermissionTier): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().setPermission(nodeId, targetSub, level)),
      revokePermission: (nodeId: string, targetSub: string): Promise<void> =>
        this.#orgTreeMutate(this.#treeDoor().revokePermission(nodeId, targetSub)),
      /**
       * The tree's nodes, keyed by node id, each as its `_OrgNode` resource: what a page's
       * `store.resources._OrgNode` holds, and what the host's own `getState()` answers, so code
       * written for either reads one shape. On a page it resolves once the tree's query is ready,
       * with the store's own object where a store is bound, which refuses a write. With no store it
       * resolves a copy, so a write to it changes nothing the Client holds.
       */
      getState: async (): Promise<OrgNodes> => {
        await this.#openTree();
        return this.#treeSource?.() ?? structuredClone(this.#treeNodes()) ?? {};
      },
      /**
       * Whether `sub` holds the permission `tier` at `nodeId`, through a grant there or above it,
       * answered from the nodes {@link getState} resolves by the function the host's own check
       * calls. It reads grants alone, so a scope admin holding none gets `false` though the host
       * lets them act; a page choosing what to offer its viewer reads
       * `client.resources.permissionAt`. It rejects with `NodeNotFoundError` for a node the tree
       * does not hold.
       */
      checkPermission: async (nodeId: string, tier: PermissionTier, sub: string): Promise<boolean> => {
        if (typeof sub !== 'string' || sub === '') {
          throw new InvalidArgumentError('checkPermission names whose permission it checks, and no sub was given');
        }
        if (typeof nodeId !== 'string' || nodeId === '') {
          throw new InvalidArgumentError('A node id is required, and none was given');
        }
        const view = buildOrgTreeView(await orgTree.getState());
        if (!nodeOf(view, nodeId)) throw new NodeNotFoundError(nodeId);
        return resolvePermission(view, sub, nodeId, tier);
      },
      /**
       * Hold the tree's query and answer its `ready`. A page's factory calls it at its start;
       * anything that must wait for the tree awaits what it answers.
       */
      open: (): Promise<void> => this.#openTree(),
    };
    return orgTree;
  };

  /** Where a bound store keeps the tree's nodes, set by the factory, so `getState` answers the
   *  page's own reactive object. */
  #treeSource: (() => OrgNodes | undefined) | undefined;

  /** The factory's reader of its store's `_OrgNode` entries, which `orgTree.getState()` answers. */
  setTreeSource(source: (() => OrgNodes | undefined) | null): void {
    this.#treeSource = source ?? undefined;
  }

  /**
   * A handle already refused, for a resource subscribe the page refuses itself: an empty type, id
   * or, for a create, node, or an app's type the page holds no version for. Decided before anything is held or sent. `undefined` when the
   * subscribe may go ahead.
   */
  #refuseResourceSubscribe(operation: string, resourceType: string, resourceId: string, nodeId?: string): ResourceSubscription | undefined {
    try {
      if (typeof resourceType !== 'string' || resourceType === '' || typeof resourceId !== 'string' || resourceId === '') {
        throw new InvalidArgumentError(`${operation} takes a resource type and a resource id, each a non-empty string`);
      }
      if (operation === 'createAndSubscribe' && (typeof nodeId !== 'string' || nodeId === '')) {
        throw new InvalidArgumentError('createAndSubscribe takes the node the resource is created under, a non-empty string');
      }
      const subscribed = this.#subscriptionRegistry.get(this.#key(resourceId));
      if (subscribed && subscribed.resourceType !== resourceType) {
        throw new InvalidArgumentError(`${operation} names ${resourceId} as a ${resourceType}, and this page holds it as a ${subscribed.resourceType}`);
      }
      const full = subscribed ? undefined : this.#refuseFull();
      if (full) throw full;
      this.#versionFor(operation, resourceType);
      return undefined;
    } catch (err) {
      return refusedResourceHandle(err);
    }
  }

  /**
   * The refusal of one more subscription past {@link SYNC_SUBSCRIPTIONS_MAX}, which the host
   * refuses as a whole batch; `undefined` while there is room. It counts every resource held by id
   * and every list held, so a batch, which names no more than those, names no more than the cap.
   */
  #refuseFull(): Error | undefined {
    if (this.#subscriptionRegistry.size + this.#queryEntries.size < SYNC_SUBSCRIPTIONS_MAX) return undefined;
    // No `retryable`: only the page disposing of another subscription helps.
    return createQuotaExceededError(`A page holds at most ${SYNC_SUBSCRIPTIONS_MAX} subscriptions at one mesh node. Dispose of one before subscribing to another`, false);
  }

  /** The subscribes waiting on `key`, taken off the list for the caller to settle. */
  #takePending(key: SubscribeKey): PendingSubscribe[] {
    const attempts = this.#pendingSubscribes.get(key) ?? [];
    this.#pendingSubscribes.delete(key);
    return attempts;
  }

  /** Count one more handle on `(rt, rid)`, creating the key's subscription state with the first. */
  #holdResource(resourceType: string, resourceId: string): void {
    const key = this.#key(resourceId);
    this.#subscribeRefcount.set(key, (this.#subscribeRefcount.get(key) ?? 0) + 1);
    if (!this.#resourceAccess.has(key)) {
      this.#resourceAccess.set(key, { answered: false, listeners: new Set() });
    }
  }

  /**
   * One {@link ResourceSubscription} over `(rt, rid)`'s shared subscription state. `onChange`
   * callbacks belong to the handle that registered them and go when it is disposed; `onDispose`
   * runs first, for a caller with its own disposal state. Disposing a handle whose subscription a
   * denial ended releases nothing, so a newer subscription to the same resource stays held.
   */
  #resourceHandle(
    resourceType: string,
    resourceId: string,
    snapshot: Promise<Snapshot | null>,
    onDispose?: () => void,
  ): ResourceSubscription {
    const key = this.#key(resourceId);
    const access = this.#resourceAccess.get(key)!;
    const mine: Array<() => void> = [];
    let disposed = false;
    return {
      snapshot,
      get readError() { return access.readError; },
      onChange: (cb: () => void): void => {
        if (disposed || access.readError) return;
        mine.push(cb);
        access.listeners.add(cb);
      },
      [Symbol.dispose]: (): void => {
        if (disposed) return; // per-handle idempotent
        disposed = true;
        onDispose?.();
        for (const cb of mine) access.listeners.delete(cb);
        if (this.#resourceAccess.get(key) === access) this.#disposeSubscription(resourceId);
      },
    };
  }

  /**
   * Decrement the per-`(rt, rid)` handle refcount; on the last release, take the resource off the
   * list, and the next batch drops its row. A subscribe still waiting resolves `null`, since no
   * handle holds it. Shared by handle `[Symbol.dispose]()` and the standalone `unsubscribe`.
   */
  #disposeSubscription(resourceId: string): void {
    const key = this.#key(resourceId);
    const n = this.#subscribeRefcount.get(key) ?? 0;
    if (n > 1) {
      this.#subscribeRefcount.set(key, n - 1);
      return; // other handles still hold it open
    }
    this.#subscribeRefcount.delete(key);
    this.#subscriptionRegistry.delete(key);
    this.#resourceAccess.delete(key);
    if (!this.#holdCount.has(key)) this.#held.delete(key);
    for (const attempt of this.#takePending(key)) attempt.resolve(null);
    this.#owe();
  }

  /**
   * Decrement a query subscription's refcount; on the last release drop what it holds and take it
   * off the list, and the next batch drops its row. Shared by the handle's `[Symbol.dispose]()`. An
   * entry a denial ended is no longer held, so its handles release nothing, and a newer
   * subscription to the query stays held.
   */
  #disposeQuerySubscription(entry: QueryEntry): void {
    const { queryHash } = entry;
    if (this.#queryEntries.get(queryHash) !== entry) return;
    if (entry.refcount > 1) { entry.refcount--; return; }
    this.#queryEntries.delete(queryHash);
    this.#setResult(entry, new Set());
    this.#owe();
  }

  /**
   * Subscribe to one resource by id: it joins the list, and the step of the first batch that names
   * it settles the Promise with the copy the step left. A resource the tab already holds a copy of,
   * with no subscribe waiting, resolves with that copy, which is as of the tab's moment. Rejects with
   * `PermissionDeniedError` for a resource its person cannot read, which ends the subscription, and
   * with the refusal of a batch refused as stale.
   */
  #subscribeResource(resourceType: string, resourceId: string): Promise<Snapshot | null> {
    const key = this.#key(resourceId);
    const subscribed = this.#subscriptionRegistry.has(key);
    this.#subscriptionRegistry.set(key, { resourceType, resourceId });
    const held = this.#held.get(key);
    if (subscribed && held && !this.#pendingSubscribes.has(key)) return Promise.resolve(held);
    return new Promise((resolve, reject) => {
      this.#pendingSubscribes.set(key, [...(this.#pendingSubscribes.get(key) ?? []), { resolve, reject }]);
      this.#owe();
    });
  }

  // ─── A live query's result ─────────────────────────────────────────

  /**
   * A list whose `ready` has resolved, refused by its host when it asked again: it stops updating,
   * since the host keeps no row for it. Written to the page's console as an error, where a person
   * whose list stopped looks, and which a `debug` line, written through `console.debug`, would not
   * reach without the console's verbose level.
   */
  #refusedWhileReady(entry: QueryEntry, error: unknown): void {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`A live query of ${entry.query.typeName} under the node ${entry.query.nodeId} was refused by its host `
      + `and no longer updates: ${reason}`);
  }

  /**
   * End a query its person cannot read: it leaves the live queries, holds nothing, and keeps the
   * Error as its handles' `readError`. One whose `ready` has not settled rejects it. One already ready
   * hands back its listeners, to be told once every list in the step has moved, and keeps none.
   * It leaves the list, so the next batch drops its row and no later batch names it: the page
   * subscribes again once its person can read the node.
   */
  #endQuery(entry: QueryEntry, error: Error): Array<() => void> {
    this.#queryEntries.delete(entry.queryHash);
    entry.readError = error;
    this.#setResult(entry, new Set(), false);
    const listeners = [...entry.listeners];
    entry.listeners.clear();
    if (entry.ready.settled) return listeners;
    entry.ready.settled = true;
    entry.ready.reject(error);
    return [];
  }

  /**
   * Hold `snapshot` as the server's copy of a resource a query holds, unless the copy is already
   * at a later version, and write it to the store's entry as a resource push is written.
   */
  #hold(typeName: string, resourceId: string, snapshot: Snapshot): void {
    const held = this.#held.get(this.#key(resourceId));
    if (held && held.meta.validFrom >= snapshot.meta.validFrom) return;
    this.#held.set(this.#key(resourceId), snapshot);
    this.#applyReadable(typeName, resourceId);
    this.#engine.notifyFanout(typeName, resourceId, snapshot as unknown as EngineSnapshot);
    // The durable Message supersedes any progress streamed for it.
    this.#streamingMessages.delete(resourceId);
  }

  /** Replace what a query holds, count each id's holders, and tell its listeners. */
  #setResult(entry: QueryEntry, ids: Set<string>, notify = true): void {
    const before = entry.resourceIds;
    entry.resourceIds = ids;
    for (const id of ids) if (!before.has(id)) this.#countHold(entry.query.typeName, id, +1);
    for (const id of before) if (!ids.has(id)) this.#countHold(entry.query.typeName, id, -1);
    if (!notify) return;
    for (const cb of entry.listeners) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
    }
  }

  #countHold(typeName: string, resourceId: string, by: 1 | -1): void {
    const held = this.#holdCount.get(this.#key(resourceId)) ?? { typeName, count: 0 };
    held.count += by;
    if (held.count > 0) {
      this.#holdCount.set(this.#key(resourceId), held);
      if (by === 1 && held.count === 1) this.#onHoldChange?.(typeName, resourceId, true);
      return;
    }
    this.#holdCount.delete(this.#key(resourceId));
    // A resource the tab also subscribes to by id keeps its copy, which its pushes move on.
    if (!this.#subscriptionRegistry.has(this.#key(resourceId))) this.#held.delete(this.#key(resourceId));
    this.#onHoldChange?.(typeName, resourceId, false);
  }

  /** Whether a live query holds the resource, so a read of its entry needs no subscription of its own. */
  isHeldByQuery(resourceId: string): boolean {
    return this.#holdCount.has(this.#key(resourceId));
  }

  /** Whether the page holds a subscription to the one resource, its own or the store's. */
  isSubscribed(resourceType: string, resourceId: string): boolean {
    return this.#subscriptionRegistry.has(this.#key(resourceId));
  }

  /**
   * The store's hook, told when a live query comes to hold a resource and when the last one lets
   * it go, so it subscribes to a resource exactly while something reads it and no query holds it.
   * Single-handler; a later call replaces it.
   */
  setQueryHoldListener(handler: ((typeName: string, resourceId: string, held: boolean) => void) | null): void {
    this.#onHoldChange = handler;
  }

  /** @internal Test-only — the server's copy of a resource a live query holds or the tab subscribes to by id. */
  _heldForTest(resourceId: string): Snapshot | undefined { return this.#held.get(this.#key(resourceId)); }

  /**
   * Hold the tree's query, as a page's factory does at its start, and answer its `ready`. The
   * tree's nodes are a platform type, so a Client holds its tree with a version or without. The
   * handle is this Client's own and is kept for its life, so the tree stays held while lists come
   * and go. A call after the tree's first read was refused reads it again, as a subscribe would.
   */
  #openTree(): Promise<void> {
    this.#treeHandle ??= this.api.subscribeCurrent(ORG_TREE_QUERY);
    const entry = this.#queryEntries.get(TREE_HASH);
    // A tree query that has ended answers the error it ended with.
    return entry ? this.#readyFor(entry) : this.#treeHandle.ready;
  }

  /** The tree's nodes this tab holds, keyed by node id, or `undefined` until its query has read. */
  #treeNodes(): OrgNodes | undefined {
    const entry = this.#queryEntries.get(TREE_HASH);
    if (!entry || !entry.answered) return undefined;
    const nodes: OrgNodes = {};
    for (const nodeId of entry.resourceIds) {
      const held = this.#held.get(this.#key(nodeId));
      if (held) nodes[nodeId] = { value: held.value as OrgNodeValue, meta: held.meta };
    }
    return nodes;
  }

  // ─── Batches ──────────────────────────────────────────────────────

  /**
   * Owe this host a batch, and start it once the task that asked has run, so the subscribes a view
   * makes in one task go in one batch. A batch already running finishes first, and the batch owed
   * then names the list as it stands.
   */
  #owe(): void {
    this.#batchOwed = true;
    queueMicrotask(() => this.#startBatch());
  }

  /** Start the batch owed, unless one runs or the Client has no socket. Writes are held from here
   *  until the batch's step. A batch with nothing to do is not sent: it would name no subscription
   *  and read nothing once, at a host that holds no row of this tab's. */
  #startBatch(): void {
    if (this.#batchOwed && this.#stoppedWith) {
      this.#batchOwed = false;
      this.#refuseOwed(this.#stoppedWith);
      return;
    }
    if (!this.#batchOwed || this.#batch || this.#client.connectionState !== 'connected') return;
    this.#batchOwed = false;
    const owed = [...this.#carried, this.#next];
    this.#carried = [];
    this.#next = newOwed();
    if (!this.#hasWork(owed)) {
      this.#holdWrites(false);
      for (const o of owed) o.done.resolve(new Map());
      return;
    }
    const batch: Batch = { owed, pages: [] };
    this.#batch = batch;
    this.#holdWrites(true);
    void this.#runBatch(batch);
  }

  /** How many batches with this host a dropped connection cut off in a row. */
  get batchesCutOff(): number {
    return this.#batchesCutOff;
  }

  /** Count a batch a dropped connection cut off. From the {@link BATCHES_CUT_OFF_NOTICE}th in a
   *  row each is logged at `error`, which the debug package prints whatever `DEBUG` selects. */
  #countCutOff(batch: Batch): void {
    this.#setCutOffs(this.#batchesCutOff + 1);
    if (this.#batchesCutOff < BATCHES_CUT_OFF_NOTICE) return;
    const host = this.#node === OWN ? this.#ownAddress.known() : this.#node;
    log.error('batch cut off again', { host, count: this.#batchesCutOff, pagesDiscarded: batch.pages.length });
  }

  #setCutOffs(count: number): void {
    if (count === this.#batchesCutOff) return;
    this.#batchesCutOff = count;
    this.#onCutOffsChange();
  }

  /** End a batch before its step: the next batch owes what it owed. */
  #cutOff(batch: Batch): void {
    this.#batch = undefined;
    this.#carried.push(...batch.owed);
    this.#batchOwed = true;
  }

  /** Whether a batch owing `owed` has anything to do: a subscription to name, a resource to read
   *  once, or rows the host may hold. A query whose last read was refused is not named until a
   *  subscribe asks for it again. */
  #hasWork(owed: BatchOwed[]): boolean {
    if (this.#mayHoldRows || this.#subscriptionRegistry.size > 0 || owed.some((o) => o.readOnce.size > 0)) return true;
    for (const entry of this.#queryEntries.values()) if (entry.refusal === undefined || !entry.ready.settled) return true;
    return false;
  }

  /**
   * The list as it stands, in the shape a batch's first page sends. A query the tab holds no whole
   * result of yet, or one asked for again after a refusal, is read whole, and so is a resource whose
   * subscribe waits or whose copy the tab lacks. A query whose last read was refused is not named
   * until a subscribe asks for it again. A resource read once for a stale write is named only where
   * nothing else names it or holds it.
   */
  #listFor(batch: Batch): SentList {
    const queries: SentList['queries'] = [];
    for (const entry of this.#queryEntries.values()) {
      if (entry.refusal !== undefined && entry.ready.settled) continue;
      queries.push({ entry, whole: !entry.answered });
    }
    const byId: SentList['byId'] = [];
    for (const [key, { resourceType, resourceId }] of this.#subscriptionRegistry) {
      byId.push({ typeName: resourceType, resourceId, whole: this.#pendingSubscribes.has(key) || !this.#held.has(key) });
    }
    const named = new Set(byId.map((member) => member.resourceId));
    const readOnce = new Set<string>();
    for (const owed of batch.owed) {
      for (const resourceId of owed.readOnce) {
        if (!named.has(resourceId) && !this.#holdCount.has(this.#key(resourceId))) readOnce.add(resourceId);
      }
    }
    return { queries, byId, readOnce: [...readOnce] };
  }

  /**
   * Send one batch, page by page, and apply every page in one step after the last. Each page's call
   * hands the host the cursor the page before it handed back. A page passes no `idempotent`, since
   * an answer for a batch this tab no longer runs is dropped: a socket that dropped cut the batch
   * off, and the new connection sends a batch of its own from the tab's moment. A page answered
   * `checking` is not sent again once its batch is cut off, since the repeat would reach the host
   * after the new connection's batch and set the host's rows back to the old list.
   */
  async #runBatch(batch: Batch): Promise<void> {
    const current = () => this.#batch === batch;
    const sent = this.#listFor(batch);
    const version = this.#version;
    try {
      const pages = batch.pages;
      let request: SyncRequest = { ...(this.#moment === undefined ? {} : { moment: this.#moment }), subscriptions: subscriptionsOf(sent) };
      for (;;) {
        log.debug('sync', { page: pages.length + 1, subscriptions: request.subscriptions.length, moment: request.moment });
        const outcome = await this.#versioned(() => this.#hostCallAsync<SyncPage>(
          this.#client.ctn<ResourcesHostNode>().resources.sync(version, request), { timeoutMs: this.#subscribeTimeoutMs }), current);
        if (!current()) return;
        if ('stale' in outcome) { this.#endStale(batch, sent, outcome.stale); return; }
        const page = outcome.value;
        pages.push(page);
        this.#mayHoldRows = true;
        if (page.cursor === undefined) break;
        // A later page names only what the first page admitted, each as the first page took it.
        if (pages.length === 1) request = { ...request, subscriptions: subscriptionsOf(sent, page) };
        request = { ...request, endMoment: pages[0]!.endMoment, cursor: page.cursor };
      }
      const resources: Record<string, SyncResourceEntry> = Object.assign({}, ...pages.map((page) => page.resources));
      this.#applyBatch(sent, pages, resources);
      this.#batch = undefined;
      this.#batchFailures = 0;
      this.#holdWrites(false);
      const answers = readOnceAnswers(resources, sent.readOnce);
      for (const owed of batch.owed) owed.done.resolve(answers);
      // A message that arrived while the batch ran, of a moment later than the batch's end, owes one more.
      if (this.#latestHeard !== undefined && (this.#moment === undefined || this.#latestHeard > this.#moment)) this.#batchOwed = true;
      this.#latestHeard = undefined;
      this.#startBatch();
    } catch (error) {
      // A disconnect cut the batch off before its wait could end, so the batch is no longer current.
      if (!current()) return;
      // A timeout may have run on the host. A refusal of the call refuses each subscription the
      // batch added, as a stale version does, and the rest go again. A refusal that leaves nothing
      // to send is no failure: each subscription it ended has its answer.
      const retryable = (error as { retryable?: unknown } | undefined)?.retryable === true;
      if (retryable) this.#mayHoldRows = true;
      else this.#refuseAdded(sent, error instanceof Error ? error : new Error(String(error)));
      this.#cutOff(batch);
      if (!retryable && !this.#hasWork([...this.#carried, this.#next])) {
        this.#startBatch();
        return;
      }
      this.#batchFailures++;
      if (this.#batchFailures >= BATCH_FAILURE_LIMIT) {
        log.warn('batches keep failing, so the Client stops', { error, failures: this.#batchFailures });
        // The stop ends the batches owed and the writes they hold, through `onStopped`.
        this.#stopClient(new OutOfSyncError(`${BATCH_FAILURE_LIMIT} batches in a row failed, so this page stopped. Load it again.`));
        return;
      }
      log.warn('a batch failed, so it is sent again', { error, failures: this.#batchFailures });
      this.#startBatch();
    }
  }

  /**
   * A batch whose call was refused as stale: its host's version is not the page's (ADR-024), which
   * {@link #handleStale} already decided. The batch applies nothing. A `checking` answer past its
   * retries that names the page's own version sends nothing more: the host runs that version's hook,
   * and the close after the install starts the batch that fills the list. Any other rejects the
   * `ready` of each subscription the batch added, which is the stale signal, and a held
   * subscription keeps what the tab holds.
   */
  #endStale(batch: Batch, sent: SentList, stale: OntologyStaleError): void {
    this.#batch = undefined;
    for (const owed of batch.owed) owed.done.reject(stale);
    this.#holdWrites(false);
    if (stale.checking && stale.currentVersion === this.#ontologyVersion) return;
    this.#refuseAdded(sent, stale);
  }

  /** Reject what every batch owed and each subscription still waiting for its first answer, as a
   *  stop does: no batch will bring them. */
  #refuseOwed(refusal: Error): void {
    const owed = [...this.#carried, this.#next];
    this.#carried = [];
    this.#next = newOwed();
    for (const each of owed) each.done.reject(refusal);
    this.#refuseWaiting(refusal);
  }

  /** Reject the `ready` of each subscription still waiting for its first answer, as a stop does:
   *  no batch will bring one. A roster waiting for its first answer rejects too, since one made
   *  while away was never sent, and one sent has no socket left to answer it. */
  #refuseWaiting(refusal: Error): void {
    for (const entry of this.#queryEntries.values()) {
      if (entry.ready.settled) continue;
      entry.refusal = refusal;
      entry.ready.settled = true;
      entry.ready.reject(refusal);
    }
    for (const entry of this.#querySubscriberEntries.values()) {
      if (entry.ready.settled) continue;
      entry.ready.settled = true;
      entry.ready.reject(refusal);
    }
    for (const [key, { resourceType, resourceId }] of [...this.#subscriptionRegistry]) {
      if (this.#pendingSubscribes.has(key)) this.#endResource(resourceType, resourceId, refusal);
    }
  }

  /**
   * Reject the `ready` of each subscription a refused batch added, which no later batch names
   * until a subscribe asks again. A held subscription keeps what the tab holds.
   */
  #refuseAdded(sent: SentList, refusal: Error): void {
    for (const { entry, whole } of sent.queries) {
      if (!whole || this.#queryEntries.get(entry.queryHash) !== entry || entry.ready.settled) continue;
      entry.refusal = refusal;
      entry.ready.settled = true;
      entry.ready.reject(refusal);
    }
    for (const { typeName, resourceId } of sent.byId) {
      if (this.#pendingSubscribes.has(this.#key(resourceId))) this.#endResource(typeName, resourceId, refusal);
    }
  }

  /**
   * Make every change a batch's pages bring, at once. Each list's listeners are told only after
   * every list has its new result, so a listener reading two lists never sees one moved and the
   * other not. A subscription the tab let go or replaced while the batch ran is passed over, and
   * the batch its change owed drops or reads it.
   */
  #applyBatch(sent: SentList, pages: SyncPage[], resources: Record<string, SyncResourceEntry>): void {
    const queries = gatherQueries(pages);
    const byIdSent = new Set(sent.byId.map((member) => member.resourceId));
    const readOnce = new Set(sent.readOnce);

    // Each resource subscribed by id, through the Client's own path for a resource update, the one
    // every update takes, naming this mesh node so the update comes back here.
    for (const { typeName, resourceId, whole } of sent.byId) {
      const key = this.#key(resourceId);
      if (!this.#subscriptionRegistry.has(key)) continue;
      const answer = resources[resourceId];
      if (answer !== undefined) {
        if ('refused' in answer) { this.#endResource(typeName, resourceId, answer.refused); continue; }
        if ('deniedNodes' in answer) { this.#client.applyResourceUpdate(typeName, resourceId, { deniedNodes: answer.deniedNodes }, this.#keyNode); continue; }
        const update = 'patch' in answer ? this.#patchedCopy(resourceId, answer) : answer.snapshot;
        // An id names one resource, whatever type the subscribe named, and a batch names no type, so
        // a subscribe naming another type than the one stored is refused here. The refusal is the
        // caller's bad argument, so it files nothing in the store, and the batch it owes drops the row.
        if (update && update.meta.typeName !== typeName) {
          const refused = new InvalidArgumentError(`Resource type mismatch: '${resourceId}' is type '${update.meta.typeName}', requested '${typeName}'`);
          this.#endResource(typeName, resourceId, refused, { file: false });
          this.#owe();
          continue;
        }
        if (update !== undefined) this.#client.applyResourceUpdate(typeName, resourceId, update, this.#keyNode);
      }
      // A subscribe resolves with the copy the step left, the whole read the batch brought.
      if (!whole) continue;
      for (const attempt of this.#takePending(key)) attempt.resolve(this.#held.get(key) ?? null);
    }

    // Each resource a held query took in, or changed in place, with its new version.
    for (const [resourceId, answer] of Object.entries(resources)) {
      if (byIdSent.has(resourceId) || readOnce.has(resourceId) || 'refused' in answer || 'deniedNodes' in answer) continue;
      const snapshot = 'patch' in answer ? this.#patchedCopy(resourceId, answer) : answer.snapshot;
      if (snapshot) this.#hold(snapshot.meta.typeName, resourceId, snapshot);
    }

    const current = (entry: QueryEntry) => this.#queryEntries.get(entry.queryHash) === entry;
    const changed = new Set<QueryEntry>();
    const joined: QueryEntry[] = [];
    const ended: Array<() => void> = [];
    for (const { entry, whole } of sent.queries) {
      if (!current(entry)) continue;
      const answer = queries.get(entry.queryHash);
      if (answer?.deniedNodes) { ended.push(...this.#endQuery(entry, deniedError(answer.deniedNodes))); continue; }
      if (answer?.refused) {
        // One held refuses as it stops, and leaves the list. One added keeps a refusal its next
        // subscribe asks again after, and is named in no batch till then.
        if (entry.answered) {
          this.#refusedWhileReady(entry, answer.refused);
          ended.push(...this.#endQuery(entry, answer.refused));
        } else if (!entry.ready.settled) {
          entry.refusal = answer.refused;
          entry.ready.settled = true;
          entry.ready.reject(answer.refused);
        }
        continue;
      }
      let ids: Set<string>;
      if (whole || answer?.readWhole) {
        ids = new Set();
        for (const { resourceId, ...snapshot } of answer?.snapshots ?? []) {
          this.#hold(entry.query.typeName, resourceId, snapshot);
          ids.add(resourceId);
        }
      } else {
        // A list the batch moved nothing in, and whose resources it brought no change to, is left
        // alone, and its listeners hear nothing.
        if (!answer?.left.size && !answer?.entered.size && ![...entry.resourceIds].some((id) => resources[id] !== undefined)) continue;
        ids = new Set(entry.resourceIds);
        for (const id of answer?.left ?? []) ids.delete(id);
        for (const id of answer?.entered ?? []) ids.add(id);
      }
      this.#setResult(entry, ids, false);
      changed.add(entry);
      if (whole) joined.push(entry);
    }
    for (const entry of joined) {
      entry.answered = true;
      entry.refusal = undefined;
      if (entry.ready.settled) continue;
      entry.ready.settled = true;
      entry.ready.resolve();
    }
    for (const cb of [...[...changed].flatMap((entry) => [...entry.listeners]), ...ended]) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
    }
    const endMoment = pages[0]?.endMoment;
    if (endMoment !== undefined && (this.#moment === undefined || endMoment > this.#moment)) this.#moment = endMoment;
  }

  /** The tab's copy of a resource with a batch's patch applied, or nothing when the copy is not the
   *  version the patch was cut from. */
  #patchedCopy(resourceId: string, answer: { patch: MergePatch[]; previousValidFrom: string }): Snapshot | undefined {
    const base = this.#held.get(this.#key(resourceId));
    if (!base || base.meta.validFrom !== answer.previousValidFrom) {
      log.warn('a batch patched a version the tab did not hold', { resourceId, held: base?.meta.validFrom, cutFrom: answer.previousValidFrom });
      return undefined;
    }
    return patched(base, answer.patch);
  }

  /**
   * Hold this mesh node's writes from a batch's send until its step. A write already sent waits for
   * its answer. Each write the hold kept is sent once the step is applied, and its host decides it.
   * Releasing the hold sets the count of batches cut off back to zero.
   */
  #holdWrites(hold: boolean): void {
    if (hold === this.#writesHeld) return;
    this.#writesHeld = hold;
    if (hold) this.#engine.holdWrites();
    else {
      this.#engine.releaseWrites();
      this.#setCutOffs(0);
    }
  }

  /**
   * The server's copy of each resource a write's conflict check refused, for the conflict path to
   * run against: the engine's `serverCopies`. The tab is first brought to `latestMoment` by a batch,
   * unless it is there already: its moment is that or later, and its copy of each refused resource
   * is later than the moment the op named. A refused resource the tab keeps no copy of is read once
   * in that batch. A refusal that arrives while a batch runs is judged after that batch's step, as
   * a message is, since the step can bring the tab to the refusal's moment. A resource a query held
   * at the refusal can leave the query in a step, so a resource left with no copy is read once by
   * one more batch.
   */
  async #serverCopies(refused: RefusedResource[], latestMoment: string | undefined): Promise<Map<string, ServerCopy>> {
    const readAsked = new Set<string>();
    for (let batches = 1; ; batches++) {
      const running = this.#batch;
      if (running && !this.#canSkip(refused, latestMoment)) await running.owed.at(-1)!.done.promise;
      if (this.#canSkip(refused, latestMoment)) return this.#copiesOf(refused);
      const owed = this.#next;
      for (const { rid } of refused) {
        if (this.#copyOf(rid) !== undefined) continue;
        readAsked.add(rid);
        owed.readOnce.add(rid);
      }
      log.debug('a stale write asks for a batch', { latestMoment, moment: this.#moment, readOnce: [...owed.readOnce] });
      this.#owe();
      const copies = this.#copiesOf(refused, await owed.done.promise);
      // A resource read once and still without a copy ends with none: its host held nothing.
      if (batches >= 2 || refused.every(({ rid }) => copies.has(rid) || readAsked.has(rid))) return copies;
    }
  }

  /** Whether the tab is already where a refusal at `latestMoment` would bring it, for each refused resource. */
  #canSkip(refused: RefusedResource[], latestMoment: string | undefined): boolean {
    if (latestMoment === undefined || this.#moment === undefined || this.#moment < latestMoment) return false;
    return refused.every(({ rid, ifUnchangedSince }) => {
      const copy = this.#copyOf(rid);
      return copy !== undefined && (ifUnchangedSince === undefined || copy.meta.validFrom > ifUnchangedSince);
    });
  }

  /** The server's copy of a resource a live query holds or the tab subscribes to by id. */
  #copyOf(resourceId: string): Snapshot | undefined {
    const key = this.#key(resourceId);
    return this.#holdCount.has(key) || this.#subscriptionRegistry.has(key) ? this.#held.get(key) : undefined;
  }

  /** Each refused resource's copy: what a batch read once, else what the tab holds. */
  #copiesOf(refused: RefusedResource[], readOnce?: Map<string, Snapshot | ResourceDenied | null>): Map<string, ServerCopy> {
    const copies = new Map<string, ServerCopy>();
    for (const { rid } of refused) {
      const copy = readOnce?.get(rid) ?? this.#copyOf(rid);
      if (copy) copies.set(rid, copy as unknown as ServerCopy);
    }
    return copies;
  }

  /**
   * Subscribe to the live subscriber-LIST roster of `query` read as `subscribeCurrent` reads it: who
   * holds that current list — the STANDALONE watcher subscription (roster only; does NOT subscribe
   * to the query's DATA). Returns a `using`-compatible {@link SubscriberListSubscription}
   * whose `ready` resolves on the first roster push and whose `subscribers` holds the latest roster.
   * Refcounted (a 2nd subscribe of the same canonical query coalesces) + reconnect-safe (sent again on
   * every new connection, which the host answers with the roster as it stands). It goes to the mesh
   * node this instance holds resources for.
   */
  subscribeCurrentSubscribers(query: QueryDescriptor): SubscriberListSubscription {
    let queryHash: string;
    try {
      queryHash = this.#hashOf('current', query);
      // Refuses a type of the app's when this Client holds no version, before anything is kept.
      this.#versionFor('subscribeCurrentSubscribers', query.typeName);
    } catch (err) {
      return refusedRosterHandle(err);
    }
    let entry = this.#querySubscriberEntries.get(queryHash);
    if (!entry) {
      let resolve!: () => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
      entry = { query, subscribers: [], listeners: new Set(), refcount: 0, ready: { promise, resolve, reject, settled: false } };
      this.#querySubscriberEntries.set(queryHash, entry);
      this.#sendRoster(queryHash, entry);
    }
    entry.refcount++;
    const e = entry;
    let disposed = false;
    return this.#handedOut({
      ready: e.ready.promise,
      get subscribers() { return e.subscribers; },
      onChange: (cb: () => void): void => { e.listeners.add(cb); },
      [Symbol.dispose]: (): void => {
        if (disposed) return; // per-handle idempotent
        disposed = true;
        this.#disposeQuerySubscribersSubscription(queryHash);
      },
    });
  }

  /** Pass a handle a subscribe call is about to hand out to the store adapter's `onHandle`. */
  #handedOut<H extends Disposable>(handle: H): H {
    this.#storeAdapter.onHandle?.(handle);
    return handle;
  }

  #disposeQuerySubscribersSubscription(queryHash: string): void {
    const entry = this.#querySubscriberEntries.get(queryHash);
    if (!entry) return;
    if (entry.refcount > 1) { entry.refcount--; return; } // other handles still hold it open
    this.#querySubscriberEntries.delete(queryHash);
    this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.unsubscribeCurrentSubscribers(queryHash),
      this.#client.ctn<NebulaClient>().logRefusal('unsubscribeCurrentSubscribers'));
  }

  /**
   * The page's ontology version, which a call on a type of an app's carries, or the refusal of a
   * call that would carry none: `InvalidArgumentError`, thrown inside a public method's own refusal
   * path, so it never escapes at the call.
   *
   * A call on a platform type never asks, so a Client built with no version still holds its tree
   * and adds nodes to it. An app with no resources is a first-class app, and refusing at
   * CONSTRUCTION instead would stop a freshly generated app rendering at all. It did exactly that
   * until 2026-09-25, blanking the Studio preview on `<div id="app"></div>` with a mount-time
   * throw as the only trace. A call to any mesh node but the Client's own carries no version
   * either, since the page holds none that mesh node could compare, so it reaches only the
   * platform's types there (ADR-024).
   */
  requireOntologyVersion(operation: string): string {
    if (this.#version !== undefined) return this.#version;
    throw new InvalidArgumentError(this.#node === OWN
      ? `${operation} names a type of this app's, which needs an ontology version, and this client holds none. `
        + 'Define the app\'s data types in src/ontology/types.d.ts and build; an app that uses no resources runs fine without one.'
      : `${operation} names a type of an app's, and a call to another mesh node reaches only the platform's types, `
        + 'since it carries no ontology version');
  }

  /** Refuse a per-call `ontologyVersion` at any mesh node but the Client's own, whose calls carry none. */
  #refuseVersionOption(operation: string, options: { ontologyVersion?: string } | undefined): void {
    if (options?.ontologyVersion === undefined || this.#node === OWN) return;
    throw new InvalidArgumentError(`${operation} takes no ontologyVersion at another mesh node, whose calls carry none`);
  }

  async #readResource(
    resourceType: string,
    resourceId: string,
    options?: ReadOptions,
  ): Promise<Snapshot | null> {
    // `resourceType` does not cross the wire: the host reads by `resourceId` alone, since an id
    // names one resource there whatever its type. It says here whether the read needs a version.
    this.#refuseVersionOption('read', options);
    const version = options?.ontologyVersion ?? this.#versionFor('read', resourceType);
    // `callAsync` returns the snapshot (framework fire-back) — resilient across
    // reconnect/freeze, bounded by the default timeout. Concurrent reads are correlated by the
    // primitive's `callId`. A stale version is decided in `#handleStale` and rejects the read.
    const outcome = await this.#versioned(() => this.#hostCallAsync<Snapshot | null>(
      this.#client.ctn<ResourcesHostNode>().resources.read(version, resourceId), { idempotent: true },
    ));
    if ('stale' in outcome) throw outcome.stale;
    return outcome.value;
  }


  /**
   * The one place a stale answer is decided, wherever one arrives (ADR-024): the transaction,
   * read, subscribe, query and node-invite answers through {@link #versioned}, and a roster's
   * answers through {@link #onPushStale}. {@link decideStale} says what to do; this does
   * it. A reload goes through the app's `onShouldRefreshUI` behind a guard that records, in
   * `sessionStorage`, the version it reloaded for and the one the page ran, so a loop between one
   * pair stops and a page that has since moved is reloaded again. The caller retries or settles
   * the op.
   * Only the Client's own mesh node is decided that way.
   */
  #handleStale(err: OntologyStaleError, retriesLeft: boolean): StaleAction {
    // Another mesh node never reloads the page: its install is its own business, and a new build
    // of this page could not change what it answers. Its install closes this tab's connection, and
    // the batch on the next one writes each row again.
    if (this.#node !== OWN) return err.checking === true && retriesLeft ? 'retry' : 'resolve';
    const action = decideStale({
      checking: err.checking === true,
      retriesLeft,
      named: err.currentVersion,
      own: this.#ontologyVersion,
      guard: readReloadGuard(this.#sessionStorage, RELOADED_FOR_KEY),
    });
    if (action !== 'retry') {
      log.debug('stale answer', { action, named: err.currentVersion, own: this.#ontologyVersion });
    }
    if (action === 'reload') {
      writeReloadGuard(this.#sessionStorage, RELOADED_FOR_KEY, guardFor(err.currentVersion, this.#ontologyVersion));
      this.#dispatchOntologyStale(err.clientVersion, err.currentVersion);
    }
    return action;
  }

  /**
   * A stale answer on a push channel. A `checking` refusal sends the channel's subscribe again
   * shortly, up to its retries, then settles it. A `checking` refusal on a channel nothing holds is
   * dropped: it says only that the host is moving, which says nothing about this page.
   * Anything else is decided in {@link #handleStale}, and `settle` ends the channel's pending op.
   */
  #onPushStale(channel: string, err: OntologyStaleError, resend: () => boolean, settle: () => void): void {
    if (err.checking) {
      const attempt = this.#checkingAttempts.get(channel) ?? 0;
      if (this.#handleStale(err, attempt < CHECKING_RETRY_LIMIT) === 'retry') {
        this.#checkingAttempts.set(channel, attempt + 1);
        setTimeout(() => { if (!resend()) this.#clearRetries(channel); }, CHECKING_RETRY_DELAY_MS);
        return;
      }
      this.#clearRetries(channel);
      settle();
      return;
    }
    this.#handleStale(err, false);
    settle();
  }

  /** A push channel's op ended — answered, refused for another reason, abandoned or let go — so its
   *  count of `checking` retries starts over. */
  #clearRetries(channel: string): void {
    this.#checkingAttempts.delete(channel);
  }

  /**
   * Fire the `onShouldRefreshUI` constructor hook (if registered) with the
   * staleness info. Swallows user-callback throws so an erroring hook can't
   * take the framework down. Every stale answer from the Client's own mesh
   * node names the version its op pinned, so `clientVersion` is the page's own.
   */
  #dispatchOntologyStale(clientVersion: string, currentVersion: string): void {
    if (!this.#onShouldRefreshUI) return;
    try {
      this.#onShouldRefreshUI({
        reason: 'ontology-stale',
        clientVersion,
        currentVersion,
      });
    } catch (err) {
      // User-supplied callback threw — swallow so the framework keeps
      // operating, but surface the bug to the developer.
      log.warn('onShouldRefreshUI callback threw', { error: err });
    }
  }


  /**
   * Fire an `orgTree.*` mutation via `callAsync` — the Mesh client primitive that returns a Promise
   * settled by the re-resolvable RESULT: resolves with the mutation's value (`ensureNode`
   * → `{ created, node }`; other mutators → undefined) or rejects with its Error (e.g. permission denied). Resilient
   * by construction (survives WS reconnect + tab freeze) and bounded by `callAsync`'s default timeout,
   * so a lost RESULT rejects rather than hanging. No per-call `requestId` / settler handler — the
   * primitive owns correlation + dedup.
   */
  #orgTreeMutate(remote: any, options?: { idempotent?: boolean }): Promise<any> {
    return this.#treeCall(() => this.#hostCallAsync(remote, options));
  }

  /**
   * Send a tree call and decide a stale answer as a data-op's is decided: a `checking` answer,
   * which the gate gives before the method runs, sends the call again, and any other stale answer
   * reaches {@link #handleStale} and rejects the call. So a page on an old build reloads on
   * `ensureNode` as it does on a write to one of the app's types (ADR-024).
   */
  async #treeCall<T>(send: () => Promise<T>): Promise<T> {
    const outcome = await this.#versioned(send);
    if ('stale' in outcome) throw outcome.stale;
    return outcome.value;
  }

  /**
   * Apply one resource that a batch's step names by id.
   *
   * A {@link ResourceDenied} ends the subscription with a `PermissionDeniedError` naming the node:
   * the store entry holds it in place of its value, and a live handle holds it as `readError`. A
   * snapshot clears the entry's `readError` and is written to the store via the engine's
   * `notifyFanout`, which implements the hold-pending-fanouts contract — an update that lands while
   * the resource has pending optimistic state is held (not clobbering the user's in-progress edit)
   * until the next submit's conflict resolution. A subscribe settles once its batch's step is
   * applied, with the copy it left.
   *
   * `null` says nothing holds the id yet: the entry reads `null`, unless a write of this client's
   * is pending there, and the batch after the create brings it. A refused subscribe never
   * comes here, since it rejects its own call. Soft-deleted resources arrive as a real Snapshot
   * with `meta.deleted: true` and flow through `notifyFanout` like any other update.
   */
  applyResourceUpdate(resourceType: string, resourceId: string, result: Snapshot | ResourceDenied | null): void {
    if (isResourceDenied(result)) {
      this.#endResource(resourceType, resourceId, deniedError(result.deniedNodes));
      return;
    }
    const key = this.#key(resourceId);
    // Nothing holds the id yet: the store's entry reads `null`, and the host kept the row, so the
    // batch after the create brings it. A copy held for the subscription alone goes, so the next
    // batch reads the resource whole.
    if (result === null) {
      if (!this.#holdCount.has(key)) this.#held.delete(key);
      this.#engine.notifyAbsent(resourceType, resourceId);
      return;
    }
    // Write-through via the engine (hold-pending-fanouts).
    this.#applyReadable(resourceType, resourceId);
    this.#engine.notifyFanout(resourceType, resourceId, result as unknown as EngineSnapshot);
    // The durable Message supersedes any ephemeral progress stream for the same id.
    this.#streamingMessages.delete(resourceId);
    if (this.#holdCount.has(key) || this.#subscriptionRegistry.has(key)) {
      const held = this.#held.get(key);
      if (!held || held.meta.validFrom < result.meta.validFrom) this.#held.set(key, result);
    }
  }

  /**
   * One message from the host: the moment of a commit that touched what this tab holds, a grant
   * set or removed included. A moment later than the tab's starts a batch, which brings what
   * changed. One that arrives while a batch runs is judged after that batch's step, since the step
   * may already have brought the tab past it.
   */
  handlePush(message: PushMessage): void {
    const { moment } = message;
    log.debug('push received', { client: this.#client.lmz.instanceName, moment });
    if (typeof moment !== 'string') return;
    if (this.#batch) {
      if (this.#latestHeard === undefined || moment > this.#latestHeard) this.#latestHeard = moment;
      return;
    }
    if (this.#moment === undefined || moment > this.#moment) this.#owe();
  }

  /** A snapshot of `(rt, rid)` reached this tab: the store entry's `readError` clears, and a live
   *  subscription has had its first readable answer. A push for a key no handle holds (a raw test
   *  initiator's) still reaches the store. */
  #applyReadable(resourceType: string, resourceId: string): void {
    this.#storeAdapter.applyError(resourceType, this.#at(resourceId), undefined);
    const access = this.#resourceAccess.get(this.#key(resourceId));
    if (access) access.answered = true;
  }

  /**
   * End `(rt, rid)`'s subscription for a person who cannot read it. The store entry holds the
   * Error in place of its value, and the subscription leaves the list, so no later batch names it
   * and a later grant brings nothing back. A subscribe still waiting rejects with the Error.
   * Handles that had a readable answer hold it as `readError`, and their `onChange` fires once.
   * The host keeps no row for it. `file: false` leaves the store entry alone, for a refusal of the
   * type a subscribe named, since the id holds no resource of that type to file it under.
   */
  #endResource(resourceType: string, resourceId: string, error: Error, { file = true } = {}): void {
    const key = this.#key(resourceId);
    if (file) this.#storeAdapter.applyError(resourceType, this.#at(resourceId), error);
    for (const attempt of this.#takePending(key)) attempt.reject(error);
    this.#subscriptionRegistry.delete(key);
    this.#subscribeRefcount.delete(key);
    if (!this.#holdCount.has(key)) this.#held.delete(key);
    const access = this.#resourceAccess.get(key);
    if (!access) return;
    this.#resourceAccess.delete(key);
    access.readError = error;
    const listeners = [...access.listeners];
    access.listeners.clear();
    if (!access.answered) return;
    for (const cb of listeners) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
    }
  }

  /** Whether the caller holds dominion over this mesh node's scope. An instance name that names no
   *  scope, a Profile's id, gives nobody dominion. */
  #holdsDominionHere(claims: AuthClaims): boolean {
    const scope = this.#node === OWN ? this.#client.activeScope : this.#node.instanceName;
    if (scope === undefined || scope === '') return false;
    try {
      return hasDominionOver(claims, scope);
    } catch {
      return false;
    }
  }

  /**
   * Receive a subscriber-list roster push (the query's distinct-by-`sub` `{ sub, profileId }` set) for a
   * query whose STANDALONE WATCHER subscription this client holds — or an Error (a fail-closed invalid
   * watcher query). Correlated by the locally-computed `queryHash`; a push for an unknown/disposed
   * `queryHash` is ignored (a late/racing push can't resurrect a disposed watcher). On a roster: hold
   * it on the entry, which every handle's `subscribers` reads, call each handle's `onChange`, and
   * settle `ready`. On an Error: reject `ready`. Reached through
   * `NebulaClient`'s `@mesh()`-decorated forwarder of the same name.
   */
  handleQuerySubscribersUpdate(queryHash: string, result: SubscriberRosterPayload | Error): void {
    const entry = this.#querySubscriberEntries.get(queryHash);
    if (!entry) return;
    if (result instanceof Error) {
      const settle = () => { if (!entry.ready.settled) { entry.ready.settled = true; entry.ready.reject(result); } };
      if (isOntologyStaleError(result)) {
        this.#onPushStale(`roster:${queryHash}`, result, () => {
          const live = this.#querySubscriberEntries.get(queryHash);
          if (!live) return false;
          this.#sendRoster(queryHash, live);
          return true;
        }, settle);
        return;
      }
      settle();
      this.#clearRetries(`roster:${queryHash}`);
      return;
    }
    entry.subscribers = result;
    for (const cb of entry.listeners) cb();
    if (!entry.ready.settled) { entry.ready.settled = true; entry.ready.resolve(); }
    this.#clearRetries(`roster:${queryHash}`);
  }

  /**
   * Receive a transient assistant-progress chunk for `messageId`.
   * Server→client direct delivery (`lmz.broadcast` from the Galaxy, addressed to this
   * client's stable `instanceName`) as the codegen loop makes progress. Accumulates
   * into the ephemeral {@link #streamingMessages} cache + fires the optional live hook.
   * NOT durable: reconciled away when the durable `Message` lands ({@link applyResourceUpdate}),
   * or lost on reload (the durable Message restores via the query sub). Reached through
   * `NebulaClient`'s `@mesh()`-decorated forwarder, like the other pushes.
   */
  handleStreamChunk(messageId: string, progress: string, replyTo?: string): void {
    const accumulated = (this.#streamingMessages.get(messageId)?.text ?? '') + progress;
    this.#streamingMessages.set(messageId, { text: accumulated, ...(replyTo ? { replyTo } : {}) });
    for (const hook of [...this.#streamHooks]) hook(messageId, accumulated, replyTo);
  }

  /** The accumulated ephemeral progress for an in-flight assistant `messageId`, or
   *  `undefined` once the durable Message superseded it (or nothing streamed). */
  streamingProgress(messageId: string): string | undefined {
    return this.#streamingMessages.get(messageId)?.text;
  }

  /** Forget each stream of the turn that answers `replyTo`, for a page that knows the turn is over
   *  some other way than by the arrival of a resource with a stream's own id. */
  dropStreams(replyTo: string): void {
    for (const [id, stream] of this.#streamingMessages) if (stream.replyTo === replyTo) this.#streamingMessages.delete(id);
  }

  /** Call `hook` with each accumulated chunk, until the function this answers is called. A page may
   *  have several, one for each chat it shows. Headless clients (tests) may read
   *  {@link streamingProgress} instead. */
  onStreamChunk(hook: (messageId: string, progress: string, replyTo?: string) => void): () => void {
    this.#streamHooks.add(hook);
    return () => { this.#streamHooks.delete(hook); };
  }

}

/**
 * What `client.at(…)` hands back for one mesh node: its resources and its tree, shaped as
 * `client.resources` and `client.orgTree` are, and what a page asks of what it holds there.
 */
export interface MeshNodeSurface {
  /** The resources namespace, less `permissionAt` and `files`, which answer only for the page's own mesh node. */
  resources: Omit<MeshNodeResources['api'], 'permissionAt' | 'files'>;
  orgTree: MeshNodeResources['orgTree'];
  isSubscribed(resourceType: string, resourceId: string): boolean;
  isHeldByQuery(resourceId: string): boolean;
  flush(resourceType?: string, resourceId?: string): void;
  subscribeCurrentSubscribers(query: QueryDescriptor): SubscriberListSubscription;
}

const TIER_DEPTH: Record<MeshNodeTier, number> = { universe: 1, galaxy: 2, star: 3 };
const DEFAULT_TIER_BINDINGS: Record<MeshNodeTier, string> = { universe: 'UNIVERSE', galaxy: 'GALAXY', star: 'STAR' };

/** How each member of a mesh node's surface answers, which says how it waits for an address. */
type MemberKind = 'async' | 'void' | 'resource' | 'query';
const RESOURCES_KINDS: Record<keyof MeshNodeSurface['resources'], MemberKind> = {
  write: 'void', onTransactionResourceResolution: 'void', transactionDebounce: 'void', unsubscribe: 'void',
  subscribe: 'resource', createAndSubscribe: 'resource',
  subscribeCurrent: 'query', subscribeLatest: 'query', subscribeDeleted: 'query',
  read: 'async', queryCurrent: 'async', queryLatest: 'async', queryDeleted: 'async', querySnapshots: 'async',
  transaction: 'async', invite: 'async', resetDevData: 'async',
};
const ORG_TREE_MEMBERS: Array<keyof MeshNodeResources['orgTree']> = [
  'ensureNode', 'addEdge', 'removeEdge', 'reparentNode', 'deleteNode', 'undeleteNode', 'renameNode', 'relabelNode',
  'setPermission', 'revokePermission', 'getState', 'checkPermission', 'open',
];

/** The refusal of a target `at` cannot read, or nothing for one it can. */
function refuseTarget(target: unknown): InvalidArgumentError | undefined {
  if (typeof target === 'string') {
    return Object.hasOwn(TIER_DEPTH, target) ? undefined
      : new InvalidArgumentError(`at takes a tier, 'universe', 'galaxy' or 'star', or a mesh node's bindingName and instanceName, and '${target}' is neither`);
  }
  const pair = target as Partial<MeshNodeAddress> | null;
  for (const part of ['bindingName', 'instanceName'] as const) {
    const value = pair?.[part];
    if (typeof value !== 'string' || value === '' || value.includes('/')) {
      return new InvalidArgumentError(`at takes a mesh node's ${part} as a non-empty string holding no '/'`);
    }
  }
  return undefined;
}

/** A resource handle for a mesh node whose address is not known yet: it becomes the real handle
 *  once the address is, and rejects as the wait does. Disposed sooner, it disposes that handle on arrival. */
function deferredResourceHandle(wait: Promise<ResourceSubscription>): ResourceSubscription {
  let real: ResourceSubscription | undefined;
  let disposed = false;
  const listeners: Array<() => void> = [];
  wait.then((handle) => {
    if (disposed) { handle[Symbol.dispose](); return; }
    real = handle;
    for (const cb of listeners) handle.onChange(cb);
  }, () => {});
  return {
    snapshot: wait.then((handle) => handle.snapshot),
    get readError() { return real?.readError; },
    onChange: (cb) => { if (real) real.onChange(cb); else listeners.push(cb); },
    [Symbol.dispose]: () => { disposed = true; real?.[Symbol.dispose](); },
  };
}

/** {@link deferredResourceHandle} for a list or a roster. */
function deferredListHandle<H extends Disposable & { ready: Promise<void>; onChange(cb: () => void): void }>(
  wait: Promise<H>, read: (real: H | undefined) => Omit<H, 'ready' | 'onChange' | typeof Symbol.dispose>,
): H {
  let real: H | undefined;
  let disposed = false;
  const listeners: Array<() => void> = [];
  wait.then((handle) => {
    if (disposed) { handle[Symbol.dispose](); return; }
    real = handle;
    for (const cb of listeners) handle.onChange(cb);
    // What the handle read as empty until now has an answer.
    for (const cb of listeners) cb();
  }, () => {});
  const handle = {
    ready: wait.then((h) => h.ready),
    onChange: (cb: () => void) => { if (real) real.onChange(cb); else listeners.push(cb); },
    [Symbol.dispose]: () => { disposed = true; real?.[Symbol.dispose](); },
  };
  return new Proxy(handle, {
    get: (target, key, receiver) => key in target ? Reflect.get(target, key, receiver) : (read(real) as Record<PropertyKey, unknown>)[key],
    has: (target, key) => key in target || key in read(real),
  }) as unknown as H;
}

/**
 * The Client's half of the Resources plane. Built by `NebulaClient`, which hands it the Client it
 * talks through; see the module header for what it holds and what the Client hands it.
 *
 * It keeps one {@link MeshNodeResources} for the Client's own mesh node, which `client.resources`
 * and `client.orgTree` are, and one for each other mesh node a page reaches through {@link at}.
 * A push is handed to the one its sender names, so two mesh nodes that hold the same resource id
 * never share an entry.
 */
export class ClientResources {
  readonly #client: NebulaClient;
  readonly #ownAddress: OwnAddress;
  /** The store adapter every mesh node's effects write through: the page's once bound. */
  #storeAdapter: NebulaStoreAdapter = createInMemoryStoreAdapter();
  readonly #own: MeshNodeResources;
  /** Every other mesh node a page has reached, by `GALAXY/acme.crm`. */
  readonly #others = new Map<string, MeshNodeResources>();
  readonly #options: ClientResourcesOptions;
  readonly #tierBindings: Record<MeshNodeTier, string>;
  #lastState: ConnectionState | undefined;
  /** The Error the Client stopped with, until it connects again, handed to a mesh node first
   *  reached meanwhile. */
  #stoppedWith: Error | undefined;
  /** The count the store adapter last heard from {@link #cutOffsChanged}. */
  #batchesCutOff = 0;

  constructor(client: NebulaClient, options: ClientResourcesOptions) {
    this.#client = client;
    this.#options = options;
    this.#tierBindings = { ...DEFAULT_TIER_BINDINGS, ...options.tierBindings };
    this.#ownAddress = new OwnAddress(client);
    this.#own = new MeshNodeResources(client, OWN, this.#ownAddress, this.#storeAdapter, options, () => this.#cutOffsChanged());
  }

  /** The app version every call to the Client's own mesh node carries, or `undefined` before a build lands an ontology. */
  get ontologyVersion(): string | undefined {
    return this.#options.ontologyVersion;
  }

  get api() { return this.#own.api; }
  get orgTree() { return this.#own.orgTree; }

  /**
   * The resources and tree of another mesh node, or of the Client's own named by its address or
   * tier. `at('galaxy')` on a Star's page is the Galaxy above it, `at({ bindingName: 'PROFILE',
   * instanceName: profileId })` a Profile. It never throws and decides nothing when called: a
   * target it cannot read, or a tier the page's scope lacks, rejects each call made through what
   * it hands back with `InvalidArgumentError`, and sends nothing. A call to any mesh node but the
   * Client's own carries no ontology version, so it reaches only the platform's types (ADR-024).
   */
  at(target: MeshNodeTarget): MeshNodeSurface {
    const refusal = refuseTarget(target);
    if (refusal) return lazySurfaceOf(() => Promise.reject(refusal), () => undefined);
    const own = this.#ownAddress.known();
    if (own) {
      let picked: MeshNodeResources | undefined;
      let thrown: unknown;
      try { picked = this.#resolve(target, own); } catch (err) { thrown = err; }
      return picked ? surfaceOf(picked) : lazySurfaceOf(() => Promise.reject(thrown), () => undefined);
    }
    // The Client's own address is not known yet. Each call made through the surface waits for it
    // afresh, so a disconnect that rejects one call's wait does not settle the next call's.
    const now = (): MeshNodeResources | undefined => {
      const address = this.#ownAddress.known();
      try { return address && this.#resolve(target, address); } catch { return undefined; }
    };
    return lazySurfaceOf(async () => now() ?? this.#resolve(target, await this.#ownAddress.resolve()), now,
      (handle) => { this.#storeAdapter.onHandle?.(handle); return handle; });
  }

  /** The address `target` names, given the Client's own. Throws for a tier the scope lacks. */
  #addressFor(target: MeshNodeTarget, own: MeshNodeAddress): MeshNodeAddress {
    if (typeof target !== 'string') return { bindingName: target.bindingName, instanceName: target.instanceName };
    const segments = own.instanceName.split('.');
    const depth = TIER_DEPTH[target];
    if (segments.length < depth) {
      throw new InvalidArgumentError(`at('${target}') names a tier beneath this page's scope, ${own.instanceName}, which has no one ${target}`);
    }
    return { bindingName: this.#tierBindings[target], instanceName: segments.slice(0, depth).join('.') };
  }

  /**
   * The address `at(target)` reaches, or the Client's own with no target. `undefined` until the
   * Client's own address is known: its binding arrives with the first accepted connection and its
   * scope with the first token. Throws the `InvalidArgumentError` a call through `at(target)`
   * rejects with, for a target `at` cannot read or a tier the page's scope lacks. The store reads
   * its views' mesh nodes here, since a view has no call to reject through.
   */
  resolveAddress(target?: MeshNodeTarget): MeshNodeAddress | undefined {
    const refusal = target === undefined ? undefined : refuseTarget(target);
    if (refusal) throw refusal;
    const own = this.#ownAddress.known();
    if (!own || target === undefined) return own;
    return this.#addressFor(target, own);
  }

  /** The instance for `target`, given the Client's own address. Throws for a tier the scope lacks. */
  #resolve(target: MeshNodeTarget, own: MeshNodeAddress): MeshNodeResources {
    const address = this.#addressFor(target, own);
    if (address.bindingName === own.bindingName && address.instanceName === own.instanceName) return this.#own;
    const key = `${address.bindingName}/${address.instanceName}`;
    let instance = this.#others.get(key);
    if (!instance) {
      // No version and no reload hook: the page's version says nothing at another mesh node.
      instance = new MeshNodeResources(this.#client, address, this.#ownAddress, this.#storeAdapter, {
        subscribeTimeoutMs: this.#options.subscribeTimeoutMs, stop: this.#options.stop,
      }, () => this.#cutOffsChanged());
      this.#others.set(key, instance);
      if (this.#onHoldChange) instance.setQueryHoldListener(this.#holdListenerFor(address));
      if (this.#lastState !== undefined) instance.onConnectionStateChange(this.#lastState);
      if (this.#stoppedWith) instance.onStopped(this.#stoppedWith);
    }
    return instance;
  }

  /** The instance a push from `from` belongs to: the Client's own for its host, and nothing for a
   *  mesh node the page holds nothing at. */
  #instanceFor(from: MeshNodeAddress | undefined): MeshNodeResources | undefined {
    if (!from) return this.#own;
    const own = this.#ownAddress.known();
    if (own && own.bindingName === from.bindingName && own.instanceName === from.instanceName) return this.#own;
    return this.#others.get(`${from.bindingName}/${from.instanceName}`);
  }

  #each(): MeshNodeResources[] {
    return [this.#own, ...this.#others.values()];
  }

  onConnectionStateChange(state: ConnectionState): void {
    this.#lastState = state;
    if (state === 'connecting') this.#stoppedWith = undefined;
    this.#ownAddress.onConnectionStateChange(state);
    for (const instance of this.#each()) instance.onConnectionStateChange(state);
  }

  onStopped(error: Error): void {
    this.#stoppedWith = error;
    this.#ownAddress.onStopped(error);
    for (const instance of this.#each()) instance.onStopped(error);
  }

  async dispose(): Promise<void> {
    await Promise.all(this.#each().map((instance) => instance.dispose()));
  }

  /**
   * Inject the UI store every mesh node's effects write through: the factory's Vue-reactive
   * adapter, replacing the headless in-memory default. Call once, before the first connection: the
   * new adapter hears no count of batches cut off before it was bound.
   */
  bindStore(adapter: NebulaStoreAdapter): void {
    this.#storeAdapter = adapter;
    for (const instance of this.#each()) instance.bindStore(adapter);
  }

  setConnectionStateListener(handler: ((state: ConnectionState) => void) | null): void { this.#own.setConnectionStateListener(handler); }

  /** Tell the store adapter the most batches in a row a dropped connection cut off at any one
   *  host, when that changes. One socket carries every host's batch, so a drop cuts each off. */
  #cutOffsChanged(): void {
    const count = Math.max(...this.#each().map((instance) => instance.batchesCutOff));
    if (count === this.#batchesCutOff) return;
    this.#batchesCutOff = count;
    this.#storeAdapter.onBatchesCutOff(count);
  }
  setTreeSource(source: (() => OrgNodes | undefined) | null): void { this.#own.setTreeSource(source); }
  /** The store's listener hears a hold at any mesh node, with that mesh node's address; the Client's own passes none. */
  setQueryHoldListener(handler: ((typeName: string, resourceId: string, held: boolean, node?: MeshNodeAddress) => void) | null): void {
    this.#onHoldChange = handler;
    this.#own.setQueryHoldListener(handler);
    for (const [key, instance] of this.#others) {
      const slash = key.indexOf('/');
      instance.setQueryHoldListener(this.#holdListenerFor({ bindingName: key.slice(0, slash), instanceName: key.slice(slash + 1) }));
    }
  }
  #onHoldChange: ((typeName: string, resourceId: string, held: boolean, node?: MeshNodeAddress) => void) | null = null;
  #holdListenerFor(node: MeshNodeAddress): ((typeName: string, resourceId: string, held: boolean) => void) | null {
    const handler = this.#onHoldChange;
    return handler && ((typeName, resourceId, held) => handler(typeName, resourceId, held, node));
  }
  isHeldByQuery(resourceId: string): boolean { return this.#own.isHeldByQuery(resourceId); }
  isSubscribed(resourceType: string, resourceId: string): boolean { return this.#own.isSubscribed(resourceType, resourceId); }
  flush(resourceType?: string, resourceId?: string): void { this.#own.flush(resourceType, resourceId); }
  subscribeCurrentSubscribers(query: QueryDescriptor): SubscriberListSubscription { return this.#own.subscribeCurrentSubscribers(query); }
  requireOntologyVersion(operation: string): string { return this.#own.requireOntologyVersion(operation); }

  /** A call to a `@mesh()`-decorated method of the Client's own mesh node, for `NebulaClient.callOwnMeshNode`. */
  callOwnMeshNode<T>(remote: unknown, options?: { timeoutMs?: number; signal?: AbortSignal; idempotent?: boolean }): Promise<T> {
    return this.#own.callOwnMeshNode<T>(remote, options);
  }

  /** @internal Test-only. */
  _batchForTest(): void { for (const instance of this.#each()) instance._batchForTest(); }
  /** @internal Test-only. */
  _heldForTest(resourceId: string, from?: MeshNodeAddress): Snapshot | undefined { return this.#instanceFor(from)?._heldForTest(resourceId); }

  // ─── What a mesh node sends, each handed to the plane of the mesh node it came from ─────────

  applyResourceUpdate(from: MeshNodeAddress | undefined, resourceType: string, resourceId: string, result: Snapshot | ResourceDenied | null): void {
    this.#instanceFor(from)?.applyResourceUpdate(resourceType, resourceId, result);
  }

  handlePush(from: MeshNodeAddress | undefined, message: PushMessage): void {
    this.#instanceFor(from)?.handlePush(message);
  }

  handleQuerySubscribersUpdate(from: MeshNodeAddress | undefined, queryHash: string, result: SubscriberRosterPayload | Error): void {
    this.#instanceFor(from)?.handleQuerySubscribersUpdate(queryHash, result);
  }

  /** `nodeKey` is what the subscribe's continuation carried: `''` for the Client's own mesh node, else `GALAXY/acme.crm`. */
  onRosterSubscribeRefused(nodeKey: string, queryHash: string, result?: unknown): void {
    (nodeKey === '' ? this.#own : this.#others.get(nodeKey))?.onRosterSubscribeRefused(queryHash, result);
  }

  handleStreamChunk(messageId: string, progress: string, replyTo?: string): void { this.#own.handleStreamChunk(messageId, progress, replyTo); }
  streamingProgress(messageId: string): string | undefined { return this.#own.streamingProgress(messageId); }
  dropStreams(replyTo: string): void { this.#own.dropStreams(replyTo); }
  onStreamChunk(hook: (messageId: string, progress: string, replyTo?: string) => void): () => void { return this.#own.onStreamChunk(hook); }
}

/** The surface of a mesh node whose instance is in hand. */
function surfaceOf(instance: MeshNodeResources): MeshNodeSurface {
  // `permissionAt` and `files` answer for the page's own mesh node alone, so no surface `at` hands back carries either.
  const { permissionAt: _ownTreeOnly, files: _ownHostOnly, ...resources } = instance.api;
  return {
    resources,
    orgTree: instance.orgTree,
    isSubscribed: (resourceType, resourceId) => instance.isSubscribed(resourceType, resourceId),
    isHeldByQuery: (resourceId) => instance.isHeldByQuery(resourceId),
    flush: (resourceType, resourceId) => instance.flush(resourceType, resourceId),
    subscribeCurrentSubscribers: (query) => instance.subscribeCurrentSubscribers(query),
  };
}

/**
 * The surface of a mesh node still being resolved, or one `at` could not read. Each member waits
 * for the instance and then does what {@link surfaceOf}'s does; where the wait rejects, a Promise
 * or a handle rejects with it, and a member that answers nothing does nothing. A member that
 * answers a Promise waits under Mesh's default bound, since a surface cannot read a call's own
 * options, and the call it then makes has its own. A handle is passed to `handedOut` at the call,
 * while the caller's effect scope is still active: the instance's own handle arrives later, under none.
 */
function lazySurfaceOf(
  pick: () => Promise<MeshNodeResources>, now: () => MeshNodeResources | undefined,
  handedOut: <H extends Disposable>(handle: H) => H = (handle) => handle,
): MeshNodeSurface {
  type Fn = (...args: any[]) => any;
  // Each call asks again, so a surface taken before a disconnect answers after the next connect.
  const wait = { then: <T>(run: (instance: MeshNodeResources) => T): Promise<Awaited<T>> => pick().then(run) as Promise<Awaited<T>> };
  const bounded = (): Promise<MeshNodeResources> => boundedWait(pick()).then(({ value }) => value);
  const later = (run: (instance: MeshNodeResources) => void): void => {
    wait.then(run).catch((error) => log.warn('a call through at() was dropped', { error }));
  };
  const resources: Record<string, Fn> = {};
  for (const [name, kind] of Object.entries(RESOURCES_KINDS) as Array<[keyof MeshNodeSurface['resources'], MemberKind]>) {
    const call = (instance: MeshNodeResources, args: unknown[]) => (instance.api[name] as Fn)(...args);
    resources[name] = kind === 'async' ? (...args) => bounded().then((instance) => call(instance, args))
      : kind === 'void' ? (...args) => later((instance) => call(instance, args))
      : kind === 'resource' ? (...args) => handedOut(deferredResourceHandle(wait.then((instance) => call(instance, args))))
      : (...args) => handedOut(deferredListHandle<QuerySubscription>(wait.then((instance) => call(instance, args)),
        (real) => ({ resourceIds: real?.resourceIds, readError: real?.readError })));
  }
  const orgTree: Record<string, Fn> = {};
  for (const name of ORG_TREE_MEMBERS) {
    orgTree[name] = (...args) => bounded().then((instance) => (instance.orgTree[name] as Fn)(...args));
  }
  return {
    resources: resources as MeshNodeSurface['resources'],
    orgTree: orgTree as MeshNodeSurface['orgTree'],
    isSubscribed: (resourceType, resourceId) => now()?.isSubscribed(resourceType, resourceId) ?? false,
    isHeldByQuery: (resourceId) => now()?.isHeldByQuery(resourceId) ?? false,
    flush: (resourceType, resourceId) => later((instance) => instance.flush(resourceType, resourceId)),
    subscribeCurrentSubscribers: (query) => handedOut(deferredListHandle<SubscriberListSubscription>(
      wait.then((instance) => instance.subscribeCurrentSubscribers(query)), (real) => ({ subscribers: real?.subscribers ?? [] }))),
  };
}
