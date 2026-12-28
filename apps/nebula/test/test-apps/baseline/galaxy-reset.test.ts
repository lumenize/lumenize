/**
 * `Galaxy.resetToClaimed`, the test target's reset: a Galaxy that has held a chat, a turn, a build
 * and a direct source write is put back as its founding left it, and keeps its certificate pack.
 *
 * In-lane, though `live.md` makes `/live` the default tier: what this test claims is the
 * comparison, a whole Galaxy's storage against another's, and no Client can read a Galaxy's whole
 * storage. A deployed run leases apps through this reset; this test is what says the lease starts
 * from what a new Galaxy holds. A new one also holds the app's name for its founder to save and a
 * reset one holds none, so each owner saves a name before the two are compared.
 *
 * Mutations, recorded in `tasks/archive/a-deployed-run-reuses-its-apps.md` § *Build notes*: keep
 * the turns' rows → the storage comparison names the table; drop the certificate write-back → the certificate limb;
 * drop the var check → the "off" case; drop the certificate check → the pending and timed-out
 * cases; drop the log line → its limb; write a key before a refusal → the storage-unchanged limbs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { rawRpcStub } from '@lumenize/mesh/raw-rpc';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_NODE_ID, MESSAGES_NODE_ID } from '@lumenize/nebula';
import { ABOUT_ID, postsOf, type Snapshot } from '@lumenize/resources';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import type { Galaxy } from '@lumenize/nebula';
import { universeAdminClient, createSubject, createInvitedClient } from '../../test-helpers';
import { certificateFakes, NebulaClientTest, type FakeCertificates } from './index';
import type { CertificateResult } from '../../../src/certificate';

const uniqueScope = () => `rst-${crypto.randomUUID().slice(0, 8)}.app`;
const galaxyStub = (name: string) => (env as any).GALAXY.getByName(name);
const inGalaxy = <T>(name: string, fn: (inst: any, ctx: DurableObjectState) => T) =>
  (runInDurableObject as any)(galaxyStub(name), fn) as Promise<T>;
const chatQuery = postsOf(MESSAGES_NODE_ID);

/** Round 1 calls `build`; round 2 marks the turn complete. */
const BUILD_ROUND = { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
  { id: 'b1', type: 'function', function: { name: 'build', arguments: '{}' } },
] } }] };
const COMPLETE_ROUND = { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
  { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Done.' }) } },
] } }] };

type SinkEntry = { namespace: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => { clearDebugSink(); vi.useRealTimers(); });

/** A fake certificate API whose order answers `status`, so a Galaxy's pack settles there at once. */
function fakePack(scope: string, status = 'active'): FakeCertificates {
  const fake: FakeCertificates = {
    https: true, calls: [], packs: [],
    order: async (): Promise<CertificateResult> => ({ ok: true, packId: 'p-ordered', status }),
    get: async (id: string): Promise<CertificateResult> => ({ ok: true, packId: id, status }),
  };
  certificateFakes.set(scope, fake);
  return fake;
}

/** A Galaxy, its owner signed in, and its pack ordered through the wake a signup sends. */
async function founded(status = 'active') {
  const scope = uniqueScope();
  fakePack(scope, status);
  const { client, accessToken, payload } = await universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, 'owner@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  await rawRpcStub('GALAXY', scope).orderCertificate('op-found');
  await vi.waitFor(async () => expect(await certificateOf(scope)).toMatchObject({ wanted: true, status }));
  return { scope, client, accessToken, sub: payload.sub };
}

const certificateOf = (scope: string) => inGalaxy(scope, (_i, ctx) => ctx.storage.kv.get('galaxy:certificate'));

/** The abort that ends a reset drops its answer, so the call is bounded short: a refusal arrives at
 *  once, and a reset is confirmed by the reads after it. */
const reset = (client: NebulaClientTest, scope: string) =>
  client.lmz.callAsync('GALAXY', scope, client.ctn<Galaxy>().resetToClaimed(), { timeoutMs: 3_000 });

