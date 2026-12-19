/**
 * Conflict / outcome state machine — property tests ported from the isolation
 * detour (tasks/archive/factory-conflict-outcome.md § Tests; the vue-factory spike was
 * removed in 5.3.7/P11). The harness is a scripted mock
 * server + captured store effects / refused store writes, with the REAL debounce queue
 * underneath (so occupancy, timeout, and connection-gate behavior are the
 * validated ones, not re-mocked).
 *
 * v3-port deltas vs the spike:
 *  - The await-site resolves only `committed`, and every other end rejects
 *    (ADR-026): `TransactionRefusedError` with each op's fate, a `TimeoutError`,
 *    the send's own Error, or `OntologyStaleError`.
 *  - The spike's "mixed-fate" mock test is removed (it scripts a response the
 *    atomic all-or-nothing server cannot produce); the atomic-batch-precedence
 *    behavior is a real-Star e2e probe tracked with the §5.3.8 for-docs probes (see the
 *    note below — no placeholder test here).
 *  - Mn7: per-conclusion-kind held-fanout DROP-vs-APPLY matrix.
 *  - Mn8: connection-gated rollback parameterized over every non-connected literal.
 *
 * NOTE (test-fidelity obligation, tasks/nebula-frontend.md): these script the
 * `ServerBatchResponse`/`ServerResourceResult` mock shape. They MUST be backed
 * by real-Star e2e coverage (§5.3.8 use-server/use-this/maxRetries/HITL/
 * permission-denied/atomic-batch-precedence) — the mock proves the engine's
 * branching, not the wire.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createConflictOutcomeEngine,
  type ServerBatchResponse,
  type Snapshot,
  type TransactionOutcome,
  type TransactionResourceResolution,
} from '../../../../packages/resources/src/frontend/conflict-outcome';
import type { QueueSubmission } from '../../../../packages/resources/src/frontend/debounce';
import { makeLongformResolver } from '../../../../packages/resources/src/frontend/text-merge';
import { scriptedCopies } from './scripted-copies';

type Responder = (subs: QueueSubmission[]) => Promise<ServerBatchResponse>;

function makeHarness(opts: { quietMs?: number } = {}) {
  const store = new Map<string, { value: unknown; validFrom?: string }>();
  const refusals: Array<{ key: string; error: Error; end: string }> = [];
  const logged: Array<{ message: string; data: Record<string, unknown> }> = [];
  let refusedHook: (key: string) => void = () => {};
  const submitted: QueueSubmission[] = [];
  const absents: string[] = [];
  let versionCounter = 0;
  const keyOf = (rt: string, rid: string) => `${rt}:${rid}`;

  let respond: Responder = async (subs) => ({
    resources: subs.map(() => ({ result: 'committed' as const, validFrom: `srv-${++versionCounter}` })),
  });

  const copies = scriptedCopies();
  const engine = createConflictOutcomeEngine({
    submitBatch: async (subs) => {
      submitted.push(...subs.map((s) => ({ ...s })));
      return copies.split(await respond(subs), subs.map((s) => s.rid));
    },
    serverCopies: copies.serverCopies,
    readResource: (rt, rid) => store.get(keyOf(rt, rid)) ?? { value: undefined, validFrom: undefined },
    applyServer: (rt, rid, snap) => store.set(keyOf(rt, rid), { value: snap.value, validFrom: snap.meta.validFrom }),
    applyFanout: (rt, rid, snap) => store.set(keyOf(rt, rid), { value: snap.value, validFrom: snap.meta.validFrom }),
    applyAbsent: (rt, rid) => { absents.push(keyOf(rt, rid)); store.delete(keyOf(rt, rid)); },
    applyCommit: (rt, rid, validFrom) => {
      store.get(keyOf(rt, rid))!.validFrom = validFrom;
    },
    rollbackTo: (rt, rid, value) => {
      store.get(keyOf(rt, rid))!.value = value;
    },
    applyResolvedValue: (rt, rid, value) => {
      store.get(keyOf(rt, rid))!.value = value;
    },
    applyOptimistic: (rt, rid, value, validFrom) => store.set(keyOf(rt, rid), { value, validFrom }),
    onWriteRefused: (rt, rid, error, end) => {
      refusals.push({ key: keyOf(rt, rid), error, end });
      refusedHook(keyOf(rt, rid));
    },
    logError: (message, data) => logged.push({ message, data }),
    quietMs: opts.quietMs ?? 0,
    timeoutMs: 10_000,
  });

  function seed(rt: string, rid: string, value: unknown, validFrom = 'validFrom-v1') {
    store.set(keyOf(rt, rid), { value, validFrom });
  }
  /** A keystroke: optimistic store write, then notify the engine. */
  function type(rt: string, rid: string, value: unknown) {
    const entry = store.get(keyOf(rt, rid))!;
    const pre = structuredClone(entry.value);
    entry.value = value;
    engine.write(rt, rid, { preWriteValue: pre });
  }
  function valueOf(rt: string, rid: string) {
    return store.get(keyOf(rt, rid))?.value;
  }

  return {
    engine,
    store,
    refusals,
    logged,
    /** Runs inside `onWriteRefused`, after the refusal is recorded; a test makes it throw. */
    onRefused: (fn: (key: string) => void) => { refusedHook = fn; },
    submitted,
    absents,
    seed,
    type,
    valueOf,
    setResponder: (r: Responder) => {
      respond = r;
    },
  };
}

const conflict = (value: unknown, validFrom: string): { result: 'conflict'; snapshot: Snapshot } => ({
  result: 'conflict',
  snapshot: { value, meta: { validFrom } },
});

