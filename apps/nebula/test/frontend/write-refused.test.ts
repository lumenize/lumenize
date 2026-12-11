/**
 * Every end of a write, side by side: which ones add a toast and leave the entry a `writeError`.
 *
 * A write the page did not await, a store write, gets both at every end that did not commit, but a
 * lost conflict. A write the page awaited through `transaction()` gets neither, since it rejects to
 * its caller. A stop's Error, and the `AbortError` of a stop the page asked for, set `writeError`
 * and add no toast, since the stop says so once for the page.
 *
 * It runs here, over the real engine and the real store with only the mesh transport scripted,
 * because no live path produces an unrecognized result or a parked conflict on demand, and the
 * table needs every end side by side. The running system's limbs are in `toasts-in-an-app`,
 * `catch-up-keeps-failing`, `impersonation-lifecycle` and `dev-star-follows-the-build`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createNebulaStore } from '../../../../packages/resources/src/frontend/create-nebula-client';
import { TransactionRefusedError } from '../../../../packages/resources/src/errors';
import type { ServerBatchResponse } from '../../../../packages/resources/src/frontend/conflict-outcome';
import { MockClient, type MockServerResult } from './mock-client';

const NODE = '00000000-0000-4000-8000-0000000000aa';

/** An Error named as one that crossed the wire arrives, class lost. */
function named(name: string, message = name): Error {
  const e = new Error(message);
  e.name = name;
  return e;
}

const SERVER = { value: { body: 'server' }, meta: { validFrom: 'e2' } };

type Row = {
  name: string;
  /** Scripts the mock's server, and any handler, before the write. */
  script: (c: MockClient) => void;
  /** The toast a store write adds, or `null` for none. */
  toast: { message: string; color: string; reload?: true } | null;
  /** The `name` of the `writeError` a store write leaves, or `null` for none. */
  writeError: string | null;
  /** Milliseconds to let pass after the write; a timeout needs the engine's own. */
  wait?: number;
};

const answer = (r: MockServerResult) => (c: MockClient) => { c.txnResponder = () => r; };
const batch = (fn: () => Promise<ServerBatchResponse>) => (c: MockClient) => { c.batchResponder = fn; };

const ROWS: Row[] = [
  { name: 'a commit', script: () => {}, toast: null, writeError: null },
  { name: 'a lost conflict', script: answer({ result: 'conflict', snapshot: SERVER }), toast: null, writeError: null },
  {
    name: 'a refused permission',
    script: answer({ result: 'permission-denied', nodeId: NODE, permission: 'write' }),
    toast: { message: 'You do not have permission to make this change.', color: 'error' },
    writeError: 'TransactionRefusedError',
  },
  {
    name: 'a failed validation',
    script: answer({ result: 'validation-failed', errors: { body: 'too short' } }),
    toast: { message: 'This change was not saved, since a value in it is not valid.', color: 'error' },
    writeError: 'TransactionRefusedError',
  },
  {
    name: 'a deleted resource',
    script: answer({ result: 'deleted', tombstone: { value: { body: 'gone' }, meta: { validFrom: 'e2', deleted: true } } }),
    toast: { message: 'This was deleted, so your change was not saved.', color: 'error' },
    writeError: 'TransactionRefusedError',
  },
  {
    name: 'retries that ran out',
    script: (c) => {
      c.engine.onTransactionResourceResolution('doc', (_rid, r) => (r.kind === 'conflict-pending' ? { kind: 'use-this', value: { body: 'merged' } } : undefined), { maxRetries: 0 });
      c.txnResponder = () => ({ result: 'conflict', snapshot: SERVER });
    },
    toast: { message: 'Someone else kept changing this, so your change was not saved. Try again.', color: 'error' },
    writeError: 'TransactionRefusedError',
  },
  {
    name: 'a conflict parked for a person',
    script: (c) => {
      c.engine.onTransactionResourceResolution('doc', (_rid, r) => (r.kind === 'conflict-pending' ? { kind: 'human-in-the-loop' } : undefined));
      c.txnResponder = () => ({ result: 'conflict', snapshot: SERVER });
    },
    toast: { message: 'Someone else changed this too, so your change is waiting for you to merge it.', color: 'warning' },
    writeError: 'TransactionRefusedError',
  },
  {
    name: 'a stale ontology',
    script: batch(async () => ({ ontologyStale: { clientVersion: 'v1', currentVersion: 'v2' } })),
    toast: { message: 'This page is out of date, so a change was not saved. Reload it to go on.', color: 'warning', reload: true },
    writeError: 'OntologyStaleError',
  },
  {
    name: 'a timeout',
    script: batch(() => new Promise(() => {})),
    toast: { message: 'A change got no answer in time, so it was not saved.', color: 'error' },
    writeError: 'TimeoutError',
    wait: 1_100,
  },
  {
    name: 'a send that failed',
    script: batch(async () => { throw new Error('the wire went down'); }),
    toast: { message: 'A change could not be sent, so it was not saved.', color: 'error' },
    writeError: 'Error',
  },
  {
    name: 'a catch-up that brought no copy',
    script: answer({ result: 'conflict' }),
    toast: { message: 'A change could not be checked against the latest copy, so it was not saved.', color: 'error' },
    writeError: 'Error',
  },
  {
    name: 'a catch-up that failed',
    script: (c) => {
      c.txnResponder = () => ({ result: 'conflict', snapshot: SERVER });
      c.catchUpResponder = async () => { throw new Error('the catch-up failed'); };
    },
    toast: { message: 'A change could not be checked against the latest copy, so it was not saved.', color: 'error' },
    writeError: 'Error',
  },
  {
    name: 'a result the engine does not recognize',
    script: answer({ result: 'something-new' } as unknown as MockServerResult),
    toast: { message: 'A change was not saved.', color: 'error' },
    writeError: 'Error',
  },
  ...['OutOfSyncError', 'LoginRequiredError', 'HostDeletedError', 'AbortError'].map((stop): Row => ({
    name: `a stop's ${stop}`,
    script: batch(async () => { throw named(stop); }),
    toast: null,
    writeError: stop,
  })),
];

