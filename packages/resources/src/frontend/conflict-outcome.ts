/**
 * Conflict / outcome state machine. Doc-as-spec:
 * `website/docs/nebula/api-reference.md` § TransactionOutcome /
 * TransactionResourceResolution / ConflictResolverVerdict.
 *
 * The engine turns server transaction responses into (a) what the await-site
 * sees: it resolves `{ kind: 'committed' }` when every op landed and rejects with
 * an Error otherwise (ADR-026), and (b) per-resource `TransactionResourceResolution`s delivered to handlers
 * (per-call layered over per-type over framework default `use-server`), while
 * driving optimistic-state effects (commit / rollback / repaint), telling the
 * store of a store write that did not commit (`onWriteRefused`), `use-this`
 * chains bounded by `maxRetries`, merge-base threading, and the
 * hold-pending-fanouts contract.
 *
 * It builds ON `createDebounceQueue` (submission timing, version chain,
 * serial-per-resource occupancy, in-flight timeout, connection gating,
 * reconnect replay) — the engine is the queue's `onCommitted`/`onNonCommit`
 * consumer and drives conclusions through the `NonCommitApi`. Invariant 7
 * (async resolver suspends the timeout) holds by construction: the queue
 * cancels the in-flight timer when the outcome arrives, before the resolver
 * runs, and arms a fresh one on each re-submission.
 *
 * The server is strictly atomic (all-or-nothing), so a batch either commits
 * whole or not at all. The await-site's Promise resolves `'committed'` only when
 * every op landed with the caller's value, a merged one included. It rejects with
 * `TransactionRefusedError`, carrying each op's fate, when an op was refused, a
 * conflict was settled for the server's value or left to a person, or retries ran
 * out; with a `TimeoutError`, the send's own Error, or `OntologyStaleError` for a
 * failure of the whole transaction. A `use-this` verdict resends the WHOLE batch,
 * since nothing committed, and a sound op stays painted while a handler decides.
 */
import {
  createDebounceQueue,
  isQueueSignal,
  DEFAULT_TIMEOUT_MS,
  type NonCommitEntry,
  type QueueSignal,
  type QueueSubmission,
} from './debounce';
import type { ConflictResolverVerdict } from './text-merge';
import { InvalidArgumentError, createTimeoutError } from '@lumenize/mesh/client';
import { OntologyStaleError, TransactionRefusedError } from '../errors';
import type { PermissionTier } from '../org-ops';
import { resourceKey } from '../resource-key';

export interface Snapshot {
  value: unknown;
  meta: { validFrom: string; [k: string]: unknown };
}

/** Per-resource resolution (api-reference § TransactionResourceResolution). */
export type TransactionResourceResolution =
  | {
      kind: 'conflict-pending';
      /** The op's value, and the moment its write named. */
      local: { value: unknown; ifUnchangedSince: string };
      server: Snapshot;
      /** The value the store held at that moment, which `local` diverged from. */
      base: { value: unknown; ifUnchangedSince: string };
      context: { bindings: Map<string, HTMLElement[]> }; // bindings deferred-post-5.3.7; empty Map in 5.3.7
    }
  /** `value` is what landed: the op's own value, or a handler's merged one. A delete has none. */
  | { kind: 'committed'; validFrom: string; value: unknown }
  | { kind: 'use-server'; snapshot: Snapshot }
  | { kind: 'human-in-the-loop'; snapshot: Snapshot }
  | { kind: 'retries-exhausted'; snapshot: Snapshot; attempts: number }
  | { kind: 'validation-failed'; errors: unknown }
  /** The writer lacks `permission` at `nodeId`, which `PermissionDeniedError` carries as its
   *  `tier` (ADR-008). */
  | { kind: 'permission-denied'; nodeId: string; permission: PermissionTier }
  /** Not written, because another op of the batch was refused. A sound op rolls back to the value
   *  at the version it named; a conflict its handler was merging takes the server's value. */
  | { kind: 'sibling-refused' }
  /** The resource is deleted. `tombstone` is its latest snapshot, which the store now holds. */
  | { kind: 'deleted'; tombstone: Snapshot };

type ResourceMap = Record<string, TransactionResourceResolution>;

/**
 * What `transaction` resolves with (api-reference § TransactionOutcome): every op committed. Any
 * other end rejects (ADR-026), so the line after the `await` can assume the write landed.
 */
export type TransactionOutcome = { kind: 'committed'; resources: ResourceMap };

export type ResourceHandler = (
  resourceId: string,
  resolution: TransactionResourceResolution,
) => ConflictResolverVerdict | undefined | void | Promise<ConflictResolverVerdict | undefined | void>;

/** What the server answers per submitted resource. A `conflict` or `deleted` refusal names the
 *  resource alone: the engine asks {@link ConflictOutcomeEngineConfig.catchUp} for its copy. */
export type ServerResourceResult = (
  | { result: 'committed'; validFrom: string }
  | { result: 'conflict' }
  | { result: 'validation-failed'; errors: unknown }
  | { result: 'permission-denied'; nodeId: string; permission: PermissionTier }
  /** The host named no error for this op: another op of the atomic batch sank it. */
  | { result: 'sibling-refused' }
  | { result: 'deleted' }
) & {
  /** The moment a batch the conflict check refused was refused at: the host's latest moment, or
   *  the tab's where the tab decided the batch unsent. The queue keeps nothing of a batch's answer
   *  but its ops' results, so it rides each one. */
  latestMoment?: string;
};

export type ServerBatchResponse =
  | { resources: ServerResourceResult[] }
  | { ontologyStale: { clientVersion: string; currentVersion: string } };

