/**
 * The plane's wipe erases what the plane owns and rebuilds it, and runs only on the `.dev` Star.
 *
 * One path reaches it, `resources.resetDevData`; installing a version never wipes. Each limb
 * below is one property of that:
 *   - the wipe completes, closes each subscriber's connection, and leaves no plane row but the root;
 *   - every kind of subscriber's connection closes;
 *   - its ADR-016 record names who asked for it;
 *   - a grant the wipe erased stops authorizing at once, on a warm isolate;
 *   - installing a version, first or replacing, keeps the data and the tree;
 *   - a transaction or invite held at the validator's await across a wipe writes nothing;
 *   - a query read in pages that the wipe falls between is refused rather than ending short;
 *   - the wipe records no ontology, so the next op installs once and wipes nothing;
 *   - a second answer for the installed row, or an answer that is no row, changes nothing.
 *
 * In-lane rather than `/live`: every limb reads server-internal state — plane tables, the install
 * record, a DO-side debug marker — or holds a transaction at an await no running stack exposes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { scaffoldVersionWith } from '../fake-build';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ORG_TREE_QUERY, ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import type { QueryDescriptor, QueryPage, Snapshot, SyncPage, SyncSubscription, TransactionResult, OntologyVersionConfig } from '@lumenize/resources';
import {
  adminClientAt, universeAdminClient, foundAndLogin, createSubject, createInvitedClient, addressOfClient, STAR_NODE_IDS } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { StarTest } from './index';
import { HOST_CLOSE, watching } from './reaper-support';

const uuid = () => crypto.randomUUID();
const V1 = 'interface TestResource { title: string }\ninterface Parent { name: string }\ninterface Child {\n/** @index */\nparent: Parent; label: string }';
const V2 = 'interface TestResource { title: string; note?: string }\ninterface Parent { name: string }\ninterface Child {\n/** @index */\nparent: Parent; label: string }';
const COMPILE_TIMEOUT_MS = 60_000;

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, any> };
let sink: SinkEntry[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());
const marks = (namespace: string, message: string) => sink.filter((e) => e.namespace === namespace && e.message === message);
const wipes = (instanceName: string) => marks('nebula.Resources.wipe', 'wipe').filter((e) => e.data?.instanceName === instanceName);

/** The error a raw call answered with, or `null` when it resolved without one. */
async function answer(p: Promise<unknown>): Promise<Error | null> {
  try { const v = await p; return v instanceof Error ? v : null; } catch (e) { return e as Error; }
}
const door = (c: NebulaClientTest) => (c.ctn() as any).resources;

