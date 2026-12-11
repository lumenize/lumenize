/**
 * Debounce + serial-per-resource queue — property tests ported from the
 * isolation detour (tasks/archive/debounce-serial-queue.md D0; the vue-factory spike was
 * removed in 5.3.7/P11). Each `it` maps to one pinned invariant.
 * Fake timers for determinism; the factory-level integration (real store,
 * middleware) is covered separately once the factory ports.
 *
 * The queue is outcome-shape-agnostic (commit via injected `interpretCommit`,
 * non-commit via `onNonCommit`), so these tests script a LOCAL mock outcome
 * shape — independent of the v3 TransactionOutcome type the conflict-outcome
 * engine owns.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createDebounceQueue, type HeldMember, type QueueSubmission, type NonCommitApi } from '../../../../packages/resources/src/frontend/debounce';

// ─── Local mock outcome shape (matches the default interpretCommit) ─────────

type MockOutcome =
  | { resolution: 'committed'; validFrom: string }
  | { resolution: 'use-server'; snapshot: { value: unknown; meta: { validFrom: string } } };

// ─── Harness: fake store + capture-submit mock ─────────────────────────────

type Responder = (subs: QueueSubmission[]) => Promise<MockOutcome[]>;

function makeHarness(opts: { quietMs?: number; maxWaitMs?: number; timeoutMs?: number } = {}) {
  const store = new Map<string, { value: unknown; validFrom?: string }>();
  const submitted: QueueSubmission[] = [];
  /** The abort signal each send was handed, in send order. */
  const signals: AbortSignal[] = [];
  const nonCommits: Array<{ outcome: unknown; submission: QueueSubmission }> = [];
  let versionCounter = 0;

  // Default: auto-commit with a fresh server validFrom, resolving on a microtask.
  let respond: Responder = async (subs) =>
    subs.map(() => ({ resolution: 'committed' as const, validFrom: `srv-${++versionCounter}` }));
  // Default non-commit handling mirrors the factory: use-server → accept; else fail.
  let onNonCommitBehavior = (outcome: unknown, _s: QueueSubmission, api: NonCommitApi) => {
    const o = outcome as MockOutcome;
    if (o.resolution === 'use-server') api.accept(o.snapshot);
    else api.fail();
  };

  const queue = createDebounceQueue({
    submit: (subs, signal) => {
      submitted.push(...subs.map((s) => ({ ...s })));
      signals.push(signal);
      return respond(subs);
    },
    readResource: (rt, rid) => store.get(`${rt}:${rid}`) ?? { value: undefined, validFrom: undefined },
    onCommitted: (s, validFrom) => {
      const entry = store.get(`${s.rt}:${s.rid}`);
      if (entry) entry.validFrom = validFrom;
    },
    onNonCommit: (outcome, s, api) => {
      nonCommits.push({ outcome, submission: { ...s } });
      onNonCommitBehavior(outcome, s, api);
    },
    ...opts,
  });

  function seed(rt: string, rid: string, value: unknown, validFrom = 'validFrom-v1') {
    store.set(`${rt}:${rid}`, { value, validFrom });
  }
  /** A keystroke: update the (already-optimistic) store, then notify the queue. */
  function type(rt: string, rid: string, value: unknown, writeOpts?: { quietMs?: number; preWriteValue?: unknown }) {
    const entry = store.get(`${rt}:${rid}`)!;
    const pre = structuredClone(entry.value);
    entry.value = value;
    queue.write(rt, rid, { preWriteValue: pre, ...writeOpts });
  }

  return {
    queue,
    store,
    submitted,
    signals,
    nonCommits,
    seed,
    type,
    setResponder: (r: Responder) => {
      respond = r;
    },
    setNonCommitBehavior: (b: typeof onNonCommitBehavior) => {
      onNonCommitBehavior = b;
    },
  };
}

/** Deferred responder for controlled in-flight windows. */
function deferredResponder() {
  const pending: Array<{ subs: QueueSubmission[]; resolve: (o: MockOutcome[]) => void }> = [];
  const responder: Responder = (subs) =>
    new Promise<MockOutcome[]>((resolve) => {
      pending.push({ subs, resolve });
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
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

// ─── D0 invariants ─────────────────────────────────────────────────────────

describe('debounce coalescing', () => {
  it('N keystrokes within quietMs produce exactly 1 transaction (with the final value)', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: '' });
    for (const text of ['h', 'he', 'hel', 'hell', 'hello']) {
      h.type('todo', 't1', { title: text });
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.submitted).toHaveLength(1);
    expect(h.submitted[0]!.value).toEqual({ title: 'hello' });
    expect(h.submitted[0]!.ifUnchangedSince).toBe('validFrom-v1');
  });

  it('continuous typing over T > maxWaitMs produces ≤ ceil(T/maxWaitMs)+1 transactions', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: '' });
    const T = 4900;
    for (let t = 0; t <= T; t += 100) {
      h.type('todo', 't1', { title: 'x'.repeat(t / 100 + 1) });
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(3500); // drain trailing quiet window
    const cap = Math.ceil(T / 3000) + 1;
    expect(h.submitted.length).toBeGreaterThanOrEqual(2); // maxWait actually fired mid-burst
    expect(h.submitted.length).toBeLessThanOrEqual(cap);
    // No keystroke lost: the last submission carries the final value.
    expect(h.submitted.at(-1)!.value).toEqual({ title: 'x'.repeat(50) });
  });

  it('a quietMs:0 (@debounce(0)) write submits on the next microtask and flushes pending debounced edits on the same resource', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: 'a', done: false });
    h.type('todo', 't1', { title: 'ab', done: false }); // debounced field edit, pending
    await vi.advanceTimersByTimeAsync(100); // quiet window NOT elapsed
    h.type('todo', 't1', { title: 'ab', done: true }, { quietMs: 0 }); // eager field
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1); // one submission carries BOTH edits
    expect(h.submitted[0]!.value).toEqual({ title: 'ab', done: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.submitted).toHaveLength(1); // the pending debounced edit was folded, not double-sent
  });
});

