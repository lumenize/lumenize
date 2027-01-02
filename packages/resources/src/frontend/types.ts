/**
 * Core factory types for `@lumenize/resources/frontend`.
 */
import type { ConnectionState } from '@lumenize/mesh/client';
import type { NebulaStoreAdapter, ResourceSubscription, ProfileChannelSnapshot, ProfileSubscription, QuerySubscription } from '../nebula-client';
import type { QueryDescriptor } from '../query-hash';
import type { RecordedClaims } from '@lumenize/mesh/client';
import type { MeshNodeAddress, MeshNodeTarget } from '../resource-key';
import type { Toast } from './toasts';

/**
 * Middleware fires on every write through the Proxy `set` trap (and wrapped
 * Map/Set mutators), regardless of write origin: v-model, @click, internal
 * code, server fanout. Return a value to substitute for `newValue`; return
 * `undefined` to leave `newValue` unchanged; throw to abort the write entirely
 * (which also aborts the synced-state submission, since synced-state runs
 * after the user chain).
 */
export type Middleware = (args: {
  path: string;
  oldValue: unknown;
  newValue: unknown;
  context: WriteContext;
}) => unknown;

/**
 * Write-context discriminator. `'local'` is the default (user-driven write);
 * `'remote'` / `'rollback'` / `'computed'` bypass the synced-state middleware
 * (the source — server fanout, engine rollback, or the factory's initial state — has already
 * authoritatively decided the value, so it must not re-enqueue a transaction).
 */
export type WriteContext = { source: 'local' | 'remote' | 'rollback' | 'computed' };

/**
 * The subset of `NebulaClient` the factory's store layer drives. The real
 * NebulaClient satisfies this structurally; tests pass a lightweight mock that
 * runs the same conflict-outcome engine over a recording mesh transport.
 *
 * The factory does NOT instantiate the engine or debounce queue — NebulaClient
 * owns them. The factory injects a {@link NebulaStoreAdapter} via
 * `bindStore(...)`, drives the debounced v-model path via `resources.write`,
 * manages auto-subscribe via `resources.{subscribe,unsubscribe}`, and surfaces
 * connection state via `onConnectionStateChange` + `connectionState`.
 */
export interface StoreClient {
  /** Inject the Vue-reactive adapter the engine writes optimistic state through. */
  bindStore(adapter: NebulaStoreAdapter): void;
  /** Current connection state — read once at factory creation to replay it. */
  readonly connectionState: ConnectionState;
  /** Register the factory's connection-state listener (mirrors to lmz.connection.*). */
  onConnectionStateChange(handler: (state: ConnectionState) => void): void;
  /** The tree: `open()` holds the tree's query, whose nodes reach the store as `_OrgNode`
   *  resources, and answers its `ready`. */
  readonly orgTree: { open(): Promise<void> };
  /** Hand the client the store's `_OrgNode` entries, which its `orgTree.getState()` answers. */
  setTreeSource(source: (() => unknown) | null): void;
  /** Register the factory's listener for when a live query comes to hold a resource and when the
   *  last one lets it go: the store subscribes to a resource only while no query holds it. */
  onQueryHoldChange(handler: (typeName: string, resourceId: string, held: boolean, node?: MeshNodeAddress) => void): void;
  /** The address `at(target)` reaches, or the page's own with no target; `undefined` until the
   *  page's own is known. Throws `InvalidArgumentError` for a target `at` cannot read. */
  resolveAddress(target?: MeshNodeTarget): MeshNodeAddress | undefined;
  /** Another mesh node's half of what the store drives, which a view of that mesh node reads through. */
  at(target: MeshNodeTarget): {
    isHeldByQuery(resourceId: string): boolean;
    isSubscribed(resourceType: string, resourceId: string): boolean;
    flush(resourceType?: string, resourceId?: string): void;
    resources: Pick<StoreClient['resources'], 'write' | 'subscribe'>;
  };
  /** Whether a live query on the page holds the resource. */
  isHeldByQuery(resourceId: string): boolean;
  /** Whether the page holds a subscription to the one resource. */
  isSubscribed(resourceType: string, resourceId: string): boolean;
  /** Register the factory's global-Profile listener (mirrors each pushed snapshot to
   *  store.lmz.profiles[id].value/meta — the DEDICATED profile channel, never resources.*). */
  onProfileUpdate(handler: (profileId: string, snapshot: ProfileChannelSnapshot) => void): void;
  /** Subscribe to a global Profile by id (auto-subscribe 0→1). Returns a handle the factory holds +
   *  disposes after grace; pushes arrive via `onProfileUpdate`. Dedicated channel (not `resources.*`). */
  subscribeProfile(profileId: string): ProfileSubscription;
  /** Flush pending debounced writes (no args = all). */
  flush(resourceType?: string, resourceId?: string): void;
  /** Flush + settle open submissions + tear down the debounce queue. */
  dispose(): Promise<void>;
  resources: {
    /** Enqueue a debounced update of the resource's current optimistic store value. */
    write(
      resourceType: string,
      resourceId: string,
      opts?: { quietMs?: number; preWriteValue?: unknown },
    ): void;
    /** Subscribe to a resource (auto-subscribe 0→1). Returns a handle the factory
     *  holds and disposes after the grace period; fanout arrives via the adapter. */
    subscribe(resourceType: string, resourceId: string): ResourceSubscription;
    /** Subscribe to a live list, one call each. `store.queryCurrent` and its siblings hold the
     *  handle while a scope reads it. */
    subscribeCurrent(query: QueryDescriptor): QuerySubscription;
    subscribeLatest(query: QueryDescriptor): QuerySubscription;
    subscribeDeleted(query: QueryDescriptor): QuerySubscription;
  };
}