function setup() {
  const client = new MockClient({ quietMs: 0, timeoutMs: 1_000 });
  const factory = createNebulaStore(client, {});
  client.simulateConnectionState('connected');
  client.simulateFanout('doc', 'r1', { value: { body: 'a' }, meta: { validFrom: 'e1' } });
  return { client, factory, store: factory.store as any };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('every end of a write: a toast, and a writeError', () => {
  for (const row of ROWS) {
    it(`${row.name}, as a store write`, async () => {
      const { client, store } = setup();
      row.script(client);
      store.resources.doc.r1.value.body = 'b';
      await vi.advanceTimersByTimeAsync(row.wait ?? 50);
      expect(store.lmz.toasts, `${row.name}: the toasts a store write adds`).toEqual(row.toast ? [row.toast] : []);
      expect(store.resources.doc.r1.writeError?.name ?? null, `${row.name}: the writeError a store write leaves`).toBe(row.writeError);
    });

    it(`${row.name}, as an awaited transaction()`, async () => {
      const { client, store } = setup();
      row.script(client);
      const settled = client.engine.transaction([{ rt: 'doc', rid: 'r1' }]).then(() => 'resolved', () => 'rejected');
      await vi.advanceTimersByTimeAsync(row.wait ?? 50);
      expect(await settled).toBe(row.toast === null && row.writeError === null && row.name !== 'a lost conflict' ? 'resolved' : 'rejected');
      expect(store.lmz.toasts, `${row.name}: an awaited write adds no toast`).toEqual([]);
      expect(store.resources.doc.r1.writeError, `${row.name}: an awaited write leaves no writeError`).toBeUndefined();
    });
  }

  // A store write is a batch of one key, so these two ends reach only an awaited transaction.
  it('a merge another op sank, and a sibling of a refused op, as an awaited transaction()', async () => {
    const { client, store } = setup();
    client.simulateFanout('doc', 'r2', { value: { body: 'x' }, meta: { validFrom: 'e1' } });
    client.simulateFanout('doc', 'r3', { value: { body: 'y' }, meta: { validFrom: 'e1' } });
    client.engine.onTransactionResourceResolution('doc', (_rid, r) => (r.kind === 'conflict-pending' ? { kind: 'use-this', value: { body: 'merged' } } : undefined));
    client.txnResponder = (s) => s.rid === 'r1' ? { result: 'conflict', snapshot: SERVER }
      : s.rid === 'r2' ? { result: 'permission-denied', nodeId: NODE, permission: 'write' }
        : { result: 'sibling-refused' };
    const err = client.engine.transaction([{ rt: 'doc', rid: 'r1' }, { rt: 'doc', rid: 'r2' }, { rt: 'doc', rid: 'r3' }]).catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(50);
    expect((await err as TransactionRefusedError).resources).toMatchObject({ r1: { kind: 'sibling-refused' }, r2: { kind: 'permission-denied' }, r3: { kind: 'sibling-refused' } });
    expect(store.lmz.toasts).toEqual([]);
    for (const rid of ['r1', 'r2', 'r3']) expect(store.resources.doc[rid].writeError, `${rid}'s writeError`).toBeUndefined();
  });

  it('an edit folded into an awaited transaction is reported to that caller only', async () => {
    const { client, store } = setup();
    client.txnResponder = () => ({ result: 'permission-denied', nodeId: NODE, permission: 'write' });
    store.resources.doc.r1.value.body = 'b'; // debounced, and not yet sent
    const err = client.engine.transaction([{ rt: 'doc', rid: 'r1' }]).catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(50);
    expect(client.txns, 'the edit went once, inside the transaction').toHaveLength(1);
    expect((await err as Error).name).toBe('TransactionRefusedError');
    expect(store.lmz.toasts, 'a folded edit adds no toast').toEqual([]);
    expect(store.resources.doc.r1.writeError, 'a folded edit leaves no writeError').toBeUndefined();
  });

  it('a commit clears an earlier writeError, and adds no toast', async () => {
    const { client, store } = setup();
    client.txnResponder = () => ({ result: 'permission-denied', nodeId: NODE, permission: 'write' });
    store.resources.doc.r1.value.body = 'b';
    await vi.advanceTimersByTimeAsync(50);
    expect(store.resources.doc.r1.writeError?.name).toBe('TransactionRefusedError');
    client.txnResponder = () => ({ result: 'committed', validFrom: 'e3' });
    store.resources.doc.r1.value.body = 'c';
    await vi.advanceTimersByTimeAsync(50);
    expect(store.resources.doc.r1.writeError, 'a commit must clear the writeError').toBeUndefined();
    expect(store.lmz.toasts).toHaveLength(1);
  });

  // The live witness is `toasts-in-an-app`'s typing limb, where a field kept the person's text.
  it('a second refused write goes back to the value the first went back to', async () => {
    const { client, store } = setup();
    client.txnResponder = () => ({ result: 'permission-denied', nodeId: NODE, permission: 'write' });
    store.resources.doc.r1.value.body = 'b';
    await vi.advanceTimersByTimeAsync(50);
    expect(store.resources.doc.r1.value.body, 'the first refusal goes back').toBe('a');
    store.resources.doc.r1.value.body = 'c';
    await vi.advanceTimersByTimeAsync(50);
    expect(client.txns, 'fixture guard: both writes were sent').toHaveLength(2);
    expect(store.resources.doc.r1.value.body, 'a second refusal must go back to the server value').toBe('a');
  });

  it("a store write's refusal holds its fate, retryable as an awaited refusal would be", async () => {
    const { client, store } = setup();
    client.engine.onTransactionResourceResolution('doc', (_rid, r) => (r.kind === 'conflict-pending' ? { kind: 'use-this', value: { body: 'm' } } : undefined), { maxRetries: 0 });
    client.txnResponder = () => ({ result: 'conflict', snapshot: SERVER, latestMoment: 'e9' });
    store.resources.doc.r1.value.body = 'b';
    await vi.advanceTimersByTimeAsync(50);
    const error = store.resources.doc.r1.writeError as TransactionRefusedError;
    expect(error.resources, "the refusal must hold this entry's fate").toMatchObject({ r1: { kind: 'retries-exhausted', attempts: 0 } });
    expect(error.retryable, 'a refusal that ran out of retries must be retryable').toBe(true);
    expect(error.latestMoment, "the refusal must carry the round's latest moment").toBe('e9');
  });

  it('a Client that stopped out of sync adds one toast with a reload, and other stops add none', () => {
    const { factory, store } = setup();
    factory.writeStoppedWith(named('LoginRequiredError'));
    factory.writeStoppedWith(named('HostDeletedError'));
    expect(store.lmz.toasts, 'a stop with its own page adds no toast').toEqual([]);
    factory.writeStoppedWith(named('OutOfSyncError'));
    factory.writeStoppedWith(named('OutOfSyncError'));
    expect(store.lmz.toasts, 'an out-of-sync stop adds one toast').toEqual([{ message: 'This page lost track of the latest changes. Reload it to go on.', color: 'error', reload: true }]);
  });
});

describe("a refusal's message is a sentence a page can show", () => {
  it('names the kind of refusal and no id', () => {
    const e = new TransactionRefusedError({ [NODE]: { kind: 'permission-denied', nodeId: NODE, permission: 'write' } });
    expect(e.message, 'a single refusal names its kind').toBe('You do not have permission to make this change.');
  });

  it('a mixed refusal is worded by its first op that is not sibling-refused', () => {
    const e = new TransactionRefusedError({
      a: { kind: 'sibling-refused' },
      b: { kind: 'validation-failed', errors: {} },
      c: { kind: 'permission-denied', nodeId: NODE, permission: 'write' },
    });
    expect(e.message, 'a mixed refusal is worded by its first op that is not sibling-refused').toBe('This change was not saved, since a value in it is not valid.');
  });
});
