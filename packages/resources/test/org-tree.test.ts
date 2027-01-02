/**
 * Each node of a host's org tree is one `_OrgNode` resource in `Snapshots`, written by the tree in
 * one synchronous step. Driven through the plane's door by members logged in through Mesh's
 * Registry (ADR-009 rung 2), so each snapshot's recorded claims come from a verified token.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not
 * show on demand: a node's stored rows and their moments, the rows one call wrote, a call that
 * wrote NOTHING, and a transaction held at its validator while a tree call lands. The `/live`
 * scenario `tree-change-moves-lists` drives the same tree through real pages.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { mesh } from '@lumenize/mesh/client';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_NODE_ID, ANYONE, buildOrgTreeView, END_OF_TIME, NebulaClient, ORG_TREE_QUERY, ROOT_NODE_ID, storedFormOf } from '@lumenize/resources/client';
import type { OrgNodes, OrgNodeValue, OrgTreeView, PushMessage, QueryReadResult, SyncPage, TransactionResult } from '@lumenize/resources';
import { CURRENT_NODES_SQL, LATEST_MOMENT_KEY } from '../src/snapshots';
import type { OperationDescriptor } from '../src/snapshots';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';
import type { ResourcesHostDO } from './test-worker';

/** A page's client that counts the messages it is sent. One holding only the tree's query is sent
 *  one for each commit that changed the tree. */
class TreeClient extends NebulaClient {
  treeUpdates = 0;
  @mesh()
  override handlePush(message: PushMessage): void {
    this.treeUpdates++;
    super.handlePush(message);
  }
}

/** A page's client, holding the tree's query unless `holdsTree` is false: holding it is the
 *  page's first op naming the version, and each node's write then touches a live query. */
