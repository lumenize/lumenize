/**
 * Faithful mock of the `StoreClient` seam for jsdom factory tests.
 *
 * The mock is a thin stand-in for NebulaClient's engine integration: it runs
 * the SAME `createConflictOutcomeEngine` over the SAME store adapter the factory
 * injects, replacing ONLY the mesh transport (`submitBatch`) with a recorder +
 * programmable responder. So the factory ↔ engine ↔ store data flow under test
 * is the real one (debounce coalescing, optimistic paint, commit/rollback/
 * use-server write-through, hold-pending-fanouts) — just without a Star.
 *
 * Fidelity boundary: this proves the factory drives the engine correctly, NOT
 * that the engine matches a real server's facts — that's the §5.3.8 real-Star
 * e2e obligation (tasks/nebula-frontend.md § Test-fidelity obligation).
 */
import {
  createConflictOutcomeEngine,
  type ConflictOutcomeEngine,
  type RefusedResource,
  type ServerBatchResponse,
  type ServerCopy,
  type ServerResourceResult,
  type Snapshot,
} from '../../../../packages/resources/src/frontend/conflict-outcome';
import type { NebulaStoreAdapter, ResourceSubscription, ProfileChannelSnapshot, ProfileSubscription } from '../../../../packages/resources/src/nebula-client';
import type { StoreClient } from '../../../../packages/resources/src/frontend/types';
import type { ConnectionState } from '@lumenize/mesh/client';
import { NEVER_WRITTEN_ETAG } from '@lumenize/mesh/client';
import type { QueueSubmission } from '../../../../packages/resources/src/frontend/debounce';
import type { Snapshot as WireSnapshot } from '../../../../packages/resources/src/snapshots';
import { resourceKeyOf, type MeshNodeAddress, type MeshNodeTarget, type ResourceKey } from '../../../../packages/resources/src/resource-key';
import { InvalidArgumentError } from '@lumenize/mesh/client';
import { scriptedCopies } from './scripted-copies';

/** Per-resource server fact (what `Star.resources.transaction` resolves to per op), with the copy a
 *  refusal's batch brings written beside it (`scripted-copies.ts`). */
export type MockServerResult = ServerResourceResult & { snapshot?: Snapshot; tombstone?: Snapshot };

let versionCounter = 0;

export class MockClient implements StoreClient {
  // Call log — `txns` records each submitted resource (validFrom = baseline asserted,
  // value = coalesced submitted value).
  txns: Array<{ rt: string; rid: string; ifUnchangedSince: string; value: unknown }> = [];
  subscribes: Array<{ rt: string; rid: string; node?: string }> = [];
  unsubscribes: Array<{ rt: string; rid: string; node?: string }> = [];
  /** Local writes the store routed to another mesh node's half. */
  writesAt: Array<{ rt: string; rid: string; node: string }> = [];
  /** The page's own address, which a test sets before it simulates `connected`; the store reads it then. */
  ownAddress: MeshNodeAddress | undefined;
  /** Dedicated global-Profile channel recorders (kept SEPARATE from `subscribes`, which are resources). */
  profileSubscribes: Array<{ profileId: string }> = [];
  profileUnsubscribes: Array<{ profileId: string }> = [];

  /** Programmable per-submission server response. Default: commit with a fresh validFrom. */
  txnResponder: (sub: QueueSubmission) => MockServerResult =
    () => ({ result: 'committed', validFrom: `validFrom-auto-${versionCounter++}` });

  /** Programmable subscribe response (reject to exercise the auto-subscribe error path). Default: no
   *  answer yet, so the store holds what the test built; `null` would say the host holds nothing. */
  subscribeResponder: (rt: string, rid: string) => Promise<unknown> = () => new Promise(() => {});
  /** Programmable profile-subscribe response. Default: the never-written profile, as a real Profile answers one. */
  profileSubscribeResponder: (profileId: string) => Promise<unknown> =
    async () => ({ value: {}, meta: { eTag: NEVER_WRITTEN_ETAG } });

