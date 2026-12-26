/**
 * Factory: createNebulaStore(client, options) → { store, use, flush, dispose }
 *
 * The `store` is a path-aware Proxy that wraps a `@vue/reactivity` reactive
 * object. Custom behaviors layered on Vue's normal reactivity:
 *
 *   1. **Middleware in `set` trap.** Every write — at any depth — flows through
 *      a middleware chain before forwarding to the underlying reactive. The
 *      built-in synced-state middleware sees writes under an entry's `value`,
 *      through any view of the store, with context.source === 'local' and
 *      enqueues a debounced transaction at that view's mesh node.
 *
 *   2. **Top-level deep-equal dedup.** If the write's `newValue` deep-equals
 *      the current value, the write is skipped entirely. Middleware never
 *      runs; no Vue trigger fires.
 *
 *   3. **effectScope-driven auto-subscribe.** When a read of an entry happens
 *      inside an active effectScope, the factory refcounts the entry by its mesh
 *      node and id. 0→1 subscribes at that mesh node; scope-dispose → grace →
 *      1→0 unsubscribes there.
 *
 *   4. **Connection-state surfacing.** The factory mirrors the client's
 *      connection state into `store.lmz.connection.*` (and replays the current
 *      state once at creation, so factory/connect ordering is irrelevant).
 *
 * Unlike the spike, the conflict-outcome engine + debounce queue NO LONGER live
 * here — NebulaClient owns them. The factory builds the Vue-reactive store and
 * injects a {@link NebulaStoreAdapter} into the client via `client.bindStore`;
 * the engine drives that adapter for all optimistic-state effects (commit,
 * rollback, use-server, fanout write-through). The factory's only submission
 * role is the synced-state middleware → `client.resources.write(...)`.
 */

import {
  reactive,
  shallowReactive,
  shallowReadonly,
  shallowRef,
  effectScope,
  getCurrentScope,
  onScopeDispose,
  toRaw,
  computed as vueComputed,
  EffectScope,
  type ShallowRef,
} from '@vue/reactivity';
import * as vueReactivity from '@vue/reactivity';
import { getCurrentInstance } from '@vue/runtime-core';
import { debug } from '@lumenize/debug';
import { preprocess } from '@lumenize/structured-clone';
import { deepEquals } from './deep-equals';
import type { Middleware, NebulaStore, StoreClient, StoreQuery, WriteContext } from './types';
import { canonicalQueryHash, READ_MEMBERS, storedHashOf, type ListCall, type QueryDescriptor } from '../query-hash';
import { NebulaClient } from '../nebula-client';
import { deploymentOriginOfPage, platformOriginOf, parseHost, InvalidArgumentError } from '@lumenize/mesh/client';
import { isPermissionDeniedError } from '../errors';
import { addPlatformToast, removePlatformToast, type Toast } from './toasts';
import { keepPageLog, pageLog } from './page-log';
import type { WriteRefusedEnd } from './conflict-outcome';
import { resourceKey, resourceKeyOf } from '../resource-key';
import type { MeshNodeAddress, MeshNodeTarget, ResourceKey } from '../resource-key';
import type { NebulaStoreAdapter, ResourceSubscription, OntologyStaleInfo, BuildStaleInfo, NebulaClientConfig } from '../nebula-client';
import { decideReloadRequest } from './reload-request';
import { clientMayTransact, platformTypeEntry } from '../platform-types';
import { guardFor, readReloadGuard, writeReloadGuard } from '../reload-guard';
import { BATCHES_CUT_OFF_NOTICE } from '../client-resources';

/** What the factory holds and disposes for a read: a resource's or a profile's subscription, whose
 *  `.snapshot` rejects when the subscribe fails. */
// A subscription a store read holds. A query's handle has no `snapshot`: its refusal is shown on
// the query's value, so nothing is logged for it.
type HeldHandle = Disposable & { readonly snapshot?: Promise<unknown> };
import type { Snapshot } from '../snapshots';

const log = debug('lumenize.nebula-frontend');

/** What a Client stops with, by `name` since an Error crossing the wire loses its class. Each ends
 *  every write the Client was keeping, so the stop alone says so, and `AbortError` is a stop the
 *  page asked for, `logout()`'s or `dispose()`'s. */
const STOP_ERRORS = new Set(['OutOfSyncError', 'LoginRequiredError', 'HostDeletedError', 'AbortError']);

const OUT_OF_SYNC_TOAST = 'This page lost track of the latest changes. Reload it to go on.';
/** The toast a connection that keeps dropping adds. It offers no reload, which would lose the
 *  writes the Client holds. */
const CUT_OFF_TOAST: Toast = { message: 'Your connection keeps dropping. Recent changes are not saved yet.', color: 'warning' };

/**
 * The key a store list holds its value under: the hash of the query as `call` stores it on its
 * host, so one descriptor read through two calls is two lists. A query the host would refuse for
 * naming a path the call's clause fixes keys under `refused:`, its call and its own hash, so the
 * read hands back the refusal as its `readError` rather than throwing, and no stored form can
 * share its key.
 */
function storeQueryKeyOf(call: ListCall, descriptor: QueryDescriptor): string {
  try { return storedHashOf(call, descriptor); } catch { return `refused:${call}:${canonicalQueryHash(descriptor)}`; }
}

/** The store's name for each list, which is the Client's member that reads its call once. */
const STORE_LISTS = {
  queryCurrent: 'current',
  queryLatest: 'latest',
  queryDeleted: 'deleted',
} as const satisfies { [C in ListCall as (typeof READ_MEMBERS)[C]['query']]: C };

/**
 * The toast for a store write that ended without committing. A refusal's own `message` is a
 * sentence of the platform's, naming the kind of refusal; every other end failed the whole
 * transaction, and its Error's message is not the platform's to word, so it gets one per kind.
 */
function refusedWriteToast(error: Error, end: WriteRefusedEnd): Toast {
  switch (end) {
    case 'refused': return { message: error.message, color: 'error' };
    case 'parked': return { message: error.message, color: 'warning' };
    case 'stale': return { message: 'This page is out of date, so a change was not saved. Reload it to go on.', color: 'warning', reload: true };
    case 'timeout': return { message: 'A change got no answer in time, so it was not saved.', color: 'error' };
    case 'send-failed': return { message: 'A change could not be sent, so it was not saved.', color: 'error' };
    case 'no-copy': return { message: 'A change could not be checked against the latest copy, so it was not saved.', color: 'error' };
    case 'unrecognized': return { message: 'A change was not saved.', color: 'error' };
  }
}

// Vue 3 component render effects DO NOT activate their owning effectScope at
// `run()` time — they only set `activeSub` (for dep tracking) and
// `shouldTrack`. That means `getCurrentScope()` returns null inside a
// component's render, so the factory's scope-based auto-subscribe never fires
// when reads happen via Vue templates.
//
// To bridge: read Vue's `getCurrentInstance()` from `@vue/runtime-core`; if it
// returns a component instance, use `instance.scope` as the lifecycle scope.
// The component's scope is disposed automatically when the component unmounts,
// so registered `onScopeDispose` callbacks fire at the right time.
//
// Vapor components (Vue 3.6 `<script setup vapor>`) are the opposite case:
// `getCurrentInstance()` is null on their re-renders, but their render effects
// DO run inside the component's scope (and each `v-for` item's), so the
// `getCurrentScope()` branch in `trackRead` carries them and this fallback is
// never reached. Measured, with a mutation witness, in
// experiments/vue-vapor-autosubscribe/RESULTS.md.
function getActiveVueScope(): EffectScope | null {
  const instance = getCurrentInstance() as { scope?: EffectScope } | null;
  return instance?.scope ?? null;
}

// A component's `computed()` or `watch` getter is run again outside its component: Vue re-runs a
// computed during the render's dirty check, and a watcher from the scheduler, with no scope and no
// instance active. So a `computed(() => store.resources.Todo[selectedId.value])` that switches ids
// would read the new id under no scope and subscribe nothing. Such a read is held by every scope
// that owns the subscriber running it (`scopesOwning`).
//
// Vue's `setActiveSub` returns the subscriber running now as it swaps in another; `runtime-core`
// imports it, and Vue leaves it out of its types. Its `activeSub` export is no substitute: Node's
// import of Vue's CommonJS build reads it once, as `undefined`, where the browser's ESM build reads
// it live.
function getActiveSubscriber(): object | undefined {
  const { setActiveSub } = vueReactivity as unknown as { setActiveSub(sub?: object): object | undefined };
  const sub = setActiveSub(undefined);
  setActiveSub(sub);
  return sub;
}

type SubscriberLink = { sub: unknown; nextSub?: SubscriberLink };

/** Every scope that owns `node`, the nearest on each path. Vue links each effect to the scope it
 *  was made in, a component's render effect and its watchers to the component's scope, and each
 *  computed to the effects and computeds that read it. So walking up `subs` from a computed reaches
 *  the scope of every component that shows it, even one whose first run read nothing of the store.
 *  Stopping a scope stops its effects, and a stopped effect unlinks itself from what it read and
 *  from its scope, so the walk never reaches a stopped scope. The walk stops at the nearest scope:
 *  Vapor nests a `v-if` branch's scope in its component's, and the branch's reads must go when the
 *  branch does. */
function scopesOwning(node: object): EffectScope[] {
  const owners = new Set<EffectScope>();
  const seen = new Set<object>();
  const pending: object[] = [node];
  while (pending.length > 0) {
    const next = pending.pop()!;
    if (seen.has(next)) continue;
    seen.add(next);
    for (let link = (next as { subs?: SubscriberLink }).subs; link; link = link.nextSub) {
      if (link.sub instanceof EffectScope) {
        owners.add(link.sub);
      } else if (link.sub && typeof link.sub === 'object') {
        pending.push(link.sub);
      }
    }
  }
  return [...owners];
}

export interface CreateNebulaStoreOptions {
  /** Grace period before unsubscribing after refcount drops to zero. Default 2000ms. */
  unsubscribeGraceMs?: number;
  /** Initial state (merged into the reactive root alongside the reserved subtrees). */
  initialState?: Record<string, any>;
}

/** Factory output (the store half — the public `createNebulaClient` wraps this
 *  and adds `client` + `ready`). */
export interface NebulaStoreResult {
  /** The Vue-reactive, path-aware Proxy. Consumers read/write properties on it. */
  store: NebulaStore;
  /** Register an additional middleware. User middlewares run in registration
   *  order; the built-in synced-state middleware always runs after them (an
   *  abort therefore also aborts the submission). Returns an unregister fn. */
  use(middleware: Middleware): () => void;
  /** External flush trigger (unmount / blur / explicit). No args flushes
   *  everything. Delegates to the client's debounce queue. */
  flush(resourceType?: string, resourceId?: string): void;
  /** Flush pending writes + settle open submissions + tear down auto-subscribe
   *  timers. Nothing submits after this resolves. */
  dispose(): Promise<void>;
  /** Write the Error a Client stopped with to `store.lmz.connection.stoppedWith`. The factory
   *  calls it from the Client's config `onStopped`, which hears every stop. */
  writeStoppedWith(error: Error): void;
}

