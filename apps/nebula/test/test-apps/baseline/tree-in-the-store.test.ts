/**
 * A page holds the tree as the `_OrgNode` resources in its store, on a real Star.
 *
 * `createNebulaClient` opens the tree's query at its start, so the nodes sit at
 * `store.resources._OrgNode` like any list's entries, read-only, and a page walks them with the
 * exported walks. These run here rather than against a running stack for what each reads that a
 * running page does not show on demand: the identity of a store entry across a push, a write
 * refused before it lands, and one person's permission at each node of a tree built for the case. So
 * are a client that asks before it connects, holding no query, and a write to the nodes
 * `getState` resolves, made from a Client with no store bound, which no page in a running stack
 * is. The
 * `/live` scenario `tree-change-moves-lists` drives the same tree through members' pages.
 */
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_NODE_ID, buildOrgTreeView, ORG_TREE_QUERY, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources';
import type { OrgNodes } from '@lumenize/resources';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { browserLogin, createInvitedClient, createSubject, foundAndLogin, ORIGIN, pageOf, universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const VERSION = 'v1';
const uuid = () => crypto.randomUUID();

/** A Star with a version installed, as every Star a page reaches has, and its admin's client. */
async function star() {
  const name = `acme-${uuid().slice(0, 8)}.app.tenant-a`;
  // The universe's admin, on the Star's page: dominion over the Star, and no grant in its tree.
  const { client: admin, accessToken } = await universeAdminClient(NebulaClientTest, new Browser(), name, name, 'admin@example.com');
  admin.callStarInstallOntology(name, { version: VERSION, types: 'interface Thing { title: string }' });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  return { name, admin, accessToken };
}

/** A page of the Star's admin: the client and store a generated app builds. */
async function page(name: string) {
  const browser = new Browser();
  await foundAndLogin(browser, name, 'admin@example.com', name);
  const ctx = browser.context(pageOf(name));
  const built = createNebulaClient({
    baseUrl: pageOf(name), platformOrigin: ORIGIN, ontologyVersion: VERSION,
    fetch: ctx.fetch, WebSocket: ctx.WebSocket, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    onShouldRefreshUI: () => {},
  });
  await built.ready;
  return built;
}

const nodesOf = (store: { resources: Record<string, unknown> }) => store.resources._OrgNode as OrgNodes | undefined;

describe('a page holds the tree in its store', () => {
  // MUTATION: open no tree query in the factory, and no page's store ever holds a node.
  // The factory opens the tree's query before the page's first connection, and the batch that
  // connection sends reads it whole once.
  // MUTATION: name every query whole in each batch, and each page reads its tree whole again.
  it('with no call of its own, read from the start once, and a node one page makes reaches both, the page that made it included', async () => {
    const s = await star();
    const reads: string[] = [];
    setDebugSink((e) => {
      const answers = e.data?.subscriptions as Record<string, string> | undefined;
      if (e.message === 'sync answered' && answers?.[storedHashOf('current', ORG_TREE_QUERY)] === 'readWhole') reads.push(String(e.data!.clientAddress));
    });
    const [a, b] = [await page(s.name), await page(s.name)];
    await vi.waitFor(() => expect(Object.keys(nodesOf(a.store) ?? {}).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID].sort()));
    await vi.waitFor(() => expect(Object.keys(nodesOf(b.store) ?? {}).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID].sort()));
    const root = nodesOf(b.store)![ROOT_NODE_ID];
    clearDebugSink();
    expect(reads.sort()).toEqual([a, b].map((p) => `STAR/${s.name}/${p.client.lmz.instanceName}`).sort());

    const team = uuid();
    await a.client.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Engineering');
    await vi.waitFor(() => expect(nodesOf(a.store)![team]?.value.label).toBe('Engineering'));
    await vi.waitFor(() => expect(nodesOf(b.store)![team]?.value.label).toBe('Engineering'));
    expect(nodesOf(b.store)![team]!.value.parents).toEqual([ROOT_NODE_ID]);
    // A node's write names that node alone, so the root's entry is the object it was.
    expect(nodesOf(b.store)![ROOT_NODE_ID]).toBe(root);

    // MUTATION: answer `getState()` from the client's own copies, and it is not the store's object.
    expect(await a.client.orgTree.getState()).toBe(nodesOf(a.store));

    // A deleted node leaves the tree a page walks: the query lets go of it, nothing else keeps it
    // current, and its entry holds no value from then on.
    // MUTATION: keep an entry no query holds and nothing reads, and the node stays in each store.
    await a.client.orgTree.deleteNode(team);
    for (const store of [a.store, b.store]) {
      await vi.waitFor(() => expect(Object.keys(buildOrgTreeView(nodesOf(store)).nodes).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID].sort()));
      expect(nodesOf(store)![team]?.value).toBeUndefined();
    }
    await a.dispose(); await b.dispose(); s.admin[Symbol.dispose]();
  });

  // MUTATION: let a write under a `_` type through to the store, and the label shows changed
  // until the host's refusal rolls it back.
  it('read-only: a write to a node\'s label throws naming client.orgTree, and changes nothing', async () => {
    const s = await star();
    const a = await page(s.name);
    await vi.waitFor(() => expect(nodesOf(a.store)?.[ROOT_NODE_ID]?.value?.label).toBe('Root'));
    const write = () => { nodesOf(a.store)![ROOT_NODE_ID]!.value.label = 'Mine'; };
    expect(write).toThrow(/read-only.*client\.orgTree/);
    expect(nodesOf(a.store)![ROOT_NODE_ID]!.value.label).toBe('Root');
    // The barrier: a real relabel reaches the page, and the host's label is the relabel's.
    await a.client.orgTree.relabelNode(ROOT_NODE_ID, 'Relabelled');
    await vi.waitFor(() => expect(nodesOf(a.store)![ROOT_NODE_ID]!.value.label).toBe('Relabelled'));
    await a.dispose(); s.admin[Symbol.dispose]();
  });
});

