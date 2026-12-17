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
 * a continuation rooted at the Client, and the Client hands it three moments it cannot see itself —
 * each new token ({@link ClientResources.onClaimsChange}), each connection state
 * ({@link ClientResources.onConnectionStateChange}), and the host's report that subscriptions may be
 * gone ({@link ClientResources.onSubscriptionRequired}). The session itself (the token, the active
 * scope, logout, impersonation, profiles) is `MeshClient`'s.
 */

import { debug } from '@lumenize/debug';
import { hasDominionOver, toRecordedClaims } from '@lumenize/mesh/client';
import type { ClientContinuation, ConnectionState } from '@lumenize/mesh/client';
import type { AuthClaims } from '@lumenize/mesh/client';
import { isOntologyStaleError, NodeNotFoundError, OutOfSyncError, PermissionDeniedError, TransactionRefusedError } from './errors';
import { InvalidArgumentError, createTimeoutError, DEFAULT_CALLASYNC_TIMEOUT_MS } from '@lumenize/mesh/client';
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
  valueSentBy,
} from './frontend/conflict-outcome';
import type { ConflictResolverVerdict } from './frontend/text-merge';
import type { HeldMember, QueueSubmission } from './frontend/debounce';
import type { OperationDescriptor as WireOp, TransactionError, TransactionResult, Snapshot } from './snapshots';
import { END_OF_TIME } from './snapshots';
import type { CatchUpPage, CatchUpRequest, CatchUpResourceEntry, PushMessage, QueryDescriptor, QueryPage, QueryReadResult, ListCall, ReadCall, SubscribeAnswer, SubscriberEntry, SubscriberRosterPayload } from './query-hash';
import { canonicalQueryHash, LARGE_QUERY_BYTES, READ_MEMBERS, storedFormOf, storedHashOf } from './query-hash';
import { writerNote, writerPathIn } from './query/writer-note';
import { QueryError } from './query/errors';
import { applyMergePatch, postprocess, preprocess, stringify } from '@lumenize/structured-clone';
import type { JsonValue, MergePatch } from '@lumenize/structured-clone';
import { buildOrgTreeView, getEffectivePermission, nodeOf, ORG_NODE_TYPE, ORG_TREE_QUERY, resolvePermission } from './org-ops';
import type { OrgNodes, OrgNodeValue, PermissionTier, NodeGrant, EnsureNodeResult } from './org-ops';
import type { NodeInvitee, NodeInviteAck, ResourcesRequests } from './resources';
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
 * resource uses, and the handle holds the ids. A commit that touches the result arrives as a patch
 * to it. `[Symbol.dispose]()` is per-handle; the server `unsubscribeQuery` fires when the LAST
 * handle releases.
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

/**
 * What one step changes, worked out before any of it is applied, and then applied at once: the
 * first reads it joins, the messages or catch-up page it applies, and what each sends elsewhere.
 */
interface Step {
  /** The server's copy of each resource as the step leaves it, by the resource's key, which every
   *  later patch in the step is cut against. */
  latest: Map<string, Snapshot>;
  snapshots: Array<[typeName: string, resourceId: string, snapshot: Snapshot]>;
  /** Each entry's result and moment as the step leaves it. */
  results: Map<QueryEntry, { moment: string; ids: Set<string> }>;
  denials: Map<QueryEntry, string[]>;
  readAgain: Set<QueryEntry>;
  /** A push after one this tab missed: caught up at once. */
  missed: Set<QueryEntry>;
  /** Moments alone, which every tab of the query got: caught up after a random wait. */
  momentsOnly: Set<QueryEntry>;
  /** Each query its host refused in a catch-up, which ends with the Error. */
  refused: Map<QueryEntry, Error>;
  /** What the step writes for each resource subscribed by id, by its id. A snapshot is kept only
   *  where {@link latest} holds no later version, and a refusal ends the subscription. */
  resources: Map<string, { typeName: string; update: Snapshot | ResourceDenied | null | { refused: Error } }>;
  /** The moment of the message that told the tab it lost read of a resource by id, by its id. A
   *  denial carries no version for {@link latest} to compare, so a subscribe's answer read before
   *  that moment is kept out by this. */
  deniedAt: Map<string, string>;
  /** The first reads it joins, whose `ready` resolves once it is applied. */
  joined: Set<QueryEntry>;
  /** The subscribes by id it joins, each settled once it is applied. */
  answered: SubscribeJoin[];
  /** The latest moment the step brings what the tab holds to: a message's, a join's, or a catch-up's. */
  moment?: string;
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
  /** True once the whole first result is held; the handles' `resourceIds` reads `undefined` until then. */
  answered?: boolean;
  /** The moment the held result is as of; absent until the first read's last page, so any entry
   *  for it then starts a read. `''` is a host nothing had written. A read
   *  again keeps the moment it held: every message is held while a read runs, so none is compared
   *  with it before the read sets the new one. */
  moment?: string;
  /** The read under way, if any; a newer read replaces it, and the older one's pages are discarded. */
  read?: object;
  /** A first read finished and waiting to join, which it does in the next step that runs with no
   *  read or catch-up under way, together with every message held meanwhile. */
  joining?: { moment: string; snapshots: Map<string, Snapshot> } | { deniedNodes: string[] };
  refcount: number;
  ready: { promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void; settled: boolean };
  /** What the last first read was refused with, until a `ready` handed out after it resolves. */
  refusal?: unknown;
  listeners: Set<() => void>;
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
 *  short retries cover it without masking a genuinely stale client. */
const CHECKING_RETRY_LIMIT = 4;
const CHECKING_RETRY_DELAY_MS = 400;

/** The longest a tab waits, at random, before work a cause every tab shares set off: a catch-up
 *  after a message with moments alone, the subscribe-again after a reconnect that lost them, and
 *  a stale notice handed to the page. A host that restarts is then not asked by every tab at once. */
const SHARED_CAUSE_SPREAD_MS = 2_000;

/** How many catch-ups with one host may fail in a row before the Client stops with an
 *  `OutOfSyncError`. A refused page and a timeout while connected each count. */
const CATCH_UP_FAILURE_LIMIT = 3;

type SubscribeKey = string; // `resourceKey(node, resourceId)`

/** One live resource subscription, which each of its handles reads and holds on to. */
interface ResourceAccess {
  /** False until the first readable answer, so a denial before it rejects and never fires `onChange`. */
  answered: boolean;
  /** The `PermissionDeniedError` that ended it; once set, the map no longer holds this object. */
  readError?: Error;
  listeners: Set<() => void>;
}

/** A subscribe by id whose answer arrived, waiting to join a step as a first read does. */
interface SubscribeJoin {
  attempt: PendingSubscribe;
  answer: SubscribeAnswer;
}

/** A resource subscribe still awaiting its settling: its answer, then the step that answer joins.
 *  A reconnect sends it again only while its answer has not arrived. */
interface PendingSubscribe {
  resourceType: string;
  resourceId: string;
  /** The version the subscribe carries: the page's at its own mesh node for an app's type, else none. */
  version: string | undefined;
  resolve: (snapshot: Snapshot | null) => void;
  reject: (error: unknown) => void;
  settled: boolean;
}

/**
 * The store-effect seam the conflict-outcome engine drives. The factory
 * (`@lumenize/resources/frontend`) injects a Vue-reactive implementation via
 * {@link NebulaClient.bindStore}; headless NebulaClient (Node tests, admin
 * scripting) uses the default in-memory one so transactions resolve without a
 * UI store. Every effect names the resource by its {@link ResourceKey}, which carries the mesh
 * node that holds it, absent for the Client's own. `rt` is the resource's `typeName`, and the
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
  /** The Client's random source, which spreads work a shared cause sets off; `Math.random` by default. */
  random?: () => number;
  /** How the Client stops for good with an Error of the plane's own, an `OutOfSyncError` when its
   *  catch-ups with a host keep failing. `NebulaClient` passes its protected `stop`. */
  stop: (error: Error) => void;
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

/** A refused resource the catch-up reads once, since the tab holds it by no query and no subscribe:
 *  answered whole, and leaving no row at the host. `validFrom` is the moment its op named. */
interface ReadOnceMember {
  typeName: string;
  resourceId: string;
  validFrom?: string;
}

/** What every caller waiting on a catch-up shares, which a run that replaces it inherits. */
interface CatchUpOutcome {
  /** Resolves once the catch-up's step is applied, and rejects with why it could not be. */
  done: { promise: Promise<void>; resolve: (value: void) => void; reject: (err: unknown) => void };
  /** Each read-once member's answer, by its id, once the step is applied. */
  readOnce: Map<string, Snapshot | ResourceDenied | null>;
}

/** A resource subscribed by id, as a catch-up names it: `base` is the copy whose version it names,
 *  absent where the tab holds none from the host. */
interface CaughtUpResource {
  typeName: string;
  resourceId: string;
  base?: Snapshot;
}

/** `snapshot` with the merge patches applied, each cut from its encoding as the host stores it. */
function patched(snapshot: Snapshot, patches: MergePatch[]): Snapshot {
  let encoding = { value: preprocess(snapshot.value), meta: snapshot.meta } as unknown as JsonValue;
  for (const patch of patches) encoding = applyMergePatch(encoding, patch);
  const { value, meta } = encoding as unknown as { value: unknown; meta: Snapshot['meta'] };
  return { value: postprocess(value as never), meta };
}

/** A catch-up under way, or the random wait before one. */
interface CatchUpRun {
  /** The queries it brings forward, unless {@link everything}. */
  entries: Set<QueryEntry>;
  /** It brings forward every live query, as a stale refusal's does. */
  everything: boolean;
  readOnce: Map<string, ReadOnceMember>;
  /** Whether its first request has gone. */
  started: boolean;
  outcome: CatchUpOutcome;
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
 * writes and per-type registrations, its roster watchers and its catch-up. The Client's own mesh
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
  /** Retries used per subscribe channel (`resource:`, `query:` or `roster:` plus its key) while
   *  its host asks what is current — see {@link #onPushStale}. */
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

  /** Whether the Client has connected before, so the connection-state hook can tell a first
   *  connection from every later one. */
  #connectedBefore = false;

  /** The last token's `access.scopeAdmin`. A change under the same `sub` restores every
   *  subscription, since a host decided what each one may see by the old verdict. */
  #lastScopeAdmin: boolean | undefined;
  /** Set when that verdict changed; the next reconnect restores every subscription. */
  #scopeAdminChanged = false;
  /** Set by `onSubscriptionRequired` on this connection, so the reconnect handler that runs just
   *  after it does not restore the subscriptions a second time. Cleared whenever the state leaves
   *  `connected`. */
  #restoredOnThisConnection = false;
  /** How many times the Client has connected, its first connection included. */
  #connections = 0;

  /**
   * Runtime connection-state listener registered by the factory — it mirrors state into
   * `store.lmz.connection.*`. Single-handler; a later call replaces it.
   */
  #connectionStateListener: ((state: ConnectionState) => void) | null = null;

  /**
   * Active subscriptions registry. Every catch-up names each entry no subscribe is still awaiting, so
   * a reconnect reported as a loss, or after the admin verdict changed, writes its row again. Also
   * used by refcount-with-grace. The entry is minimal — just enough to know what's subscribed.
   */
  #subscriptionRegistry = new Map<SubscribeKey, { resourceType: string; resourceId: string }>();