const DEFAULT_UNSUBSCRIBE_GRACE_MS = 2000;
// Top-level names an app's state cannot assign or seed, beside `resources`, which takes a write.
const STORE_OWN_NAMES = new Set(['at', ...Object.keys(STORE_LISTS), 'lmz']);
const OWN_NAME_USE: Record<string, string> = {
  at: 'it hands back another mesh node\'s view',
  queryCurrent: 'it hands back a live list of current resources',
  queryLatest: 'it hands back a live list of each resource\'s latest snapshot',
  queryDeleted: 'it hands back a live list of deleted resources',
  lmz: 'it holds the connection, the profiles and the toasts',
};

/**
 * Build a Vue-reactive store around an existing NebulaClient (or a structural
 * stand-in). Internal — the public {@link createNebulaClient} constructs the client and calls
 * this.
 */
export function createNebulaStore(
  client: StoreClient,
  options: CreateNebulaStoreOptions = {},
): NebulaStoreResult {
  const unsubscribeGraceMs = options.unsubscribeGraceMs ?? DEFAULT_UNSUBSCRIBE_GRACE_MS;

  // ─── Reactive root + middleware chain ────────────────────────────────────
  // Bootstrap framework-managed subtrees so descendant access works even before
  // any data lands. `resources.*` is path-tracking territory for auto-subscribe;
  // `lmz.connection.*` is where the factory writes connection state (seeded so
  // first-paint reads aren't `undefined`), and `lmz.toasts` takes a page's `push`. `ui`/`app` are app-owned conveniences
  // (not reserved) — pre-seeded so `store.ui.*` / `store.app.*` access works with
  // no init (api-reference § Reserved state paths).
  const seed: Record<string, any> = {
    resources: {},
    lmz: { connection: { state: 'disconnected', connected: false, batchesCutOff: 0 }, profiles: {}, toasts: [] },
    ui: {},
    app: {},
  };
  const userInitial = options.initialState ?? {};
  for (const k of Object.keys(userInitial)) {
    // `resources` is filed into the bucket below, and `at`, `query` and `lmz` are the store's own.
    if (k !== 'resources' && !STORE_OWN_NAMES.has(k)) seed[k] = userInitial[k];
  }
  const root = reactive(seed);

  // ─── The bucket ──────────────────────────────────────────────────────────
  // Every resource the store holds is one record here, under the one key `resourceKey` spells:
  // the mesh node's address, then the resource's id. The type is no part of the key, since
  // within one mesh node an id names one resource. A record carries the key's parts and its type
  // as fields, so nothing parses the key. `store.resources.Todo` and another mesh node's view
  // read the bucket and hold nothing of their own.
  interface BucketRecord {
    /** Absent for the page's own mesh node. */
    node?: MeshNodeAddress;
    resourceId: string;
    /** The snapshot's `meta.typeName`, which the mesh node that holds the resource stamps. Until
     *  a snapshot arrives it is the type the read or the write named. */
    typeName: string;
    /** What the app reads: `{ value, meta, readError }`, or `null` once the mesh node says nothing holds the id. */
    entry: unknown;
  }
  const bucket = reactive<Record<string, BucketRecord>>({});
  // The index by type a listing reads, `Object.keys(store.resources.Todo)`: a mesh node's slot,
  // then the type, then the ids. The page's own slot is `''`, another's its address.
  const typeIndex = reactive<Record<string, Record<string, Record<string, true>>>>({});
  const OWN_SLOT = '';
  // The page's own address, once its binding and scope are known. A view of another mesh node
  // reads it, so a template that read `store.at('galaxy')` sooner renders again when it arrives.
  const ownAddress = shallowRef<MeshNodeAddress | undefined>(undefined);

  function slotOf(node: MeshNodeAddress | undefined): string {
    return node ? `${node.bindingName}/${node.instanceName}` : OWN_SLOT;
  }
  /** The path an app reads an entry at, which a middleware sees: the address is left out for the page's own. */
  function entryPath(node: MeshNodeAddress | undefined, typeName: string, resourceId: string): string[] {
    return node ? ['resources', slotOf(node), typeName, resourceId] : ['resources', typeName, resourceId];
  }
  function indexAdd(slot: string, typeName: string, resourceId: string): void {
    if (!typeIndex[slot]) typeIndex[slot] = {};
    if (!typeIndex[slot][typeName]) typeIndex[slot][typeName] = {};
    typeIndex[slot][typeName][resourceId] = true;
  }
  function removeRecord(key: string): void {
    const record = toRaw(bucket)[key];
    if (!record) return;
    delete typeIndex[slotOf(record.node)]?.[record.typeName]?.[record.resourceId];
    delete bucket[key];
  }
  // User middlewares only. The built-in synced-state middleware runs LAST, after
  // the user chain (see `writeThrough`): a user abort (throw) must
  // stop the submission too, and synced-state should see the final
  // post-substitution value.
  const middlewares: Middleware[] = [];

  // Module-scope sidecar: currentContext threads write context through the Proxy
  // `set` trap so middleware can discriminate user vs remote writes. Synchronous
  // reads from middleware mean no async-context worries.
  let currentContext: WriteContext = { source: 'local' };

  function withContext<T>(ctx: WriteContext, fn: () => T): T {
    const saved = currentContext;
    currentContext = ctx;
    try {
      return fn();
    } finally {
      currentContext = saved;
    }
  }

  // Re-entrancy guard: a user middleware that writes back to a path already
  // being applied would re-enter the `set` trap and (for a sloppy same-path
  // write-back) infinite-loop. Paths currently mid-apply skip the middleware
  // chain (forward direct to Vue). Keyed by full path — a cross-path write-back
  // has a different key, so ITS middleware still runs exactly once.
  const applyingPaths = new Set<string>();

  // ─── Refcount + auto-subscribe registry ──────────────────────────────────
  const refcount = new Map<string, number>();

  // Each key a scope holds, and whether the scope read it directly, with no subscriber running. A
  // key read only by the scope's subscribers is let go once none of them reads it (`sweepScopes`).
  const scopeReads = new WeakMap<EffectScope, Map<string, boolean>>();
  // One never-written ref per held key, which every subscriber that reads the key also reads. Vue
  // unlinks a subscriber from a ref its last run did not read, so the ref's subscribers are exactly
  // the readers of the key right now.
  const readMarks = new Map<string, ShallowRef<number>>();
  const scopesToSweep = new Set<EffectScope>();
  const pendingUnsubscribes = new Map<string, ReturnType<typeof setTimeout>>();
  // One held subscription handle per component-bound key. The factory's component-scope refcount collapses
  // N reads to this single handle; disposing it (after grace) releases the factory's contribution to the
  // client's per-handle refcount (explicit `using` handles contribute independently). A read of an
  // entry a live query holds holds no handle, since the query keeps the entry current.
  const componentHandles = new Map<string, HeldHandle>();
  // The type names a key's readers asked under, each with its subscribe. One id holds one resource
  // of one type, so readers almost always agree. When the mesh node refuses the name the held
  // subscription asked under, the registry asks again under another reader's. A refused name
  // stays, holding `null`, so a reader that runs again does not ask under it again.
  const askedUnder = new Map<string, Map<string, (() => HeldHandle | null) | null>>();

  // Distinct keyspace for global-Profile auto-subscribes so a profile can never share a refcount/handle
  // slot with a resource, whose key starts with its mesh node's address.
  function profileKey(profileId: string): string {
    return `lmz.profiles:${profileId}`;
  }

  // A handle the page's own code takes from a subscribe call, such as `client.resources.subscribe`
  // in a component's setup, is disposed when the effect scope active at the call ends. The store's
  // own subscribes are not: `trackRead` counts those across scopes and releases them after the
  // grace period. A call under no scope stays the caller's to dispose, and so does one made after
  // an `await` in setup, where Vue has no active scope.
  let storeIsSubscribing = false;
  function asStore<T>(subscribe: () => T): T {
    const outer = storeIsSubscribing;
    storeIsSubscribing = true;
    try { return subscribe(); } finally { storeIsSubscribing = outer; }
  }
  function releaseWithScope(handle: Disposable): void {
    if (storeIsSubscribing || !getCurrentScope()) return;
    onScopeDispose(() => handle[Symbol.dispose]());
  }

  // Generic read-tracker: bind an auto-subscribe keyed by `key` to the current effect/component scope, so
  // 0→1 subscribes (via `subscribe()`) and scope-dispose decrements → grace → dispose. Shared by resource
  // (`store.resources.<rt>.<rid>`), global-Profile (`store.lmz.profiles[id]`) and a store list's reads.
  function trackRead(key: string, subscribe: () => HeldHandle | null, typeName = ''): void {
    // Every scope that owns the running subscriber holds the read: a render's
    // component, a watcher's, and each component showing a computed, wherever Vue
    // runs it (`scopesOwning`'s comment says why). A read no subscriber owns falls
    // back to the standard `@vue/reactivity` scope (synthetic test scopes via
    // `effectScope().run(...)`), then to Vue's component instance — render effects
    // don't activate their owning scope, but `getCurrentInstance().scope` exposes it.
    const reader = getActiveSubscriber();
    const owners = reader ? scopesOwning(reader) : [];
    if (owners.length === 0) {
      const scope = getCurrentScope() ?? getActiveVueScope();
      if (!scope) return; // read outside any tracked context — no auto-subscribe
      owners.push(scope);
    }
    // A read with no subscriber running is held until its scope ends. One a subscriber made is held
    // while the subscriber reads it, so the subscriber reads the key's mark too, and a later sweep
    // asks whether it still does. A computed on its first run is not yet linked to what reads it, so
    // its owner comes from the fallback above, and it still counts as a subscriber's read.
    let mark: ShallowRef<number> | undefined;
    if (reader) {
      mark = readMarks.get(key);
      if (!mark) readMarks.set(key, mark = shallowRef(0));
      void mark.value;
    }
    for (const owner of owners) {
      trackInScope(owner, key, subscribe, typeName, !reader);
      if (!reader) continue;
      if (scopesToSweep.size === 0) queueMicrotask(sweepScopes);
      scopesToSweep.add(owner);
    }
  }

  /**
   * Let go of each key a swept scope held only through its subscribers, once none of them reads it.
   * A subscriber that ran again and read another key no longer links to the old key's mark, so a
   * `computed`, a `watchEffect` or a template whose input changed releases what it read before while
   * its component lives. A scope is swept a microtask after one of its subscribers read the store,
   * when that run has ended and Vue has unlinked what it did not read again. A subscriber that has
   * not run again still links to what it read, so nothing it may still show is let go.
   */
  function sweepScopes(): void {
    const swept = [...scopesToSweep];
    scopesToSweep.clear();
    for (const scope of swept) {
      const reads = scopeReads.get(scope);
      if (!reads) continue;
      for (const [key, direct] of reads) {
        if (direct) continue;
        const mark = readMarks.get(key);
        if (mark && scopesOwning(mark).includes(scope)) continue;
        reads.delete(key);
        decrementRefcount(key);
      }
    }
  }

  function trackInScope(scope: EffectScope, key: string, subscribe: () => HeldHandle | null, typeName: string, direct: boolean): void {
    let seenInScope = scopeReads.get(scope);
    if (!seenInScope) {
      seenInScope = new Map();
      scopeReads.set(scope, seenInScope);
      // Register decrement on scope dispose. `onScopeDispose` requires the scope
      // to be active; component scopes aren't active during render, so we
      // briefly activate via `scope.run(...)`. Test scopes via
      // `effectScope().run(...)` are already active, so the extra `run` is a
      // no-op nesting.
      scope.run(() => {
        onScopeDispose(() => {
          const reads = scopeReads.get(scope);
          if (!reads) return;
          scopeReads.delete(scope);
          for (const k of reads.keys()) {
            decrementRefcount(k);
          }
        });
      });
    }
    noteTypeName(key, subscribe, typeName);
    if (seenInScope.has(key)) { // already counted in this scope
      if (direct) seenInScope.set(key, true);
      return;
    }
    seenInScope.set(key, direct);
    incrementRefcount(key, subscribe, typeName);
  }

  // A read of an entry a live query holds subscribes to nothing, since the query keeps the entry
  // current: every row of a list. The store subscribes to a resource when a query lets go of one a
  // page still reads, a pane on a deal that leaves a list of open deals, and releases that
  // subscription when a query comes to hold the resource again.
  function trackResourceRead(node: MeshNodeAddress | undefined, rt: string, rid: string): void {
    trackRead(resourceKey(node, rid), () => {
      const half = node ? client.at(node) : client;
      return half.isHeldByQuery(rid) ? null : asStore(() => half.resources.subscribe(rt, rid));
    }, rt);
  }
  client.onQueryHoldChange((rt, rid, held, node) => {
    const key = resourceKey(node, rid);
    const half = node ? client.at(node) : client;
    if (held) {
      componentHandles.get(key)?.[Symbol.dispose]();
      componentHandles.delete(key);
      return;
    }
    // Decided a microtask later: a list that unmounts disposes its query in `onBeforeUnmount`, and Vue
    // stops the component's scope, which releases its reads of every row, only after that hook returns.
    queueMicrotask(() => {
      if (componentHandles.has(key) || half.isHeldByQuery(rid)) return;
      // Nothing keeps the entry current now. An entry nobody reads leaves the store, so a page
      // that walks a type's entries, as it walks the tree's nodes, never meets one that went
      // stale. An entry a component still reads is subscribed alone, and its answer replaces it:
      // a tombstone for a deleted row, and `null` for one a wipe dropped.
      const drop = () => {
        if (componentHandles.get(key) === held || !componentHandles.has(key)) {
          if (!half.isHeldByQuery(rid)) removeRecord(key);
        }
      };
      let held: HeldHandle | undefined;
      // One the page subscribed to itself, outside any component, is kept current by that
      // subscription, so its entry stays.
      if ((refcount.get(key) ?? 0) === 0) { if (!half.isSubscribed(rt, rid)) drop(); return; }
      const subscription = asStore(() => half.resources.subscribe(rt, rid));
      held = subscription;
      // A row its person cannot read stays, holding the `PermissionDeniedError` the page shows, so
      // that refusal is expected. Any other refusal drops the entry.
      holdHandle(key, held, 'debug');
      subscription.snapshot.catch((err: unknown) => { if (!isPermissionDeniedError(err)) drop(); });
    });
  });

  function trackProfileRead(profileId: string): void {
    trackRead(profileKey(profileId), () => client.subscribeProfile(profileId));
  }

  // One value per query the page reads, keyed by its canonical hash, so the same descriptor read
  // anywhere is one object whatever the order of its filter's keys. It leaves when its handle does.
  const queries = new Map<string, { ids: string[] | undefined; readError: Error | undefined }>();
  // What a store list hands back for each of those: its read-only view, one per value, so a read
  // hands back one object.
  const queryViews = new WeakMap<object, StoreQuery>();
  // The lists as the store hands them out, one function each, so a read hands back one object.
  const storeLists = Object.fromEntries(Object.entries(STORE_LISTS).map(([name, call]) =>
    [name, (descriptor: QueryDescriptor) => storeQuery(call, descriptor)])) as Record<keyof typeof STORE_LISTS, (descriptor: QueryDescriptor) => StoreQuery>;

  /**
   * `store.queryCurrent` and its siblings, each the list `call` reads. A read inside a scope holds
   * the list as a read of an entry holds its subscription, and the value it hands back follows
   * the handle: `ids` is `undefined` until the whole result has arrived and whenever the list was
   * refused or ended, and `readError` holds the refusal. Once nothing holds it and the grace
   * period has passed, the value leaves with the handle, so a later read starts again at
   * `undefined` and subscribes again.
   */
  function storeQuery(call: ListCall, descriptor: QueryDescriptor): StoreQuery {
    const subscribe = READ_MEMBERS[call].subscribe;
    const key = `lmz.query:${storeQueryKeyOf(call, descriptor)}`;
    let value = queries.get(key);
    if (!value) queries.set(key, value = shallowReactive({ ids: undefined, readError: undefined }));
    const shown = value;
    trackRead(key, () => {
      const handle = asStore(() => client.resources[subscribe](descriptor));
      const showError = (err: Error | undefined) => {
        if (err === shown.readError) return;
        shown.readError = err;
      };
      const follow = () => { showError(handle.readError); shown.ids = handle.resourceIds; };
      handle.onChange(follow);
      handle.ready.then(follow, (err: Error) => { showError(err); shown.ids = undefined; });
      return handle;
    });
    let view = queryViews.get(shown);
    if (!view) queryViews.set(shown, view = shallowReadonly(shown) as StoreQuery);
    return view;
  }

  /**
   * Record the type name a read of `key` gave. A scope counts a key once whatever names its reads
   * give, so this runs ahead of that count. A name no reader gave before, on a key that is read
   * and holds no subscription, is asked under at once: the subscription that was held was refused
   * for its type name. A key a live query holds answers `null` to that ask.
   */
  function noteTypeName(key: string, subscribe: () => HeldHandle | null, typeName: string): void {
    let asked = askedUnder.get(key);
    if (!asked) askedUnder.set(key, asked = new Map());
    if (asked.has(typeName)) return;
    asked.set(typeName, subscribe);
    if ((refcount.get(key) ?? 0) === 0 || componentHandles.has(key)) return;
    const handle = subscribe();
    if (handle) holdHandle(key, handle, 'error', typeName);
  }

  function incrementRefcount(key: string, subscribe: () => HeldHandle | null, typeName: string): void {
    const pending = pendingUnsubscribes.get(key);
    if (pending) {
      // Grace-cancel: a new binding showed up before unsubscribe fired, so a subscription still held
      // stays, with no re-subscribe RTT. One is opened only where none is held: the entry was a
      // query's when it was first read, and the query let go of it while nothing read it.
      clearTimeout(pending);
      pendingUnsubscribes.delete(key);
      refcount.set(key, (refcount.get(key) ?? 0) + 1);
      if (!componentHandles.has(key)) {
        const handle = subscribe();
        if (handle) holdHandle(key, handle, 'error', typeName);
      }
      return;
    }
    const prev = refcount.get(key) ?? 0;
    refcount.set(key, prev + 1);
    if (prev === 0) {
      // 0 → 1: issue subscribe and HOLD the handle. Fanout writes arrive via the engine's `applyFanout` /
      // the profile listener (the bound adapter). A subscriber who cannot read the resource finds the
      // `PermissionDeniedError` on its entry as `readError` (the adapter's `applyError`). Any refusal
      // also reaches the developer through the handle's `.snapshot` instead of being swallowed.
      const handle = subscribe();
      if (handle) holdHandle(key, handle, 'error', typeName);
    }
  }

  /**
   * Hold a store read's subscription. A page's own first read that is refused, such as on a page
   * with no version, is logged at `error`, where a developer looks; the store's own re-subscribe of
   * a row a list let go is refused when its person can no longer read it, which is expected, and
   * logged at `debug`.
   *
   * A subscription the mesh node refuses as a bad argument keeps nothing current, and the id's
   * stored type is the one argument a reader can get wrong. So the registry lets go of it and
   * asks again under a type name another reader of the key gave, when one did. The component
   * that named the wrong type still has its Error logged.
   */
  function holdHandle(key: string, handle: HeldHandle, level: 'error' | 'debug', typeName?: string): void {
    handle.snapshot?.catch((err: unknown) => {
      log[level]('auto-subscribe failed', {
        key,
        error: err,
      });
      if (typeName === undefined || (err as Error | undefined)?.name !== 'InvalidArgumentError') return;
      if (componentHandles.get(key) !== handle) return;
      componentHandles.delete(key);
      handle[Symbol.dispose]();
      const asked = askedUnder.get(key);
      asked?.set(typeName, null);
      for (const [otherName, subscribe] of asked ?? []) {
        if (!subscribe) continue;
        const next = subscribe();
        if (next) holdHandle(key, next, 'error', otherName);
        break;
      }
    });
    componentHandles.set(key, handle);
  }

  function decrementRefcount(key: string): void {
    const prev = refcount.get(key) ?? 0;
    if (prev <= 1) {
      refcount.delete(key);
      // Schedule the held handle's dispose after grace (cancelled by a re-bind
      // during the window — the handle stays alive, no re-subscribe RTT).
      const timer = setTimeout(() => {
        pendingUnsubscribes.delete(key);
        componentHandles.get(key)?.[Symbol.dispose]();
        componentHandles.delete(key);
        askedUnder.delete(key);
        readMarks.delete(key);
        queries.delete(key);
      }, unsubscribeGraceMs);
      pendingUnsubscribes.set(key, timer);
    } else {
      refcount.set(key, prev - 1);
    }
  }

  // ─── Middleware chain runner ─────────────────────────────────────────────
  function runUserMiddlewares(path: string, oldValue: unknown, newValue: unknown): unknown {
    let finalValue = newValue;
    for (const mw of middlewares) {
      const result = mw({ path, oldValue, newValue: finalValue, context: currentContext });
      if (result !== undefined) finalValue = result;
    }
    return finalValue;
  }

  /**
   * One write the store applies, wherever it comes from: the deep-equal dedup, the user
   * middlewares, the built-in synced-state middleware, then `apply` with the final value.
   * A middleware receives the path as one string (`pathString`).
   */
  function writeThrough(path: string[], oldValue: unknown, newValue: unknown, apply: (finalValue: unknown) => void): void {
    // Top-level deep-equal dedup: skip the write entirely if equal.
    if (deepEquals(oldValue, newValue)) return;
    const fullPath = pathString(path);
    // Re-entrancy guard: a middleware writing back to THIS path skips the
    // chain (direct to Vue) so a sloppy same-path write-back can't loop.
    if (applyingPaths.has(fullPath)) { apply(newValue); return; }
    applyingPaths.add(fullPath);
    let finalValue: unknown;
    try {
      finalValue = runUserMiddlewares(fullPath, oldValue, newValue);
    } finally {
      applyingPaths.delete(fullPath);
    }
    // Lazy post-middleware dedup: only re-run deep-equals when a middleware
    // actually substituted (finalValue !== newValue by reference). When
    // nothing substituted, the top-of-trap check already proved inequality.
    if (finalValue !== newValue && deepEquals(oldValue, finalValue)) return;
    syncedState(path, fullPath);
    apply(finalValue);
  }

  // ─── Map/Set mutator interception (M10, Option A) ────────────────────────
  // Collection METHOD mutations never hit the `set` trap, so the `get` trap
  // hands out wrappers that make them indistinguishable from property writes:
  // compute the post-mutation value, run the middleware chain BEFORE applying
  // (abort ⇒ no local mutation; substitute ⇒ the substituted collection is
  // applied), then apply via Vue's instrumented method (reactivity fires) — the
  // synced-state middleware funnels into the same debounced submission.
  const MAP_MUTATORS = new Set(['set', 'delete', 'clear']);
  const SET_MUTATORS = new Set(['add', 'delete', 'clear']);

  function isNoOpMutation(raw: Map<unknown, unknown> | Set<unknown>, method: string, args: unknown[]): boolean {
    const k0 = args[0];
    const rawK0 = k0 !== null && typeof k0 === 'object' ? toRaw(k0) : k0;
    if (raw instanceof Map) {
      if (method === 'set') {
        const key = raw.has(k0 as never) ? k0 : rawK0;
        if (!raw.has(key as never)) return false;
        const existing = raw.get(key as never);
        return existing === args[1] || deepEquals(existing, toRawDeepArg(args[1]));
      }
      if (method === 'delete') return !raw.has(k0 as never) && !raw.has(rawK0 as never);
      return raw.size === 0; // clear
    }
    if (method === 'add') return raw.has(k0) || raw.has(rawK0);
    if (method === 'delete') return !raw.has(k0) && !raw.has(rawK0);
    return raw.size === 0; // clear
  }

  function toRawDeepArg(v: unknown): unknown {
    return v !== null && typeof v === 'object' ? toRaw(v) : v;
  }

  function applyMutationToClone(
    cloned: Map<unknown, unknown> | Set<unknown>,
    method: string,
    args: unknown[],
  ): Map<unknown, unknown> | Set<unknown> {
    const cleanArgs = args.map((a) => {
      const raw = toRawDeepArg(a);
      return raw !== null && typeof raw === 'object' ? structuredClone(raw) : raw;
    });
    (cloned as never as Record<string, (...a: unknown[]) => unknown>)[method](...cleanArgs);
    return cloned;
  }

  /** Replace a live collection's contents with `next` through Vue's instrumented methods. */
  function applyCollectionValue(vueColl: any, next: unknown): void {
    vueColl.clear();
    if (next instanceof Map) {
      for (const [k, v] of next.entries()) vueColl.set(k, v);
    } else if (next instanceof Set) {
      for (const v of next.values()) vueColl.add(v);
    }
  }

  // ─── Recursive path-aware Proxy ──────────────────────────────────────────
  // Wraps `target` (a Vue reactive) with a custom Proxy that knows its path.
  // Each level wraps lazily on read; nested objects are wrapped on first access.
  // Vue's own Proxy still handles dep-tracking and triggering beneath ours.
  const wrapperCache = new WeakMap<object, Map<string, any>>();

  // Mirror Vue's targetTypeMap: only plain objects, arrays, Maps, and Sets get a
  // path wrapper. Dates, RegExps, errors, class instances pass through raw — a
  // Proxy around them breaks internal-slot methods ("this is not a Date object"),
  // and Vue leaves them unreactive for the same reason.
  function isWrappable(v: object): boolean {
    const raw = toRaw(v);
    if (Array.isArray(raw) || raw instanceof Map || raw instanceof Set) return true;
    const proto = Object.getPrototypeOf(raw);
    return proto === Object.prototype || proto === null;
  }

  function wrap(target: any, path: string[]): any {
    if (target === null || typeof target !== 'object') return target;
    if (!isWrappable(target)) return target;
    // Cache wrappers by (parent target, path-suffix) so re-reads return
    // identity-stable wrappers. Important for Vue's dep-tracking which keys by
    // identity.
    const pathKey = pathString(path);
    let levelCache = wrapperCache.get(target);
    if (!levelCache) {
      levelCache = new Map();
      wrapperCache.set(target, levelCache);
    }
    const cached = levelCache.get(pathKey);
    if (cached) return cached;

    const proxy = new Proxy(target, {
      // Don't pass `receiver` to Reflect.get/Set — Vue's reactive Proxy
      // interprets a different receiver as "write the property on the receiver,
      // not the target," which bypasses Vue's dep tracking. Forwarding to Vue's
      // Proxy directly keeps Vue's trap firing normally.
      get(t, key) {
        if (typeof key !== 'string') return Reflect.get(t, key);

        // Pass through Vue internal-marker reads (`__v_isRef`, `__v_isReactive`,
        // `__v_raw`, etc.) without wrapping or path extension. Vue 3.5 in-DOM
        // mode probes `__v_isRef` on the outer store during render; the
        // underlying Vue reactive answers correctly via this pass-through.
        if (key.startsWith('__v_')) return Reflect.get(t, key);

        // Map/Set mutator interception (M10): the collection's own path is this
        // wrap level's path. Non-mutating reads (get/has/forEach/iterators/size)
        // flow through untouched — Vue's instrumentation resolves
        // `this.__v_raw` through the `__v_` pass-through above.
        const rawTarget = toRaw(t);
        if (
          (rawTarget instanceof Map && MAP_MUTATORS.has(key)) ||
          (rawTarget instanceof Set && SET_MUTATORS.has(key))
        ) {
          const collection = rawTarget as Map<unknown, unknown> | Set<unknown>;
          return (...args: unknown[]) => {
            const chainable = key === 'set' || key === 'add';
            if (isNoOpMutation(collection, key, args)) {
              // Parity with the set trap's deep-equal dedup: middleware never
              // runs, no submission.
              return chainable ? proxy : key === 'delete' ? false : undefined;
            }
            const oldValue = structuredClone(collection);
            const newValue = applyMutationToClone(structuredClone(collection), key, args);
            const finalValue = runUserMiddlewares(pathString(path), oldValue, newValue);
            syncedState(path, pathString(path));
            if (finalValue === newValue) {
              // No substitution: apply the original mutation through Vue's
              // instrumented method so reactivity triggers normally.
              const fn = Reflect.get(t, key) as (...a: unknown[]) => unknown;
              const result = fn.apply(t, args);
              return chainable ? proxy : result;
            }
            // Substituted: the substituted collection is what gets applied.
            applyCollectionValue(t, finalValue);
            return chainable ? proxy : key === 'delete' ? true : undefined;
          };
        }

        // `resources`, `at` and the lists are the store's own, held nowhere in the root: the first
        // two are views of the bucket, and each list hands back a query's value.
        if (path.length === 0 && key === 'resources') return ownTypes;
        if (path.length === 0 && key === 'at') return storeAt;
        if (path.length === 0 && Object.hasOwn(STORE_LISTS, key)) return storeLists[key as keyof typeof STORE_LISTS];
        // Global-Profile read boundary: `store.lmz.profiles[profileId]` → path === ['lmz', 'profiles'],
        // key === profileId. Distinct from a dev-user `Profile` resource (`store.resources.Profile[id]`).
        const isProfilesPath = path.length === 2 && path[0] === 'lmz' && path[1] === 'profiles';
        const value = Reflect.get(t, key);

        // `lmz.profiles[id]` crosses a subscribe boundary, to the dedicated `subscribeProfile`. A
        // resource's is crossed in its type's view. A query's roster is read from its own handle.
        if (isProfilesPath) trackProfileRead(key);

        if (value !== null && typeof value === 'object') {
          return wrap(value, [...path, key]);
        }
        return value;
      },
      set(t, key, newValue) {
        if (typeof key !== 'string') return Reflect.set(t, key, newValue);
        if (path.length === 0 && key === 'resources') { replaceOwnEntries(newValue); return true; }
        if (path.length === 0 && STORE_OWN_NAMES.has(key)) throw new InvalidArgumentError(`store.${key} is the store's own, and an app's state cannot use the name: ${OWN_NAME_USE[key]}`);
        writeThrough([...path, key], Reflect.get(t, key), newValue, (finalValue) => { Reflect.set(t, key, finalValue); });
        return true;
      },
    });
    levelCache.set(pathKey, proxy);
    return proxy;
  }

  // ─── Views of the bucket ─────────────────────────────────────────────────
  // `store.resources.Todo` is the page's own entries of one type, `store.resources['GALAXY/acme.crm']`
  // another mesh node's types, and `store.at('galaxy')` that same view by tier. Each is a Proxy
  // over nothing: its traps read the bucket and the index, which are reactive, so a template that
  // reads a view renders again when what it read changes.

  /** A view's mesh node as it stands now: the page's own, another by address, or `null` while
   *  that cannot be said, which reads as an empty view. */
  type ViewNode = { node?: MeshNodeAddress } | null;
  const OWN_NODE: ViewNode = {};

  /** The mesh node an address names: the page's own when it is the page's address, and nothing
   *  until the page's address is known, since the two cannot be told apart sooner. */
  function nodeOfAddress(address: string): ViewNode {
    const own = ownAddress.value;
    if (!own) return null;
    const slash = address.indexOf('/');
    const node = { bindingName: address.slice(0, slash), instanceName: address.slice(slash + 1) };
    return node.bindingName === own.bindingName && node.instanceName === own.instanceName ? OWN_NODE : { node };
  }

  const EMPTY_DESCRIPTOR = { configurable: true, enumerable: true, writable: true, value: undefined };

  /** One type's entries at one mesh node, by resource id. */
  function typeView(resolve: () => ViewNode, typeName: string): Record<string, unknown> {
    const recordOf = (at: ViewNode, id: string): BucketRecord | undefined => {
      if (!at) return undefined;
      const record = bucket[resourceKey(at.node, id)];
      // An id names one resource at a mesh node, so a read naming another type finds nothing.
      return record && record.typeName === typeName ? record : undefined;
    };
    return new Proxy({}, {
      get(_t, id) {
        if (typeof id !== 'string' || id.startsWith('__v_')) return undefined;
        const at = resolve();
        if (!at) return undefined;
        // A first read makes up no entry: it reads `undefined` until the mesh node answers, and
        // `null` once it says nothing there holds the id (`applyAbsent`), as `read` resolves `null`.
        trackResourceRead(at.node, typeName, id);
        const entry = recordOf(at, id)?.entry;
        return entry !== null && typeof entry === 'object' ? wrap(entry, entryPath(at.node, typeName, id)) : entry;
      },
      has(_t, id) {
        return typeof id === 'string' && recordOf(resolve(), id) !== undefined;
      },
      ownKeys() {
        const at = resolve();
        return at ? Object.keys(typeIndex[slotOf(at.node)]?.[typeName] ?? {}) : [];
      },
      getOwnPropertyDescriptor(_t, id) {
        return typeof id === 'string' && recordOf(resolve(), id) !== undefined ? EMPTY_DESCRIPTOR : undefined;
      },
      set(_t, id, value) {
        if (typeof id !== 'string') return false;
        const at = resolve();
        if (at) writeEntry(typeName, resourceKeyOf(at.node, id), [], value);
        return true;
      },
      deleteProperty(_t, id) {
        // It drops the entry here and sends nothing, so it is refused even where the type allows a
        // `delete`: the page sends that one through a transaction.
        if (typeName.startsWith('_') && currentContext.source === 'local') throw platformTypeRefusal(typeName);
        const at = resolve();
        if (at && typeof id === 'string' && recordOf(at, id)) removeRecord(resourceKey(at.node, id));
        return true;
      },
    });
  }

  const typeViews = new Map<string, Record<string, unknown>>();
  function cachedTypeView(slot: string, typeName: string, resolve: () => ViewNode): Record<string, unknown> {
    const cacheKey = `${slot}\n${typeName}`;
    let view = typeViews.get(cacheKey);
    if (!view) typeViews.set(cacheKey, view = typeView(resolve, typeName));
    return view;
  }

  /** One mesh node's types, each a {@link typeView}. A type nothing has arrived for is an empty map. */
  function typesView(slot: string, resolve: () => ViewNode, addresses: boolean): Record<string, unknown> {
    const typeNames = (): string[] => {
      const at = resolve();
      return at ? Object.keys(typeIndex[slotOf(at.node)] ?? {}) : [];
    };
    return new Proxy({}, {
      get(_t, key) {
        if (typeof key !== 'string' || key.startsWith('__v_')) return undefined;
        // A type's name never holds a `/` and an address always does, so the two cannot collide.
        if (addresses && key.includes('/')) return nodeTypes(key);
        return cachedTypeView(slot, key, resolve);
      },
      has(_t, key) {
        return typeof key === 'string' && typeNames().includes(key);
      },
      ownKeys: typeNames,
      getOwnPropertyDescriptor(_t, key) {
        return typeof key === 'string' && typeNames().includes(key) ? EMPTY_DESCRIPTOR : undefined;
      },
      set(_t, key, value) {
        if (typeof key !== 'string') return false;
        // Another mesh node's whole view holds the platform's types alone, so it is never assigned.
        if (addresses && key.includes('/') && currentContext.source === 'local') throw addressViewRefusal(key);
        const at = resolve();
        if (!at) return true;
        const view = cachedTypeView(slot, key, resolve);
        writeThrough(['resources', ...(at.node ? [slot] : []), key], view, value, (finalValue) => {
          for (const id of Object.keys(toRaw(typeIndex)[slotOf(at.node)]?.[key] ?? {})) removeRecord(resourceKey(at.node, id));
          fileEntries(at.node, key, finalValue);
        });
        return true;
      },
    });
  }

  const ownTypes = typesView(OWN_SLOT, () => OWN_NODE, true);
  const nodeViews = new Map<string, Record<string, unknown>>();
  /** `store.resources['GALAXY/acme.crm']`: the view of the mesh node an address names. */
  function nodeTypes(address: string): Record<string, unknown> {
    let view = nodeViews.get(address);
    if (!view) nodeViews.set(address, view = typesView(address, () => nodeOfAddress(address), false));
    return view;
  }

  const EMPTY_TYPE = Object.freeze({});
  const EMPTY_VIEW: Record<string, unknown> = new Proxy({}, { get: () => EMPTY_TYPE, set: () => true });
  const loggedTargets = new Set<string>();
  /**
   * `store.at(target)`: the view `store.resources[address]` holds, for what `client.at` takes.
   * The target is resolved at each read, inside whatever effect is reading, so the view is empty
   * until the page's scope is known and fills when it is. A target `at` cannot read, or a tier
   * the scope lacks, is an empty view: there is no call to reject through, so the
   * `InvalidArgumentError` such a call rejects with is logged once.
   */
  function storeAt(target: MeshNodeTarget): Record<string, unknown> {
    const view = (): Record<string, unknown> => {
      // Read first, so the effect reading the view runs again when the page's address arrives.
      const own = ownAddress.value;
      let address: MeshNodeAddress | undefined;
      try {
        address = client.resolveAddress(target);
      } catch (error) {
        const name = typeof target === 'string' ? target : JSON.stringify(target);
        if (!loggedTargets.has(name)) {
          loggedTargets.add(name);
          log.warn('store.at names a mesh node this page cannot reach, so its view is empty', { target, error });
        }
        return EMPTY_VIEW;
      }
      if (!own || !address) return EMPTY_VIEW;
      return address.bindingName === own.bindingName && address.instanceName === own.instanceName ? ownTypes : nodeTypes(slotOf(address));
    };
    return new Proxy({}, {
      get: (_t, key) => (typeof key !== 'string' || key.startsWith('__v_') ? undefined : view()[key]),
      has: (_t, key) => key in view(),
      ownKeys: () => Reflect.ownKeys(view()),
      getOwnPropertyDescriptor: (_t, key) => (key in view() ? EMPTY_DESCRIPTOR : undefined),
      // A write goes to the view it names, which refuses a platform type's as `store.resources` does.
      set: (_t, key, value) => Reflect.set(view(), key, value),
      deleteProperty: (_t, key) => Reflect.deleteProperty(view(), key),
    });
  }

  const store = wrap(root, []);

  /** A path as the one string a middleware receives. A segment that holds a dot is quoted as
   *  lodash's `toPath` reads it, `resources["GALAXY/acme.crm"]._OrgNode`, so an address or a
   *  resource id that holds one comes back whole. */
  function pathString(path: string[]): string {
    let out = '';
    for (let i = 0; i < path.length; i++) {
      const segment = path[i];
      if (segment === '' || /[.[\]"'\\]/.test(segment)) out += `["${segment.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`;
      else out += i === 0 ? segment : `.${segment}`;
    }
    return out;
  }

  // Internal write that walks via the outer Proxy so context flows through
  // middleware checks (middleware reads context.source and skips
  // remote/rollback/computed). When intermediate levels are missing, build the
  // whole nested object bottom-up and assign in a single write so Vue fires
  // triggers ONCE, not once per level.
  function internalDeepWrite(path: string[], value: unknown, from: any = store): void {
    if (path.length === 0) return;
    let cursor: any = from;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      const next = cursor[key];
      if (next === null || typeof next !== 'object') {
        // Build the missing subtree all at once: { rest.0: { rest.1: ... { last: value } } }
        let nested: any = value;
        for (let j = path.length - 1; j > i; j--) {
          nested = { [path[j]]: nested };
        }
        cursor[key] = nested;
        return;
      }
      cursor = next;
    }
    cursor[path[path.length - 1]] = value;
  }

  /**
   * Write `value` at `sub` beneath one entry, or the entry itself with no `sub`. The record is
   * filed once, under the one key, with the type a snapshot stamps (`stampedType`) or, until one
   * arrives, the type the caller named. A record that exists is never filed again or moved; its
   * type follows the first snapshot that says otherwise.
   */
  function writeEntry(namedType: string, at: ResourceKey, sub: string[], value: unknown, stampedType?: string): void {
    const filed = toRaw(bucket)[at.key];
    const typeName = stampedType ?? filed?.typeName ?? namedType;
    const slot = slotOf(at.node);
    if (filed && filed.typeName !== typeName) {
      delete typeIndex[slot]?.[filed.typeName]?.[at.resourceId];
      bucket[at.key].typeName = typeName;
      indexAdd(slot, typeName, at.resourceId);
    }
    const path = entryPath(at.node, typeName, at.resourceId);
    const current = filed?.entry;
    if (sub.length === 0 || current === null || typeof current !== 'object') {
      let nested = value;
      for (let j = sub.length - 1; j >= 0; j--) nested = { [sub[j]]: nested };
      writeThrough(path, filed ? bucket[at.key].entry : undefined, nested, (finalValue) => {
        if (filed) { bucket[at.key].entry = finalValue; return; }
        bucket[at.key] = { ...(at.node ? { node: at.node } : {}), resourceId: at.resourceId, typeName, entry: finalValue };
        indexAdd(slot, typeName, at.resourceId);
      });
      return;
    }
    internalDeepWrite(sub, value, wrap(bucket[at.key].entry, path));
  }

  /** File `{ [type]: { [id]: entry } }` as the page's own entries, or one type's `{ [id]: entry }` at a mesh node. */
  function fileEntries(node: MeshNodeAddress | undefined, typeName: string, entries: unknown): void {
    if (entries === null || typeof entries !== 'object') return;
    for (const [id, entry] of Object.entries(entries)) writeEntry(typeName, resourceKeyOf(node, id), [], entry);
  }
  function replaceOwnEntries(byType: unknown): void {
    writeThrough(['resources'], ownTypes, byType, (finalValue) => {
      for (const [key, record] of Object.entries(toRaw(bucket))) if (!record.node) removeRecord(key);
      if (finalValue === null || typeof finalValue !== 'object') return;
      for (const [typeName, entries] of Object.entries(finalValue)) fileEntries(undefined, typeName, entries);
    });
  }
  // What a page was built with: filed as it is, with nothing sent.
  if (userInitial.resources !== undefined) withContext({ source: 'computed' }, () => replaceOwnEntries(userInitial.resources));

  // ─── Built-in synced-state middleware ────────────────────────────────────
  // flush-on-blur (pinned debounce trigger (d), §5.3.7): maps a focused editable
  // element → the resource its v-model writes target, so a `focusout` can flush
  // THAT resource's pending debounced write immediately (without waiting for the
  // quiet window). Populated in the synced-state middleware from
  // `document.activeElement` at write time — the input driving a v-model write IS
  // the active element. WeakMap: entries clear when the element is GC'd.
  const boundEditTargets = new WeakMap<EventTarget, { rt: string; rid: string; node?: MeshNodeAddress }>();

  /**
   * What a local write to a platform type's entries is refused with, through any view. A type whose
   * entry in `PLATFORM_RESOURCE_TYPES` lists `update` takes a write beneath an entry's value and
   * nothing else. Every other type takes none. The message names the call that does what the entry
   * allows.
   */
  function platformTypeRefusal(name: string): InvalidArgumentError {
    const entry = platformTypeEntry(name);
    const ops = entry?.clientTransaction ?? [];
    const others = ops.filter((op) => op !== 'update').join(', ');
    if (ops.includes('update')) {
      return new InvalidArgumentError(`store.resources.${name} takes only a write beneath an entry's value, which the page `
        + `sends as an update: ${others
          ? `a page sends every other change (${others}) through client.resources.transaction`
          : 'no page deletes an entry of it or assigns one whole'}`);
    }
    const instead = others ? `a page changes one only by ${others}, through client.resources.transaction`
      : entry?.instead ?? 'no page writes one';
    return new InvalidArgumentError(`store.resources.${name} is read-only: ${instead}`);
  }

  /** What an assignment to another mesh node's whole view is refused with: it holds that node's platform types. */
  function addressViewRefusal(key: string): InvalidArgumentError {
    return new InvalidArgumentError(`store.resources['${key}'] holds another mesh node's platform types and is never assigned `
      + `whole: write beneath one of its entries' values`);
  }

  // Routes a local write under an entry's `value`, through any view, to the client's debounce
  // queue at that view's mesh node. Optimistic apply: the write lands immediately (`writeThrough`
  // applies it AFTER this); debounce gates only the submission; rollback on terminal failure
  // restores the baseline.
  function syncedState(path: string[], fullPath: string): void {
    if (currentContext.source !== 'local' || path[0] !== 'resources') return;
    // `resources.<type>.<id>…` is the page's own, `resources.<address>.<type>.<id>…` another mesh node's.
    const addressed = path[1]?.includes('/') ?? false;
    const [rt, rid, field] = path.slice(addressed ? 2 : 1);
    // A page writes a platform type only as its entry in `PLATFORM_RESOURCE_TYPES` allows. The
    // tree's nodes change through `client.orgTree` and an invite's status through
    // `client.resources.invite`, so their entries list no op. `_About`'s lists `update`, so a write
    // beneath an entry's value passes and is sent as one. The throw stops any other write before it
    // lands in the store, through any view and at any depth, the type's whole map included, so
    // nothing is shown and nothing is sent.
    if (rt?.startsWith('_') && !(rid !== undefined && field === 'value' && clientMayTransact(rt, 'update'))) {
      throw platformTypeRefusal(rt);
    }
    if (rid === undefined) return;
    const node = addressed ? nodeOfAddress(path[1])?.node : undefined;
    if (field !== 'value') return;
    const entry = toRaw(bucket)[resourceKey(node, rid)]?.entry as { value?: unknown; meta?: { validFrom?: string }; readError?: Error } | null | undefined;
    const validFrom = entry?.meta?.validFrom;
    if (!validFrom) {
      // No version to submit against, so no transaction: the resource was never subscribed,
      // or this subscriber cannot read it (`readError`). The `v-if` guard pattern is supposed to
      // prevent this; an unguarded `v-model` would otherwise be invisibly broken in production, so
      // surface it to the developer.
      if (entry?.readError) {
        log.warn('synced-state write dropped: this subscriber cannot read the resource', { rt, rid, path: fullPath, error: entry.readError });
      } else {
        log.warn('synced-state write dropped: no meta.validFrom (resource not subscribed)', { rt, rid, path: fullPath });
      }
      return;
    }
    // Remember which input is driving this edit so its blur can flush precisely.
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active) boundEditTargets.set(active, { rt, rid, node });
    // First-divergence base capture: the queue uses this only when
    // the resource has no baseline yet — the value the store held BEFORE this
    // optimistic write lands (`writeThrough` applies it after us).
    const liveValue = entry?.value;
    const preWriteFullValue =
      liveValue === undefined ? undefined : structuredClone(toRaw(liveValue));
    (node ? client.at(node) : client).resources.write(rt, rid, { preWriteValue: preWriteFullValue });
  }

  // ─── Store adapter: the engine writes optimistic-state effects through this ─
  // NebulaClient instantiates the conflict-outcome engine; we inject this
  // A copy of `v` with every store value in it replaced by its raw form. Reading through the store
  // hands back a proxy at each level, so `{ ...list, title }` is a plain object holding proxies,
  // and `structuredClone` refuses a proxy. A store value's raw form holds no proxy beneath it, so
  // the walk stops there; only the plain objects, arrays, Maps and Sets the page built are copied.
  function detachFromStore(v: unknown, seen: Map<object, unknown>): unknown {
    if (v === null || typeof v !== 'object') return v;
    const raw = toRaw(v);
    if (raw !== v) return raw;
    if (seen.has(v)) return seen.get(v);
    if (Array.isArray(v)) {
      const out: unknown[] = new Array(v.length);
      seen.set(v, out);
      for (let i = 0; i < v.length; i++) if (i in v) out[i] = detachFromStore(v[i], seen);
      return out;
    }
    if (v instanceof Map) {
      const out = new Map<unknown, unknown>();
      seen.set(v, out);
      for (const [k, x] of v) out.set(detachFromStore(k, seen), detachFromStore(x, seen));
      return out;
    }
    if (v instanceof Set) {
      const out = new Set<unknown>();
      seen.set(v, out);
      for (const x of v) out.add(detachFromStore(x, seen));
      return out;
    }
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return v;
    const out: Record<string, unknown> = proto === null ? Object.create(null) : {};
    seen.set(v, out);
    for (const [k, x] of Object.entries(v)) out[k] = detachFromStore(x, seen);
    return out;
  }

  // Vue-reactive adapter so commits/rollbacks/use-server/fanout land in the
  // store. All writes use a non-'local' context so the synced-state middleware
  // skips them (no resubmission loop). `readResource` returns toRaw'd values so
  // the engine's default `structuredClone` clone works on the Proxy-free raw
  // tree (NebulaClient stays vue-free and passes no custom clone).
  const entryOf = (at: ResourceKey) => toRaw(bucket)[at.key]?.entry as { value?: unknown; meta?: { validFrom?: string }; readError?: Error; writeError?: Error } | null | undefined;
  // What the Client hands the store: every mesh node's entries, each under the one key.
  const adapter: NebulaStoreAdapter = {
    readResource(_rt, at) {
      const entry = entryOf(at);
      const value = entry?.value;
      return {
        value: value !== null && typeof value === 'object' ? toRaw(value) : value,
        validFrom: entry?.meta?.validFrom,
      };
    },
    // The snapshot is copied in: `applyCommit` and `applyOptimistic` write `validFrom` into the
    // store's `meta` in place, and an edit writes into its `value` in place. The snapshot handed here
    // is also the one a subscriber's `.snapshot` resolved with and the one the engine keeps to put
    // back, so neither may change under them. Its `meta.typeName` is the type the entry is filed as.
    applyServer(rt, at, snapshot) {
      const copy = structuredClone(snapshot);
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, ['value'], copy.value, copy.meta?.typeName);
        writeEntry(rt, at, ['meta'], copy.meta);
      });
    },
    applyFanout(rt, at, snapshot) {
      const copy = structuredClone(snapshot);
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, ['value'], copy.value, copy.meta?.typeName);
        writeEntry(rt, at, ['meta'], copy.meta);
      });
    },
    applyCommit(rt, at, validFrom) {
      // A write to the entry committed, by any path, so an earlier refusal no longer stands.
      const refused = entryOf(at)?.writeError !== undefined;
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, ['meta', 'validFrom'], validFrom);
        if (refused) writeEntry(rt, at, ['writeError'], undefined);
      });
    },
    applyAbsent(rt, at) {
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, [], null);
      });
    },
    applyError(rt, at, error) {
      // Written only when it changes, so a stream of readable pushes writes nothing here. An Error
      // drops `value` and `meta`: the entry keeps nothing its person cannot read, and with no
      // `meta.validFrom` the synced-state middleware drops any write to it.
      const entry = entryOf(at);
      if (!error && entry?.readError === undefined) return;
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, ['readError'], error);
        if (!error) return;
        if (entry?.value !== undefined) writeEntry(rt, at, ['value'], undefined);
        if (entry?.meta !== undefined) writeEntry(rt, at, ['meta'], undefined);
      });
    },
    rollbackTo(rt, at, value) {
      withContext({ source: 'rollback' }, () => {
        writeEntry(rt, at, ['value'], value);
      });
    },
    applyResolvedValue(rt, at, value) {
      // `use-this`: a fresh optimistic paint of the merged verdict value. Marked
      // 'remote' so it doesn't re-enqueue — the engine drives its re-submission.
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, ['value'], value);
      });
    },
    applyOptimistic(rt, at, value, validFrom, created) {
      // Explicit transactionOps create/update paint (value + baseline version).
      withContext({ source: 'remote' }, () => {
        writeEntry(rt, at, ['value'], value, created?.typeName);
        writeEntry(rt, at, ['meta', 'validFrom'], validFrom);
        // A create names its node and type, and no push follows to the client that made it, so
        // they are written here. Without them `meta.nodeId` is missing on exactly the resources
        // a page creates, which is where it reads it to attach or share beside them.
        if (created) {
          writeEntry(rt, at, ['meta', 'nodeId'], created.nodeId);
          writeEntry(rt, at, ['meta', 'typeName'], created.typeName);
        }
      });
    },
    detach(value) {
      return detachFromStore(value, new Map());
    },
    onWriteRefused(rt, at, error, end) {
      withContext({ source: 'remote' }, () => writeEntry(rt, at, ['writeError'], error));
      // A stop's Error ends every write the Client was keeping, so the stop adds the one toast
      // (`writeStoppedWith`), and a stop the page asked for adds none.
      if (STOP_ERRORS.has(error.name)) return;
      addPlatformToast(store, refusedWriteToast(error, end));
    },
    // A drop cuts off the batch running, and its writes stay held, though the store shows them. The
    // count reaching the third cut-off in a row adds the toast, so one the person cleared comes back
    // only after the count was below it again. The hold's end sends or refuses the writes, and the
    // count back at zero takes the toast away.
    onBatchesCutOff(count) {
      const before = store.lmz.connection.batchesCutOff;
      withContext({ source: 'remote' }, () => internalDeepWrite(['lmz', 'connection', 'batchesCutOff'], count));
      if (before < BATCHES_CUT_OFF_NOTICE && count >= BATCHES_CUT_OFF_NOTICE) addPlatformToast(store, { ...CUT_OFF_TOAST });
      if (count === 0) removePlatformToast(store, CUT_OFF_TOAST);
    },
    onHandle: releaseWithScope,
  };
  client.bindStore(adapter);

  // ─── Connection-state surfacing ──────────────────────────────────────────
  // Mirror the client's connection state into store.lmz.connection.* (the
  // engine's connection gate is wired inside NebulaClient — NOT here).
  function writeConnectionState(state: string): void {
    withContext({ source: 'remote' }, () => {
      internalDeepWrite(['lmz', 'connection', 'state'], state);
      internalDeepWrite(['lmz', 'connection', 'connected'], state === 'connected');
      if (state === 'connected') {
        internalDeepWrite(['lmz', 'connection', 'lastConnectedAt'], Date.now());
      }
      // A Client connecting again after a stop runs, so the stop's Error goes. A stop sets the
      // state to `disconnected` before `writeStoppedWith` writes it.
      if (state !== 'disconnected') delete (store as { lmz: { connection: { stoppedWith?: Error } } }).lmz.connection.stoppedWith;
    });
    // The page's binding arrives with its first accepted connection, and its scope came with the
    // token that connection needed, so its own address is known from here on.
    if (!ownAddress.value) ownAddress.value = client.resolveAddress();
  }
  // Replay current state at creation, then observe transitions — so factory /
  // connect ordering is irrelevant.
  writeConnectionState(client.connectionState);
  client.onConnectionStateChange(writeConnectionState);

  function writeStoppedWith(error: Error): void {
    withContext({ source: 'remote' }, () => internalDeepWrite(['lmz', 'connection', 'stoppedWith'], error));
    // A login page or a deleted-app page replaces this one, so only falling out of step adds a toast.
    if (error.name === 'OutOfSyncError') addPlatformToast(store, { message: OUT_OF_SYNC_TOAST, color: 'error', reload: true });
  }

  // ─── The org tree ─────────────────────────────────────────────────────────
  // A page holds the tree as one live query of `_OrgNode`, opened here, so its nodes sit at
  // `store.resources._OrgNode` like any list's and a tree change is a patch. Its `ready` rejects
  // with the page's lists', on a stale version, which the Client's stale decision handles.
  // The source answers `undefined` until the tree's query has read, so `permissionAt` waits rather
  // than answering `null` for a node a page that has not read the tree yet cannot see. A first read
  // that was refused, a timeout say, is asked again by the next read of the source, so a page that
  // asks for a permission is never left waiting on a read nobody repeats.
  const treeHeld = shallowRef(false);
  let treeOpening = false;
  const holdTree = (): void => {
    if (treeHeld.value || treeOpening) return;
    treeOpening = true;
    client.orgTree.open().then(
      () => { treeHeld.value = true; },
      () => { /* handled where every query's refusal is */ },
    ).finally(() => { treeOpening = false; });
  };
  holdTree();
  client.setTreeSource(() => {
    holdTree();
    return treeHeld.value ? (store as { resources?: Record<string, unknown> }).resources?._OrgNode as never : undefined;
  });

  // ─── Profile surfacing ────────────────────────────────────────────────────
  // Mirror each pushed global-Profile snapshot into store.lmz.profiles[profileId].value/meta — the
  // DEDICATED profile channel (never a batch's resource updates, so a dev-user `Profile` type can't collide).
  // Reads of store.lmz.profiles[id] auto-subscribe via `subscribeProfile`, from the root proxy's `get`;
  // this is the write-back. The synced-state middleware acts only under `resources`, so it never sees `lmz.*`.
  client.onProfileUpdate((profileId, snapshot) => {
    withContext({ source: 'remote' }, () => {
      internalDeepWrite(['lmz', 'profiles', profileId, 'value'], snapshot.value);
      internalDeepWrite(['lmz', 'profiles', profileId, 'meta'], snapshot.meta);
    });
  });

  // ─── Public API ──────────────────────────────────────────────────────────
  function use(mw: Middleware): () => void {
    middlewares.push(mw);
    return () => {
      const i = middlewares.indexOf(mw);
      if (i >= 0) middlewares.splice(i, 1);
    };
  }

  function flush(rt?: string, rid?: string): void {
    client.flush(rt, rid);
  }

  // flush-on-blur: a delegated `focusout` listener flushes the pending debounced
  // write of whichever resource the blurred input was editing (mapping from the
  // synced-state middleware). `focusout` bubbles, so one document-level listener
  // covers every bound input; the per-factory WeakMap means concurrent factories
  // only flush their own resources. Guarded for headless/no-DOM (Node tests).
  const onFocusOut = (e: Event): void => {
    const target = e.target as EventTarget | null;
    if (!target) return;
    const bound = boundEditTargets.get(target);
    if (bound) (bound.node ? client.at(bound.node) : client).flush(bound.rt, bound.rid);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('focusout', onFocusOut);
  }

  async function dispose(): Promise<void> {
    if (typeof document !== 'undefined') {
      document.removeEventListener('focusout', onFocusOut);
    }
    for (const t of pendingUnsubscribes.values()) clearTimeout(t);
    pendingUnsubscribes.clear();
    refcount.clear();
    askedUnder.clear();
    componentHandles.clear(); // server subscriptions release via client.dispose's WS disconnect
    // Flush pending writes; resolves once open submissions settle, then the WS
    // disconnects (client.dispose). Nothing submits after this resolves.
    await client.dispose();
  }

  return { store, use, flush, dispose, writeStoppedWith };
}