/**
 * A single operation in an explicit `transactionOps` batch — mirrors the
 * server's `OperationDescriptor` (api-reference § resources.transaction). The
 * engine carries it opaquely onto the queue submission (`QueueSubmission.op`)
 * and hands it to `submitBatch`, which turns it into the wire op. `ifUnchangedSince` is the
 * stashed/explicit baseline; when omitted the engine auto-derives it from the
 * local store (a `create` uses no baseline — it asserts non-existence).
 */
export type EngineOp =
  | { op: 'create'; typeName: string; nodeId: string; value: unknown }
  | { op: 'update'; typeName: string; value: unknown; ifUnchangedSince?: string }
  | { op: 'move'; typeName: string; nodeId: string; ifUnchangedSince?: string }
  | { op: 'delete'; typeName: string; ifUnchangedSince?: string }
  | { op: 'undelete'; typeName: string; value?: unknown; ifUnchangedSince?: string };

/**
 * The value an op sends, boxed so a sent `undefined` differs from none: a create's or an update's,
 * an undelete's when it names one, and none for a move or a delete. An undelete that names none
 * writes its tombstone's value.
 */
export function valueSentBy(op: { op: EngineOp['op']; value?: unknown }): { value: unknown } | undefined {
  return op.op === 'create' || op.op === 'update' || (op.op === 'undelete' && op.value !== undefined)
    ? { value: op.value } : undefined;
}

/** What a `create` names beyond its value: the node the resource attaches to, and its type. */
export type CreatedMeta = { nodeId: string; typeName: string };

/**
 * How a store write ended without committing, for {@link ConflictOutcomeEngineConfig.onWriteRefused}.
 * `refused` is an op the mesh node refused, whose Error is a `TransactionRefusedError` holding its
 * fate; every other kind failed the whole transaction, and its Error is that transaction's own.
 */
export type WriteRefusedEnd = 'timeout' | 'send-failed' | 'no-copy' | 'unrecognized' | 'stale' | 'parked' | 'refused';
const DEFAULT_MAX_RETRIES = 5;
/** Baseline placeholder a `create` carries (it asserts non-existence; the wire
 *  op names no version, so `submitBatch` ignores this). Lets the queue's baseline
 *  gate pass for a resource that isn't in the local store yet. */
const CREATE_SENTINEL = '__lumenize_create__';

/** A resource the conflict check refused, as the engine asks for the server's copy of it:
 *  `ifUnchangedSince` is the moment its op named, absent for a create. */
export type RefusedResource = { rt: string; rid: string; ifUnchangedSince?: string };

/** The server's copy of a refused resource, or the node of one its writer no longer reads. */
export type ServerCopy = Snapshot | { deniedNodes: string[] };

export interface ConflictOutcomeEngineConfig {
  /** Spells the key a resource is kept under, from its id: the Client's `resourceKey` for the mesh
   *  node this serves. Absent, the key is the Client's own mesh node's. */
  keyOf?: (rid: string) => string;
  /** The server (mock in tests). A throw rejects the transaction with the Error thrown. `signal`
   *  aborts once the engine stops waiting for this send; the send sets no time limit of its own. */
  submitBatch: (subs: QueueSubmission[], signal: AbortSignal) => Promise<ServerBatchResponse>;
  /**
   * The server's copy of each resource a batch's conflict check refused, by its id, once the tab
   * holds what the host held at `latestMoment`. The engine awaits it after the queue settled the
   * batch, so the batch's keys stay occupied and no in-flight timeout runs. A rejection, or a
   * resource it brings no copy of, fails the transaction as a failed send does.
   */
  catchUp: (refused: RefusedResource[], latestMoment: string | undefined) => Promise<Map<string, ServerCopy>>;
  /** Read the CURRENT (optimistic) resource state from the store. */
  readResource: (rt: string, rid: string) => { value: unknown; validFrom?: string };
  /** Store effects (the factory writes through 'remote'/'rollback' contexts in v3). */
  applyServer: (rt: string, rid: string, snapshot: Snapshot) => void;
  applyCommit: (rt: string, rid: string, validFrom: string) => void;
  rollbackTo: (rt: string, rid: string, value: unknown) => void;
  applyFanout: (rt: string, rid: string, snapshot: Snapshot) => void;
  /** The host holds nothing under the id: the entry reads `null`. Optional: a store with no entry
   *  to mark needs none. */
  applyAbsent?: (rt: string, rid: string) => void;
  /** Paint a `use-this` verdict value — it's a fresh optimistic write at the
   *  server baseline (the merged text must be visible while its re-submission
   *  is in flight, and stays painted when that re-submission commits). */
  applyResolvedValue: (rt: string, rid: string, value: unknown) => void;
  /** Paint an explicit `transactionOps` op value + seed its baseline version
   *  (the create/update path; a move, a delete and an undelete don't paint). The store slot is created
   *  for a `create`. Rollback restores the pre-paint base captured by the
   *  engine. Optional: omit it if only the debounced `write`/`transaction`
   *  paths are used (the engine's own unit harness does not exercise it). A `create` also hands
   *  over where the resource attaches, so the entry's `meta` names its node before any push does. */
  applyOptimistic?: (rt: string, rid: string, value: unknown, validFrom: string, created?: CreatedMeta) => void;
  /** Returns an op's value with nothing of the store left in it. A page builds an update from what it
   *  read, `{ ...list, title }`, and the store's nested values are proxies no clone accepts.
   *  Optional: a store that hands out plain values needs none. */
  detach?: (value: unknown) => unknown;
  /**
   * A store write ended without committing, and was not a lost conflict. Called only for a write
   * the page did not await, after its key concluded; a throw is logged and changes nothing. A write
   * awaited through `transaction()` rejects to its caller instead. Optional: a store that shows
   * nothing needs none.
   */
  onWriteRefused?: (rt: string, rid: string, error: Error, end: WriteRefusedEnd) => void;
  /** Where a throw from `onWriteRefused` is logged; `console.error` when absent. */
  logError?: (message: string, data: Record<string, unknown>) => void;
  quietMs?: number;
  maxWaitMs?: number;
  timeoutMs?: number;
  clone?: (v: unknown) => unknown;
}