describe('the default windows', () => {
  // A queue built with no windows, so these ride the framework defaults. Mutation: restore 500 and
  // 2000 → the lone write submits at 500 ms and the stream at 2000, 4000 and 6000.
  it('a lone write submits 1 s after it', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { title: '' });
    h.type('todo', 't1', { title: 'a' });
    await vi.advanceTimersByTimeAsync(999);
    expect(h.submitted).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.submitted).toHaveLength(1);
  });

  it('a steady stream of writes submits every 3 s', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 });
    // A write every 100 ms never lets the quiet window close, so only the maximum wait submits.
    const submittedAt: number[] = [];
    for (let t = 0; t < 6500; t += 100) {
      const before = h.submitted.length;
      h.type('todo', 't1', { n: t });
      await vi.advanceTimersByTimeAsync(100);
      if (h.submitted.length > before) submittedAt.push(t + 100);
    }
    expect(submittedAt).toEqual([3000, 6000]);
  });
});

describe('validFrom chain + idempotency tokens', () => {
  it("each submission's validFrom equals the previous successful submission's resulting validFrom — no stale or duplicate validFroms", async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    for (let burst = 0; burst < 3; burst++) {
      h.type('todo', 't1', { n: burst + 1 });
      await vi.advanceTimersByTimeAsync(1100);
    }
    expect(h.submitted.map((s) => s.ifUnchangedSince)).toEqual(['validFrom-v1', 'srv-1', 'srv-2']);
    expect(new Set(h.submitted.map((s) => s.ifUnchangedSince)).size).toBe(3);
  });

  it('buffered writes during in-flight chain off the in-flight result validFrom, not the pre-submit validFrom', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // S1 in flight
    expect(h.submitted).toHaveLength(1);
    h.type('todo', 't1', { n: 2 }); // buffered
    h.type('todo', 't1', { n: 3 }); // coalesces
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-after-s1' }]);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(3500); // buffered burst re-enters debounce, then submits
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1]!.ifUnchangedSince).toBe('srv-after-s1');
    expect(h.submitted[1]!.value).toEqual({ n: 3 }); // latest-value coalescing
  });
});

describe('B4 — merge base re-anchors at the commit boundary', () => {
  it("a buffered write chaining onto a clean commit carries the committed value as its base, not the original pre-write value", async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('doc', 'd1', { body: 'V0' }, 'validFrom-v1');

    h.type('doc', 'd1', { body: 'V1' });
    await vi.advanceTimersByTimeAsync(1000); // T1 in flight with value V1, base V0
    expect(h.submitted[0]!.base).toEqual({ body: 'V0' });
    h.type('doc', 'd1', { body: 'V2' }); // buffered behind T1
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-t1' }]); // T1 commits
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(3500); // T2 (the buffered write) submits

    expect(h.submitted).toHaveLength(2);
    // A third party moved the server: T2 conflicts.
    d.pending[1]!.resolve([
      {
        resolution: 'use-server',
        snapshot: { value: { body: 'THIRD-PARTY' }, meta: { validFrom: 'srv-3p' } },
      },
    ]);
    await flushMicrotasks();
    expect(h.nonCommits).toHaveLength(1);
    // The resolver's base is T1's committed value — NOT the stale original V0
    // (a base-not-re-anchored impl double-counts T1's edit in the merge).
    expect(h.nonCommits[0]!.submission.base).toEqual({ body: 'V1' });
  });
});

describe('serial per resource + conflict invocation count', () => {
  it('a cross-client commit landing while local tx is in flight invokes the resolver exactly once, not once per buffered write', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // S1 in flight
    for (let i = 2; i <= 6; i++) h.type('todo', 't1', { n: i }); // 5 buffered writes
    d.pending[0]!.resolve([
      {
        resolution: 'use-server',
        snapshot: { value: { n: 99 }, meta: { validFrom: 'srv-other' } },
      },
    ]);
    await flushMicrotasks();
    expect(h.nonCommits).toHaveLength(1);
  });

  it('different resources have independent timers and interleave freely', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 });
    h.seed('todo', 't2', { n: 0 });
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // t1 in flight (deferred — stays occupied)
    h.type('todo', 't2', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // t2 proceeds despite t1 occupied
    expect(h.submitted.map((s) => s.rid)).toEqual(['t1', 't2']);
  });
});