/** Deferred batch responses, resolved/rejected manually per submission order. */
function deferredResponder() {
  const pending: Array<{
    subs: QueueSubmission[];
    resolve: (o: ServerBatchResponse) => void;
    reject: (e: unknown) => void;
  }> = [];
  const responder: Responder = (subs) =>
    new Promise((resolve, reject) => {
      pending.push({ subs, resolve, reject });
    });
  return { responder, pending };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const flushMicrotasks = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** What `p` rejects with; a resolve fails the test. */
async function rejectionOf(p: Promise<unknown>): Promise<Error & Record<string, any>> {
  try {
    await p;
  } catch (err) {
    return err as Error & Record<string, any>;
  }
  throw new Error('expected the transaction to reject, and it resolved');
}

const NODE = '00000000-0000-4000-8000-0000000000aa';
const denied = { result: 'permission-denied' as const, nodeId: NODE, permission: 'write' as const };

// ─── 1. Single resource — every terminal kind ───────────────────────────────

describe('single resource terminal kinds', () => {
  it("'committed': top-level committed + validFrom writeback", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'a' });
    const outcome = await h.engine.transaction([{ rt: 'doc', rid: 'r1' }]);
    expect(outcome).toEqual({
      kind: 'committed',
      resources: { r1: { kind: 'committed', validFrom: 'srv-1', value: { body: 'a' } } },
    });
    expect(h.store.get('doc:r1')!.validFrom).toBe('srv-1');
  });

  // Mutation: leave `use-server` out of what the top level counts as not committed → it resolves.
  it("'use-server' (framework default — no handler): the server's value stands, and the transaction rejects", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'local' });
    h.setResponder(async () => ({ resources: [conflict({ body: 'server' }, 'e2')] }));
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }]));
    expect(err.name).toBe('TransactionRefusedError');
    expect(err.resources.r1).toMatchObject({ kind: 'use-server', snapshot: { value: { body: 'server' } } });
    // A blind resubmit would overwrite the value the server kept.
    expect('retryable' in err).toBe(false);
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'server' });
  });

  it("'use-this' (1 retry → commit): re-submits the handler value at the server validFrom → top-level committed", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'local' }, 'e1');
    h.engine.onTransactionResourceResolution('doc', (_rid, res) =>
      res.kind === 'conflict-pending' ? { kind: 'use-this', value: { body: 'merged' } } : undefined,
    );
    let call = 0;
    h.setResponder(async () => {
      call++;
      return call === 1
        ? { resources: [conflict({ body: 'server' }, 'e2')] }
        : { resources: [{ result: 'committed', validFrom: 'e3' }] };
    });
    const outcome = await h.engine.transaction([{ rt: 'doc', rid: 'r1' }]);
    // What landed is the merge, which code after the `await` can read.
    expect(outcome).toMatchObject({ kind: 'committed', resources: { r1: { kind: 'committed', validFrom: 'e3', value: { body: 'merged' } } } });
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1]!).toMatchObject({ ifUnchangedSince: 'e2', value: { body: 'merged' } });
  });

  it("'validation-failed': rolled back to pre-write, errors surfaced, and the store told", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'orig' });
    h.type('doc', 'r1', { body: 'bad' });
    h.setResponder(async () => ({
      resources: [{ result: 'validation-failed', errors: { body: 'too short' } }],
    }));
    const terminal: TransactionResourceResolution[] = [];
    h.engine.onTransactionResourceResolution('doc', (_rid, res) => {
      terminal.push(res);
      return undefined;
    });
    await flushMicrotasks(); // quietMs 0 — debounced write flushes
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'orig' });
    expect(terminal).toContainEqual({ kind: 'validation-failed', errors: { body: 'too short' } });
    expect(h.refusals.map((r) => [r.key, r.end, r.error.name])).toEqual([['doc:r1', 'refused', 'TransactionRefusedError']]);
  });

  it("'validation-failed' via transaction(): rejects with the op's fate, and no retryable", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'orig' }, 'e1');
    h.setResponder(async () => ({
      resources: [{ result: 'validation-failed', errors: { body: 'too short' } }],
    }));
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }]));
    expect(err.name).toBe('TransactionRefusedError');
    expect(err.resources).toEqual({ r1: { kind: 'validation-failed', errors: { body: 'too short' } } });
    expect('retryable' in err).toBe(false);
  });

  // Mutation: drop `nodeId` from the fate → red. The page reads it to say whom to ask (ADR-008).
  it("'permission-denied': rolled back; via transaction() → rejects with the node and tier", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'orig' }, 'e1');
    h.type('doc', 'r1', { body: 'forbidden' });
    h.setResponder(async () => ({ resources: [denied] }));
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }]));
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'orig' });
    expect(err.name).toBe('TransactionRefusedError');
    expect(err.resources).toEqual({ r1: { kind: 'permission-denied', nodeId: NODE, permission: 'write' } });
    expect('retryable' in err).toBe(false);
  });

  it("'human-in-the-loop': paint kept, baseline advances; rejects with that fate, no retryable", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'local-paint' }, 'e1');
    h.engine.onTransactionResourceResolution('doc', (_rid, res) =>
      res.kind === 'conflict-pending' ? { kind: 'human-in-the-loop' } : undefined,
    );
    h.setResponder(async () => ({ resources: [conflict({ body: 'server' }, 'e2')] }));
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }]));
    expect(err.name).toBe('TransactionRefusedError');
    expect(err.resources).toMatchObject({ r1: { kind: 'human-in-the-loop', snapshot: { meta: { validFrom: 'e2' } } } });
    expect('retryable' in err).toBe(false);
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'local-paint' }); // the person's value is still the store's
    // A later edit submits at the server's validFrom (baseline advanced).
    h.setResponder(async () => ({ resources: [{ result: 'committed', validFrom: 'e3' }] }));
    h.type('doc', 'r1', { body: 'follow-up' });
    await flushMicrotasks();
    expect(h.submitted.at(-1)!).toMatchObject({ ifUnchangedSince: 'e2', value: { body: 'follow-up' } });
  });
});

// A throw from the store's hook runs after the key concluded, so it leaves nothing in flight: the
// next edit of the same resource is sent. Pure engine ordering, so it needs no running system.
describe("a throw from the store's onWriteRefused", () => {
  it('is logged, and the key is free for the next write', async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'orig' }, 'e1');
    h.onRefused(() => { throw new Error('the store broke'); });
    h.setResponder(async () => ({ resources: [denied] }));
    h.type('doc', 'r1', { body: 'first' });
    await flushMicrotasks();
    h.onRefused(() => {});
    h.setResponder(async () => ({ resources: [{ result: 'committed', validFrom: 'e2' }] }));
    h.type('doc', 'r1', { body: 'second' });
    await flushMicrotasks();
    expect(h.submitted.map((s) => s.value), 'the next write must be sent').toEqual([{ body: 'first' }, { body: 'second' }]);
    expect(h.logged.map((l) => l.message), 'the throw must be logged').toEqual(['onWriteRefused threw']);
  });
});

// ─── 2. Atomic-batch precedence (round-4 recast — real-Star e2e) ─────────────

// Atomic-batch precedence ("A would conflict + B permission-denied → whole batch rejected,
// A never disclosed"): the spike's old mock-level test scripted a response the atomic
// all-or-nothing server CANNOT produce (server step precedence: permission before conflict ⟹
// one response = one failure class; a sibling's conflict snapshot is never disclosed). The
// faithful test is a real-Star e2e → tracked with the §5.3.8 for-docs probes, NOT as a mock
// here (so no placeholder `it.skip` in this file).

// ─── 3. Handler fall-through (M9) ───────────────────────────────────────────

