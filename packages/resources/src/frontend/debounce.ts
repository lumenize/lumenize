/**
 * Debounce + serial-per-resource submission queue. Validated in isolation
 * (`tasks/archive/debounce-serial-queue.md` D0/D1) and ported here verbatim.
 *
 * Responsibilities (and only these): WHEN a transaction submits, WHAT version
 * and base it carries, and serial-per-`(rt, rid)` occupancy. The
 * optimistic store write happens before/outside the queue (every keystroke
 * paints immediately); conflict RESOLUTION (the TransactionOutcome /
 * ConflictResolverVerdict machine) lives in the conflict-outcome engine —
 * the queue delegates every non-committed outcome to `onNonCommit` and holds
 * the resource occupied until that handler concludes via the passed api
 * (async resolver deliberation therefore suspends the queue for that resource
 * while others proceed).
 *
 * The queue is **outcome-shape-agnostic**: commit detection is delegated to the
 * injected `interpretCommit` and every non-commit goes to `onNonCommit`. In
 * production the factory/conflict-outcome engine supplies an `interpretCommit`
 * that reads the v3 outcome shape; the built-in default below recognizes the
 * `{ resolution: 'committed', validFrom }` shape used by the queue's own tests.
 *
 * Pinned semantics implemented here (see the task file for the full list):
 * - quiet window (default 1000 ms, restarted per write) + max wait (default
 *   3000 ms, anchored at the burst's first write) + per-type config + a
 *   per-write `quietMs: 0` eager override (`@debounce(0)`) that flushes the
 *   whole resource;
 * - serial per resource: at most one in-flight transaction per key; writes
 *   during flight buffer (latest-value coalescing — the submission re-reads
 *   the store at submit time);
 * - version chain: each submission's `ifUnchangedSince` is the moment the previous
 *   successful submission committed at (`baselineValidFrom` advances on commit/accept);
 * - merge-base rule: `base` = value at the baseline version the next submission
 *   uses; re-anchors at the commit boundary (committed ⇒ base := the
 *   just-submitted value), on accept-server, and on conflict re-submission;
 * - connection gate: while not `'connected'`, flush + all timers (quiet,
 *   maxWait, in-flight timeout) suspend, so a disconnect rolls nothing back by
 *   itself; on reconnect held writes flush, and a submission already sent goes
 *   on waiting for its answer, or is sent again by `resendInFlight` when the host
 *   reports that answers may be lost. A write therefore stays pending while the
 *   Client is offline, sent or not, with no timeout running (ADR-026 § *A write
 *   waits while the Client is offline*). A Client that stopped for good, its
 *   session ended, its host deleted or its catch-ups failing, opens the gate
 *   instead (`clientStopped`): each held write is sent at once and fails as the
 *   Client refuses it, until it connects again;
 * - multi-resource explicit batches (m9) occupy all their keys, fold pending
 *   debounced writes for those keys in, and park until every key is free. No key
 *   of a parked batch is sent on its own, and an edit made while one waits is
 *   sent after it;
 * - hold: while the Client catches up with its host, no write is sent
 *   (`holdWrites`), a resend a refusal's handler makes included, and a write
 *   already sent keeps its timer and waits for its answer. `releaseWrites` asks
 *   the consumer about each transaction it kept, and one the consumer already
 *   knows the host would refuse settles with the outcomes the consumer gives,
 *   unsent.
 */
import { resourceKey } from '../resource-key';

/**
 * Synthesized by the queue itself when no usable server outcome exists:
 * the in-flight timer fired (while connected), or the submit fn threw.
 * Delivered through `onNonCommit` like any other non-commit outcome.
 */
export type QueueSignal =
  | { queueSignal: 'timeout' }
  | { queueSignal: 'infrastructure-error'; error: Error };

export function isQueueSignal(o: unknown): o is QueueSignal {
  return typeof o === 'object' && o !== null && 'queueSignal' in o;
}

export interface QueueSubmission {
  rt: string;
  rid: string;
  /** The version this submission asserts it read: the `validFrom` it names (optimistic concurrency). */
  ifUnchangedSince: string;
  /** Coalesced value, read from the store at submit time (cloned). */
  value: unknown;
  /** Merge base: the value at `ifUnchangedSince` (what a conflict resolver hands textMerge). */
  base: unknown;
  /** Replay counter for this logical submission; 1 = first send. */
  attempt: number;
  /**
   * Opaque operation descriptor for an explicit (non-debounced) submission —
   * carries the op kind (`create`/`update`/`move`/`delete`/`undelete`) + nodeId/typeName the
   * `submit` fn turns into the wire op. Absent on debounced writes (the
   * submitter defaults to an `update` of `value` at `ifUnchangedSince`). A `use-this` resubmit
   * inherits no op (it's always an `update` of the merged value).
   */
  op?: unknown;
}