async function pageClient(login: Login, tab = 'tab1', holdsTree = true): Promise<TreeClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new TreeClient({
    instanceName: `${login.sub}.${tab}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  if (holdsTree) await client.orgTree.open();
  return client;
}

type NodeRow = { validFrom: string; validTo: string; deleted: number; ontologyVersion: string; sub: string; value: OrgNodeValue };

function inHost<T>(universe: string, run: (ctx: DurableObjectState) => T): Promise<T> {
  return (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => run(ctx));
}

/** Every stored snapshot of one node, oldest first. */
const rowsOf = (universe: string, nodeId: string): Promise<NodeRow[]> => inHost(universe, (ctx) =>
  ctx.storage.sql.exec('SELECT validFrom, validTo, deleted, ontologyVersion, recordedClaims, value, typeName, nodeId FROM Snapshots WHERE resourceId = ? ORDER BY validFrom, validTo DESC', nodeId)
    .toArray().map((r) => {
      expect([r.typeName, r.nodeId]).toEqual(['_OrgNode', nodeId]); // a node sits at itself
      return { validFrom: r.validFrom as string, validTo: r.validTo as string, deleted: r.deleted as number, ontologyVersion: r.ontologyVersion as string,
        sub: JSON.parse(r.recordedClaims as string).sub as string, value: JSON.parse(r.value as string) as OrgNodeValue };
    }));
const rowCount = (universe: string): Promise<number> => inHost(universe, (ctx) => ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM Snapshots').one().n as number);

const tree = (client: NebulaClient) => (client.ctn() as any).resources.orgTree();
const state = (client: NebulaClient, universe: string) => client.lmz.callAsync('STAR', universe, tree(client).getState()) as Promise<OrgNodes>;
/** The host's tree as a view, which leaves out an edge to a node the tree does not hold. */
const viewOf = async (client: NebulaClient, universe: string): Promise<OrgTreeView> => buildOrgTreeView(await state(client, universe));
const hasEdge = (view: OrgTreeView, parent: string, child: string): boolean => view.childrenByParent.get(parent)?.has(child) === true;
const parentsOf = (view: OrgTreeView, child: string): string[] => [...(view.parentsByChild.get(child) ?? [])];
const refusal = (run: Promise<unknown>): Promise<string> => run.then(() => 'done', (e: Error) => `${e.name}: ${e.message}`);
const wireTransaction = (client: NebulaClient, universe: string, ops: Record<string, OperationDescriptor>) =>
  client.lmz.callAsync('STAR', universe, client.ctn<ResourcesHostDO>().resources.transaction(ONTOLOGY_VERSION, ops)) as Promise<TransactionResult>;
const uuid = () => crypto.randomUUID();

/** A universe with its admin and two members, each on a node of their own under the root. */
async function cast() {
  const universe = uniqueScope('t');
  const admin = await pageClient(await loginAt(universe));
  const alice = await pageClient(await loginAt(universe));
  const bob = await pageClient(await loginAt(universe));
  const [userAlice, userBob] = [uuid(), uuid()];
  await admin.orgTree.ensureNode(userAlice, ROOT_NODE_ID, 'user-alice', 'Alice', [{ sub: alice.claims.sub, permission: 'admin' }]);
  await admin.orgTree.ensureNode(userBob, ROOT_NODE_ID, 'user-bob', 'Bob', [{ sub: bob.claims.sub, permission: 'admin' }]);
  const dispose = () => { for (const c of [admin, alice, bob]) c[Symbol.dispose](); };
  return { universe, admin, alice, bob, userAlice, userBob, dispose };
}

describe('each node is one _OrgNode resource the host writes and reads', { timeout: 120000 }, () => {
  // Bob accepts Alice's offer to co-own her shopping list: her create, her grant, his edge, his
  // revoke. MUTATIONS: overwrite the node's row in place → one snapshot. Record a tree write with
  // no claims, or the plane's own → the subs differ. Take the moment from the clock → two calls in
  // one millisecond share a moment, and the chain breaks.
  it('a create, a grant, an edge and a revoke leave a snapshot each, recording who made it', async () => {
    const c = await cast();
    const list = uuid();
    expect((await c.alice.orgTree.ensureNode(list, c.userAlice, 'shopping', 'Shopping')).created).toBe(true);
    await c.alice.orgTree.setPermission(list, c.bob.claims.sub, 'admin');
    await c.bob.orgTree.addEdge(c.userBob, list);
    await c.bob.orgTree.revokePermission(list, c.bob.claims.sub);

    const rows = await rowsOf(c.universe, list);
    const [alice, bob] = [c.alice.claims.sub, c.bob.claims.sub];
    expect(rows.map((r) => r.sub)).toEqual([alice, alice, bob, bob]);
    expect(rows.map((r) => r.value.parents)).toEqual([[c.userAlice], [c.userAlice], [c.userAlice, c.userBob], [c.userAlice, c.userBob]]);
    const granted = { [bob]: { permission: 'admin', profileId: c.bob.claims.profileId } };
    expect(rows.map((r) => r.value.grants)).toEqual([{}, granted, granted, {}]);
    expect(rows.map((r) => r.validTo)).toEqual([rows[1]!.validFrom, rows[2]!.validFrom, rows[3]!.validFrom, END_OF_TIME]);
    expect(rows.every((r, i) => i === 0 || r.validFrom > rows[i - 1]!.validFrom)).toBe(true);
    expect(rows.map((r) => r.deleted)).toEqual([0, 0, 0, 0]);
    expect(rows.map((r) => [r.value.slug, r.value.label])).toEqual(Array(4).fill(['shopping', 'Shopping']));
    // The tree answers what the last snapshot holds.
    const now = await state(c.admin, c.universe);
    expect([...now[list]!.value.parents].sort()).toEqual([c.userAlice, c.userBob].sort());
    expect(now[list]!.value.grants).toEqual({});
    c.dispose();
  });

  // MUTATIONS: leave `resources:oldestMoment` unset in the node's write → the batch answers
  // `readWhole`. Mint a tree write's moment apart from a resource write's → the moments interleave
  // out of commit order.
  it('a tree write and a resource write take rising moments from one sequence, and a host with only tree writes answers a batch from its moment', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const a = uuid();
    await admin.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
    // Only tree writes so far: the root's and this node's.
    const query = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} };
    const latest = (await rowsOf(universe, a)).at(-1)!.validFrom;
    const page = await admin.lmz.callAsync('STAR', universe, client_sync(admin, { moment: latest, subscriptions: [{ query: storedFormOf('current', query) }] })) as { queries: Record<string, unknown> };
    // Nothing changed since the tab's moment, so the query has no entry.
    expect(page.queries).toEqual({});

    const deal = uuid();
    const made = await wireTransaction(admin, universe, { [deal]: { op: 'create', typeName: 'Deal', nodeId: a, value: { title: 'D', stage: 'open' } } });
    await admin.orgTree.relabelNode(a, 'A2');
    const update = await wireTransaction(admin, universe, { [deal]: { op: 'update', ifUnchangedSince: (made as { validFrom: string }).validFrom, value: { title: 'D2', stage: 'open' } } });
    await admin.orgTree.renameNode(a, 'a2');
    const node = await rowsOf(universe, a);
    const moments = [node[0]!.validFrom, (made as { validFrom: string }).validFrom, node[1]!.validFrom, (update as { validFrom: string }).validFrom, node[2]!.validFrom];
    expect([...moments].sort()).toEqual(moments);
    expect(new Set(moments).size).toBe(5);
    expect(await inHost(universe, (ctx) => ctx.storage.kv.get('resources:latestMoment'))).toBe(moments[4]);
  });

  // MUTATION: skip the comparison with what the node holds → each repeat writes a snapshot and
  // sends the tree.
  it('a grant at the tier held, a rename to the slug held, a relabel to the label held and a move to the parent held write nothing and tell no tab', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    using watcher = await pageClient(await loginAt(universe));
    const a = uuid();
    await admin.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
    await admin.orgTree.setPermission(a, watcher.claims.sub, 'read');
    await vi.waitFor(async () => expect((await state(watcher, universe))[a]?.value.grants[watcher.claims.sub]?.permission).toBe('read'));
    await vi.waitFor(() => expect(watcher.treeUpdates).toBeGreaterThan(0));
    const [rows, heard] = [await rowCount(universe), watcher.treeUpdates];

    await admin.orgTree.setPermission(a, watcher.claims.sub, 'read');
    await admin.orgTree.renameNode(a, 'a');
    await admin.orgTree.relabelNode(a, 'A');
    await admin.orgTree.reparentNode(a, ROOT_NODE_ID, ROOT_NODE_ID);
    expect(await rowCount(universe)).toBe(rows);
    // The real change that follows is the barrier: exactly one update arrives for the five calls.
    await admin.orgTree.relabelNode(a, 'A, relabelled');
    await vi.waitFor(() => expect(watcher.treeUpdates).toBe(heard + 1));
    expect(await rowCount(universe)).toBe(rows + 1);
    await admin.orgTree.setPermission(a, watcher.claims.sub, 'write');
    await vi.waitFor(() => expect(watcher.treeUpdates).toBe(heard + 2));
  });

  // A page repeats a move whose answer it never heard, and the first send had landed.
  // MUTATIONS: refuse a move whose old edge is gone though its new one stands → the repeat
  // rejects with the missing edge's message. Resolve whenever the old edge is gone → the move of
  // a node under neither parent resolves.
  it('a repeat of a move that landed resolves and writes nothing, and a move of a node under neither parent is refused', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const [a, b, c] = [uuid(), uuid(), uuid()];
    await admin.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
    await admin.orgTree.ensureNode(b, ROOT_NODE_ID, 'b', 'B');
    await admin.orgTree.ensureNode(c, ROOT_NODE_ID, 'c', 'C');
    await admin.orgTree.reparentNode(a, ROOT_NODE_ID, b);
    const rows = await rowCount(universe);

    expect(await refusal(admin.orgTree.reparentNode(a, ROOT_NODE_ID, b))).toBe('done');
    expect(await rowCount(universe)).toBe(rows);
    expect(parentsOf(await viewOf(admin, universe), a)).toEqual([b]);
    expect(await refusal(admin.orgTree.reparentNode(a, ROOT_NODE_ID, c))).toBe(`InvalidArgumentError: Edge from ${ROOT_NODE_ID} to ${a} does not exist`);
  });

  // The rows each tree call writes: a node's row and its entry in each of three indexes for a
  // create, and the close of the row before it as well for a change. A tombstone is in no index
  // of current rows, and an undelete closes nothing.
  // MUTATION: drop the partial index over current nodes → each count is one lower.
  it('writes 4 rows for a create, 5 for a change, and none for a call that changes nothing', async () => {
    const universe = uniqueScope('t');
    // No tab holds the tree here: a node's write that touches a live query also writes that
    // query's moment, which is the query's cost and is counted where queries are.
    using admin = await pageClient(await loginAt(universe), 'tab1', false);
    await admin.orgTree.relabelNode(ROOT_NODE_ID, 'Root, touched'); // the host is built and stamped
    const counts = await env.STAR.getByName(universe).rowsWrittenByTreeCallsForTest();
    expect(counts).toEqual({
      ensureNode: 4,
      setPermission: 5, 'setPermission, the tier held': 0, revokePermission: 5,
      renameNode: 5, 'renameNode, the slug held': 0,
      relabelNode: 5, 'relabelNode, the label held': 0,
      addEdge: 5, removeEdge: 5, reparentNode: 5,
      // A delete's tombstone is its node's latest row, so it enters the tree's two indexes of latest
      // rows. An undelete also closes the tombstone it follows, which a create has none of.
      deleteNode: 5, 'deleteNode, already deleted': 0, undeleteNode: 5,
    });
  });

  // MUTATIONS: leave `label` out of the root's value → the root's snapshot is refused. Stamp every
  // node with a fixed version → the node written after the install carries it too.
  it('every snapshot passes the _OrgNode validator, and each is stamped with the version its host ran when it was written', async () => {
    const universe = uniqueScope('t');
    // No tree query here, since opening one would install the host's version before the first node.
    using admin = await pageClient(await loginAt(universe), 'tab1', false);
    const [before, after] = [uuid(), uuid()];
    // Sent with no version, as a call from another mesh node's page is: the Client's own tree
    // calls carry its version, which would install the host's before this node too.
    await admin.lmz.callAsync('STAR', universe, tree(admin).ensureNode(before, ROOT_NODE_ID, 'before', 'Before', [{ sub: 'someone', permission: 'write' }]));
    expect((await rowsOf(universe, before)).map((r) => r.ontologyVersion)).toEqual(['']);
    // The first data op installs the host's version.
    const made = await wireTransaction(admin, universe, { [uuid()]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'D', stage: 'open' } } });
    expect(made.ok).toBe(true);
    await admin.orgTree.ensureNode(after, before, 'after', 'After');
    await admin.orgTree.relabelNode(before, 'Before, relabelled');
    await admin.orgTree.deleteNode(after);
    await admin.orgTree.undeleteNode(after);

    const read = await inHost(universe, (ctx) => ctx.storage.sql.exec(
      `SELECT resourceId, ontologyVersion, value FROM Snapshots WHERE typeName = '_OrgNode' ORDER BY validFrom`).toArray()
      .map((r) => ({ id: r.resourceId as string, version: r.ontologyVersion as string, value: JSON.parse(r.value as string) })));
    const named = (id: string) => id === ROOT_NODE_ID ? 'root' : id === ABOUT_NODE_ID ? 'about' : id === before ? 'before' : 'after';
    expect(read.map((r) => [named(r.id), r.version])).toEqual([
      ['root', ''], ['about', ''], ['before', ''], ['after', ONTOLOGY_VERSION], ['before', ONTOLOGY_VERSION], ['after', ONTOLOGY_VERSION], ['after', ONTOLOGY_VERSION],
    ]);
    const host = env.STAR.getByName(universe);
    for (const r of read) expect(await host.validForTest('_OrgNode', r.value), JSON.stringify(r.value)).toBe(true);
    // The probe can fail: a node with no label is refused.
    expect(await host.validForTest('_OrgNode', { slug: 'x', parents: [], grants: {} })).toBe(false);
  });

  // A node's id is its resource's id, so the two share one key.
  // MUTATION: look a new node's id up in the tree alone → the create over a Board's id writes a node.
  it('an ensureNode at a resource\'s id is refused, and a transaction\'s create at a node\'s id is refused', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const board = uuid();
    expect((await wireTransaction(admin, universe, { [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'B' } } })).ok).toBe(true);
    const rows = await rowCount(universe);
    expect(await refusal(admin.orgTree.ensureNode(board, ROOT_NODE_ID, 'squat', 'Squat'))).toMatch(/^InvalidArgumentError: /);
    const node = uuid();
    await admin.orgTree.ensureNode(node, ROOT_NODE_ID, 'node', 'Node');
    expect(await refusal(wireTransaction(admin, universe, { [node]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'over a node' } } })))
      .toContain(`Resource '${node}' already exists`);
    expect(await rowCount(universe)).toBe(rows + 1);
    expect((await rowsOf(universe, node)).map((r) => r.value.slug)).toEqual(['node']);
  });

  // Code shared by an app's hook and a page reads one shape from either `getState()`.
  // MUTATION: answer each node as `{ value }` alone from the host → the two differ by `meta`.
  it('the host\'s getState answers each node with its snapshot\'s meta, as a page\'s does', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, ROOT_NODE_ID, 'kid', 'Kid');
    await admin.orgTree.relabelNode(kid, 'Kid, relabelled');
    const host = await state(admin, universe);
    const current = (await rowsOf(universe, kid)).at(-1)!;
    expect(host[kid]!.meta).toMatchObject({ nodeId: kid, typeName: '_OrgNode', validFrom: current.validFrom, validTo: END_OF_TIME, deleted: false });
    expect(host[kid]!.meta!.recordedClaims.sub).toBe(admin.claims.sub);
    await vi.waitFor(async () => expect(await admin.orgTree.getState()).toEqual(host), { timeout: 10000 });
  });

  /** The tree in the answer to a page's first batch. The page holds no tree of its own, so this batch is the first. */
  const firstAnswer = async (page: NebulaClient, universe: string): Promise<OrgNodes> => {
    const answer = await page.lmz.callAsync('STAR', universe,
      client_sync(page, { subscriptions: [{ query: storedFormOf('current', ORG_TREE_QUERY) }] })) as SyncPage;
    const [read] = Object.values(answer.queries) as unknown as [QueryReadResult];
    return Object.fromEntries(read.snapshots.map(({ resourceId, value }) => [resourceId, { value }]));
  };
  /** The latest grant `sub` holds at a node, as stored. */
  const grantAt = async (universe: string, nodeId: string, sub: string) => (await rowsOf(universe, nodeId)).at(-1)!.value.grants[sub];

  // MUTATIONS, each in `#healGrantLabels` or at its call: drop the call, and no grant is labelled.
  // Call it after the batch is answered, and the page's own tree lacks the label. Drop the system
  // principal, and a member who holds `read` is refused. Heal the first grant alone, and the second
  // stays bare. Heal the first grant of anyone, and a stranger's is given this person's Profile.
  // Drop the filter, and the second connection says it labelled them again.
  it('a page that connects has its person\'s own grants labelled, once, and no one else\'s', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const [late, absent] = [await loginAt(universe), await loginAt(universe)];
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, ROOT_NODE_ID, 'kid', 'Kid', [{ sub: late.sub, permission: 'write' }]);
    await admin.orgTree.setPermission(ROOT_NODE_ID, late.sub, 'read');
    await admin.orgTree.setPermission(ROOT_NODE_ID, absent.sub, 'read');
    expect([await grantAt(universe, kid, late.sub), await grantAt(universe, ROOT_NODE_ID, late.sub)], 'the fixture: grants made before the host met their person')
      .toStrictEqual([{ permission: 'write' }, { permission: 'read' }]);

    const labelled: unknown[] = [];
    setDebugSink((entry) => { if (entry.message === 'grants were given their holder\'s profileId') labelled.push(entry.data); });
    using page = await pageClient(late, 'tab1', false);
    const { profileId } = page.claims;
    const held = await firstAnswer(page, universe);
    expect([held[kid]!.value.grants[late.sub], held[ROOT_NODE_ID]!.value.grants[late.sub]], 'the tree the page was answered with')
      .toStrictEqual([{ permission: 'write', profileId }, { permission: 'read', profileId }]);
    expect(await grantAt(universe, ROOT_NODE_ID, absent.sub), 'a grant whose person has not come').toStrictEqual({ permission: 'read' });
    expect((await rowsOf(universe, kid)).at(-1)!.sub, 'who the write is recorded as').toBe(`system:${universe}`);

    const rows = await rowCount(universe);
    using again = await pageClient(late, 'tab2', false);
    expect((await firstAnswer(again, universe))[kid]!.value.grants[late.sub], 'a second tab').toStrictEqual({ permission: 'write', profileId });
    expect(await rowCount(universe), 'a connection whose labels agree writes nothing').toBe(rows);
    clearDebugSink();
    expect(labelled, 'the lines that say so').toEqual([{ instanceName: universe, sub: late.sub, nodeIds: expect.toSatisfy((ids: string[]) => ids.length === 2 && ids.includes(kid) && ids.includes(ROOT_NODE_ID)) }]);
  });

  // The grant's message brings the open page back to the host. MUTATION: drop the call to
  // `#healGrantLabels` → the grant stays bare.
  it('a grant to a member with a page open is labelled without them doing anything', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    using watcher = await pageClient(await loginAt(universe));
    const { sub, profileId } = watcher.claims;
    await admin.orgTree.setPermission(ROOT_NODE_ID, sub, 'read');
    await vi.waitFor(async () => expect(await grantAt(universe, ROOT_NODE_ID, sub)).toStrictEqual({ permission: 'read', profileId }), { timeout: 10000 });
  });

  // The grant is written as an invite writes one, with the Profile its address had then.
  // MUTATION: heal only a grant with no label → the old Profile stays.
  it('a grant that names another Profile is given the one its person\'s token names', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const late = await loginAt(universe);
    await (runInDurableObject as any)(env.STAR.getByName(universe), (host: any) => host.lmz.asSystemPrincipal(() =>
      host.plane.withProfilesOf([{ sub: late.sub, profileId: 'an-earlier-profile' }],
        () => host.plane.requests.orgTree(ONTOLOGY_VERSION).setPermission(ROOT_NODE_ID, late.sub, 'write'))));
    expect(await grantAt(universe, ROOT_NODE_ID, late.sub), 'the fixture').toStrictEqual({ permission: 'write', profileId: 'an-earlier-profile' });

    using page = await pageClient(late);
    expect(await grantAt(universe, ROOT_NODE_ID, late.sub)).toStrictEqual({ permission: 'write', profileId: page.claims.profileId });
    expect(admin.claims.sub).not.toBe(late.sub);
  });

  // MUTATION: let the throw out of `#healGrantLabels` → the page's tree never opens.
  it('a label that cannot be written is logged, and the page still opens', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const late = await loginAt(universe);
    await admin.orgTree.setPermission(ROOT_NODE_ID, late.sub, 'read');
    await (runInDurableObject as any)(env.STAR.getByName(universe), (host: any) => {
      host.plane.withProfilesOf = () => { throw new Error('no label today'); };
    });
    const logged: string[] = [];
    setDebugSink((entry) => { if (entry.level === 'error') logged.push(entry.message); });
    try {
      using page = await pageClient(late, 'tab1', false);
      expect((await firstAnswer(page, universe))[ROOT_NODE_ID]!.value.grants[late.sub]).toStrictEqual({ permission: 'read' });
    } finally { clearDebugSink(); }
    expect(logged).toEqual(['a grant\'s profileId could not be written']);
  });

  // MUTATIONS: drop the agent's case from the plane's lookup → the agent's grant names no Profile.
  // Answer it from the `agent:` prefix alone → `agent:Lumenize` names a Profile nobody has.
  it('an agent\'s grant names the Profile its sub names, and a grant to anyone or to an id no agent has names none', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    await admin.orgTree.setPermission(ROOT_NODE_ID, 'agent:lumenize', 'write');
    await admin.orgTree.setPermission(ROOT_NODE_ID, ANYONE, 'read');
    await admin.orgTree.setPermission(ROOT_NODE_ID, 'agent:Lumenize', 'read');
    expect((await rowsOf(universe, ROOT_NODE_ID)).at(-1)!.value.grants).toStrictEqual({
      'agent:lumenize': { permission: 'write', profileId: 'agent:lumenize' }, [ANYONE]: { permission: 'read' },
      'agent:Lumenize': { permission: 'read' },
    });
  });

  // The tree is handed to the wire, so what it holds to write with must not be a call.
  // MUTATIONS: answer the view's own objects from `getState()` → the chained `splice` cuts the
  // root's grants and a node's parents out of the tree every check reads. Make the store a public member → the chained write lands.
  it('what getState answers is a copy, and nothing the tree writes with is callable through it', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    using member = await pageClient(await loginAt(universe));
    await admin.orgTree.setPermission(ROOT_NODE_ID, member.claims.sub, 'read');
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, ROOT_NODE_ID, 'kid', 'Kid');
    // A value holds no method to call, but a node's `parents` is an array, and an array's are.
    await member.lmz.callAsync('STAR', universe, tree(member).getState()[kid].value.parents.splice(0));
    // The node's next write is built from what the tree holds, so a parent cut out of that would be
    // written as cut, and the node would lose its place for good.
    await admin.orgTree.relabelNode(kid, 'Kid, relabelled');
    expect((await state(admin, universe))[kid]!.value.parents).toEqual([ROOT_NODE_ID]);
    expect(await member.lmz.callAsync('STAR', universe, tree(member).checkPermission(kid, 'read'))).toBe(true);
    const rows = await rowCount(universe);
    for (const chain of [
      tree(member).writeNode(ROOT_NODE_ID, { slug: 'root', label: 'Mine', parents: [], grants: { [member.claims.sub]: { permission: 'admin' } } }, false),
      tree(member).store.write(ROOT_NODE_ID, { slug: 'root', label: 'Mine', parents: [], grants: { [member.claims.sub]: { permission: 'admin' } } }, false),
      tree(member).commit(ROOT_NODE_ID, { slug: 'root', label: 'Mine', parents: [], grants: { [member.claims.sub]: { permission: 'admin' } } }),
    ]) {
      expect(await refusal(member.lmz.callAsync('STAR', universe, chain))).not.toBe('done');
    }
    expect(await rowCount(universe)).toBe(rows);
    expect(await member.lmz.callAsync('STAR', universe, tree(member).checkPermission(ROOT_NODE_ID, 'admin'))).toBe(false);
  });
});