describe('handler fall-through (M9)', () => {
  it("per-call handles only A; B falls through to its per-type handler; the whole batch goes again with both merges", async () => {
    const h = makeHarness();
    h.seed('rtA', 'A', { v: 'a' }, 'eA');
    h.seed('rtB', 'B', { v: 'b' }, 'eB');
    h.engine.onTransactionResourceResolution('rtB', (_rid, res) =>
      res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'b-union' } } : undefined,
    );
    let round = 0;
    h.setResponder(async (subs) => {
      round++;
      // The first batch conflicts on both; the batch sent again commits whole.
      return round === 1
        ? { resources: subs.map((s) => conflict({ v: `${s.rid}-server` }, `e${s.rid}2`)) }
        : { resources: subs.map(() => ({ result: 'committed' as const, validFrom: 'e-both' })) };
    });
    const outcome = await h.engine.transaction(
      [
        { rt: 'rtA', rid: 'A' },
        { rt: 'rtB', rid: 'B' },
      ],
      {
        onTransactionResourceResolution: (rid, res) =>
          rid === 'A' && res.kind === 'conflict-pending'
            ? { kind: 'use-this', value: { v: 'a-percall' } }
            : undefined, // falls through for B
      },
    );
    expect(outcome.resources.A).toMatchObject({ kind: 'committed', value: { v: 'a-percall' } });
    expect(outcome.resources.B).toMatchObject({ kind: 'committed', value: { v: 'b-union' } });
    // A resent with the per-call value, B with the per-type value (not shadowed), in ONE batch.
    expect(h.submitted).toHaveLength(4);
    expect(h.submitted.slice(2).map((s) => [s.rid, s.ifUnchangedSince, s.value])).toEqual([
      ['A', 'eA2', { v: 'a-percall' }],
      ['B', 'eB2', { v: 'b-union' }],
    ]);
  });

  it("C with no handler falls through to the framework default, use-server, which sinks A's merge with it", async () => {
    const h = makeHarness();
    h.seed('rtA', 'A', { v: 'a' }, 'eA');
    h.seed('rtC', 'C', { v: 'c' }, 'eC');
    h.setResponder(async (subs) => ({ resources: subs.map((s) => conflict({ v: `${s.rid}-server` }, `e${s.rid}2`)) }));
    const err = await rejectionOf(h.engine.transaction(
      [{ rt: 'rtA', rid: 'A' }, { rt: 'rtC', rid: 'C' }],
      { onTransactionResourceResolution: (rid, res) =>
        rid === 'A' && res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'a-percall' } } : undefined },
    ));
    expect(err.resources.C).toMatchObject({ kind: 'use-server' }); // framework default
    // Nothing was sent again, so A's merge never landed: the server's value stands for it too.
    expect(err.resources.A).toEqual({ kind: 'sibling-refused' });
    expect(h.submitted).toHaveLength(2);
    expect(h.valueOf('rtA', 'A')).toEqual({ v: 'A-server' });
    expect(h.valueOf('rtC', 'C')).toEqual({ v: 'C-server' });
    expect('retryable' in err).toBe(false);
  });
});

// ─── A batch whose sound op waits on another op's conflict ──────────────────

describe('a batch decides as one (whole-batch resend)', () => {
  // Mutation: roll B back when its sibling conflicts → its paint is gone while the handler waits.
  // Mutation: resend only the merged op → the second batch carries A alone.
  it('while a handler for one op has not answered, a sound op of the batch stays painted, and the resend carries both', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('doc', 'A', { v: 'a0' }, 'eA');
    let answer!: (v: { kind: 'use-this'; value: unknown }) => void;
    const p = h.engine.transactionOps(
      {
        A: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'a-mine' } },
        B: { rt: 'doc', op: 'create', typeName: 'Doc', nodeId: NODE, value: { v: 'b-new' } },
      },
      { onTransactionResourceResolution: {
        A: (_rid, res) => res.kind === 'conflict-pending'
          ? new Promise((r) => { answer = r; })
          : undefined,
      } },
    );
    await flushMicrotasks();
    d.pending[0]!.resolve({ resources: [conflict({ v: 'a-srv' }, 'eA2'), { result: 'sibling-refused' }] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'B')).toEqual({ v: 'b-new' }); // still painted while A's handler decides
    answer({ kind: 'use-this', value: { v: 'a-merged' } });
    await flushMicrotasks();
    expect(d.pending).toHaveLength(2);
    expect(d.pending[1]!.subs.map((s) => [s.rid, s.ifUnchangedSince, s.value, (s.op as { op?: string } | undefined)?.op]))
      .toEqual([['A', 'eA2', { v: 'a-merged' }, undefined], ['B', '__lumenize_create__', { v: 'b-new' }, 'create']]);
    d.pending[1]!.resolve({ resources: [{ result: 'committed', validFrom: 'e9' }, { result: 'committed', validFrom: 'e9' }] });
    const outcome = await p;
    expect(outcome.resources.A).toEqual({ kind: 'committed', validFrom: 'e9', value: { v: 'a-merged' } });
    expect(outcome.resources.B).toEqual({ kind: 'committed', validFrom: 'e9', value: { v: 'b-new' } });
  });

  // Mutation: count `sibling-refused` as a refusal of its own → no retryable.
  it('a conflict past its retries rejects retryable, its sound sibling rolled back as sibling-refused', async () => {
    const h = makeHarness();
    h.seed('doc', 'A', { v: 'a0' }, 'eA');
    h.seed('doc', 'B', { v: 'b0' }, 'eB');
    h.engine.onTransactionResourceResolution('doc', (_rid, res) =>
      res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'merged' } } : undefined);
    let n = 0;
    h.setResponder(async () => ({ resources: [conflict({ v: `srv-${++n}` }, `eA${n + 1}`), { result: 'sibling-refused' }] }));
    const terminal: Array<[string, string]> = [];
    const err = await rejectionOf(h.engine.transactionOps(
      { A: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'a1' } },
        B: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'b1' } } },
      { maxRetries: 1, onTransactionResourceResolution: {
        B: (rid, res) => { terminal.push([rid, res.kind]); },
      } },
    ));
    expect(err.name).toBe('TransactionRefusedError');
    expect(err.resources.A).toMatchObject({ kind: 'retries-exhausted', attempts: 1 });
    expect(err.resources.B).toEqual({ kind: 'sibling-refused' });
    expect(err.retryable).toBe(true);
    expect(h.valueOf('doc', 'B')).toEqual({ v: 'b0' }); // rolled back
    expect(terminal).toEqual([['B', 'sibling-refused']]); // its handler told why
  });

  // Mutation: answer `retryable: true` for every TransactionRefusedError → red.
  it('a merge sunk by a refused sibling: the server value stands, and nothing says to retry', async () => {
    const h = makeHarness();
    h.seed('doc', 'A', { v: 'a0' }, 'eA');
    h.seed('doc', 'B', { v: 'b0' }, 'eB');
    h.engine.onTransactionResourceResolution('doc', (_rid, res) =>
      res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'merged' } } : undefined);
    h.setResponder(async () => ({ resources: [conflict({ v: 'a-srv' }, 'eA2'), denied] }));
    const err = await rejectionOf(h.engine.transactionOps({
      A: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'a1' } },
      B: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'b1' } },
    }));
    expect(err.resources.A).toEqual({ kind: 'sibling-refused' });
    expect(err.resources.B).toEqual({ kind: 'permission-denied', nodeId: NODE, permission: 'write' });
    expect('retryable' in err).toBe(false);
    expect(h.submitted).toHaveLength(2); // nothing went again
    expect(h.valueOf('doc', 'A')).toEqual({ v: 'a-srv' });
    expect(h.valueOf('doc', 'B')).toEqual({ v: 'b0' });
  });
});