/** Handler conclusion api for non-committed outcomes; exactly one method must be called. */
export interface NonCommitApi {
  /** Server's value accepted (use-server): baseline advances to the snapshot; buffered writes chain off it. */
  accept(snapshot: { value: unknown; meta: { validFrom: string } }): void;
  /** Terminal local failure (validation/permission/timeout after rollback): pending+buffered edits for the key are dropped. */
  fail(): void;
  /** Conflict re-submission (use-this): new attempt at the server's current version with a re-anchored base. */
  resubmit(args: ResubmitArgs): void;
}

/** What a re-submission carries: the version it names, its value and base, and the op when it is not an update. */
export interface ResubmitArgs {
  ifUnchangedSince: string;
  value: unknown;
  base: unknown;
  /** The explicit op to send again; absent, the re-submission is an `update` of `value`. */
  op?: unknown;
}

/** One member of a transaction the hold kept, as {@link createDebounceQueue}'s `releaseWrites` asks about it. */
export interface HeldMember {
  rt: string;
  rid: string;
  /** The version the member names if it is sent now: its key's baseline. An explicit op may name its own. */
  ifUnchangedSince: string;
  /** The explicit op, when the member carries one. */
  op?: unknown;
}

/**
 * Asked at release about each transaction the hold kept. Answers the outcomes to settle it with,
 * one per member in order, as though its host had answered them, or nothing to send it.
 */
export type DecideHeld = (members: HeldMember[]) => unknown[] | undefined;

/** One submission of a batch that did not commit, as {@link DebounceQueueConfig.onNonCommitBatch} hears it. */
export interface NonCommitEntry {
  outcome: unknown;
  submission: QueueSubmission;
  api: NonCommitApi;
}

export interface DebounceQueueConfig {
  /** Spells the key a resource is kept under, from its id: the Client's `resourceKey` for the mesh
   *  node this serves. Absent, the key is the Client's own mesh node's. */
  keyOf?: (rid: string) => string;
  /** Send a batch (usually length 1). One outcome per submission, same order.
   *  A throw becomes a per-submission `{ queueSignal: 'infrastructure-error' }`. `signal` aborts
   *  once the queue stops waiting for this send: the batch settled, or {@link resendInFlight} sent
   *  it again. The send itself sets no time limit, since the queue's own timeout bounds it. */
  submit: (submissions: QueueSubmission[], signal: AbortSignal) => Promise<unknown[]>;
  /** Read the CURRENT (optimistic) resource state from the store. */
  readResource: (rt: string, rid: string) => { value: unknown; validFrom?: string };
  /** Extract the committed moment from an outcome, or null if not committed.
   *  Default reads the queue-test shape `{ resolution: 'committed', validFrom }`;
   *  production supplies one that reads the v3 outcome shape. */
  interpretCommit?: (outcome: unknown) => string | null;
  /** Committed: the store should adopt `validFrom` (the queue has already advanced its chain).
   *  `context` is the opaque value passed to `explicitBatch` (undefined for debounced writes). */
  onCommitted?: (submission: QueueSubmission, validFrom: string, context?: unknown) => void;
  /** Every non-committed outcome (incl. QueueSignal). The key stays occupied until the api concludes. */
  onNonCommit?: (outcome: unknown, submission: QueueSubmission, api: NonCommitApi, context?: unknown) => void;
  /**
   * Every non-committed outcome of one settled batch, together, in place of `onNonCommit`: a
   * consumer that decides a batch as a whole, such as resending all of it after a merge, needs
   * every op's outcome at once. Each entry's key stays occupied until its api concludes, or until
   * {@link resubmitTogether} sends it again.
   */
  onNonCommitBatch?: (entries: NonCommitEntry[], context?: unknown) => void;
  quietMs?: number;
  maxWaitMs?: number;
  /** In-flight infra timeout; suspended while disconnected. */
  timeoutMs?: number;
  /** Clone for captured value/base snapshots (factory passes a toRaw-aware clone). */
  clone?: (v: unknown) => unknown;
}

interface KeyState {
  rt: string;
  rid: string;
  /** A local edit awaits submission (timers running, held by disconnect, or buffered behind in-flight). */
  dirty: boolean;
  /** Submit buffered edits immediately on release instead of re-entering the quiet window. */
  flushOnRelease: boolean;
  quietTimer?: ReturnType<typeof setTimeout>;
  maxWaitTimer?: ReturnType<typeof setTimeout>;
  /** Shortest quietMs seen in the current burst (eager fields shrink the window for the whole resource). */
  burstQuietMs?: number;
  baselineValidFrom?: string;
  baseValue?: unknown;
  inFlight?: Batch;
  /**
   * Carried payload for an explicit (non-debounced) submission, set as a batch `explicitBatch` made
   * leaves. `submitKeys` uses `value`/`op` verbatim (the op's value, not a store re-read) and then
   * clears it. A parked batch keeps its own until it leaves, since several can park on one key.
   * Absent for debounced writes, which re-read the store at submit time.
   */
  explicit?: Explicit;
  /** An edit arrived while a parked batch held this key, so the key is written again after the
   *  batch when the batch carries its own value. */
  editedWhileParked?: boolean;
}

