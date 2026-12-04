/**
 * Factory: createNebulaStore(client, options) → { store, use, flush, dispose }
 *
 * The `store` is a path-aware Proxy that wraps a `@vue/reactivity` reactive
 * object. Custom behaviors layered on Vue's normal reactivity:
 *
 *   1. **Middleware in `set` trap.** Every write — at any depth — flows through
 *      a middleware chain before forwarding to the underlying reactive. The
 *      built-in synced-state middleware sees writes under
 *      `resources.<rt>.<rid>.value.*` with context.source === 'local' and
 *      enqueues a debounced transaction via `client.resources.write(...)`.
 *
 *   2. **Top-level deep-equal dedup.** If the write's `newValue` deep-equals
 *      the current value, the write is skipped entirely. Middleware never
 *      runs; no Vue trigger fires.
 *
 *   3. **effectScope-driven auto-subscribe.** When a read on
 *      `resources.<rt>.<rid>.*` happens inside an active effectScope, the
 *      factory refcounts the (rt, rid). 0→1 triggers `client.resources.subscribe`;
 *      scope-dispose → grace → 1→0 triggers `client.resources.unsubscribe`.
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
  effectScope,
  getCurrentScope,
  onScopeDispose,
  toRaw,
  computed as vueComputed,
  EffectScope,
} from '@vue/reactivity';
import * as vueReactivity from '@vue/reactivity';
import { getCurrentInstance } from '@vue/runtime-core';
import { debug } from '@lumenize/debug';
import { preprocess } from '@lumenize/structured-clone';
import { deepEquals } from './deep-equals';
import type { Middleware, NebulaStore, StoreClient, WriteContext } from './types';
import { NebulaClient } from '../nebula-client';
import { deploymentOriginOfPage, platformOriginOf, InvalidArgumentError } from '@lumenize/mesh/client';
import { isPermissionDeniedError } from '../errors';
import { resourceKey } from '../resource-key';
import type { NebulaStoreAdapter, ResourceSubscription, OntologyStaleInfo, BuildStaleInfo, NebulaClientConfig } from '../nebula-client';
import { decideReloadRequest } from './reload-request';
import { guardFor, readReloadGuard, writeReloadGuard } from '../reload-guard';

/** What the factory holds and disposes for a read: a resource's or a profile's subscription, whose
 *  `.snapshot` rejects when the subscribe fails. */
type HeldHandle = Disposable & { readonly snapshot: Promise<unknown> };
import type { Snapshot } from '../snapshots';

const log = debug('lumenize.nebula-frontend');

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
}