describe('flush triggers', () => {
  it('flush on unmount: a write inside the quiet window submits exactly once via flush', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 });
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(100); // quiet NOT elapsed
    h.queue.flush('todo', 't1'); // unmount-driven flush
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.submitted).toHaveLength(1); // timers were cancelled — no double submit
  });

  it('flush on blur: same property through the same external trigger', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 });
    h.type('todo', 't1', { n: 1 });
    h.queue.flush(); // blur-driven flush (no-args = all pending)
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.submitted).toHaveLength(1);
  });

  it('flush on dispose: pending writes flush before dispose resolves; nothing submits after', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 });
    h.seed('todo', 't2', { n: 0 });
    h.type('todo', 't1', { n: 1 });
    h.type('todo', 't2', { n: 1 });
    const disposed = h.queue.dispose();
    await flushMicrotasks();
    await expect(disposed).resolves.toBeUndefined();
    expect(h.submitted.map((s) => s.rid).sort()).toEqual(['t1', 't2']);
    // Post-dispose writes and timers produce nothing.
    h.type('todo', 't1', { n: 2 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.submitted).toHaveLength(2);
  });

  it('dispose DROPS a write buffered behind a deferred in-flight tx; the in-flight settles normally (Mn13)', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // S1 in flight (deferred)
    expect(h.submitted).toHaveLength(1);
    h.type('todo', 't1', { n: 2 }); // buffered behind the in-flight tx

    const disposed = h.queue.dispose();
    // The in-flight settles normally (commit) — dispose must wait for it.
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    await expect(disposed).resolves.toBeUndefined();
    expect(h.store.get('todo:t1')!.validFrom).toBe('srv-1'); // in-flight committed normally

    // The buffered follow-up NEVER submits (dropped behind in-flight at dispose).
    expect(h.submitted).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.submitted).toHaveLength(1);
  });
});

describe('explicit multi-resource batch (m9)', () => {
  it('an explicit batch folds pending debounced writes for its resources — no lost write, no separate submission', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.type('todo', 't1', { n: 1 }); // debounced, pending
    await vi.advanceTimersByTimeAsync(100);
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1' },
      { rt: 'todo', rid: 't2' },
    ]);
    await flushMicrotasks();
    // One batch of two submissions; t1's pending edit rode the batch.
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted.find((s) => s.rid === 't1')!.value).toEqual({ n: 1 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.submitted).toHaveLength(2); // the folded write never re-submits
  });

  it('a batch occupies all its keys: buffered writes chain off the batch result; the batch parks until every key is free', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');

    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // t1 single in flight (deferred)
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1' },
      { rt: 'todo', rid: 't2' },
    ]);
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1); // batch parked behind t1's in-flight

    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-t1-a' }]);
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(3); // batch went out (2 submissions)
    const batchT1 = h.submitted.find((s, i) => i > 0 && s.rid === 't1')!;
    expect(batchT1.ifUnchangedSince).toBe('srv-t1-a'); // chained off the released in-flight result

    // Buffered write to a batch member while the batch is in flight…
    h.type('todo', 't1', { n: 5 });
    d.pending[1]!.resolve([
      { resolution: 'committed', validFrom: 'srv-t1-b' },
      { resolution: 'committed', validFrom: 'srv-t2-a' },
    ]);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(3500);
    // …chains off the batch's resulting validFrom for that resource.
    expect(h.submitted.at(-1)!).toMatchObject({ rid: 't1', ifUnchangedSince: 'srv-t1-b' });
  });

  // Mutation: wake parked batches after releaseKey's own send, as it did → t1 leaves alone,
  // carrying the batch's delete, and the batch goes out after it → red.
  it('a batch parked behind a quiet-0 write takes the key whole when it is released, op and all', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks(); // t1 in flight
    h.type('todo', 't1', { n: 2 }, { quietMs: 0 }); // held for t1's release
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1', op: 'delete' },
      { rt: 'todo', rid: 't2', value: { n: 5 } },
    ]);
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-t1-a' }]);
    await flushMicrotasks();
    expect(h.signals).toHaveLength(2);
    expect(h.submitted.slice(1)).toMatchObject([
      { rid: 't1', op: 'delete', ifUnchangedSince: 'srv-t1-a' },
      { rid: 't2', value: { n: 5 } },
    ]);
  });
});