  /**
   * Per-`(rt, rid)` subscription-handle refcount. Both `using` handles from
   * `resources.subscribe(...)` and the factory's auto-subscribe (one held handle
   * per component-bound resource) increment it; each `[Symbol.dispose]()` /
   * standalone `unsubscribe` decrements. The server-side `Star.resources.unsubscribe`
   * fires only when the count reaches zero (the last interested party released),
   * so component bindings and explicit handles both keep the subscription open.
   */
  #subscribeRefcount = new Map<SubscribeKey, number>();
  /**
   * Per-`(rt, rid)` state of a live subscription, shared by every handle of the resource. Created
   * with the first handle, and dropped with the last or when a denial ends the subscription.
   */
  #resourceAccess = new Map<SubscribeKey, ResourceAccess>();

  /** Resource subscribes not yet settled, by key; a reconnect sends again each whose answer has
   *  not arrived. */
  #pendingSubscribes = new Map<SubscribeKey, PendingSubscribe>();

  /**
   * Active query subscriptions, keyed by the locally-computed canonical `queryHash`. Shared across
   * handles of the same query (refcounted) — see {@link QueryEntry}.
   */
  #queryEntries = new Map<string, QueryEntry>();

  /**
   * The server's copy of each resource a live query holds or the tab subscribes to by id, by its
   * key: the snapshot a patch is cut from, and what a refused write is given as the server's. The
   * store's entry is not it, since an edit in progress writes the entry first. A patched copy
   * reaches the store as a resource push does. The tab's own commit of a resource subscribed by id
   * writes it too, since the host sends the writer no message for that write.
   */
  #held = new Map<string, Snapshot>();
  /**
   * Each copy in {@link #held} the tab built from its own commit rather than received. Its value is
   * what the tab sent, and the host stored that value with its `@default` fields filled, so the
   * copy is not the host's. A catch-up names such a resource with no version, so the host answers
   * it whole, and an update at the copy's own version replaces it.
   */
  #ownCommits = new WeakSet<Snapshot>();
  /** The moment everything the tab holds from this mesh node is as of, but for its own commits and
   *  its pending edits. A step moves it forward and never back, and only when no entry in the step
   *  went to catch up or read again. Absent until a step first moves it. */
  #moment: string | undefined;
  /** How many live queries hold each resource, by its key, so the store subscribes to a resource only while none does. */
  #holdCount = new Map<string, { typeName: string; count: number }>();
  #onHoldChange: ((typeName: string, resourceId: string, held: boolean) => void) | null = null;
  /** Messages not yet applied, in the order they arrived. */
  #messages: PushMessage[] = [];
  /** Subscribes by id answered and not yet joined, in the order their answers arrived. Each joins the
   *  next step that runs with no read or catch-up under way, after that step's messages. */
  #answers: SubscribeJoin[] = [];
  /** First reads, catch-ups and waits before them under way, one token each; while any is here,
   *  the tab applies no message (it holds them). A read or a catch-up replaced lets go of its token
   *  at once, since the answer it waits for may never come. */
  #holds = new Set<object>();
  /** The catch-up under way, or the random wait before one. A newer one replaces it, carrying its
   *  members and its waiters, and the older one's pages are dropped. */
  #catchUpRun: CatchUpRun | undefined;
  /** Whether this mesh node's writes are held ({@link #holdWritesWhileCatchingUp}). */
  #writesHeld = false;
  /** A restore waits its random while before the catch-up it sends. */
  #restoreWaiting = false;
  readonly #random: () => number;
  /** Stops the Client for good; see `ClientResourcesOptions.stop`. */
  readonly #stopClient: (error: Error) => void;
  /**
   * How many catch-ups with this host failed in a row. A wait a disconnect ended is no failure, the
   * count carries across a reconnect, and a catch-up whose step is applied sets it to zero. At
   * `CATCH_UP_FAILURE_LIMIT` the Client stops, and the stop sets it to zero, so a page that
   * connects again counts afresh.
   */
  #catchUpFailures = 0;
  /** Every change to what the tab holds runs here, one at a time: a message applied, a catch-up
   *  page applied with the first reads that joined, and a catch-up's requests built. None then
   *  starts from a moment another is part way through changing. */
  #steps: Promise<void> = Promise.resolve();
  /** This Client's own handle on the tree's query, once it has needed the tree. */
  #treeHandle: QuerySubscription | undefined;

  /**
   * Active roster subscriptions, keyed by canonical `queryHash` (refcounted, reconnect-walked). Each
   * holds the latest roster its handles read.
   */
  #querySubscriberEntries = new Map<string, QuerySubscriberEntry>();

  /**
   * Ephemeral assistant-progress streams, keyed by `assistantMessageId`.
   * Accumulates the transient `handleStreamChunk` pushes for the
   * in-flight reply — a **deliberate ephemeral cache** (client-side, not a DO, so
   * mutable instance state is fine): loss on reload/disconnect just drops the live
   * animation; the durable `Message` arrives via the query sub regardless. Reconciled
   * (dropped) when the durable Message lands in `handleResourceUpdate` — so the UI
   * renders the durable content, never a duplicate. No pending-Promise dependency.
   */
  #streamingMessages = new Map<string, string>();
  /** `replyTo` is the id of the USER message whose turn is streaming — the chunk rides a
   *  broadcast to the whole chat, so a consumer must compare it against its own last post
   *  before reading the chunk as liveness for its own turn. */
  #onStreamChunk?: (messageId: string, progress: string, replyTo?: string) => void;

  constructor(client: NebulaClient, node: MeshNodeRef, ownAddress: OwnAddress, storeAdapter: NebulaStoreAdapter, options: ClientResourcesOptions) {
    this.#client = client;
    this.#node = node;
    this.#ownAddress = ownAddress;
    this.#storeAdapter = storeAdapter;
    this.#ontologyVersion = node === OWN ? options.ontologyVersion : undefined;
    this.#subscribeTimeoutMs = options.subscribeTimeoutMs;
    this.#onShouldRefreshUI = options.onShouldRefreshUI;
    this.#sessionStorage = options.sessionStorage ?? pageSessionStorage();
    this.#random = options.random ?? Math.random;
    this.#stopClient = options.stop;
    // The engine over the store adapter and the mesh submit. Store effects delegate to
    // `#storeAdapter`, read fresh each call so `bindStore` can swap it. The engine's structural
    // `Snapshot` ({ value, meta.validFrom }) is satisfied at runtime by the real wire snapshots it
    // forwards, so the adapter casts recover the meta.
    this.#engine = createConflictOutcomeEngine({
      submitBatch: (subs, signal) => this.#meshSubmit(subs, signal),
      catchUp: (refused, latestMoment) => this.#serverCopies(refused, latestMoment),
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
   * Every connection state the Client passes through. Each connection after the first restores
   * only what may be missing: a subscribe whose first snapshot has not arrived, or everything when
   * the token's admin verdict changed. That covers a reconnect and an explicit `disconnect()` then
   * `connect()` alike. Everything else comes from {@link onSubscriptionRequired}, which the host
   * node's report triggers and which runs just after this on the same connection, hence the
   * microtask. A transaction still waiting for its answer goes on waiting: inside the host's grace
   * period the answer arrives on the new socket, and past it {@link onSubscriptionRequired} sends
   * the transaction again.
   */
  onConnectionStateChange(state: ConnectionState): void {
    if (state !== 'connected') this.#restoredOnThisConnection = false;
    if (state === 'connected') {
      if (this.#connectedBefore) queueMicrotask(() => this.#afterReconnect());
      this.#connectedBefore = true;
      this.#connections++;
    }
    // Gate the engine's submission queue: not-'connected' suspends flush + timers (a blip never
    // rolls back); 'connected' replays held and in-flight work.
    this.#engine.setConnectionState(state);
    // The factory's listener mirrors state into store.lmz.connection.* (it also replays the
    // current state once at creation, so factory and connect ordering do not matter).
    this.#connectionStateListener?.(state);
  }

  /**
   * The Client stopped for good, its session ended, its host deleted or its catch-ups failing, and
   * its waiting calls have rejected. A write made offline and still held would wait for a connection that will not come,
   * so the engine sends each now and the Client refuses it, which rolls it back and rejects its
   * transaction with the Client's reason. A refused write waiting on a catch-up rejects too.
   */
  onStopped(error: Error): void {
    this.#catchUpFailures = 0;
    const run = this.#catchUpRun;
    if (run) {
      this.#catchUpRun = undefined;
      this.#holds.delete(run);
      run.outcome.done.reject(error);
    }
    // The engine lifts the hold, and every write it kept is sent and refused with the stop's reason.
    this.#engine.clientStopped();
    this.#writesHeld = false;
  }

  /**
   * The host node says this Client's subscriptions may be gone — a first connection, or a reconnect
   * after a delivery to it failed or past the grace period — so the Client restores every live one
   * ({@link #restoreSubscriptions}). Every transaction sent on the connection that dropped and still
   * waiting is sent again: its answer may have
   * been one the host could not deliver, and the host answers a repeat of one that committed with
   * the moment it committed at (ADR-005).
   */
  onSubscriptionRequired(): void {
    this.#engine.resendInFlight();
    this.#restoredOnThisConnection = true;
    this.#scopeAdminChanged = false;
    // Every tab a host dropped hears this on its reconnect at once, so each waits a random while
    // first. A first connection has nothing to send again, and a read it starts must not restart.
    // Writes wait through the random while too, since the catch-up it ends in holds them.
    if (this.#connections > 1) {
      this.#restoreWaiting = true;
      this.#holdWritesWhileCatchingUp();
      this.#afterSpread(() => {
        this.#restoreWaiting = false;
        this.#restoreSubscriptions();
        this.#holdWritesWhileCatchingUp();
      }, true);
    } else {
      this.#restoreSubscriptions(true);
    }
  }