function newDev() {
  const galaxy = `pw-${uuid().slice(0, 8)}.app`;
  return { galaxy, dev: `${galaxy}.dev` };
}
/** A universe admin, active at `scope` — dominion over the `.dev` Star, and passage into it. */
async function admin(galaxy: string, scope: string, ontologyVersion = 'v1', extra?: Record<string, unknown>) {
  return (await universeAdminClient(NebulaClientTest, new Browser(), galaxy, scope, 'admin@example.com', ontologyVersion, extra)).client;
}
/** {@link admin}, with every close its sockets hear recorded. */
async function watchedAdmin(galaxy: string, scope: string) {
  const browser = new Browser();
  const { closes, config } = watching(browser, scope);
  const { client } = await universeAdminClient(NebulaClientTest, browser, galaxy, scope, 'admin@example.com', 'v1', config);
  return { client, closes };
}
/** A plain member OF the `.dev` Star — passage into it, no admin bit anywhere. */
async function devMember(galaxy: string, dev: string, email: string, ontologyVersion = 'v1') {
  const adminBrowser = new Browser();
  // `admin()` founded the universe as this address, so it is the universe's admin here.
  const { accessToken } = await foundAndLogin(adminBrowser, galaxy, 'admin@example.com', galaxy);
  await createSubject(adminBrowser, dev, accessToken, email);
  return createInvitedClient(NebulaClientTest, new Browser(), dev, dev, email, ontologyVersion);
}
/** Hand the Star a compiled row the way its Galaxy's answer arrives. */
async function install(c: NebulaClientTest, star: string, config: OntologyVersionConfig, holdParseMs?: number) {
  await c.lmz.callAsync('STAR', star, c.ctn<StarTest>().applyOntologyForTest(config, holdParseMs), { timeoutMs: COMPILE_TIMEOUT_MS });
}
async function ontologyKv(c: NebulaClientTest, star: string) {
  return c.lmz.callAsync('STAR', star, c.ctn<StarTest>().inspectOntologyKv()) as Promise<{ index: string[]; rowVersions: string[] }>;
}
async function create(c: NebulaClientTest, star: string, version: string, nodeId = ROOT_NODE_ID) {
  const rid = uuid();
  const out = await c.lmz.callAsync('STAR', star, door(c).transaction(version, {
    [rid]: { op: 'create', typeName: 'TestResource', nodeId, value: { title: 'x' } },
  })) as TransactionResult;
  return { rid, out };
}
/** Rows in every table outside mesh's and the platform's own (`__…`, `_cf_…`, `sqlite_…`). */
async function planeRows(binding: 'STAR' | 'GALAXY', instance: string): Promise<Record<string, number>> {
  return (runInDurableObject as any)((env as any)[binding].getByName(instance), (_i: any, c: any) => {
    const out: Record<string, number> = {};
    const tables = c.storage.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table'`).toArray() as Array<{ name: string }>;
    for (const { name } of tables) {
      if (/^(__|_cf_|sqlite_)/.test(name)) continue;
      out[name] = (c.storage.sql.exec(`SELECT COUNT(*) AS n FROM ${name}`).toArray()[0] as { n: number }).n;
    }
    // The org tree's nodes are rows of `Snapshots`; counted apart, so a test can say which rows are which.
    out.nodes = (c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Snapshots WHERE typeName = '_OrgNode' AND validTo = '9999-01-01T00:00:00.000Z'`).toArray()[0] as { n: number }).n;
    return out;
  });
}
/**
 * A batch of one subscription, sent raw, so the host writes the tab's row while the Client holds
 * no handle: a reconnect after the wipe's close then restores nothing a count could see.
 */
async function subscribeRaw(c: NebulaClientTest, dev: string, subscription: SyncSubscription): Promise<void> {
  const page = await c.lmz.callAsync('STAR', dev, door(c).sync('v1', { subscriptions: [subscription] })) as SyncPage;
  expect(page.cursor).toBeUndefined();
}
/** The reset, as a page's `client.resources.resetDevData()` sends it. */
const resetDev = (a: NebulaClientTest, dev: string) => a.lmz.callAsync('STAR', dev, a.ctn<StarTest>().resources.resetDevData());

/** The names of a host's query indexes, from its catalogue. */
function queryIndexes(instance: string): Promise<string[]> {
  return (runInDurableObject as any)((env as any).STAR.getByName(instance), (_i: any, c: any) =>
    c.storage.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'index' AND name GLOB 'idx_Snapshots_q_*' ORDER BY name`)
      .toArray().map((row: { name: string }) => row.name));
}

describe('a reset of the .dev Star', () => {
  // MUTATION: patch from a tab's moment older than the host's oldest, and the batch answers the
  // query from a moment before the reset.
  it('a batch naming a moment from before a reset reads each query whole', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const { out } = await create(a, dev, 'v1');
    expect(out.ok).toBe(true);
    await resetDev(a, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const query: QueryDescriptor = { typeName: 'TestResource', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true };
    const page = await a.lmz.callAsync('STAR', dev, a.ctn<StarTest>().resources.sync('v1', {
      moment: (out as { validFrom: string }).validFrom, subscriptions: [{ query: storedFormOf('current', query) }],
    })) as SyncPage;
    expect(page.queries[storedHashOf('current', query)]).toMatchObject({ readWhole: true });
  });

  it('completes, closes each subscriber\'s connection, and leaves no plane row but what a Star\'s tree always holds: the root, the about node, its empty _About and the chats node', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    // A row in every plane table first — a node and its edge, a grant, a snapshot, a subscription —
    // so leaving any one table out of the drop leaves a row behind.
    const gone = uuid();
    await a.orgTree.ensureNode(gone, ROOT_NODE_ID, 'gone', 'Gone');
    await a.orgTree.setPermission(gone, 'grantee-sub', 'read');
    const { out } = await create(a, dev, 'v1');
    expect(out.ok).toBe(true);
    const { client: listener, closes } = await watchedAdmin(galaxy, dev);
    await subscribeRaw(listener, dev, { query: storedFormOf('current', ORG_TREE_QUERY) });
    // The installed version's indexes: the app's, and the platform's own.
    const declared = ['idx_Snapshots_q_Child:parent', 'idx_Snapshots_q__AgentsFile:path', 'idx_Snapshots_q__ChatRound:message', 'idx_Snapshots_q__InviteStatus:node'];
    expect(await queryIndexes(dev)).toEqual(declared);

    // Through the client's own call, as a page's code sends it; the other limbs send the raw op.
    await a.resources.resetDevData();

    expect(wipes(dev).map((e) => e.data!.cause)).toEqual(['reset']);
    // A close straight after the wipe goes through: the tab holding the tree has its connection
    // closed. It is disposed at once, before its first reconnect, so no restore writes a row the
    // count below would see. Mutation: skip the close on a wipe, and the socket stays open.
    await vi.waitFor(() => expect(closes).toEqual([HOST_CLOSE]));
    listener[Symbol.dispose]();
    // The wipe records no installed version, so it leaves no index, and the next install makes
    // them again.
    expect(await queryIndexes(dev)).toEqual([]);
    await install(a, dev, { version: 'v1', types: V1 });
    expect(await queryIndexes(dev)).toEqual(declared);
    // Nothing the plane owned survives but what the rebuilt tree writes: the root, the about node,
    // its empty _About and the chats node, one snapshot each.
    expect(await planeRows('STAR', dev)).toEqual({ Snapshots: 4, Subscriptions: 0, nodes: 3 });
    // The rebuild ran inside the resetter's request, and the root is still the host's own
    // bookkeeping. Mutation: write the root under the call in context → it records the resetter.
    const root = await (runInDurableObject as any)((env as any).STAR.getByName(dev), (_i: any, c: any) =>
      c.storage.sql.exec('SELECT recordedClaims, ontologyVersion, value FROM Snapshots WHERE resourceId = ?', ROOT_NODE_ID).toArray()[0]);
    expect(JSON.parse(root.recordedClaims)).toMatchObject({ sub: `system:${dev}`, aud: dev, access: { authScope: dev, scopeAdmin: true } });
    expect(JSON.parse(root.recordedClaims).sub).not.toBe(a.claims.sub);
    expect([root.ontologyVersion, JSON.parse(root.value)]).toEqual(['', { slug: 'root', label: 'Root', parents: [], grants: {} }]);
    a[Symbol.dispose]();
  });

  // Mutation: leave one kind's addresses out of what the wipe's `Subscriptions.clearAll` returns,
  // and that kind's socket stays open.
  it('every kind of subscriber\'s connection closes', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const { rid } = await create(a, dev, 'v1');
    const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': uuid() } };
    // One client per kind, each subscribed to that kind only: a close is per tab, so one tab
    // holding several kinds would hide a kind the wipe left out.
    const resource = await watchedAdmin(galaxy, dev);
    const q = await watchedAdmin(galaxy, dev);
    const roster = await watchedAdmin(galaxy, dev);
    const tree = await watchedAdmin(galaxy, dev);
    await subscribeRaw(resource.client, dev, { resourceId: rid });
    await subscribeRaw(q.client, dev, { query: storedFormOf('current', query) });
    await roster.client.lmz.callAsync('STAR', dev, door(roster.client).subscribeCurrentSubscribers('v1', query));
    await subscribeRaw(tree.client, dev, { query: storedFormOf('current', ORG_TREE_QUERY) });
    // A list of the deleted is a query's row, so the wipe ends it as it ends a query.
    const listing = await watchedAdmin(galaxy, dev);
    await subscribeRaw(listing.client, dev, { query: storedFormOf('deleted', { typeName: 'TestResource', nodeId: ROOT_NODE_ID }) });

    await resetDev(a, dev);
    const closed = (w: { closes: unknown[] }) => w.closes.some((c) => JSON.stringify(c) === JSON.stringify(HOST_CLOSE));
    await vi.waitFor(() => expect({
      resource: closed(resource), query: closed(q), roster: closed(roster), tree: closed(tree), listing: closed(listing),
    }, 'the wipe must close the connection of a tab holding each kind of row').toEqual({ resource: true, query: true, roster: true, tree: true, listing: true }));
    for (const c of [a, resource.client, q.client, roster.client, tree.client, listing.client]) c[Symbol.dispose]();
  });

  it('its ADR-016 record names who asked for it', async () => {
    const { galaxy, dev } = newDev();
    const presser = await admin(galaxy, dev);
    presser.callStarResetDevData(dev);
    await vi.waitFor(() => expect(presser.callCompleted).toBe(true));
    expect(presser.lastError).toBeUndefined();
    const reset = wipes(dev).at(-1)!.data!;
    expect(reset.cause).toBe('reset');
    expect(reset.recordedClaims.sub).toBe(presser.claims.sub);
    presser[Symbol.dispose]();
  });

  it('a grant the wipe erased stops authorizing at once, on a warm isolate', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const { client: b, payload } = await devMember(galaxy, dev, 'writer@example.com');
    await a.orgTree.setPermission(ROOT_NODE_ID, payload.sub, 'write');
    expect((await create(b, dev, 'v1')).out.ok).toBe(true); // the positive control

    await resetDev(a, dev);
    await install(a, dev, { version: 'v2', types: V2 });
    const { rid, out } = await create(b, dev, 'v2');
    expect(out).toEqual({ ok: false, errors: { [rid]: { type: 'permission', requiredTier: 'write', nodeId: ROOT_NODE_ID } } });
    const state = await a.lmz.callAsync('STAR', dev, door(a).orgTree().getState()) as Record<string, { value: { grants: object } }>;
    expect(Object.keys(state).sort()).toEqual(STAR_NODE_IDS);
    expect(state[ROOT_NODE_ID]!.value.grants).toEqual({});
    a[Symbol.dispose](); b[Symbol.dispose]();
  });
});