  /** Answers a whole batch in place of `txnResponder`: one that never settles, throws, or says the
   *  page's ontology is stale. */
  batchResponder: ((subs: QueueSubmission[]) => Promise<ServerBatchResponse>) | undefined;
  /** Answers the batch after a refused write in place of the copies the script wrote. */
  serverCopiesResponder: ((refused: RefusedResource[], latestMoment: string | undefined) => Promise<Map<string, ServerCopy>>) | undefined;

  connectionState: ConnectionState = 'disconnected';

  #adapter: NebulaStoreAdapter | null = null;
  #engine: ConflictOutcomeEngine;
  #copies = scriptedCopies();
  #connHandler: ((state: ConnectionState) => void) | null = null;
  /** How many times the factory opened the tree's query, and the `ready` a test has it answer. */
  treeOpens = 0;
  treeReady: Promise<void> = Promise.resolve();
  /** The reader the factory handed over for its store's `_OrgNode` entries. */
  treeSource: (() => unknown) | null = null;
  #profileHandler: ((profileId: string, snapshot: ProfileChannelSnapshot) => void) | null = null;
  #holdHandler: ((typeName: string, resourceId: string, held: boolean) => void) | null = null;
  /** The ids a simulated live query holds. */
  readonly heldByQuery = new Set<string>();