// Re-export for tests that drive synthetic scopes / computeds.
export { effectScope, vueComputed as computed };

/** A class {@link createNebulaClient} can build: `NebulaClient`, or a subclass taking its own config. */
export type NebulaClientClass = new (config: any) => NebulaClient;

/** The config a {@link NebulaClientClass} is constructed with. */
type ConfigOf<K extends NebulaClientClass> = K extends new (config: infer C) => NebulaClient ? C : never;

/**
 * Configuration for {@link createNebulaClient}. `platformOrigin`, `parentOrigin`, `baseUrl` and
 * `onShouldRefreshUI` come from the page, and all the inherited `NebulaClient` fields (`fetch`,
 * `sessionStorage`, `onLoginRequired`, `onConnectionStateChange`, …) stay available as escape
 * hatches for admin/scripting/tests. api-reference § createNebulaClient is the contract.
 *
 * No scope is configured: the client takes its scope from its first token's `aud`, which the
 * platform host's refresh reads from this page's host. A subclass's config is named by the class:
 * `CreateNebulaClientConfig<StudioClientConfig>`.
 */
export type CreateNebulaClientConfig<TConfig extends NebulaClientConfig = NebulaClientConfig> =
  Omit<TConfig, 'platformOrigin' | 'parentOrigin' | 'onShouldRefreshUI'> & {
    /** Defaults to the platform host of the deployment the page's `lumenize-origin` meta names, at
     *  the page's own port. */
    platformOrigin?: string;
    /** Defaults, in a frame only, to the `parentOrigin` the serving layer put in `nebula-scope`. */
    parentOrigin?: string;
    /** Called when the page is on an old build, at most once from one version to another in a tab: the host named
     *  another ontology version (`OntologyStaleInfo`), or Studio, framing this page, named another
     *  build (`BuildStaleInfo`). `undefined`/`null` → the default `window.location.reload()`;
     *  pass an explicit `() => {}` to opt out. */
    onShouldRefreshUI?: ((info: OntologyStaleInfo | BuildStaleInfo) => void) | null;
    /** Grace before auto-unsubscribe after the binding refcount hits zero (default 2000ms). */
    unsubscribeGraceMs?: number;
  };