describe('the reset behind a Galaxy\'s `resources` door', () => {
  // The Galaxy composes the same plane, so its door reaches the same member. The app's owner
  // holds dominion there, and the plane's own `.dev` check is what refuses.
  // Mutation: drop that check → the Galaxy's tree loses its chat nodes.
  it('is refused to the app\'s owner, and the Galaxy\'s plane keeps every row', async () => {
    const { galaxy } = newDev();
    const owner = await admin(galaxy, galaxy, CHAT_MESSAGE_ONTOLOGY_VERSION);
    const before = await planeRows('GALAXY', galaxy);
    expect(before.nodes).toBe(6); // the root, `about`, `agents-files`, `chat`, and `messages` and `rounds` under it
    await expect(owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().resources.resetDevData()))
      .rejects.toThrow(/only permitted on the \.dev sandbox Star/);
    expect(await planeRows('GALAXY', galaxy)).toEqual(before);
    owner[Symbol.dispose]();
  });
});

describe('installing a version never wipes', () => {
  it('a fresh .dev Star keeps an org tree built before its first install', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    const kept = uuid();
    // The wire call, with no ontology version: nothing is installed yet, so a versioned one is stale.
    await a.lmz.callAsync('STAR', dev, door(a).orgTree().ensureNode(kept, ROOT_NODE_ID, 'kept', 'Kept'));
    await install(a, dev, { version: 'v1', types: V1 });
    const state = await a.lmz.callAsync('STAR', dev, door(a).orgTree().getState()) as Record<string, unknown>;
    expect(Object.hasOwn(state, kept)).toBe(true);
    expect(wipes(dev)).toEqual([]);
    a[Symbol.dispose]();
  });

  // Mutation: restore a wipe in `#install` when a version is replaced.
  it('a replacing install on the .dev Star keeps a committed Resource, a grant and the tree', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const node = uuid();
    await a.orgTree.ensureNode(node, ROOT_NODE_ID, 'kept', 'Kept');
    await a.orgTree.setPermission(node, 'grantee-sub', 'read');
    const { rid, out } = await create(a, dev, 'v1');
    expect(out.ok).toBe(true);

    await install(a, dev, { version: 'v2', types: V2 });
    expect(wipes(dev)).toEqual([]);
    expect(((await a.lmz.callAsync('STAR', dev, door(a).read('v2', rid))) as Snapshot).value).toEqual({ title: 'x' });
    expect(await a.lmz.callAsync('STAR', dev, door(a).orgTree().getEffectivePermission(node, 'grantee-sub'))).toBe('read');
    a[Symbol.dispose]();
  });
});