describe('connection gate (decided 2026-06-11)', () => {
  it('disconnect suspends the write path: no submission, no timers while disconnected; reconnect flushes exactly one coalesced submission', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(100);
    h.queue.setConnectionState('reconnecting');
    await vi.advanceTimersByTimeAsync(60_000); // quiet, maxWait, timeout — all suspended
    expect(h.submitted).toHaveLength(0);
    expect(h.nonCommits).toHaveLength(0); // nothing timed out / rolled back
    h.type('todo', 't1', { n: 2 }); // keeps coalescing while offline
    h.queue.flush('todo', 't1'); // a blur while offline holds too
    await vi.advanceTimersByTimeAsync(60_000); // offline writes must not arm timers either
    expect(h.submitted).toHaveLength(0);
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    expect(h.submitted[0]!).toMatchObject({ ifUnchangedSince: 'validFrom-v1', value: { n: 2 } });
  });

  it('in-flight at disconnect: never rolled back, timeout suspended; a reconnect alone sends nothing again, and the original send settles it', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // S1 in flight (deferred — server never answers)
    expect(h.submitted).toHaveLength(1);

    h.queue.setConnectionState('reconnecting');
    await vi.advanceTimersByTimeAsync(120_000); // way past timeoutMs
    expect(h.nonCommits).toHaveLength(0); // the 10s timeout did NOT fire while disconnected

    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    // Inside the host's grace period the answer arrives on the new socket, so a reconnect alone
    // sends nothing again; it re-arms the timeout on the SAME attempt. Past the grace period the
    // host says so, and `resendInFlight` sends it again (the resend tests below).
    // Capable-of-failing: revert to re-submit-on-reconnect and this becomes length 2.
    expect(h.submitted).toHaveLength(1);

    // The original send's answer arrives on the new socket → commit.
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    h.type('todo', 't1', { n: 2 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(h.submitted.at(-1)!.ifUnchangedSince).toBe('srv-1');
  });

  // Mutation: the reconnect sends dirty keys one at a time before waking parked batches, as it
  // did → three sends, the delete alone → red.
  it('a batch made offline leaves as one on reconnect, carrying its ops', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.queue.setConnectionState('reconnecting');
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1', op: 'delete' },
      { rt: 'todo', rid: 't2', value: { n: 5 } },
    ]);
    expect(h.submitted).toHaveLength(0);
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    expect(h.signals).toHaveLength(1);
    expect(h.submitted).toMatchObject([{ rid: 't1', op: 'delete' }, { rid: 't2', value: { n: 5 } }]);
  });

  it('after reconnect the re-armed in-flight timeout still backstops a genuinely-lost RESULT (A)', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.submitted).toHaveLength(1);

    h.queue.setConnectionState('reconnecting');
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1); // a reconnect alone sends nothing again

    // The RESULT is genuinely lost and nothing reported it. The timeout was suspended on disconnect and
    // RE-ARMED on reconnect (same attempt), so it still fires → the engine retries (nonCommit timeout).
    // Capable-of-failing: drop the reconnect `armTimeout` and this never fires (nonCommits stays 0).
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.nonCommits).toHaveLength(1);
    expect((h.nonCommits[0]!.outcome as { queueSignal?: string }).queueSignal).toBe('timeout');
    void d;
  });
});

describe('connection gate — every non-connected literal (Mn8)', () => {
  // The gate predicate is `state !== 'connected'`, not `=== 'reconnecting'`.
  // Drive it via every non-connected literal so an impl that special-cases one
  // (or treats 'disconnected' as a hard-rollback state) is caught.
  for (const downState of ['connecting', 'reconnecting', 'disconnected'] as const) {
    it(`in-flight during '${downState}': no timeout/rollback; a reconnect alone sends nothing again`, async () => {
      const h = makeHarness();
      const d = deferredResponder();
      h.setResponder(d.responder);
      h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
      h.type('todo', 't1', { n: 1 });
      await vi.advanceTimersByTimeAsync(1000); // in flight (deferred)
      expect(h.submitted).toHaveLength(1);

      h.queue.setConnectionState(downState);
      await vi.advanceTimersByTimeAsync(120_000); // past timeoutMs
      expect(h.nonCommits).toHaveLength(0); // no timeout, no rollback while not connected

      h.queue.setConnectionState('connected');
      await flushMicrotasks();
      expect(h.submitted).toHaveLength(1); // a reconnect alone sends nothing again

      d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
      await flushMicrotasks();
      expect(h.nonCommits).toHaveLength(0); // the original send's answer committed cleanly
    });

    it(`a write during '${downState}' holds (no submit, no armed timers) until reconnect`, async () => {
      const h = makeHarness();
      h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
      h.queue.setConnectionState(downState); // go offline first
      h.type('todo', 't1', { n: 1 });
      await vi.advanceTimersByTimeAsync(60_000); // a held write must NOT arm timers / submit
      expect(h.submitted).toHaveLength(0);
      h.queue.setConnectionState('connected');
      await flushMicrotasks();
      expect(h.submitted).toHaveLength(1);
      expect(h.submitted[0]!).toMatchObject({ ifUnchangedSince: 'validFrom-v1', value: { n: 1 } });
    });
  }
});