type Explicit = { value?: unknown; hasValue: boolean; op?: unknown };

/** An explicit batch waiting for its keys, or for the queue to send. */
interface Parked {
  keyStates: KeyState[];
  /** Each key's explicit payload, in `keyStates` order. */
  explicits: Array<Explicit | undefined>;
  context?: unknown;
  /** The outcomes a release decided it with, which it settles with unsent once its keys are free. */
  decided?: unknown[];
}

interface Batch {
  keys: KeyState[];
  submissions: QueueSubmission[];
  attempt: number;
  settled: boolean;
  timeoutTimer?: ReturnType<typeof setTimeout>;
  /** Aborts the current attempt's send once the queue stops waiting for it. */
  controller?: AbortController;
  /**
   * The connection dropped after the current attempt was sent and before its answer came, so the
   * host may not have kept the answer. A send made offline waits in the Client and leaves on the
   * next connection, so only a drop after it marks it.
   */
  droppedBeforeAnswer: boolean;
  suspendedByDisconnect: boolean;
  /** Opaque caller context threaded to onCommitted/onNonCommit (explicitBatch arg; resubmits inherit). */
  context?: unknown;
  /** Resolves when every key's outcome (incl. handler conclusion) released the key. */
  done: Promise<void>;
  resolveDone: () => void;
  openOutcomes: number;
}

const DEFAULT_QUIET_MS = 1000;
const DEFAULT_MAX_WAIT_MS = 3000;
/** The in-flight timeout a submission waits before it is rolled back, while connected. */
export const DEFAULT_TIMEOUT_MS = 10_000;

