/**
 * A Star runs an app's `onNewOntologyVersion` behind its Galaxy's build, and what an install does
 * to work already under way at the version it replaces. Each limb is one property:
 *   - the first install after a `.dev` wipe loads the hook's module fresh, so a module-level
 *     counter reads one, as it did on the version's first install;
 *   - an invite whose status flip is validating when an install lands flips once more under the
 *     new version, and its row reads `sent`.
 *
 * In-lane rather than `/live`: the first limb reads a node the hook names by a module-level count,
 * which only a build whose bundle the test hands in can make, and the second holds the flip at the
 * validator's await, which no running stack exposes. `packages/resources/test/ontology-hook.test.ts`
 * holds the rest of the run's properties against the plane's own test host.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_ID, ABOUT_NODE_ID, ANYONE, ROOT_NODE_ID } from '@lumenize/resources';
import type { NebulaClient, OntologyVersionConfig, Snapshot } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import { scaffoldVersionWith } from '../fake-build';
import { universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { GalaxyTest, StarTest } from './index';

const uuid = () => crypto.randomUUID();
const V1 = 'interface TestResource { title: string }';
const V2 = 'interface TestResource { title: string; note?: string }';
const COMPILE_TIMEOUT_MS = 60_000;

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, any> };
let sink: SinkEntry[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());
const marks = (namespace: string, message: string) => sink.filter((e) => e.namespace === namespace && e.message === message);

/** The error a raw call answered with, or `null` when it resolved without one. */
async function answer(p: Promise<unknown>): Promise<Error | null> {
  try { const v = await p; return v instanceof Error ? v : null; } catch (e) { return e as Error; }
}
const door = (c: NebulaClientTest) => (c.ctn() as any).resources;

function newDev() {
  const galaxy = `ah-${uuid().slice(0, 8)}.app`;
  return { galaxy, dev: `${galaxy}.dev` };
}
/** A universe admin, active at `scope`: dominion over the `.dev` Star, and passage into it. */
async function admin(galaxy: string, scope: string, ontologyVersion = 'v1', extra?: Record<string, unknown>) {
  return (await universeAdminClient(NebulaClientTest, new Browser(), galaxy, scope, 'admin@example.com', ontologyVersion, extra)).client;
}
async function ontologyIndex(c: NebulaClientTest, star: string): Promise<string[]> {
  return ((await c.lmz.callAsync('STAR', star, c.ctn<StarTest>().inspectOntologyKv())) as { index: string[] }).index;
}
/** Hand the Star a compiled row the way its Galaxy's answer arrives, its validator holding each
 *  `parseBatch` for `holdParseMs` when given. */
async function install(c: NebulaClientTest, star: string, config: OntologyVersionConfig, holdParseMs?: number) {
  await c.lmz.callAsync('STAR', star, c.ctn<StarTest>().applyOntologyForTest(config, holdParseMs), { timeoutMs: COMPILE_TIMEOUT_MS });
}
/** A node read at `version`, by id. */
async function node(c: NebulaClientTest, star: string, version: string, nodeId: string) {
  return (await c.lmz.callAsync('STAR', star, door(c).read(version, nodeId))) as Snapshot | null;
}