  constructor(opts: { quietMs?: number; maxWaitMs?: number; timeoutMs?: number } = {}) {
    // Mirror NebulaClient: instantiate the engine over the bound adapter +
    // a recording submit. No custom `clone` — the adapter's readResource
    // returns toRaw'd values so the engine's default structuredClone works.
    this.#engine = createConflictOutcomeEngine({
      quietMs: opts.quietMs,
      maxWaitMs: opts.maxWaitMs,
      timeoutMs: opts.timeoutMs,
      submitBatch: (subs) => this.#submit(subs),
      serverCopies: (refused, latestMoment) => (this.serverCopiesResponder ?? this.#copies.serverCopies)(refused, latestMoment),
      readResource: (rt, rid) => this.#adapter!.readResource(rt, resourceKeyOf(undefined, rid)),
      // The engine's structural Snapshot is satisfied at runtime by the wire
      // Snapshot the adapter expects (same cast NebulaClient uses).
      applyServer: (rt, rid, snap) => this.#adapter!.applyServer(rt, resourceKeyOf(undefined, rid), snap as unknown as WireSnapshot),
      applyFanout: (rt, rid, snap) => this.#adapter!.applyFanout(rt, resourceKeyOf(undefined, rid), snap as unknown as WireSnapshot),
      applyAbsent: (rt, rid) => this.#adapter!.applyAbsent(rt, resourceKeyOf(undefined, rid)),
      applyCommit: (rt, rid, validFrom) => this.#adapter!.applyCommit(rt, resourceKeyOf(undefined, rid), validFrom),
      rollbackTo: (rt, rid, value) => this.#adapter!.rollbackTo(rt, resourceKeyOf(undefined, rid), value),
      applyResolvedValue: (rt, rid, value) => this.#adapter!.applyResolvedValue(rt, resourceKeyOf(undefined, rid), value),
      applyOptimistic: (rt, rid, value, validFrom, created) => this.#adapter!.applyOptimistic(rt, resourceKeyOf(undefined, rid), value, validFrom, created),
      detach: (value) => this.#adapter!.detach(value),
      onWriteRefused: (rt, rid, error, end) => this.#adapter!.onWriteRefused(rt, resourceKeyOf(undefined, rid), error, end),
    });
  }

  bindStore(adapter: NebulaStoreAdapter): void {
    this.#adapter = adapter;
  }

  onConnectionStateChange(handler: (state: ConnectionState) => void): void {
    this.#connHandler = handler;
  }

  /** Test helper: the Client's count of batches cut off changed, as `ClientResources` tells the store. */
  cutOff(count: number): void {
    this.#adapter!.onBatchesCutOff(count);
  }

  readonly orgTree = { open: (): Promise<void> => { this.treeOpens++; return this.treeReady; } };

  setTreeSource(source: (() => unknown) | null): void {
    this.treeSource = source;
  }

  /** As `ClientResources.resolveAddress`: a tier is cut from the page's own scope, and one the scope lacks throws. */
  resolveAddress(target?: MeshNodeTarget): MeshNodeAddress | undefined {
    if (target !== undefined && typeof target === 'string' && !['universe', 'galaxy', 'star'].includes(target)) {
      throw new InvalidArgumentError(`at takes a tier or a mesh node's address, and '${target}' is neither`);
    }
    const own = this.ownAddress;
    if (!own || target === undefined) return own;
    if (typeof target !== 'string') return target;
    const depth = { universe: 1, galaxy: 2, star: 3 }[target];
    const segments = own.instanceName.split('.');
    if (segments.length < depth) throw new InvalidArgumentError(`at('${target}') names a tier beneath this page's scope`);
    return { bindingName: target.toUpperCase(), instanceName: segments.slice(0, depth).join('.') };
  }

  /** Another mesh node's half: its subscribes are recorded with its address, and its pushes come through `simulateFanoutAt`. */
  at(target: MeshNodeTarget) {
    const address = this.resolveAddress(target)!;
    const node = `${address.bindingName}/${address.instanceName}`;
    return {
      isHeldByQuery: (): boolean => false,
      isSubscribed: (): boolean => false,
      flush: (): void => {},
      resources: {
        write: (rt: string, rid: string): void => { this.writesAt.push({ rt, rid, node }); },
        subscribe: (rt: string, rid: string): ResourceSubscription => {
          this.subscribes.push({ rt, rid, node });
          let disposed = false;
          return {
            snapshot: new Promise<never>(() => {}),
            onChange: (): void => {},
            [Symbol.dispose]: (): void => { if (!disposed) { disposed = true; this.unsubscribes.push({ rt, rid, node }); } },
          };
        },
      },
    };
  }

  /** Test helper: a push from another mesh node, written as the real client's adapter call writes it. */
  simulateFanoutAt(node: MeshNodeAddress, rt: string, rid: string, snapshot: Snapshot): void {
    this.#adapter!.applyFanout(rt, resourceKeyOf(node, rid) as ResourceKey, snapshot as unknown as WireSnapshot);
  }

  onQueryHoldChange(handler: (typeName: string, resourceId: string, held: boolean) => void): void {
    this.#holdHandler = handler;
  }

  isHeldByQuery(resourceId: string): boolean {
    return this.heldByQuery.has(resourceId);
  }

  /** The resources a test says the page subscribed to itself, outside any component. */
  readonly subscribedByPage = new Set<string>();
  isSubscribed(_resourceType: string, resourceId: string): boolean {
    return this.subscribedByPage.has(resourceId);
  }

  /** Test helper: simulate a live query coming to hold a resource, or the last one letting it go. */
  simulateQueryHold(typeName: string, resourceId: string, held: boolean): void {
    if (held) this.heldByQuery.add(resourceId); else this.heldByQuery.delete(resourceId);
    this.#holdHandler?.(typeName, resourceId, held);
  }

  onProfileUpdate(handler: (profileId: string, snapshot: ProfileChannelSnapshot) => void): void {
    this.#profileHandler = handler;
  }

  subscribeProfile(profileId: string): ProfileSubscription {
    this.profileSubscribes.push({ profileId });
    const snapshot = this.profileSubscribeResponder(profileId) as Promise<never>;
    let disposed = false;
    return {
      snapshot,
      [Symbol.dispose]: (): void => {
        if (disposed) return;
        disposed = true;
        this.profileUnsubscribes.push({ profileId });
      },
    };
  }

  flush(rt?: string, rid?: string): void {
    this.#engine.flush(rt, rid);
  }

  dispose(): Promise<void> {
    return this.#engine.dispose();
  }

  /** The engine itself, for a test that awaits a `transaction()` over the store's values or
   *  registers a per-type handler, as `NebulaClient` does inside. */
  get engine(): ConflictOutcomeEngine {
    return this.#engine;
  }

  /** The engine's explicit-ops entry, which `client.resources.transaction(ops)` reaches. */
  transactionOps(ops: Parameters<ConflictOutcomeEngine['transactionOps']>[0]) {
    return this.#engine.transactionOps(ops);
  }

  readonly resources = {
    write: (rt: string, rid: string, opts?: { quietMs?: number; preWriteValue?: unknown }): void => {
      this.#engine.write(rt, rid, opts);
    },
    subscribe: (rt: string, rid: string): ResourceSubscription => {
      this.subscribes.push({ rt, rid });
      const snapshot = this.subscribeResponder(rt, rid) as Promise<never>;
      // As the real client's answer does: `null` says nothing holds the id, and the store says so.
      void snapshot.then((answer: unknown) => { if (answer === null) this.#engine.notifyAbsent(rt, rid); }, () => {});
      let disposed = false;
      return {
        snapshot,
        // The mock never ends a subscription; `nebula-client-denied.test.ts` drives the real client for that.
        onChange: (): void => {},
        [Symbol.dispose]: (): void => {
          if (disposed) return;
          disposed = true;
          this.unsubscribes.push({ rt, rid });
        },
      };
    },
    subscribeCurrent: (query: unknown) => this.#subscribeList(query),
    subscribeLatest: (query: unknown) => this.#subscribeList(query),
    subscribeDeleted: (query: unknown) => this.#subscribeList(query),
  };

  #subscribeList(query: unknown): never {
    this.subscribedQueries.push(query);
    return {
      ready: this.queryResponder(query), resourceIds: undefined, readError: undefined, moment: undefined,
      onChange: (): void => {}, [Symbol.dispose]: (): void => {},
    } as never;
  }

  /** A query the mock never answers: what `store.queryCurrent` does with an answer is driven on a real
   *  Client in `harness/scenarios/store-answers-in-values.ts`. */
  readonly subscribedQueries: unknown[] = [];

  /** What a query's `ready` does; a rejection is the refusal `store.queryCurrent` shows as `readError`. */
  queryResponder: (query: unknown) => Promise<void> = () => new Promise<void>(() => {});

  /** Test helper: the host refused a read of `(rt, rid)`, as the real client's `#endResource` tells the store. */
  simulateReadRefused(rt: string, rid: string, error: Error): void {
    this.#adapter!.applyError(rt, resourceKeyOf(undefined, rid), error);
  }

  /**
   * Test helper: simulate a server-side fanout push (drives hold-pending-fanouts). Unlike the real
   * client's `handleResourceUpdate`, it clears no `readError` first (`applyError`), which an entry the
   * mock writes never holds.
   */
  simulateFanout(rt: string, rid: string, snapshot: Snapshot): void {
    this.#engine.notifyFanout(rt, rid, snapshot);
  }

  /** Test helper: simulate a connection-state change (mirrors NebulaClient's wiring). */
  simulateConnectionState(state: ConnectionState): void {
    this.connectionState = state;
    this.#engine.setConnectionState(state);
    this.#connHandler?.(state);
  }

  /** Test helper: simulate a global-Profile delivery (subscribeProfile snapshot / fanout). */
  simulateProfileFanout(profileId: string, snapshot: ProfileChannelSnapshot): void {
    this.#profileHandler?.(profileId, snapshot);
  }

  #submit(subs: QueueSubmission[]): Promise<ServerBatchResponse> {
    for (const s of subs) {
      this.txns.push({ rt: s.rt, rid: s.rid, ifUnchangedSince: s.ifUnchangedSince, value: s.value });
    }
    if (this.batchResponder) return this.batchResponder(subs).then((r) => this.#copies.split(r, subs.map((s) => s.rid)));
    return Promise.resolve(this.#copies.split({ resources: subs.map((s) => this.txnResponder(s)) }, subs.map((s) => s.rid)));
  }

  reset(): void {
    this.txns = [];
    this.subscribes = [];
    this.unsubscribes = [];
    this.profileSubscribes = [];
    this.profileUnsubscribes = [];
  }
}