describe('a transaction or invite held at the validator across a wipe writes nothing', () => {
  // The seam: a row whose validator holds `parseBatch`, and the plane's own cold-load marker, which
  // fires exactly when the first op reaches that validator — so the wipe lands inside the await.
  const HOLD_MS = 3000;
  it('a transaction held across the wipe answers stale, and no snapshot lands', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    const held = `held-${uuid().slice(0, 6)}`;
    await install(a, dev, { version: held, types: V1 }, HOLD_MS);
    const holder = await admin(galaxy, dev);
    const pending = answer(holder.lmz.callAsync('STAR', dev, door(holder).transaction(held, {
      [uuid()]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'held' } },
    }), { timeoutMs: 30_000 }));
    await vi.waitFor(() => expect(marks('nebula.Resources.ontology', 'facet cold load').some((e) => e.data?.version === held)).toBe(true));
    await resetDev(a, dev);
    expect((await pending)?.name).toBe('OntologyStaleError');
    expect((await planeRows('STAR', dev)).Snapshots).toBe(4); // what the rebuilt tree writes, and nothing else
    a[Symbol.dispose](); holder[Symbol.dispose]();
  }, 60_000);

  it('an invite held across a wipe answers stale too, and writes no invite row', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    const held = `held-${uuid().slice(0, 6)}`;
    await install(a, dev, { version: held, types: V1 }, HOLD_MS);
    const holder = await admin(galaxy, dev);
    const pending = answer(holder.lmz.callAsync('STAR', dev, door(holder).invite(held, [{ email: 'held@example.com', grants: [{ nodeId: ROOT_NODE_ID, permission: 'read' }] }]),
      { timeoutMs: 30_000 }));
    await vi.waitFor(() => expect(marks('nebula.Resources.ontology', 'facet cold load').some((e) => e.data?.version === held)).toBe(true));
    await resetDev(a, dev);
    expect((await pending)?.name).toBe('OntologyStaleError');
    expect((await planeRows('STAR', dev)).Snapshots).toBe(4); // what the rebuilt tree writes, and nothing else
    a[Symbol.dispose](); holder[Symbol.dispose]();
  }, 60_000);
});

