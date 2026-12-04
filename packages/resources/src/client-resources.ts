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
import { hasDominionOver } from '@lumenize/mesh/client';
import type { ClientContinuation, ConnectionState } from '@lumenize/mesh/client';
import type { AuthClaims } from '@lumenize/mesh/client';
import { isOntologyStaleError, NodeNotFoundError, NoOntologyInstalledError, PermissionDeniedError, TransactionRefusedError } from './errors';
import { InvalidArgumentError } from '@lumenize/mesh/client';
import type { OntologyStaleError } from './errors';
import { decideStale } from './stale-decision';
import { guardFor, readReloadGuard, writeReloadGuard } from './reload-guard';
import type { StaleAction } from './stale-decision';
import {
  createConflictOutcomeEngine,
  type ConflictOutcomeEngine,
  type CreatedMeta,
  type EngineOp,
  type ResourceHandler,
  type ServerBatchResponse,
  type ServerResourceResult,
  type Snapshot as EngineSnapshot,
  type TransactionOutcome,
  type TransactionResourceResolution,
} from './frontend/conflict-outcome';
import type { ConflictResolverVerdict } from './frontend/text-merge';
import type { QueueSubmission } from './frontend/debounce';
import type { OperationDescriptor as WireOp, TransactionError, TransactionResult, Snapshot } from './snapshots';
import type { CatchUpPage, CatchUpRequest, PushMessage, QueryDescriptor, QueryPage, QueryReadResult, SnapshotsSelector, SubscriberEntry, SubscriberRosterPayload } from './query-hash';
import { canonicalQueryHash, LARGE_QUERY_BYTES, listingOf, refuseListing } from './query-hash';
import { writerNote, writerPathIn } from './query/writer-note';
import { QueryError } from './query/errors';
import { applyMergePatch, postprocess, preprocess, stringify } from '@lumenize/structured-clone';
import type { JsonValue, MergePatch } from '@lumenize/structured-clone';
import { buildOrgTreeView, nodeOf, ORG_NODE_TYPE, ORG_TREE_QUERY, resolvePermission } from './org-ops';
import type { OrgNodes, OrgNodeValue, PermissionTier, NodeGrant, EnsureNodeResult } from './org-ops';
import type { NodeInvitee, NodeInviteAck, ResourcesRequests } from './resources';
// Type-only: the Client this composes into, whose forwarders every result handler is rooted at.
import type { NebulaClient } from './nebula-client';

const log = debug('lumenize.nebula-client');

/** A mesh node a Client's calls reach, such as `{ bindingName: 'GALAXY', instanceName: 'acme.crm' }`. */
interface MeshNodeAddress {
  bindingName: string;
  instanceName: string;
}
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
 * `ifValidFromMatches` optional (auto-derived from the local store when omitted — the
 * subset still required by the server is supplied at submit time). The *wire*
 * op (`./resources`) omits `typeName` on put/move/delete — the server reads it
 * from the current snapshot — so `#buildMeshOps` strips it on the way out.
 */
export type OperationDescriptor = EngineOp;

/**
 * A `using`-compatible subscription handle returned by
 * {@link NebulaClient.resources.subscribe}. `snapshot` resolves on the first server answer for
 * `(rt, rid)` (later updates write through to bound state but do not re-resolve it).
 * `[Symbol.dispose]()` is per-handle (idempotent); the server-side subscription releases when the
 * **last** handle for `(rt, rid)` disposes (refcounted — mirrors the factory's auto-subscribe).
 * api-reference § client.resources.subscribe is the contract.
 *
 * **A subscriber who cannot read the resource is refused** (ADR-026). Its `snapshot` rejects with
 * `PermissionDeniedError` naming the node, which is what a page needs to offer to ask for access
 * (ADR-008). A subscription that loses `read` after it was made ends: `error` holds the same Error,
 * `onChange` fires once, and a later grant does not bring it back. The page subscribes again.
 */
export interface ResourceSubscription extends Disposable {
  /** The first answer: the snapshot; `null` for an id nothing holds yet, whose create is then
   *  pushed; or `null` from `createAndSubscribe` disposed before its create landed. Rejects for a
   *  refused subscribe: a resource this subscriber cannot read, or a wrong type. */
  readonly snapshot: Promise<Snapshot | null>;
  /** The `PermissionDeniedError` that ended the subscription, once it has; absent while it is alive. */
  readonly error?: Error;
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
 * `PermissionDeniedError` as `error`, naming the node, and no `value` or `meta`: it keeps nothing
 * they cannot read, and with no `meta.validFrom` a `v-model` write to it submits nothing.
 */
export interface ResourceStoreEntry {
  /** The resource's value; absent for a resource its person cannot read. */
  value?: unknown;
  /** The snapshot's metadata; absent for a resource its person cannot read, so `meta.validFrom` is too. */
  meta?: Snapshot['meta'];
  /** The `PermissionDeniedError` naming the node its person cannot read the resource under. */
  error?: Error;
}

/** The Error a subscription the host denied ends with: the tier `read`, at the node it named. */
function deniedError(deniedNodes: string[]): PermissionDeniedError {
  return new PermissionDeniedError('read', deniedNodes[0] ?? '');
}

/**
 * A `using`-compatible query-subscription handle returned by
 * {@link NebulaClient.resources.subscribeQuery}. The tab holds the whole result: each result's
 * snapshot fills its entry at `store.resources.<typeName>[id]`, the entry every other read of a
 * resource uses, and the handle holds the ids. A commit that touches the result arrives as a patch
 * to it. `[Symbol.dispose]()` is per-handle; the server `unsubscribeQuery` fires when the LAST
 * handle releases.
 */
export interface QuerySubscription extends Disposable {
  /** Resolves once the whole result is held. Rejects for a query the host refuses, and with
   *  `PermissionDeniedError` naming the query's node for a person who cannot read it. */
  readonly ready: Promise<void>;
  /** The ids of every result, in no order. A page sorts its own copy. */
  readonly resourceIds: string[];
  /** The `PermissionDeniedError` that ended the subscription, once its person lost `read` on the
   *  query's node; absent while it is alive. A later grant does not bring it back. */
  readonly error?: Error;
  /** Register a callback fired on every change to the result, and once when it ends. */
  onChange(cb: () => void): void;
}

/**
 * A `using`-compatible handle for a query's roster: who is subscribed to the query's data right
 * now, without subscribing to the data. A roster is read only here, as a live query's result is
 * read from its own handle. `ready` resolves on the first roster and rejects if the query is
 * refused. `[Symbol.dispose]()` releases `unsubscribeQuerySubscribers` on the last handle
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

/** Internal per-query state shared across handles of the same canonical query. */
/** The hash of the tree's query, the key of the entry a tab holds the tree under. */
const TREE_HASH = canonicalQueryHash(ORG_TREE_QUERY);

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
  /** The server's copy of each resource as the step leaves it, which every later patch in the
   *  step is cut against. */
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
  /** What each message carried for the resources subscribed alone, in order. */
  resources: Array<PushMessage['resources']>;
  /** The first reads it joins, whose `ready` resolves once it is applied. */
  joined: Set<QueryEntry>;
}