// ─── The store, typed from the app's ontology ───────────────────────────────

declare global {
  /**
   * The app's ontology types by name: `{ ShoppingList: ShoppingList; ShoppingItem: ShoppingItem }`.
   * Empty here. An app's type check fills it in from the interfaces `src/ontology/types.d.ts` exports,
   * so `store.resources` is typed by the app's own data model with nothing for the app to write.
   */
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface LumenizeOntology {}
}

type OntologyType = LumenizeOntology[keyof LumenizeOntology];
/** Each ontology type `F` is the same type as: assignable both ways, so a look-alike with one more field is not one. */
type SameAs<F, A> = A extends unknown ? ([F] extends [A] ? ([A] extends [F] ? true : never) : never) : never;
type IsOntologyType<F> = [SameAs<F, OntologyType>] extends [never] ? false : true;
type Opaque = Date | RegExp | Error | Map<unknown, unknown> | Set<unknown> | ((...args: never[]) => unknown);
type StoredField<F> =
  F extends undefined | null ? F
  : IsOntologyType<F> extends true ? string
  : F extends Opaque ? F
  : F extends ReadonlyArray<infer E> ? StoredField<E>[]
  : F extends object ? { [K in keyof F]: StoredField<F[K]> }
  : F;

/**
 * An ontology type as it is stored and as the store holds it. A field typed as another ontology
 * type is a reference, and a reference holds the related resource's id (ADR-006):
 * `Stored<ShoppingItem>['list']` is `string` where the interface says `list: ShoppingList`, and a
 * `members: User[]` field is `string[]`.
 */
export type Stored<T> = { [K in keyof T]: StoredField<T[K]> };

/** One resource in the store. `value` is absent until its snapshot arrives, and for a resource its
 *  person cannot read, whose entry holds `readError` instead. */
export interface StoreEntry<V> {
  value: V;
  /** `recordedClaims` is who wrote the snapshot, as the server stamped it; an entry the page has
   *  just created holds none until the server's snapshot arrives. */
  meta: { validFrom: string; nodeId: string; typeName: string; deleted?: boolean; recordedClaims?: RecordedClaims; [key: string]: unknown };
  /** The `PermissionDeniedError` naming the node its person cannot read the resource under. A page
   *  shows it and offers to ask for access; it gets the value by subscribing again once they can. */
  readError?: Error;
  /** The Error the last store write to this entry ended with, when it did not commit and was not a
   *  lost conflict, until a write to it commits. A refusal by the mesh node is a
   *  `TransactionRefusedError` holding this entry's fate; a failure of the whole write, such as a
   *  `TimeoutError`, is that Error. A page colours what it chooses: `:class="{ 'bg-error/10': deal.writeError }"`. */
  writeError?: Error;
}

/** `store.resources`: every ontology type by name, each a map from resource id to its entry. */
export type StoreResources = [keyof LumenizeOntology] extends [never]
  ? Record<string, Record<string, StoreEntry<any>>>
  : { [N in keyof LumenizeOntology]: Record<string, StoreEntry<Stored<LumenizeOntology[N]>>> };

/** The platform's types by name, which are all a page reaches at a mesh node other than its own (ADR-024). */
type PlatformTypeName = Extract<keyof LumenizeOntology, `_${string}`>;

/** Another mesh node's view: each platform type by name, each a map from resource id to its entry. */
export type MeshNodeView = [PlatformTypeName] extends [never]
  ? Record<string, Record<string, StoreEntry<any>>>
  : { [N in PlatformTypeName]: Record<string, StoreEntry<Stored<LumenizeOntology[N]>>> };

/**
 * A live query's result as a value. The store keeps one per query, keyed by its canonical hash,
 * and lets go of it once nothing reads it and the grace period has passed.
 */
export interface StoreQuery {
  /** Every result, in no order. `undefined` until the whole result has arrived, and whenever `readError` is set. */
  readonly ids: string[] | undefined;
  /** The `PermissionDeniedError` the query was refused with, or ended with once its person lost `read`. */
  readonly readError?: Error;
}

/**
 * The store. `resources` holds the page's own entries by type, typed from the ontology, and
 * another mesh node's view under its address, `store.resources['GALAXY/acme.crm']`. `at` hands
 * back that view for what `client.at` takes, so no app spells an address. `queryCurrent`,
 * `queryLatest` and `queryDeleted` each hand back a live list. `resources`, `at`, those three and
 * `lmz` are the store's own, and the app's state beside them cannot use those names.
 */
export interface NebulaStore {
  resources: StoreResources & { [address: `${string}/${string}`]: MeshNodeView };
  /** Another mesh node's view, by tier or address: `store.at('galaxy')._OrgNode[id]`. It is an
   *  empty view until the page's scope is known, and for a tier the scope lacks. */
  readonly at: (target: MeshNodeTarget) => MeshNodeView;
  /** The current resources a query names, held while a scope reads it:
   *  `store.queryCurrent({ typeName, nodeId, filter }).ids`. */
  readonly queryCurrent: (descriptor: QueryDescriptor) => StoreQuery;
  /** Each resource's latest snapshot a query names, a tombstone or not, held as {@link queryCurrent} is. */
  readonly queryLatest: (descriptor: QueryDescriptor) => StoreQuery;
  /** Each deleted resource a query names, as its tombstone, held as {@link queryCurrent} is. */
  readonly queryDeleted: (descriptor: QueryDescriptor) => StoreQuery;
  /** The connection, the profiles, and the toasts a page shows; an app writes here only by a
   *  `push` onto `toasts`. */
  lmz: { toasts: Toast[]; [key: string]: any };
  [key: string]: any;
}