describe('the latest moment survives a reset', () => {
  // A pinned `Date`, because only a clock that went back across the wipe can tell the stored key
  // from the wall clock: a wipe takes longer than a millisecond, so on a clock that only moves
  // forward the next moment is later either way.
  it('a moment minted after the wipe is later than every moment before it, though the clock went back', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const ahead = Math.ceil((Date.now() + 5 * 60_000) / 1000) * 1000;
    const storage = (read: (c: DurableObjectState) => unknown) =>
      (runInDurableObject as any)((env as any).STAR.getByName(dev), (_i: unknown, c: DurableObjectState) => read(c));
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(ahead);
      expect((await create(a, dev, 'v1')).out.ok).toBe(true);
      vi.setSystemTime(ahead - 5 * 60_000); // the clock goes back five minutes
      await resetDev(a, dev);
      // The rebuilt tree's writes are the first after the wipe, a moment each: the root, the about
      // node, its empty _About and the chats node.
      expect(await storage((c) => c.storage.kv.get('resources:latestMoment'))).toBe(new Date(ahead + 4).toISOString());

      await install(a, dev, { version: 'v1', types: V1 });
      const { rid, out } = await create(a, dev, 'v1');
      expect(out.ok).toBe(true);
      const moment = await storage((c) => c.storage.sql.exec('SELECT validFrom FROM Snapshots WHERE resourceId = ?', rid)
        .toArray()[0].validFrom) as string;
      expect(moment).toBe(new Date(ahead + 5).toISOString());
    } finally {
      vi.useRealTimers();
      a[Symbol.dispose]();
    }
  }, 60_000);
});

describe('a read in pages that a reset falls between', () => {
  // Mutation: keep the oldest-moment key through the wipe, or skip the cursor's check against it
  // → the second page answers the reset Star's rows, or none, and the read ends short.
  it('is refused, before the next write and after it, and never answers short', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const parent = uuid();
    const ops: Record<string, unknown> = { [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'P' } } };
    // Three children of about 700 kB: two fill the first page.
    for (let i = 0; i < 3; i++) {
      ops[uuid()] = { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent, label: `${i}:${'x'.repeat(700_000)}` } };
    }
    for (const [id, op] of Object.entries(ops)) {
      expect((await a.lmz.callAsync('STAR', dev, door(a).transaction('v1', { [id]: op })) as TransactionResult).ok).toBe(true);
    }
    const children: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': parent } };
    const first = await a.lmz.callAsync('STAR', dev, door(a).queryCurrent('v1', children)) as QueryPage;
    expect([first.snapshots.length, typeof first.cursor]).toEqual([2, 'string']);

    await resetDev(a, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const refusal = 'This host\'s data was reset while the query was read';
    expect((await answer(a.lmz.callAsync('STAR', dev, door(a).queryCurrent('v1', children, first.cursor))))?.message).toContain(refusal);
    expect((await create(a, dev, 'v1')).out.ok).toBe(true);
    expect((await answer(a.lmz.callAsync('STAR', dev, door(a).queryCurrent('v1', children, first.cursor))))?.message).toContain(refusal);
    a[Symbol.dispose]();
  }, 60_000);
});