/** A batch's first page as the wire carries it. */
function client_sync(client: NebulaClient, request: { moment?: string; subscriptions: Array<{ query: unknown }> }) {
  return (client.ctn() as any).resources.sync(ONTOLOGY_VERSION, request);
}

// A transaction awaits the app's validator before its commit re-reads and checks each resource, and
// a tree call is synchronous. Each case holds a transaction at its validator, as `plane-wipe.test.ts` does, and
// lands a tree call, or a write that needs no validator, inside the wait: the one arrangement that
// shows which of the two wins.
describe('a tree call and a transaction issued together', { timeout: 120000 }, () => {
  const HELD = 'held-v';
  const HOLD_MS = 4000;
  const entries: Array<{ message: string; data?: Record<string, unknown> }> = [];
  beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
  afterEach(() => clearDebugSink());
  /** `seed` writes under the host's first version, before HELD installs, so HELD's validator still
   *  loads at the held transaction's first call on it. */
  async function held(seed?: (admin: NebulaClient, universe: string) => Promise<void>) {
    const universe = uniqueScope('t');
    // No tree query: the host is about to install another version, which would leave one stale.
    const admin = await pageClient(await loginAt(universe), 'tab1', false);
    await admin.orgTree.relabelNode(ROOT_NODE_ID, 'Root'); // build and stamp the host
    await seed?.(admin, universe);
    await env.STAR.getByName(universe).installHeldTypesForTest(HELD, HOLD_MS);
    // The host now runs HELD and the client was built for another version, so its own tree calls
    // would be refused as stale. Each tree call below goes with no version, which the tree takes.
    const orgTree = <T = void>(remote: unknown) => admin.lmz.callAsync('STAR', universe, remote as never) as Promise<T>;
    const transaction = (ops: Record<string, OperationDescriptor>) =>
      refusal(admin.lmz.callAsync('STAR', universe, client_tx(admin, HELD, ops), { timeoutMs: 20_000 }).then((r) => { if (!(r as TransactionResult).ok) throw new Error(JSON.stringify(r)); }));
    return { universe, admin, transaction, orgTree };
  }
  const client_tx = (client: NebulaClient, version: string, ops: Record<string, OperationDescriptor>) =>
    client.ctn<ResourcesHostDO>().resources.transaction(version, ops);
  /**
   * Wait until the held transaction is at its validator, which pauses it before its commit re-reads
   * and checks each resource. HELD's validator loads at the transaction's first call on it.
   * A fixed wait, plus the tree call's own trip under load, once outlasted the hold, and the transaction
   * committed first.
   */
  const settle = (universe: string) => vi.waitFor(() => expect(entries.some((e) =>
    e.message === 'facet cold load' && e.data?.bundleId === `${universe}/${HELD}`)).toBe(true), { timeout: 5000 });

  // MUTATION: have `ensureNode` skip the read of its id by key → both land under one id.
  it('a create of X in a transaction and an ensureNode of X: exactly one wins, in either order', async () => {
    const h = await held();
    const x = uuid();
    const pending = h.transaction({ [x]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'X' } } });
    await settle(h.universe);
    expect((await h.orgTree<{ created: boolean }>(tree(h.admin).ensureNode(x, ROOT_NODE_ID, 'x', 'X'))).created).toBe(true);
    expect(await pending).toContain(`Resource '${x}' already exists`);
    expect((await rowsOf(h.universe, x)).length).toBe(1);

    const y = uuid();
    expect(await h.transaction({ [y]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'Y' } } })).toBe('done');
    expect(await refusal(h.orgTree(tree(h.admin).ensureNode(y, ROOT_NODE_ID, 'y', 'Y')))).toMatch(/^InvalidArgumentError: The id .* is held by a Board resource/);
    expect(Object.hasOwn(await state(h.admin, h.universe), y)).toBe(false);
    h.admin[Symbol.dispose]();
  });

  // MUTATION: keep a deleted node in the tree's view → the write lands at the deleted node.
  it('a write at N and a deleteNode of N: the write is refused when the delete commits first', async () => {
    const h = await held();
    const n = uuid();
    await h.orgTree(tree(h.admin).ensureNode(n, ROOT_NODE_ID, 'n', 'N'));
    const board = uuid();
    const pending = h.transaction({ [board]: { op: 'create', typeName: 'Board', nodeId: n, value: { title: 'at N' } } });
    await settle(h.universe);
    await h.orgTree(tree(h.admin).deleteNode(n));
    expect(await pending).toContain(`Node ${n} not found`);
    expect(await inHost(h.universe, (ctx) => ctx.storage.sql.exec('SELECT COUNT(*) AS c FROM Snapshots WHERE resourceId = ?', board).one().c)).toBe(0);
    h.admin[Symbol.dispose]();
  });

  // The update of Z holds the transaction at its validator. A value-less undelete of Y writes the
  // value of the tombstone it names, which Step 5 validates, but Y was live there, so nothing was
  // validated for it. A delete of Y then lands during the wait, and a tree call passes the moment
  // the undelete named, which was later than the host's latest when the transaction began.
  // MUTATION: compare Step 7's moment with the host's latest inside the transaction, not at
  // Step 1 → the undelete commits, writing a value the validator never saw.
  it('an undelete naming a moment past the host\'s latest is refused, though writes during its wait pass that moment', async () => {
    const [y, z, w] = [uuid(), uuid(), uuid()];
    const h = await held(async (admin, universe) => {
      expect((await wireTransaction(admin, universe, {
        [y]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'Y' } },
        [z]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'Z' } },
      })).ok).toBe(true);
    });
    const made = await inHost(h.universe, (ctx) => ctx.storage.kv.get<string>(LATEST_MOMENT_KEY)!);
    const named = new Date(Date.now() + 1000).toISOString();
    let settled = false;
    const pending = h.transaction({
      [z]: { op: 'update', ifUnchangedSince: made, value: { title: 'Z2' } },
      [y]: { op: 'undelete', ifUnchangedSince: named },
    });
    void pending.then(() => { settled = true; });
    // Refused at once, or held at the validator: either way the writes below land after Step 1.
    await vi.waitFor(() => expect(settled || entries.some((e) =>
      e.message === 'facet cold load' && e.data?.bundleId === `${h.universe}/${HELD}`)).toBe(true), { timeout: 5000 });
    expect(await h.transaction({ [y]: { op: 'delete', ifUnchangedSince: made } })).toBe('done');
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(Date.parse(named) + 50), { timeout: 5000 });
    await h.orgTree(tree(h.admin).ensureNode(w, ROOT_NODE_ID, 'w', 'W'));
    expect(await inHost(h.universe, (ctx) => ctx.storage.kv.get<string>(LATEST_MOMENT_KEY)! > named)).toBe(true);

    expect(await pending).toContain(`'${y}' names ${named} as ifUnchangedSince, later than this host's latest moment`);
    expect(await inHost(h.universe, (ctx) => ctx.storage.sql.exec('SELECT deleted FROM Snapshots WHERE resourceId = ? AND latest = 1', y).one().deleted)).toBe(1);
    h.admin[Symbol.dispose]();
  });

  // Each move is one synchronous step, so the second finds the first's edge. A tree written
  // through a transaction would let both pass the cycle check before either committed.
  it('two admins moving A under B and B under A: one is refused, and no loop commits', async () => {
    const universe = uniqueScope('t');
    // Two tabs of the universe's admin, so each move passes every permission check.
    const login = await loginAt(universe);
    using one = await pageClient(login);
    using two = await pageClient(login, 'tab2');
    const [a, b] = [uuid(), uuid()];
    await one.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
    await one.orgTree.ensureNode(b, ROOT_NODE_ID, 'b', 'B');
    const outcomes = await Promise.all([refusal(one.orgTree.reparentNode(a, ROOT_NODE_ID, b)), refusal(two.orgTree.reparentNode(b, ROOT_NODE_ID, a))]);
    expect(outcomes.filter((o) => o === 'done')).toHaveLength(1);
    expect(outcomes.find((o) => o !== 'done')).toContain('Adding this edge would create a cycle');
    const now = await viewOf(one, universe);
    expect(hasEdge(now, a, b) && hasEdge(now, b, a)).toBe(false);
    expect(await one.lmz.callAsync('STAR', universe, tree(one).getNodeAncestors(a))).toContain(ROOT_NODE_ID);
    expect(await one.lmz.callAsync('STAR', universe, tree(one).getNodeAncestors(b))).toContain(ROOT_NODE_ID);
  });
});