describe('resend when answers may be lost (resendInFlight)', () => {
  // These run here rather than in /live because each asserts an ordering of the queue's own
  // events — which attempt an answer belongs to, which timer is live — that a running system
  // cannot arrange on demand. The client-outcome scenario's resend limb runs the real drop.

  /** A send in flight when the connection drops, then a reconnect. */
  async function droppedInFlight() {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.submitted).toHaveLength(1);
    h.queue.setConnectionState('reconnecting');
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    return { h, d };
  }

  it('sends a dropped batch again as a new attempt with the same submission, aborting the first send', async () => {
    const { h } = await droppedInFlight();
    h.queue.resendInFlight();
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1]).toMatchObject({ ifUnchangedSince: 'validFrom-v1', value: { n: 1 }, attempt: 2 });
    expect(h.signals[0]!.aborted).toBe(true);
    expect(h.signals[1]!.aborted).toBe(false);
  });

  it('settles on the resend\'s answer; a late answer to the first send is stale', async () => {
    const { h, d } = await droppedInFlight();
    h.queue.resendInFlight();
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-stale' }]);
    await flushMicrotasks();
    d.pending[1]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    h.type('todo', 't1', { n: 2 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(h.submitted.at(-1)!.ifUnchangedSince).toBe('srv-1');
  });

  it('the resend\'s own timeout runs: a resend that is never answered times out', async () => {
    const { h } = await droppedInFlight();
    h.queue.resendInFlight();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.nonCommits).toHaveLength(1);
    expect(h.nonCommits[0]!.outcome).toEqual({ queueSignal: 'timeout' });
  });

  it('sends nothing again that did not go out before the drop', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.queue.setConnectionState('reconnecting');
    h.type('todo', 't1', { n: 1 }); // held offline
    h.queue.setConnectionState('connected'); // the reconnect flushes it
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    h.queue.resendInFlight();
    expect(h.submitted).toHaveLength(1);
  });

  it('sends a dropped batch again only once, and a later drop marks its resend', async () => {
    const { h } = await droppedInFlight();
    h.queue.resendInFlight();
    h.queue.resendInFlight(); // a second report on the same connection
    expect(h.submitted).toHaveLength(2);
    h.queue.setConnectionState('reconnecting');
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    h.queue.resendInFlight();
    expect(h.submitted).toHaveLength(3);
    expect(h.submitted[2]!.attempt).toBe(3);
  });

  it('a send\'s signal aborts once its answer settles the batch', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(h.signals[0]!.aborted).toBe(true);
  });

  it('sends nothing again for a batch already answered whose resolver is still deciding', async () => {
    // Dropped, then answered inside the grace period: the batch settled but stays open while its
    // resolver decides. A second drop past the grace period must not send it again.
    const { h, d } = await droppedInFlight();
    h.setNonCommitBehavior(() => {}); // the resolver never concludes
    d.pending[0]!.resolve([{ resolution: 'use-server', snapshot: { value: { n: 9 }, meta: { validFrom: 'srv-1' } } }]);
    await flushMicrotasks();
    expect(h.nonCommits).toHaveLength(1);
    h.queue.setConnectionState('reconnecting');
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    h.queue.resendInFlight();
    expect(h.submitted).toHaveLength(1);
  });
});

describe('a Client that stopped for good (clientStopped)', () => {
  // These run here rather than in /live alone because each asserts what the queue sends at the
  // moment the Client stops, which a running system cannot hold still. The client-outcome
  // scenario's session limb ends a real session under a waiting write.

  /** The refusal a stopped Client gives each call; its name is all the queue passes on. */
  const refused = Object.assign(new Error('Token refresh failed: 401'), { name: 'LoginRequiredError' });

  /** Offline with writes held, then the Client stops: it goes disconnected, then says so. */
  function stopsWith(h: ReturnType<typeof makeHarness>) {
    h.setResponder(async () => { throw refused; });
    h.queue.setConnectionState('disconnected');
    h.queue.clientStopped();
  }

  // Mutation: clientStopped sends nothing → the write stays held and nothing settles → red.
  it('sends a write held offline at once, and it settles as the Client refuses it', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.queue.setConnectionState('reconnecting');
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.submitted).toHaveLength(0);
    stopsWith(h);
    await flushMicrotasks();
    expect(h.submitted).toMatchObject([{ rid: 't1', value: { n: 1 } }]);
    expect(h.nonCommits).toMatchObject([{ outcome: { queueSignal: 'infrastructure-error', error: refused } }]);
  });

  // Mutation: drop clientStopped's wakeParked → the batch stays parked → red.
  it('sends a batch parked offline at once, as one', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.queue.setConnectionState('reconnecting');
    h.queue.explicitBatch([{ rt: 'todo', rid: 't1' }, { rt: 'todo', rid: 't2' }]);
    stopsWith(h);
    await flushMicrotasks();
    expect(h.signals).toHaveLength(1);
    expect(h.submitted).toHaveLength(2);
    expect(h.nonCommits).toHaveLength(2);
  });

  // Mutation: the write path gates on `connected` alone, as it did → the later write is held → red.
  // Mutation: a reconnect leaves the stop set → the write after the next drop is sent → red.
  it('sends each later write, until the Client connects again', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    stopsWith(h);
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.submitted).toHaveLength(1);

    h.setResponder(async (subs) => subs.map(() => ({ resolution: 'committed' as const, validFrom: 'srv-1' })));
    h.queue.setConnectionState('connected');
    h.queue.setConnectionState('reconnecting');
    h.type('todo', 't1', { n: 2 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.submitted).toHaveLength(1);
  });

  // Mutation: explicitBatch sends only when `connected`, as it did → the batch parks → red.
  it('sends a batch made after the stop at once', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    stopsWith(h);
    h.queue.explicitBatch([{ rt: 'todo', rid: 't1', value: { n: 1 } }]);
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    expect(h.nonCommits).toMatchObject([{ outcome: { queueSignal: 'infrastructure-error', error: refused } }]);
  });
});

