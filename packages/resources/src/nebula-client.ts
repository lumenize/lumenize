/**
 * NebulaClient — a `MeshClient` that composes {@link ClientResources}, the Client's half of the
 * Resources plane, the way a node composes `Resources`.
 *
 * The session is `MeshClient`'s: the token from the platform host's refresh, the active scope its
 * first token's `aud` names (ADR-022), logout, impersonation, invites and the Profile channel. This
 * class adds what an app reads and writes: `resources`, `orgTree`, the store the factory binds, and
 * the host's pushes, which arrive at the `@mesh()`-decorated methods below and forward to
 * `ClientResources`. It hands `ClientResources` the moments only the session sees: each connection
 * state, and a stop for good.
 */

// Imports use the Node-safe /client subpath so this file can be imported from Node test harnesses
// (e.g. apps/nebula/test/browser/) — the main `@lumenize/mesh` entry pulls in `cloudflare:workers`
// and fails outside Workers. The same applies to types.
import { MeshClient, mesh, personaAddress, personaSlugOfAddress, InvalidArgumentError } from '@lumenize/mesh/client';
import type { AuthClaims, ConnectionState, MeshClientConfig } from '@lumenize/mesh/client';
import { debug } from '@lumenize/debug';
import { ClientResources } from './client-resources';
import type {
  BuildStaleInfo, MeshNodeAddress, MeshNodeSurface, MeshNodeTarget, MeshNodeTier, NebulaStoreAdapter, OntologyStaleInfo,
  ResourceDenied, SubscriberListSubscription,
} from './client-resources';
import type { OperationDescriptor, Snapshot } from './snapshots';
import type { PushMessage, QueryDescriptor, SubscriberRosterPayload } from './query-hash';

// The resource types an app reads, from where they live, so every importer of this module keeps
// its import.
export type {
  TransactionOutcome, TransactionResourceResolution, ResourceHandler, ConflictResolverVerdict,
  OperationDescriptor, ResourceSubscription, ResourceDenied, ResourceStoreEntry,
  QuerySubscription, SubscriberListSubscription, OntologyStaleInfo,
  BuildStaleInfo, TransactionOptions, ReadOptions, NebulaStoreAdapter,
  MeshNodeAddress, MeshNodeSurface, MeshNodeTarget, MeshNodeTier, ResourceKey,
} from './client-resources';

const log = debug('lumenize.nebula-client');
export type { ProfileChannelSnapshot, ProfileSubscription } from '@lumenize/mesh/client';

export interface NebulaClientConfig extends Omit<MeshClientConfig, 'refresh' | 'platformOrigin'> {
  /**
   * The platform host's origin, `https://platform.lumenize.dev`, where every refresh goes. The
   * browser sends the platform host's cookies with it and names this page in `Origin`, and the
   * answer's `aud` is the page host's scope. `createNebulaClient` derives it from the page.
   */
  platformOrigin: string;
  /**
   * App version this client was built against, which every op on typed data carries; the Star runs
   * an op only at the version it has installed (ADR-024). The Galaxy writes it into the page's
   * `nebula-scope` meta as it serves the page.
   *
   * **Optional, because an app with no resources is a first-class app.** Until a build lands an
   * ontology there is no version to pin, and a client without one still connects, authenticates, chats and reads
   * profiles, and holds its tree and adds nodes to it. Only a call on a type of the app's needs one, and
   * it rejects with `InvalidArgumentError` rather than the client refusing to construct. Requiring it
   * here is what used to blank a freshly generated app's preview at mount.
   */
  ontologyVersion?: string;
  /**
   * The binding of the mesh node at each tier, which `at('galaxy')` resolves through. Where
   * absent: `UNIVERSE`, `GALAXY` and `STAR`.
   */
  tierBindings?: Partial<Record<MeshNodeTier, string>>;
  /**
   * Called when the page is on an old build: with an `OntologyStaleInfo` when the host names a
   * version other than this page's, and, in a page framed in Studio, with a `BuildStaleInfo` when
   * Studio names a build other than the one the page was served (`createNebulaClient` answers
   * Studio). Typical implementation: `() => window.location.reload()`. Each is called at most once
   * per version in a tab, behind a guard that records the version in the tab's `sessionStorage`
   * (the same one the tab id lives in), so a reload that lands on the same old version does not
   * loop. No default here (`createNebulaClient` supplies the reload); without one the op still
   * rejects with `OntologyStaleError`.
   */
  onShouldRefreshUI?: (info: OntologyStaleInfo | BuildStaleInfo) => void;
  /**
   * Where this deployment's personas receive mail, which {@link NebulaClient.personaAddress}
   * spells an address at. `createNebulaClient` reads it from the meta a dev Star's page is served
   * with, so only such a page has one.
   */
  personaMailDomain?: string;
}

