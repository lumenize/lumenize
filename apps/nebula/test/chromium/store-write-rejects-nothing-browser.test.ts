/**
 * A write the store makes holds no Promise, so when it ends in anything but a commit it leaves no
 * unhandled rejection behind (ADR-026). A `transaction` a page calls rejects instead, and the page
 * catches it; a `v-model` write has no Promise a page could hold.
 *
 * In the `chromium` project because only a browser raises `unhandledrejection`: the `frontend`
 * project's jsdom never does, so the same test there could not fail. The engine is the real one,
 * with the real debounce queue under it; the server is scripted, one answer for each end the
 * engine handles before it settles, since a real Star cannot be asked for each on demand. The
 * control shows the listener does hear a rejection nobody holds.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  createConflictOutcomeEngine,
  type ServerBatchResponse,
} from '../../../../packages/resources/src/frontend/conflict-outcome';
import type { QueueSubmission } from '../../../../packages/resources/src/frontend/debounce';
import { scriptedCopies } from '../frontend/scripted-copies';

const NODE = '00000000-0000-4000-8000-0000000000aa';
const TOMB = { value: { v: 'gone' }, meta: { validFrom: 'e-dead', deleted: true } };

/** An engine over a scripted server, its store a plain map, with an in-flight timeout of `timeoutMs`. */
function engineAnswering(answer: (subs: QueueSubmission[]) => Promise<ServerBatchResponse>, timeoutMs = 10_000) {
  const store = new Map<string, { value: unknown; validFrom?: string }>([['doc:r1', { value: { v: 'orig' }, validFrom: 'e1' }]]);
  const copies = scriptedCopies();
  const engine = createConflictOutcomeEngine({
    submitBatch: async (subs) => copies.split(await answer(subs), subs.map((s) => s.rid)),
    catchUp: copies.catchUp,
    readResource: (rt, rid) => store.get(`${rt}:${rid}`) ?? { value: undefined },
    applyServer: (rt, rid, snap) => store.set(`${rt}:${rid}`, { value: snap.value, validFrom: snap.meta.validFrom }),
    applyFanout: (rt, rid, snap) => store.set(`${rt}:${rid}`, { value: snap.value, validFrom: snap.meta.validFrom }),
    applyCommit: (rt, rid, validFrom) => { store.get(`${rt}:${rid}`)!.validFrom = validFrom; },
    rollbackTo: (rt, rid, value) => { store.get(`${rt}:${rid}`)!.value = value; },
    applyResolvedValue: (rt, rid, value) => { store.get(`${rt}:${rid}`)!.value = value; },
    flash: () => {},
    quietMs: 0,
    timeoutMs,
  });
  engine.onTransactionResourceResolution('doc', (_rid, res) =>
    res.kind === 'conflict-pending' ? { kind: 'use-this', value: { v: 'mine' } } : undefined, { maxRetries: 0 });
  return { engine, store };
}

let heard: unknown[] = [];
const listen = (e: PromiseRejectionEvent) => { heard.push(e.reason); };
afterEach(() => { window.removeEventListener('unhandledrejection', listen); });

/** Long enough for the browser to report a rejection nobody handled. */
const settleTurns = () => new Promise((r) => setTimeout(r, 300));

describe('a store write that ends without a commit', () => {
  const ends: Array<[string, () => Promise<ServerBatchResponse>, number?]> = [
    ['a refused validation', async () => ({ resources: [{ result: 'validation-failed', errors: {} }] })],
    ['a refused permission', async () => ({ resources: [{ result: 'permission-denied', nodeId: NODE, permission: 'write' }] })],
    ['a conflict past its retries', async () => ({ resources: [{ result: 'conflict', snapshot: { value: { v: 'srv' }, meta: { validFrom: 'e2' } } }] })],
    ['a write to a deleted resource', async () => ({ resources: [{ result: 'deleted', tombstone: TOMB }] })],
    ['a failed send', async () => { throw new Error('the socket failed'); }],
    ['a stale version', async () => ({ ontologyStale: { clientVersion: '1', currentVersion: '2' } })],
    ['a timeout', () => new Promise<ServerBatchResponse>(() => {}), 50],
  ];

  // Mutation: let a write the store makes reject a Promise of its own with nothing attached → each
  // row hears it.
  it.each(ends)('%s fires no unhandledrejection', async (_what, answer, timeoutMs) => {
    heard = [];
    window.addEventListener('unhandledrejection', listen);
    const { engine, store } = engineAnswering(answer, timeoutMs);
    store.get('doc:r1')!.value = { v: 'typed' };
    engine.write('doc', 'r1', { preWriteValue: { v: 'orig' } });
    await new Promise((r) => setTimeout(r, (timeoutMs ?? 0) + 50));
    await settleTurns();
    expect(heard).toEqual([]);
  });

  it('control: a transaction nobody awaits, refused the same way, is heard', async () => {
    heard = [];
    window.addEventListener('unhandledrejection', listen);
    const { engine } = engineAnswering(async () => ({ resources: [{ result: 'validation-failed', errors: {} }] }));
    void engine.transaction([{ rt: 'doc', rid: 'r1' }]);
    await settleTurns();
    expect(heard.map((e) => (e as Error).name)).toEqual(['TransactionRefusedError']);
  });
});