describe('the hold while the Client catches up (holdWrites, releaseWrites)', () => {
  // These run here rather than in /live alone because each asserts what the queue sends, and when,
  // against an answer that arrives at a moment the test picks. One host answers on one socket in
  // the order it sends, so the running system does not build these orders on demand. The
  // stale-write-catches-up scenario drives the hold on a running stack.

  /** A decider that records what it is asked and decides every transaction with `outcome`. */
  function decider(outcome: unknown) {
    const asked: HeldMember[][] = [];
    const decide = (members: HeldMember[]) => {
      asked.push(members);
      return members.map(() => outcome);
    };
    return { asked, decide };
  }

  // Mutation: the hold is not part of canSend → both leave during the hold → red.
  it('sends no write while held, and sends each it kept once released', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.queue.holdWrites();
    h.type('todo', 't1', { n: 1 });
    h.queue.explicitBatch([{ rt: 'todo', rid: 't2', value: { n: 2 } }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.submitted).toHaveLength(0);
    h.queue.releaseWrites();
    await flushMicrotasks();
    expect(h.submitted.map((s) => s.rid).sort()).toEqual(['t1', 't2']);
  });

  // Mutation: holdWrites suspends in-flight timers, as a disconnect does → no timeout → red.
  it('a write sent before the hold keeps its timeout', async () => {
    const h = makeHarness();
    h.setResponder(deferredResponder().responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    h.queue.holdWrites();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.nonCommits).toMatchObject([{ outcome: { queueSignal: 'timeout' } }]);
  });

  // Mutation: check sent writes too, deciding each open batch at the release → the sent write ends
  // with the decision and not its answer → red.
  it('a write sent before the hold is left to its answer, and never decided', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    h.queue.holdWrites();
    h.type('todo', 't1', { n: 2 }, { quietMs: 0 }); // buffered behind the write sent
    const { asked, decide } = decider({ resolution: 'decided' });
    h.queue.releaseWrites(decide);
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    expect(asked).toEqual([]);
    expect(h.nonCommits).toEqual([]);
    expect(h.submitted.map((s) => s.value)).toEqual([{ n: 1 }, { n: 2 }]);
    expect(h.submitted[1]!.ifUnchangedSince).toBe('srv-1');
  });

  // Mutation: releaseWrites ignores `decide` → the batch is sent → red.
  it('a batch the release decides settles with its outcomes, unsent, and the decider sees each op', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.queue.holdWrites();
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1', value: { n: 1 } },
      { rt: 'todo', rid: 't2', op: 'delete' },
    ]);
    const { asked, decide } = decider({ resolution: 'decided' });
    h.queue.releaseWrites(decide);
    await flushMicrotasks();
    expect(h.submitted).toEqual([]);
    expect(asked).toEqual([[
      { rt: 'todo', rid: 't1', ifUnchangedSince: 'validFrom-t1' },
      { rt: 'todo', rid: 't2', ifUnchangedSince: 'validFrom-t2', op: 'delete' },
    ]]);
    expect(h.nonCommits.map((e) => [e.submission.rid, e.outcome])).toEqual([
      ['t1', { resolution: 'decided' }],
      ['t2', { resolution: 'decided' }],
    ]);
  });

  // Mutation: a decided batch leaves at once, its keys busy or not → it settles while the write
  // sent before the hold is still waiting → red.
  it('a batch parked behind a write sent before the hold is decided at the release, and settles once its key frees', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    h.queue.holdWrites();
    h.queue.explicitBatch([{ rt: 'todo', rid: 't1', value: { n: 5 } }]);
    const { asked, decide } = decider({ resolution: 'decided' });
    h.queue.releaseWrites(decide);
    await flushMicrotasks();
    expect(asked).toEqual([[{ rt: 'todo', rid: 't1', ifUnchangedSince: 'validFrom-v1' }]]);
    expect(h.nonCommits).toEqual([]);
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    expect(h.submitted.map((s) => s.value)).toEqual([{ n: 1 }]);
    expect(h.nonCommits.map((e) => [e.submission.value, e.outcome])).toEqual([[{ n: 5 }, { resolution: 'decided' }]]);
  });

  // Mutation: the release sends each dirty free key, a parked batch's included, as it did → t2
  // leaves alone while its transaction waits for t1 → red.
  it('a transaction parked behind a write sent before the hold leaves whole once its keys free', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    h.queue.holdWrites();
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1', value: { n: 5 } },
      { rt: 'todo', rid: 't2', value: { n: 5 } },
    ]);
    h.queue.releaseWrites();
    await flushMicrotasks();
    expect(d.pending.map((p) => p.subs.map((s) => s.rid)), 'no key of a parked transaction may leave alone').toEqual([['t1']]);
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    expect(d.pending.map((p) => p.subs.map((s) => s.rid))).toEqual([['t1'], ['t1', 't2']]);
  });

  // Mutation: the reconnect sends each dirty free key, a parked batch's included, as it did → t2
  // leaves alone → red.
  it('a reconnect leaves a parked transaction whole while one of its keys is busy', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    h.queue.setConnectionState('reconnecting');
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1', value: { n: 5 } },
      { rt: 'todo', rid: 't2', value: { n: 5 } },
    ]);
    h.queue.setConnectionState('connected');
    await flushMicrotasks();
    const sent = () => d.pending.map((p) => p.subs.map((s) => s.rid));
    expect(sent().filter((rids) => !rids.includes('t1')), 'a reconnect may not send a key its transaction holds').toEqual([]);
    for (const p of [...d.pending]) p.resolve(p.subs.map(() => ({ resolution: 'committed' as const, validFrom: 'srv-1' })));
    await flushMicrotasks();
    expect(sent().at(-1)).toEqual(['t1', 't2']);
  });

  // Mutation: a debounced timer sends a parked batch's key, as it did → t2 leaves alone → red.
  // Mutation: leave drops the edit made while the batch waited → no third send → red.
  it('an edit made while a transaction waits leaves after it, and the transaction leaves whole', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    h.queue.explicitBatch([
      { rt: 'todo', rid: 't1', value: { n: 5 } },
      { rt: 'todo', rid: 't2', value: { n: 5 } },
    ]);
    h.type('todo', 't2', { n: 7 }, { quietMs: 0 });
    await flushMicrotasks();
    expect(d.pending.map((p) => p.subs.map((s) => s.rid)), 'an edit may not send a key its transaction holds').toEqual([['t1']]);
    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    await flushMicrotasks();
    expect(d.pending[1]!.subs.map((s) => [s.rid, s.value])).toEqual([['t1', { n: 5 }], ['t2', { n: 5 }]]);
    d.pending[1]!.resolve([
      { resolution: 'committed', validFrom: 'srv-2' },
      { resolution: 'committed', validFrom: 'srv-2' },
    ]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(d.pending.slice(2).map((p) => p.subs.map((s) => [s.rid, s.value, s.ifUnchangedSince])), 'the edit made while it waited must be sent after it').toEqual([[['t2', { n: 7 }, 'srv-2']]]);
  });

  // Mutation: explicitBatch sets the key's payload when it parks, as it did → the first batch
  // leaves with the second's value → red.
  it('two batches parked on one key each leave with their own value', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.queue.holdWrites();
    h.queue.explicitBatch([{ rt: 'todo', rid: 't1', value: { n: 1 } }]);
    h.queue.explicitBatch([{ rt: 'todo', rid: 't1', value: { n: 2 } }]);
    h.queue.releaseWrites();
    await flushMicrotasks();
    await flushMicrotasks();
    expect(h.submitted.map((s) => s.value)).toEqual([{ n: 1 }, { n: 2 }]);
  });

  // Mutation: the reconnect sends every dirty key, held or not, as it did → red.
  it('a reconnect while held sends nothing until the release', async () => {
    const h = makeHarness();
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.queue.holdWrites();
    h.queue.setConnectionState('reconnecting');
    h.type('todo', 't1', { n: 1 });
    h.queue.setConnectionState('connected');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.submitted).toHaveLength(0);
    h.queue.releaseWrites();
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
  });

  // Mutation: resubmitTogether sends whatever the hold → the resends leave during the hold → red.
  // Mutation: the release sends a held resend without asking `decide` → the decider hears nothing
  // of it → red.
  it('a resend made while held waits for the release, which decides it or sends it', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.setNonCommitBehavior((outcome, _s, api) => {
      const o = outcome as MockOutcome;
      if (o.resolution === 'use-server') {
        api.resubmit({ ifUnchangedSince: o.snapshot.meta.validFrom, value: { merged: true }, base: o.snapshot.value });
      } else {
        api.fail();
      }
    });
    h.seed('doc', 'd1', { body: 'L' }, 'validFrom-v1');
    h.seed('doc', 'd2', { body: 'L' }, 'validFrom-v1');
    h.type('doc', 'd1', { body: 'L1' }, { quietMs: 0 });
    h.type('doc', 'd2', { body: 'L2' }, { quietMs: 0 });
    await flushMicrotasks();
    expect(h.submitted.map((s) => s.rid), 'fixture guard: both writes are sent').toEqual(['d1', 'd2']);
    h.queue.holdWrites();
    d.pending[0]!.resolve([{ resolution: 'use-server', snapshot: { value: { body: 'S1' }, meta: { validFrom: 'srv-s1' } } }]);
    d.pending[1]!.resolve([{ resolution: 'use-server', snapshot: { value: { body: 'S2' }, meta: { validFrom: 'srv-s2' } } }]);
    await flushMicrotasks();
    expect(h.submitted.length, 'a resend must not leave while the hold is on').toBe(2);

    const asked: HeldMember[][] = [];
    h.queue.releaseWrites((members) => {
      asked.push(members);
      return members[0]!.rid === 'd1' ? [{ resolution: 'decided' }] : undefined;
    });
    await flushMicrotasks();
    expect(asked.map((m) => m.map((x) => [x.rid, x.ifUnchangedSince])), 'the release must ask about each resend it kept')
      .toEqual([[['d1', 'srv-s1']], [['d2', 'srv-s2']]]);
    expect(h.submitted.slice(2).map((s) => [s.rid, s.ifUnchangedSince]), 'the resend the release did not decide is sent')
      .toEqual([['d2', 'srv-s2']]);
    expect(h.nonCommits.at(-1)!.outcome).toEqual({ resolution: 'decided' });
  });

  // Mutation: dispose leaves parked batches alone → nothing is sent for them → red.
  // Mutation: dispose sends only the parked batches free when it starts → the one parked behind
  // the write in flight is never sent → red.
  it('dispose sends each parked batch: one the hold parked at once, one behind a write in flight once it settles', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 }, 'validFrom-t1');
    h.seed('todo', 't2', { n: 0 }, 'validFrom-t2');
    h.type('todo', 't1', { n: 1 }, { quietMs: 0 });
    await flushMicrotasks();
    expect(h.submitted, 'fixture guard: the first write is in flight').toHaveLength(1);
    h.queue.holdWrites();
    h.queue.explicitBatch([{ rt: 'todo', rid: 't1', value: { n: 2 } }]); // behind the write in flight
    h.queue.explicitBatch([{ rt: 'todo', rid: 't2', value: { n: 3 } }]); // parked by the hold
    let disposed = false;
    void h.queue.dispose().then(() => {
      disposed = true;
    });
    await flushMicrotasks();
    expect(h.submitted.map((s) => s.value), 'dispose must send the batch the hold parked').toEqual([{ n: 1 }, { n: 3 }]);

    d.pending[0]!.resolve([{ resolution: 'committed', validFrom: 'srv-1' }]);
    d.pending[1]!.resolve([{ resolution: 'committed', validFrom: 'srv-2' }]);
    for (let i = 0; i < 4; i++) await flushMicrotasks();
    expect(h.submitted.map((s) => s.value), 'dispose must send the batch parked behind the write in flight once it settles')
      .toEqual([{ n: 1 }, { n: 3 }, { n: 2 }]);
    expect(h.submitted[2]!.ifUnchangedSince).toBe('srv-1');
    expect(disposed, 'dispose waits for the last batch').toBe(false);
    d.pending[2]!.resolve([{ resolution: 'committed', validFrom: 'srv-3' }]);
    for (let i = 0; i < 4; i++) await flushMicrotasks();
    expect(disposed).toBe(true);
  });

  // Mutation: clientStopped leaves the hold on → the write after the next connection waits → red.
  it('a stop sends what the hold kept, and the next connection holds nothing', async () => {
    const h = makeHarness();
    const refused = Object.assign(new Error('Token refresh failed: 401'), { name: 'LoginRequiredError' });
    h.seed('todo', 't1', { n: 0 }, 'validFrom-v1');
    h.queue.holdWrites();
    h.type('todo', 't1', { n: 1 });
    h.setResponder(async () => { throw refused; });
    h.queue.setConnectionState('disconnected');
    h.queue.clientStopped();
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    expect(h.nonCommits).toMatchObject([{ outcome: { queueSignal: 'infrastructure-error', error: refused } }]);

    h.setResponder(async (subs) => subs.map(() => ({ resolution: 'committed' as const, validFrom: 'srv-1' })));
    h.queue.setConnectionState('connected');
    h.type('todo', 't1', { n: 2 }, { quietMs: 0 });
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(2);
  });
});