// ─── What the engine does before the Promise settles ────────────────────────

describe('the store and the handlers settle before the transaction does', () => {
  // Each row: what the server answers, what the store holds and whether the handler ran, both
  // read inside the rejection's own handler. Mutation: reject before `deliverTerminal` → the
  // handler-called rows red.
  const TOMB: Snapshot = { value: { v: 'gone' }, meta: { validFrom: 'e-dead', deleted: true } };
  const rows: Array<[string, () => Promise<ServerBatchResponse>, unknown, boolean, string, { maxRetries?: number }]> = [
    ['a refused validation', async () => ({ resources: [{ result: 'validation-failed', errors: {} }] }), { v: 'orig' }, true, 'TransactionRefusedError', {}],
    ['a refused permission', async () => ({ resources: [denied] }), { v: 'orig' }, true, 'TransactionRefusedError', {}],
    ['a conflict past its retries', async () => ({ resources: [conflict({ v: 'srv' }, 'e2')] }), { v: 'orig' }, true, 'TransactionRefusedError', { maxRetries: 0 }],
    ['a write to a deleted resource', async () => ({ resources: [{ result: 'deleted', tombstone: TOMB }] }), { v: 'gone' }, true, 'TransactionRefusedError', {}],
    ['a failed send', async () => { throw new Error('mesh exploded'); }, { v: 'orig' }, false, 'Error', {}],
    ['a stale version', async () => ({ ontologyStale: { clientVersion: '1', currentVersion: '2' } }), { v: 'painted' }, false, 'OntologyStaleError', {}],
  ];
  it.each(rows)('%s', async (_what, answer, stored, handlerRan, name, opts) => {
    const h = makeHarness();
    h.seed('doc', 'r1', { v: 'orig' }, 'e1');
    const heard: string[] = [];
    // Async, as a handler that shows something is: it records after a turn, so a rejection settled
    // before the engine awaited the handler is seen first.
    h.engine.onTransactionResourceResolution('doc', async (_rid, res) => {
      await Promise.resolve();
      heard.push(res.kind);
      return res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'mine' } } : undefined;
    });
    h.setResponder(answer);
    let seen: { stored: unknown; terminalHeard: boolean } | undefined;
    const err = await rejectionOf(h.engine.transactionOps(
      { r1: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'painted' } } }, opts,
    ).catch((e) => {
      seen = { stored: h.valueOf('doc', 'r1'), terminalHeard: heard.some((k) => k !== 'conflict-pending') };
      throw e;
    }));
    expect(err.name).toBe(name);
    expect(seen).toEqual({ stored, terminalHeard: handlerRan });
  });

  it('a timeout while connected: rolled back, no handler, a retryable TimeoutError', async () => {
    const h = makeHarness();
    h.setResponder(deferredResponder().responder);
    h.seed('doc', 'r1', { v: 'orig' }, 'e1');
    const heard: string[] = [];
    h.engine.onTransactionResourceResolution('doc', (_rid, res) => { heard.push(res.kind); });
    let seen: unknown;
    const p = h.engine.transactionOps({ r1: { rt: 'doc', op: 'update', typeName: 'Doc', value: { v: 'painted' } } })
      .catch((e) => { seen = [h.valueOf('doc', 'r1'), [...heard]]; throw e; });
    const settled = rejectionOf(p);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await settled;
    expect(err.name).toBe('TimeoutError');
    // Mutation: drop `retryable` from `createTimeoutError` → red.
    expect(err.retryable).toBe(true);
    expect(seen).toEqual([{ v: 'orig' }, []]);
  });
});

// ─── 4. base threading (B4) — all three re-anchor sites ─────────────────────

describe('base threading (B4)', () => {
  it('(a) first divergence: base = the pre-typing value, NOT the submit-time local value', async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'V0' }, 'e1');
    const bases: unknown[] = [];
    h.engine.onTransactionResourceResolution('doc', (_rid, res) => {
      if (res.kind === 'conflict-pending') bases.push(res.base.value);
      return undefined; // default use-server
    });
    h.type('doc', 'r1', { body: 'V0x' });
    h.type('doc', 'r1', { body: 'V0xy' }); // same burst — base stays at first divergence
    h.setResponder(async () => ({ resources: [conflict({ body: 'SRV' }, 'e2')] }));
    await flushMicrotasks();
    expect(bases).toEqual([{ body: 'V0' }]); // a submit-time capture would yield { body: 'V0xy' } === local
  });

  it("(b) commit boundary: a buffered write chaining onto T1's commit carries T1's value as base", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('doc', 'r1', { body: 'V0' }, 'e1');
    const bases: unknown[] = [];
    h.engine.onTransactionResourceResolution('doc', (_rid, res) => {
      if (res.kind === 'conflict-pending') bases.push(res.base.value);
      return undefined;
    });
    h.type('doc', 'r1', { body: 'V1' });
    await flushMicrotasks(); // T1 in flight
    h.type('doc', 'r1', { body: 'V2' }); // buffered behind T1
    d.pending[0]!.resolve({ resources: [{ result: 'committed', validFrom: 'e2' }] });
    await flushMicrotasks(); // T2 (buffered) submits, chained
    d.pending[1]!.resolve({ resources: [conflict({ body: 'THIRD-PARTY' }, 'e3')] }); // third party moved the server
    await flushMicrotasks();
    expect(bases).toEqual([{ body: 'V1' }]); // T1's committed value — NOT the stale V0
  });

  it("(c) use-this re-conflict: base = the previous conflict's server snapshot; @longform merge preserves every edit across the chain", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'the cat sat' }, 'e1');
    const bases: unknown[] = [];
    const longform = makeLongformResolver('body');
    h.engine.onTransactionResourceResolution('doc', (_rid, res) => {
      if (res.kind === 'conflict-pending') bases.push((res.base.value as { body: string }).body);
      return longform(res as never);
    });
    let call = 0;
    h.setResponder(async () => {
      call++;
      if (call === 1) return { resources: [conflict({ body: 'the cat sat quietly' }, 'e2')] };
      if (call === 2) return { resources: [conflict({ body: 'the cat sat quietly today' }, 'e3')] };
      return { resources: [{ result: 'committed', validFrom: 'e4' }] };
    });
    h.type('doc', 'r1', { body: 'a cat sat' }); // local edits the start
    // Two rounds, each awaiting the server's copies and gathering its batch's verdicts before it
    // resends, take more turns than one flush.
    await flushMicrotasks();
    await flushMicrotasks();
    await flushMicrotasks();
    expect(bases).toEqual(['the cat sat', 'the cat sat quietly']); // site (a), then site (c)
    expect(h.submitted).toHaveLength(3);
    // Both server appends AND the local start-edit survive the whole chain.
    expect(h.submitted[2]!.value).toEqual({ body: 'a cat sat quietly today' });
  });
});