describe('a reset records no ontology, so the next op installs once and wipes nothing', () => {
  it('the index is empty, the next op is first told `checking`, and it installs without a second wipe', async () => {
    const { galaxy, dev } = newDev();
    const owner = await admin(galaxy, galaxy, CHAT_MESSAGE_ONTOLOGY_VERSION);
    // A real build over the faked job lands V1 as the `.dev` Star's current row.
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', V1));
    await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().buildNow({}), { timeoutMs: COMPILE_TIMEOUT_MS });
    const version = await scaffoldVersionWith(V1);
    const a = await admin(galaxy, dev, version);
    await answer(a.lmz.callAsync('STAR', dev, door(a).read(version, uuid())));
    await vi.waitFor(async () => expect((await ontologyKv(a, dev)).index).toEqual([version]));

    await resetDev(a, dev);
    expect(await ontologyKv(a, dev)).toEqual({ index: [], rowVersions: [] });
    const first = await answer(a.lmz.callAsync('STAR', dev, door(a).read(version, uuid())));
    expect((first as any)?.checking).toBe(true);
    await vi.waitFor(async () => expect((await ontologyKv(a, dev)).index).toEqual([version]));
    expect(wipes(dev).map((e) => e.data!.cause)).toEqual(['reset']);
    for (const c of [owner, a]) c[Symbol.dispose]();
  }, 120_000);
});

describe('an answer that installs nothing new changes nothing', () => {
  it('a second answer for the installed row: the Resource survives, and the version and index are unchanged', async () => {
    const { galaxy, dev } = newDev();
    const a = await admin(galaxy, dev);
    await install(a, dev, { version: 'v1', types: V1 });
    const current = { version: 'v2', types: V2 };
    await install(a, dev, current);
    const { rid, out } = await create(a, dev, 'v2');
    expect(out.ok).toBe(true);

    await install(a, dev, current); // the same row, answered again
    // The index keeps its history, and one row: the replaced v1 row went at the install.
    expect(await ontologyKv(a, dev)).toEqual({ index: ['v1', 'v2'], rowVersions: ['v2'] });
    expect(await answer(a.lmz.callAsync('STAR', dev, door(a).read('v2', rid)))).toBeNull();
    expect(((await a.lmz.callAsync('STAR', dev, door(a).read('v2', rid))) as Snapshot).value).toEqual({ title: 'x' });
    expect(wipes(dev)).toEqual([]);
    a[Symbol.dispose]();
  });

  it.each(['null', 'error'] as const)('a source answer of %s: the version is unchanged, and both subscribers hear the next commit', async (kind) => {
    const star = `pw-${uuid().slice(0, 8)}.app.tenant-a`;
    const { client: a } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    await install(a, star, { version: 'v1', types: V1 });
    const { rid } = await create(a, star, 'v1');
    const { client: listener } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const resource = listener.resources.subscribe('TestResource', rid);
    await resource.snapshot;
    const parent = uuid();
    const query = listener.resources.subscribeCurrent({ typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': parent } });
    await query.ready;
    let queryChanges = 0;
    query.onChange(() => { queryChanges++; });

    await a.lmz.callAsync('STAR', star, a.ctn<StarTest>().deliverOntologyAnswerForTest(kind));
    expect(await ontologyKv(a, star)).toEqual({ index: ['v1'], rowVersions: ['v1'] });

    const resourceBefore = listener.resourceUpdateCount;
    const snap = await a.lmz.callAsync('STAR', star, door(a).read('v1', rid)) as Snapshot;
    // One commit that changes the watched resource and adds a member to the watched query.
    const next = await a.lmz.callAsync('STAR', star, door(a).transaction('v1', {
      [rid]: { op: 'update', ifUnchangedSince: snap.meta.validFrom, value: { title: 'next' } },
      [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } },
      [uuid()]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent, label: 'c' } },
    })) as TransactionResult;
    expect(next.ok).toBe(true);
    await vi.waitFor(() => expect(listener.resourceUpdateCount).toBeGreaterThan(resourceBefore));
    await vi.waitFor(() => expect(queryChanges).toBeGreaterThan(0));
    a[Symbol.dispose](); listener[Symbol.dispose]();
  });
});