interface TxContext {
  resolutions: ResourceMap;
  expected: number;
  concluded: number;
  resolve: (o: TransactionOutcome) => void;
  reject: (e: Error) => void;
  /** How many times a `use-this` merge has resent this transaction's batch. */
  mergeRounds: number;
  /** Positional per-call handler (the `transaction` update-from-store path + the
   *  engine's own tests). Fires for every resource in the batch. */
  perCallHandler?: ResourceHandler;
  /** Keyed-by-`rid` per-call handlers (the public `transactionOps` path,
   *  api-reference § onTransactionResourceResolution): a resource's entry
   *  layers in front of its per-type handler; absent resources fall through.
   *  Takes precedence over `perCallHandler` for its own `rid`. */
  perCallHandlers?: Record<string, ResourceHandler>;
  perCallMaxRetries?: number;
  /** First transaction-wide failure wins; the Promise rejects with it in place of the per-op rollup. */
  transactionWide?: Error;
  /** The moment the round that ended the transaction was refused at by the conflict check, the
   *  host's or the tab's ({@link ServerResourceResult}); absent when that round's refusal was any
   *  other. */
  latestMoment?: string;
}

export function createConflictOutcomeEngine(config: ConflictOutcomeEngineConfig) {
  const perType = new Map<string, { handler: ResourceHandler; maxRetries?: number }>();
  /** Per-key use-this re-submission count for the ACTIVE chain (serial per resource ⇒ one chain at a time). */
  const chainAttempts = new Map<string, number>();
  /** Hold-pending-fanouts (invariant 8): latest held snapshot per key while the resource has pending optimistic state. */
  const heldFanouts = new Map<string, Snapshot>();
  /** The newest version this client knows per key — heard in a fanout, taken from a conflict, or
   *  committed itself — and how to put it back. A commit answered with an older moment, a repeat
   *  recognized at the moment it first committed, must not move the store back past it. */
  const newestKnown = new Map<string, { validFrom: string; restore: () => void }>();
  const noteKnown = (key: string, validFrom: string, restore: () => void): void => {
    const known = newestKnown.get(key);
    if (!known || validFrom > known.validFrom) newestKnown.set(key, { validFrom, restore });
  };
  // What the engine hands the store is a copy: the store keeps it, and an edit made after a
  // rollback would otherwise change the base the key's next refusal rolls back to.
  const cloneValue = config.clone ?? ((v: unknown) => (v === undefined ? undefined : structuredClone(v)));

  // One key per resource, the Client's own spelling of it: the type is no part of a resource's identity.
  const resourceKeyFor = config.keyOf ?? ((rid: string) => resourceKey(undefined, rid));
  const keyOf = (_rt: string, rid: string) => resourceKeyFor(rid);

  const queue = createDebounceQueue({
    keyOf: resourceKeyFor,
    quietMs: config.quietMs,
    maxWaitMs: config.maxWaitMs,
    timeoutMs: config.timeoutMs,
    clone: config.clone,
    readResource: config.readResource,
    submit: async (subs, signal) => {
      const resp = await config.submitBatch(subs, signal); // a throw → queue's infrastructure-error signal
      if ('ontologyStale' in resp) return subs.map(() => ({ ontologyStale: resp.ontologyStale }));
      return resp.resources;
    },
    interpretCommit: (o) =>
      typeof o === 'object' && o !== null && (o as { result?: string }).result === 'committed'
        ? (o as { validFrom: string }).validFrom
        : null,
    onCommitted: (s, validFrom, context) => {
      config.applyCommit(s.rt, s.rid, validFrom);
      noteKnown(keyOf(s.rt, s.rid), validFrom, () => {
        config.applyResolvedValue(s.rt, s.rid, cloneValue(s.value));
        config.applyCommit(s.rt, s.rid, validFrom);
      });
      const resolution: TransactionResourceResolution = { kind: 'committed', validFrom, value: landedValue(s) };
      void deliverTerminal(context as TxContext | undefined, s, resolution).then(() => {
        conclude(context as TxContext | undefined, s, resolution, 'drop-held');
      });
    },
    onNonCommitBatch: (entries, context) => {
      void handleBatch(entries, context as TxContext | undefined);
    },
  });

  /** What a committed op landed: its value, or nothing for a delete. */
  function landedValue(s: QueueSubmission): unknown {
    return (s.op as EngineOp | undefined)?.op === 'delete' ? undefined : s.value;
  }

  // ─── Outcome handling, one settled batch at a time ─────────────────────────

  /**
   * Decide a settled batch that did not commit. A failure of the whole transaction ends each op at
   * once. A refused op concludes at once. Every conflicting op's handler is then asked for a
   * verdict, while the batch's sound ops stay painted. When every verdict is `use-this`, nothing was
   * refused and the retry budget allows, the WHOLE batch goes again: each merged op with its merged
   * value at the server's version, and each sound op with its own op at its own version. Otherwise
   * each conflict concludes by its verdict, except that a merge the batch cannot resend takes the
   * server's value as `sibling-refused`, and the sound ops roll back as `sibling-refused`.
   */
  async function handleBatch(entries: NonCommitEntry[], ctx: TxContext | undefined): Promise<void> {
    // Each round replaces the last one's, so a merge refused for validation ends with none.
    const latestMoment = latestMomentOf(entries);
    if (ctx) ctx.latestMoment = latestMoment;
    const copies = await serverCopies(entries, latestMoment);
    const conflicts: Array<{ e: NonCommitEntry; snapshot: Snapshot }> = [];
    const siblings: NonCommitEntry[] = [];
    let refused = false;
    for (const e of entries) {
      const { outcome } = e;
      if (isQueueSignal(outcome)) {
        endWithSignal(e, outcome, ctx, outcome.queueSignal === 'timeout' ? 'timeout' : 'send-failed');
        continue;
      }
      if (typeof outcome === 'object' && outcome !== null && 'ontologyStale' in outcome) {
        endStale(e, (outcome as { ontologyStale: { clientVersion: string; currentVersion: string } }).ontologyStale, ctx);
        continue;
      }
      if (copies instanceof Error) {
        endWithSignal(e, { queueSignal: 'infrastructure-error', error: copies }, ctx, 'no-copy');
        continue;
      }
      const r = outcome as ServerResourceResult;
      if (r.result === 'conflict' || r.result === 'deleted') {
        // The copy decides, not the refusal's kind: a resource deleted since and undeleted by the
        // time the catch-up read it is a conflict, and one deleted since a conflict is deleted.
        const copy = copies.get(e.submission.rid);
        if (!copy) {
          // A catch-up that fails is tried again until the Client stops, so this one succeeded and
          // its host held nothing at the id it refused: an answer no handler can merge against.
          endWithSignal(e, { queueSignal: 'infrastructure-error', error: new Error(`The catch-up after a refused write brought no copy of ${e.submission.rid}`) }, ctx, 'no-copy');
          continue;
        }
        if ('deniedNodes' in copy) {
          refused = true;
          await endRefused(e, { result: 'permission-denied', nodeId: copy.deniedNodes[0]!, permission: 'read' }, ctx, latestMoment);
          continue;
        }
        // The copy is at least as new as any fanout held before this response, so it supersedes
        // the hold. This is THE drop mechanism for every conflict-derived conclusion: a resend
        // that then times out must roll back to the server's value, NOT resurface the stale
        // pre-conflict snapshot (the "conflict supersedes a held fanout" test).
        heldFanouts.delete(keyOf(e.submission.rt, e.submission.rid));
        if (copy.meta.deleted === true) {
          refused = true;
          await endDeleted(e, copy, ctx, latestMoment);
          continue;
        }
        conflicts.push({ e, snapshot: copy });
      } else if (r.result === 'sibling-refused') {
        siblings.push(e);
      } else {
        refused = true;
        await endRefused(e, r, ctx, latestMoment);
      }
    }

    if (conflicts.length > 0) {
      const verdicts = await Promise.all(conflicts.map(async ({ e, snapshot }) =>
        (await dispatchConflictVerdict(ctx, e.submission, {
          kind: 'conflict-pending',
          local: { value: e.submission.value, ifUnchangedSince: e.submission.ifUnchangedSince },
          server: snapshot,
          // The value at the moment the op named, which `local` diverged from
          base: { value: e.submission.base, ifUnchangedSince: e.submission.ifUnchangedSince },
          context: { bindings: new Map() },
        })) ?? { kind: 'use-server' as const }));
      const used = roundsUsed(ctx, conflicts[0]!.e.submission);
      const merges = verdicts.every((v) => v.kind === 'use-this');
      if (merges && !refused && used < maxRetriesFor(ctx, conflicts.map((c) => c.e.submission))) {
        countRound(ctx, conflicts[0]!.e.submission, used);
        // Paint each merged value (a fresh optimistic write at the server baseline), then resend the
        // batch; each merged op's base re-anchors to the server snapshot. Fresh timeout.
        const resend = conflicts.map(({ e, snapshot }, i) => {
          const value = (verdicts[i] as { value: unknown }).value;
          config.applyResolvedValue(e.submission.rt, e.submission.rid, value);
          return { api: e.api, ifUnchangedSince: snapshot.meta.validFrom, value, base: snapshot.value };
        });
        queue.resubmitTogether([
          ...resend,
          ...siblings.map(({ api, submission: s }) => ({
            api, ifUnchangedSince: s.ifUnchangedSince, value: s.value, base: s.base, op: s.op,
          })),
        ]);
        return;
      }
      for (const [i, { e, snapshot }] of conflicts.entries()) {
        const verdict = verdicts[i]!;
        if (verdict.kind === 'use-server') await endUseServer(e, snapshot, ctx);
        else if (verdict.kind === 'human-in-the-loop') await endHumanInTheLoop(e, snapshot, ctx, latestMoment);
        else if (merges && !refused) await endRetriesExhausted(e, snapshot, used, ctx, latestMoment);
        // A merge another op of the batch sank: the server's value is what stands.
        else await endMergeSunk(e, snapshot, ctx, latestMoment);
      }
    }
    for (const e of siblings) await endSiblingRefused(e, ctx, latestMoment);
  }

  /**
   * The server's copy of each resource the conflict check refused in `entries`, from the Client's
   * catch-up, or the Error it failed with. Nothing is asked when none was refused that way.
   */
  async function serverCopies(entries: NonCommitEntry[], latestMoment: string | undefined): Promise<Map<string, ServerCopy> | Error> {
    const refused: RefusedResource[] = [];
    for (const { outcome, submission: s } of entries) {
      const result = (outcome as { result?: unknown } | null)?.result;
      if (result !== 'conflict' && result !== 'deleted') continue;
      refused.push(s.ifUnchangedSince === CREATE_SENTINEL ? { rt: s.rt, rid: s.rid } : { rt: s.rt, rid: s.rid, ifUnchangedSince: s.ifUnchangedSince });
    }
    if (refused.length === 0) return new Map();
    try {
      return await config.catchUp(refused, latestMoment);
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  /** A failure of the whole transaction: the queue's own timeout, which runs only while connected,
   *  or the send's own Error, which can arrive while disconnected (the Client stopped, say). Roll
   *  back to the asserted baseline's value, the capture the merge base uses. */
  function endWithSignal(e: NonCommitEntry, signal: QueueSignal, ctx: TxContext | undefined, end: WriteRefusedEnd): void {
    const s = e.submission;
    config.rollbackTo(s.rt, s.rid, cloneValue(s.base));
    const error = signal.queueSignal === 'timeout'
      ? createTimeoutError(`The transaction got no answer within ${config.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`)
      : signal.error;
    setTransactionWide(ctx, error);
    e.api.fail();
    conclude(ctx, s, undefined, 'apply-held'); // a held fanout is real news after a rollback
    refuseStoreWrite(ctx, s, error, end);
  }

  /** No rollback: the page is stale and the Client has already decided whether to reload
   *  (ClientResources' one stale handler); the rejection follows that decision. */
  function endStale(e: NonCommitEntry, info: { clientVersion: string; currentVersion: string }, ctx: TxContext | undefined): void {
    const error = new OntologyStaleError(info.clientVersion, info.currentVersion);
    setTransactionWide(ctx, error);
    e.api.fail();
    conclude(ctx, e.submission, undefined, 'drop-held'); // reload re-syncs; don't clobber the kept paint
    refuseStoreWrite(ctx, e.submission, error, 'stale');
  }

  /** An op refused on its own: a failed validation, a missing permission, a deleted resource. */
  async function endRefused(e: NonCommitEntry, r: ServerResourceResult, ctx: TxContext | undefined, latestMoment: string | undefined): Promise<void> {
    const s = e.submission;
    switch (r.result) {
      case 'validation-failed':
      case 'permission-denied': {
        const resolution: TransactionResourceResolution = r.result === 'validation-failed'
          ? { kind: 'validation-failed', errors: r.errors }
          : { kind: 'permission-denied', nodeId: r.nodeId, permission: r.permission };
        config.rollbackTo(s.rt, s.rid, cloneValue(s.base));
        await deliverTerminal(ctx, s, resolution);
        e.api.fail();
        conclude(ctx, s, resolution, 'apply-held');
        refuseStoreWrite(ctx, s, refusalOf(s, resolution, latestMoment), 'refused');
        return;
      }
      default:
        // Unknown shape: a bug in the layer below, which fails the transaction like a failed send,
        // so its Error stays plain.
        config.rollbackTo(s.rt, s.rid, cloneValue(s.base));
        const error = new Error(`unrecognized server result: ${JSON.stringify(r)}`);
        setTransactionWide(ctx, error);
        e.api.fail();
        conclude(ctx, s, undefined, 'apply-held');
        refuseStoreWrite(ctx, s, error, 'unrecognized');
    }
  }

  /** A resource deleted by the time the catch-up read it: a refusal, never a conflict, so no
   *  resolver runs and nothing is sent again. The store takes the tombstone, which is what a read
   *  by id answers. */
  async function endDeleted(e: NonCommitEntry, tombstone: Snapshot, ctx: TxContext | undefined, latestMoment: string | undefined): Promise<void> {
    const s = e.submission;
    const resolution: TransactionResourceResolution = { kind: 'deleted', tombstone };
    config.applyServer(s.rt, s.rid, tombstone);
    await deliverTerminal(ctx, s, resolution);
    e.api.fail();
    conclude(ctx, s, resolution, 'drop-held');
    refuseStoreWrite(ctx, s, refusalOf(s, resolution, latestMoment), 'refused');
  }

  async function endUseServer(e: NonCommitEntry, snapshot: Snapshot, ctx: TxContext | undefined): Promise<void> {
    const s = e.submission;
    config.applyServer(s.rt, s.rid, snapshot);
    noteKnown(keyOf(s.rt, s.rid), snapshot.meta.validFrom, () => config.applyServer(s.rt, s.rid, snapshot));
    // A lost conflict: the field shows the other person's value, and nothing is wrong.
    const resolution: TransactionResourceResolution = { kind: 'use-server', snapshot };
    await deliverTerminal(ctx, s, resolution);
    e.api.accept(snapshot);
    conclude(ctx, s, resolution, 'drop-held');
  }

  /** The person's value stays painted, and the app owns the follow-up. The baseline still advances
   *  to the server snapshot, so a later edit submits at the server's version with the server value
   *  as its base. */
  async function endHumanInTheLoop(e: NonCommitEntry, snapshot: Snapshot, ctx: TxContext | undefined, latestMoment: string | undefined): Promise<void> {
    const resolution: TransactionResourceResolution = { kind: 'human-in-the-loop', snapshot };
    await deliverTerminal(ctx, e.submission, resolution);
    e.api.accept(snapshot);
    conclude(ctx, e.submission, resolution, 'drop-held');
    refuseStoreWrite(ctx, e.submission, refusalOf(e.submission, resolution, latestMoment), 'parked');
  }

  async function endRetriesExhausted(e: NonCommitEntry, snapshot: Snapshot, attempts: number, ctx: TxContext | undefined, latestMoment: string | undefined): Promise<void> {
    const s = e.submission;
    const resolution: TransactionResourceResolution = { kind: 'retries-exhausted', snapshot, attempts };
    // Unified-rule rollback target: the value at the current baseline (for a chain, the previous
    // conflict's server snapshot).
    config.rollbackTo(s.rt, s.rid, cloneValue(s.base));
    await deliverTerminal(ctx, s, resolution);
    e.api.fail();
    conclude(ctx, s, resolution, 'drop-held');
    refuseStoreWrite(ctx, s, refusalOf(s, resolution, latestMoment), 'refused');
  }

  /** A merge whose batch ended without committing: the store takes the server's value, which is
   *  what stands, and the op's fate is another op's doing. */
  async function endMergeSunk(e: NonCommitEntry, snapshot: Snapshot, ctx: TxContext | undefined, latestMoment: string | undefined): Promise<void> {
    const s = e.submission;
    config.applyServer(s.rt, s.rid, snapshot);
    noteKnown(keyOf(s.rt, s.rid), snapshot.meta.validFrom, () => config.applyServer(s.rt, s.rid, snapshot));
    const resolution: TransactionResourceResolution = { kind: 'sibling-refused' };
    await deliverTerminal(ctx, s, resolution);
    e.api.accept(snapshot);
    conclude(ctx, s, resolution, 'drop-held');
    refuseStoreWrite(ctx, s, refusalOf(s, resolution, latestMoment), 'refused');
  }

  /** A sound op of a batch that ended without committing: rolled back, and its handler told why. */
  async function endSiblingRefused(e: NonCommitEntry, ctx: TxContext | undefined, latestMoment: string | undefined): Promise<void> {
    const s = e.submission;
    const resolution: TransactionResourceResolution = { kind: 'sibling-refused' };
    config.rollbackTo(s.rt, s.rid, cloneValue(s.base));
    await deliverTerminal(ctx, s, resolution);
    e.api.fail();
    conclude(ctx, s, resolution, 'apply-held');
    refuseStoreWrite(ctx, s, refusalOf(s, resolution, latestMoment), 'refused');
  }

  /** The Error a store write's entry holds for an op the mesh node refused: this op's fate alone,
   *  `retryable` by `settleTopLevel`'s rule, with the round's `latestMoment`. */
  function refusalOf(s: QueueSubmission, resolution: TransactionResourceResolution, latestMoment: string | undefined): TransactionRefusedError {
    const retryable = resolution.kind === 'retries-exhausted' || resolution.kind === 'sibling-refused';
    return new TransactionRefusedError({ [s.rid]: resolution }, { retryable, latestMoment });
  }

  /** Tell the store of a store write, one with no `ctx`, that ended without committing. Runs after
   *  the key concluded, so a throw here leaves nothing in flight. */
  function refuseStoreWrite(ctx: TxContext | undefined, s: QueueSubmission, error: Error, end: WriteRefusedEnd): void {
    if (ctx || !config.onWriteRefused) return;
    try {
      config.onWriteRefused(s.rt, s.rid, error, end);
    } catch (thrown) {
      (config.logError ?? ((m, d) => console.error(m, d)))('onWriteRefused threw', { rt: s.rt, rid: s.rid, end, error: thrown });
    }
  }

  /** The latest moment a round's refusal carries: every op of a batch the conflict check refused
   *  carries the same one, and an op of any other refusal none. */
  function latestMomentOf(entries: NonCommitEntry[]): string | undefined {
    for (const { outcome } of entries) {
      const moment = (outcome as { latestMoment?: unknown } | null)?.latestMoment;
      if (typeof moment === 'string') return moment;
    }
    return undefined;
  }

  /** Merge rounds a batch has used: the transaction's, or for a debounced write its one key's chain. */
  function roundsUsed(ctx: TxContext | undefined, s: QueueSubmission): number {
    return ctx ? ctx.mergeRounds : (chainAttempts.get(keyOf(s.rt, s.rid)) ?? 0);
  }

  function countRound(ctx: TxContext | undefined, s: QueueSubmission, used: number): void {
    if (ctx) ctx.mergeRounds = used + 1;
    else chainAttempts.set(keyOf(s.rt, s.rid), used + 1);
  }

  /** The batch's retry budget: the call's, else the smallest per-type budget among its conflicts,
   *  else the default. */
  function maxRetriesFor(ctx: TxContext | undefined, conflicting: QueueSubmission[]): number {
    if (ctx?.perCallMaxRetries !== undefined) return ctx.perCallMaxRetries;
    const perTypeBudgets = conflicting
      .map((s) => perType.get(s.rt)?.maxRetries)
      .filter((n): n is number => n !== undefined);
    return perTypeBudgets.length > 0 ? Math.min(...perTypeBudgets) : DEFAULT_MAX_RETRIES;
  }

  /** conflict-pending verdict chain: per-call → per-type → framework default (first non-undefined wins). */
  async function dispatchConflictVerdict(
    ctx: TxContext | undefined,
    s: QueueSubmission,
    pending: TransactionResourceResolution,
  ): Promise<ConflictResolverVerdict | undefined> {
    const perCall = ctx?.perCallHandlers?.[s.rid] ?? ctx?.perCallHandler;
    for (const handler of [perCall, perType.get(s.rt)?.handler]) {
      if (!handler) continue;
      try {
        const verdict = await handler(s.rid, pending);
        if (verdict !== undefined && verdict !== null) return verdict as ConflictResolverVerdict;
      } catch {
        // Resolver error → fall through (framework default use-server), same
        // as the shipped client's fallback behavior.
      }
    }
    return undefined;
  }

  /** Terminal resolutions: per-call layers additively over per-type; returns ignored. */
  async function deliverTerminal(
    ctx: TxContext | undefined,
    s: QueueSubmission,
    resolution: TransactionResourceResolution,
  ): Promise<void> {
    const perCall = ctx?.perCallHandlers?.[s.rid] ?? ctx?.perCallHandler;
    for (const handler of [perCall, perType.get(s.rt)?.handler]) {
      if (!handler) continue;
      try {
        await handler(s.rid, resolution);
      } catch {
        // Terminal-handler errors don't affect the outcome.
      }
    }
  }

  // ─── Conclusion accounting + held-fanout disposition ──────────────────────

  function setTransactionWide(ctx: TxContext | undefined, error: Error): void {
    if (ctx && !ctx.transactionWide) ctx.transactionWide = error;
  }

  /**
   * Settle the await-site once every op has concluded: resolve `'committed'` when every op landed,
   * and otherwise reject with `TransactionRefusedError` carrying each op's fate. It carries
   * `retryable: true` only when every op that did not commit ran out of retries or was sunk by one
   * that did, since a repeat of the whole batch may then commit. A refusal, a conflict settled for
   * the server's value, and one left to a person make a blind resubmit pointless or harmful.
   */
  function settleTopLevel(ctx: TxContext): void {
    if (ctx.transactionWide) {
      ctx.reject(ctx.transactionWide);
      return;
    }
    const resources = ctx.resolutions;
    const notCommitted = Object.values(resources).filter((r) => r.kind !== 'committed');
    if (notCommitted.length === 0) {
      ctx.resolve({ kind: 'committed', resources });
      return;
    }
    const retryable = notCommitted.every((r) => r.kind === 'retries-exhausted' || r.kind === 'sibling-refused');
    ctx.reject(new TransactionRefusedError(resources, { retryable, latestMoment: ctx.latestMoment }));
  }

  function conclude(
    ctx: TxContext | undefined,
    s: QueueSubmission,
    resolution: TransactionResourceResolution | undefined,
    held: 'drop-held' | 'apply-held',
  ): void {
    const key = keyOf(s.rt, s.rid);
    chainAttempts.delete(key);
    // A commit answered with an older moment than a version this client already holds keeps the
    // later version and its value, so the next write names it. Only on an idle key: a buffered
    // edit was made over the older value, so it submits at the older version and conflicts.
    const known = newestKnown.get(key);
    if (resolution?.kind === 'committed' && known && known.validFrom > resolution.validFrom
        && queue.isIdle(s.rt, s.rid)) {
      heldFanouts.delete(key);
      known.restore();
      queue.noteRemoteSnapshot(s.rt, s.rid);
    }
    const heldSnapshot = heldFanouts.get(key);
    if (heldSnapshot) {
      // A push held at the commit's own moment is the server's copy of this commit. It carries
      // what only the server writes, such as `meta.recordedClaims`, so it is applied, not dropped.
      if (resolution?.kind === 'committed' && heldSnapshot.meta.validFrom === resolution.validFrom
          && queue.isIdle(s.rt, s.rid)) {
        heldFanouts.delete(key);
        config.applyFanout(s.rt, s.rid, heldSnapshot);
        queue.noteRemoteSnapshot(s.rt, s.rid);
      } else if (held === 'drop-held') {
        heldFanouts.delete(key);
      } else if (queue.isIdle(s.rt, s.rid)) {
        heldFanouts.delete(key);
        config.applyFanout(s.rt, s.rid, heldSnapshot);
        queue.noteRemoteSnapshot(s.rt, s.rid);
      }
      // else: still pending/buffered — keep holding.
    }
    if (!ctx) return;
    if (resolution) ctx.resolutions[s.rid] = resolution;
    ctx.concluded++;
    if (ctx.concluded >= ctx.expected) settleTopLevel(ctx);
  }

  // ─── Public API ───────────────────────────────────────────────────────────

  /** Debounced write entry (the synced-state middleware in v3). */
  function write(rt: string, rid: string, opts: { quietMs?: number; preWriteValue?: unknown } = {}): void {
    queue.write(rt, rid, opts);
  }

  /** Explicit transaction over current store values for `keys`. Resolves only when every op
   *  committed, and rejects otherwise (ADR-026). */
  function transaction(
    keys: Array<{ rt: string; rid: string }>,
    opts: { onTransactionResourceResolution?: ResourceHandler; maxRetries?: number } = {},
  ): Promise<TransactionOutcome> {
    return new Promise<TransactionOutcome>((resolve, reject) => {
      // A member with no local baseline can't submit — fail fast instead of hanging the promise
      // (explicitBatch would silently drop the batch).
      for (const { rt, rid } of keys) {
        if (config.readResource(rt, rid).validFrom === undefined) {
          reject(new InvalidArgumentError(`no baseline version for ${rt}:${rid} (never subscribed)`));
          return;
        }
      }
      const ctx: TxContext = {
        resolutions: {},
        expected: keys.length,
        concluded: 0,
        resolve,
        reject,
        mergeRounds: 0,
        perCallHandler: opts.onTransactionResourceResolution,
        perCallMaxRetries: opts.maxRetries,
      };
      queue.explicitBatch(keys, ctx);
    });
  }

  /**
   * The public `client.resources.transaction(ops)` entry: arbitrary
   * `create`/`update`/`move`/`delete`/`undelete` ops keyed by `resourceId`. Resolves only when every op
   * committed, and rejects otherwise (ADR-026).
   *
   * Unlike `transaction` (update-from-store, for already-subscribed resources),
   * each op carries its own value/baseline, so this path supports creates (no
   * store baseline — a `CREATE_SENTINEL` lets the queue's baseline gate pass)
   * and stashed-version updates. It paints each create/update value optimistically
   * (so the UI reflects it immediately), captures the pre-paint value as the
   * rollback/merge `base` (the value at first divergence), records the op on the
   * submission for `submitBatch` to turn into the wire op, and stages all ops
   * as one atomic `explicitBatch`.
   */
  function transactionOps(
    ops: Record<string, { rt: string } & EngineOp>,
    opts: {
      onTransactionResourceResolution?: Record<string, ResourceHandler>;
      maxRetries?: number;
    } = {},
  ): Promise<TransactionOutcome> {
    return new Promise<TransactionOutcome>((resolve, reject) => {
      const clone = config.clone ?? ((v: unknown) => v);
      // Every op's version is known before any op paints, so a refused batch leaves nothing painted:
      // an op other than a create with no stashed version and no local baseline names no version.
      // An undelete's baseline is the tombstone the store holds.
      const baselines = new Map<string, string>();
      for (const [rid, op] of Object.entries(ops)) {
        const baselineValidFrom =
          op.op === 'create'
            ? CREATE_SENTINEL
            : op.ifUnchangedSince !== undefined
              ? op.ifUnchangedSince
              : config.readResource(op.rt, rid).validFrom;
        if (baselineValidFrom === undefined) {
          reject(new InvalidArgumentError(
            `can't auto-derive ifUnchangedSince for (${op.typeName}, ${rid}) — not in local store; pass ifUnchangedSince explicitly or subscribe first`,
          ));
          return;
        }
        baselines.set(rid, baselineValidFrom);
      }
      const items: Array<{ rt: string; rid: string; ifUnchangedSince: string; base: unknown; value?: unknown; op: EngineOp }> = [];
      for (const [rid, given] of Object.entries(ops)) {
        const sent = valueSentBy(given);
        const value = sent && config.detach ? config.detach(sent.value) : sent?.value;
        const op = sent && config.detach ? { ...given, value } : given;
        const rt = op.rt;
        const current = config.readResource(rt, rid);
        const baselineValidFrom = baselines.get(rid)!;
        // The merge base is the value at first divergence: what the store held BEFORE this op paints.
        const base = current.value === undefined ? undefined : clone(current.value);
        const item: { rt: string; rid: string; ifUnchangedSince: string; base: unknown; value?: unknown; op: EngineOp } = {
          rt,
          rid,
          ifUnchangedSince: baselineValidFrom,
          base,
          op,
        };
        if (op.op === 'create' || op.op === 'update') {
          config.applyOptimistic?.(rt, rid, op.value, baselineValidFrom,
            op.op === 'create' ? { nodeId: op.nodeId, typeName: op.typeName } : undefined);
        }
        // What the commit's resolution answers as the value that landed. An undelete paints nothing.
        if (sent) item.value = value;
        items.push(item);
      }
      const ctx: TxContext = {
        resolutions: {},
        expected: items.length,
        concluded: 0,
        resolve,
        reject,
        mergeRounds: 0,
        perCallHandlers: opts.onTransactionResourceResolution,
        perCallMaxRetries: opts.maxRetries,
      };
      queue.explicitBatch(items, ctx);
    });
  }

  /** Per-type handler registration (api-reference § onTransactionResourceResolution). */
  function onTransactionResourceResolution(
    rt: string,
    handler: ResourceHandler,
    opts: { maxRetries?: number } = {},
  ): void {
    perType.set(rt, { handler, maxRetries: opts.maxRetries });
  }

  /** Fanout entry implementing hold-pending-fanouts (invariant 8). */
  function notifyFanout(rt: string, rid: string, snapshot: Snapshot): void {
    const key = keyOf(rt, rid);
    noteKnown(key, snapshot.meta.validFrom, () => config.applyFanout(rt, rid, snapshot));
    if (queue.isIdle(rt, rid)) {
      config.applyFanout(rt, rid, snapshot);
      queue.noteRemoteSnapshot(rt, rid);
    } else {
      heldFanouts.set(keyOf(rt, rid), snapshot); // latest wins
    }
  }

  /** The host says nothing holds the id. Ignored while a write of this client's is pending there,
   *  such as a create painted while the answer travelled: that write's own answer settles the entry. */
  function notifyAbsent(rt: string, rid: string): void {
    if (queue.isIdle(rt, rid)) config.applyAbsent?.(rt, rid);
  }

  return {
    write,
    transaction,
    transactionOps,
    onTransactionResourceResolution,
    notifyFanout,
    notifyAbsent,
    setConnectionState: queue.setConnectionState,
    holdWrites: queue.holdWrites,
    releaseWrites: queue.releaseWrites,
    resendInFlight: queue.resendInFlight,
    clientStopped: queue.clientStopped,
    flush: queue.flush,
    transactionDebounce: queue.transactionDebounce,
    dispose: queue.dispose,
  };
}

export type ConflictOutcomeEngine = ReturnType<typeof createConflictOutcomeEngine>;