interface QueryEntry {
  query: QueryDescriptor;
  queryHash: string;
  resourceIds: Set<string>;
  /** The `PermissionDeniedError` the subscription ended with; set only once the entry has left
   *  {@link ClientResources}'s map of live queries. */
  error?: Error;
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

type SubscribeKey = string; // `${resourceType}:${resourceId}`

/** One live resource subscription, which each of its handles reads and holds on to. */
interface ResourceAccess {
  /** False until the first readable answer, so a denial before it rejects and never fires `onChange`. */
  answered: boolean;
  /** The `PermissionDeniedError` that ended it; once set, the map no longer holds this object. */
  error?: Error;
  listeners: Set<() => void>;
}

/** A resource subscribe still awaiting its answer, which a reconnect sends again. */
interface PendingSubscribe {
  resourceType: string;
  resourceId: string;
  version: string;
  resolve: (snapshot: Snapshot | null) => void;
  reject: (error: unknown) => void;
  settled: boolean;
}

/**
 * The store-effect seam the conflict-outcome engine drives. The factory
 * (`@lumenize/resources/frontend`) injects a Vue-reactive implementation via
 * {@link NebulaClient.bindStore}; headless NebulaClient (Node tests, admin
 * scripting) uses the default in-memory one so transactions resolve without a
 * UI store. All effects are keyed by `(resourceType, resourceId)`; the
 * `resourceType` IS the resource's `typeName` (the store path is
 * `resources.{typeName}.{rid}`).
 */
export interface NebulaStoreAdapter {
  /** Current (optimistic) value + the version the engine submits against. */
  readResource(rt: string, rid: string): { value: unknown; validFrom?: string };
  /** Conflict `use-server`: adopt the server snapshot's value + meta. */
  applyServer(rt: string, rid: string, snapshot: Snapshot): void;
  /** Commit: advance the cached `meta.validFrom` to the moment the commit wrote at. */
  applyCommit(rt: string, rid: string, validFrom: string): void;
  /** Terminal failure: restore the pre-write value (`undefined` removes a
   *  rolled-back optimistic create). */
  rollbackTo(rt: string, rid: string, value: unknown): void;
  /** Broadcast push (held mid-edit by the engine): write the snapshot through. */
  applyFanout(rt: string, rid: string, snapshot: Snapshot): void;
  /** Whether its person can read the resource: `undefined` once a snapshot arrives, which clears
   *  the entry's `error`, or the `PermissionDeniedError` that refused them. An Error drops the
   *  entry's `value` and `meta`, so with no `meta.validFrom` no edit can submit against it. */
  applyError(rt: string, rid: string, error: Error | undefined): void;
  /** The host holds nothing under the id, as `read` resolving `null` says: the entry reads `null`,
   *  whatever it held, and a later snapshot replaces it. The engine calls it only while no write of
   *  this client's is pending there. */
  applyAbsent(rt: string, rid: string): void;
  /** `use-this`: paint the merged verdict value (a fresh optimistic write). */
  applyResolvedValue(rt: string, rid: string, value: unknown): void;
  /** Explicit-transaction op value + baseline version (create/put paint). A create also passes the
   *  node and type it named, which the entry's `meta` then holds as a pushed snapshot's does. */
  applyOptimistic(rt: string, rid: string, value: unknown, validFrom: string, created?: CreatedMeta): void;
  /** An op's value with nothing of the store left in it, so it can be cloned and sent. */
  detach(value: unknown): unknown;
  /** Default flash class (DOM in v4; no-op headless). */
  flash(rt: string, rid: string, cssClass: string): void;
}

/**
 * Default in-memory store adapter for headless NebulaClient (no UI store). Holds
 * the optimistic resource state so the engine's reads/commits/rollbacks have
 * somewhere to land. The factory replaces this with a Vue-reactive adapter.
 */
function createInMemoryStoreAdapter(): NebulaStoreAdapter {
  const m = new Map<string, { value: unknown; validFrom?: string }>();
  const k = (rt: string, rid: string) => `${rt}:${rid}`;
  const upsertValue = (rt: string, rid: string, value: unknown) => {
    const e = m.get(k(rt, rid));
    if (e) e.value = value;
    else m.set(k(rt, rid), { value });
  };
  return {
    readResource: (rt, rid) => m.get(k(rt, rid)) ?? { value: undefined, validFrom: undefined },
    applyServer: (rt, rid, snap) => m.set(k(rt, rid), { value: snap.value, validFrom: snap.meta.validFrom }),
    applyFanout: (rt, rid, snap) => m.set(k(rt, rid), { value: snap.value, validFrom: snap.meta.validFrom }),
    applyError: (rt, rid, error) => {
      if (error) m.delete(k(rt, rid));
    },
    applyAbsent: (rt, rid) => { m.delete(k(rt, rid)); },
    applyCommit: (rt, rid, validFrom) => {
      const e = m.get(k(rt, rid));
      if (e) e.validFrom = validFrom;
    },
    rollbackTo: (rt, rid, value) => {
      if (value === undefined) m.delete(k(rt, rid));
      else upsertValue(rt, rid, value);
    },
    applyResolvedValue: (rt, rid, value) => upsertValue(rt, rid, value),
    applyOptimistic: (rt, rid, value, validFrom) => m.set(k(rt, rid), { value, validFrom }),
    detach: (value) => value,
    flash: () => {},
  };
}

/** What a {@link ClientResources} is built with: the parts of `NebulaClientConfig` that are its own. */
export interface ClientResourcesOptions {
  /** The app version every resource op pins; absent until a build lands an ontology. */
  ontologyVersion?: string;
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
}

/** The `sessionStorage` key the ontology reload guard writes (`ReloadGuard`). */
const RELOADED_FOR_KEY = 'lmz.ontology-reloaded-for';

/** The page's `sessionStorage`, or nothing outside a browser or where reading it throws, as a
 *  sandboxed frame's does. */
function pageSessionStorage(): Storage | undefined {
  try { return (globalThis as { sessionStorage?: Storage }).sessionStorage; } catch { return undefined; }
}

/**
 * The Client's half of the Resources plane. Built by `NebulaClient`, which hands it the Client it
 * talks through; see the module header for what it holds and what the Client hands it.
 */
/**
 * A handle for a subscribe the page refused at the call (ADR-026): its Promise has already
 * rejected, and it holds nothing, sends nothing, never fires `onChange`, and disposes as a no-op.
 */
function refusedResourceHandle(err: unknown): ResourceSubscription {
  return { snapshot: Promise.reject(err), onChange: () => {}, [Symbol.dispose]: () => {} };
}

/** {@link refusedResourceHandle} for a query or a listing. */
function refusedQueryHandle(err: unknown): QuerySubscription {
  return { ready: Promise.reject(err), resourceIds: [], onChange: () => {}, [Symbol.dispose]: () => {} };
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
    case 'conflict': return { result: 'conflict', snapshot: err.currentSnapshot as unknown as EngineSnapshot };
    case 'validation': return { result: 'validation-failed', errors: err.errors };
    case 'permission': return { result: 'permission-denied', nodeId: err.nodeId, tier: err.requiredTier };
    case 'deleted': return { result: 'deleted', tombstone: err.tombstone as unknown as EngineSnapshot };
  }
}

/** An op's fate where no handler ran: a conflict ends as the framework default, `use-server`. */
function fateWithNoHandler(r: ServerResourceResult): TransactionResourceResolution {
  switch (r.result) {
    case 'committed': return { kind: 'committed', validFrom: r.validFrom, value: undefined };
    case 'conflict': return { kind: 'use-server', snapshot: r.snapshot };
    case 'validation-failed': return { kind: 'validation-failed', errors: r.errors };
    case 'permission-denied': return { kind: 'permission-denied', nodeId: r.nodeId, tier: r.tier };
    case 'sibling-refused': return { kind: 'sibling-refused' };
    case 'deleted': return { kind: 'deleted', tombstone: r.tombstone };
  }
}

export class ClientResources {
  readonly #client: NebulaClient;
  /** Absent until a build lands an ontology — see `NebulaClientConfig.ontologyVersion`. */
  #ontologyVersion?: string;
  /** The binding of the mesh node hosting this Client, `'GALAXY'` on an app's page, once its first
   *  connection was accepted. Mesh's `lmz.bindingName` throws before then, so it is read only there. */
  #ownBindingName?: string;
  /** What a call to the Client's own mesh node waits on until {@link #ownBindingName} is known. It
   *  rejects when the Client is disconnected or stops first, and a fresh one then takes its place. */
  #ownBindingWait = newWait<string>();
  /** The reason the Client stopped for good, until its next connect. */
  #stoppedWith?: Error;
  /** Retries used per subscribe channel (`resource:`, `query:` or `roster:` plus its key) while
   *  its host asks what is current — see {@link #onPushStale}. */
  #checkingAttempts = new Map<string, number>();
  #sessionStorage?: Storage;
  /** Ceiling on a subscribe's wait for its first push; Mesh's default when absent. */
  #subscribeTimeoutMs?: number;
  #onShouldRefreshUI?: (info: OntologyStaleInfo | BuildStaleInfo) => void;

  /** Store adapter the conflict-outcome engine drives; the factory swaps in a
   *  Vue-reactive one via {@link bindStore}, headless uses the in-memory
   *  default. */
  #storeAdapter: NebulaStoreAdapter = createInMemoryStoreAdapter();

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
   *  after it does not send the same subscribes again. Cleared whenever the state leaves `connected`. */
  #restoredOnThisConnection = false;
  /** How many times the Client has connected, its first connection included. */
  #connections = 0;

  /**
   * Runtime connection-state listener registered by the factory — it mirrors state into
   * `store.lmz.connection.*`. Single-handler; a later call replaces it.
   */
  #connectionStateListener: ((state: ConnectionState) => void) | null = null;

  /**
   * Active subscriptions registry. Used by the re-subscribe walk when the host node reports a loss
   * or the admin verdict changes, and by refcount-with-grace. The entry is minimal — just enough to
   * know what's subscribed.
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

  /** Resource subscribes awaiting their answer, by key; a reconnect sends each again. */
  #pendingSubscribes = new Map<SubscribeKey, PendingSubscribe>();