/**
 * What {@link createNebulaClient} returns. `store` is the Vue-reactive,
 * path-aware Proxy; `client` exposes the NebulaClient surface; `ready` resolves
 * after the first successful connection (claims populated) and rejects with a
 * `LoginRequiredError` on terminal auth failure (api-reference § createNebulaClient).
 */
export interface FactoryResult<C extends NebulaClient = NebulaClient> {
  client: C;
  store: NebulaStore;
  ready: Promise<void>;
  use(middleware: Middleware): () => void;
  flush(resourceType?: string, resourceId?: string): void;
  dispose(): Promise<void>;
}

/**
 * Default `onShouldRefreshUI`: a full reload at the page's own URL, which fetches the build `.dev`
 * serves. Each caller guards it to once from one version to another in a tab, so it needs no guard
 * of its own.
 */
function defaultOnShouldRefreshUI(_info: OntologyStaleInfo | BuildStaleInfo): void {
  if (typeof window !== 'undefined') window.location.reload();
}

/** The `nebula-scope` meta the serving layer put in a built app, or nothing where it put none. */
function scopeMeta(): Record<string, unknown> {
  if (typeof document === 'undefined') return {};
  const content = document.querySelector('meta[name="nebula-scope"]')?.getAttribute('content');
  if (!content) return {};
  try {
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** A string field of the `nebula-scope` meta, if any. */
function scopeMetaField(field: 'parentOrigin' | 'buildVersion' | 'personaMailDomain'): string | undefined {
  const value = scopeMeta()[field];
  return typeof value === 'string' ? value : undefined;
}

function inFrame(): boolean {
  return typeof window !== 'undefined' && window.top !== window.self;
}

/**
 * Pure config resolution (auto-detect + defaults), split out so it's unit-testable without opening
 * a connection. Throws when no platform origin is configured and the page names no deployment.
 *
 * ⚠️ **A missing `ontologyVersion` is NOT an error here.** An app no build has landed an ontology
 * for has no version to pin, and it is still an app — it connects, authenticates and renders. The
 * client rejects a call on a type of the app's with `InvalidArgumentError` instead, which is the
 * difference between a counter app that works and a blank page. Requiring it here is what blanked
 * a freshly generated Studio preview until 2026-09-25: the serving layer injects the version the
 * page was built against, and before a build lands an ontology there is none. Such a client still
 * holds its tree, whose nodes are a platform type and need no version.
 */
export function resolveNebulaClientConfig(config: CreateNebulaClientConfig): {
  baseUrl?: string;
  platformOrigin: string;
  parentOrigin?: string;
  /** In a frame only: the build this page was served, from its `nebula-scope` meta. */
  buildVersion?: string;
  /** Whether the serving layer said this is a dev Star's page, the one kind Studio may ask to run code. */
  dev: boolean;
  /** Where this deployment's personas receive mail, which only a dev Star's page is told. */
  personaMailDomain?: string;
  ontologyVersion?: string;
  onShouldRefreshUI: (info: OntologyStaleInfo | BuildStaleInfo) => void;
} {
  const pageOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const deployment = deploymentOriginOfPage();
  const platformOrigin = config.platformOrigin
    ?? (deployment && pageOrigin ? platformOriginOf(deployment, pageOrigin) : undefined);
  if (platformOrigin === undefined) {
    throw new InvalidArgumentError(
      'createNebulaClient: no `platformOrigin`, and the page names no deployment ' +
        '(`<meta name="lumenize-origin">`, which every Lumenize page carries). Pass `platformOrigin` ' +
        'outside a served page.',
    );
  }
  const baseUrl = config.baseUrl ?? pageOrigin;
  const parentOrigin = config.parentOrigin ?? (inFrame() ? scopeMetaField('parentOrigin') : undefined);
  const buildVersion = inFrame() ? scopeMetaField('buildVersion') : undefined;
  // `?? ` coalesces both `undefined` and `null` to the default reload (by design —
  // there is no "disable" sentinel; opt out with an explicit `() => {}`).
  const onShouldRefreshUI = config.onShouldRefreshUI ?? defaultOnShouldRefreshUI;
  return {
    baseUrl, platformOrigin, parentOrigin, buildVersion,
    dev: scopeMeta().dev === true,
    personaMailDomain: config.personaMailDomain ?? scopeMetaField('personaMailDomain'),
    ontologyVersion: config.ontologyVersion, onShouldRefreshUI,
  };
}

/**
 * What a page does when no session covers it, unless the app supplies `onLoginRequired`. A top-level
 * page goes to the platform host's login with `return_to` naming itself, fragment included, so the
 * login brings the person back here. A framed page — the dev tab inside Studio — posts once to its
 * parent at the origin the serving layer named, and stays where it is: the parent's session is the
 * one that ended, and it decides. A frame with no named parent posts nothing.
 */
export function defaultOnLoginRequired(platformOrigin: string, parentOrigin: string | undefined): () => void {
  let posted = false;
  return () => {
    if (typeof window === 'undefined') return;
    if (inFrame()) {
      if (parentOrigin && !posted) {
        posted = true;
        window.parent.postMessage({ type: 'lumenize:login-required' }, parentOrigin);
      }
      return;
    }
    const login = new URL(`${platformOrigin}/auth/login`);
    login.searchParams.set('return_to', window.location.href);
    window.location.assign(login.href);
  };
}

/** The page's `sessionStorage`, or nothing where reading it throws, as a sandboxed frame's does. */
function pageSessionStorage(): Storage | undefined {
  try { return (globalThis as { sessionStorage?: Storage }).sessionStorage; } catch { return undefined; }
}

/** The `sessionStorage` key the build guard writes (`ReloadGuard`). */
const BUILD_REFRESHED_FOR_KEY = 'lmz.build-reloaded-for';

/**
 * How a page framed in Studio answers Studio's `lumenize:reload` requests (ADR-024's build
 * version). It posts `{ type: 'lumenize:loaded', build }` to its parent at once, so Studio learns a
 * client is there, then echoes each request's `id` with the build it runs before acting on it as
 * {@link decideReloadRequest} says: stay, hand the app's `onShouldRefreshUI` a `BuildStaleInfo`
 * once from one build to another in the tab, or, for a request naming no build, reload. It obeys only a message
 * from `window.parent` at `parentOrigin`, as Studio reads only its own frame. Returns the
 * listener's removal.
 */
export function answerReloadRequests(opts: {
  parentOrigin: string;
  buildVersion: string | undefined;
  onShouldRefreshUI: (info: OntologyStaleInfo | BuildStaleInfo) => void;
  sessionStorage: Storage | undefined;
}): () => void {
  const { parentOrigin, buildVersion, onShouldRefreshUI, sessionStorage } = opts;
  const loaded = (id?: unknown) => window.parent.postMessage(
    { type: 'lumenize:loaded', ...(id !== undefined ? { id } : {}), build: buildVersion }, parentOrigin);
  const listener = (e: MessageEvent) => {
    if (e.source !== window.parent || e.origin !== parentOrigin) return;
    const data = e.data as { type?: unknown; id?: unknown; build?: unknown } | null;
    if (data?.type !== 'lumenize:reload') return;
    loaded(data.id);
    const requested = typeof data.build === 'string' ? data.build : undefined;
    const guard = readReloadGuard(sessionStorage, BUILD_REFRESHED_FOR_KEY);
    const action = decideReloadRequest({ requested, own: buildVersion, guard });
    if (action === 'reload') {
      window.location.reload();
    } else if (action === 'refresh') {
      writeReloadGuard(sessionStorage, BUILD_REFRESHED_FOR_KEY, guardFor(requested!, buildVersion));
      try {
        onShouldRefreshUI({ reason: 'build-stale', clientVersion: buildVersion ?? '', currentVersion: requested! });
      } catch (err) {
        log.warn('onShouldRefreshUI callback threw', { error: err });
      }
    }
  };
  window.addEventListener('message', listener);
  loaded();
  return () => window.removeEventListener('message', listener);
}

/**
 * What a run in a framed page answers: the code's value, whole, or the error it threw. The page
 * posts the value in the codec's encoding and Studio decodes it, so this is what a reader holds.
 */
export type RunAnswer = { ok: true; value: unknown } | { ok: false; error: string };

/** How long a run waits, once the client is connected, for the org tree to reach the store. */
export const TREE_WAIT_MS = 5_000;

/**
 * How a dev Star's page, framed in Studio, runs code Studio hands it: Studio posts
 * `{ type: 'lumenize:run', id, code }`, the page runs `code` as the body of an async function with
 * the app's own `client` and `store` in scope, and the page's log as `log` (`page-log.ts`), and posts back `{ type: 'lumenize:ran', id, … }`:
 * `ok: true` with the value `encoded`, or `ok: false` with the `error`. Studio reads it as a
 * {@link RunAnswer}. It is how Studio's agent does work as the page's member: building a
 * cast from a person's own tab, or making what a persona would make from that persona's.
 *
 * ⚠️ **It runs arbitrary code with the page's session, so where it listens is the whole of its
 * safety.** The caller starts it only on a page the serving layer marked as a dev Star's, in a
 * frame; and it obeys only a message from `window.parent` at `parentOrigin`, the galaxy's Studio,
 * which is the one origin `frame-ancestors` lets frame the page. A tenant Star's page never has it.
 * Nothing asks the person: the code can do what they can do on this page, in a Star whose data can
 * be wiped, and its record names them (`docs/vision/_ai-security.md`).
 *
 * The code waits for the client's `ready` first, so it runs connected. A page that never connects,
 * for want of a session, answers `noSession: true` beside the reason and runs nothing, which tells
 * Studio to load it again later: a persona's page is like that until its invite is accepted. It
 * then waits for the tree's query to be ready, up to {@link TREE_WAIT_MS}, since code looks a
 * node up in the store and the tree arrives a moment after the connection. A client holding no
 * tree query, or one whose query is never ready, runs the code after that bound with no tree.
 *
 * The code's value goes back whole, in the encoding of `@lumenize/structured-clone` (ADR-002): a
 * `Map`, a `Date` or a cycle arrives in Studio as itself. It is encoded here because a store value
 * is a Vue proxy, which the browser will not copy across windows, and the codec reads through one.
 * A value the codec cannot hold, a symbol say, comes back as an error that says so. Returns the
 * listener's removal.
 */
export function answerRunRequests(opts: {
  parentOrigin: string;
  client: unknown;
  store: unknown;
  ready: Promise<void>;
  /** The page's log entries as they stand when the code runs. Absent, the code's `log` is empty. */
  log?: () => unknown[];
}): () => void {
  const { parentOrigin, client, store, ready } = opts;
  const AsyncFunction = Object.getPrototypeOf(async function () { /* its constructor is all that is wanted */ }).constructor as
    new (...args: string[]) => (...args: unknown[]) => Promise<unknown>;
  const describe = (err: unknown) => err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const treeArrived = async (): Promise<void> => {
    let bound: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => { bound = setTimeout(resolve, TREE_WAIT_MS); });
    const tree = (client as { orgTree?: { open?: () => Promise<void> | undefined } } | null)?.orgTree?.open?.();
    try {
      await Promise.race([waited, ...(tree ? [tree.catch(() => waited)] : [])]);
    } finally {
      clearTimeout(bound);
    }
  };
  const listener = (e: MessageEvent) => {
    if (e.source !== window.parent || e.origin !== parentOrigin) return;
    const data = e.data as { type?: unknown; id?: unknown; code?: unknown } | null;
    if (data?.type !== 'lumenize:run' || typeof data.code !== 'string') return;
    const { id, code } = data;
    const answer = (body: { ok: true; encoded: unknown } | { ok: false; error: string; noSession?: true }) =>
      window.parent.postMessage({ type: 'lumenize:ran', id, ...body }, parentOrigin);
    void (async () => {
      try {
        await ready;
      } catch (err) {
        answer({ ok: false, noSession: true, error: describe(err) });
        return;
      }
      await treeArrived();
      let value: unknown;
      try {
        value = await new AsyncFunction('client', 'store', 'log', code)(client, store, opts.log?.() ?? []);
      } catch (err) {
        answer({ ok: false, error: describe(err) });
        return;
      }
      try {
        answer({ ok: true, encoded: preprocess(value) });
      } catch (err) {
        answer({ ok: false, error: `the code ran, and its value could not be sent back (${describe(err)}). Return data without it` });
      }
    })();
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

/** The slug of the persona whose host this page is on, `gerry` on `gerry--dev.crm.acme.lumenize.dev`. */
function personaOfPage(): string | undefined {
  const deployment = deploymentOriginOfPage();
  if (!deployment || typeof location === 'undefined') return undefined;
  const target = parseHost(location.host, deployment);
  return target?.kind === 'persona' ? target.persona : undefined;
}

/**
 * What a page does when its scope is deleted, unless the app supplies `onHostDeleted`. A top-level
 * page goes to Home on the platform host, since the scope it showed is gone and its client has
 * stopped. A framed page — the dev tab inside Studio — stays where it is: its app was deleted, and
 * Studio, which is that app's page too, leaves.
 */
export function defaultOnHostDeleted(platformOrigin: string): () => void {
  return () => {
    if (typeof window === 'undefined' || inFrame()) return;
    window.location.assign(`${platformOrigin}/`);
  };
}

/** The Client each store {@link createNebulaClient} built reads through, for {@link clientOf}. */
const storeClients = new WeakMap<NebulaStore, NebulaClient>();

/**
 * The `NebulaClient` a store reads through, so a component handed only the store reaches the
 * Client's own calls: `FileImage` asks `clientOf(store).resources.files.url(...)`. Throws for a store
 * {@link createNebulaClient} did not build, which is a page wired by hand.
 */
export function clientOf(store: NebulaStore): NebulaClient {
  const client = storeClients.get(store);
  // Plain: every page's store comes from the factory, so only a page wired by hand gets here.
  if (!client) throw new Error('clientOf: this store was not made by createNebulaClient, so it has no Client to hand back');
  return client;
}

/**
 * Integration entry point — constructs a {@link NebulaClient} and wraps it in a
 * Vue-reactive store (via {@link createNebulaStore}) with optimistic writes,
 * debounced transactions, conflict resolution, and effect-scope-tied
 * auto-subscribe. Returns `{ client, store, ready, use, flush, dispose }`.
 *
 * `ready` resolves on the first `'connected'` transition (token refresh complete
 * → `client.claims` populated) and **rejects** with a `LoginRequiredError` on a
 * terminal `onLoginRequired` before that — the bootstrap top-level-awaits it. A
 * first connect whose refresh is refused rejects it as well as a session lost later.
 *
 * `Client` names the class to build, `NebulaClient` by default; the config and the returned
 * `client` are typed by it, so `createNebulaClient({ Client: StudioClient, … })`
 * returns a `StudioClient`.
 *
 * @see https://lumenize.com/docs/nebula/api-reference#createnebulaclient
 */
export function createNebulaClient<K extends NebulaClientClass = typeof NebulaClient>(
  config: CreateNebulaClientConfig<ConfigOf<K>> & { Client?: K },
): FactoryResult<InstanceType<K>> {
  const { Client = NebulaClient, ...clientConfig } = config as CreateNebulaClientConfig & { Client?: NebulaClientClass };
  const resolved = resolveNebulaClientConfig(clientConfig);

  // Pull the user's own connection/auth observers (if any) so we can chain ours
  // in front of them rather than shadowing them.
  const { onConnectionStateChange: userOnConnectionStateChange, onLoginRequired: userOnLoginRequired, onStopped: userOnStopped } = clientConfig;
  // The store exists only once the Client does, and no stop comes before the store is built: the
  // Client's first connect awaits its token.
  let writeStoppedWith: ((error: Error) => void) | undefined;

  let resolveReady!: () => void;
  let rejectReady!: (err: unknown) => void;
  const ready = new Promise<void>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });
  let readySettled = false;

  const onSessionMissing = userOnLoginRequired ?? defaultOnLoginRequired(resolved.platformOrigin, resolved.parentOrigin);

  // A framed page answers Studio before its Client exists, so its first `loaded` precedes any
  // `login-required` from this load whatever order the browser delivers the two in.
  const stopAnswering = inFrame() && resolved.parentOrigin
    ? answerReloadRequests({
      parentOrigin: resolved.parentOrigin,
      buildVersion: resolved.buildVersion,
      onShouldRefreshUI: resolved.onShouldRefreshUI,
      sessionStorage: clientConfig.sessionStorage ?? pageSessionStorage(),
    })
    : undefined;

  // A dev Star's page, framed by Studio, runs code Studio hands it (`answerRunRequests`), and
  // keeps its log for that code to return. The frame is asked for by name: a config may name a
  // parent origin on a page nobody frames. The log starts ahead of the Client, so it holds what
  // the Client logs as it connects.
  const runsStudioCode = inFrame() && !!resolved.parentOrigin && resolved.dev;
  const stopLog = runsStudioCode ? keepPageLog({ persona: personaOfPage() }) : undefined;

  const client = new Client({
    ...clientConfig,
    baseUrl: resolved.baseUrl,
    platformOrigin: resolved.platformOrigin,
    parentOrigin: resolved.parentOrigin,
    personaMailDomain: resolved.personaMailDomain,
    ontologyVersion: resolved.ontologyVersion,
    onShouldRefreshUI: resolved.onShouldRefreshUI,
    onHostDeleted: clientConfig.onHostDeleted ?? defaultOnHostDeleted(resolved.platformOrigin),
    onConnectionStateChange: (state) => {
      if (state === 'connected' && !readySettled) {
        readySettled = true;
        resolveReady();
      }
      userOnConnectionStateChange?.(state);
    },
    onLoginRequired: (err) => {
      // Terminal auth failure. Before `ready` resolves (a logged-out visitor on
      // first connect), reject it so the bootstrap can redirect rather than hang.
      if (!readySettled) {
        readySettled = true;
        rejectReady(err);
      }
      onSessionMissing(err);
    },
    // Every stop, whatever its reason, so a page reads why its Client stopped from the store.
    onStopped: (err) => {
      writeStoppedWith?.(err);
      userOnStopped?.(err);
    },
  }) as InstanceType<K>;

  const storeResult = createNebulaStore(client, { unsubscribeGraceMs: clientConfig.unsubscribeGraceMs });
  writeStoppedWith = storeResult.writeStoppedWith;
  storeClients.set(storeResult.store, client);

  const stopRunning = runsStudioCode
    ? answerRunRequests({ parentOrigin: resolved.parentOrigin!, client, store: storeResult.store, ready, log: pageLog })
    : undefined;

  return {
    client,
    store: storeResult.store,
    ready,
    use: storeResult.use,
    flush: storeResult.flush,
    dispose: async () => {
      stopAnswering?.();
      stopRunning?.();
      stopLog?.();
      await storeResult.dispose();
    },
  };
}