const DEFAULT_UNSUBSCRIBE_GRACE_MS = 2000;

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
  // first-paint reads aren't `undefined`). `ui`/`app` are app-owned conveniences
  // (not reserved) — pre-seeded so `store.ui.*` / `store.app.*` access works with
  // no init (api-reference § Reserved state paths).
  const seed: Record<string, any> = {
    resources: {},
    lmz: { connection: { state: 'disconnected', connected: false }, profiles: {} },
    ui: {},
    app: {},
  };
  const userInitial = options.initialState ?? {};
  for (const k of Object.keys(userInitial)) {
    seed[k] = userInitial[k];
  }
  const root = reactive(seed);
  // User middlewares only. The built-in synced-state middleware runs LAST, after
  // the user chain (see notifySyncedState call sites): a user abort (throw) must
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
  const scopeReads = new WeakMap<EffectScope, Set<string>>();
  const pendingUnsubscribes = new Map<string, ReturnType<typeof setTimeout>>();
  // One held subscription handle per component-bound key. The factory's component-scope refcount collapses
  // N reads to this single handle; disposing it (after grace) releases the factory's contribution to the
  // client's per-handle refcount (explicit `using` handles contribute independently). A read of an
  // entry a live query holds holds no handle, since the query keeps the entry current.
  const componentHandles = new Map<string, HeldHandle>();

  // Distinct keyspace for global-Profile auto-subscribes so a profile can never share a refcount/handle
  // slot with a resource, whose key starts with its mesh node's address.
  function profileKey(profileId: string): string {
    return `lmz.profiles:${profileId}`;
  }

  // Generic read-tracker: bind an auto-subscribe keyed by `key` to the current effect/component scope, so
  // 0→1 subscribes (via `subscribe()`) and scope-dispose decrements → grace → dispose. Shared by resource
  // (`store.resources.<rt>.<rid>`) and global-Profile (`store.lmz.profiles[id]`) reads.
  function trackRead(key: string, subscribe: () => HeldHandle | null): void {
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
    for (const owner of owners) trackInScope(owner, key, subscribe);
  }

  function trackInScope(scope: EffectScope, key: string, subscribe: () => HeldHandle | null): void {
    let seenInScope = scopeReads.get(scope);
    if (!seenInScope) {
      seenInScope = new Set();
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
          for (const k of reads) {
            decrementRefcount(k);
          }
        });
      });
    }
    if (seenInScope.has(key)) return; // already counted in this scope
    seenInScope.add(key);
    incrementRefcount(key, subscribe);
  }

  // A read of an entry a live query holds subscribes to nothing, since the query keeps the entry
  // current: every row of a list. The store subscribes to a resource when a query lets go of one a
  // page still reads, a pane on a deal that leaves a list of open deals, and releases that
  // subscription when a query comes to hold the resource again.
  function trackResourceRead(rt: string, rid: string): void {
    trackRead(resourceKey(undefined, rid), () => (client.isHeldByQuery(rid) ? null : client.resources.subscribe(rt, rid)));
  }
  client.onQueryHoldChange((rt, rid, held) => {
    const key = resourceKey(undefined, rid);
    if (held) {
      componentHandles.get(key)?.[Symbol.dispose]();
      componentHandles.delete(key);
      return;
    }
    // Decided a microtask later: a list that unmounts disposes its query in `onBeforeUnmount`, and Vue
    // stops the component's scope, which releases its reads of every row, only after that hook returns.
    queueMicrotask(() => {
      if (componentHandles.has(key) || client.isHeldByQuery(rid)) return;
      // Nothing keeps the entry current now. An entry nobody reads leaves the store, so a page
      // that walks a type's entries, as it walks the tree's nodes, never meets one that went
      // stale. An entry a component still reads is subscribed alone, and its answer replaces it:
      // a tombstone for a deleted row, and `null` for one a wipe dropped.
      const drop = () => {
        if (componentHandles.get(key) === held || !componentHandles.has(key)) {
          if (!client.isHeldByQuery(rid)) delete (root as { resources: Record<string, Record<string, unknown>> }).resources[rt]?.[rid];
        }
      };
      let held: HeldHandle | undefined;
      // One the page subscribed to itself, outside any component, is kept current by that
      // subscription, so its entry stays.
      if ((refcount.get(key) ?? 0) === 0) { if (!client.isSubscribed(rt, rid)) drop(); return; }
      held = client.resources.subscribe(rt, rid);
      // A row its person cannot read stays, holding the `PermissionDeniedError` the page shows, so
      // that refusal is expected. Any other refusal drops the entry.
      holdHandle(key, held, 'debug');
      held.snapshot.catch((err: unknown) => { if (!isPermissionDeniedError(err)) drop(); });
    });
  });

  function trackProfileRead(profileId: string): void {
    trackRead(profileKey(profileId), () => client.subscribeProfile(profileId));
  }

  function incrementRefcount(key: string, subscribe: () => HeldHandle | null): void {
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
        if (handle) holdHandle(key, handle, 'error');
      }
      return;
    }
    const prev = refcount.get(key) ?? 0;
    refcount.set(key, prev + 1);
    if (prev === 0) {
      // 0 → 1: issue subscribe and HOLD the handle. Fanout writes arrive via the engine's `applyFanout` /
      // the profile listener (the bound adapter). A subscriber who cannot read the resource finds the
      // `PermissionDeniedError` on its entry as `error` (the adapter's `applyError`). Any refusal
      // also reaches the developer through the handle's `.snapshot` instead of being swallowed.
      const handle = subscribe();
      if (handle) holdHandle(key, handle, 'error');
    }
  }

  /**
   * Hold a store read's subscription. A page's own first read that is refused, such as on a page
   * with no version, is logged at `error`, where a developer looks; the store's own re-subscribe of
   * a row a list let go is refused when its person can no longer read it, which is expected, and
   * logged at `debug`.
   */
  function holdHandle(key: string, handle: HeldHandle, level: 'error' | 'debug'): void {
    handle.snapshot.catch((err: unknown) => {
      log[level]('auto-subscribe failed', {
        key,
        error: err,
      });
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

  function notifySyncedState(path: string, oldValue: unknown, newValue: unknown): void {
    syncedStateMiddleware({ path, oldValue, newValue, context: currentContext });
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
    const pathKey = path.join('.');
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
            const finalValue = runUserMiddlewares(path.join('.'), oldValue, newValue);
            notifySyncedState(path.join('.'), oldValue, finalValue);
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

        // Vivification: a type's map under `resources.*` exists on first read, so
        // `store.resources.todo[id]` never throws. An id's entry is never made up:
        // it reads `undefined` until the host answers, and `null` once the host
        // says nothing holds the id (`applyAbsent`), as `read` resolves `null`.
        // Uses context: 'computed' so middleware skips. Vue's normal triggers
        // still fire for the vivification write.
        const isResourcesPath = path.length === 1 && path[0] === 'resources';
        const isResourceTypePath = path.length === 2 && path[0] === 'resources';
        // Global-Profile read boundary: `store.lmz.profiles[profileId]` → path === ['lmz', 'profiles'],
        // key === profileId. Distinct from a dev-user `Profile` resource (`store.resources.Profile[id]`).
        const isProfilesPath = path.length === 2 && path[0] === 'lmz' && path[1] === 'profiles';
        if (isResourcesPath && Reflect.get(t, key) === undefined) {
          withContext({ source: 'computed' }, () => {
            Reflect.set(t, key, {});
          });
        }

        const value = Reflect.get(t, key);

        // Read-tracking crosses a subscribe boundary: `resources.<rt>.<rid>` → resource sub; `lmz.profiles[id]`
        // → the dedicated `subscribeProfile`. A query's roster is read from its own handle, and has no path.
        if (isResourceTypePath) {
          trackResourceRead(path[1], key);
        } else if (isProfilesPath) {
          trackProfileRead(key);
        }

        if (value !== null && typeof value === 'object') {
          return wrap(value, [...path, key]);
        }
        return value;
      },
      set(t, key, newValue) {
        if (typeof key !== 'string') return Reflect.set(t, key, newValue);
        const fullPath = [...path, key].join('.');
        const oldValue = Reflect.get(t, key);

        // Top-level deep-equal dedup: skip the write entirely if equal.
        if (deepEquals(oldValue, newValue)) return true;

        // Re-entrancy guard: a middleware writing back to THIS path skips the
        // chain (direct to Vue) so a sloppy same-path write-back can't loop.
        if (applyingPaths.has(fullPath)) {
          return Reflect.set(t, key, newValue);
        }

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
        if (finalValue !== newValue && deepEquals(oldValue, finalValue)) return true;

        notifySyncedState(fullPath, oldValue, finalValue);
        return Reflect.set(t, key, finalValue);
      },
    });
    levelCache.set(pathKey, proxy);
    return proxy;
  }

  const store = wrap(root, []);

  // Internal write that walks via the outer Proxy so context flows through
  // middleware checks (middleware reads context.source and skips
  // remote/rollback/computed). When intermediate levels are missing, build the
  // whole nested object bottom-up and assign in a single write so Vue fires
  // triggers ONCE, not once per level.
  function internalDeepWrite(path: string[], value: unknown): void {
    if (path.length === 0) return;
    let cursor: any = store;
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

  // ─── Built-in synced-state middleware ────────────────────────────────────
  // flush-on-blur (pinned debounce trigger (d), §5.3.7): maps a focused editable
  // element → the resource its v-model writes target, so a `focusout` can flush
  // THAT resource's pending debounced write immediately (without waiting for the
  // quiet window). Populated in the synced-state middleware from
  // `document.activeElement` at write time — the input driving a v-model write IS
  // the active element. WeakMap: entries clear when the element is GC'd.
  const boundEditTargets = new WeakMap<EventTarget, { rt: string; rid: string }>();

  // Routes writes under resources.<rt>.<rid>.value.* with context.source ===
  // 'local' to the client's debounce queue. Optimistic apply: the write lands
  // immediately (the `set` trap's Reflect.set fires AFTER this); debounce gates
  // only the submission; rollback on terminal failure restores the baseline.
  const syncedStateMiddleware: Middleware = ({ path, context }) => {
    if (context.source !== 'local') return undefined;
    const match = /^resources\.([^.]+)\.([^.]+)\.value(?:\.|$)/.exec(path);
    if (!match) return undefined;
    const rt = match[1];
    const rid = match[2];
    // A platform type is written only by the host: the tree's nodes through `client.orgTree`, an
    // invite's status through `client.resources.invite`. The throw stops the write before it
    // lands in the store, so nothing is shown and nothing is sent.
    if (rt.startsWith('_')) {
      throw new InvalidArgumentError(`store.resources.${rt} is read-only: a page changes the org tree through client.orgTree `
        + `(ensureNode, renameNode, relabelNode, addEdge, setPermission and the rest), and invites through client.resources.invite`);
    }
    const validFrom = (root as any)?.resources?.[rt]?.[rid]?.meta?.validFrom as string | undefined;
    if (!validFrom) {
      // No version to submit against, so no transaction: the resource was never subscribed,
      // or this subscriber cannot read it (`error`). The `v-if` guard pattern is supposed to
      // prevent this; an unguarded `v-model` would otherwise be invisibly broken in production, so
      // surface it to the developer.
      const error = (root as any)?.resources?.[rt]?.[rid]?.error as Error | undefined;
      if (error) {
        log.warn('synced-state write dropped: this subscriber cannot read the resource', { rt, rid, path, error });
      } else {
        log.warn('synced-state write dropped: no meta.validFrom (resource not subscribed)', { rt, rid, path });
      }
      return undefined;
    }
    // Remember which input is driving this edit so its blur can flush precisely.
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active) boundEditTargets.set(active, { rt, rid });
    // First-divergence base capture: the queue uses this only when
    // the resource has no baseline yet — the value the store held BEFORE this
    // optimistic write lands (the `set` trap's Reflect.set runs after us).
    const liveValue = (root as any)?.resources?.[rt]?.[rid]?.value;
    const preWriteFullValue =
      liveValue === undefined ? undefined : structuredClone(toRaw(liveValue));
    client.resources.write(rt, rid, { preWriteValue: preWriteFullValue });
    return undefined;
  };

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
  // The Client's own mesh node's entries, each named by its resource id.
  const ownEntries = {
    readResource(rt: string, rid: string) {
      const entry = (root as any)?.resources?.[rt]?.[rid];
      const value = entry?.value;
      return {
        value: value !== null && typeof value === 'object' ? toRaw(value) : value,
        validFrom: entry?.meta?.validFrom as string | undefined,
      };
    },
    // The snapshot is copied in: `applyCommit` and `applyOptimistic` write `validFrom` into the
    // store's `meta` in place, and an edit writes into its `value` in place. The snapshot handed here
    // is also the one a subscriber's `.snapshot` resolved with and the one the engine keeps to put
    // back, so neither may change under them.
    applyServer(rt: string, rid: string, snapshot: Snapshot) {
      const copy = structuredClone(snapshot);
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid, 'value'], copy.value);
        internalDeepWrite(['resources', rt, rid, 'meta'], copy.meta);
      });
    },
    applyFanout(rt: string, rid: string, snapshot: Snapshot) {
      const copy = structuredClone(snapshot);
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid, 'value'], copy.value);
        internalDeepWrite(['resources', rt, rid, 'meta'], copy.meta);
      });
    },
    applyCommit(rt: string, rid: string, validFrom: string) {
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid, 'meta', 'validFrom'], validFrom);
      });
    },
    applyAbsent(rt: string, rid: string) {
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid], null);
      });
    },
    applyError(rt: string, rid: string, error: Error | undefined) {
      // Written only when it changes, so a stream of readable pushes writes nothing here. An Error
      // drops `value` and `meta`: the entry keeps nothing its person cannot read, and with no
      // `meta.validFrom` the synced-state middleware drops any write to it.
      const entry = (root as any)?.resources?.[rt]?.[rid];
      if (!error && entry?.error === undefined) return;
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid, 'error'], error);
        if (!error) return;
        if (entry?.value !== undefined) internalDeepWrite(['resources', rt, rid, 'value'], undefined);
        if (entry?.meta !== undefined) internalDeepWrite(['resources', rt, rid, 'meta'], undefined);
      });
    },
    rollbackTo(rt: string, rid: string, value: unknown) {
      withContext({ source: 'rollback' }, () => {
        internalDeepWrite(['resources', rt, rid, 'value'], value);
      });
    },
    applyResolvedValue(rt: string, rid: string, value: unknown) {
      // `use-this`: a fresh optimistic paint of the merged verdict value. Marked
      // 'remote' so it doesn't re-enqueue — the engine drives its re-submission.
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid, 'value'], value);
      });
    },
    applyOptimistic(rt: string, rid: string, value: unknown, validFrom: string, created?: { nodeId: string; typeName: string }) {
      // Explicit transactionOps create/put paint (value + baseline version).
      withContext({ source: 'remote' }, () => {
        internalDeepWrite(['resources', rt, rid, 'value'], value);
        internalDeepWrite(['resources', rt, rid, 'meta', 'validFrom'], validFrom);
        // A create names its node and type, and no push follows to the client that made it, so
        // they are written here. Without them `meta.nodeId` is missing on exactly the resources
        // a page creates, which is where it reads it to attach or share beside them.
        if (created) {
          internalDeepWrite(['resources', rt, rid, 'meta', 'nodeId'], created.nodeId);
          internalDeepWrite(['resources', rt, rid, 'meta', 'typeName'], created.typeName);
        }
      });
    },
  };
  // What the Client hands the store. An entry of the Client's own mesh node lands above; one of
  // another mesh node, reached through `client.at`, is held by the Client and not yet by the store.
  const adapter: NebulaStoreAdapter = {
    readResource: (rt, at) => at.node ? { value: undefined } : ownEntries.readResource(rt, at.resourceId),
    applyServer: (rt, at, snapshot) => { if (!at.node) ownEntries.applyServer(rt, at.resourceId, snapshot); },
    applyFanout: (rt, at, snapshot) => { if (!at.node) ownEntries.applyFanout(rt, at.resourceId, snapshot); },
    applyCommit: (rt, at, validFrom) => { if (!at.node) ownEntries.applyCommit(rt, at.resourceId, validFrom); },
    applyAbsent: (rt, at) => { if (!at.node) ownEntries.applyAbsent(rt, at.resourceId); },
    applyError: (rt, at, error) => { if (!at.node) ownEntries.applyError(rt, at.resourceId, error); },
    rollbackTo: (rt, at, value) => { if (!at.node) ownEntries.rollbackTo(rt, at.resourceId, value); },
    applyResolvedValue: (rt, at, value) => { if (!at.node) ownEntries.applyResolvedValue(rt, at.resourceId, value); },
    applyOptimistic: (rt, at, value, validFrom, created) => { if (!at.node) ownEntries.applyOptimistic(rt, at.resourceId, value, validFrom, created); },
    detach(value) {
      return detachFromStore(value, new Map());
    },
    flash() {
      // DOM flash deferred to v4 (api-reference § Default flash classes).
    },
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
    });
  }
  // Replay current state at creation, then observe transitions — so factory /
  // connect ordering is irrelevant.
  writeConnectionState(client.connectionState);
  client.onConnectionStateChange(writeConnectionState);

  // ─── The org tree ─────────────────────────────────────────────────────────
  // A page holds the tree as one live query of `_OrgNode`, opened here, so its nodes sit at
  // `store.resources._OrgNode` like any list's and a tree change is a patch. Its `ready` rejects
  // with the page's lists', on a stale version, which the client's own notice handles.
  client.orgTree.open().catch(() => { /* handled where every query's refusal is */ });
  client.setTreeSource(() => (store as { resources?: Record<string, unknown> }).resources?._OrgNode);

  // ─── Profile surfacing ────────────────────────────────────────────────────
  // Mirror each pushed global-Profile snapshot into store.lmz.profiles[profileId].value/meta — the
  // DEDICATED profile channel (never handleResourceUpdate, so a dev-user `Profile` type can't collide).
  // Reads of store.lmz.profiles[id] auto-subscribe via `subscribeProfile` (the read-matcher above); this
  // is the write-back. lmz.* is invisible to the `^resources\.` transaction matcher.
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
    if (bound) flush(bound.rt, bound.rid);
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
    componentHandles.clear(); // server subscriptions release via client.dispose's WS disconnect
    // Flush pending writes; resolves once open submissions settle, then the WS
    // disconnects (client.dispose). Nothing submits after this resolves.
    await client.dispose();
  }

  return { store, use, flush, dispose };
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
 * the app's own `client` and `store` in scope, and posts back `{ type: 'lumenize:ran', id, … }`:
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
        value = await new AsyncFunction('client', 'store', code)(client, store);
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
  const { onConnectionStateChange: userOnConnectionStateChange, onLoginRequired: userOnLoginRequired } = clientConfig;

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
  }) as InstanceType<K>;

  const storeResult = createNebulaStore(client, { unsubscribeGraceMs: clientConfig.unsubscribeGraceMs });

  // Only a dev Star's page, framed by Studio, runs code Studio hands it (`answerRunRequests`). The
  // frame is asked for by name: a config may name a parent origin on a page nobody frames.
  const stopRunning = inFrame() && resolved.parentOrigin && resolved.dev
    ? answerRunRequests({ parentOrigin: resolved.parentOrigin, client, store: storeResult.store, ready })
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
      await storeResult.dispose();
    },
  };
}