/** The message a call was refused with, or `null` when it resolved. */
async function refusal(p: Promise<unknown>): Promise<string | null> {
  try { await p; return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/**
 * A Galaxy's whole storage, as this file compares it: every table's rows and every key, with the Galaxy's
 * own name and its owner's `sub` replaced by placeholders, every timestamp dropped (ISO, and the epoch milliseconds the
 * Workspace's file table and Mesh's alarm table keep), and an empty table counted as no table, since
 * two Galaxies built a moment apart differ in those and in nothing else its founding decides. A table
 * appears empty after Mesh first schedules a job and runs it, and the reset Galaxy schedules no
 * certificate job. A pack still pending keeps its poll armed, and each poll sets the job's `time`
 * about 10 s on, so a poll landing between two reads changed the comparison though a refusal wrote
 * nothing.
 * `Subscriptions` is left out: it lists the Clients connected now, and the owner's Client, still
 * open across the reset, subscribes to the tree again when its socket comes back.
 */
async function storageOf({ scope, sub }: { scope: string; sub: string }): Promise<Record<string, unknown>> {
  const dump = await inGalaxy(scope, (_i, ctx) => {
    const out: Record<string, unknown> = {};
    const tables = [...ctx.storage.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)]
      .map((r) => String(r.name)).filter((n) => !n.startsWith('_cf_') && !n.startsWith('sqlite_') && n !== 'Subscriptions');
    for (const t of tables) out[`table:${t}`] = [...ctx.storage.sql.exec(`SELECT * FROM "${t}"`)];
    for (const [k, v] of ctx.storage.kv.list()) out[`kv:${k}`] = v;
    return JSON.stringify(out);
  });
  const slug = scope.split('.')[0];
  const normalized = dump
    .split(scope).join('<galaxy>')
    .split(slug).join('<slug>')
    .split(sub).join('<owner>')
    .replace(/"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"/g, '"<time>"')
    .replace(/(\\?"(?:mtime|last_seen|time)\\?":)\d+/g, '$1"<ms>"');
  const parsed = JSON.parse(normalized) as Record<string, unknown[]>;
  for (const [k, v] of Object.entries(parsed)) if (k.startsWith('table:') && (v as unknown[]).length === 0) delete parsed[k];
  // Row order within a table follows insertion, which a moment's tie can swap; compare as sorted text.
  for (const [k, v] of Object.entries(parsed)) {
    if (k.startsWith('table:')) parsed[k] = (v as unknown[]).map((row) => JSON.stringify(row)).sort();
  }
  return parsed;
}

/** One read the owner makes, so a Galaxy's identity is stamped and its start has run. */
async function touch(client: NebulaClientTest, scope: string): Promise<void> {
  await vi.waitFor(async () => {
    expect(await client.lmz.callAsync('GALAXY', scope, client.ctn<Galaxy>().readSource('index.html'))).toBeTruthy();
  }, { timeout: 15_000 });
}

/** The owner's save of the app's name, as the page makes it. */
async function saveName(client: NebulaClientTest): Promise<void> {
  const { meta } = await client.resources.read('_About', ABOUT_ID) as Snapshot;
  await client.resources.transaction({
    [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: meta.validFrom, value: { name: 'Orders' } },
  });
}

describe('Galaxy.resetToClaimed puts a used Galaxy back as its founding left it', () => {
  it('a reset Galaxy holds what a new one holds, and keeps its pack', async () => {
    const a = await founded();
    // A collaborator invited into its chat, so the reset has a grant to drop.
    await createSubject(new Browser(), a.scope, a.accessToken, 'collab@example.com');
    const { payload: collab } = await createInvitedClient(
      NebulaClientTest, new Browser(), a.scope, a.scope, 'collab@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    await a.client.orgTree.setPermission(MESSAGES_NODE_ID, collab.sub, 'write');
    // A direct source write, then a turn that builds and answers.
    await a.client.lmz.callAsync('GALAXY', a.scope, a.client.ctn<Galaxy>().writeSource('src/Extra.vue', '<template>x</template>'));
    {
      // Closed before the reset, so the owner's Client holds no subscription to bring back.
      using sub = a.client.resources.subscribeCurrent(chatQuery);
      await sub.ready;
      a.client.callGalaxyChatScripted(a.scope, 'build it', [BUILD_ROUND, COMPLETE_ROUND]);
      await vi.waitFor(() => expect(sub.resourceIds?.length ?? 0).toBeGreaterThanOrEqual(2), { timeout: 15_000 });
    }
    const before = await certificateOf(a.scope);
    // A second Galaxy, founded fresh. Neither Galaxy seeds its Workspace until its first read.
    const b = await founded();

    // The abort that ends the reset rejects the call; the reads after it are the confirmation.
    await refusal(reset(a.client, a.scope));
    // The owner's Client is back on its socket and the Galaxy has started again, with no read of
    // its Workspace yet.
    await vi.waitFor(async () => {
      expect(await a.client.orgTree.checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB)).toBe(true);
    }, { timeout: 15_000 });
    // The scaffold commit's time is in whole seconds and is hashed into its id, which names git
    // objects in the Workspace's file table. So the clock moves to the start of a second, and both
    // Galaxies seed at once, in that second. The Galaxies read the moved `Date`. Timers stay real.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(Math.ceil(Date.now() / 1000) * 1000);
    await Promise.all([touch(a.client, a.scope), touch(b.client, b.scope)]);

    // The certificate state is the one from before the reset.
    expect(await certificateOf(a.scope)).toEqual(before);
    // The source write is gone, and so is the collaborator's grant.
    expect(await a.client.lmz.callAsync('GALAXY', a.scope, a.client.ctn<Galaxy>().readSource('src/Extra.vue')).catch(() => null)).toBeNull();
    expect(await a.client.orgTree.checkPermission(MESSAGES_NODE_ID, 'write', collab.sub)).toBe(false);
    // The turn's posts are gone from the thread, and the agent's grant on `chat` is back.
    {
      using thread = a.client.resources.subscribeCurrent(chatQuery);
      await thread.ready;
      expect(thread.resourceIds, 'the thread after the reset').toEqual([]);
    }
    expect(await a.client.orgTree.checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB), 'the agent grant').toBe(true);
    // The reset is recorded under the owner's verified claims (ADR-016).
    const logged = entries.find((e) => e.namespace === 'nebula.Galaxy.resetToClaimed' && e.message === 'reset');
    expect((logged?.data?.recordedClaims as { sub?: string } | null)?.sub).toBe(a.sub);

    await saveName(a.client);
    await saveName(b.client);
    expect(await storageOf(a)).toEqual(await storageOf(b));

    a.client[Symbol.dispose](); b.client[Symbol.dispose]();
  });

  it('refuses where the deployment does not enable it, and leaves the Galaxy as it was', async () => {
    const a = await founded();
    await a.client.lmz.callAsync('GALAXY', a.scope, a.client.ctn<Galaxy>().writeSource('src/Kept.vue', '<template>k</template>'));
    await inGalaxy(a.scope, (inst) => { inst.env = { ...inst.env, GALAXY_RESET: 'off' }; });
    const before = await storageOf(a);
    expect(await refusal(reset(a.client, a.scope))).toMatch(/does not enable the Galaxy reset/);
    expect(await storageOf(a), 'storage after a refused reset').toEqual(before);
    expect(await a.client.lmz.callAsync('GALAXY', a.scope, a.client.ctn<Galaxy>().readSource('src/Kept.vue'))).toContain('k');
    a.client[Symbol.dispose]();
  });

  it.each(['pending_validation', 'validation_timed_out'])('refuses while the pack is %s', async (status) => {
    const a = await founded(status);
    await a.client.lmz.callAsync('GALAXY', a.scope, a.client.ctn<Galaxy>().writeSource('src/Kept.vue', '<template>k</template>'));
    const before = await storageOf(a);
    expect(await refusal(reset(a.client, a.scope))).toMatch(new RegExp(`certificate pack is ${status}`));
    expect(await storageOf(a), 'storage after a refused reset').toEqual(before);
    expect(await a.client.lmz.callAsync('GALAXY', a.scope, a.client.ctn<Galaxy>().readSource('src/Kept.vue'))).toContain('k');
    a.client[Symbol.dispose]();
  });

  it('refuses a caller with passage and no dominion', async () => {
    const a = await founded();
    await createSubject(new Browser(), a.scope, a.accessToken, 'member@example.com');
    const { client: member } = await createInvitedClient(
      NebulaClientTest, new Browser(), a.scope, a.scope, 'member@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    expect(await refusal(reset(member, a.scope))).toMatch(/dominion|admin/i);
    a.client[Symbol.dispose](); member[Symbol.dispose]();
  });
});