/**
 * What a Star hands an app's `onNewOntologyVersion` hook, exported from its `src/ontology/index.ts`,
 * when it moves onto that version. Each member is a page's own, so the hook writes
 * `orgTree.ensureNode(...)` where a page writes `client.orgTree.ensureNode(...)`. The hook takes this
 * type with `import type`, which is erased before its folder is bundled alone.
 *
 * `resources` has no subscribes and no store writes, since a hook has no page; `read`, `queryCurrent`
 * and `transaction` reject with `OntologyStaleError` while the version is not yet installed. `orgTree`
 * is every tree call a page has, less `open()`. `rootNodeId` is the root a page imports as
 * `ROOT_NODE_ID`.
 */
export interface NewOntologyVersionContext {
  resources: Pick<NebulaClient['resources'], 'read' | 'transaction' | 'queryCurrent'>;
  orgTree: Omit<NebulaClient['orgTree'], 'open'>;
  rootNodeId: string;
  /** A page's `at`. The hook's own mesh node is `resources` and `orgTree` above; a call naming
   *  any other rejects with `InvalidArgumentError`, since a mesh node has no awaitable call to another. */
  at(target: MeshNodeTarget): Pick<NewOntologyVersionContext, 'resources' | 'orgTree'>;
}

/**
 * The Client a generated app builds, through `createNebulaClient`. See the module header for what
 * it adds to `MeshClient`; `client.resources` and `client.orgTree` are `ClientResources`' APIs.
 */
export class NebulaClient extends MeshClient<AuthClaims> {
  readonly #resources: ClientResources;
  readonly #tierBindings: NebulaClientConfig['tierBindings'];
  readonly #personaMailDomain?: string;

  /**
   * Decoded JWT payload — **non-null on NebulaClient**.
   *
   * `MeshClient` types `claims` as `Readonly<AuthClaims> | null` (a genuine null window before the
   * first token refresh). NebulaClient narrows it to non-null: the factory's `ready` promise
   * resolves only after that first refresh populates claims, so by the time component / app code
   * runs, `client.claims` is always present — which is what lets the blessed examples write
   * `client.claims.sub` without `!`/`?.` under strict TS.
   *
   * Behaviorally-neutral re-declaration: the runtime getter is the inherited one (this only drops
   * `| null` from the type). Code that runs **before** `ready` — admin tools, scripts — must still
   * guard with `?.`.
   */
  get claims(): Readonly<AuthClaims> {
    return super.claims as Readonly<AuthClaims>;
  }