describe('permissionAt answers what a person holds at a node, in the tab', () => {
  // MUTATIONS: read grants alone, and the admin holding no grant holds nothing; stop at a node's
  // own grants, and a grant above it gives nothing beneath.
  it('admin everywhere for the host\'s admin with no grant; a member\'s best grant at the node or above; null elsewhere; undefined with no tree', async () => {
    const s = await star();
    const [granted, beneath, elsewhere, above] = [uuid(), uuid(), uuid(), uuid()];
    await s.admin.orgTree.ensureNode(granted, ROOT_NODE_ID, 'granted', 'Granted');
    await s.admin.orgTree.ensureNode(beneath, granted, 'beneath', 'Beneath');
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    await s.admin.orgTree.ensureNode(above, ROOT_NODE_ID, 'above', 'Above');
    await createSubject(new Browser(), s.name, s.accessToken, 'member@example.com');
    const { client: member, payload } = await createInvitedClient(NebulaClientTest, new Browser(), s.name, s.name, 'member@example.com', VERSION);
    await s.admin.orgTree.setPermission(granted, payload.sub, 'write');
    const every = [ROOT_NODE_ID, granted, beneath, elsewhere, above];

    // A tree not yet held answers wait.
    expect(member.resources.permissionAt(granted)).toBeUndefined();
    await s.admin.holdTree();
    await member.holdTree();

    // The admin holds no grant anywhere: every permission comes from dominion over the page's host.
    expect(Object.values(s.admin.tree!).some((node) => Object.hasOwn(node.value.grants, s.admin.claims!.sub))).toBe(false);
    expect(every.map((node) => s.admin.resources.permissionAt(node))).toEqual(every.map(() => 'admin'));

    const permissions = () => every.map((node) => member.resources.permissionAt(node));
    await vi.waitFor(() => expect(permissions()).toEqual([null, 'write', 'write', null, null]));

    // An edge gives the member `admin` at the granted node through a parent.
    await s.admin.orgTree.setPermission(above, payload.sub, 'admin');
    await s.admin.orgTree.addEdge(above, granted);
    await vi.waitFor(() => expect(permissions()).toEqual([null, 'admin', 'admin', null, 'admin']));

    // A node the tree does not hold answers null.
    expect(member.resources.permissionAt(uuid())).toBeNull();
    member[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

/**
 * A page's `client.orgTree.checkPermission`, against the host's own. Both answer by one pure
 * function, `resolvePermission`, over the same nodes, the page over its copy of the tree and the
 * host over its own, so nothing here needs a running system: the page's answer either is the
 * host's or is not. The `/live` scenario `galaxy-builds-its-tree` asks it on a real owner's page.
 */
describe('a page\'s checkPermission answers as the host\'s', () => {
  const child = uuid();
  const grandchild = uuid();
  const NODES = { root: ROOT_NODE_ID, child, grandchild };
  // `at-root` holds `write` at the root, so it reaches `child` and `grandchild` only through an
  // ancestor. `at-child` holds `read` at `child` and `admin` at `grandchild`.
  const SUBS = ['at-root', 'at-child', 'nobody'] as const;
  const TIERS = ['read', 'write', 'admin'] as const;
  const ROWS = SUBS.flatMap((sub) => (Object.keys(NODES) as Array<keyof typeof NODES>)
    .flatMap((node) => TIERS.map((tier) => ({ sub, node, tier }))));
  let s: Awaited<ReturnType<typeof star>>;
  let p: Awaited<ReturnType<typeof page>>;
  const hostSays = (nodeId: string, tier: string, sub: string) =>
    s.admin.lmz.callAsync('STAR', s.name, (s.admin.ctn() as any).resources.orgTree().checkPermission(nodeId, tier, sub)) as Promise<boolean>;

  beforeAll(async () => {
    s = await star();
    await s.admin.orgTree.ensureNode(child, ROOT_NODE_ID, 'child', 'Child');
    await s.admin.orgTree.ensureNode(grandchild, child, 'grandchild', 'Grandchild');
    await s.admin.orgTree.setPermission(ROOT_NODE_ID, 'at-root', 'write');
    await s.admin.orgTree.setPermission(child, 'at-child', 'read');
    await s.admin.orgTree.setPermission(grandchild, 'at-child', 'admin');
    p = await page(s.name);
    await vi.waitFor(async () => expect((await p.client.orgTree.getState())[grandchild]?.value.grants['at-child']?.permission).toBe('admin'));
  }, 60_000);
  afterAll(async () => { await p?.dispose(); s?.admin[Symbol.dispose](); });

  // MUTATION: read only the grants on the node, and the rows reached through an ancestor differ.
  it.each(ROWS)('$sub at $node for $tier', async ({ sub, node, tier }) => {
    expect(await p.client.orgTree.checkPermission(NODES[node], tier, sub)).toBe(await hostSays(NODES[node], tier, sub));
  });

  it('answers a tier reached through an ancestor, and rejects a node the tree lacks on both sides', async () => {
    expect(await p.client.orgTree.checkPermission(grandchild, 'write', 'at-root')).toBe(true);
    expect(await p.client.orgTree.checkPermission(grandchild, 'admin', 'at-root')).toBe(false);
    const missing = uuid();
    await expect(hostSays(missing, 'read', 'at-root')).rejects.toMatchObject({ name: 'NodeNotFoundError', nodeId: missing });
    await expect(p.client.orgTree.checkPermission(missing, 'read', 'at-root')).rejects.toMatchObject({ name: 'NodeNotFoundError', nodeId: missing });
  });

  // MUTATION: resolve the nodes the Client holds with no copy, and the grant written to them
  // reaches its tree and its answer.
  it('a write to what getState resolves changes nothing the Client holds, with a store bound and with none', async () => {
    const bound = await p.client.orgTree.getState();
    expect(() => { bound[child]!.value.grants.nobody = { permission: 'admin' }; }).toThrow(/read-only/);
    expect((await p.client.orgTree.getState())[child]!.value.grants).toEqual({ 'at-child': { permission: 'read' } });

    const own = await s.admin.orgTree.getState();
    own[child]!.value.grants.nobody = { permission: 'admin' };
    expect((await s.admin.orgTree.getState())[child]!.value.grants).toEqual({ 'at-child': { permission: 'read' } });
    expect(await s.admin.orgTree.checkPermission(child, 'admin', 'nobody')).toBe(false);
  });

  // MUTATION: answer from an empty tree when none is held, and this rejects with NodeNotFoundError.
  it('a fresh client asks before it connects, holding no query, and resolves the host\'s answer', async () => {
    await createSubject(new Browser(), s.name, s.accessToken, 'fresh@example.com');
    const browser = new Browser();
    await browserLogin(browser, s.name, 'fresh@example.com', s.name);
    const ctx = browser.context(pageOf(s.name));
    const fresh = new NebulaClientTest({
      baseUrl: pageOf(s.name), platformOrigin: ORIGIN, ontologyVersion: VERSION,
      fetch: ctx.fetch, WebSocket: ctx.WebSocket, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    });
    expect(await fresh.orgTree.checkPermission(grandchild, 'write', 'at-root')).toBe(true);
    fresh[Symbol.dispose]();
  });

  // MUTATION: let checkPermission count dominion over the host, as permissionAt does, and the admin
  // gets true.
  it('a scope admin holding no grant gets false from checkPermission and admin from permissionAt', async () => {
    const sub = s.admin.claims!.sub;
    expect(await s.admin.orgTree.checkPermission(child, 'read', sub)).toBe(false);
    await s.admin.orgTree.getState();
    expect(s.admin.resources.permissionAt(child)).toBe('admin');
  });
});