// ─── 5. maxRetries precedence ───────────────────────────────────────────────

describe('maxRetries precedence', () => {
  it("per-call 3 beats per-type 10 beats default 5: 'retries-exhausted', rejects retryable", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { v: 'local' }, 'e1');
    let serverV = 0;
    h.setResponder(async () => ({ resources: [conflict({ v: `srv-${++serverV}` }, `e${serverV + 1}`)] }));
    h.engine.onTransactionResourceResolution(
      'doc',
      (_rid, res) => (res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'mine' } } : undefined),
      { maxRetries: 10 },
    );
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }], { maxRetries: 3 }));
    expect(err.name).toBe('TransactionRefusedError');
    // An exhausted conflict — a blind resubmit can still land once churn settles.
    expect(err.retryable).toBe(true);
    expect(err.resources).toMatchObject({ r1: { kind: 'retries-exhausted', attempts: 3 } });
    expect(h.submitted).toHaveLength(4); // initial + 3 re-submits
  });
});

// ─── 7. Async resolver suspends the timeout ─────────────────────────────────

describe('async resolver', () => {
  it('the in-flight timeout is suspended while the handler deliberates; a fresh timeout arms on the re-submit', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('doc', 'r1', { v: 'local' }, 'e1');
    h.engine.onTransactionResourceResolution('doc', async (_rid, res) => {
      if (res.kind !== 'conflict-pending') return undefined;
      await new Promise((r) => setTimeout(r, 30_000)); // modal open for 30 s
      return { kind: 'use-this', value: { v: 'after-modal' } };
    });
    let outcome: TransactionOutcome | Error | null = null;
    void h.engine.transaction([{ rt: 'doc', rid: 'r1' }]).then((o) => {
      outcome = o;
    }, (e: Error) => {
      outcome = e;
    });
    await flushMicrotasks();
    d.pending[0]!.resolve({ resources: [conflict({ v: 'server' }, 'e2')] });
    await vi.advanceTimersByTimeAsync(30_000); // way past timeoutMs — but the resolver is deliberating
    expect(outcome).toBeNull(); // no timeout fired during deliberation
    expect(h.submitted).toHaveLength(2); // the re-submit went out after the modal
    await vi.advanceTimersByTimeAsync(10_000); // fresh timeout on the re-submit elapses unanswered
    expect((outcome as Error | null)?.name).toBe('TimeoutError');
    expect(h.valueOf('doc', 'r1')).toEqual({ v: 'server' }); // rolled back to the re-anchored base
  });
});

// ─── 8. Hold-pending-fanouts ────────────────────────────────────────────────

describe('hold-pending-fanouts', () => {
  it('a fanout landing mid-edit is held; pre-fanout keystrokes survive via the @longform merge', async () => {
    const h = makeHarness({ quietMs: 500 });
    h.seed('doc', 'r1', { body: 'the cat sat' }, 'e1');
    const longform = makeLongformResolver('body');
    h.engine.onTransactionResourceResolution('doc', (_rid, res) => longform(res as never));

    h.type('doc', 'r1', { body: 'a cat sat' }); // keystrokes painted
    // Concurrent commit fans out mid-edit:
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'the cat sat quietly' }, meta: { validFrom: 'e2' } });
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'a cat sat' }); // held — paint NOT clobbered

    let call = 0;
    h.setResponder(async () => {
      call++;
      return call === 1
        ? { resources: [conflict({ body: 'the cat sat quietly' }, 'e2')] }
        : { resources: [{ result: 'committed', validFrom: 'e3' }] };
    });
    await vi.advanceTimersByTimeAsync(500); // quiet elapses → submit → conflict → merge → commit
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'a cat sat quietly' }); // both edits survive
    expect(h.store.get('doc:r1')!.validFrom).toBe('e3'); // held fanout consumed, not re-applied
  });

  it('a fanout for an idle resource applies immediately', () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'v0' }, 'e1');
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'v1' }, meta: { validFrom: 'e2' } });
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'v1' });
  });
});

describe('the host says nothing holds the id', () => {
  // A subscribe sent before a create of the same id is answered `null` after the create was painted.
  // MUTATION: drop `notifyAbsent`'s check that the resource is idle, and the paint is wiped.
  it('is ignored while a create of this client is in flight there, and the create keeps its paint', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    const p = h.engine.transactionOps({ r1: { rt: 'doc', op: 'create', typeName: 'Doc', nodeId: NODE, value: { v: 'painted' } } });
    await flushMicrotasks();
    expect(d.pending).toHaveLength(1);
    h.engine.notifyAbsent('doc', 'r1');
    expect([h.absents, h.valueOf('doc', 'r1')]).toEqual([[], { v: 'painted' }]);
    d.pending[0]!.resolve({ resources: [{ result: 'committed', validFrom: 'srv-1' }] });
    await p;
    expect(h.store.get('doc:r1')).toEqual({ value: { v: 'painted' }, validFrom: 'srv-1' });
  });

  // MUTATION: make `notifyAbsent` write nothing, and the stale value stays.
  it('marks an idle resource absent, whatever the store held', () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { v: 'stale' }, 'e1');
    h.engine.notifyAbsent('doc', 'r1');
    expect([h.absents, h.store.has('doc:r1')]).toEqual([['doc:r1'], false]);
  });
});

// ─── Mn7: per-conclusion-kind held-fanout disposition matrix ─────────────────