  constructor(config: NebulaClientConfig) {
    const {
      ontologyVersion,
      tierBindings,
      onShouldRefreshUI,
      onConnectionStateChange: userOnConnectionStateChange,
      personaMailDomain,
      ...meshConfig
    } = config;
    // `refresh` is left out of the config type, and dropped here too, so a cast cannot supply one:
    // a NebulaClient's token always comes from the platform host for this page, and its scope from
    // that token. A child from `impersonate()` gets its own through MeshClient's private seam.
    delete (meshConfig as { refresh?: unknown }).refresh;

    // MeshClient delivers its first connection state on a microtask, after construction, so this
    // callback can read `#resources`.
    super({
      ...meshConfig,
      onConnectionStateChange: (state) => {
        this.#resources.onConnectionStateChange(state);
        userOnConnectionStateChange?.(state);
      },
    });

    this.#personaMailDomain = personaMailDomain;
    this.#tierBindings = tierBindings;
    this.#resources = new ClientResources(this, {
      ontologyVersion,
      tierBindings,
      subscribeTimeoutMs: config.subscribeTimeoutMs,
      onShouldRefreshUI,
      sessionStorage: config.sessionStorage,
      stop: (error) => this.stop(error),
      http: { baseUrl: meshConfig.baseUrl, fetch: meshConfig.fetch },
    });
  }

  /**
   * The resources and tree of another mesh node, shaped as `resources` and `orgTree` are:
   * `client.at('galaxy').orgTree.getState()` on a Star's page reads the tree of the Galaxy above
   * it, and `client.at({ bindingName: 'PROFILE', instanceName: profileId })` names a mesh node by
   * its address. A tier is resolved from this page's own scope, and the page's own tier or
   * address is `client.resources` and `client.orgTree` themselves. It never throws: a target it
   * cannot read rejects each call made through it with `InvalidArgumentError`. A call to any mesh
   * node but the page's own carries no ontology version, so it reaches only the platform's types,
   * and one naming a type of an app's rejects with `InvalidArgumentError` and sends nothing.
   */
  at(target: MeshNodeTarget): MeshNodeSurface {
    return this.#resources.at(target);
  }

  /**
   * The address `at(target)` reaches, or this page's own with no target; `undefined` until the
   * page's own address is known. Throws the `InvalidArgumentError` a call through `at(target)`
   * rejects with. The store's views read their mesh node here.
   */
  resolveAddress(target?: MeshNodeTarget): MeshNodeAddress | undefined {
    return this.#resources.resolveAddress(target);
  }

  /** Resource namespace — subscribe, read and transaction. Local: no member reaches the wire. */
  get resources(): ClientResources['api'] {
    return this.#resources.api;
  }

  /**
   * Org/permission-tree mutations, each a resilient `callAsync` through the host's `resources`
   * door, and two reads, `getState()` and `checkPermission()`. A page reads the tree as the
   * `_OrgNode` resources its store holds.
   */
  get orgTree(): ClientResources['orgTree'] {
    return this.#resources.orgTree;
  }

  /**
   * The app's chats. `open(others)` resolves with the id of the orgTree node that is the chat of
   * this page's user and the people named by `sub`, creating it where there is none, so
   * `open([])` is the user's own chat with the app's agent. A repeat answers the same node. A `sub`
   * that is no person's rejects with `InvalidArgumentError`. Only a Star has chats, so on an app's
   * or an account's own page every call rejects.
   */
  get chats(): { open(others: string[]): Promise<string> } {
    return {
      open: (others) => this.callOwnMeshNode<string>(
        this.ctn<{ chats: { open(others: string[]): string } }>().chats.open(others), { idempotent: true }),
    };
  }

  /** Inject the UI store the engine writes through (the factory's). See `ClientResources.bindStore`. */
  bindStore(adapter: NebulaStoreAdapter): void {
    this.#resources.bindStore(adapter);
  }

  /**
   * Register a runtime listener for connection-state transitions. The factory uses this to mirror
   * state into `store.lmz.connection.*`, and reads {@link connectionState} once at creation to
   * replay the current state. Single-handler; a later call replaces it. The config's
   * `onConnectionStateChange`, if any, still fires too.
   */
  onConnectionStateChange(handler: ((state: ConnectionState) => void) | null): void {
    this.#resources.setConnectionStateListener(handler);
  }

  /** The factory's reader of its store's `_OrgNode` entries, which `orgTree.getState()` answers. */
  setTreeSource(source: (() => import('./org-ops').OrgNodes | undefined) | null): void {
    this.#resources.setTreeSource(source);
  }

  /**
   * Register the store's listener for when a live query comes to hold a resource and when the
   * last one lets it go, which the factory uses to subscribe to a resource exactly while a page
   * reads its entry and no query holds it. Single-handler; replaces.
   */
  onQueryHoldChange(handler: ((typeName: string, resourceId: string, held: boolean, node?: MeshNodeAddress) => void) | null): void {
    this.#resources.setQueryHoldListener(handler);
  }

  /** Whether a live query on this page holds the resource, so its entry is kept current already. */
  isHeldByQuery(resourceId: string): boolean {
    return this.#resources.isHeldByQuery(resourceId);
  }

  /** Whether this page holds a subscription to the one resource, so pushes keep its entry current. */
  isSubscribed(resourceType: string, resourceId: string): boolean {
    return this.#resources.isSubscribed(resourceType, resourceId);
  }


  /**
   * Subscribe to the roster of `query` read as `subscribeCurrent` reads it: who holds that current
   * list right now, without its data. The handle holds it as `subscribers`.
   */
  subscribeCurrentSubscribers(query: QueryDescriptor): SubscriberListSubscription {
    return this.#resources.subscribeCurrentSubscribers(query);
  }

  /**
   * Flush pending debounced writes immediately (component unmount / input blur / explicit). No
   * args flushes every resource; while disconnected the write path stays held until reconnect.
   */
  flush(resourceType?: string, resourceId?: string): void {
    this.#resources.flush(resourceType, resourceId);
  }

  /**
   * Tear down the client: flush pending debounced writes and settle every open submission, then
   * disconnect and end any impersonation. Nothing submits after this resolves
   * (api-reference § client.dispose). Distinct from {@link logout}, which also ends the session.
   */
  override async dispose(): Promise<void> {
    await this.#resources.dispose();
    await super.dispose();
  }

  /** The accumulated progress for an in-flight assistant `messageId`, or `undefined` once the
   *  durable Message superseded it (or nothing streamed). */
  streamingProgress(messageId: string): string | undefined {
    return this.#resources.streamingProgress(messageId);
  }

  /**
   * Forget what the turn that answers the post `replyTo` has streamed. A turn of an app's agent
   * streams under an id made for each run, and its reply is stored under another, so no resource
   * with a stream's id ever arrives to end it: the page calls this once it holds the agent's reply.
   */
  dropStreams(replyTo: string): void {
    this.#resources.dropStreams(replyTo);
  }

  /** Call `hook` with each accumulated chunk of a running turn, until the function this answers is called. */
  onStreamChunk(hook: (messageId: string, progress: string, replyTo?: string) => void): () => void {
    return this.#resources.onStreamChunk(hook);
  }

  /**
   * @internal Test-only — sends a batch at every mesh node the page holds anything at, as a new
   * connection does, for tests that exercise what one batch does without dropping the socket first.
   */
  _batchForTest(): void { this.#resources._batchForTest(); }
  /** @internal Test-only — the server's copy of a resource a live query on this page holds. */
  _heldForTest(resourceId: string, from?: MeshNodeAddress): Snapshot | undefined { return this.#resources._heldForTest(resourceId, from); }

  /**
   * The ontology version this op pins, or a refusal naming why there is none — see
   * `ClientResources.requireOntologyVersion`. Protected, for a subclass's own resource writes.
   */
  protected requireOntologyVersion(operation: string): string {
    return this.#resources.requireOntologyVersion(operation);
  }

  /**
   * Call a `@mesh()`-decorated method of the mesh node hosting this Client and await its answer,
   * as `lmz.callAsync` does. Mesh knows a Client's own address only once a connection was
   * accepted, so a call made sooner waits for that here. Protected, for a subclass whose host has
   * methods of its own, as Studio's Galaxy has `readCast`.
   */
  protected callOwnMeshNode<T>(remote: unknown, options?: { timeoutMs?: number; signal?: AbortSignal; idempotent?: boolean }): Promise<T> {
    return this.#resources.callOwnMeshNode<T>(remote, options);
  }

  /** A child from `impersonate()` reads the same app version. */
  protected override childConfig(): NebulaClientConfig {
    return {
      ...super.childConfig(),
      ontologyVersion: this.#resources.ontologyVersion,
      tierBindings: this.#tierBindings,
    } as NebulaClientConfig;
  }

  // ─── What the session hands ClientResources ───────────────────────────────

  /** The Client stopped for good: Resources ends the writes it held for a later connection. */
  override onStopped(error: Error): void {
    this.#resources.onStopped(error);
    super.onStopped(error);
  }

  /**
   * The address a persona of this page's Star receives mail at: what to invite `gerry` at, so that
   * the Worker accepts the invite and Gerry's own tab opens. It is spelled from the Star this
   * page's token is for, so no file holds an address and none is typed.
   *
   * @throws when the page is not a dev Star's, which alone has personas, or `slug` is no persona's:
   *   3 to 30 characters of lowercase letters, digits and single hyphens.
   * @see https://lumenize.com/docs/nebula/api-reference#clientpersonaaddress
   */
  async personaAddress(slug: string): Promise<string> {
    const scope = this.activeScope;
    if (this.#personaMailDomain === undefined || scope === undefined) {
      throw new InvalidArgumentError('personaAddress: only a dev Star\'s own page has personas, and this page is not one');
    }
    const address = await personaAddress({ persona: slug, scope }, this.#personaMailDomain);
    if (personaSlugOfAddress(address, this.#personaMailDomain) !== slug) {
      throw new InvalidArgumentError(
        `personaAddress: "${slug}" on "${scope}" is no persona. A persona's slug is 3 to 30 characters of lowercase ` +
        'letters, digits and single hyphens, and personas live only in a dev Star',
      );
    }
    return address;
  }

  // ─── The host's pushes, each `@mesh()`-decorated and forwarded ─────────────
  //
  // Top-level methods, so the wire names them as it always has (`ctn<NebulaClient>()
  // .handlePush(…)`); the bodies are `ClientResources`'.

  /**
   * The mesh node whose push this is, read from the call's chain before anything is awaited, or
   * `undefined` when the last hop names no mesh node, which no host's push does.
   */
  #sender(): MeshNodeAddress | undefined {
    let last: { type?: unknown; bindingName?: unknown; instanceName?: unknown } | undefined;
    try {
      last = this.lmz.callContext.callChain.at(-1);
    } catch {
      return undefined;
    }
    if (last?.type !== 'LumenizeDO' || typeof last.bindingName !== 'string' || typeof last.instanceName !== 'string' || last.instanceName === '') return undefined;
    return { bindingName: last.bindingName, instanceName: last.instanceName };
  }

  /**
   * Apply one resource update to the store and the resource's handles, as a batch's step brings
   * each resource it names by id. The one path every resource update takes. `from` is
   * the mesh node that holds the resource, absent for the Client's own; an update from a mesh
   * node this Client holds nothing at is dropped. It has no `@mesh()`: a resource's value reaches
   * the store only in a batch's page, which the tab asked for, so no mesh node can push one in.
   */
  applyResourceUpdate(resourceType: string, resourceId: string, result: Snapshot | ResourceDenied | null, from?: MeshNodeAddress): void {
    this.#resources.applyResourceUpdate(from, resourceType, resourceId, result);
  }

  /**
   * One message from a mesh node: the moment of a commit that touched what this tab holds there.
   * It is answered on receipt, and a moment later than the tab's starts a batch at that node.
   */
  @mesh()
  handlePush(message: PushMessage): void {
    const from = this.#sender();
    if (!from) { log.warn('a push named no sender, and was dropped'); return; }
    this.applyPush(message, from);
  }

  /** Queue one message under the mesh node that sent it. The one path every push takes. */
  applyPush(message: PushMessage, from: MeshNodeAddress): void {
    this.#resources.handlePush(from, message);
  }

  /** A subscriber-list roster push for a watcher this client holds at the sending mesh node. */
  @mesh()
  handleQuerySubscribersUpdate(queryHash: string, result: SubscriberRosterPayload | Error): void {
    const from = this.#sender();
    if (!from) { log.warn('a roster push named no sender, and was dropped'); return; }
    this.#resources.handleQuerySubscribersUpdate(from, queryHash, result);
  }

  /** A transient assistant-progress chunk for `messageId`, the Client's end of `streamProgress`. */
  @mesh()
  handleStreamChunk(messageId: string, progress: string, replyTo?: string): void {
    this.#resources.handleStreamChunk(messageId, progress, replyTo);
  }

  // ─── A subscribe's result handlers, sent `onErrorOnly` ─────────────────────
  //
  // No `@mesh()`: each runs only as this client's own continuation, at the response door.

  onRosterSubscribeRefused(nodeKey: string, queryHash: string, result?: unknown): void {
    this.#resources.onRosterSubscribeRefused(nodeKey, queryHash, result);
  }

  // No onBeforeCall override — NebulaClient inherits MeshClient's default, which refuses a call
  // whose immediate caller is another client and accepts DO/Worker-mediated pushes (Star fanout,
  // transaction/read result). That default is the ONLY check on a call from another tab: the host
  // node's `requirePassageIntoSender` checks a node sender's passage and leaves a client sender to
  // this class. An override added here MUST call super.onBeforeCall().
}
