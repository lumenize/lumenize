/**
 * A catch-up its host refuses counts as a failure: the tab tries it again, and after three refusals
 * in a row the Client stops with an `OutOfSyncError`.
 *
 * In the lane rather than on a running stack because no host of ours refuses a well-formed
 * catch-up on demand, so the lane's Star refuses as many as the test writes in its storage. The
 * `catch-up-keeps-failing` scenario drives the timeouts, the stop and the reconnect on a running
 * stack.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { WireOperationDescriptor } from '@lumenize/resources';
import { adminClientAt, uniqueStar } from '../../test-helpers';
import { KV_REFUSE_CATCH_UPS, NebulaClientTest } from './index';

const VERSION = 'v1';
const TYPES = 'interface Note { text: string }';

let entries: DebugLogOutput[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e)); });
afterEach(() => { clearDebugSink(); });

/** Catch-ups the tab sent, from its own debug line. */
const catchUpsSent = () => entries.filter((e) => e.namespace === 'lumenize.nebula-client' && e.message === 'catch up').length;

/** Write `ops` on the wire as `client`, which must commit, and answer its moment. */
async function write(client: NebulaClientTest, ops: Record<string, WireOperationDescriptor>): Promise<string> {
  client.callStarTransaction(client.activeScope!, VERSION, ops);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  const result = client.lastResult as { ok: boolean; validFrom: string };
  expect(result?.ok, JSON.stringify(client.lastResult ?? client.lastError)).toBe(true);
  return result.validFrom;
}

/**
 * A Star whose admin wrote a Note, and a tab of that admin which read the Note once and then put it
 * naming that read's version after the admin changed it. The update is refused as a conflict, and a
 * Note the tab read once always gets a catch-up, which the Star refuses `refusals` times first.
 */
async function staleWriteAgainst(refusals: number) {
  const star = uniqueStar();
  const email = `admin-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const { client: admin } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email);
  admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  // Its random source answers 0, so each try goes at once.
  const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email, VERSION, { random: () => 0 });
  const note = crypto.randomUUID();
  await write(admin, { [note]: { op: 'create', typeName: 'Note', nodeId: ROOT_NODE_ID, value: { text: 'first' } } });
  const read = await tab.resources.read('Note', note);
  const v0 = read!.meta.validFrom;
  await write(admin, { [note]: { op: 'update', ifUnchangedSince: v0, value: { text: 'admin' } } });
  await (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, ctx: DurableObjectState) => {
    ctx.storage.kv.put(KV_REFUSE_CATCH_UPS, refusals);
  });
  const before = catchUpsSent();
  const outcome = tab.resources.transaction({ [note]: { op: 'update', typeName: 'Note', ifUnchangedSince: v0, value: { text: 'tab' } } })
    .then(() => undefined, (e: unknown) => e as Error);
  return { tab, star, note, v0, outcome, sent: () => catchUpsSent() - before };
}

describe('a catch-up its host refuses', () => {
  // Mutation: count only a timeout as a failure → the refusals never stop the Client → red.
  it('three refusals in a row stop the Client with an OutOfSyncError, and the refused write rejects with it', async () => {
    const { tab, outcome, sent } = await staleWriteAgainst(3);
    const error = await outcome;
    expect(error?.name, 'the refused write must reject with the stop\'s Error').toBe('OutOfSyncError');
    expect(sent(), 'the tab must send three catch-ups and no fourth').toBe(3);
    expect(tab.connectionState).toBe('disconnected');
    const later = await tab.resources.read('Note', crypto.randomUUID()).then(() => undefined, (e: unknown) => e as Error);
    expect(later?.name, 'a call made after the stop must be refused with its Error').toBe('OutOfSyncError');
  });

  // Mutation: leave the count where the stop left it → the first refusal after the page connects
  // again stops the Client at once → red.
  it('a page that connects again after the stop counts its failures afresh', async () => {
    const { tab, star, note, v0, outcome } = await staleWriteAgainst(3);
    expect((await outcome)?.name, 'fixture guard: the Client stopped').toBe('OutOfSyncError');
    await (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, ctx: DurableObjectState) => {
      ctx.storage.kv.put(KV_REFUSE_CATCH_UPS, 1);
    });
    const before = catchUpsSent();
    tab.connect();
    await vi.waitFor(() => expect(tab.connectionState).toBe('connected'));
    const again = await tab.resources.transaction({ [note]: { op: 'update', typeName: 'Note', ifUnchangedSince: v0, value: { text: 'tab' } } })
      .then(() => undefined, (e: unknown) => e as Error);
    expect(again?.name, 'one refusal after the page connects again must be tried again, not stop the Client').toBe('TransactionRefusedError');
    expect(catchUpsSent() - before, 'fixture guard: the host refused a catch-up after the reconnect').toBeGreaterThanOrEqual(2);
    expect(tab.connectionState).toBe('connected');
  });

  // Mutation: stop at the first failure → the Client stops on the first refusal → red.
  it('two refusals are tried again, and the third try\'s step lets the conflict path run', async () => {
    const { tab, outcome, sent } = await staleWriteAgainst(2);
    const error = await outcome;
    expect(error?.name, 'the write must end as a conflict once a try succeeds').toBe('TransactionRefusedError');
    expect(sent(), 'the tab must send a third catch-up after two refusals').toBe(3);
    expect(tab.connectionState).toBe('connected');
  });
});