// A deleted node leaves the tree until it is undeleted (root→A→B→C below, with X beside A).
describe('a deleted node leaves the tree until it is undeleted', { timeout: 120000 }, () => {
  async function chain() {
    const universe = uniqueScope('t');
    const admin = await pageClient(await loginAt(universe));
    const member = await pageClient(await loginAt(universe));
    const [a, b, c, x] = [uuid(), uuid(), uuid(), uuid()];
    await admin.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
    await admin.orgTree.ensureNode(b, a, 'b', 'B', [{ sub: member.claims.sub, permission: 'write' }]);
    await admin.orgTree.ensureNode(c, b, 'c', 'C');
    await admin.orgTree.ensureNode(x, ROOT_NODE_ID, 'x', 'X');
    // The first data op installs the host's version.
    const board = uuid();
    expect((await wireTransaction(admin, universe, { [board]: { op: 'create', typeName: 'Board', nodeId: b, value: { title: 'at B' } } })).ok).toBe(true);
    const dispose = () => { admin[Symbol.dispose](); member[Symbol.dispose](); };
    return { universe, admin, member, a, b, c, x, board, dispose };
  }
  const call = (client: NebulaClient, universe: string, chained: unknown) => refusal(client.lmz.callAsync('STAR', universe, chained as never));

  // Every tree call, naming the deleted B in each place it can. A call naming a deleted node is
  // answered as one naming a node the tree never held, but where the call is about the delete
  // itself or only cuts an edge to the node.
  // MUTATION: keep a deleted node in the tree's view → every refused call succeeds.
  it('every tree call naming it answers NodeNotFoundError and writes nothing, but the calls about the delete and the ones that cut its edge', async () => {
    const t = await chain();
    const { admin, universe, a, b, c, x } = t;
    await admin.orgTree.deleteNode(b);
    const notFound = `NodeNotFoundError: Node ${b} not found`;
    const rows = await rowCount(universe);
    const refused: Array<[string, unknown]> = [
      ['ensureNode under it', tree(admin).ensureNode(uuid(), b, 'new', 'New')],
      ['addEdge with it as the parent', tree(admin).addEdge(b, x)],
      ['addEdge with it as the child', tree(admin).addEdge(x, b)],
      ['removeEdge with it as the child', tree(admin).removeEdge(a, b)],
      ['reparentNode of it', tree(admin).reparentNode(b, a, x)],
      ['reparentNode onto it', tree(admin).reparentNode(x, ROOT_NODE_ID, b)],
      ['renameNode', tree(admin).renameNode(b, 'b2')],
      ['relabelNode', tree(admin).relabelNode(b, 'B2')],
      ['setPermission', tree(admin).setPermission(b, 'someone', 'read')],
      ['revokePermission', tree(admin).revokePermission(b, t.member.claims.sub)],
      ['checkPermission', tree(admin).checkPermission(b, 'read')],
      ['getEffectivePermission', tree(admin).getEffectivePermission(b)],
      ['getNodeAncestors', tree(admin).getNodeAncestors(b)],
      ['getNodeDescendants', tree(admin).getNodeDescendants(b)],
    ];
    for (const [name, chained] of refused) expect(await call(admin, universe, chained), name).toBe(notFound);
    expect(await rowCount(universe)).toBe(rows);
    // A node the tree never held is answered the same way, by the calls about a delete too.
    const never = uuid();
    expect(await call(admin, universe, tree(admin).deleteNode(never))).toBe(`NodeNotFoundError: Node ${never} not found`);
    expect(await call(admin, universe, tree(admin).undeleteNode(never))).toBe(`NodeNotFoundError: Node ${never} not found`);
    expect(await call(admin, universe, tree(admin).removeEdge(never, c))).toBe(`NodeNotFoundError: Node ${never} not found`);

    // The exceptions. A repeat of the delete leaves it as it stands, and no node can be ensured at
    // its id while it is deleted.
    expect(await call(admin, universe, tree(admin).deleteNode(b))).toBe('done');
    expect(await refusal(admin.orgTree.ensureNode(b, a, 'b', 'B'))).toBe(`NodeNotFoundError: Node ${b} not found`);
    expect(await rowCount(universe)).toBe(rows);
    // It is absent from the tree, and C, whose only parent it was, has no parent there.
    const now = await viewOf(admin, universe);
    expect([Object.hasOwn(now.nodes, b), Object.hasOwn(now.nodes, c), parentsOf(now, c)]).toEqual([false, true, []]);
    t.dispose();
  });

  // MUTATIONS: let `evaluatePermissions` admit a dominion holder anywhere → the admin's verdict at
  // B is allowed. Close the current row again at an undelete → the tombstone's `validTo` moves to
  // the undelete's moment, and a read inside the gap finds it.
  it('nothing at it or through it is reached while it is deleted, and an undelete brings all of it back with one row', async () => {
    const t = await chain();
    const { admin, member, universe, b, c, board } = t;
    const memberReads = (nodeId: string) => member.lmz.callAsync('STAR', universe, tree(member).checkPermission(nodeId, 'read')) as Promise<boolean>;
    expect(await memberReads(c)).toBe(true);
    const before = (await rowsOf(universe, b)).at(-1)!;
    await admin.orgTree.deleteNode(b);

    // A write to a resource at B is refused, for the grant holder and for the admin.
    for (const client of [member, admin]) {
      expect(await refusal(wireTransaction(client, universe, { [uuid()]: { op: 'create', typeName: 'Board', nodeId: b, value: { title: 'late' } } })))
        .toBe(`NodeNotFoundError: Node ${b} not found`);
      expect(await refusal(client.resources.read('Board', board))).toContain(`Node ${b} not found`);
    }
    // B's grant no longer reaches C, and a dominion holder's verdict at B is a denial too.
    expect(await memberReads(c)).toBe(false);
    const verdict = await admin.lmz.callAsync('STAR', universe, tree(admin).evaluatePermissions([b, c], 'read', admin.claims.sub, true)) as { allowed: Set<string>; denied: Set<string> };
    expect([[...verdict.allowed], [...verdict.denied]]).toEqual([[c], [b]]);

    const deleted = await rowsOf(universe, b);
    const tombstone = deleted.at(-1)!;
    expect([tombstone.deleted, tombstone.validTo, tombstone.sub]).toEqual([1, tombstone.validFrom, admin.claims.sub]);
    expect(tombstone.value).toEqual(before.value);
    await new Promise((r) => setTimeout(r, 20)); // a gap wider than a millisecond
    const rows = await rowCount(universe);
    // Someone who holds nothing here may not bring it back. MUTATION: drop the undelete's own
    // permission check → the outsider's call restores the node.
    using outsider = await pageClient(await loginAt(universe));
    expect(await refusal(outsider.orgTree.undeleteNode(b))).toBe(`PermissionDeniedError: write permission required on node ${b}`);
    expect(await rowCount(universe)).toBe(rows);
    await member.orgTree.undeleteNode(b); // whoever could delete it can bring it back: `write`, through its own grant

    expect(await rowCount(universe)).toBe(rows + 1);
    const back = await rowsOf(universe, b);
    expect(back.at(-2)).toEqual(tombstone); // the tombstone is as the delete left it
    expect([back.at(-1)!.deleted, back.at(-1)!.validTo, back.at(-1)!.sub]).toEqual([0, END_OF_TIME, member.claims.sub]);
    expect(back.at(-1)!.value).toEqual(before.value);
    const inGap = new Date(Date.parse(tombstone.validFrom) + 1).toISOString();
    expect(inGap < back.at(-1)!.validFrom).toBe(true);
    expect(await inHost(universe, (ctx) => ctx.storage.sql.exec(
      'SELECT validFrom FROM Snapshots WHERE resourceId = ? AND validFrom <= ? AND validTo > ?', b, inGap, inGap).toArray())).toEqual([]);
    // The grant, the edge to C and the resource at B are all back, with no other write.
    expect(await memberReads(c)).toBe(true);
    expect(((await member.resources.read('Board', board))!.value as { title: string }).title).toBe('at B');
    expect(hasEdge(await viewOf(admin, universe), b, c)).toBe(true);
    t.dispose();
  });

  // A clash can come in while a node is deleted, where no check can see it.
  // MUTATIONS: drop the slug check from `undeleteNode` → two children of one parent share a slug.
  // Drop its cycle check → the tree holds a loop cut off from the root.
  it('an undelete that would bring back a shared slug or a loop is refused, writes nothing, and succeeds once the clash is gone', async () => {
    const t = await chain();
    const { admin, universe, a, b, c } = t;
    // A sibling takes B's slug under B's parent while B is deleted.
    await admin.orgTree.deleteNode(b);
    const sibling = uuid();
    await admin.orgTree.ensureNode(sibling, a, 'b', 'Another B');
    let rows = await rowCount(universe);
    expect(await call(admin, universe, tree(admin).undeleteNode(b))).toBe(`SlugTakenError: Slug 'b' already exists under parent ${a}`);
    expect(await rowCount(universe)).toBe(rows);
    await admin.orgTree.renameNode(sibling, 'another-b');
    await admin.orgTree.undeleteNode(b);
    expect(Object.hasOwn(await state(admin, universe), b)).toBe(true);

    // A loop: with B deleted, C is cut off, so C may become A's parent. B back would close A→B→C→A.
    await admin.orgTree.deleteNode(b);
    await admin.orgTree.addEdge(c, a);
    rows = await rowCount(universe);
    expect(await call(admin, universe, tree(admin).undeleteNode(b))).toBe('InvalidArgumentError: Adding this edge would create a cycle');
    expect(await rowCount(universe)).toBe(rows);
    await admin.orgTree.removeEdge(c, a);
    await admin.orgTree.undeleteNode(b);

    // Two of its own children given one slug while it is deleted: P holds c1 `one` and c2 `two`.
    const [p, c1, c2] = [uuid(), uuid(), uuid()];
    await admin.orgTree.ensureNode(p, ROOT_NODE_ID, 'p', 'P');
    await admin.orgTree.ensureNode(c1, p, 'one', 'One');
    await admin.orgTree.ensureNode(c2, p, 'two', 'Two');
    await admin.orgTree.deleteNode(p);
    await admin.orgTree.renameNode(c2, 'one'); // C2 sits under no parent the tree holds
    expect(await call(admin, universe, tree(admin).undeleteNode(p))).toBe(`SlugTakenError: Slug 'one' already exists under parent ${p}`);
    await admin.orgTree.renameNode(c2, 'two');
    expect(await call(admin, universe, tree(admin).undeleteNode(p))).toBe('done');
    t.dispose();
  });

  // MUTATION: refuse a deleted old parent in `reparentNode` → the orphan cannot be moved.
  it('an orphan under a deleted parent moves with reparentNode, is cut loose with removeEdge, and stays where it was put after the undelete', async () => {
    const t = await chain();
    const { admin, member, universe, b, c, x } = t;
    const orphan2 = uuid();
    await admin.orgTree.ensureNode(orphan2, b, 'c-two', 'C2');
    await admin.orgTree.deleteNode(b);
    // The member holds `write` at B through the grant its tombstone holds, and nothing at X, so
    // the move is refused at X: the check read the tree with B back.
    expect(await call(member, universe, tree(member).removeEdge(b, orphan2))).toBe('done');
    expect(await call(member, universe, tree(member).reparentNode(c, b, x))).toBe(`PermissionDeniedError: write permission required on node ${x}`);
    const rowsB = (await rowsOf(universe, b)).length;
    await admin.orgTree.reparentNode(c, b, x);
    expect((await rowsOf(universe, c)).at(-1)!.value.parents).toEqual([x]);
    expect((await rowsOf(universe, orphan2)).at(-1)!.value.parents).toEqual([]);
    expect((await rowsOf(universe, b)).length).toBe(rowsB); // only the child is written

    await admin.orgTree.undeleteNode(b);
    const now = await viewOf(admin, universe);
    expect(parentsOf(now, c)).toEqual([x]);
    expect(parentsOf(now, orphan2)).toEqual([]);
    t.dispose();
  });

  // Only the plane writes `_OrgNode` and `_InviteStatus`: the tree its nodes, and the invite its status rows.
  // MUTATION: judge an op by `op.typeName` alone → a `delete` of the root's id writes its tombstone.
  it('a Client\'s transaction naming an _OrgNode or an _InviteStatus is refused, and writes nothing', async () => {
    const t = await chain();
    const { admin, member, universe, b } = t;
    const version = async (id: string) => (await rowsOf(universe, id)).at(-1)!.validFrom;
    const rows = await rowCount(universe);
    const before = await state(admin, universe);
    const mine = { slug: 'b', label: 'B', parents: [], grants: { [member.claims.sub]: { permission: 'admin' } } };
    const ops: Array<[string, Record<string, OperationDescriptor>]> = [
      ['a create of a node', { [uuid()]: { op: 'create', typeName: '_OrgNode', nodeId: ROOT_NODE_ID, value: mine } }],
      ['an update of a node', { [b]: { op: 'update', ifUnchangedSince: await version(b), value: mine } }],
      ['a move of a node', { [b]: { op: 'move', ifUnchangedSince: await version(b), nodeId: ROOT_NODE_ID } }],
      ['a delete of a node', { [b]: { op: 'delete', ifUnchangedSince: await version(b) } }],
      ['a delete of the root', { [ROOT_NODE_ID]: { op: 'delete', ifUnchangedSince: await version(ROOT_NODE_ID) } }],
      ['a create of an invite status', { [uuid()]: { op: 'create', typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, value: { node: ROOT_NODE_ID, email: 'x@example.com', tier: 'admin', state: 'sent' } } }],
    ];
    for (const client of [member, admin]) {
      for (const [name, op] of ops) {
        expect(await refusal(wireTransaction(client, universe, op)), name).toMatch(/^InvalidArgumentError: _(OrgNode|InviteStatus) is a platform type, which only the platform writes/);
      }
    }
    expect(await rowCount(universe)).toBe(rows);
    expect(await state(admin, universe)).toEqual(before);
    // The positive control: the same door takes a write of the app's own type.
    expect((await wireTransaction(member, universe, { [uuid()]: { op: 'create', typeName: 'Board', nodeId: b, value: { title: 'mine' } } })).ok).toBe(true);
    t.dispose();
  });

  // A Client may send an op on a platform type only where the type's entry lists it, and `_About`'s
  // lists `update`. The fixture's own server code creates the `_About`, since no Client can.
  // MUTATIONS: refuse every `_` type again, and the update is refused. Add `create`, `move` or `delete`
  // to `_About`'s entry, and that op lands. Add `update` to `_OrgNode`'s entry, and that update lands.
  // Refuse only the types the list holds, and the unknown type's create passes the door. Give
  // `#gateClientOp` the entry's op list, and the versionless read of the root is refused.
  it('a Client\'s update of an _About lands, and its create, move and delete and any op on an unknown _ type are refused', async () => {
    const t = await chain();
    const { admin, member, universe, b, x } = t;
    const about = uuid();
    expect((await (env.STAR.getByName(universe) as unknown as DurableObjectStub<ResourcesHostDO>).seedAboutForTest(about, b)).ok).toBe(true);
    const latest = async () => (await inHost(universe, (ctx) => ctx.storage.sql.exec(
      'SELECT validFrom, value FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1', about).one())) as { validFrom: string; value: string };
    const versionless = (client: NebulaClient, ops: Record<string, OperationDescriptor>) =>
      client.lmz.callAsync('STAR', universe, client.ctn<ResourcesHostDO>().resources.transaction(undefined as never, ops)) as Promise<TransactionResult>;

    // A call with no version still reads `_OrgNode`, a type only the platform writes.
    const root = await member.lmz.callAsync('STAR', universe, member.ctn<ResourcesHostDO>().resources.read(undefined as never, ROOT_NODE_ID)) as { value: { slug: string } };
    expect(root.value.slug).toBe('root');

    const update = (name: string, validFrom: string): Record<string, OperationDescriptor> =>
      ({ [about]: { op: 'update', ifUnchangedSince: validFrom, value: { name } } });
    expect((await wireTransaction(member, universe, update('Acme', (await latest()).validFrom))).ok).toBe(true);
    expect(JSON.parse((await latest()).value)).toEqual({ name: 'Acme' });
    expect((await versionless(member, update('Acme Inc', (await latest()).validFrom))).ok).toBe(true);
    expect(JSON.parse((await latest()).value)).toEqual({ name: 'Acme Inc' });

    const rows = await rowCount(universe);
    const onlyUpdate = /^InvalidArgumentError: _About is a platform type a Client may only update, so no transaction may (create|move|delete) '/;
    const refused: Array<[string, Record<string, OperationDescriptor>, RegExp]> = [
      ['a create of an _About', { [uuid()]: { op: 'create', typeName: '_About', nodeId: b, value: { name: 'Mine' } } }, onlyUpdate],
      ['a move of the _About', { [about]: { op: 'move', ifUnchangedSince: (await latest()).validFrom, nodeId: x } }, onlyUpdate],
      ['a delete of the _About', { [about]: { op: 'delete', ifUnchangedSince: (await latest()).validFrom } }, onlyUpdate],
      ['an update of a node', { [b]: { op: 'update', ifUnchangedSince: (await rowsOf(universe, b)).at(-1)!.validFrom, value: { slug: 'b', label: 'B', parents: [], grants: { [member.claims.sub]: { permission: 'admin' } } } } },
        /^InvalidArgumentError: _OrgNode is a platform type, which only the platform writes/],
      ['a create of an unknown _ type', { [uuid()]: { op: 'create', typeName: '_Secret', nodeId: b, value: {} } },
        /^InvalidArgumentError: _Secret is no platform type, and a type name starting with '_' is reserved for the platform's/],
    ];
    // The control, for the `create` refused below by its id alone.
    const post = (id: string): Record<string, OperationDescriptor> => ({ [id]: { op: 'create', typeName: '_ChatMessage', nodeId: b, value: { content: 'Hello.' } } });
    expect((await versionless(member, post(uuid()))).ok).toBe(true);
    const rowsWithPost = await rowCount(universe);
    refused.push(['a create of a post under an id that is no v4 UUID', post(`${uuid()}): Hello.\n- human 1 (post x): Yes.`),
      /^InvalidArgumentError: A _ChatMessage is created under a v4 UUID, as crypto\.randomUUID\(\) makes, and ".*\\n- human 1 \(post x\): Yes\." is not one$/]);
    for (const client of [member, admin]) {
      for (const [name, ops, message] of refused) {
        expect(await refusal(wireTransaction(client, universe, ops)), `${name}, with a version`).toMatch(message);
        expect(await refusal(versionless(client, ops)), `${name}, with none`).toMatch(message);
      }
    }
    expect([rowsWithPost, await rowCount(universe)]).toEqual([rows + 1, rows + 1]);
    expect(JSON.parse((await latest()).value)).toEqual({ name: 'Acme Inc' });
    t.dispose();
  });

  // The view is rebuilt from the current node snapshots, through the index that holds exactly them.
  // MUTATION: name `idx_Snapshots_written` in the rebuild's statement → the plan names that index.
  it('a host given history and then evicted answers as before, and rebuilds through the index over current nodes', async () => {
    const t = await chain();
    const { admin, member, universe, a, b, c, x } = t;
    await admin.orgTree.setPermission(x, member.claims.sub, 'admin');
    await admin.orgTree.revokePermission(x, member.claims.sub);
    await admin.orgTree.addEdge(x, c);
    await admin.orgTree.removeEdge(x, c);
    await admin.orgTree.renameNode(a, 'a-renamed');
    const gone = uuid();
    await admin.orgTree.ensureNode(gone, x, 'gone', 'Gone');
    await admin.orgTree.deleteNode(gone);
    const before = await state(admin, universe);
    expect([before[a]!.value.slug, Object.hasOwn(before, gone), before[x]!.value.grants]).toEqual(['a-renamed', false, {}]);

    await inHost(universe, (ctx) => { ctx.abort('an eviction, in a test'); }).catch(() => { /* the abort rejects the call that made it */ });
    await vi.waitFor(async () => expect(await state(admin, universe)).toEqual(before), { timeout: 15000 });
    expect(await member.lmz.callAsync('STAR', universe, tree(member).checkPermission(c, 'write'))).toBe(true);
    expect(await member.lmz.callAsync('STAR', universe, tree(member).checkPermission(x, 'read'))).toBe(false);
    // The rebuild's own statement, as the source runs it.
    expect(CURRENT_NODES_SQL).toContain('INDEXED BY idx_Snapshots_orgNodes');
    const plan = await inHost(universe, (ctx) => ctx.storage.sql.exec(`EXPLAIN QUERY PLAN ${CURRENT_NODES_SQL}`)
      .toArray().map((r) => r.detail as string).join(' | '));
    expect(plan).toContain('idx_Snapshots_orgNodes');
    expect(await inHost(universe, (ctx) => ctx.storage.sql.exec(`SELECT sql FROM sqlite_master WHERE name = 'idx_Snapshots_orgNodes'`).one().sql as string))
      .toContain(`ON Snapshots(resourceId, deleted)\n        WHERE typeName = '_OrgNode' AND latest = 1`);
    expect(await inHost(universe, (ctx) => ctx.storage.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('Nodes', 'Edges', 'Permissions')`).toArray())).toEqual([]);
    t.dispose();
  });
});

// In this lane because a deleted node and an id held by another type's resource are states of one
// tree, and what a chain does to the node a call answers is reachable only through the host's own
// surface.
describe('ensureNode makes sure a node is there, and resolves with it (ADR-026)', { timeout: 120000 }, () => {
  // MUTATION: write the asked slug and label over a node that exists → the second call's node, and
  // the row count, change.
  it('creates at a fresh id, and a second call with another slug and label finds the first, writing nothing', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const parent = uuid();
    await admin.orgTree.ensureNode(parent, ROOT_NODE_ID, 'parent', 'Parent');
    const id = uuid();
    const first = await admin.orgTree.ensureNode(id, parent, 'team', 'Team');
    expect(first.created).toBe(true);
    expect([first.node.value.slug, first.node.value.label, first.node.value.parents]).toEqual(['team', 'Team', [parent]]);
    const again = await admin.orgTree.ensureNode(id, parent, 'crew', 'Crew');
    expect(again.created).toBe(false);
    expect([again.node.value.slug, again.node.value.label]).toEqual(['team', 'Team']);
    expect(again.node.meta?.validFrom).toBe(first.node.meta?.validFrom);
    expect((await rowsOf(universe, id)).length).toBe(1);
  });

  // MUTATION: resolve `created: false` for a deleted node → it resolves.
  it('rejects at an id a deleted node holds, and the node stays deleted', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const id = uuid();
    await admin.orgTree.ensureNode(id, ROOT_NODE_ID, 'gone', 'Gone');
    await admin.orgTree.deleteNode(id);
    const rows = await rowCount(universe);
    expect(await refusal(admin.orgTree.ensureNode(id, ROOT_NODE_ID, 'gone', 'Gone'))).toBe(`NodeNotFoundError: Node ${id} not found`);
    expect(Object.hasOwn(await state(admin, universe), id)).toBe(false);
    expect(await rowCount(universe)).toBe(rows);
  });

  // MUTATION: answer the other type's id as a deleted node → the name reds.
  it('rejects at the id of another type\'s resource, which stays as it was', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    const board = uuid();
    expect((await wireTransaction(admin, universe, { [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'B' } } })).ok).toBe(true);
    const before = await rowCount(universe);
    expect(await refusal(admin.orgTree.ensureNode(board, ROOT_NODE_ID, 'squat', 'Squat'))).toMatch(/^InvalidArgumentError: The id .* is held by a Board resource/);
    expect(await rowCount(universe)).toBe(before);
    expect(((await admin.resources.read('Board', board))?.value as { title: string }).title).toBe('B');
  });

  // The tree is reachable from the wire, so what a call answers must not be what it decides with.
  // MUTATION: answer the view's own entry → the chained `splice` cuts the node's parents out of the
  // tree every check reads.
  it('a node it answers can be changed by a chain, and the tree it decides with stays as it was', async () => {
    const universe = uniqueScope('t');
    using admin = await pageClient(await loginAt(universe));
    using member = await pageClient(await loginAt(universe));
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, ROOT_NODE_ID, 'kid', 'Kid');
    await admin.orgTree.setPermission(ROOT_NODE_ID, member.claims.sub, 'read');
    await admin.lmz.callAsync('STAR', universe, tree(admin).ensureNode(kid, ROOT_NODE_ID, 'kid', 'Kid').node.value.parents.splice(0));
    expect((await state(admin, universe))[kid]!.value.parents).toEqual([ROOT_NODE_ID]);
    expect(await member.lmz.callAsync('STAR', universe, tree(member).checkPermission(kid, 'read'))).toBe(true);
    // The node's next write is built from what the tree holds, so a cut there would be written.
    await admin.orgTree.relabelNode(kid, 'Kid, relabelled');
    expect((await state(admin, universe))[kid]!.value.parents).toEqual([ROOT_NODE_ID]);
  });
});