  /**
   * A new token. A changed `access.scopeAdmin` under the same `sub` means a host decided what each
   * subscription may see by the old verdict, so the next reconnect restores them all; the socket
   * that reconnect opens carries the new token. A changed `sub` needs nothing here: the Client
   * reconnects under a new id, which its host node has no record of, so it reports
   * `subscriptionRequired: true`.
   */
  onClaimsChange(): void {
    const claims = this.#client.claims as Readonly<AuthClaims> | null;
    if (!claims) return;
    const verdict = claims.access?.scopeAdmin === true;
    if (this.#lastScopeAdmin !== undefined && verdict !== this.#lastScopeAdmin) this.#scopeAdminChanged = true;
    this.#lastScopeAdmin = verdict;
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
   * for it. Every one is a roster subscribe or an unsubscribe, so `onRefused` hears only an Error:
   * a roster subscribe's goes to the push handler a host-reported error uses, and the rest are
   * logged.
   */
  #hostCall(remote: unknown, onRefused: ClientContinuation<any>, onUnsendable?: (err: unknown) => void): void {
    // `lmz.call` throws for a continuation it cannot send, a function in an argument say, and a
    // caller with something to undo hears it through `onUnsendable`.
    const send = (to: MeshNodeAddress): void => {
      try {
        this.#client.lmz.call(to.bindingName, to.instanceName, remote as never, onRefused, { onErrorOnly: true });
      } catch (err) {
        if (!onUnsendable) throw err;
        onUnsendable(err);
      }
    };
    const to = this.#addressOf();
    if (!(to instanceof Promise)) {
      send(to);
      return;
    }
    // The Client went away before its address was known, so nothing is sent.
    to.then(send, (err) => {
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
   * page on an old build reloads, once from one version to another.
   */
  async #versioned<T>(send: () => Promise<T>, stillWanted?: () => boolean): Promise<{ value: T } | { stale: OntologyStaleError }> {
    for (let attempt = 0; ; attempt++) {
      let result: unknown;
      try { result = await send(); } catch (e) { result = e; }
      if (!isOntologyStaleError(result)) {
        if (result instanceof Error) throw result;
        return { value: result as T };
      }
      // An op nothing holds any more, a subscription let go, is neither sent again nor decided:
      // a `checking` answer names the version the host is replacing, which says nothing here.
      if (stillWanted && !stillWanted()) return { stale: result };
      if (this.#handleStale(result, attempt < CHECKING_RETRY_LIMIT) === 'retry') {
        await new Promise((r) => setTimeout(r, CHECKING_RETRY_DELAY_MS));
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
      for (const s of subs) this.#holdOwnCommit(s, result.validFrom);
      // One moment for the whole transaction: every resource in it committed there.
      return { resources: subs.map(() => ({ result: 'committed', validFrom: result.validFrom })) };
    }
    const latestMoment = result.latestMoment;
    return { resources: subs.map((s) => {
      const r = resultOfOp(result.errors[s.rid]);
      return latestMoment === undefined ? r : { ...r, latestMoment };
    }) };
  }

  /**
   * The tab's own commit of a resource it subscribes to by id, as the server's copy: the host sends
   * the writer no message for that write, so nothing else brings it. A resource a live query holds
   * is left to the query's message, which the writer does get. The snapshot is built from the op
   * and the copy before it, so its `recordedClaims` are the Client's own claims as it holds them,
   * and its `ontologyVersion` the page's. Its value lacks any field the host's validator filled, so
   * it is kept in {@link #ownCommits} until a copy from the host replaces it. Nothing is written
   * where the copy before it is missing and the op is no create, since the op alone does not name
   * the resource's node. An undelete with no value holds the value of the tombstone before it.
   */
  #holdOwnCommit(s: QueueSubmission, validFrom: string): void {
    const key = this.#key(s.rid);
    if (!this.#subscriptionRegistry.has(key) || this.#holdCount.has(key)) return;
    const before = this.#held.get(key);
    if (before && before.meta.validFrom >= validFrom) return;
    const op = (s.op as EngineOp | undefined) ?? { op: 'update' as const, value: s.value };
    const claims = this.#client.claims as Readonly<AuthClaims> | null;
    if ((op.op !== 'create' && !before) || !claims) return;
    const value = (valueSentBy(op) ?? before!).value;
    const copy: Snapshot = {
      value: this.#storeAdapter.detach(value),
      meta: {
        nodeId: op.op === 'create' || op.op === 'move' ? op.nodeId : before!.meta.nodeId,
        typeName: op.op === 'create' ? op.typeName : before!.meta.typeName,
        ontologyVersion: this.#version ?? before?.meta.ontologyVersion ?? '',
        validFrom,
        validTo: op.op === 'delete' ? validFrom : END_OF_TIME,
        recordedClaims: toRecordedClaims(claims as AuthClaims),
        deleted: op.op === 'delete',
        latest: true,
      },
    };
    this.#held.set(key, copy);
    this.#ownCommits.add(copy);
  }

  /** What a reconnect the host node does not report as a loss still restores. */
  #afterReconnect(): void {
    if (this.#restoredOnThisConnection) return;
    if (this.#scopeAdminChanged) {
      this.#scopeAdminChanged = false;
      this.#restoreSubscriptions();
      return;
    }
    this.#resendPendingSubscribes();
  }

  /**
   * Restore every live subscription when the host node reports the subscriptions may be gone, or the
   * token's admin verdict changed: one catch-up names every query and every resource by id from its
   * own moment, and the host writes each one's row again where it dropped it or where the caller's
   * admin verdict changed. A query mid-read starts over, and after the first connection every
   * subscribe still awaiting its first answer is sent again. The org tree is one of the queries, and
   * the rosters are subscribed again. Profiles are the Client's, and
   * `MeshClient.onSubscriptionRequired` restores them; a profile's visibility never depends on the
   * admin verdict (ADR-012).
   */
  #restoreSubscriptions(firstConnection = false): void {
    this.#resendVersioned('all', firstConnection);
    // The tree is one of the queries, so it is restored with them.
  }

  /**
   * Send again every subscribe still awaiting its answer, and the tree's. One sent just as a socket
   * closed may never have reached its host, and nothing resends a call's frame. A resource subscribe
   * goes again and its first answer settles it; a query mid-read starts its read over, its pages
   * so far dropped; a catch-up asking starts over; a roster subscribe goes again until its first
   * roster.
   */
  #resendPendingSubscribes(): void {
    for (const attempt of this.#pendingSubscribes.values()) {
      if (!this.#answers.some((join) => join.attempt === attempt)) this.#sendSubscribe(attempt);
    }
    for (const entry of this.#queryEntries.values()) if (entry.read) this.#firstRead(entry);
    // A catch-up asking when the socket closed asks again, its members and waiters carried to the
    // new run.
    if (this.#catchUpRun?.started) this.#catchUp([], false);
    this.#resendVersioned('pending');
  }

  /**
   * The query, resource and roster subscriptions, each pinning the page's version at the Client's
   * own mesh node and carrying none at another. On `all`, one catch-up names every query and every
   * resource by id from its own moment, a query mid-read reads from the start, and every pending
   * subscribe and roster is sent again. On `pending`, only the rosters still awaiting their first
   * answer are.
   */
  #resendVersioned(which: 'all' | 'pending', firstConnection = false): void {
    const version = this.#version;
    const all = which === 'all';
    if (all) {
      // A subscribe still awaiting its first answer is sent again, even one whose answer waits for a
      // step, since the host may have dropped the row it wrote. At the first connection's own notice
      // it was asked for before the socket opened, and its call goes out on this connection.
      if (!firstConnection) for (const attempt of this.#pendingSubscribes.values()) this.#sendSubscribe(attempt);
      // A query mid-read starts its read over. Every other live query, and every resource by id no
      // subscribe awaits, is named in one catch-up, which writes each row again where the host lost
      // it or the caller's admin verdict changed. A query denied before has ended, and is no longer
      // held. Profiles are not resources by id here: they ride the Client's own channel, on the
      // PROFILE binding, and `MeshClient.onSubscriptionRequired` restores them.
      const behind: QueryEntry[] = [];
      for (const entry of this.#queryEntries.values()) {
        // At the first connection's own notice a read already under way was asked for before the
        // socket opened, and its call goes out on this connection: starting it again would read
        // the list twice, as it would the tree a page's factory opens at its start. Any later
        // restore, after a wipe or an install say, starts it over, since the host may hold no row.
        if (entry.read && firstConnection) continue;
        if (entry.read || entry.moment === undefined) this.#firstRead(entry);
        else behind.push(entry);
      }
      const byId = [...this.#subscriptionRegistry.keys()].some((key) => !this.#pendingSubscribes.has(key));
      // A catch-up asking when the socket closed is kept, and this one replaces it.
      if (behind.length > 0 || byId || this.#catchUpRun?.started) this.#catchUp(behind, false, { everything: true });
      this.#endQueriesTheTreeShutsOut();
    }
    // The standalone subscriber-list watchers; the roster re-arrives via handleQuerySubscribersUpdate.
    for (const [queryHash, entry] of this.#querySubscriberEntries) {
      if (!all && entry.ready.settled) continue;
      this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.subscribeCurrentSubscribers(version, entry.query),
        this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(this.#nodeKey, queryHash));
    }
  }

  /**
   * @internal Test-only — runs the same walk `onSubscriptionRequired` runs, for tests that
   * exercise what one restore does without forcing a lost subscription first.
   */
  _restoreSubscriptionsForTest(): void { this.#restoreSubscriptions(); }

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
       * {@link ResourceSubscription} handle synchronously (the subscriber row is
       * registered immediately); the initial snapshot arrives asynchronously on
       * `.snapshot`. The answer joins the tab in a step, as a first read does, so
       * it waits while a read or a catch-up runs, and `.snapshot` resolves once it
       * is applied, with the answer or a later version the step brought
       * (subsequent fanout pushes write through to bound state but do not
       * re-resolve). Each call increments the per-`(rt, rid)` handle refcount;
       * `[Symbol.dispose]()` decrements (per-handle, idempotent) and issues
       * `Star.resources.unsubscribe` only when the last handle releases.
       *
       * Each call sends its own subscribe and settles `.snapshot` from its own
       * answer, so a second call while the first is in flight is answered too.
       * The host keeps one row per `(rt, rid)` and Client, by `INSERT OR REPLACE`.
       */
      subscribe: (resourceType: string, resourceId: string): ResourceSubscription => {
        const refused = this.#refuseResourceSubscribe('subscribe', resourceType, resourceId);
        if (refused) return refused;
        this.#holdResource(resourceType, resourceId);
        return this.#resourceHandle(resourceType, resourceId, this.#subscribeResource(resourceType, resourceId));
      },

      /**
       * Create a resource and subscribe to it in one call. Returns a `using`-compatible
       * {@link ResourceSubscription} **synchronously** — refcount + `[Symbol.dispose]`
       * behave exactly as {@link resources.subscribe} — but the underlying
       * `Star.resources.subscribe` is deferred until the `create` transaction commits, so
       * `.snapshot` resolves with the freshly-created snapshot, where a plain `subscribe`
       * sent first would resolve `null` and then hear the create. If the create does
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
        return this.#resourceHandle(resourceType, resourceId, snapshot, () => { disposed = true; });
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
       * refcount and issues `Star.resources.unsubscribe` only when the last handle releases.
       * Use this standalone form when the subscribe and release sites legitimately
       * differ; otherwise prefer the `using` handle.
       */
      unsubscribe: (resourceType: string, resourceId: string): void => {
        this.#disposeSubscription(resourceType, resourceId);
      },

      /**
       * Subscribe to the current resources of one type under one node that match a filter, such as
       * `{ typeName: 'Deal', nodeId, filter: { 'value.stage': 'open' } }`. Returns a
       * `using`-compatible {@link QuerySubscription} synchronously, keyed by the canonical
       * `queryHash` the client computes itself. The whole result is read in pages and held, each
       * snapshot in the store's entry for its resource, and `ready` resolves once it is; a commit
       * that touches it arrives as a patch. A query the host refuses rejects `ready` with the
       * host's message, and a subscribe made after that refusal reads the query again under a
       * `ready` of its own. A person who cannot read the query's node is refused with
       * `PermissionDeniedError` naming it. One who loses `read` later ends the subscription, with
       * that Error as the handle's `readError`. Refcounted: `[Symbol.dispose]()` releases
       * `unsubscribeQuery` on the last handle.
       */
      subscribeCurrent: (query: QueryDescriptor): QuerySubscription => this.#subscribeList('current', query),

      /** {@link subscribeCurrent} of each resource's latest snapshot, a tombstone or not. */
      subscribeLatest: (query: QueryDescriptor): QuerySubscription => this.#subscribeList('latest', query),

      /**
       * {@link subscribeCurrent} of each deleted resource, as its tombstone, which sits in the store
       * at its type and id. A delete enters it and an undelete leaves it, with the change that
       * caused it.
       */
      subscribeDeleted: (query: QueryDescriptor): QuerySubscription => this.#subscribeList('deleted', query),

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
    this.#warnWriterFilter(queryHash, query);
    let entry = this.#queryEntries.get(queryHash);
    if (!entry) {
      entry = { call, query, queryHash, resourceIds: new Set(), refcount: 0, ready: pendingReady(), listeners: new Set() };
      this.#queryEntries.set(queryHash, entry);
      this.#firstRead(entry);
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
   * The `ready` a caller asking for a query now waits on. When the query's last first read was
   * refused, the caller gets a `ready` of its own, and the query is read again unless a read is
   * already under way. A handle handed out before the refusal keeps its rejection.
   */
  #readyFor(entry: QueryEntry): Promise<void> {
    if (entry.refusal !== undefined && entry.ready.settled) {
      entry.ready = pendingReady();
      if (!entry.read) this.#firstRead(entry);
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
      this.#versionFor(operation, resourceType);
      return undefined;
    } catch (err) {
      return refusedResourceHandle(err);
    }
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
        if (this.#resourceAccess.get(key) === access) this.#disposeSubscription(resourceType, resourceId);
      },
    };
  }

  /**
   * Decrement the per-`(rt, rid)` handle refcount; on the last release, drop the
   * local registry entry first (a reconnect mid-call can't resurrect it) then
   * issue `Star.resources.unsubscribe`. Shared by handle `[Symbol.dispose]()` and the
   * standalone `unsubscribe`.
   */
  #disposeSubscription(resourceType: string, resourceId: string): void {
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
    this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.unsubscribe(resourceType, resourceId), this.#client.ctn<NebulaClient>().logRefusal('unsubscribe'));
  }

  /**
   * Decrement a query subscription's refcount; on the last release drop what it holds and issue
   * `unsubscribeQuery`. Shared by the handle's `[Symbol.dispose]()`. An entry a denial ended is no
   * longer held, so its handles release nothing, and a newer subscription to the query stays held.
   */
  #disposeQuerySubscription(entry: QueryEntry): void {
    const { queryHash } = entry;
    if (this.#queryEntries.get(queryHash) !== entry) return;
    if (entry.refcount > 1) { entry.refcount--; return; }
    this.#queryEntries.delete(queryHash);
    if (entry.read) this.#holds.delete(entry.read);
    entry.read = undefined;
    entry.joining = undefined;
    this.#setResult(entry, new Set());
    void this.#drain();
    this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.unsubscribeQuery(queryHash), this.#client.ctn<NebulaClient>().logRefusal('unsubscribeQuery'));
  }

  /**
   * Subscribe to one resource, and join its answer in a step, as a first read joins. Refuses
   * synchronously, before any bookkeeping, an app's type the page holds no version for. Rejects with
   * `PermissionDeniedError` for a resource its person cannot read, which ends the subscription, for a
   * refused subscribe and for a stale version, and the registry entry goes, so a reconnect's
   * catch-up does not name it. One still unanswered when the Client reconnects is sent again, since a
   * frame sent as a socket closed may never have reached its host, and the first answer settles it.
   */
  #subscribeResource(resourceType: string, resourceId: string): Promise<Snapshot | null> {
    const version = this.#versionFor('subscribe', resourceType);
    const key = this.#key(resourceId);
    this.#subscriptionRegistry.set(key, { resourceType, resourceId });
    return new Promise((resolve, reject) => {
      const attempt: PendingSubscribe = { resourceType, resourceId, version, resolve, reject, settled: false };
      this.#pendingSubscribes.set(key, attempt);
      this.#sendSubscribe(attempt);
    });
  }

  /**
   * Send `attempt`'s subscribe. Its answer waits in {@link #answers} for a step, which keeps it only
   * where the step holds no later version and moves the tab's moment to the answer's where that is
   * later, so the resource never shows a moment the tab's lists have not reached. The attempt stays
   * pending until then, so a catch-up meanwhile does not name it.
   */
  #sendSubscribe(attempt: PendingSubscribe): void {
    const { resourceType, resourceId, version } = attempt;
    const key = this.#key(resourceId);
    void this.#versioned(() => this.#hostCallAsync<SubscribeAnswer>(this.#client.ctn<ResourcesHostNode>().resources.subscribe(version, resourceType, resourceId), { timeoutMs: this.#subscribeTimeoutMs },
    ), () => this.#subscriptionRegistry.has(key)).then((outcome) => {
      if ('stale' in outcome) throw outcome.stale;
      this.#answers.push({ attempt, answer: outcome.value });
      void this.#drain();
    }).catch((error: unknown) => {
      if (attempt.settled) return;
      // A disconnect ends the wait for its answer; the reconnect sends it again.
      if (this.#client.connectionState !== 'connected') return;
      attempt.settled = true;
      if (this.#pendingSubscribes.get(key) === attempt) this.#pendingSubscribes.delete(key);
      if (!this.#pendingSubscribes.has(key)) this.#subscriptionRegistry.delete(key);
      attempt.reject(error);
    });
  }

  // ─── A live query's result ─────────────────────────────────────────

  /**
   * Read a query's whole result from the start, a page at a time, apart from the store, and then
   * hold it. Every page is as of the moment the subscribe's first page names, and the tab holds
   * every message that arrives meanwhile. After the last page the result waits to join until no
   * other read or catch-up is under way; it then joins the store in one step with every held
   * message, an entry already at a later version kept, and `ready` resolves. A read started while
   * one runs replaces it, and the older read's pages are dropped.
   */
  #firstRead(entry: QueryEntry): void {
    const read = {};
    if (entry.read) this.#holds.delete(entry.read);
    entry.read = read;
    entry.joining = undefined;
    this.#holds.add(read);
    void (async () => {
      try {
        const joining = await this.#readQueryPages(entry, () => entry.read === read);
        if (!joining) return;
        entry.joining = joining;
        entry.read = undefined;
      } catch (error) {
        if (entry.read !== read) return;
        // A disconnect ends the wait for a page; the reconnect starts the read over.
        if (this.#client.connectionState !== 'connected') return;
        entry.read = undefined;
        if (entry.ready.settled) { this.#refusedWhileReady(entry, error); return; }
        log.warn('a query read was refused', { typeName: entry.query.typeName, nodeId: entry.query.nodeId, error });
        entry.refusal = error;
        entry.ready.settled = true;
        entry.ready.reject(error);
      } finally {
        this.#holds.delete(read);
        void this.#drain();
      }
    })();
  }

  /**
   * Read a query's whole result from the start, a page at a time, each page as of the moment the
   * first names, and subscribe it there. Resolves with the result to join, or the node that refused
   * it, and with nothing once `stillWanted` says a newer read or a replaced catch-up took its place.
   */
  async #readQueryPages(entry: QueryEntry, stillWanted: () => boolean): Promise<NonNullable<QueryEntry['joining']> | undefined> {
    log.debug('first read', { queryHash: entry.queryHash, typeName: entry.query.typeName, nodeId: entry.query.nodeId });
    const version = this.#versionFor(READ_MEMBERS[entry.call].subscribe, entry.query.typeName);
    const pages: QueryPage[] = [];
    let cursor: string | undefined;
    do {
      const door = this.#client.ctn<ResourcesHostNode>().resources;
      // The first page subscribes, and each later one reads on through the call's query member.
      const outcome = await this.#versioned(() => this.#hostCallAsync<QueryPage>(cursor === undefined
        ? door[READ_MEMBERS[entry.call].subscribe](version, entry.query)
        : door[READ_MEMBERS[entry.call].query](version, entry.query, cursor), { timeoutMs: this.#subscribeTimeoutMs }));
      if (!stillWanted()) return undefined;
      if ('stale' in outcome) throw outcome.stale;
      const page = outcome.value;
      if (page.deniedNodes) return { deniedNodes: page.deniedNodes };
      pages.push(page);
      cursor = page.cursor;
    } while (cursor);
    const snapshots = new Map<string, Snapshot>();
    for (const each of pages) for (const { resourceId, value, meta } of each.snapshots) snapshots.set(resourceId, { value, meta });
    return { moment: pages[0]?.moment ?? '', snapshots };
  }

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
   * Nothing asks again: the page subscribes again once its person can read the node. Its callers
   * never pass an entry mid-read.
   */
  #endQuery(entry: QueryEntry, error: Error): Array<() => void> {
    this.#queryEntries.delete(entry.queryHash);
    entry.joining = undefined;
    entry.moment = undefined;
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
    if (!entry || entry.moment === undefined) return undefined;
    const nodes: OrgNodes = {};
    for (const nodeId of entry.resourceIds) {
      const held = this.#held.get(this.#key(nodeId));
      if (held) nodes[nodeId] = { value: held.value as OrgNodeValue, meta: held.meta };
    }
    return nodes;
  }

  /**
   * Apply the messages that arrived, in order, each as one step, unless a read or a catch-up is under
   * way, which holds them. A message that starts a catch-up is applied in no part, and it and every
   * message behind it wait for that catch-up. A message that sends a query to read from the start
   * starts that read, and the messages after it wait for it. The loop ends only on a hold, so
   * {@link #catchUp} takes its hold at once, before its random wait: a message that stopped at the
   * head with no hold would be planned again without end, and no timer would fire.
   */
  #drain(): Promise<void> {
    return this.#step(async () => {
      while (this.#holds.size === 0) {
        const joining = [...this.#queryEntries.values()].filter((entry) => entry.joining);
        if (joining.length === 0 && this.#messages.length === 0 && this.#answers.length === 0) return;
        const step = this.#newStep();
        if (joining.length > 0 || this.#answers.length > 0) {
          // The first reads that finished, every message held while they ran and the subscribes
          // answered meanwhile, as one step, so no list or resource joins at a moment another has
          // not reached.
          for (const entry of joining) this.#planJoin(step, entry);
          await this.#planQueued(step, this.#messages.length);
          this.#planAnswers(step);
        } else {
          await this.#planQueued(step, 1);
        }
        this.#applyStep(step);
      }
    }).catch((error: unknown) => { log.warn('a step could not be applied', { error }); });
  }

  /** Run `work` after every step already queued, and before any queued after it. */
  #step(work: () => Promise<void> | void): Promise<void> {
    const run = this.#steps.then(work);
    this.#steps = run.catch(() => {});
    return run;
  }

  #newStep(): Step {
    return {
      latest: new Map(this.#held), snapshots: [], results: new Map(), denials: new Map(), readAgain: new Set(),
      missed: new Set(), momentsOnly: new Set(), refused: new Map(), resources: new Map(), deniedAt: new Map(), joined: new Set(), answered: [],
    };
  }

  /** Move `step`'s moment to `moment` where that is later. */
  #moveMoment(step: Step, moment: string): void {
    if (step.moment === undefined || moment > step.moment) step.moment = moment;
  }

  /**
   * A resource subscribed by id in `step`: kept only where the step holds no later version of it.
   * The version a list's patch in the same step brought is kept too, so the update reaches the
   * Client's path for a resource by id, which every update takes.
   */
  #planResource(step: Step, typeName: string, resourceId: string, snapshot: Snapshot): void {
    const key = this.#key(resourceId);
    const held = step.latest.get(key);
    if (held && held.meta.validFrom > snapshot.meta.validFrom) return;
    step.latest.set(key, snapshot);
    step.resources.set(resourceId, { typeName, update: snapshot });
  }

  /**
   * Each subscribe by id answered since the last step, in `step`, planned after the step's messages
   * so a later version one brought is kept. A snapshot is kept where the step holds no later
   * version, and `null` where the step holds no version from after the answer's moment. A message
   * from after the answer's moment that took the tab's read away keeps its denial.
   */
  #planAnswers(step: Step): void {
    for (const join of this.#answers.splice(0)) {
      const { attempt: { resourceType, resourceId }, answer } = join;
      step.answered.push(join);
      if ('deniedNodes' in answer) {
        step.resources.set(resourceId, { typeName: resourceType, update: { deniedNodes: answer.deniedNodes } });
        continue;
      }
      const deniedAt = step.deniedAt.get(resourceId);
      if (deniedAt !== undefined && (answer.moment === undefined || deniedAt > answer.moment)) continue;
      if (answer.moment !== undefined) this.#moveMoment(step, answer.moment);
      if (answer.snapshot) { this.#planResource(step, resourceType, resourceId, answer.snapshot); continue; }
      const held = step.latest.get(this.#key(resourceId));
      if (held && (answer.moment === undefined || held.meta.validFrom > answer.moment)) continue;
      step.resources.set(resourceId, { typeName: resourceType, update: null });
    }
  }

  /** Whether `entry` has already been sent elsewhere in `step`, so a later push for it is not applied. */
  #settledIn(step: Step, entry: QueryEntry): boolean {
    return step.denials.has(entry) || step.refused.has(entry) || step.readAgain.has(entry) || step.missed.has(entry) || step.momentsOnly.has(entry);
  }

  /** A finished first read in `step`: its snapshots, each kept only where no later version is held. */
  #planJoin(step: Step, entry: QueryEntry): void {
    const joining = entry.joining!;
    entry.joining = undefined;
    if (!('deniedNodes' in joining)) step.joined.add(entry);
    this.#planRead(step, entry, joining);
  }