describe('in-flight infra timeout (while connected)', () => {
  it('a non-answering server while CONNECTED fires the timeout outcome once', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 });
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(1000); // in flight
    await vi.advanceTimersByTimeAsync(10_000); // timeoutMs elapses
    expect(h.nonCommits).toHaveLength(1);
    expect(h.nonCommits[0]!.outcome).toEqual({ queueSignal: 'timeout' });
    expect(h.signals[0]!.aborted).toBe(true); // the timeout ends the send's wait too
  });

  it('a send dispose makes is bounded by the timeout too, so dispose cannot wait forever', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.seed('todo', 't1', { n: 0 });
    h.type('todo', 't1', { n: 1 });
    let disposed = false;
    void h.queue.dispose().then(() => { disposed = true; });
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.nonCommits[0]!.outcome).toEqual({ queueSignal: 'timeout' });
    expect(disposed).toBe(true);
  });
});

describe('per-type configuration', () => {
  it('transactionDebounce(rt, …) overrides quiet/maxWait for that type only', async () => {
    const h = makeHarness();
    h.queue.transactionDebounce('chat', { quietMs: 50 });
    h.seed('chat', 'c1', { text: '' });
    h.seed('todo', 't1', { n: 0 });
    h.type('chat', 'c1', { text: 'hi' });
    h.type('todo', 't1', { n: 1 });
    await vi.advanceTimersByTimeAsync(60);
    expect(h.submitted.map((s) => s.rt)).toEqual(['chat']); // chat flushed at 50ms; todo still quiet
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.submitted.map((s) => s.rt)).toEqual(['chat', 'todo']);
  });
});