export function createDebounceQueue(config: DebounceQueueConfig) {
  if (!config.onNonCommit && !config.onNonCommitBatch) {
    // Plain: a queue built with neither handler is a bug in the code building it.
    throw new Error('createDebounceQueue: pass onNonCommit or onNonCommitBatch');
  }
  const quietDefault = config.quietMs ?? DEFAULT_QUIET_MS;
  const maxWaitDefault = config.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const clone = config.clone ?? ((v: unknown) => (v === undefined ? undefined : structuredClone(v)));
  const interpretCommit =
    config.interpretCommit ??
    ((o: unknown) =>
      typeof o === 'object' && o !== null && (o as { resolution?: string }).resolution === 'committed'
        ? (o as { validFrom: string }).validFrom
        : null);

  const keys = new Map<string, KeyState>();
  const perType = new Map<string, { quietMs?: number; maxWaitMs?: number }>();
  /** Parked explicit batches waiting for all their keys to free (FIFO). */
  const parked: Parked[] = [];
  /** Each resend a refusal's handler made while the hold was on, in the order made, to be sent
   *  or decided at the release. It already holds its keys. */
  const heldResends: Batch[] = [];
  const openBatches = new Set<Batch>();
  let connected = true;
  /** The Client is catching up with its host, so no write is sent ({@link holdWrites}). */
  let held = false;
  /** The Client stopped for good and will not reconnect by itself, so nothing is held for it. */
  let clientHasStopped = false;
  let disposed = false;

  /** A write leaves now on a connection the hold leaves open, and on a stopped Client, which
   *  refuses it at once. */
  function canSend(): boolean {
    return (connected && !held) || clientHasStopped;
  }

  const resourceKeyFor = config.keyOf ?? ((rid: string) => resourceKey(undefined, rid));
  function keyOf(_rt: string, rid: string): string {
    return resourceKeyFor(rid);
  }

  function getKey(rt: string, rid: string): KeyState {
    const k = keyOf(rt, rid);
    let ks = keys.get(k);
    if (!ks) {
      ks = { rt, rid, dirty: false, flushOnRelease: false };
      keys.set(k, ks);
    }
    return ks;
  }

  function clearTimers(ks: KeyState): void {
    if (ks.quietTimer) clearTimeout(ks.quietTimer);
    if (ks.maxWaitTimer) clearTimeout(ks.maxWaitTimer);
    ks.quietTimer = undefined;
    ks.maxWaitTimer = undefined;
  }

  function isFree(ks: KeyState): boolean {
    return ks.inFlight === undefined;
  }

  /** Whether a parked batch holds this key. The key then leaves only with that batch, so its
   *  transaction is sent whole: sent alone, it would commit apart from the rest. */
  function heldByParked(ks: KeyState): boolean {
    return parked.some((b) => b.keyStates.includes(ks));
  }

  function isIdle(rt: string, rid: string): boolean {
    const ks = keys.get(keyOf(rt, rid));
    return !ks || (!ks.dirty && isFree(ks));
  }

  /** First-divergence baseline capture. No-op once initialized. */
  function ensureBaseline(ks: KeyState, preWriteValue: unknown, havePreWrite: boolean): boolean {
    if (ks.baselineValidFrom !== undefined) return true;
    const { value, validFrom } = config.readResource(ks.rt, ks.rid);
    if (validFrom === undefined) return false; // never-subscribed — no transactions
    ks.baselineValidFrom = validFrom;
    ks.baseValue = havePreWrite ? preWriteValue : clone(value);
    return true;
  }

  function write(
    rt: string,
    rid: string,
    opts: { quietMs?: number; preWriteValue?: unknown } = {},
  ): void {
    if (disposed) return;
    const ks = getKey(rt, rid);
    const havePreWrite = Object.prototype.hasOwnProperty.call(opts, 'preWriteValue');
    if (!ensureBaseline(ks, opts.preWriteValue, havePreWrite)) return;

    const effQuiet = Math.min(
      opts.quietMs ?? perType.get(rt)?.quietMs ?? quietDefault,
      ks.burstQuietMs ?? Infinity,
    );
    ks.burstQuietMs = effQuiet;
    ks.dirty = true;
    if (heldByParked(ks)) ks.editedWhileParked = true;

    if (!isFree(ks)) {
      // Buffered behind in-flight. An eager write makes the release flush immediately.
      if (effQuiet === 0) ks.flushOnRelease = true;
      return;
    }
    if (!canSend()) return; // held — timers stay suspended; reconnect flushes

    if (effQuiet === 0) {
      clearTimers(ks);
      queueMicrotask(() => {
        if (ks.dirty && isFree(ks) && !heldByParked(ks) && canSend() && !disposed) submitKeys([ks]);
      });
      return;
    }
    if (ks.quietTimer) clearTimeout(ks.quietTimer);
    ks.quietTimer = setTimeout(() => {
      ks.quietTimer = undefined;
      if (ks.dirty && isFree(ks) && !heldByParked(ks) && canSend()) submitKeys([ks]);
    }, effQuiet);
    if (!ks.maxWaitTimer) {
      ks.maxWaitTimer = setTimeout(() => {
        ks.maxWaitTimer = undefined;
        if (ks.dirty && isFree(ks) && !heldByParked(ks) && canSend()) submitKeys([ks]);
      }, perType.get(rt)?.maxWaitMs ?? maxWaitDefault);
    }
  }

  /** External flush trigger (unmount / blur / explicit). In-flight keys flush on release; disconnected holds. */
  function flush(rt?: string, rid?: string): void {
    const targets =
      rt !== undefined && rid !== undefined
        ? [keys.get(keyOf(rt, rid))].filter((k): k is KeyState => !!k)
        : [...keys.values()];
    for (const ks of targets) {
      if (!ks.dirty) continue;
      if (!isFree(ks)) {
        ks.flushOnRelease = true;
        continue;
      }
      if (!canSend() || heldByParked(ks)) continue; // held until reconnect, or until its batch leaves
      submitKeys([ks]);
    }
  }

  /**
   * Explicit multi-resource transaction (m9): folds pending debounced writes
   * for the touched resources into the batch, occupies all keys, parks until
   * every key is free.
   *
   * Each item may carry an explicit baseline `ifUnchangedSince` + pre-write `base` + the
   * submitted `value` + opaque `op` (the conflict-outcome engine's
   * `transactionOps` path: creates, stashed-version updates, moves, deletes, undeletes). When
   * `ifUnchangedSince`/`value`/`op` are omitted the item behaves like the original
   * key-only form — baseline + value come from the store (the `transaction`
   * update-from-store path + its tests are unchanged).
   */
  function explicitBatch(
    items: Array<{
      rt: string;
      rid: string;
      ifUnchangedSince?: string;
      base?: unknown;
      value?: unknown;
      op?: unknown;
    }>,
    context?: unknown,
  ): void {
    if (disposed) return;
    const keyStates = items.map((item) => {
      const ks = getKey(item.rt, item.rid);
      if (item.ifUnchangedSince !== undefined) {
        // Explicit baseline (a stashed version, or a create sentinel) overrides the
        // store-derived one — and supersedes any pending debounced baseline.
        ks.baselineValidFrom = item.ifUnchangedSince;
        ks.baseValue = item.base;
      } else {
        ensureBaseline(ks, item.base, Object.prototype.hasOwnProperty.call(item, 'base'));
      }
      ks.dirty = true; // the batch IS a write for this key
      clearTimers(ks); // pending debounced edits fold into the batch
      return ks;
    });
    const explicits = items.map((item): Explicit | undefined => {
      const hasValue = Object.prototype.hasOwnProperty.call(item, 'value');
      return hasValue || item.op !== undefined ? { value: item.value, hasValue, op: item.op } : undefined;
    });
    if (keyStates.some((ks) => ks.baselineValidFrom === undefined)) return; // never-subscribed member
    const batch: Parked = { keyStates, explicits, context };
    if (canSend() && keyStates.every(isFree)) {
      leave(batch);
    } else {
      parked.push(batch);
    }
  }

  /**
   * Send a batch whose keys are free, or settle it unsent with `decided`'s outcomes. An edit made
   * while it waited is read from the store where the batch carries no value of its own. Where it
   * does, the key stays dirty, so the edit is sent once the batch's answer frees the key, unless
   * a later parked batch holds the key and carries it.
   */
  function leave(b: Parked, decided?: unknown[]): void {
    const editedAfter = b.keyStates.filter((ks, i) =>
      ks.editedWhileParked && b.explicits[i]?.hasValue && !heldByParked(ks));
    b.keyStates.forEach((ks, i) => {
      ks.explicit = b.explicits[i];
      if (!heldByParked(ks)) ks.editedWhileParked = false;
    });
    submitKeys(b.keyStates, b.context, decided);
    for (const ks of editedAfter) ks.dirty = true;
  }

  /** What `releaseWrites`' decider is told of one member of a transaction. */
  function memberOf(ks: KeyState, explicit: Explicit | undefined): HeldMember {
    return {
      rt: ks.rt, rid: ks.rid, ifUnchangedSince: ks.baselineValidFrom!,
      ...(explicit?.op !== undefined ? { op: explicit.op } : {}),
    };
  }

  /** Each parked batch whose keys are free leaves, in order: one a release decided at any time, and
   *  every other while a write can be sent. */
  function wakeParked(): void {
    if (disposed) return;
    for (let i = 0; i < parked.length; i++) {
      const b = parked[i]!;
      if ((b.decided || canSend()) && b.keyStates.every(isFree)) {
        parked.splice(i, 1);
        i--;
        leave(b, b.decided);
      }
    }
  }

  /** Submit `keyStates` as one batch: sent, or settled unsent with `decided`'s outcomes. */
  function submitKeys(keyStates: KeyState[], context?: unknown, decided?: unknown[]): void {
    const submissions: QueueSubmission[] = keyStates.map((ks) => {
      clearTimers(ks);
      ks.dirty = false;
      ks.flushOnRelease = false;
      ks.burstQuietMs = undefined;
      // An explicit submission carries its own value + op (consumed once); a
      // debounced write (or a buffered re-submit, where `explicit` is already
      // cleared) re-reads the coalesced store value and carries no op.
      const explicit = ks.explicit;
      ks.explicit = undefined;
      return {
        rt: ks.rt,
        rid: ks.rid,
        ifUnchangedSince: ks.baselineValidFrom!,
        value: explicit?.hasValue ? clone(explicit.value) : clone(config.readResource(ks.rt, ks.rid).value),
        base: ks.baseValue,
        attempt: 1,
        op: explicit?.op,
      };
    });
    const batch: Batch = {
      keys: keyStates,
      submissions,
      attempt: 1,
      settled: false,
      suspendedByDisconnect: false,
      droppedBeforeAnswer: false,
      context,
      openOutcomes: keyStates.length,
      done: undefined as unknown as Promise<void>,
      resolveDone: () => {},
    };
    batch.done = new Promise<void>((r) => {
      batch.resolveDone = r;
    });
    for (const ks of keyStates) ks.inFlight = batch;
    openBatches.add(batch);
    if (decided) settle(batch, batch.attempt, decided);
    else send(batch);
  }

  /** Arm the in-flight infra timeout for the batch's CURRENT attempt (idempotent — no-op if already
   *  armed or settled). Suspended while disconnected; re-armed on reconnect with the SAME attempt, so
   *  the original submit Promise's settle is not treated as stale. */
  function armTimeout(batch: Batch): void {
    if (batch.timeoutTimer !== undefined || batch.settled) return;
    const attempt = batch.attempt;
    batch.timeoutTimer = setTimeout(() => {
      batch.timeoutTimer = undefined;
      settle(batch, attempt, batch.submissions.map(() => ({ queueSignal: 'timeout' as const })));
    }, timeoutMs);
  }

  function send(batch: Batch): void {
    const attempt = batch.attempt;
    for (const s of batch.submissions) s.attempt = attempt;
    const controller = new AbortController();
    batch.controller = controller;
    batch.droppedBeforeAnswer = false;
    // A send `dispose` makes is bounded too: the send sets no limit of its own, so without this
    // timer a dispose would wait forever on an answer that was lost.
    if (connected) armTimeout(batch);
    void config
      .submit(batch.submissions, controller.signal)
      .then((outcomes) => settle(batch, attempt, outcomes))
      .catch((err: unknown) =>
        settle(
          batch,
          attempt,
          batch.submissions.map(() => ({
            queueSignal: 'infrastructure-error' as const,
            error: err instanceof Error ? err : new Error(String(err)),
          })),
        ),
      );
  }

  function settle(batch: Batch, attempt: number, outcomes: unknown[]): void {
    if (batch.settled || attempt !== batch.attempt) return; // stale attempt or already settled
    batch.settled = true;
    batch.controller?.abort(); // the send's wait ends here, so a lost answer leaves nothing pending
    if (batch.timeoutTimer) {
      clearTimeout(batch.timeoutTimer);
      batch.timeoutTimer = undefined;
    }
    const nonCommits: NonCommitEntry[] = [];
    batch.keys.forEach((ks, i) => {
      const submission = batch.submissions[i]!;
      const outcome = outcomes[i] ?? { queueSignal: 'timeout' as const };
      const committedAt = interpretCommit(outcome);
      if (committedAt !== null) {
        // Commit boundary: the chain AND the merge base advance together.
        ks.baselineValidFrom = committedAt;
        ks.baseValue = submission.value;
        config.onCommitted?.(submission, committedAt, batch.context);
        releaseKey(batch, ks);
      } else {
        // Key stays occupied until the handler concludes — async resolver
        // deliberation parks this resource; others proceed.
        nonCommits.push({ outcome, submission, api: makeApi(batch, ks) });
      }
    });
    if (nonCommits.length === 0) return;
    if (config.onNonCommitBatch) {
      config.onNonCommitBatch(nonCommits, batch.context);
    } else {
      for (const e of nonCommits) config.onNonCommit!(e.outcome, e.submission, e.api, batch.context);
    }
  }

  /** The key and batch behind each api `makeApi` handed out, and whether it has concluded. */
  const apiStates = new WeakMap<NonCommitApi, { batch: Batch; ks: KeyState; concluded: boolean }>();

  /**
   * Send the keys behind `entries` again, as ONE new batch in the context of the first entry's
   * batch: each with the version, value, base and op its args name. Each entry's api concludes
   * here. An api that has already concluded is skipped. While the hold is on the batch waits for
   * its release, holding its keys.
   */
  function resubmitTogether(entries: Array<{ api: NonCommitApi } & ResubmitArgs>): void {
    const live = entries.filter((e) => {
      const state = apiStates.get(e.api);
      if (!state || state.concluded) return false;
      state.concluded = true;
      return true;
    });
    if (live.length === 0) return;
    const followUps = live.map((e) => {
      const { batch, ks } = apiStates.get(e.api)!;
      ks.baselineValidFrom = e.ifUnchangedSince;
      ks.baseValue = clone(e.base);
      countOutcome(batch);
      const followUp: QueueSubmission = {
        rt: ks.rt,
        rid: ks.rid,
        ifUnchangedSince: e.ifUnchangedSince,
        value: clone(e.value),
        base: ks.baseValue,
        attempt: 1,
        ...(e.op !== undefined ? { op: e.op } : {}),
      };
      return { ks, followUp };
    });
    const re: Batch = {
      keys: followUps.map((f) => f.ks),
      submissions: followUps.map((f) => f.followUp),
      attempt: 1,
      settled: false,
      suspendedByDisconnect: false,
      droppedBeforeAnswer: false,
      // A use-this chain stays in its transaction's context.
      context: apiStates.get(live[0]!.api)!.batch.context,
      openOutcomes: followUps.length,
      done: undefined as unknown as Promise<void>,
      resolveDone: () => {},
    };
    re.done = new Promise<void>((r) => {
      re.resolveDone = r;
    });
    for (const { ks } of followUps) ks.inFlight = re;
    openBatches.add(re);
    if (held && !clientHasStopped) heldResends.push(re);
    else send(re);
  }

  function makeApi(batch: Batch, ks: KeyState): NonCommitApi {
    const state = { batch, ks, concluded: false };
    const once = (fn: () => void) => {
      if (state.concluded) return;
      state.concluded = true;
      fn();
    };
    const api: NonCommitApi = {
      accept(snapshot) {
        once(() => {
          ks.baselineValidFrom = snapshot.meta.validFrom;
          ks.baseValue = clone(snapshot.value);
          releaseKey(batch, ks);
        });
      },
      fail() {
        once(() => {
          // Terminal: drop buffered edits (the store was rolled back to base).
          ks.dirty = false;
          ks.flushOnRelease = false;
          releaseKey(batch, ks);
        });
      },
      resubmit(args) {
        resubmitTogether([{ api, ...args }]);
      },
    };
    apiStates.set(api, state);
    return api;
  }

  function countOutcome(batch: Batch): void {
    batch.openOutcomes--;
    if (batch.openOutcomes === 0) {
      openBatches.delete(batch);
      batch.resolveDone();
    }
  }

  function releaseKey(batch: Batch, ks: KeyState): void {
    ks.inFlight = undefined;
    countOutcome(batch);
    // A batch parked behind this key takes it first and whole, so the edits it folded in leave
    // with it. Sent alone below, the key would carry the batch's own op out on its own.
    wakeParked();
    if (ks.dirty && !disposed && !heldByParked(ks)) {
      // Buffered edits chain off the just-advanced baseline.
      if (!canSend()) return; // held; reconnect flushes
      if (ks.flushOnRelease) {
        submitKeys([ks]);
      } else {
        // Re-enter the debounce cycle as if the buffered burst's last write
        // arrived now (quiet window) with a fresh maxWait anchor.
        const quiet = ks.burstQuietMs ?? perType.get(ks.rt)?.quietMs ?? quietDefault;
        if (quiet === 0) {
          queueMicrotask(() => {
            if (ks.dirty && isFree(ks) && !heldByParked(ks) && canSend() && !disposed) submitKeys([ks]);
          });
        } else {
          ks.quietTimer = setTimeout(() => {
            ks.quietTimer = undefined;
            if (ks.dirty && isFree(ks) && !heldByParked(ks) && canSend()) submitKeys([ks]);
          }, quiet);
          ks.maxWaitTimer = setTimeout(() => {
            ks.maxWaitTimer = undefined;
            if (ks.dirty && isFree(ks) && !heldByParked(ks) && canSend()) submitKeys([ks]);
          }, perType.get(ks.rt)?.maxWaitMs ?? maxWaitDefault);
        }
      }
    }
  }

  function setConnectionState(state: string): void {
    const nowConnected = state === 'connected';
    if (nowConnected) clientHasStopped = false; // a Client that connects again holds writes again
    if (nowConnected === connected) return;
    connected = nowConnected;
    if (!connected) {
      // Suspend: debounce timers stop (dirty persists), in-flight timeouts stop, so the
      // disconnect itself rolls nothing back. A send's own rejection still can.
      for (const ks of keys.values()) clearTimers(ks);
      for (const batch of openBatches) {
        if (!batch.settled) {
          batch.suspendedByDisconnect = true;
          batch.droppedBeforeAnswer = true;
          if (batch.timeoutTimer) {
            clearTimeout(batch.timeoutTimer);
            batch.timeoutTimer = undefined;
          }
        }
      }
      return;
    }
    // Reconnected. Inside the host's grace period the answer to a send still waiting arrives on
    // the new socket, so the same attempt goes on waiting and its timeout re-arms. Past it, the
    // host reports that answers may be lost and `resendInFlight` sends it again. A send queued
    // while offline leaves on this connection. Then held writes flush.
    // Nothing above armed a timer for a write made while offline: it waited, pending by design
    // (ADR-026 § *A write waits while the Client is offline*), and its timeout starts now.
    for (const batch of [...openBatches]) {
      if (batch.suspendedByDisconnect && !batch.settled) {
        batch.suspendedByDisconnect = false;
        armTimeout(batch);
      }
    }
    // A batch parked while offline leaves first, as one: its keys are dirty with its own write.
    wakeParked();
    if (!canSend()) return; // the hold keeps them until its release
    for (const ks of keys.values()) {
      if (ks.dirty && isFree(ks) && !heldByParked(ks)) submitKeys([ks]);
    }
  }

  /**
   * Send no write until {@link releaseWrites}, while the Client catches up with its host. A write
   * already sent keeps its timer and waits for its answer, and a drop still marks it for
   * {@link resendInFlight}: the hold is not a disconnect.
   */
  function holdWrites(): void {
    held = true;
  }

  /**
   * Lift the hold. With `decide`, each transaction it kept is asked about now, in the order it was
   * made: every parked batch, and each debounced write whose key is free. One `decide` answers
   * outcomes for settles with them unsent, a parked batch once its keys are free. Every other one
   * is sent as a write is after a reconnect. A batch sent before the hold is left to its answer,
   * and so is a debounced write buffered behind it, which chains off that answer.
   */
  function releaseWrites(decide?: DecideHeld): void {
    held = false;
    if (disposed) return;
    // A resend made during the hold goes first: it holds its keys, so a batch parked on them waits.
    for (const b of heldResends.splice(0)) {
      const decided = decide?.(b.submissions.map((s): HeldMember => ({
        rt: s.rt, rid: s.rid, ifUnchangedSince: s.ifUnchangedSince, ...(s.op !== undefined ? { op: s.op } : {}),
      })));
      if (decided) settle(b, b.attempt, decided);
      else send(b);
    }
    if (decide) {
      for (const b of parked) b.decided ??= decide(b.keyStates.map((ks, k) => memberOf(ks, b.explicits[k])));
      const inParked = new Set(parked.flatMap((b) => b.keyStates));
      for (const ks of keys.values()) {
        if (!ks.dirty || !isFree(ks) || inParked.has(ks) || ks.baselineValidFrom === undefined) continue;
        const decided = decide([memberOf(ks, undefined)]);
        if (decided) submitKeys([ks], undefined, decided);
      }
    }
    wakeParked();
    if (!canSend()) return; // still offline: the reconnect sends them
    for (const ks of keys.values()) {
      if (ks.dirty && isFree(ks) && !heldByParked(ks)) submitKeys([ks]);
    }
  }

  /**
   * Send again, as a new attempt with the same submissions, every batch whose send went out on a
   * connection that dropped before its answer came. For a reconnect whose host reports that answers
   * to this Client may be lost: the Gateway keeps them only through a short grace period. The host
   * recognizes a repeat of a transaction that committed and answers the moment it committed at
   * (ADR-005), so the batch settles as its first attempt did. The first attempt's send is aborted,
   * and an answer to it that arrives anyway is stale.
   */
  function resendInFlight(): void {
    for (const batch of openBatches) {
      if (batch.settled || !batch.droppedBeforeAnswer) continue;
      if (batch.timeoutTimer) {
        clearTimeout(batch.timeoutTimer);
        batch.timeoutTimer = undefined;
      }
      batch.controller?.abort();
      batch.attempt++;
      send(batch);
    }
  }

  /**
   * The Client stopped for good, its session ended, its host deleted or its catch-ups failing, and
   * will not reconnect by itself. Every held
   * write is sent now, a parked batch and one the hold kept included, and so is each later write
   * until the Client connects again: the Client refuses each at once, so it settles as a failed
   * send and rolls back. A batch already sent needs nothing here, since the Client rejected its
   * wait as it stopped.
   */
  function clientStopped(): void {
    clientHasStopped = true;
    held = false;
    if (disposed) return;
    for (const b of heldResends.splice(0)) send(b);
    // A batch a release decided is sent too, so it fails with the stop's reason like the rest.
    for (const b of parked) b.decided = undefined;
    wakeParked();
    for (const ks of keys.values()) {
      clearTimers(ks);
      if (ks.dirty && isFree(ks) && !heldByParked(ks)) submitKeys([ks]);
    }
  }

  /** Idle keys adopt a remote snapshot as the new baseline (fanout while no local edit pending). */
  function noteRemoteSnapshot(rt: string, rid: string): void {
    const ks = keys.get(keyOf(rt, rid));
    if (ks && !ks.dirty && isFree(ks)) keys.delete(keyOf(rt, rid)); // re-init from store on next write
  }

  function transactionDebounce(rt: string, opts: { quietMs?: number; maxWaitMs?: number }): void {
    perType.set(rt, { ...perType.get(rt), ...opts });
  }

  /**
   * Flush everything, the hold's and a parked batch's writes included, and wait for every one to
   * settle; nothing submits after resolution. A batch parked behind a write already sent leaves
   * once that write settles, and a batch a release decided settles unsent.
   */
  async function dispose(): Promise<void> {
    held = false;
    for (const b of heldResends.splice(0)) send(b);
    leaveFreeParked();
    for (const ks of keys.values()) {
      clearTimers(ks);
      if (ks.dirty && isFree(ks) && !heldByParked(ks)) submitKeys([ks]);
    }
    disposed = true;
    while (openBatches.size > 0) {
      await Promise.all([...openBatches].map((b) => b.done));
      leaveFreeParked();
    }
  }

  /** Each parked batch whose keys are free leaves, whatever the connection: dispose's flush. */
  function leaveFreeParked(): void {
    for (let i = 0; i < parked.length; i++) {
      const b = parked[i]!;
      if (!b.keyStates.every(isFree)) continue;
      parked.splice(i, 1);
      i--;
      leave(b, b.decided);
    }
  }

  return {
    write,
    flush,
    explicitBatch,
    resubmitTogether,
    setConnectionState,
    holdWrites,
    releaseWrites,
    resendInFlight,
    clientStopped,
    noteRemoteSnapshot,
    transactionDebounce,
    dispose,
    isIdle,
  };
}