/** The current `_InviteStatus` rows at the root, by email, through the query and read a page makes. */
async function inviteStates(client: NebulaClient): Promise<Record<string, string>> {
  using sub = client.resources.subscribeCurrent({ typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': ROOT_NODE_ID } });
  await sub.ready;
  const out: Record<string, string> = {};
  for (const id of sub.resourceIds!) {
    const snapshot = await client.resources.read('_InviteStatus', id);
    if (snapshot) { const v = snapshot.value as { email: string; state: string }; out[v.email] = v.state; }
  }
  return out;
}

describe('an app hook behind its Galaxy\'s build', () => {
  // Mutation: drop the run id from the hook's bundle id, and the install after the wipe counts two.
  it('loads the hook\'s module fresh for the first install after a `.dev` wipe, so its counter reads one', async () => {
    const { galaxy, dev } = newDev();
    const owner = await admin(galaxy, galaxy, CHAT_MESSAGE_ONTOLOGY_VERSION);
    const counted = uuid();
    const hookBundle = `let runs = 0;
export async function onNewOntologyVersion({ orgTree, rootNodeId }) {
  runs += 1;
  await orgTree.ensureNode('${counted}', rootNodeId, 'runs-' + runs, 'Runs');
}
`;
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<GalaxyTest>().setBuildFaultsForTest({ hookBundle }));
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', V1));
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().buildNow({}), { timeoutMs: COMPILE_TIMEOUT_MS });
    const version = await scaffoldVersionWith(V1);
    const a = await admin(galaxy, dev, version);
    await answer(a.lmz.callAsync('STAR', dev, door(a).read(version, uuid())));
    await vi.waitFor(async () => expect(await ontologyIndex(a, dev)).toEqual([version]), { timeout: 15_000 });
    expect((await node(a, dev, version, counted))?.value).toMatchObject({ slug: 'runs-1' });

    // The wipe leaves the root alone (`plane-wipe.test.ts`), so the hook creates its node again.
    await a.lmz.callAsync('STAR', dev, a.ctn<StarTest>().resources.resetDevData());
    await answer(a.lmz.callAsync('STAR', dev, door(a).read(version, uuid())));
    await vi.waitFor(async () => expect(await ontologyIndex(a, dev)).toEqual([version]), { timeout: 15_000 });
    expect((await node(a, dev, version, counted))?.value).toMatchObject({ slug: 'runs-1' });
    expect(marks('nebula.Resources.hook', 'run').filter((e) => e.data?.instanceName === dev).length).toBe(2);
    for (const c of [owner, a]) c[Symbol.dispose]();
  }, 120_000);

  // Every Star's tree holds the plane's `about` node, written wherever the plane builds a tree:
  // at the Star's first start, and again straight after a wipe, with no start between. So the
  // app's hook meets the slug taken both times. Mutation: write the node at construction alone,
  // and the read straight after the wipe finds none. Mutation: skip the plane's create in a Star,
  // and the hook's node lands.
  it('refuses a hook\'s root child slugged `about`, and a wipe leaves ours, its grant and an empty _About with no restart', async () => {
    const { galaxy, dev } = newDev();
    const owner = await admin(galaxy, galaxy, CHAT_MESSAGE_ONTOLOGY_VERSION);
    const theirs = uuid();
    const hookBundle = `export async function onNewOntologyVersion({ orgTree, rootNodeId }) {
  await Promise.allSettled([orgTree.ensureNode('${theirs}', rootNodeId, 'about', 'Our about page')]);
}
`;
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<GalaxyTest>().setBuildFaultsForTest({ hookBundle }));
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', V1));
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().buildNow({}), { timeoutMs: COMPILE_TIMEOUT_MS });
    const version = await scaffoldVersionWith(V1);
    const a = await admin(galaxy, dev, version);
    const refused = () => marks('nebula.Resources.newOntologyVersion', 'call refused')
      .filter((e) => e.data?.instanceName === dev).map((e) => [e.data?.call, e.data?.error?.name]);
    /** The latest stored snapshot of `id` on the `.dev` Star, read in place, so nothing starts it. */
    const latest = (id: string) => (runInDurableObject as any)((env as any).STAR.getByName(dev), (_i: unknown, c: DurableObjectState) => {
      const row = c.storage.sql.exec('SELECT typeName, nodeId, deleted, value, recordedClaims FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1', id).toArray()[0];
      return row ? { typeName: row.typeName, nodeId: row.nodeId, deleted: row.deleted, value: JSON.parse(row.value as string), sub: JSON.parse(row.recordedClaims as string).sub } : null;
    });

    await answer(a.lmz.callAsync('STAR', dev, door(a).read(version, uuid())));
    await vi.waitFor(async () => expect(await ontologyIndex(a, dev)).toEqual([version]), { timeout: 15_000 });
    expect(refused()).toEqual([['ensureNode', 'SlugTakenError']]);
    expect(await latest(theirs)).toBeNull();

    await a.lmz.callAsync('STAR', dev, a.ctn<StarTest>().resources.resetDevData());
    expect(await latest(ABOUT_NODE_ID)).toEqual({
      typeName: '_OrgNode', nodeId: ABOUT_NODE_ID, deleted: 0, sub: `system:${dev}`,
      value: { slug: 'about', label: 'About', parents: [ROOT_NODE_ID], grants: { [ANYONE]: 'read' } },
    });
    expect(await latest(ABOUT_ID)).toEqual({ typeName: '_About', nodeId: ABOUT_NODE_ID, deleted: 0, sub: `system:${dev}`, value: {} });

    await answer(a.lmz.callAsync('STAR', dev, door(a).read(version, uuid())));
    await vi.waitFor(async () => expect(await ontologyIndex(a, dev)).toEqual([version]), { timeout: 15_000 });
    expect(refused()).toEqual([['ensureNode', 'SlugTakenError'], ['ensureNode', 'SlugTakenError']]);
    expect(await latest(theirs)).toBeNull();
    for (const c of [owner, a]) c[Symbol.dispose]();
  }, 120_000);

  // The flip is held at the validator's await, as `plane-wipe.test.ts` holds a wipe's. It starts
  // in the same turn as the invite's grant, so a grant on the root means the flip is validating.
  // Mutation: skip the flip's second attempt, and the row stays `pending`.
  it('flips an invite\'s status once more when an install lands while the flip validates, so the row reads `sent`', async () => {
    const HOLD_MS = 3000;
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    const held = `held-${uuid().slice(0, 6)}`;
    await install(a, dev, { version: held, types: V1 }, HOLD_MS);
    const holder = await admin(galaxy, dev);
    const grantees = async () => Object.keys(((await node(a, dev, held, ROOT_NODE_ID))!.value as { grants: Record<string, string> }).grants);
    const before = (await grantees()).length;
    const email = `flip-${uuid().slice(0, 6)}@example.com`;
    const sent = answer(holder.lmz.callAsync('STAR', dev, door(holder).invite(held, [{ email, grants: [{ nodeId: ROOT_NODE_ID, permission: 'read' }] }]),
      { timeoutMs: 30_000 }));
    await vi.waitFor(async () => expect((await grantees()).length).toBe(before + 1), { timeout: 15_000 });
    const next = `next-${uuid().slice(0, 6)}`;
    await install(a, dev, { version: next, types: V2 });
    expect(await sent).toBeNull();

    const reader = await admin(galaxy, dev, next);
    await vi.waitFor(async () => expect((await inviteStates(reader))[email]).toBe('sent'), { timeout: 15_000 });
    expect(marks('nebula.Resources.doTransaction', 'stale mid-transaction').length).toBe(1);
    for (const c of [a, holder, reader]) c[Symbol.dispose]();
  }, 120_000);
});