  /** A whole read of `entry` in `step`, a first read's or a catch-up's: its snapshots, each kept only
   *  where no later version is held, or the node that refused it. */
  #planRead(step: Step, entry: QueryEntry, read: NonNullable<QueryEntry['joining']>): void {
    if ('deniedNodes' in read) { step.results.delete(entry); step.denials.set(entry, read.deniedNodes); return; }
    for (const [resourceId, snapshot] of read.snapshots) {
      const held = step.latest.get(this.#key(resourceId));
      if (held && held.meta.validFrom >= snapshot.meta.validFrom) continue;
      step.latest.set(this.#key(resourceId), snapshot);
      step.snapshots.push([entry.query.typeName, resourceId, snapshot]);
    }
    step.results.set(entry, { moment: read.moment, ids: new Set(read.snapshots.keys()) });
    this.#moveMoment(step, read.moment);
  }

  /**
   * Plan up to `count` queued messages in `step`, in the order they arrived. The first that starts a
   * catch-up stays at the head of the queue, with every message behind it, until that catch-up's
   * step plans them.
   */
  async #planQueued(step: Step, count: number): Promise<void> {
    for (let i = 0; i < count && this.#messages.length > 0; i++) {
      if (!(await this.#planMessage(step, this.#messages[0]!))) return;
      this.#messages.shift();
    }
  }

  /**
   * Whether `message` starts a catch-up in `step`, judged against the result and moment the step has
   * brought each query to so far: a push after a lost one, or one carrying a query's moment alone,
   * which every tab of the query got. Each such query is marked, so the step starts the catch-up.
   */
  #startsCatchUp(step: Step, message: PushMessage): boolean {
    let starts = false;
    for (const [queryHash, push] of Object.entries(message.pushes)) {
      const entry = this.#queryEntries.get(queryHash);
      if (!entry || this.#settledIn(step, entry) || 'deniedNodes' in push) continue;
      const moment = step.results.get(entry)?.moment ?? entry.moment;
      if (moment === undefined || message.moment <= moment) continue;
      if (push.previousMoment > moment) { step.missed.add(entry); starts = true; }
      else if (!('patch' in push)) { step.momentsOnly.add(entry); starts = true; }
    }
    return starts;
  }

  /**
   * One message in `step`, each entry against the result and moment the step has brought it to so
   * far. A message that starts a catch-up ({@link #startsCatchUp}) is planned in no part, and
   * answers `false`. An entry for a query this tab holds no moment for reads that query from the
   * start.
   */
  async #planMessage(step: Step, message: PushMessage): Promise<boolean> {
    if (this.#startsCatchUp(step, message)) return false;
    for (const [queryHash, push] of Object.entries(message.pushes)) {
      const entry = this.#queryEntries.get(queryHash);
      if (!entry || this.#settledIn(step, entry)) continue;
      if ('deniedNodes' in push) { step.results.delete(entry); step.denials.set(entry, push.deniedNodes); continue; }
      const moment = step.results.get(entry)?.moment ?? entry.moment;
      if (moment === undefined) { step.readAgain.add(entry); continue; }
      // A later push with moments alone stopped the message at #startsCatchUp; this narrows the type.
      if (message.moment <= moment || !('patch' in push)) continue;
      await this.#planPatch(step, entry, message.moment, push.patch, push.previousValidFrom);
    }
    for (const [resourceId, update] of Object.entries(message.resources)) {
      if ('deniedNodes' in update && !('meta' in update)) {
        step.resources.set(resourceId, { typeName: update.typeName, update: { deniedNodes: update.deniedNodes } });
        step.deniedAt.set(resourceId, message.moment);
      } else {
        const snapshot = update as Snapshot;
        this.#planResource(step, snapshot.meta.typeName, resourceId, snapshot);
      }
    }
    this.#moveMoment(step, message.moment);
    return true;
  }

  /**
   * One query's patch in `step`: each resource that entered, changed or left, reading a resource
   * whole where its patch was cut from a version the tab does not hold. A read refused sends the
   * query to read from the start.
   */
  async #planPatch(
    step: Step, entry: QueryEntry, moment: string, patch: Record<string, Snapshot | MergePatch[] | null>,
    previousValidFrom: Record<string, string> | undefined,
  ): Promise<void> {
    const ids = new Set(step.results.get(entry)?.ids ?? entry.resourceIds);
    for (const [resourceId, change] of Object.entries(patch)) {
      if (change === null) { ids.delete(resourceId); continue; }
      const now = await this.#resolveChange(entry.query.typeName, resourceId, change, previousValidFrom?.[resourceId], moment, step.latest);
      if (now === 'read again') { step.results.delete(entry); step.readAgain.add(entry); return; }
      if (now === null) { ids.delete(resourceId); continue; }
      ids.add(resourceId);
      if (now !== 'have') { step.latest.set(this.#key(resourceId), now); step.snapshots.push([entry.query.typeName, resourceId, now]); }
    }
    step.results.set(entry, { moment, ids });
  }

  /**
   * Make every change `step` worked out, at once, then start what it sent elsewhere. Each list's
   * listeners are told only after every list has its new result, so a listener reading two lists
   * never sees one moved and the other not.
   */
  #applyStep(step: Step): void {
    const current = (entry: QueryEntry) => this.#queryEntries.get(entry.queryHash) === entry;
    const changed = new Set<QueryEntry>();
    for (const [typeName, resourceId, snapshot] of step.snapshots) this.#hold(typeName, resourceId, snapshot);
    for (const [entry, { moment, ids }] of step.results) {
      if (!current(entry)) continue;
      entry.moment = moment;
      this.#setResult(entry, ids, false);
      changed.add(entry);
    }
    const ended: Array<() => void> = [];
    for (const [entry, deniedNodes] of step.denials) {
      if (!current(entry)) continue;
      ended.push(...this.#endQuery(entry, deniedError(deniedNodes)));
    }
    // A query its host refused ends with the Error, and its row goes, so no later catch-up names it.
    for (const [entry, error] of step.refused) {
      if (!current(entry)) continue;
      if (entry.ready.settled) this.#refusedWhileReady(entry, error);
      ended.push(...this.#endQuery(entry, error));
      this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.unsubscribeQuery(entry.queryHash),
        this.#client.ctn<NebulaClient>().logRefusal('unsubscribeQuery'));
    }
    for (const cb of [...[...changed].flatMap((entry) => [...entry.listeners]), ...ended]) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
    }
    // Through the Client's own path for a resource update, the one every update takes, naming this
    // mesh node so the update comes back here. A resource its host refused ends as a denied one
    // does, and its row goes.
    for (const [resourceId, { typeName, update }] of step.resources) {
      if (update !== null && 'refused' in update) {
        if (!this.#subscriptionRegistry.has(this.#key(resourceId))) continue;
        this.#endResource(typeName, resourceId, update.refused);
        this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.unsubscribe(typeName, resourceId), this.#client.ctn<NebulaClient>().logRefusal('unsubscribe'));
        continue;
      }
      this.#client.applyResourceUpdate(typeName, resourceId, update, this.#keyNode);
    }
    // A subscribe resolves with the copy the step left, its answer or a later version. A denied one
    // was rejected as its denial ended the subscription.
    for (const { attempt, answer } of step.answered) {
      if (attempt.settled) continue;
      attempt.settled = true;
      const key = this.#key(attempt.resourceId);
      if (this.#pendingSubscribes.get(key) === attempt) this.#pendingSubscribes.delete(key);
      if ('deniedNodes' in answer) attempt.reject(deniedError(answer.deniedNodes));
      else attempt.resolve(this.#held.get(key) ?? answer.snapshot);
    }
    // The tab's moment moves only where nothing in the step was left behind its moment.
    if (step.moment !== undefined && step.missed.size === 0 && step.momentsOnly.size === 0 && step.readAgain.size === 0
      && (this.#moment === undefined || step.moment > this.#moment)) {
      this.#moment = step.moment;
    }
    for (const entry of step.readAgain) if (current(entry)) this.#firstRead(entry);
    // A gap or a moment alone catches up the whole tab, so nothing it holds is left at an older moment.
    const behind = [...step.missed, ...step.momentsOnly].filter(current);
    if (behind.length > 0) this.#catchUp(behind, step.missed.size === 0, { everything: true });
    for (const entry of step.joined) {
      if (entry.read) continue;
      // A query whose first read was refused as stale holds a whole result once a later read joins.
      entry.answered = true;
      if (entry.ready.settled) continue;
      entry.ready.settled = true;
      entry.ready.resolve();
      entry.refusal = undefined;
    }
    // The tree's patch and the lists' patches were applied above as one step, so a list the tree
    // now shuts its person out of is ended on the tree as the step leaves it.
    for (const entry of changed) if (entry.query.typeName === ORG_NODE_TYPE) { this.#endQueriesTheTreeShutsOut(); break; }
  }

  /** Run `work` after a random wait up to {@link SHARED_CAUSE_SPREAD_MS}, holding every message
   *  meanwhile when `hold`. */
  #afterSpread(work: () => void, hold: boolean): void {
    const wait = this.#random() * SHARED_CAUSE_SPREAD_MS;
    if (wait <= 0) { work(); return; }
    const token = {};
    if (hold) this.#holds.add(token);
    setTimeout(() => {
      try {
        work();
      } finally {
        if (hold) {
          this.#holds.delete(token);
          void this.#drain();
        }
      }
    }, wait);
  }

  /**
   * Hold this mesh node's writes while a catch-up runs or a restore waits to send one, from its
   * random wait to its step, and lift the hold once neither does. A write already sent waits for its
   * answer. `decide` has the engine decide each write it kept from where the tab now is, which only
   * a catch-up whose step was applied may ask: the tab is then at that catch-up's moment.
   */
  #holdWritesWhileCatchingUp(decide = false): void {
    const hold = this.#catchUpRun !== undefined || this.#restoreWaiting;
    if (hold === this.#writesHeld) return;
    this.#writesHeld = hold;
    if (hold) this.#engine.holdWrites();
    else this.#engine.releaseWrites(decide ? (members) => this.#decideHeld(members) : undefined);
  }

  /**
   * A transaction the hold kept, decided as its host would answer it, or nothing to send it. The
   * tab decides one only when it holds the resource of every op, by a query or by id, no op is a
   * create, and some op's resource is at a later version than the op names. Each such op is a
   * conflict, `deleted` where the copy is a tombstone and the op no undelete, and every other op
   * `sibling-refused`. Each carries the tab's moment as its `latestMoment`, since the tab holds
   * every op's resource as of it.
   */
  #decideHeld(members: HeldMember[]): ServerResourceResult[] | undefined {
    const moment = this.#moment;
    if (moment === undefined) return undefined;
    const copies: Array<{ copy: Snapshot; named: string; undelete: boolean }> = [];
    for (const member of members) {
      const op = member.op as EngineOp | undefined;
      if (op?.op === 'create') return undefined;
      const copy = this.#copyOf(member.rid);
      if (!copy) return undefined;
      copies.push({ copy, named: (op && op.ifUnchangedSince) ?? member.ifUnchangedSince, undelete: op?.op === 'undelete' });
    }
    if (!copies.some(({ copy, named }) => copy.meta.validFrom > named)) return undefined;
    log.debug('a held write is decided in the tab', { resources: members.map((m) => m.rid), moment });
    return copies.map(({ copy, named, undelete }): ServerResourceResult => {
      if (copy.meta.validFrom <= named) return { result: 'sibling-refused', latestMoment: moment };
      // The host answers an undelete of a resource changed since its tombstone as a conflict.
      return { result: copy.meta.deleted === true && !undelete ? 'deleted' : 'conflict', latestMoment: moment };
    });
  }

  /**
   * Bring the tab forward from the moments it holds, holding every message until the catch-up's
   * step is applied. One request names each query with the moment it holds, each resource
   * subscribed by id with the version {@link #held} keeps, and each refused resource the tab reads
   * once. A page that carries `hasMore` is followed by one naming each query from the moment the
   * pages so far brought it to. Every page is applied in one step after the last, with each query
   * the host answered `readWhole` read whole first. Members named while a run waits to start join
   * it, and a run already asking is replaced by one that carries its members and its waiters.
   * `spread` waits a random while first, for a cause every tab shares. Answers the run's outcome,
   * which settles once the step is applied.
   */
  #catchUp(entries: Iterable<QueryEntry>, spread: boolean, more?: { everything?: boolean; readOnce?: ReadOnceMember[] }): CatchUpOutcome {
    const current = this.#catchUpRun;
    if (current && !current.started) {
      for (const entry of entries) current.entries.add(entry);
      if (more?.everything) current.everything = true;
      for (const member of more?.readOnce ?? []) current.readOnce.set(member.resourceId, member);
      return current.outcome;
    }
    const run: CatchUpRun = {
      entries: new Set<QueryEntry>([...(current?.entries ?? []), ...entries]),
      everything: (current?.everything ?? false) || (more?.everything ?? false),
      readOnce: new Map([...(current?.readOnce ?? []), ...(more?.readOnce ?? []).map((m) => [m.resourceId, m] as const)]),
      started: false,
      outcome: current?.outcome ?? { done: newWait<void>(), readOnce: new Map() },
    };
    if (current) this.#holds.delete(current);
    this.#catchUpRun = run;
    this.#holds.add(run);
    this.#holdWritesWhileCatchingUp();
    void this.#runCatchUp(run, spread);
    return run.outcome;
  }

  async #runCatchUp(run: CatchUpRun, spread: boolean): Promise<void> {
    // A run whose page a disconnect cut off keeps its hold and its waiters, and the reconnect
    // replaces it.
    let keep = false;
    // Whether its step was applied, so the writes it held can be decided from where it left the tab.
    let applied = false;
    try {
      const wait = spread ? this.#random() * SHARED_CAUSE_SPREAD_MS : 0;
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      if (this.#catchUpRun !== run) return;
      run.started = true;
      const version = this.#version;
      let asked: QueryEntry[] = [];
      let byId: CaughtUpResource[] = [];
      let readOnce: ReadOnceMember[] = [];
      // Built as a step, so each moment is read after any step already changing it has finished.
      await this.#step(() => {
        asked = (run.everything ? [...this.#queryEntries.values()] : [...run.entries]).filter((entry) =>
          this.#queryEntries.get(entry.queryHash) === entry && !entry.read && !entry.joining && entry.moment !== undefined);
        byId = [...this.#subscriptionRegistry]
          .filter(([key]) => !this.#pendingSubscribes.has(key))
          .map(([key, { resourceType, resourceId }]) => {
            const held = this.#held.get(key);
            return { typeName: resourceType, resourceId, base: held && !this.#ownCommits.has(held) ? held : undefined };
          });
        const named = new Set(byId.map((member) => member.resourceId));
        readOnce = [...run.readOnce.values()].filter((member) => !named.has(member.resourceId) && !this.#holdCount.has(this.#key(member.resourceId)));
      });
      if (this.#catchUpRun !== run) return;
      // Each query's moment as the pages so far brought it; a query answered otherwise than by a
      // patch is named on no later page.
      const moments = new Map(asked.map((entry) => [entry, entry.moment!] as const));
      const wholes = new Set<QueryEntry>();
      const pages: CatchUpPage[] = [];
      for (let page = 1; moments.size + byId.length + readOnce.length > 0; page++) {
        const requests: CatchUpRequest[] = [
          ...[...moments].map(([entry, moment]) => ({ query: storedFormOf(entry.call, entry.query), moment })),
          ...byId.map(({ resourceId, base }) => (base ? { resourceId, validFrom: base.meta.validFrom } : { resourceId })),
          ...readOnce.map(({ resourceId, validFrom }) => (validFrom === undefined
            ? { resourceId, readOnce: true as const } : { resourceId, validFrom, readOnce: true as const })),
        ];
        log.debug('catch up', {
          queries: [...moments.keys()].map((entry) => entry.queryHash), resources: byId.map((m) => m.resourceId),
          readOnce: readOnce.map((m) => m.resourceId), page,
        });
        const outcome = await this.#versioned(() => this.#hostCallAsync<CatchUpPage>(this.#client.ctn<ResourcesHostNode>().resources.catchUp(version, requests), { timeoutMs: this.#subscribeTimeoutMs }));
        // A page answered after its run was replaced is dropped, since the replacement asks for
        // every member this run named.
        if (this.#catchUpRun !== run) return;
        if ('stale' in outcome) throw outcome.stale;
        pages.push(outcome.value);
        for (const [entry] of moments) {
          const answer = outcome.value.queries[entry.queryHash];
          if (!answer) continue;
          if ('patch' in answer) { moments.set(entry, outcome.value.moment); continue; }
          if ('readWhole' in answer) wholes.add(entry);
          moments.delete(entry);
        }
        if (!outcome.value.hasMore) break;
      }
      // A query the host cannot answer from its moment is read whole, and the read joins the step.
      const reads = new Map<QueryEntry, NonNullable<QueryEntry['joining']>>();
      for (const entry of wholes) {
        if (this.#queryEntries.get(entry.queryHash) !== entry || entry.read) continue;
        log.debug('read whole', { queryHash: entry.queryHash });
        const read = await this.#readQueryPages(entry, () => this.#catchUpRun === run);
        if (!read) return;
        reads.set(entry, read);
      }
      const last = pages.at(-1);
      await this.#step(async () => {
        const step = this.#newStep();
        for (const page of pages) await this.#planCatchUp(step, page, asked);
        for (const [entry, read] of reads) {
          if (this.#queryEntries.get(entry.queryHash) !== entry || entry.read || entry.joining) continue;
          this.#planRead(step, entry, read);
        }
        if (last) {
          this.#planCaughtUpResources(step, last.resources ?? {}, byId);
          for (const { resourceId } of readOnce) {
            const answer = last.resources?.[resourceId];
            if (answer && 'snapshot' in answer) run.outcome.readOnce.set(resourceId, answer.snapshot);
            else if (answer && 'deniedNodes' in answer) run.outcome.readOnce.set(resourceId, { deniedNodes: answer.deniedNodes });
          }
          this.#moveMoment(step, last.moment);
        }
        // The first reads that finished meanwhile, every message put off and the subscribes answered
        // meanwhile join this step, unless another read or wait still holds them.
        if ([...this.#holds].every((hold) => hold === run)) {
          for (const entry of this.#queryEntries.values()) if (entry.joining) this.#planJoin(step, entry);
          await this.#planQueued(step, this.#messages.length);
          this.#planAnswers(step);
        }
        this.#applyStep(step);
      });
      // A run replaced while its step was worked out leaves its waiters to the run that replaced it.
      if (this.#catchUpRun !== run) return;
      this.#catchUpRun = undefined;
      applied = true;
      this.#catchUpFailures = 0;
      run.outcome.done.resolve();
    } catch (error) {
      if (this.#catchUpRun !== run) return;
      // A wait a disconnect ended is no failure: the reconnect replaces the run.
      if (this.#client.connectionState !== 'connected') { keep = true; return; }
      // A stale ontology went to the stale handler, which decided whether the page reloads.
      if (isOntologyStaleError(error)) {
        this.#catchUpRun = undefined;
        run.outcome.done.reject(error);
        return;
      }
      this.#catchUpFailures++;
      if (this.#catchUpFailures >= CATCH_UP_FAILURE_LIMIT) {
        log.warn('catch-ups keep failing, so the Client stops', { error, failures: this.#catchUpFailures });
        // The stop ends this run, its waiters and the writes it holds, through `onStopped`.
        this.#stopClient(new OutOfSyncError(`${CATCH_UP_FAILURE_LIMIT} catch-ups in a row failed, so this page stopped. Load it again.`));
        return;
      }
      // Nothing goes on past a failed catch-up: the same run goes again after the random wait,
      // keeping its hold and its waiters, and a cause that arrives meanwhile joins it.
      log.warn('a catch-up failed, so it is tried again', { error, failures: this.#catchUpFailures });
      keep = true;
      run.started = false;
      void this.#runCatchUp(run, true);
    } finally {
      if (!keep) this.#holds.delete(run);
      this.#holdWritesWhileCatchingUp(applied);
      void this.#drain();
    }
  }

  /**
   * One catch-up page in `step`, as {@link #planMessage} plans a message. A query denied or refused
   * ends, one answered `readWhole` is planned with its read, and one ended, reading or waiting to
   * join since the request is left as it is.
   */
  async #planCatchUp(step: Step, page: CatchUpPage, asked: QueryEntry[]): Promise<void> {
    for (const entry of asked) {
      const answer = page.queries[entry.queryHash];
      if (!answer || entry.read || entry.joining || this.#queryEntries.get(entry.queryHash) !== entry || this.#settledIn(step, entry)) continue;
      if ('deniedNodes' in answer) { step.results.delete(entry); step.denials.set(entry, answer.deniedNodes); continue; }
      if ('refused' in answer) { step.results.delete(entry); step.refused.set(entry, answer.refused); continue; }
      if ('readWhole' in answer) continue;
      const moment = step.results.get(entry)?.moment ?? entry.moment;
      if (moment !== undefined && page.moment <= moment) continue;
      await this.#planPatch(step, entry, page.moment, answer.patch, answer.previousValidFrom);
    }
  }

  /**
   * The last page's answer for each resource subscribed by id, in `step`. A member it leaves out is
   * unchanged. A patch applies to the copy the request named, so a copy that moved since, the tab's
   * own commit say, is kept where it is later.
   */
  #planCaughtUpResources(step: Step, answers: Record<string, CatchUpResourceEntry>, byId: CaughtUpResource[]): void {
    for (const { typeName, resourceId, base } of byId) {
      const answer = answers[resourceId];
      if (answer === undefined) continue;
      if ('refused' in answer) { step.resources.set(resourceId, { typeName, update: { refused: answer.refused } }); continue; }
      if ('deniedNodes' in answer) { step.resources.set(resourceId, { typeName, update: { deniedNodes: answer.deniedNodes } }); continue; }
      if ('patch' in answer) {
        if (!base || base.meta.validFrom !== answer.previousValidFrom) {
          log.warn('a catch-up patched a version the tab did not name', { resourceId, named: base?.meta.validFrom, cutFrom: answer.previousValidFrom });
          continue;
        }
        this.#planResource(step, typeName, resourceId, patched(base, answer.patch));
        continue;
      }
      if (answer.snapshot === null) { step.resources.set(resourceId, { typeName, update: null }); continue; }
      this.#planResource(step, typeName, resourceId, answer.snapshot);
    }
  }

  /**
   * The server's copy of each resource a write's conflict check refused, for the conflict path to
   * run against: the engine's `catchUp`. The tab is first brought to `latestMoment`, unless it is
   * there already: its moment is that or later, and its copy of each refused resource is later
   * than the moment the op named. A refused resource the tab keeps no copy of is read once. A
   * refusal joins a catch-up waiting to start. One that had started before the refusal is waited
   * on, and the test made again. A resource a query held at the refusal can leave the query in the
   * catch-up's step, so a resource left with no copy is read once by one more catch-up.
   */
  async #serverCopies(refused: RefusedResource[], latestMoment: string | undefined): Promise<Map<string, ServerCopy>> {
    const readAsked = new Set<string>();
    let catchUpsAsked = 0;
    for (let round = 0; ; round++) {
      const decided: { waitOn?: CatchUpOutcome; startedBefore?: true } = {};
      await this.#step(() => {
        if (this.#canSkip(refused, latestMoment)) return;
        const current = this.#catchUpRun;
        if (current?.started && round === 0) {
          decided.waitOn = current.outcome;
          decided.startedBefore = true;
          return;
        }
        const readOnce = refused.filter(({ rid }) => this.#copyOf(rid) === undefined)
          .map(({ rt, rid, ifUnchangedSince }) => ({ typeName: rt, resourceId: rid, validFrom: ifUnchangedSince }));
        for (const { resourceId } of readOnce) readAsked.add(resourceId);
        catchUpsAsked++;
        log.debug('a stale write catches up', { latestMoment, moment: this.#moment, readOnce: readOnce.map((m) => m.resourceId) });
        decided.waitOn = this.#catchUp([], false, { everything: true, readOnce });
      });
      if (!decided.waitOn) return this.#copiesOf(refused);
      await decided.waitOn.done.promise;
      if (decided.startedBefore) continue;
      const copies = this.#copiesOf(refused, decided.waitOn.readOnce);
      // A resource read once and still without a copy ends with none: its host held nothing.
      if (catchUpsAsked >= 2 || refused.every(({ rid }) => copies.has(rid) || readAsked.has(rid))) return copies;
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

  /** Each refused resource's copy: what the catch-up read once, else what the tab holds. */
  #copiesOf(refused: RefusedResource[], readOnce?: Map<string, Snapshot | ResourceDenied | null>): Map<string, ServerCopy> {
    const copies = new Map<string, ServerCopy>();
    for (const { rid } of refused) {
      const copy = readOnce?.get(rid) ?? this.#copyOf(rid);
      if (copy) copies.set(rid, copy as unknown as ServerCopy);
    }
    return copies;
  }

  /**
   * One resource's new version in a patch: the whole snapshot it carries, its server copy patched
   * when the copy is at the version the patch was cut from, `'have'` when the copy is at the
   * patch's version or later, and otherwise the resource read whole. `null` for a resource the read
   * finds gone, and `'read again'` when the read is refused, so the check at the node decides.
   */
  async #resolveChange(
    typeName: string, resourceId: string, change: Snapshot | MergePatch[], cutFrom: string | undefined, moment: string,
    latest: Map<string, Snapshot>,
  ): Promise<Snapshot | 'have' | null | 'read again'> {
    const held = latest.get(this.#key(resourceId));
    if (!Array.isArray(change)) return held && held.meta.validFrom >= change.meta.validFrom ? 'have' : change;
    if (held && held.meta.validFrom >= moment) return 'have';
    if (held && held.meta.validFrom === cutFrom) return patched(held, change);
    try {
      log.debug('read whole', { typeName, resourceId });
      return await this.#readResource(typeName, resourceId);
    } catch (error) {
      log.warn('a resource read for a patch was refused, so its query reads again', { typeName, resourceId, error });
      return 'read again';
    }
  }

  /**
   * Subscribe to the live subscriber-LIST roster of `query` read as `subscribeCurrent` reads it: who
   * holds that current list — the STANDALONE watcher subscription (roster only; does NOT subscribe
   * to the query's DATA). Returns a `using`-compatible {@link SubscriberListSubscription}
   * whose `ready` resolves on the first roster push and whose `subscribers` holds the latest roster.
   * Refcounted (a 2nd subscribe of the same canonical query coalesces) + reconnect-safe (re-sent on any
   * reconnect until its first roster arrives, and re-fired whenever subscriptions may be gone). It goes
   * to the mesh node this instance holds resources for.
   */
  subscribeCurrentSubscribers(query: QueryDescriptor): SubscriberListSubscription {
    let version: string | undefined;
    let queryHash: string;
    try {
      queryHash = this.#hashOf('current', query);
      version = this.#versionFor('subscribeCurrentSubscribers', query.typeName);
    } catch (err) {
      return refusedRosterHandle(err);
    }
    let entry = this.#querySubscriberEntries.get(queryHash);
    if (!entry) {
      let resolve!: () => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
      const made: QuerySubscriberEntry = { query, subscribers: [], listeners: new Set(), refcount: 0, ready: { promise, resolve, reject, settled: false } };
      entry = made;
      this.#querySubscriberEntries.set(queryHash, made);
      this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.subscribeCurrentSubscribers(version, query),
        this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(this.#nodeKey, queryHash),
        (err) => {
          // A query that cannot be sent holds nothing: no later subscribe joins it, and no resend
          // sends it again.
          if (this.#querySubscriberEntries.get(queryHash) === made) this.#querySubscriberEntries.delete(queryHash);
          made.ready.settled = true;
          made.ready.reject(err instanceof Error && err.name === 'InvalidArgumentError'
            ? err : new InvalidArgumentError((err as Error).message, { cause: err }));
        });
    }
    entry.refcount++;
    const e = entry;
    let disposed = false;
    return {
      ready: e.ready.promise,
      get subscribers() { return e.subscribers; },
      onChange: (cb: () => void): void => { e.listeners.add(cb); },
      [Symbol.dispose]: (): void => {
        if (disposed) return; // per-handle idempotent
        disposed = true;
        this.#disposeQuerySubscribersSubscription(queryHash);
      },
    };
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
   * read, query and node-invite answers through {@link #versioned}, and the resource, query and
   * roster pushes through {@link #onPushStale}. {@link decideStale} says what to do; this does
   * it. A reload goes through the app's `onShouldRefreshUI` behind a guard that records, in
   * `sessionStorage`, the version it reloaded for and the one the page ran, so a loop between one
   * pair stops and a page that has since moved is reloaded again. A restore catches up what the tab
   * holds. The caller retries or settles the op.
   * Only the Client's own mesh node is decided that way.
   */
  #handleStale(err: OntologyStaleError, retriesLeft: boolean): StaleAction {
    // Another mesh node never reloads the page: its install is its own business, and a new build
    // of this page could not change what it answers. Its notice, sent after it dropped every
    // subscriber, has the Client catch up what it holds there, which writes each row again.
    if (this.#node !== OWN) {
      if (err.notice === true) {
        log.debug('stale notice from another mesh node', { node: this.#nodeKey });
        this.#restoreSubscriptions();
        return 'restore';
      }
      return err.checking === true && retriesLeft ? 'retry' : 'resolve';
    }
    const action = decideStale({
      notice: err.notice === true,
      checking: err.checking === true,
      retriesLeft,
      named: err.currentVersion,
      own: this.#ontologyVersion,
      guard: readReloadGuard(this.#sessionStorage, RELOADED_FOR_KEY),
    });
    if (action !== 'retry') {
      log.debug('stale answer', { action, named: err.currentVersion, own: this.#ontologyVersion, notice: err.notice === true });
    }
    if (action === 'reload') {
      writeReloadGuard(this.#sessionStorage, RELOADED_FOR_KEY, guardFor(err.currentVersion, this.#ontologyVersion));
      this.#dispatchOntologyStale(err.clientVersion, err.currentVersion);
    } else if (action === 'restore') {
      this.#restoreSubscriptions();
    }
    return action;
  }

  /**
   * A stale answer on a push channel. A `checking` refusal sends the channel's subscribe again
   * shortly, up to its retries, then settles it. A `checking` refusal on a channel nothing holds is
   * dropped: it names the version the host is replacing, which says nothing about this page.
   * Anything else is decided in {@link #handleStale}, and `settle` ends the channel's pending op.
   */
  #onPushStale(channel: string, err: OntologyStaleError, canResend: boolean, resend: () => boolean, settle: () => void): void {
    if (err.checking && !err.notice) {
      if (!canResend) {
        settle();
        this.#clearRetries(channel);
        return;
      }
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
   * take the framework down.
   *
   * When the inbound error's `clientVersion` is empty, substitute the client's
   * own pinned version. This is load-bearing for the push-on-clear
   * path: the plane doesn't store per-subscriber `clientVersion` on a Subscriptions
   * row, so the `OntologyStaleError` it sends carries an empty `clientVersion`.
   * The door's mismatch answers (transaction / read / subscribe) always carry
   * a real client version, so the substitution is a no-op for those.
   */
  #dispatchOntologyStale(clientVersion: string, currentVersion: string): void {
    if (!this.#onShouldRefreshUI) return;
    try {
      this.#onShouldRefreshUI({
        reason: 'ontology-stale',
        clientVersion: clientVersion || this.#ontologyVersion || '',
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
   * Receive a resource update from the host — the answer to a subscribe, or a later broadcast.
   *
   * A {@link ResourceDenied} ends the subscription with a `PermissionDeniedError` naming the node:
   * the store entry holds it in place of its value, and a live handle holds it as `readError`. A
   * snapshot clears the entry's `readError` and is written to the store via the engine's
   * `notifyFanout`, which implements the hold-pending-fanouts contract — a push that lands while
   * the resource has pending optimistic state is held (not clobbering the user's in-progress edit)
   * until the next submit's conflict resolution. A subscribe's own answer does not come here: it
   * joins a step, and the subscribe settles once that step is applied, with the copy it left.
   *
   * `null` says nothing holds the id yet: the entry reads `null`, unless a write of this client's
   * is pending there, and the create that makes it is pushed here. An Error is the host's stale notice after an
   * install or a wipe, handed to the stale handler; it writes nothing. A refused subscribe never
   * comes here, since it rejects its own call. Soft-deleted resources arrive as a real Snapshot
   * with `meta.deleted: true` and flow through `notifyFanout` like any other push.
   */
  handleResourceUpdate(resourceType: string, resourceId: string, result: Snapshot | ResourceDenied | null | Error): void {
    if (result instanceof Error) {
      // The stale notice after an install or a wipe (`''`/`''`) goes to the one stale handler, and
      // nothing is sent again: the page refreshes onto the new version, or reads again.
      if (isOntologyStaleError(result)) {
        // Every tab of the host hears the notice at once, so each waits a random while first.
        this.#afterSpread(() => this.#onPushStale('resource:notice', result, false, () => false, () => {}), false);
      }
      return;
    }
    if (isResourceDenied(result)) {
      this.#endResource(resourceType, resourceId, deniedError(result.deniedNodes));
      return;
    }
    const key = this.#key(resourceId);
    // Nothing holds the id yet: the store's entry reads `null`, and the host kept the row, so the
    // create that makes it is pushed here. A copy held for the subscription alone goes, so a
    // catch-up names the resource with no version.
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
      if (!held || held.meta.validFrom < result.meta.validFrom
        || (held.meta.validFrom === result.meta.validFrom && this.#ownCommits.has(held))) this.#held.set(key, result);
    }
  }

  /**
   * One message from the host: what a commit or a grant change sends this tab. Answered as soon
   * as it arrives, since the host's node waits only so long for the answer before taking the tab
   * for gone, and applied after, in order, each as one step.
   */
  handlePush(message: PushMessage): void {
    log.debug('push received', {
      client: this.#client.lmz.instanceName, moment: message.moment,
      queries: Object.keys(message.pushes).length, resources: Object.keys(message.resources).length,
    });
    this.#messages.push(message);
    queueMicrotask(() => { void this.#drain(); });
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
   * Error in place of its value, and the Client holds nothing for the key, so a reconnect sends
   * nothing and a later grant brings nothing back. A subscribe still waiting rejects with the
   * Error. Handles that had a readable answer hold it as `readError`, and their `onChange` fires once.
   * The host keeps no row for it, so no unsubscribe is sent.
   */
  #endResource(resourceType: string, resourceId: string, error: Error): void {
    const key = this.#key(resourceId);
    this.#storeAdapter.applyError(resourceType, this.#at(resourceId), error);
    const attempt = this.#pendingSubscribes.get(key);
    if (attempt && !attempt.settled) {
      attempt.settled = true;
      this.#pendingSubscribes.delete(key);
      attempt.reject(error);
    }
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
   * End each live query the tree this tab holds says its person no longer reads, which repairs a
   * denial that failed to arrive. It runs at the end of each step that changed the tree, on the
   * tree as that step left it, and after a reconnect. The host may still hold the row, so each
   * ended query sends `unsubscribeQuery`. A holder of dominion over this mesh node's scope reads
   * every node.
   */
  #endQueriesTheTreeShutsOut(): void {
    const claims = this.#client.claims as Readonly<AuthClaims> | null;
    const nodes = this.#treeNodes();
    // A tree not yet held holds no node, and says nothing of who reads what.
    if (!nodes || !claims?.sub) return;
    if (this.#holdsDominionHere(claims as AuthClaims)) return;
    const view = buildOrgTreeView(nodes);
    const ended: Array<() => void> = [];
    for (const entry of [...this.#queryEntries.values()]) {
      // The tree's own query asks no grant, so nothing in the tree denies it.
      if (entry.read || entry.query.typeName === ORG_NODE_TYPE || entry.moment === undefined) continue;
      if (resolvePermission(view, claims.sub, entry.query.nodeId, 'read')) continue;
      ended.push(...this.#endQuery(entry, deniedError([entry.query.nodeId])));
      this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.unsubscribeQuery(entry.queryHash),
        this.#client.ctn<NebulaClient>().logRefusal('unsubscribeQuery'));
    }
    for (const cb of ended) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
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
        this.#onPushStale(`roster:${queryHash}`, result, true, () => {
          const live = this.#querySubscriberEntries.get(queryHash);
          const version = this.#version;
          if (!live) return false;
          this.#hostCall(this.#client.ctn<ResourcesHostNode>().resources.subscribeCurrentSubscribers(version, live.query),
            this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(this.#nodeKey, queryHash));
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
   * NOT durable: reconciled away when the durable `Message` lands ({@link handleResourceUpdate}),
   * or lost on reload (the durable Message restores via the query sub). Reached through
   * `NebulaClient`'s `@mesh()`-decorated forwarder, like the other pushes.
   */
  handleStreamChunk(messageId: string, progress: string, replyTo?: string): void {
    const accumulated = (this.#streamingMessages.get(messageId) ?? '') + progress;
    this.#streamingMessages.set(messageId, accumulated);
    this.#onStreamChunk?.(messageId, accumulated, replyTo);
  }

  /** The accumulated ephemeral progress for an in-flight assistant `messageId`, or
   *  `undefined` once the durable Message superseded it (or nothing streamed). */
  streamingProgress(messageId: string): string | undefined {
    return this.#streamingMessages.get(messageId);
  }

  /** Register the live-progress hook (the UI renders each accumulated chunk). The
   *  UI seam; headless clients (tests) read {@link streamingProgress} instead. */
  setOnStreamChunk(hook: (messageId: string, progress: string, replyTo?: string) => void): void {
    this.#onStreamChunk = hook;
  }

}

/**
 * What `client.at(…)` hands back for one mesh node: its resources and its tree, shaped as
 * `client.resources` and `client.orgTree` are, and what a page asks of what it holds there.
 */
export interface MeshNodeSurface {
  /** The resources namespace, less `permissionAt`, which answers only for the page's own mesh node. */
  resources: Omit<MeshNodeResources['api'], 'permissionAt'>;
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

  constructor(client: NebulaClient, options: ClientResourcesOptions) {
    this.#client = client;
    this.#options = options;
    this.#tierBindings = { ...DEFAULT_TIER_BINDINGS, ...options.tierBindings };
    this.#ownAddress = new OwnAddress(client);
    this.#own = new MeshNodeResources(client, OWN, this.#ownAddress, this.#storeAdapter, options);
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
    return lazySurfaceOf(async () => now() ?? this.#resolve(target, await this.#ownAddress.resolve()), now);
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
        subscribeTimeoutMs: this.#options.subscribeTimeoutMs, random: this.#options.random, stop: this.#options.stop,
      });
      this.#others.set(key, instance);
      if (this.#onHoldChange) instance.setQueryHoldListener(this.#holdListenerFor(address));
      if (this.#lastState !== undefined) instance.onConnectionStateChange(this.#lastState);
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
    this.#ownAddress.onConnectionStateChange(state);
    for (const instance of this.#each()) instance.onConnectionStateChange(state);
  }

  onStopped(error: Error): void {
    this.#ownAddress.onStopped(error);
    for (const instance of this.#each()) instance.onStopped(error);
  }

  onSubscriptionRequired(): void {
    for (const instance of this.#each()) instance.onSubscriptionRequired();
  }

  onClaimsChange(): void {
    for (const instance of this.#each()) instance.onClaimsChange();
  }

  async dispose(): Promise<void> {
    await Promise.all(this.#each().map((instance) => instance.dispose()));
  }

  /**
   * Inject the UI store every mesh node's effects write through: the factory's Vue-reactive
   * adapter, replacing the headless in-memory default. Call once before the first transaction.
   */
  bindStore(adapter: NebulaStoreAdapter): void {
    this.#storeAdapter = adapter;
    for (const instance of this.#each()) instance.bindStore(adapter);
  }

  setConnectionStateListener(handler: ((state: ConnectionState) => void) | null): void { this.#own.setConnectionStateListener(handler); }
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
  _restoreSubscriptionsForTest(): void { for (const instance of this.#each()) instance._restoreSubscriptionsForTest(); }
  /** @internal Test-only. */
  _heldForTest(resourceId: string, from?: MeshNodeAddress): Snapshot | undefined { return this.#instanceFor(from)?._heldForTest(resourceId); }

  // ─── The host's pushes, each handed to the mesh node that sent it ─────────

  handleResourceUpdate(from: MeshNodeAddress | undefined, resourceType: string, resourceId: string, result: Snapshot | ResourceDenied | null | Error): void {
    this.#instanceFor(from)?.handleResourceUpdate(resourceType, resourceId, result);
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
  setOnStreamChunk(hook: (messageId: string, progress: string, replyTo?: string) => void): void { this.#own.setOnStreamChunk(hook); }
}

/** The surface of a mesh node whose instance is in hand. */
function surfaceOf(instance: MeshNodeResources): MeshNodeSurface {
  // `permissionAt` answers for the page's own tree alone, so no surface `at` hands back carries it.
  const { permissionAt: _ownTreeOnly, ...resources } = instance.api;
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
 * options, and the call it then makes has its own.
 */
function lazySurfaceOf(pick: () => Promise<MeshNodeResources>, now: () => MeshNodeResources | undefined): MeshNodeSurface {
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
      : kind === 'resource' ? (...args) => deferredResourceHandle(wait.then((instance) => call(instance, args)))
      : (...args) => deferredListHandle<QuerySubscription>(wait.then((instance) => call(instance, args)),
        (real) => ({ resourceIds: real?.resourceIds, readError: real?.readError }));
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
    subscribeCurrentSubscribers: (query) => deferredListHandle<SubscriberListSubscription>(
      wait.then((instance) => instance.subscribeCurrentSubscribers(query)), (real) => ({ subscribers: real?.subscribers ?? [] })),
  };
}