describe('conflict re-submission (use-this chain plumbing for the conflict-outcome engine)', () => {
  it('api.resubmit names the server validFrom with the re-anchored base, and buffered writes chain after it', async () => {
    const h = makeHarness();
    const d = deferredResponder();
    h.setResponder(d.responder);
    h.setNonCommitBehavior((outcome, _s, api) => {
      const o = outcome as MockOutcome;
      if (o.resolution === 'use-server') {
        // a use-this style resolver: merged value at the server's validFrom
        api.resubmit({
          ifUnchangedSince: o.snapshot.meta.validFrom,
          value: { merged: true },
          base: o.snapshot.value,
        });
      } else {
        api.fail();
      }
    });
    h.seed('doc', 'd1', { body: 'L' }, 'validFrom-v1');
    h.type('doc', 'd1', { body: 'L1' });
    await vi.advanceTimersByTimeAsync(1000);
    d.pending[0]!.resolve([
      { resolution: 'use-server', snapshot: { value: { body: 'S1' }, meta: { validFrom: 'srv-s1' } } },
    ]);
    await flushMicrotasks();
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1]!).toMatchObject({ ifUnchangedSince: 'srv-s1', value: { merged: true } });
    expect(h.submitted[1]!.base).toEqual({ body: 'S1' }); // base = previous conflict's server snapshot
    d.pending[1]!.resolve([{ resolution: 'committed', validFrom: 'srv-final' }]);
    await flushMicrotasks();
    h.type('doc', 'd1', { body: 'L2' });
    await vi.advanceTimersByTimeAsync(1100);
    expect(h.submitted.at(-1)!.ifUnchangedSince).toBe('srv-final');
  });
});