describe('held-fanout disposition matrix (Mn7)', () => {
  // For each conclusion kind: a write goes in flight, a DISTINCT fanout
  // ({ body: 'HELD' }) arrives mid-flight (held because the key is occupied),
  // then the in-flight settles to that kind. DROP kinds must NOT apply the held
  // snapshot; APPLY-when-idle kinds must apply it once the key frees. A
  // regression that applies on use-server (double-paint) or drops on
  // permission-denied (loses real news the rollback hides) is caught here.
  const HELD: Snapshot = { value: { body: 'HELD' }, meta: { validFrom: 'e-held' } };

  async function inFlightWithHeldFanout(h: ReturnType<typeof makeHarness>) {
    h.seed('doc', 'r1', { body: 'v0' }, 'e1');
    h.type('doc', 'r1', { body: 'LOCAL' });
    await flushMicrotasks(); // in flight (deferred responder)
    h.engine.notifyFanout('doc', 'r1', HELD); // occupied → held
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'LOCAL' }); // paint not clobbered by the hold
  }

  // NOTE on the conflict-derived DROP cases below (use-server / human-in-the-
  // loop / retries-exhausted): their drop is enforced by the conflict snapshot
  // SUPERSEDING the held (the early `heldFanouts.delete` at handleConflict
  // entry), not by their `conclude('drop-held')` argument — so these three are
  // end-state assertions of invariant 11, and the load-bearing mechanism is
  // covered capable-of-failing by the "conflict supersedes a held fanout" test
  // at the end of this block. The non-conflict DROP cases (committed,
  // ontology-stale) and all APPLY cases ARE capable-of-failing via `conclude`.

  // DROP kinds — held snapshot must be discarded.
  it("DROP: committed", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [{ result: 'committed', validFrom: 'e2' }] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'LOCAL' }); // commit kept the local value, held dropped
    expect(h.store.get('doc:r1')!.validFrom).toBe('e2');
  });

  // The push for a client's own commit can land before the commit's answer. It is the server's
  // copy of that version, with what only the server stamps, so the store takes it whole. A mock
  // server lets the held value differ from the local one, which makes the apply visible.
  it("APPLY: committed at the held push's own moment", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [{ result: 'committed', validFrom: HELD.meta.validFrom }] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'HELD' });
    expect(h.store.get('doc:r1')!.validFrom).toBe(HELD.meta.validFrom);
  });

  it("DROP: use-server", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [conflict({ body: 'SERVER' }, 'e2')] }); // default → use-server
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'SERVER' }); // server applied, held dropped (NOT HELD)
  });

  it("DROP: human-in-the-loop", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.engine.onTransactionResourceResolution('doc', (_r, res) =>
      res.kind === 'conflict-pending' ? { kind: 'human-in-the-loop' } : undefined,
    );
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [conflict({ body: 'SERVER' }, 'e2')] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'LOCAL' }); // paint kept, held dropped
  });

  it("DROP: retries-exhausted", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.engine.onTransactionResourceResolution(
      'doc',
      (_r, res) => (res.kind === 'conflict-pending' ? { kind: 'use-this', value: { body: 'mine' } } : undefined),
      { maxRetries: 0 },
    );
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [conflict({ body: 'SERVER' }, 'e2')] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'v0' }); // rolled back to base, held dropped (NOT HELD)
  });

  it("DROP: ontology-stale", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ ontologyStale: { clientVersion: '1', currentVersion: '2' } });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'LOCAL' }); // paint kept (reload remedy), held dropped
  });

  // APPLY-when-idle kinds — held snapshot is real news the rollback would hide.
  it("APPLY: validation-failed", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [{ result: 'validation-failed', errors: {} }] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'HELD' }); // rolled back, then held applied
  });

  it("APPLY: permission-denied", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.resolve({ resources: [denied] });
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'HELD' });
  });

  it("APPLY: timeout (while connected)", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    await vi.advanceTimersByTimeAsync(10_000); // in-flight timeout fires (connected)
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'HELD' });
  });

  it("APPLY: infrastructure-error", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    await inFlightWithHeldFanout(h);
    d.pending[0]!.reject(new Error('mesh exploded'));
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'HELD' });
  });

  // The load-bearing mechanism behind the conflict-derived DROP cases, made
  // capable-of-failing: a conflict supersedes the held fanout, so even when the
  // resulting use-this chain LATER rolls back (resubmit times out), the stale
  // pre-conflict snapshot must NOT resurface. An impl that dropped the early
  // `heldFanouts.delete` (relying only on conclude's disposition) would
  // wrongly apply { body: 'HELD' } here.
  it("conflict supersedes a held fanout — a use-this resubmit that then times out does NOT resurface the stale held", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.engine.onTransactionResourceResolution('doc', (_r, res) =>
      res.kind === 'conflict-pending' ? { kind: 'use-this', value: { body: 'merged' } } : undefined,
    );
    await inFlightWithHeldFanout(h); // LOCAL in flight, HELD held
    d.pending[0]!.resolve({ resources: [conflict({ body: 'SERVER' }, 'e2')] }); // conflict → held superseded → use-this resubmit
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(2); // the resubmit went out (base re-anchored to SERVER)
    await vi.advanceTimersByTimeAsync(10_000); // the resubmit times out while connected → rollback
    await flushMicrotasks();
    expect(h.valueOf('doc', 'r1')).not.toEqual({ body: 'HELD' }); // stale held did NOT resurface
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'SERVER' }); // rolled back to the re-anchored (conflict) base
  });
});

// ─── 9 + 10. Always-resolve / ontology-stale ────────────────────────────────

describe('transaction-wide failures', () => {
  it("a while-connected throw rejects with the Error it threw — rolled back", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { v: 'orig' }, 'e1');
    h.type('doc', 'r1', { v: 'attempt' });
    await flushMicrotasks(); // flush the debounced write first (committed by default responder)
    h.setResponder(async () => {
      throw new Error('mesh exploded');
    });
    h.type('doc', 'r1', { v: 'attempt-2' });
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }]));
    expect(err.message).toBe('mesh exploded');
    expect(h.valueOf('doc', 'r1')).toEqual({ v: 'attempt' }); // rolled back to the committed baseline value
  });

  it("a stale version rejects with OntologyStaleError naming both versions, and does NOT roll back", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { v: 'orig' }, 'e1');
    h.type('doc', 'r1', { v: 'painted' });
    h.setResponder(async () => ({ ontologyStale: { clientVersion: '1.0', currentVersion: '2.0' } }));
    const err = await rejectionOf(h.engine.transaction([{ rt: 'doc', rid: 'r1' }]));
    expect([err.name, err.clientVersion, err.currentVersion]).toEqual(['OntologyStaleError', '1.0', '2.0']);
    expect('retryable' in err).toBe(false);
    expect(h.valueOf('doc', 'r1')).toEqual({ v: 'painted' }); // paint kept — reload is the remedy
  });
});

// ─── 11. Connection-gated rollback — every non-connected literal (Mn8) ───────