  /**
   * Active query subscriptions, keyed by the locally-computed canonical `queryHash`. Shared across
   * handles of the same query (refcounted) — see {@link QueryEntry}.
   */
  #queryEntries = new Map<string, QueryEntry>();

  /**
   * The server's copy of each resource a live query holds: the snapshot a patch is cut from. The
   * store's entry is not it, since an edit in progress writes the entry first. A patched copy
   * reaches the store as a resource push does.
   */
  #held = new Map<string, Snapshot>();
  /** How many live queries hold each id, so the store subscribes to a resource only while none does. */
  #holdCount = new Map<string, { typeName: string; count: number }>();
  #onHoldChange: ((typeName: string, resourceId: string, held: boolean) => void) | null = null;
  /** Messages not yet applied, in the order they arrived. */
  #messages: PushMessage[] = [];
  /** First reads, catch-ups and waits before them under way, one token each; while any is here,
   *  the tab applies no message (it holds them). A read or a catch-up replaced lets go of its token
   *  at once, since the answer it waits for may never come. */
  #holds = new Set<object>();
  /** The catch-up under way: the queries it brings forward, and whether its first request has
   *  gone. A newer one replaces it, and the older one's pages are dropped. */
  #catchUpRun: { entries: Set<QueryEntry>; started: boolean } | undefined;
  readonly #random: () => number;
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