describe('connection-gated rollback (invariant 10, Mn8)', () => {
  for (const downState of ['connecting', 'reconnecting', 'disconnected'] as const) {
    it(`in-flight during '${downState}': no timeout, no rollback; the original send's answer commits it after the reconnect`, async () => {
      const h = makeHarness();
      const d = deferredResponder();
      h.setResponder(d.responder);
      h.seed('doc', 'r1', { v: 'painted' }, 'e1');
      let outcome: TransactionOutcome | null = null;
      void h.engine.transaction([{ rt: 'doc', rid: 'r1' }]).then((o) => {
        outcome = o;
      });
      await flushMicrotasks();
      expect(h.submitted).toHaveLength(1);

      h.engine.setConnectionState(downState);
      await vi.advanceTimersByTimeAsync(120_000); // way past timeoutMs
      expect(outcome).toBeNull(); // no timeout while not connected…
      expect(h.valueOf('doc', 'r1')).toEqual({ v: 'painted' }); // …and no rollback

      h.engine.setConnectionState('connected');
      await flushMicrotasks();
      // Inside the host's grace period the answer arrives on the new socket, so a reconnect alone
      // sends nothing again; past it, the host says so and `resendInFlight` sends it (debounce.test.ts).
      // Capable-of-failing: revert to re-submit-on-reconnect → this becomes length 2.
      expect(h.submitted).toHaveLength(1);
      d.pending[0]!.resolve({ resources: [{ result: 'committed', validFrom: 'e2' }] });
      await flushMicrotasks();
      expect(outcome).toMatchObject({ kind: 'committed', resources: { r1: { kind: 'committed', validFrom: 'e2' } } });
    });
  }
});

// ─── 12. transactionOps — explicit create/update/move/delete ops (v3-port add) ──
//
// The public `client.resources.transaction(ops)` entry. Unlike `transaction`
// (update-from-store), each op carries its own value/baseline + an opaque `op`
// the wire layer turns into the real operation. These exercise: optimistic
// paint, op carriage to submitBatch, create-without-a-store-baseline, the
// stashed-validFrom conflict path, rollback of an optimistic create, fail-fast on a
// missing baseline, and the keyed-by-rid per-call handler (v3 delta). The mock
// proves the engine's branching; §5.3.8 backs it through a real Star.
describe('transactionOps — explicit ops (v3-port)', () => {
  it('create: paints optimistically, carries op:create to the wire, commits', async () => {
    const h = makeHarness();
    const outcome = await h.engine.transactionOps({
      t1: { rt: 'todo', op: 'create', typeName: 'Todo', nodeId: '00000000-0000-4000-8000-000000000001', value: { title: 'buy milk' } },
    });
    expect(outcome.kind).toBe('committed');
    expect((outcome as { resources: Record<string, TransactionResourceResolution> }).resources.t1!.kind).toBe('committed');
    expect(h.valueOf('todo', 't1')).toEqual({ title: 'buy milk' }); // optimistic paint (gut applyOptimistic → undefined)
    expect(h.submitted[0]!.op).toMatchObject({ op: 'create', typeName: 'Todo', nodeId: '00000000-0000-4000-8000-000000000001' }); // op carriage (gut submitKeys op → undefined)
    expect(h.store.get('todo:t1')!.validFrom).toBe('srv-1'); // committed validFrom written through
  });

  it('update (auto-derived validFrom): submits at the store baseline, carries op:update', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: 'old' }, 'e1');
    const outcome = await h.engine.transactionOps({
      t1: { rt: 'todo', op: 'update', typeName: 'Todo', value: { title: 'new' } },
    });
    expect(outcome.kind).toBe('committed');
    expect(h.submitted[0]!.ifUnchangedSince).toBe('e1'); // baseline auto-derived from the store
    expect(h.submitted[0]!.op).toMatchObject({ op: 'update' });
    expect(h.valueOf('todo', 't1')).toEqual({ title: 'new' });
  });

  it('update (stashed validFrom) → conflict → default use-server adopts the server value and rejects', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: 'mine' }, 'e1');
    h.setResponder(async () => ({ resources: [conflict({ title: 'theirs' }, 'srv-9')] }));
    const err = await rejectionOf(h.engine.transactionOps({
      t1: { rt: 'todo', op: 'update', typeName: 'Todo', value: { title: 'mine-edit' }, ifUnchangedSince: 'stale' },
    }));
    expect(h.submitted[0]!.ifUnchangedSince).toBe('stale'); // submitted at the stashed baseline, not the store's e1
    expect(err.resources.t1!.kind).toBe('use-server'); // the caller's value was not written
    expect(h.valueOf('todo', 't1')).toEqual({ title: 'theirs' });
  });

  it('delete: carries op:delete (no value) at the stashed validFrom, commits', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: 'x' }, 'e1');
    const outcome = await h.engine.transactionOps({
      t1: { rt: 'todo', op: 'delete', typeName: 'Todo', ifUnchangedSince: 'e1' },
    });
    expect(outcome.kind).toBe('committed');
    expect(h.submitted[0]!.op).toMatchObject({ op: 'delete' });
    expect(h.submitted[0]!.ifUnchangedSince).toBe('e1');
  });

  it('create → permission-denied → rolls back the optimistic create (slot empties), rejects with no retryable', async () => {
    const h = makeHarness();
    h.setResponder(async () => ({ resources: [denied] }));
    const err = await rejectionOf(h.engine.transactionOps({
      t1: { rt: 'todo', op: 'create', typeName: 'Todo', nodeId: '00000000-0000-4000-8000-000000000001', value: { title: 'nope' } },
    }));
    expect('retryable' in err).toBe(false);
    expect(err.resources.t1!.kind).toBe('permission-denied');
    expect(h.valueOf('todo', 't1')).toBeUndefined(); // rolled back to the pre-create base (undefined)
  });

  // Mutation: paint before every op's version is known → t0's create stays painted.
  it('update with no local baseline + no stashed validFrom → InvalidArgumentError, nothing painted or submitted', async () => {
    const h = makeHarness();
    const err = await rejectionOf(h.engine.transactionOps({
      t0: { rt: 'todo', op: 'create', typeName: 'Todo', nodeId: NODE, value: { title: 'first' } },
      t1: { rt: 'todo', op: 'update', typeName: 'Todo', value: { title: 'x' } },
    }));
    expect(err.name).toBe('InvalidArgumentError');
    expect(err.message).toMatch(/can't auto-derive ifUnchangedSince for \(Todo, t1\)/);
    expect(h.valueOf('todo', 't0')).toBeUndefined();
    expect(h.submitted).toHaveLength(0);
  });

  it('per-call handler keyed by rid: the listed resource is overridden on conflict', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: 'mine' }, 'e1');
    h.setResponder(async () => ({ resources: [conflict({ title: 'srv' }, 'srv-1')] }));
    let calledWith: string | null = null;
    const err = await rejectionOf(h.engine.transactionOps(
      { t1: { rt: 'todo', op: 'update', typeName: 'Todo', value: { title: 'edit' }, ifUnchangedSince: 'e1' } },
      {
        onTransactionResourceResolution: {
          t1: (rid, res) => {
            if (res.kind === 'conflict-pending') {
              calledWith = rid;
              return { kind: 'use-server' };
            }
          },
        },
      },
    ));
    expect(calledWith).toBe('t1'); // keyed lookup found t1's handler (gut perCallHandlers?.[rid] → stays null)
    expect(err.resources.t1!.kind).toBe('use-server');
  });
});

// ─── 12. Reconnect snapshot held ────────────────────────────────────────────

describe('reconnect snapshot held (invariant 8 extension)', () => {
  it("pre-disconnect keystrokes survive the reconnect's auto-resubscribe snapshot push", async () => {
    const h = makeHarness({ quietMs: 500 });
    h.seed('doc', 'r1', { body: 'v0' }, 'e1');
    h.type('doc', 'r1', { body: 'v0 plus my edit' });
    h.engine.setConnectionState('reconnecting'); // write held through the disconnect
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.submitted).toHaveLength(0);

    // Reconnect: auto-resubscribe pushes the server's snapshot (unchanged here).
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'v0' }, meta: { validFrom: 'e1' } });
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'v0 plus my edit' }); // held — NOT clobbered

    h.engine.setConnectionState('connected');
    await flushMicrotasks(); // held write flushes and commits (default responder)
    expect(h.submitted).toHaveLength(1);
    expect(h.submitted[0]!).toMatchObject({ ifUnchangedSince: 'e1', value: { body: 'v0 plus my edit' } });
    expect(h.valueOf('doc', 'r1')).toEqual({ body: 'v0 plus my edit' }); // keystrokes survived
    expect(h.store.get('doc:r1')!.validFrom).toBe('srv-1'); // committed; stale held snapshot dropped
  });
});

// ─── A commit answered with an older moment keeps the later version ─────────

describe('the client keeps the newest version it knows', () => {
  // A repeat is answered with the moment it first committed at, which can be older than a version
  // a collaborator's later write already brought this client. Real moments here, since the engine
  // compares them as ISO strings.
  const t = (s: number) => `2026-01-01T00:00:0${s}.000Z`;

  it('a later fanout held while a submission was in flight outlives the older moment that submission is answered with', async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'v0' }, t(0));
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.type('doc', 'r1', { body: 'mine' });
    await flushMicrotasks(); // in flight, naming t(0)
    expect(d.pending).toHaveLength(1);

    // A collaborator's write at t(2) arrives while ours is in flight, so it is held.
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'theirs' }, meta: { validFrom: t(2) } });
    // Ours is answered with t(1), the moment it first committed at.
    d.pending[0]!.resolve({ resources: [{ result: 'committed', validFrom: t(1) }] });
    await flushMicrotasks();

    // The store keeps t(2) and its value, and the next write names t(2). Mutation: adopt every
    // committed moment, dropping the held fanout → the store sits at t(1) with 'mine'.
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'theirs' }, validFrom: t(2) });
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(3) })) }));
    h.type('doc', 'r1', { body: 'next' });
    await flushMicrotasks();
    expect(h.submitted.at(-1)!.ifUnchangedSince).toBe(t(2));
  });

  it('an explicit resend naming an older version keeps the later fanout the store already applied', async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'mine' }, t(1));
    // A collaborator's write at t(2) arrives while the key is idle, so the store applies it.
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'theirs' }, meta: { validFrom: t(2) } });
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'theirs' }, validFrom: t(2) });
    // The resend names t(0) and is told t(1), the moment it first committed at.
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(1) })) }));
    const outcome = await h.engine.transactionOps({ r1: { rt: 'doc', op: 'update', typeName: 'doc', ifUnchangedSince: t(0), value: { body: 'mine' } } as never });
    expect(outcome).toEqual({ kind: 'committed', resources: { r1: { kind: 'committed', validFrom: t(1), value: { body: 'mine' } } } });
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'theirs' }, validFrom: t(2) });
  });

  it("the client's own later commit outlives a resend answered with an older moment", async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'v0' }, t(0));
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'theirs' }, meta: { validFrom: t(2) } });
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(3) })) }));
    h.type('doc', 'r1', { body: 'mine' });
    await flushMicrotasks();
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'mine' }, validFrom: t(3) });
    // A resend naming t0, told t1. The client heard t2 but committed t3 itself, and keeps t3.
    // Mutation: note only fanouts as known → the store falls back to t2 holding 'theirs'.
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(1) })) }));
    await h.engine.transactionOps({ r1: { rt: 'doc', op: 'update', typeName: 'doc', ifUnchangedSince: t(0), value: { body: 'old' } } as never });
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'mine' }, validFrom: t(3) });
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(4) })) }));
    h.type('doc', 'r1', { body: 'next' });
    await flushMicrotasks();
    expect(h.submitted.at(-1)!.ifUnchangedSince).toBe(t(3));
  });

  it('a server snapshot taken from a conflict outlives a resend answered with an older moment', async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'v0' }, t(0));
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'theirs' }, meta: { validFrom: t(2) } });
    // Our write conflicts with t(5), and the default verdict takes the server's snapshot.
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'conflict' as const, snapshot: { value: { body: 'server' }, meta: { validFrom: t(5) } } })) }));
    h.type('doc', 'r1', { body: 'mine' });
    await flushMicrotasks();
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'server' }, validFrom: t(5) });
    // Mutation: leave the conflict's snapshot out of what the client knows → the store falls back
    // to t(2) holding 'theirs'.
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(1) })) }));
    await h.engine.transactionOps({ r1: { rt: 'doc', op: 'update', typeName: 'doc', ifUnchangedSince: t(0), value: { body: 'old' } } as never });
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'server' }, validFrom: t(5) });
  });

  it('a newer committed moment than any fanout is adopted as usual', async () => {
    const h = makeHarness();
    h.seed('doc', 'r1', { body: 'v0' }, t(0));
    h.engine.notifyFanout('doc', 'r1', { value: { body: 'v1' }, meta: { validFrom: t(1) } });
    h.setResponder(async (subs) => ({ resources: subs.map(() => ({ result: 'committed' as const, validFrom: t(2) })) }));
    h.type('doc', 'r1', { body: 'mine' });
    await flushMicrotasks();
    // Positive control for the case above: no fanout is newer, so the commit's moment and value stay.
    expect(h.store.get('doc:r1')).toEqual({ value: { body: 'mine' }, validFrom: t(2) });
  });
});