  constructor(client: NebulaClient, options: ClientResourcesOptions = {}) {
    this.#client = client;
    this.#ontologyVersion = options.ontologyVersion;
    this.#subscribeTimeoutMs = options.subscribeTimeoutMs;
    this.#onShouldRefreshUI = options.onShouldRefreshUI;
    this.#sessionStorage = options.sessionStorage ?? pageSessionStorage();
    this.#random = options.random ?? Math.random;
    // The engine over the store adapter and the mesh submit. Store effects delegate to
    // `#storeAdapter`, read fresh each call so `bindStore` can swap it. The engine's structural
    // `Snapshot` ({ value, meta.validFrom }) is satisfied at runtime by the real wire snapshots it
    // forwards, so the adapter casts recover the meta.
    this.#engine = createConflictOutcomeEngine({
      submitBatch: (subs, signal) => this.#meshSubmit(subs, signal),
      readResource: (rt, rid) => this.#storeAdapter.readResource(rt, rid),
      applyServer: (rt, rid, snap) => this.#storeAdapter.applyServer(rt, rid, snap as unknown as Snapshot),
      applyFanout: (rt, rid, snap) => this.#storeAdapter.applyFanout(rt, rid, snap as unknown as Snapshot),
      applyAbsent: (rt, rid) => this.#storeAdapter.applyAbsent(rt, rid),
      applyCommit: (rt, rid, validFrom) => this.#storeAdapter.applyCommit(rt, rid, validFrom),
      rollbackTo: (rt, rid, value) => this.#storeAdapter.rollbackTo(rt, rid, value),
      applyResolvedValue: (rt, rid, value) => this.#storeAdapter.applyResolvedValue(rt, rid, value),
      applyOptimistic: (rt, rid, value, validFrom, created) => this.#storeAdapter.applyOptimistic(rt, rid, value, validFrom, created),
      detach: (value) => this.#storeAdapter.detach(value),
      flash: (rt, rid, cls) => this.#storeAdapter.flash(rt, rid, cls),
    });
  }

  /** The app version every resource op pins, or `undefined` before a build lands an ontology. */
  get ontologyVersion(): string | undefined {
    return this.#ontologyVersion;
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
    if (state === 'connecting') this.#stoppedWith = undefined;
    if (state === 'connected' && this.#ownBindingName === undefined) {
      this.#ownBindingName = this.#client.lmz.bindingName;
      this.#ownBindingWait.resolve(this.#ownBindingName);
    }
    // The Client was disconnected, or stopped, before any connection was accepted. Mesh rejects
    // the calls it queued, and the calls waiting here for the binding reject the same way. A stop
    // names its reason through `onStopped`, which runs just after this, hence the microtask.
    if (state === 'disconnected' && this.#ownBindingName === undefined) {
      queueMicrotask(() => {
        const wait = this.#ownBindingWait;
        this.#ownBindingWait = newWait<string>();
        wait.reject(this.#stoppedWith ?? disconnectedBeforeAccept());
      });
    }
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
   * The Client stopped for good, its session ended or its host deleted, and its waiting calls have
   * rejected. A write made offline and still held would wait for a connection that will not come,
   * so the engine sends each now and the Client refuses it, which rolls it back and rejects its
   * transaction with the Client's reason.
   */
  onStopped(error: Error): void {
    this.#stoppedWith = error;
    this.#engine.clientStopped();
  }

  /**
   * The host node says this Client's subscriptions may be gone — a first connection, or a reconnect
   * after a delivery to it failed or past the grace period — so every live one is sent again. So is
   * every transaction sent on the connection that dropped and still waiting: its answer may have
   * been one the host could not deliver, and the host answers a repeat of one that committed with
   * the moment it committed at (ADR-005).
   */
  onSubscriptionRequired(): void {
    this.#engine.resendInFlight();
    this.#restoredOnThisConnection = true;
    this.#scopeAdminChanged = false;
    // Every tab a host dropped hears this on its reconnect at once, so each waits a random while
    // first. A first connection has nothing to send again, and a read it starts must not restart.
    if (this.#connections > 1) this.#afterSpread(() => this.#restoreSubscriptions(), true);
    else this.#restoreSubscriptions(true);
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

  /**
   * The address of `node`. The Client's own is known once its first connection was accepted, and a
   * call made sooner waits for that and for the first token. The wait rejects when the Client is
   * disconnected or stops first, with the Error a call Mesh had queued rejects with.
   */
  #addressOf(node: MeshNodeRef): MeshNodeAddress | Promise<MeshNodeAddress> {
    if (node !== OWN) return node;
    const instanceName = this.#client.activeScope;
    if (this.#ownBindingName !== undefined) {
      if (instanceName !== undefined) return { bindingName: this.#ownBindingName, instanceName };
    } else if (this.#stoppedWith) {
      return Promise.reject(this.#stoppedWith);
    }
    return Promise.all([this.#ownBindingWait.promise, this.#client.activeScopeKnown])
      .then(([bindingName, scope]) => ({ bindingName, instanceName: scope }));
  }

  /**
   * A one-way call to a mesh node; one to the Client's own made before its address is known waits
   * for it. Every one is a roster subscribe or an unsubscribe, so `onRefused` hears only an Error:
   * a roster subscribe's goes to the push handler a host-reported error uses, and the rest are
   * logged.
   */
  #hostCall(node: MeshNodeRef, remote: unknown, onRefused: ClientContinuation<any>, onUnsendable?: (err: unknown) => void): void {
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
    const to = this.#addressOf(node);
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
   * A query's hash, or the refusal of a query no host could run: `QueryError` for one that is no
   * object, `InvalidArgumentError` for a filter holding a value no message can carry, such as a
   * `Symbol`. Thrown inside a public method's own refusal path, so it never escapes at the call.
   */
  #hashOf(query: QueryDescriptor): string {
    if (typeof query !== 'object' || query === null) {
      // The host's own words for the same refusal, so a page reads one message from either side.
      throw new QueryError('A query names a type, a node and a filter: { typeName, nodeId, filter }');
    }
    try {
      return canonicalQueryHash(query);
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
   * caller's own task.
   */
  #hostCallAsync<T = any>(node: MeshNodeRef, remote: unknown, options?: { timeoutMs?: number; signal?: AbortSignal; idempotent?: boolean }): Promise<T> {
    const send = (to: MeshNodeAddress): Promise<T> =>
      this.#client.lmz.callAsync<T>(to.bindingName, to.instanceName, remote as never, options) as Promise<T>;
    const to = this.#addressOf(node);
    return to instanceof Promise ? to.then(send) : send(to);
  }

  /** {@link #hostCallAsync} to the Client's own mesh node, for `NebulaClient.callOwnMeshNode`. */
  callOwnMeshNode<T>(remote: unknown, options?: { timeoutMs?: number; signal?: AbortSignal; idempotent?: boolean }): Promise<T> {
    return this.#hostCallAsync<T>(OWN, remote, options);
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
    const version = this.requireOntologyVersion('transaction');
    // Ontology-stale is a version-skew signal, not an infrastructure error, so it is answered here
    // rather than thrown on; any other Error stays the engine's infrastructure-error. A send the
    // engine stopped waiting for is not sent again on a `checking` answer.
    const outcome = await this.#versioned(() => this.#hostCallAsync(OWN,
      this.#client.ctn<ResourcesHostNode>().resources.transaction(version, this.#buildMeshOps(subs)),
      { timeoutMs: 0, signal },
    ), () => !signal.aborted);
    if ('stale' in outcome) {
      return { ontologyStale: { clientVersion: outcome.stale.clientVersion || version, currentVersion: outcome.stale.currentVersion } };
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
   *  `op` (transactionOps) becomes that op (typeName stripped on put/move/
   *  delete — the server reads it from the current snapshot); a bare submission
   *  (debounced write) is a `put` whose typeName IS its resourceType. */
  #buildMeshOps(subs: QueueSubmission[]): Record<string, WireOp> {
    const ops: Record<string, WireOp> = {};
    for (const s of subs) {
      const op = s.op as EngineOp | undefined;
      ops[s.rid] = op ? this.#engineOpToWire(op, s.ifValidFromMatches) : { op: 'put', ifValidFromMatches: s.ifValidFromMatches, value: s.value };
    }
    return ops;
  }

  #engineOpToWire(op: EngineOp, baseline: string): WireOp {
    switch (op.op) {
      case 'create': return { op: 'create', typeName: op.typeName, nodeId: op.nodeId, value: op.value };
      case 'put':    return { op: 'put', ifValidFromMatches: op.ifValidFromMatches ?? baseline, value: op.value };
      case 'move':   return { op: 'move', ifValidFromMatches: op.ifValidFromMatches ?? baseline, nodeId: op.nodeId };
      case 'delete': return { op: 'delete', ifValidFromMatches: op.ifValidFromMatches ?? baseline };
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
    return { resources: subs.map((s) => resultOfOp(result.errors[s.rid])) };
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
   * Re-issue every live subscription: every `#subscriptionRegistry` entry, every query and roster
   * watcher, and the org tree when a listener renders it. Run when the host node reports the
   * subscriptions may be gone, or the token's admin verdict changed. Profiles are the Client's, and
   * `MeshClient.onSubscriptionRequired` restores them; a profile's visibility never depends on the
   * admin verdict (ADR-012).
   *
   * Unconditional, no dedupe-on-pending, through `#hostCall` rather than `#subscribeResource`,
   * whose coalesce path piggybacks on a pending entry without sending a fresh subscribe. The
   * server's `INSERT OR REPLACE` makes a second arrival idempotent, and a second initial snapshot
   * deep-equals-dedups in `handleResourceUpdate`.
   */
  #restoreSubscriptions(firstConnection = false): void {
    this.#resendVersioned('all', firstConnection);
    // The tree is one of the queries, so it is restored with them. A Client with no version holds
    // no query and so no tree: it restores nothing here, and its profiles are the Client's own.
  }

  /**
   * Send again every subscribe still awaiting its answer, and the tree's. One sent just as a socket
   * closed may never have reached its host, and nothing resends a call's frame. A resource subscribe
   * goes again and its first answer settles it; a query mid-read starts its read over, its pages
   * so far dropped; a catch-up asking starts over; a roster subscribe goes again until its first
   * roster.
   */
  #resendPendingSubscribes(): void {
    for (const attempt of this.#pendingSubscribes.values()) this.#sendSubscribe(attempt);
    for (const entry of this.#queryEntries.values()) if (entry.read) this.#firstRead(entry);
    // A catch-up asking when the socket closed asks again, its entries carried to the new run.
    if (this.#catchUpRun?.started) this.#catchUp([], false);
    this.#resendVersioned('pending');
  }

  /**
   * The resource, query and roster subscribes, each pinning the page's version: on `all`, every
   * one, which catches every query up from its moment and reads one mid-read from the start; on
   * `pending`, only the rosters still awaiting their first answer. Without a version nothing can
   * have subscribed.
   */
  #resendVersioned(which: 'all' | 'pending', firstConnection = false): void {
    const version = this.#ontologyVersion;
    if (!version) return;
    const all = which === 'all';
    if (all) {
      // Every registry entry is a resource on this page's host. Profiles are not in it: they ride
      // the Client's own channel, on the PROFILE binding, and `MeshClient.onSubscriptionRequired`
      // restores them.
      for (const entry of this.#subscriptionRegistry.values()) {
        this.#subscribeResource(entry.resourceType, entry.resourceId).catch((error: unknown) => {
          log.warn('a resource subscribe sent again was refused', { resourceType: entry.resourceType, resourceId: entry.resourceId, error });
        });
      }
      // A query mid-read starts its read over. Every other live query catches up from its moment,
      // all in one request, which writes each row again where the host lost it or the caller's
      // admin verdict changed. A query denied before has ended, and is no longer held.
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
      if (behind.length > 0) this.#catchUp(behind, false);
      this.#endQueriesTheTreeShutsOut();
    }
    // The standalone subscriber-list watchers; the roster re-arrives via handleQuerySubscribersUpdate.
    for (const [queryHash, entry] of this.#querySubscriberEntries) {
      if (!all && entry.ready.settled) continue;
      this.#hostCall(OWN,
        this.#client.ctn<ResourcesHostNode>().resources.subscribeQuerySubscribers(version, entry.query),
        this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(queryHash));
    }
  }

  /**
   * @internal Test-only — runs the same walk `onSubscriptionRequired` runs, for tests that
   * exercise what one re-subscribe does without forcing a lost subscription first.
   */
  _restoreSubscriptionsForTest(): void { this.#restoreSubscriptions(); }

  /**
   * `resources` and `orgTree` for one mesh node. `client.resources` and `client.orgTree` are what
   * this builds for the Client's own.
   */
  #surfaceOf(node: MeshNodeRef) {
    return { resources: this.#resourcesOf(node), orgTree: this.#orgTreeOf(node) };
  }

  // Built before the constructor's body runs: every member is a closure, and none runs until called.
  readonly #ownSurface = this.#surfaceOf(OWN);

  /** Resource namespace — entry point for subscribe / read / transaction; `NebulaClient.resources`. */
  get api() {
    return this.#ownSurface.resources;
  }

  /** The tree's namespace for the Client's own mesh node; `NebulaClient.orgTree`. */
  get orgTree() {
    return this.#ownSurface.orgTree;
  }

  #resourcesOf(node: MeshNodeRef) {
    const resources = {
      /**
       * The factory's debounced v-model path: enqueue a debounced put of the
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
       * `.snapshot`, which resolves on the first `handleResourceUpdate` for
       * `(rt, rid)` (subsequent fanout pushes write through to bound state but do
       * not re-resolve). Each call increments the per-`(rt, rid)` handle refcount;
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
       * then `subscribe`); no special server path, and it routes to the active
       * scope's Star binding like every other resource call. Disposing before the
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
       * Read a query's current result once: every result's snapshot as it stood when the read began,
       * by latest write, oldest first, or none. A long result arrives in pages, and this resolves
       * after the last. Nothing is subscribed, so nothing arrives later, and the snapshots do NOT enter
       * the store. Subscribe to what stays on screen and can change (`subscribeQuery`); read once what
       * will not change or will not stay. Rejects, never throws (ADR-026): with `PermissionDeniedError`
       * naming the query's node for a person who cannot read it, with `QueryError` for a query either
       * side refuses, and with `NoOntologyInstalledError` on a page with no version.
       */
      query: async (query: QueryDescriptor): Promise<QueryReadResult> => {
        this.#hashOf(query);
        refuseListing(query);
        this.#warnWriterFilter(query);
        return this.#queryOnce(query);
      },

      /**
       * Submit a transaction. Resolves `{ kind: 'committed', resources }` only when every op
       * committed, and rejects otherwise (ADR-026): with `TransactionRefusedError` carrying each op's
       * fate when the host refused one or a conflict did not end with the caller's value written, a
       * `TimeoutError`, the send's own Error, an `OntologyStaleError`, or an `InvalidArgumentError` for
       * a put, move or delete that names no version and has none in the local store. Per-resource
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
       * Read once the deleted resources of a type under a node, each as its tombstone: the value it
       * deleted, and who deleted it and when in `meta`. What {@link query} is to current resources,
       * under the same check, `read` at the node. `{ typeName, nodeId, deleted: true }` is the one
       * selector, and any other is refused by message.
       */
      querySnapshots: async (selector: SnapshotsSelector): Promise<QueryReadResult> => this.#queryOnce(listingOf(selector)),

      /**
       * Hold that listing live, as {@link subscribeQuery} holds a query: a delete enters it and an
       * undelete leaves it, with the change that caused it. Each tombstone sits in the store at its
       * type and id, where a read of a deleted resource by id puts one. Dispose the handle when
       * nobody is looking, as a page does when its "Deleted" branch is collapsed.
       */
      subscribeSnapshots: (selector: SnapshotsSelector): QuerySubscription => {
        let query: QueryDescriptor;
        try {
          query = listingOf(selector);
          this.requireOntologyVersion('subscribeSnapshots');
        } catch (err) {
          return refusedQueryHandle(err);
        }
        return this.#subscribeQuery(query);
      },

      /**
       * Subscribe to the resources of one type under one node that match a filter, such as
       * `{ typeName: 'Deal', nodeId, filter: { 'value.stage': 'open' } }`. Returns a `using`-compatible
       * {@link QuerySubscription} synchronously, keyed by the canonical `queryHash` the client
       * computes itself. The whole result is read in pages and held, each snapshot in the store's
       * entry for its resource, and `ready` resolves once it is; a commit that touches it arrives as
       * a patch. A query the host refuses rejects `ready` with the host's message, and a subscribe
       * made after that refusal reads the query again under a `ready` of its own. A person who
       * cannot read the query's node is refused with `PermissionDeniedError` naming it. One who loses
       * `read` later ends the subscription, with that Error as the handle's `error`. Refcounted:
       * `[Symbol.dispose]()` releases `unsubscribeQuery` on the last handle.
       */
      subscribeQuery: (query: QueryDescriptor): QuerySubscription => {
        try {
          this.#hashOf(query);
          refuseListing(query);
          this.requireOntologyVersion('subscribeQuery');
        } catch (err) {
          return refusedQueryHandle(err);
        }
        this.#warnWriterFilter(query);
        return this.#subscribeQuery(query);
      },

      /**
       * Invite people onto nodes of this host's org tree. Each invitee names every grant the invite
       * gives them, `{ email, grants: [{ nodeId, tier }] }`: DAG grants, never `scopeAdmin`. The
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
        this.#hostCallAsync<void>(node, this.#client.ctn<ResourcesHostNode>().resources.resetDevData()),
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
  #warnWriterFilter(query: QueryDescriptor): void {
    const path = writerPathIn(query?.filter);
    if (path === undefined) return;
    const queryHash = canonicalQueryHash(query);
    if (this.#writerWarned.has(queryHash)) return;
    this.#writerWarned.add(queryHash);
    console.warn(`A query of ${query.typeName} filters by ${writerNote(path)}`);
  }

  /** Hold a query or a listing live: the body `subscribeQuery` and `subscribeSnapshots` share. Its
   *  callers refuse what they refuse first, so nothing here throws. */
  #subscribeQuery(query: QueryDescriptor): QuerySubscription {
    const queryHash = canonicalQueryHash(query);
    let entry = this.#queryEntries.get(queryHash);
    if (!entry) {
      entry = { query, queryHash, resourceIds: new Set(), refcount: 0, ready: pendingReady(), listeners: new Set() };
      this.#queryEntries.set(queryHash, entry);
      this.#firstRead(entry);
    }
    entry.refcount++;
    const e = entry;
    const ready = this.#readyFor(e);
    let disposed = false;
    return {
      ready,
      get resourceIds() { return [...e.resourceIds]; },
      get error() { return e.error; },
      onChange: (cb: () => void): void => { if (!e.error) e.listeners.add(cb); },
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
   * Read a query once, a page at a time, until a page carries no cursor, and answer every result
   * by latest write, oldest first. Past {@link LARGE_QUERY_BYTES} received it warns in the page's
   * console, where the person whose page is slow looks, measuring each value as the host stores it.
   */
  async #queryOnce(query: QueryDescriptor): Promise<QueryReadResult> {
    const version = this.requireOntologyVersion('query');
    const snapshots: QueryReadResult['snapshots'] = [];
    let cursor: string | undefined;
    let bytes = 0;
    do {
      const page = cursor;
      const door = this.#client.ctn<ResourcesHostNode>().resources;
      const outcome = await this.#versioned(() => this.#hostCallAsync<QueryPage>(OWN, query.deleted
        ? door.querySnapshots(version, { typeName: query.typeName, nodeId: query.nodeId, deleted: true }, page)
        : door.query(version, query, page), { idempotent: true }));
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
    const version = this.requireOntologyVersion('invite');
    const outcome = await this.#versioned(() => this.#hostCallAsync<NodeInviteAck>(OWN,
      this.#client.ctn<ResourcesHostNode>().resources.invite(version, invitees)));
    if ('stale' in outcome) throw outcome.stale;
    return outcome.value;
  }

  /**
   * Org/permission-tree MUTATIONS (api-reference § client.orgTree), and two reads, `getState()` and
   * `checkPermission()`. A page reads the tree as the `_OrgNode` resources of the tree's query,
   * which its store holds read-only.
   * Each mutator fires a resilient `call()`
   * ({@link #orgTreeMutate} → `callAsync`) through the host's `resources` door and returns a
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
  #orgTreeOf(node: MeshNodeRef) {
    const orgTree = {
      ensureNode: (nodeId: string, parentNodeId: string, slug: string, label: string, grants?: NodeGrant[]): Promise<EnsureNodeResult> =>
        this.#hostCallAsync(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().ensureNode(nodeId, parentNodeId, slug, label, grants), { idempotent: true }),
      addEdge: (parentNodeId: string, childNodeId: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().addEdge(parentNodeId, childNodeId)),
      removeEdge: (parentNodeId: string, childNodeId: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().removeEdge(parentNodeId, childNodeId)),
      reparentNode: (childNodeId: string, oldParentId: string, newParentId: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().reparentNode(childNodeId, oldParentId, newParentId)),
      deleteNode: (nodeId: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().deleteNode(nodeId)),
      undeleteNode: (nodeId: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().undeleteNode(nodeId)),
      renameNode: (nodeId: string, newSlug: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().renameNode(nodeId, newSlug)),
      relabelNode: (nodeId: string, newLabel: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().relabelNode(nodeId, newLabel)),
      setPermission: (nodeId: string, targetSub: string, level: PermissionTier): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().setPermission(nodeId, targetSub, level)),
      revokePermission: (nodeId: string, targetSub: string): Promise<void> =>
        this.#orgTreeMutate(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().revokePermission(nodeId, targetSub)),
      /**
       * The tree's nodes, keyed by node id, each as its `_OrgNode` resource: what a page's
       * `store.resources._OrgNode` holds, and what the host's own `getState()` answers, so code
       * written for either reads one shape. On a page it resolves once the tree's query is ready,
       * with the store's own object where a store is bound, which refuses a write. With no store it
       * resolves a copy, so a write to it changes nothing the Client holds. A Client built with no
       * ontology version holds no query, and asks the host.
       */
      getState: async (): Promise<OrgNodes> => {
        const ready = this.#openTree();
        if (!ready) return this.#hostCallAsync(node, this.#client.ctn<ResourcesHostNode>().resources.orgTree().getState(), { idempotent: true }) as Promise<OrgNodes>;
        await ready;
        return this.#treeSource?.() ?? structuredClone(this.#treeNodes()) ?? {};
      },
      /**
       * Whether `sub` holds `tier` at `nodeId`, through a grant there or above it, answered from the
       * nodes {@link getState} resolves by the function the host's own check calls. It reads grants
       * alone, so a scope admin holding none gets `false` though the host lets them act; a page
       * choosing what to offer its viewer reads `tierAt`. It rejects with `NodeNotFoundError` for a
       * node the tree does not hold.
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
       * Hold the tree's query and answer its `ready`, or `undefined` for a Client with no ontology
       * version. A page's factory calls it at its start; anything that must wait for the tree
       * awaits what it answers.
       */
      open: (): Promise<void> | undefined => this.#openTree(),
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
   * or, for a create, node, or a page with no version. Decided before anything is held or sent. `undefined` when the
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
      this.requireOntologyVersion(operation);
      return undefined;
    } catch (err) {
      return refusedResourceHandle(err);
    }
  }

  /** Count one more handle on `(rt, rid)`, creating the key's subscription state with the first. */
  #holdResource(resourceType: string, resourceId: string): void {
    const key = `${resourceType}:${resourceId}`;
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
    const key = `${resourceType}:${resourceId}`;
    const access = this.#resourceAccess.get(key)!;
    const mine: Array<() => void> = [];
    let disposed = false;
    return {
      snapshot,
      get error() { return access.error; },
      onChange: (cb: () => void): void => {
        if (disposed || access.error) return;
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
    const key = `${resourceType}:${resourceId}`;
    const n = this.#subscribeRefcount.get(key) ?? 0;
    if (n > 1) {
      this.#subscribeRefcount.set(key, n - 1);
      return; // other handles still hold it open
    }
    this.#subscribeRefcount.delete(key);
    this.#subscriptionRegistry.delete(key);
    this.#resourceAccess.delete(key);
    this.#hostCall(OWN, this.#client.ctn<ResourcesHostNode>().resources.unsubscribe(resourceType, resourceId), this.#client.ctn<NebulaClient>().logRefusal('unsubscribe'));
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
    this.#hostCall(OWN, this.#client.ctn<ResourcesHostNode>().resources.unsubscribeQuery(queryHash), this.#client.ctn<NebulaClient>().logRefusal('unsubscribeQuery'));
  }

  /**
   * Subscribe to one resource and apply its answer. Refuses synchronously, before any bookkeeping,
   * when the page has no version. Rejects with `PermissionDeniedError` for a resource its person
   * cannot read, which ends the subscription, for a refused subscribe and for a stale version, and
   * the registry entry goes, so a reconnect does not send it again. One still unanswered when the Client reconnects is sent again, since a frame
   * sent as a socket closed may never have reached its host, and the first answer settles it.
   */
  #subscribeResource(resourceType: string, resourceId: string): Promise<Snapshot | null> {
    const version = this.requireOntologyVersion('subscribe');
    const key = `${resourceType}:${resourceId}`;
    this.#subscriptionRegistry.set(key, { resourceType, resourceId });
    return new Promise((resolve, reject) => {
      const attempt: PendingSubscribe = { resourceType, resourceId, version, resolve, reject, settled: false };
      this.#pendingSubscribes.set(key, attempt);
      this.#sendSubscribe(attempt);
    });
  }

  #sendSubscribe(attempt: PendingSubscribe): void {
    const { resourceType, resourceId, version } = attempt;
    const key = `${resourceType}:${resourceId}`;
    const settle = (): void => {
      attempt.settled = true;
      if (this.#pendingSubscribes.get(key) === attempt) this.#pendingSubscribes.delete(key);
    };
    void this.#versioned(() => this.#hostCallAsync<Snapshot | ResourceDenied | null>(OWN,
      this.#client.ctn<ResourcesHostNode>().resources.subscribe(version, resourceType, resourceId), { timeoutMs: this.#subscribeTimeoutMs },
    ), () => this.#subscriptionRegistry.has(key)).then((outcome) => {
      if ('stale' in outcome) throw outcome.stale;
      // A denial ends the subscription through the path every update takes.
      this.#client.applyResourceUpdate(resourceType, resourceId, outcome.value);
      if (attempt.settled) return;
      settle();
      if (isResourceDenied(outcome.value)) attempt.reject(deniedError(outcome.value.deniedNodes));
      else attempt.resolve(outcome.value);
    }).catch((error: unknown) => {
      if (attempt.settled) return;
      // A disconnect ends the wait for its answer; the reconnect sends it again.
      if (this.#client.connectionState !== 'connected') return;
      settle();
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
    log.debug('first read', { queryHash: entry.queryHash, typeName: entry.query.typeName, nodeId: entry.query.nodeId });
    void (async () => {
      try {
        const version = this.requireOntologyVersion('subscribeQuery');
        const pages: QueryPage[] = [];
        let page: QueryPage | undefined;
        let cursor: string | undefined;
        do {
          const door = this.#client.ctn<ResourcesHostNode>().resources;
          // A listing of the deleted goes through the snapshots read, by its selector.
          const listing = entry.query.deleted ? { typeName: entry.query.typeName, nodeId: entry.query.nodeId, deleted: true as const } : undefined;
          const outcome = await this.#versioned(() => this.#hostCallAsync<QueryPage>(OWN, cursor === undefined
            ? (listing ? door.subscribeSnapshots(version, listing) : door.subscribeQuery(version, entry.query))
            : (listing ? door.querySnapshots(version, listing, cursor) : door.query(version, entry.query, cursor)), { timeoutMs: this.#subscribeTimeoutMs }));
          if (entry.read !== read) return;
          if ('stale' in outcome) throw outcome.stale;
          page = outcome.value;
          if (page.deniedNodes) break;
          pages.push(page);
          cursor = page.cursor;
        } while (cursor);
        if (page?.deniedNodes) {
          entry.joining = { deniedNodes: page.deniedNodes };
        } else {
          const snapshots = new Map<string, Snapshot>();
          for (const each of pages) for (const { resourceId, value, meta } of each.snapshots) snapshots.set(resourceId, { value, meta });
          entry.joining = { moment: pages[0]?.moment ?? '', snapshots };
        }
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
   * A list whose `ready` has resolved, refused by its host when it asked again: it keeps what it
   * holds and stops updating, since the host keeps no row for it. Written to the page's console as
   * an error, where a person whose list stopped looks, and which a `debug` line, written through
   * `console.debug`, would not reach without the console's verbose level.
   */
  #refusedWhileReady(entry: QueryEntry, error: unknown): void {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`A live query of ${entry.query.typeName} under the node ${entry.query.nodeId} was refused by its host `
      + `and no longer updates: ${reason}`);
  }

  /**
   * End a query its person cannot read: it leaves the live queries, holds nothing, and keeps the
   * Error as its handles' `error`. One whose `ready` has not settled rejects it. One already ready
   * hands back its listeners, to be told once every list in the step has moved, and keeps none.
   * Nothing asks again: the page subscribes again once its person can read the node. Its callers
   * never pass an entry mid-read.
   */
  #endQuery(entry: QueryEntry, error: Error): Array<() => void> {
    this.#queryEntries.delete(entry.queryHash);
    entry.joining = undefined;
    entry.moment = undefined;
    entry.error = error;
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
    const held = this.#held.get(resourceId);
    if (held && held.meta.validFrom >= snapshot.meta.validFrom) return;
    this.#held.set(resourceId, snapshot);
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
    const held = this.#holdCount.get(resourceId) ?? { typeName, count: 0 };
    held.count += by;
    if (held.count > 0) {
      this.#holdCount.set(resourceId, held);
      if (by === 1 && held.count === 1) this.#onHoldChange?.(typeName, resourceId, true);
      return;
    }
    this.#holdCount.delete(resourceId);
    this.#held.delete(resourceId);
    this.#onHoldChange?.(typeName, resourceId, false);
  }

  /** Whether a live query holds the resource, so a read of its entry needs no subscription of its own. */
  isHeldByQuery(resourceId: string): boolean {
    return this.#holdCount.has(resourceId);
  }

  /** Whether the page holds a subscription to the one resource, its own or the store's. */
  isSubscribed(resourceType: string, resourceId: string): boolean {
    return this.#subscriptionRegistry.has(`${resourceType}:${resourceId}`);
  }

  /**
   * The store's hook, told when a live query comes to hold a resource and when the last one lets
   * it go, so it subscribes to a resource exactly while something reads it and no query holds it.
   * Single-handler; a later call replaces it.
   */
  setQueryHoldListener(handler: ((typeName: string, resourceId: string, held: boolean) => void) | null): void {
    this.#onHoldChange = handler;
  }

  /** @internal Test-only — the server's copy of a resource a live query holds. */
  _heldForTest(resourceId: string): Snapshot | undefined { return this.#held.get(resourceId); }

  /**
   * Hold the tree's query, as a page's factory does at its start, and answer its `ready`. `undefined` for a Client built with no ontology
   * version, which opens no query and reads the tree through `orgTree.getState()`. The handle is
   * this Client's own and is kept for its life, so the tree stays held while lists come and go.
   * A call after the tree's first read was refused reads it again, as a subscribe would.
   */
  #openTree(): Promise<void> | undefined {
    if (!this.#ontologyVersion) return undefined;
    this.#treeHandle ??= this.api.subscribeQuery(ORG_TREE_QUERY);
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
      const held = this.#held.get(nodeId);
      if (held) nodes[nodeId] = { value: held.value as OrgNodeValue, meta: held.meta };
    }
    return nodes;
  }

  /**
   * Apply the messages that arrived, in order, each as one step, unless a read or a catch-up is under
   * way, which holds them. A message that sends a query to catch up, or to read from the start,
   * starts that work, and the messages after it wait for it.
   */
  #drain(): Promise<void> {
    return this.#step(async () => {
      while (this.#holds.size === 0) {
        const joining = [...this.#queryEntries.values()].filter((entry) => entry.joining);
        if (joining.length === 0 && this.#messages.length === 0) return;
        const step = this.#newStep();
        if (joining.length > 0) {
          // The first reads that finished and every message held while they ran, as one step, so no
          // list joins at a moment another has not reached.
          for (const entry of joining) this.#planJoin(step, entry);
          for (const message of this.#messages.splice(0)) await this.#planMessage(step, message);
        } else {
          await this.#planMessage(step, this.#messages.shift()!);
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
      missed: new Set(), momentsOnly: new Set(), resources: [], joined: new Set(),
    };
  }

  /** Whether `entry` has already been sent elsewhere in `step`, so a later push for it is not applied. */
  #settledIn(step: Step, entry: QueryEntry): boolean {
    return step.denials.has(entry) || step.readAgain.has(entry) || step.missed.has(entry) || step.momentsOnly.has(entry);
  }

  /** A finished first read in `step`: its snapshots, each kept only where no later version is held. */
  #planJoin(step: Step, entry: QueryEntry): void {
    const joining = entry.joining!;
    entry.joining = undefined;
    if ('deniedNodes' in joining) { step.denials.set(entry, joining.deniedNodes); return; }
    step.joined.add(entry);
    for (const [resourceId, snapshot] of joining.snapshots) {
      const held = step.latest.get(resourceId);
      if (held && held.meta.validFrom >= snapshot.meta.validFrom) continue;
      step.latest.set(resourceId, snapshot);
      step.snapshots.push([entry.query.typeName, resourceId, snapshot]);
    }
    step.results.set(entry, { moment: joining.moment, ids: new Set(joining.snapshots.keys()) });
  }

  /**
   * One message in `step`, each entry against the result and moment the step has brought it to so
   * far. A push after a lost one catches its query up at once, and one carrying moments alone,
   * which every tab of the query got, catches it up after a random wait. An entry for a query this
   * tab holds no moment for reads that query from the start.
   */
  async #planMessage(step: Step, message: PushMessage): Promise<void> {
    for (const [queryHash, push] of Object.entries(message.pushes)) {
      const entry = this.#queryEntries.get(queryHash);
      if (!entry || this.#settledIn(step, entry)) continue;
      if ('deniedNodes' in push) { step.results.delete(entry); step.denials.set(entry, push.deniedNodes); continue; }
      const moment = step.results.get(entry)?.moment ?? entry.moment;
      if (moment === undefined) { step.readAgain.add(entry); continue; }
      if (message.moment <= moment) continue;
      if (push.previousMoment > moment) { step.missed.add(entry); continue; }
      if (!('patch' in push)) { step.momentsOnly.add(entry); continue; }
      await this.#planPatch(step, entry, message.moment, push.patch, push.previousValidFrom);
    }
    step.resources.push(message.resources);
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
      if (now !== 'have') { step.latest.set(resourceId, now); step.snapshots.push([entry.query.typeName, resourceId, now]); }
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
    for (const cb of [...[...changed].flatMap((entry) => [...entry.listeners]), ...ended]) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
    }
    // Through the Client's own path for a resource update, the one every update takes.
    for (const resources of step.resources) {
      for (const [resourceId, update] of Object.entries(resources)) {
        if ('deniedNodes' in update && !('meta' in update)) {
          this.#client.applyResourceUpdate(update.typeName, resourceId, { deniedNodes: update.deniedNodes });
        } else {
          const snapshot = update as Snapshot;
          this.#client.applyResourceUpdate(snapshot.meta.typeName, resourceId, snapshot);
        }
      }
    }
    for (const entry of step.readAgain) if (current(entry)) this.#firstRead(entry);
    const behind = [...step.missed, ...step.momentsOnly].filter(current);
    if (behind.length > 0) this.#catchUp(behind, step.missed.size === 0);
    for (const entry of step.joined) {
      if (entry.read || entry.ready.settled) continue;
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
   * Bring `entries` forward from the moments they hold, a page at a time, each page applied as
   * one step, holding every message until the last. One request names them all, and a page that
   * carries `hasMore` is followed by another from the moment it reached. Entries named while a run
   * waits to start join it; a run already asking is replaced by one that also carries its
   * entries. `spread` waits a random while first, for a cause every tab shares. A run that fails
   * while connected reads its queries again from the start.
   */
  #catchUp(entries: Iterable<QueryEntry>, spread: boolean): void {
    const current = this.#catchUpRun;
    if (current && !current.started) {
      for (const entry of entries) current.entries.add(entry);
      return;
    }
    const run = { entries: new Set<QueryEntry>([...(current?.entries ?? []), ...entries]), started: false };
    if (current) this.#holds.delete(current);
    this.#catchUpRun = run;
    this.#holds.add(run);
    void (async () => {
      try {
        const wait = spread ? this.#random() * SHARED_CAUSE_SPREAD_MS : 0;
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        if (this.#catchUpRun !== run) return;
        run.started = true;
        const version = this.requireOntologyVersion('catchUp');
        for (let page = 1; ; page++) {
          // Built as a step, so each moment is read after any step already changing it has finished.
          let asked: QueryEntry[] = [];
          let requests: CatchUpRequest[] = [];
          await this.#step(() => {
            asked = [...run.entries].filter((entry) =>
              this.#queryEntries.get(entry.queryHash) === entry && !entry.read && !entry.joining && entry.moment !== undefined);
            requests = asked.map((entry) => ({ query: entry.query, moment: entry.moment }));
          });
          if (this.#catchUpRun !== run) return;
          if (asked.length === 0) break;
          log.debug('catch up', { queries: asked.map((entry) => entry.queryHash), page });
          const outcome = await this.#versioned(() => this.#hostCallAsync<CatchUpPage>(OWN,
            this.#client.ctn<ResourcesHostNode>().resources.catchUp(version, requests), { timeoutMs: this.#subscribeTimeoutMs }));
          // A page answered after its run was replaced is dropped, since the replacement may have
          // asked already, from the moments this page would move. One replaced while it is worked
          // out is applied: the replacement asks in a later step, from the moments it moved.
          if (this.#catchUpRun !== run) return;
          if ('stale' in outcome) throw outcome.stale;
          let settled = new Set<QueryEntry>();
          await this.#step(async () => {
            const step = this.#newStep();
            settled = await this.#planCatchUp(step, outcome.value, asked);
            this.#applyStep(step);
          });
          if (this.#catchUpRun !== run) return;
          for (const entry of settled) run.entries.delete(entry);
          if (!outcome.value.hasMore) break;
        }
        this.#catchUpRun = undefined;
      } catch (error) {
        if (this.#catchUpRun !== run) return;
        this.#catchUpRun = undefined;
        // A disconnect ends the wait for a page; the reconnect catches up again.
        if (this.#client.connectionState !== 'connected') return;
        log.warn('a catch-up was refused, so its queries read again', { error });
        for (const entry of run.entries) if (this.#queryEntries.get(entry.queryHash) === entry && !entry.read) this.#firstRead(entry);
      } finally {
        this.#holds.delete(run);
        void this.#drain();
      }
    })();
  }

  /**
   * One catch-up page in `step`, as {@link #planMessage} plans a message, answering the entries
   * it settled otherwise than by a patch: denied, refused, or sent to read again. An entry ended,
   * reading or waiting to join since the request is left as it is.
   */
  async #planCatchUp(step: Step, page: CatchUpPage, asked: QueryEntry[]): Promise<Set<QueryEntry>> {
    const settled = new Set<QueryEntry>();
    for (const entry of asked) {
      const answer = page.queries[entry.queryHash];
      if (!answer || entry.read || entry.joining || this.#queryEntries.get(entry.queryHash) !== entry) continue;
      if ('deniedNodes' in answer) { step.denials.set(entry, answer.deniedNodes); settled.add(entry); continue; }
      if ('readWhole' in answer) { step.readAgain.add(entry); settled.add(entry); continue; }
      if ('refused' in answer) {
        this.#refusedWhileReady(entry, answer.refused);
        settled.add(entry);
        continue;
      }
      if (entry.moment !== undefined && page.moment <= entry.moment) continue;
      await this.#planPatch(step, entry, page.moment, answer.patch, answer.previousValidFrom);
      if (step.readAgain.has(entry)) settled.add(entry);
    }
    return settled;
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
    const held = latest.get(resourceId);
    if (!Array.isArray(change)) return held && held.meta.validFrom >= change.meta.validFrom ? 'have' : change;
    if (held && held.meta.validFrom >= moment) return 'have';
    if (held && held.meta.validFrom === cutFrom) {
      let encoding = { value: preprocess(held.value), meta: held.meta } as unknown as JsonValue;
      for (const patch of change) encoding = applyMergePatch(encoding, patch);
      const { value, meta } = encoding as unknown as { value: unknown; meta: Snapshot['meta'] };
      return { value: postprocess(value as never), meta };
    }
    try {
      log.debug('read whole', { typeName, resourceId });
      return await this.#readResource(typeName, resourceId);
    } catch (error) {
      log.warn('a resource read for a patch was refused, so its query reads again', { typeName, resourceId, error });
      return 'read again';
    }
  }

  /**
   * Subscribe to the live subscriber-LIST roster of `query` — the STANDALONE watcher subscription (roster
   * only; does NOT subscribe to the query's DATA). Returns a `using`-compatible {@link SubscriberListSubscription}
   * whose `ready` resolves on the first roster push and whose `subscribers` holds the latest roster.
   * Refcounted (a 2nd subscribe of the same canonical query coalesces) + reconnect-safe (re-sent on any
   * reconnect until its first roster arrives, and re-fired whenever subscriptions may be gone). Routes to
   * the active-scope host (Star/Galaxy). tasks/nebula-subscriber-lists.md.
   */
  subscribeQuerySubscribers(query: QueryDescriptor): SubscriberListSubscription {
    let version: string;
    let queryHash: string;
    try {
      queryHash = this.#hashOf(query);
      version = this.requireOntologyVersion('subscribeQuerySubscribers');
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
      this.#hostCall(OWN,
        this.#client.ctn<ResourcesHostNode>().resources.subscribeQuerySubscribers(version, query),
        this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(queryHash),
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
    this.#hostCall(OWN,
      this.#client.ctn<ResourcesHostNode>().resources.unsubscribeQuerySubscribers(queryHash),
      this.#client.ctn<NebulaClient>().logRefusal('unsubscribeQuerySubscribers'));
  }

  /**
   * The ontology version this op pins, or a refusal naming why there is none.
   *
   * Every resource op sends a version the host ENFORCES, so an op cannot proceed without one — but
   * the client itself can, and does. That asymmetry is the whole point: an app with no resources is
   * a first-class app, and refusing at CONSTRUCTION instead would stop a freshly generated app
   * rendering at all. It did exactly that until 2026-09-25, blanking the Studio preview on
   * `<div id="app"></div>` with a mount-time throw as the only trace.
   *
   * ⚠️ Studio's own client is never the one that trips this — it is constructed with
   * {@link CHAT_MESSAGE_ONTOLOGY_VERSION}, a platform constant rather than a built one. Only a
   * generated app's client, whose version comes from the last build that landed an ontology, can
   * be without one.
   */
  requireOntologyVersion(operation: string): string {
    if (!this.#ontologyVersion) throw new NoOntologyInstalledError(operation);
    return this.#ontologyVersion;
  }

  async #readResource(
    resourceType: string,
    resourceId: string,
    options?: ReadOptions,
  ): Promise<Snapshot | null> {
    // `resourceType` is currently not used over the wire: `Snapshots.read`
    // keys on `resourceId` alone (storage assumes globally unique resourceIds
    // per Star). Kept in the client signature for API symmetry with
    // subscribe/transaction and for future addressing changes.
    void resourceType;
    const version = options?.ontologyVersion ?? this.requireOntologyVersion('read');
    // `callAsync` returns the snapshot (framework fire-back) — resilient across
    // reconnect/freeze, bounded by the default timeout. Concurrent reads are correlated by the
    // primitive's `callId`. A stale version is decided in `#handleStale` and rejects the read.
    const outcome = await this.#versioned(() => this.#hostCallAsync<Snapshot | null>(OWN,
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
   * pair stops and a page that has since moved is reloaded again. A restore subscribes again. The caller retries or settles the op.
   */
  #handleStale(err: OntologyStaleError, retriesLeft: boolean): StaleAction {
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
  #orgTreeMutate(node: MeshNodeRef, remote: any): Promise<any> {
    return this.#hostCallAsync(node, remote);
  }

  /**
   * Receive a resource update from the host — the answer to a subscribe, or a later broadcast.
   *
   * A {@link ResourceDenied} ends the subscription with a `PermissionDeniedError` naming the node:
   * the store entry holds it in place of its value, and a live handle holds it as `error`. A
   * snapshot clears the entry's `error` and is written to the store via the engine's
   * `notifyFanout`, which implements the hold-pending-fanouts contract — a push that lands while
   * the resource has pending optimistic state is held (not clobbering the user's in-progress edit)
   * until the next submit's conflict resolution. The subscribe that asked settles from its own
   * answer.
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
    // Nothing holds the id yet: the store's entry reads `null`, and the host kept the row, so the
    // create that makes it is pushed here.
    if (result === null) { this.#engine.notifyAbsent(resourceType, resourceId); return; }
    // Write-through via the engine (hold-pending-fanouts).
    this.#applyReadable(resourceType, resourceId);
    this.#engine.notifyFanout(resourceType, resourceId, result as unknown as EngineSnapshot);
    // The durable Message supersedes any ephemeral progress stream for the same id.
    this.#streamingMessages.delete(resourceId);
    if (this.#holdCount.has(resourceId)) {
      const held = this.#held.get(resourceId);
      if (!held || held.meta.validFrom < result.meta.validFrom) this.#held.set(resourceId, result);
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

  /** A snapshot of `(rt, rid)` reached this tab: the store entry's `error` clears, and a live
   *  subscription has had its first readable answer. A push for a key no handle holds (a raw test
   *  initiator's) still reaches the store. */
  #applyReadable(resourceType: string, resourceId: string): void {
    this.#storeAdapter.applyError(resourceType, resourceId, undefined);
    const access = this.#resourceAccess.get(`${resourceType}:${resourceId}`);
    if (access) access.answered = true;
  }

  /**
   * End `(rt, rid)`'s subscription for a person who cannot read it. The store entry holds the
   * Error in place of its value, and the Client holds nothing for the key, so a reconnect sends
   * nothing and a later grant brings nothing back. A subscribe still waiting rejects with the
   * Error. Handles that had a readable answer hold it as `error`, and their `onChange` fires once.
   * The host keeps no row for it, so no unsubscribe is sent.
   */
  #endResource(resourceType: string, resourceId: string, error: Error): void {
    const key = `${resourceType}:${resourceId}`;
    this.#storeAdapter.applyError(resourceType, resourceId, error);
    const attempt = this.#pendingSubscribes.get(key);
    if (attempt && !attempt.settled) {
      attempt.settled = true;
      this.#pendingSubscribes.delete(key);
      attempt.reject(error);
    }
    this.#subscriptionRegistry.delete(key);
    this.#subscribeRefcount.delete(key);
    const access = this.#resourceAccess.get(key);
    if (!access) return;
    this.#resourceAccess.delete(key);
    access.error = error;
    const listeners = [...access.listeners];
    access.listeners.clear();
    if (!access.answered) return;
    for (const cb of listeners) {
      try { cb(); } catch { /* a listener throw must not break the push channel */ }
    }
  }

  /**
   * End each live query the tree this tab holds says its person no longer reads, which repairs a
   * denial that failed to arrive. It runs at the end of each step that changed the tree, on the
   * tree as that step left it, and after a reconnect. The host may still hold the row, so each
   * ended query sends `unsubscribeQuery`. A holder of dominion over the host reads every node.
   */
  #endQueriesTheTreeShutsOut(): void {
    if (!this.#ontologyVersion) return; // nothing could have subscribed without one
    const claims = this.#client.claims as Readonly<AuthClaims> | null;
    const host = this.#client.activeScope;
    const nodes = this.#treeNodes();
    // A tree not yet held holds no node, and says nothing of who reads what.
    if (!nodes || !claims?.sub) return;
    if (host !== undefined && host !== '' && hasDominionOver(claims as AuthClaims, host)) return;
    const view = buildOrgTreeView(nodes);
    const ended: Array<() => void> = [];
    for (const entry of [...this.#queryEntries.values()]) {
      // The tree's own query asks no grant, so nothing in the tree denies it.
      if (entry.read || entry.query.typeName === ORG_NODE_TYPE || entry.moment === undefined) continue;
      if (resolvePermission(view, claims.sub, entry.query.nodeId, 'read')) continue;
      ended.push(...this.#endQuery(entry, deniedError([entry.query.nodeId])));
      this.#hostCall(OWN, this.#client.ctn<ResourcesHostNode>().resources.unsubscribeQuery(entry.queryHash),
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
          const version = this.#ontologyVersion;
          if (!live || !version) return false;
          this.#hostCall(OWN, this.#client.ctn<ResourcesHostNode>().resources.subscribeQuerySubscribers(version, live.query),
            this.#client.ctn<NebulaClient>().onRosterSubscribeRefused(queryHash));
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
