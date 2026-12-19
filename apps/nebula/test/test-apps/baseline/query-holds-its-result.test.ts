/**
 * A live query's subscriber holds the whole result, kept current by one message per commit.
 *
 * Every case drives real clients through the real login against a Star, with the plane's real
 * commit path. They run here rather than against a running stack for what each must place or read
 * that a running system does not show on demand: a write landing between two pages of one batch,
 * a message dropped or held at a client, a host reset with `ctx.abort()`, the plane's
 * `Subscriptions` rows, the rows a commit writes, and a batch's page ended by figures that only
 * this app's Star lowers. The
 * `query-holds-its-result` scenario drives a page's lists, its store and its pane the same way on
 * a running stack.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { ORG_TREE_QUERY, ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import type { QueryDescriptor, PushMessage, Snapshot, SyncPage, SyncQueryEntry, SyncRequest, WireOperationDescriptor } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, createSubject, uniqueStar, addressOfClient } from '../../test-helpers';
import { KV_SYNC_PAGE, NebulaClientTest } from './index';
import type { StarTest } from './index';

const VERSION = 'v1';
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string; at?: Date; big?: bigint; tags?: Map<string, number>; same?: Map<string, number> }',
].join('\n');
const uuid = () => crypto.randomUUID();

let entries: DebugLogOutput[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e)); });
afterEach(() => { clearDebugSink(); vi.restoreAllMocks(); });

/** The lines the Star logged answering `tab`'s batch pages. */
const syncLines = (tab: NebulaClientTest) => entries.filter((e) =>
  e.namespace === 'nebula.Resources.sync' && e.message === 'sync answered' && e.data?.clientAddress === addressOfClient(tab));

/** What the Star answered each of `tab`'s batch pages for the subscription `key` names, a query's
 *  stored hash or a resource's id, oldest first: `patched`, `readWhole`, `denied` or `refused`. */
const syncAnswers = (tab: NebulaClientTest, key: string): string[] => syncLines(tab).flatMap((e) => {
  const answer = (e.data!.subscriptions as Record<string, string>)[key];
  return answer === undefined ? [] : [answer];
});

/** The batches `tab` sent, counted by the Star's answers to their first pages. */
const batchesOf = (tab: NebulaClientTest) => syncLines(tab).filter((e) => e.data!.page === 0).length;

const hashOf = (query: QueryDescriptor) => storedHashOf('current', query);

/** Each Star's admin address. One owner may found only so many apps, and this file founds more,
 *  so every Star gets an admin of its own. */
const adminOf = new Map<string, string>();

/** A Star with the ontology, its admin, one Parent, and a node `team` beneath the root. */
async function star() {
  const name = uniqueStar();
  const email = `admin-${uuid().slice(0, 8)}@example.com`;
  adminOf.set(name, email);
  const { client: admin, accessToken } = await adminClientAt(NebulaClientTest, new Browser(), name, name, email);
  admin.callStarInstallOntology(name, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  const parent = uuid();
  const team = uuid();
  await admin.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
  await write(admin, { [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
  const at = (nodeId: string): QueryDescriptor => ({ typeName: 'Child', nodeId, filter: { 'value.parent': parent } });
  return { star: name, admin, accessToken, parent, team, at };
}

/** Another tab of the Star's admin. */
async function adminTab(name: string): Promise<NebulaClientTest> {
  return (await adminClientAt(NebulaClientTest, new Browser(), name, name, adminOf.get(name)!, 'v1')).client;
}

/** A plain member of the Star holding `read` at `nodeId`. */
async function member(s: Awaited<ReturnType<typeof star>>, nodeId: string, email = `m-${uuid().slice(0, 8)}@example.com`) {
  await createSubject(new Browser(), s.star, s.accessToken, email);
  const { client, payload } = await createInvitedClient(NebulaClientTest, new Browser(), s.star, s.star, email, 'v1');
  await s.admin.orgTree.setPermission(nodeId, payload.sub, 'read');
  return { client, sub: payload.sub as string };
}

/** Write `ops` on the wire as `client`, which must commit, and answer its moment. */
async function write(client: NebulaClientTest, ops: Record<string, WireOperationDescriptor>): Promise<string> {
  client.callStarTransaction(client.activeScope!, VERSION, ops);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  const result = client.lastResult as { ok: boolean; validFrom: string };
  expect(result?.ok, JSON.stringify(client.lastResult ?? client.lastError)).toBe(true);
  return result.validFrom;
}

/** A Child of a Parent no query in this file names, at `nodeId`: one a filter must leave out. */
async function strayChild(s: { admin: NebulaClientTest }, nodeId: string): Promise<string> {
  const [stray, id] = [uuid(), uuid()];
  await write(s.admin, { [stray]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'stray' } } });
  await write(s.admin, { [id]: child(stray, nodeId, 'stray') });
  return id;
}

const child = (parent: string, nodeId: string, label = 'c') => ({ op: 'create' as const, typeName: 'Child', nodeId, value: { parent, label } });
const big = (bytes: number) => 'x'.repeat(bytes);

/** The messages `client` was sent after `from` of them. */
const after = (client: NebulaClientTest, from: number): PushMessage[] => client.pushes.slice(from);
/** The node a list's ending Error names, once a denial ended it (ADR-026). */
const endedAt = (list: { readError?: Error }) => (list.readError as { nodeId?: string } | undefined)?.nodeId;

type HeldCall = { release: () => void; reached: Promise<void> };

/** Hold each call `client` makes after this is armed whose place among them `which` names, until
 *  that call's `release`: after a subscribe, call 2 is its batch's second page. */
function holdCalls(client: NebulaClientTest, ...which: number[]): (n: number) => HeldCall {
  const held = new Map<number, HeldCall & { gate: Promise<void>; reach: () => void }>();
  for (const n of which) {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let reach!: () => void;
    const reached = new Promise<void>((r) => { reach = r; });
    held.set(n, { release, gate, reach, reached });
  }
  const original = client.lmz.callAsync.bind(client.lmz);
  let calls = 0;
  vi.spyOn(client.lmz, 'callAsync').mockImplementation((async (...args: Parameters<typeof original>) => {
    const call = held.get(++calls);
    if (call) { call.reach(); await call.gate; }
    return original(...args);
  }) as typeof original);
  return (n) => held.get(n)!;
}

/** Hold the second call `client` makes after this is armed, a batch's second page. */
const holdSecondPage = (client: NebulaClientTest): HeldCall => holdCalls(client, 2)(2);

/** Each row a client's address holds on the Star, by kind, the tree's own query left out: a tab
 *  that holds the tree holds a row for it, and that row is not what these cases count. */
async function rowsOf(name: string, clientAddress: string, kind: string): Promise<number> {
  return (runInDurableObject as any)((env as any).STAR.getByName(name), (_i: unknown, c: DurableObjectState) =>
    c.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? AND kind = ? AND topic != ?',
      clientAddress, kind, storedHashOf('current', ORG_TREE_QUERY)).toArray()[0].n as number);
}

describe('a message carries a commit to a tab as one step', () => {
  // MUTATION: send each kind of row its own message, and the tab is sent two.
  it('a commit to a resource held by id and to a held list sends the tab one message, the moment alone, and one batch brings both', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    await tab.resources.subscribe('Parent', s.parent).snapshot;
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const version = (await s.admin.resources.read('Parent', s.parent))!.meta.validFrom;
    const [seen, batches] = [tab.pushes.length, batchesOf(tab)];
    const moment = await write(s.admin, {
      [s.parent]: { op: 'update', ifUnchangedSince: version, value: { name: 'p2' } }, [uuid()]: child(s.parent, s.team),
    });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
    await vi.waitFor(() => expect(tab._heldForTest(s.parent)?.value.name).toBe('p2'));
    expect(after(tab, seen), 'the commit must send the tab one message, its moment alone').toEqual([{ moment }]);
    expect(batchesOf(tab) - batches).toBe(1);
    const fresh = await tab.resources.queryCurrent(query);
    expect(list.resourceIds).toEqual(fresh.snapshots.map((x) => x.resourceId));
    expect(tab._heldForTest(s.parent)).toEqual(await tab.resources.read('Parent', s.parent));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // A tab's messages arrive in the order of their commits, so a later commit the list hears is
  // the barrier. The second commit also writes at the list's node, which selects the list for the
  // check, and the one Child matching its filter sits outside its node.
  // MUTATION: count a row as in a query's result at any node, and the second commit sends the tab
  // its moment.
  it('a commit of the query\'s type outside its node sends the tab nothing, beside a write at its node outside its filter', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const open: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'open' } };
    using list = tab.resources.subscribeCurrent(open);
    await list.ready;
    const seen = tab.pushes.length;
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID, 'open') });
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'won'), [uuid()]: child(s.parent, ROOT_NODE_ID, 'open') });
    const next = uuid();
    await write(s.admin, { [next]: child(s.parent, s.team, 'open') });
    await vi.waitFor(() => expect(list.resourceIds).toContain(next));
    expect(after(tab, seen), 'the commits outside the list\'s node must send the tab no message').toHaveLength(1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep a query's row after the batch answers it denied, and the row stays.
  it('a subscriber shut out holds no row once its batch answers the denial, and is sent nothing by later commits', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('denied');
    expect(await rowsOf(s.star, addressOfClient(tab), 'query'), 'the denied list must leave no row').toBe(0);
    const seen = tab.pushes.length;
    for (let i = 0; i < 3; i++) await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    // The admin's own list hears every commit, the barrier for the member's silence.
    const watcher = await adminTab(s.star);
    using watched = watcher.resources.subscribeCurrent(query);
    await watched.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(watched.resourceIds).toHaveLength(4));
    expect(after(tab, seen)).toEqual([]);
    tab[Symbol.dispose](); watcher[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // A row whose `sub` no caller holds is planted, since every row a batch writes names its own
  // caller and no product path leaves one that does not.
  // MUTATION: write a query's row only where none exists, and the planted `sub` stays.
  it('a batch answers each list under its own call\'s claims, whatever its row names, and writes that row again with them', async () => {
    const s = await star();
    const other = uuid();
    await s.admin.orgTree.ensureNode(other, ROOT_NODE_ID, 'other', 'Other');
    const side = uuid();
    await s.admin.orgTree.ensureNode(side, ROOT_NODE_ID, 'side', 'Side');
    await s.admin.orgTree.addEdge(side, s.team);
    const { client: tab, sub } = await member(s, side);
    await s.admin.orgTree.setPermission(other, sub, 'read');
    const [a, b] = [s.at(s.team), s.at(other)];
    using tabA = tab.resources.subscribeCurrent(a); await tabA.ready;
    using tabB = tab.resources.subscribeCurrent(b); await tabB.ready;
    const stub = (env as any).STAR.getByName(s.star);
    const subOf = (): Promise<string> => (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) =>
      c.storage.sql.exec(`SELECT sub FROM Subscriptions WHERE kind = 'query' AND topic = ? AND clientAddress = ?`,
        hashOf(a), addressOfClient(tab)).toArray()[0]?.sub);
    await (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) =>
      c.storage.sql.exec(`UPDATE Subscriptions SET sub = ? WHERE kind = 'query' AND topic = ? AND clientAddress = ?`,
        uuid(), hashOf(a), addressOfClient(tab)));
    expect(await subOf()).not.toBe(sub);
    await write(s.admin, { [uuid()]: child(s.parent, s.team), [uuid()]: child(s.parent, other) });
    await vi.waitFor(() => expect([tabA.resourceIds, tabB.resourceIds].map((ids) => ids?.length)).toEqual([1, 1]));
    for (const [list, query] of [[tabA, a], [tabB, b]] as const) {
      expect(list.resourceIds).toEqual((await tab.resources.queryCurrent(query)).snapshots.map((x) => x.resourceId));
    }
    expect(await subOf(), 'the batch must write the row again under its own call\'s claims').toBe(sub);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a grant or a path changes who is sent a query', () => {
  // MUTATION: send no message to a list at or below the node whose edge changed, and the tab
  // never learns of the cut.
  it('an edge cut sends the tab its moment at once, whose batch answers the list denied and leaves no row; with the path added back, the ended list stays ended and a new subscribe reads', async () => {
    const s = await star();
    const side = uuid();
    await s.admin.orgTree.ensureNode(side, ROOT_NODE_ID, 'side', 'Side');
    await s.admin.orgTree.addEdge(side, s.team);
    const { client: tab } = await member(s, side);
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    expect(list.resourceIds).toHaveLength(1);
    const id = addressOfClient(tab);

    const seen = tab.pushes.length;
    // Nothing is written after the cut, so only the cut itself can tell the tab, and the tab holds
    // no tree that could.
    await s.admin.orgTree.removeEdge(side, s.team);
    await vi.waitFor(() => expect(after(tab, seen), 'the cut must send the tab one message').toHaveLength(1));
    expect(Object.keys(after(tab, seen)[0]!)).toEqual(['moment']);
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('denied');
    expect(await rowsOf(s.star, id, 'query')).toBe(0);
    expect(list.resourceIds).toBeUndefined();
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });

    // Nothing asks again for a list a denial ended (ADR-026): the page subscribes again.
    await s.admin.orgTree.addEdge(side, s.team);
    using again = tab.resources.subscribeCurrent(query);
    await again.ready;
    expect(again.resourceIds).toHaveLength(2);
    expect([list.resourceIds, endedAt(list)]).toEqual([undefined, s.team]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The revoke's one message is dropped, and the tab holds the tree, so the next tree change sends
  // it a message, and the batch that starts checks every list the tab names.
  // MUTATION: check `read` only for a query whose row the batch adds, and the list keeps its result.
  it('a denial dropped before delivery leaves the tab holding nothing once a later tree change reaches it', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    await tab.holdTree();
    tab.dropPushes = 1;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0)); // the denial was sent, and dropped
    expect(list.readError).toBeUndefined();
    await s.admin.orgTree.relabelNode(s.team, 'Team, relabelled');
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
    expect(list.resourceIds).toBeUndefined();
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a tab in step stays in step', () => {
  // MUTATION: name every held list `whole` in each batch, and each later batch reads it whole again.
  it('through commits to the query, to another type and outside its node, and a second subscriber joining, each tab reads its list whole once, at its add', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await write(s.admin, { [uuid()]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'unrelated' } } });
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const second = await adminTab(s.star);
    using joined = second.resources.subscribeCurrent(query);
    await joined.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    await vi.waitFor(() => expect(joined.resourceIds).toHaveLength(2));
    // Each message started a batch, which patched the list from the moment the tab held.
    for (const answers of [syncAnswers(tab, hashOf(query)), syncAnswers(second, hashOf(query))]) {
      expect(answers.length).toBeGreaterThan(1);
      expect([answers[0], [...new Set(answers.slice(1))]]).toEqual(['readWhole', ['patched']]);
    }
    tab[Symbol.dispose](); second[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // An abort drops the tab's socket in this lane, so the tab comes back on a new connection.
  // MUTATION: send no batch on a new connection, and the tab's list waits for the next commit.
  it('after an abort, the batch the tab\'s new connection sends patches its list, and a tab shut out before it holds no row and is sent nothing', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const { client: out, sub } = await member(s, s.team);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    using outList = out.resources.subscribeCurrent(query);
    await outList.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(endedAt(outList)).toBe(s.team));
    const answered = syncAnswers(tab, hashOf(query)).length;
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, ctx: DurableObjectState) => {
      ctx.abort('an eviction, in a test');
    }).catch(() => { /* the abort rejects the call that made it */ });
    expect(await rowsOf(s.star, addressOfClient(out), 'query')).toBe(0);
    // The tab comes back on a new socket, whose batch patches its list from the moment it holds.
    await vi.waitFor(() => expect(syncAnswers(tab, hashOf(query)).slice(answered)).toEqual(['patched']));
    expect(list.resourceIds).toHaveLength(1);

    const seenOut = out.pushes.length;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    expect(syncAnswers(tab, hashOf(query)).slice(answered)).not.toContain('readWhole');
    expect(after(out, seenOut)).toEqual([]);
    tab[Symbol.dispose](); out[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The send is made to throw from inside the Star, since no product path makes a broadcast throw
  // on demand: a target it cannot route does, and the host-stamped address keeps those out.
  // MUTATIONS: start a batch from the latest moment the tab heard, rather than the one it holds,
  // and the change whose message was lost never arrives. Let the throw out of the plane's send, and
  // the commit answers its writer with a failure.
  it('a send that throws loses no change: the next message\'s batch brings it', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (star: { lmz: { broadcast: (...args: unknown[]) => void } }) => {
      const original = star.lmz.broadcast;
      star.lmz.broadcast = () => { star.lmz.broadcast = original; throw new Error('a send made to throw, in a test'); };
    });
    const [lost, next] = [uuid(), uuid()];
    // The commit lands and its fan-out throws, which the plane logs, and the tab is sent nothing.
    s.admin.callStarTransaction(s.star, VERSION, { [lost]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(s.admin.callCompleted).toBe(true));
    expect([s.admin.lastError, (s.admin.lastResult as { ok?: boolean } | undefined)?.ok], 'the commit must answer its writer as committed').toEqual([undefined, true]);
    await vi.waitFor(() => expect(entries.some((e) => e.namespace === 'nebula.Resources.push' && e.message === 'a commit\'s message was not sent'
      && String((e.data as { error?: Error } | undefined)?.error?.message).includes('a send made to throw'))).toBe(true));
    await write(s.admin, { [next]: child(s.parent, s.team) });
    await vi.waitFor(() => expect([...list.resourceIds ?? []].sort()).toEqual([lost, next].sort()));
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('patched');
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a first read', () => {
  /** Three children of about 700 kB at `team`, so a batch reading them under a budget of 1 MB
   *  takes two pages. */
  async function threeLarge(s: Awaited<ReturnType<typeof star>>): Promise<Record<string, string>> {
    const at: Record<string, string> = {};
    for (let i = 0; i < 3; i++) {
      const id = uuid();
      at[id] = await write(s.admin, { [id]: child(s.parent, s.team, `${i}:${big(700_000)}`) });
    }
    return at;
  }

  // A list of open deals, in step, and a list of won deals added while a third list's batch runs.
  // The commit that won the deal reached the tab during that batch.
  // MUTATION: send a batch asked for while another runs at once, and the won list holds the deal
  // while the open list still holds it too, and its `ready` resolves first.
  it('a list added while a batch runs waits for it, and no two lists hold the deal a commit moved between them', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const r = uuid();
    const created = await write(s.admin, { [r]: child(s.parent, s.team, 'open') });
    const open: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'open' } };
    const won: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'won' } };
    using listOpen = tab.resources.subscribeCurrent(open); await listOpen.ready;
    expect(listOpen.resourceIds).toEqual([r]);

    const held = holdCalls(tab, 1)(1);
    using reading = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
    await held.reached;
    const seen = tab.pushes.length;
    await write(s.admin, { [r]: { op: 'update', ifUnchangedSince: created, value: { parent: s.parent, label: 'won' } } });
    // The open list's row is the one the commit touched: the deal's new version is in no list the
    // tab holds a row for yet, and the version it replaced is in the open list.
    await vi.waitFor(() => expect(tab.pushes.length, 'the commit taking the deal out of the open list must send the tab its moment').toBeGreaterThan(seen));
    using listWon = tab.resources.subscribeCurrent(won);
    let bothHold = 0;
    const check = () => { if (listOpen.resourceIds!.includes(r) && listWon.resourceIds!.includes(r)) bothHold++; };
    listOpen.onChange(check);
    listWon.onChange(check);
    let wonReady = false;
    void listWon.ready.then(() => { wonReady = true; });
    // Waits as long as the defect takes to show: the won list holding the deal while the third reads.
    await vi.waitFor(() => expect(listWon.resourceIds).toContain(r), { timeout: 1500 }).catch(() => {});
    expect([wonReady, bothHold]).toEqual([false, 0]);

    held.release();
    await Promise.all([listWon.ready, reading.ready]);
    expect([listOpen.resourceIds, listWon.resourceIds, bothHold]).toEqual([[], [r], 0]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: drop a message heard during a batch, rather than judge it after the step, and the
  // changes between the pages are lost.
  it('with writes between its pages, ends equal to a fresh read once the one batch the messages owe has run', async () => {
    const s = await star();
    const at = await threeLarge(s);
    const ids = Object.keys(at).sort();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.kv.put(KV_SYNC_PAGE, { bytes: 1_000_000 });
    });
    const batches = batchesOf(tab);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeCurrent(query);
    await held.reached;
    // Between the pages: one result changed, one added, and the last of them removed.
    const changed = await write(s.admin, { [ids[0]!]: { op: 'update', ifUnchangedSince: at[ids[0]!]!, value: { parent: s.parent, label: 'changed' } } });
    const added = uuid();
    await write(s.admin, { [added]: child(s.parent, s.team, 'added') });
    await write(s.admin, { [ids[2]!]: { op: 'delete', ifUnchangedSince: at[ids[2]!]! } });
    held.release();
    await list.ready;
    // The three messages heard during the batch owe one batch after its step, and no more.
    await vi.waitFor(() => expect(tab._heldForTest(ids[0]!)?.meta.validFrom).toBe(changed));
    const fresh = await tab.resources.queryCurrent(query);
    expect([...list.resourceIds!].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort());
    expect(batchesOf(tab) - batches).toBe(2);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: answer a message after its batch's step, and the held tab is answered only once its
  // batch ends, past the Gateway's wait, so the host takes it for gone and reaps its rows.
  it('a tab holding a message while a batch runs has answered it, past the Gateway\'s wait', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using steady = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
    await steady.ready;
    const held = holdCalls(tab, 1)(1);
    using list = tab.resources.subscribeCurrent(query);
    await held.reached;
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    await new Promise((r) => setTimeout(r, 32_000));
    held.release();
    await list.ready;
    expect(entries.filter((e) => e.message === 'update not delivered' && e.data?.clientAddress === addressOfClient(tab))).toEqual([]);
    expect(await rowsOf(s.star, addressOfClient(tab), 'query')).toBe(2);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

describe('a patch keeps the whole value', () => {
  // MUTATION: carry a patch through JSON, and the Map arrives as an object and the BigInt is lost.
  it('a resource holding a Date, a BigInt and one Map named by two fields is patched and deep-equals the host\'s snapshot, the alias kept', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const id = uuid();
    const tags = new Map([['q1', 3]]);
    const created = await write(s.admin, { [id]: { op: 'create', typeName: 'Child', nodeId: s.team, value: {
      parent: s.parent, label: 'rich', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: created, value: {
      parent: s.parent, label: 'patched', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(tab._heldForTest(id)?.value.label).toBe('patched'));
    // A tab holding the list from the create is answered a patch, as another tab's batch shows.
    const bare = await adminTab(s.star);
    const page = await syncQueries(bare, s.star, [query], created);
    expect(Object.keys(page.resources[id]!).sort()).toEqual(['patch', 'previousValidFrom']);
    expect((page.resources[id] as { previousValidFrom: string }).previousValidFrom).toBe(created);
    const host = await tab.resources.read('Child', id);
    expect(tab._heldForTest(id)).toEqual(host);
    expect(tab._heldForTest(id)!.value.same).toBe(tab._heldForTest(id)!.value.tags);
    bare[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

/** The rows the Star's storage wrote while `run` ran. */
async function rowsWritten(name: string, run: () => Promise<unknown>): Promise<number> {
  const stub = (env as any).STAR.getByName(name);
  await (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) => {
    const sql = c.storage.sql as any;
    sql.__originalExec ??= sql.exec;
    (globalThis as any).__rowsWritten = 0;
    sql.exec = (...args: unknown[]) => {
      const cursor = sql.__originalExec.apply(sql, args);
      const counted = cursor.toArray();
      (globalThis as any).__rowsWritten += cursor.rowsWritten;
      return Object.assign(counted[Symbol.iterator](), { toArray: () => counted, one: () => counted[0], rowsWritten: cursor.rowsWritten, rowsRead: cursor.rowsRead, raw: () => counted.map((r: object) => Object.values(r)) });
    };
  });
  try {
    await run();
    return (globalThis as any).__rowsWritten as number;
  } finally {
    await (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) => {
      (c.storage.sql as any).exec = (c.storage.sql as any).__originalExec;
    });
  }
}

describe('what a commit writes and what a subscribe answers', () => {
  // MUTATION: write a row for each query a commit touches, and a commit to the live queries'
  // node costs more than one at a quiet node.
  it('a commit touching live queries writes as many rows as one touching none, for a create and for an update', async () => {
    const s = await star();
    const quiet = uuid();
    await s.admin.orgTree.ensureNode(quiet, ROOT_NODE_ID, 'quiet', 'Quiet');
    const createAt = async (nodeId: string) => { const id = uuid(); return { id, at: await write(s.admin, { [id]: child(s.parent, nodeId) }) }; };
    const update = (id: string, at: string) => write(s.admin, { [id]: { op: 'update', ifUnchangedSince: at, value: { parent: s.parent, label: 'u' } } });
    const seedQuiet = await createAt(quiet);
    const seedTeam = await createAt(s.team);
    const baseCreate = await rowsWritten(s.star, () => createAt(quiet));
    const baseUpdate = await rowsWritten(s.star, () => update(seedQuiet.id, seedQuiet.at));
    // `idx_Snapshots_written` costs one row per row a commit writes, and none per row it closes:
    // measured with the index dropped, which also gives the baseline from before it.
    const stub = (env as any).STAR.getByName(s.star);
    const index = (sql: string) => (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) => { c.storage.sql.exec(sql); });
    const seedAgain = await createAt(quiet);
    await index('DROP INDEX idx_Snapshots_written');
    let unindexedCreate: number;
    try {
      unindexedCreate = await rowsWritten(s.star, () => createAt(quiet));
      expect(await rowsWritten(s.star, () => update(seedAgain.id, seedAgain.at))).toBe(baseUpdate - 1);
    } finally {
      await index('CREATE INDEX IF NOT EXISTS idx_Snapshots_written ON Snapshots(typeName, validFrom)');
    }
    expect(baseCreate).toBe(unindexedCreate + 1);

    // One query from two tabs and a second query, each touched by every write below. A commit
    // sends their tabs its moment and records nothing of it.
    const [one, two] = [await adminTab(s.star), await adminTab(s.star)];
    using q1 = one.resources.subscribeCurrent(s.at(s.team)); await q1.ready;
    using q1again = two.resources.subscribeCurrent(s.at(s.team)); await q1again.ready;
    using q2 = one.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'c' } }); await q2.ready;
    const sent = one.pushes.length;
    expect(await rowsWritten(s.star, () => createAt(s.team)), 'a create touching live queries must write what one at a quiet node writes').toBe(baseCreate);
    expect(await rowsWritten(s.star, () => update(seedTeam.id, seedTeam.at)), 'an update touching live queries must write what one at a quiet node writes').toBe(baseUpdate);
    // Fixture guard: the commits did touch the queries.
    await vi.waitFor(() => expect(one.pushes.length - sent).toBe(2));
    one[Symbol.dispose](); two[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: resolve `ready` on a denied subscribe, and it resolves.
  it('a subscribe past the cap, one naming a stale version and one denied the node each reject `ready`', async () => {
    const s = await star();
    const { client: denied } = await member(s, s.team);
    await s.admin.orgTree.revokePermission(s.team, (denied.claims as { sub: string }).sub);
    using refused = denied.resources.subscribeCurrent(s.at(s.team));
    await expect(refused.ready).rejects.toMatchObject({ name: 'PermissionDeniedError', nodeId: s.team });

    const stale = (await adminClientAt(NebulaClientTest, new Browser(), s.star, s.star, adminOf.get(s.star)!, 'v0')).client;
    using old = stale.resources.subscribeCurrent(s.at(s.team));
    await expect(old.ready).rejects.toMatchObject({ name: 'OntologyStaleError' });

    const tab = await adminTab(s.star);
    const held: Array<{ [Symbol.dispose](): void }> = [];
    for (let i = 0; i < 200; i++) {
      const q = tab.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } });
      held.push(q);
    }
    await Promise.all(held.map((q) => (q as unknown as { ready: Promise<void> }).ready));
    const past = tab.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'one too many' } });
    // The message api-reference § client.resources.subscribeCurrent quotes, with `Child` for `Deal`.
    await expect(past.ready).rejects.toThrow('Child already has 200 different live queries at this node, which is the most a type may have at one node. Filter one of them further in the page');
    for (const q of held) q[Symbol.dispose]();
    denied[Symbol.dispose](); stale[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

/** What `run` read from the Star's `Snapshots` rows, counted on every statement that names the table. */
async function snapshotRowsRead(name: string, run: () => Promise<unknown>): Promise<number> {
  const stub = (env as any).STAR.getByName(name);
  await (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) => {
    const sql = c.storage.sql as any;
    sql.__originalExec ??= sql.exec;
    (globalThis as any).__snapshotRowsRead = 0;
    sql.exec = (query: string, ...params: unknown[]) => {
      const cursor = sql.__originalExec.call(sql, query, ...params);
      const rows = cursor.toArray();
      if (/\bSnapshots\b/.test(query)) (globalThis as any).__snapshotRowsRead += cursor.rowsRead;
      return Object.assign(rows[Symbol.iterator](), { toArray: () => rows, one: () => rows[0], rowsWritten: cursor.rowsWritten, rowsRead: cursor.rowsRead, raw: () => rows.map((r: object) => Object.values(r)) });
    };
  });
  try {
    await run();
    return (globalThis as any).__snapshotRowsRead as number;
  } finally {
    await (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) => {
      (c.storage.sql as any).exec = (c.storage.sql as any).__originalExec;
    });
  }
}

/** One call of a batch, as `client` makes it, answered by the Star. */
const syncCall = (client: NebulaClientTest, name: string, request: SyncRequest, version = VERSION): Promise<SyncPage> =>
  client.lmz.callAsync('STAR', name, client.ctn<StarTest>().resources.sync(version, request)) as Promise<SyncPage>;

/** A batch's first page naming `queries`, each in the form its subscription stored, from `moment`. */
const syncQueries = (client: NebulaClientTest, name: string, queries: QueryDescriptor[], moment?: string, version = VERSION) =>
  syncCall(client, name, { ...(moment ? { moment } : {}), subscriptions: queries.map((q) => ({ query: storedFormOf('current', q) })) }, version);

describe('a tab that missed writes catches up from the moment it holds', () => {
  // MUTATION: answer every held list `readWhole`, and the tab reads again from the start.
  it('a message dropped before delivery is followed by the next message\'s batch, which ends where a tab that missed nothing is', async () => {
    const s = await star();
    const [tab, steady] = [await adminTab(s.star), await adminTab(s.star)];
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    using kept = steady.resources.subscribeCurrent(query); await kept.ready;
    const answered = syncAnswers(tab, hashOf(query)).length;
    tab.dropPushes = 1;
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'one') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'two') });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    expect([...list.resourceIds!].sort()).toEqual([...kept.resourceIds!].sort());
    for (const id of kept.resourceIds!) expect(tab._heldForTest(id)).toEqual(steady._heldForTest(id));
    // The dropped message started nothing, and the next one's batch patched the list.
    expect(syncAnswers(tab, hashOf(query)).slice(answered)).toEqual(['patched']);
    tab[Symbol.dispose](); steady[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: skip the `read` check, and the revoked tab is patched.
  it('a tab revoked while away is answered a denial in its batch and drops its result', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    expect(list.resourceIds).toHaveLength(1);
    tab.dropPushes = 1;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0)); // the denial was sent, and dropped
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    tab._batchForTest();
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
    expect(list.resourceIds).toBeUndefined();
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('denied');
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: scan before checking `read`, and the all-denied request reads rows.
  it('a request whose queries are all denied reads no row of `Snapshots`', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    const moment = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await s.admin.orgTree.revokePermission(s.team, sub);
    let page: SyncPage | undefined;
    const rows = await snapshotRowsRead(s.star, async () => { page = await syncQueries(tab, s.star, [query], moment); });
    expect(page!.queries[hashOf(query)]).toEqual({ deniedNodes: [s.team] });
    expect(rows).toBe(0);
    // Positive control: the same request granted reads rows.
    await s.admin.orgTree.setPermission(s.team, sub, 'read');
    expect(await snapshotRowsRead(s.star, () => syncQueries(tab, s.star, [query], moment))).toBeGreaterThan(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: answer from a moment before the host's oldest, or from none, and the tab is patched
  // over a result it never held.
  it('a moment earlier than the host\'s oldest, and none, are told to read again, and an old version is refused as stale', async () => {
    const s = await star();
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    const other: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': s.parent } };
    const page = await syncQueries(s.admin, s.star, [query]);
    expect((page.queries[hashOf(query)] as { readWhole?: true }).readWhole).toBe(true);
    const old = await syncQueries(s.admin, s.star, [other], '2000-01-01T00:00:00.000Z');
    expect((old.queries[hashOf(other)] as { readWhole?: true }).readWhole).toBe(true);
    await expect(syncQueries(s.admin, s.star, [query], page.endMoment, 'v0')).rejects.toMatchObject({ name: 'OntologyStaleError' });
    s.admin[Symbol.dispose]();
  });

  // A lane test: the wipe is `deleteAll()` and an abort on the Star's own storage, the shape a Star
  // deleted and claimed again under its name leaves, and no product path a test drives leaves it
  // on demand. MUTATION: drop the oldest-moment check, and the tab keeps the id the host lost.
  it('a tab whose host was wiped and restarted reads its list again, holding no id from before', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const before = uuid();
    await write(s.admin, { [before]: child(s.parent, s.team, 'before') });
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    expect(list.resourceIds).toEqual([before]);
    tab.disconnect();
    await vi.waitFor(() => expect(tab.connectionState).toBe('disconnected'));
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), async (_i: unknown, ctx: DurableObjectState) => {
      await ctx.storage.deleteAll();
      await new Promise((r) => setTimeout(r, 0));
      ctx.abort('a wipe, in a test');
    }).catch(() => { /* the abort rejects the call that made it */ });
    s.admin.callStarInstallOntology(s.star, { version: VERSION, types: TYPES });
    await vi.waitFor(() => expect(s.admin.callCompleted).toBe(true));
    await s.admin.orgTree.ensureNode(s.team, ROOT_NODE_ID, 'team', 'Team');
    await write(s.admin, { [s.parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    const after = uuid();
    await write(s.admin, { [after]: child(s.parent, s.team, 'after') });
    tab.connect();
    await vi.waitFor(() => expect(list.resourceIds).toEqual([after]));
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('readWhole');
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 30_000);

  // The tab holds the version before both writes, so its batch patches from there and reads nothing
  // whole. MUTATION: answer every held list `readWhole`.
  it('a tab\'s own write and another\'s after it, both missed, are brought by its batch to the host\'s snapshot', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const id = uuid();
    const created = await write(s.admin, { [id]: child(s.parent, s.team, 'r') });
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    tab.dropPushes = 2;
    const own = await tab.resources.transaction({ [id]: { op: 'update', typeName: 'Child', ifUnchangedSince: created, value: { parent: s.parent, label: 'r', at: new Date('2026-11-25T00:00:00.000Z') } } } as never);
    expect(own.kind).toBe('committed');
    const ownAt = (own as { validFrom?: string; results?: Record<string, { validFrom: string }> }).results?.[id]?.validFrom
      ?? (await s.admin.resources.read('Child', id))!.meta.validFrom;
    await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: ownAt, value: { parent: s.parent, label: 'r' } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const answered = syncAnswers(tab, hashOf(query)).length;
    tab._batchForTest();
    const host = await s.admin.resources.read('Child', id);
    await vi.waitFor(() => expect(tab._heldForTest(id)).toEqual(host));
    expect('at' in (tab._heldForTest(id)!.value as object)).toBe(false);
    expect(syncAnswers(tab, hashOf(query)).slice(answered)).toEqual(['patched']);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The host lost the tab's row, as a reaper leaves it, and another tab filled the cap since, so
  // the batch that writes the row again is refused.
  // MUTATION: only log the refusal at `warn`, through `debug`, and the page's console hears nothing.
  it('a ready list whose batch is refused says so in the page\'s console, naming the type, the node and the reason', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeCurrent(s.at(s.team)); await list.ready;
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, addressOfClient(tab));
    });
    const other = await adminTab(s.star);
    const held = Array.from({ length: 200 }, (_, i) =>
      other.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } }));
    await Promise.all(held.map((q) => q.ready));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    tab._batchForTest();
    await vi.waitFor(() => expect(syncAnswers(tab, hashOf(s.at(s.team))).at(-1)).toBe('refused'));
    await vi.waitFor(() => expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([
      `A live query of Child under the node ${s.team} was refused by its host and no longer updates: `
        + 'Child already has 200 different live queries at this node, which is the most a type may have at one node. Filter one of them further in the page',
    ]));
    for (const q of held) q[Symbol.dispose]();
    other[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);

  // MUTATIONS: apply a list let go during its batch at the step, and the tab holds the root's
  // child; name a let-go list in the next batch, and its row stays.
  it('a list let go during its batch is passed over at the step, and the next batch drops its row', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const atRoot = uuid();
    await write(s.admin, { [atRoot]: child(s.parent, ROOT_NODE_ID) });
    using list = tab.resources.subscribeCurrent(s.at(s.team)); await list.ready;
    const answered = syncAnswers(tab, hashOf(s.at(s.team))).length;
    const held = holdCalls(tab, 1)(1);
    const gone = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
    await held.reached;
    gone[Symbol.dispose]();
    held.release();
    // The held batch names both lists, and the one the drop owes names the team's alone.
    await vi.waitFor(() => expect(syncAnswers(tab, hashOf(s.at(s.team))).slice(answered)).toHaveLength(2));
    expect(syncAnswers(tab, hashOf(s.at(ROOT_NODE_ID)))).toEqual(['readWhole']);
    expect(await rowsOf(s.star, addressOfClient(tab), 'query')).toBe(1);
    expect(tab._heldForTest(atRoot)).toBeUndefined();
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  it('the non-JSON resource is brought by a batch and deep-equals the host\'s snapshot, the alias kept', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    tab.dropPushes = 1;
    const id = uuid();
    const tags = new Map([['q1', 3]]);
    await write(s.admin, { [id]: { op: 'create', typeName: 'Child', nodeId: s.team, value: {
      parent: s.parent, label: 'rich', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._batchForTest();
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('patched');
    const host = await tab.resources.read('Child', id);
    expect(tab._heldForTest(id)).toEqual(host);
    expect(tab._heldForTest(id)!.value.same).toBe(tab._heldForTest(id)!.value.tags);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('what a batch writes', () => {
  // The batch is sent from a tab holding nothing, since a first page drops each row its tab holds
  // and does not name, and the tab holding the 200 would lose 198 of them.
  // MUTATION: skip the cap for a row a batch writes, and the 201st registers.
  it('a query whose absent row would pass the cap is refused alone, and the batch\'s other query is answered', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const held: Array<{ [Symbol.dispose](): void; ready: Promise<void> }> = [];
    for (let i = 0; i < 200; i++) held.push(tab.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } }) as never);
    await Promise.all(held.map((q) => q.ready));
    const moment = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    const past: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'one too many' } };
    const standing: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'l0' } };
    const bare = await adminTab(s.star);
    const page = await syncQueries(bare, s.star, [past, standing], moment);
    expect(String((page.queries[hashOf(past)] as { refused?: Error } | undefined)?.refused?.message), 'the query past the cap must be refused').toMatch(/already has 200 different live queries at this node/);
    expect(page.queries[hashOf(standing)]).toBeUndefined();
    expect(syncAnswers(bare, hashOf(standing))).toEqual(['patched']);
    expect(await rowsOf(s.star, addressOfClient(bare), 'query')).toBe(1);
    expect(await rowsOf(s.star, addressOfClient(tab), 'query')).toBe(200);
    for (const q of held) q[Symbol.dispose]();
    bare[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

/** Rows the Star holds for `resourceId` at the client's address. */
async function resourceRows(name: string, clientAddress: string, resourceId: string): Promise<number> {
  return (runInDurableObject as any)((env as any).STAR.getByName(name), (_i: unknown, c: DurableObjectState) =>
    c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? AND kind = 'resource' AND topic = ?`,
      clientAddress, resourceId).toArray()[0].n as number);
}

/** The batch pages from `tab` the Star took in that name `resourceId` by id. */
const batchesNaming = (tab: NebulaClientTest, resourceId: string) => entries.filter((e) =>
  e.namespace === 'nebula.Resources.sync' && e.message === 'arrived' && e.data?.clientAddress === addressOfClient(tab)
  && (e.data?.resources as string[] | undefined)?.includes(resourceId)).length;

describe('a batch names each resource the tab holds by id', () => {
  // These send batches no page of ours builds on demand, from a moment the host no longer holds or
  // naming a resource to be read once with nothing refused, and read the `Subscriptions` rows they
  // leave. Each comes from a tab holding nothing, as a first page.
  // MUTATION: answer every resource whole, and the first answer is no patch. Second: patch from a
  // version to a tombstone, and the deleted resource is answered a patch.
  it('a resource is answered a patch from the tab\'s moment, nothing when it is unchanged since, whole from a moment the host does not hold, and its tombstone once deleted', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const id = uuid();
    const v1 = await write(s.admin, { [id]: child(s.parent, s.team, 'one') });
    const v2 = await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: v1, value: { parent: s.parent, label: 'two' } } });
    const byId = (moment?: string) => syncCall(tab, s.star, { ...(moment ? { moment } : {}), subscriptions: [{ resourceId: id }] });
    const patched = (await byId(v1)).resources[id];
    expect(patched && 'patch' in patched ? patched.previousValidFrom : patched, 'the first answer must be a patch from the tab\'s moment').toBe(v1);
    expect((patched as { patch: unknown[] }).patch.length).toBeGreaterThan(0);
    expect((await byId(v2)).resources).toEqual({});
    const whole = (await byId('2000-01-01T00:00:00.000Z')).resources[id];
    expect(whole && 'snapshot' in whole ? whole.snapshot?.meta.validFrom : whole).toBe(v2);
    const v3 = await write(s.admin, { [id]: { op: 'delete', ifUnchangedSince: v2 } });
    const tombstone = (await byId(v2)).resources[id];
    expect(tombstone && 'snapshot' in tombstone ? [tombstone.snapshot?.meta.validFrom, tombstone.snapshot?.meta.deleted] : tombstone, 'a deleted resource must be answered its tombstone').toEqual([v3, true]);
    expect(await resourceRows(s.star, addressOfClient(tab), id)).toBe(1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep the row of a resource whose node the caller no longer reads.
  it('a resource whose node the caller no longer reads is answered its node in `deniedNodes`, and the host drops its row', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const id = uuid();
    const v1 = await write(s.admin, { [id]: child(s.parent, s.team) });
    using held = tab.resources.subscribe('Child', id); await held.snapshot;
    const address = addressOfClient(tab);
    expect(await resourceRows(s.star, address, id)).toBe(1);
    // A revoke sends a message only to a query's rows, so the tab's own Client sends no batch to
    // race this one, and the next batch finds the caller shut out.
    await s.admin.orgTree.revokePermission(s.team, sub);
    expect(await resourceRows(s.star, address, id)).toBe(1);
    const page = await syncCall(tab, s.star, { moment: v1, subscriptions: [{ resourceId: id }] });
    expect(page.resources[id]).toEqual({ deniedNodes: [s.team] });
    expect(await resourceRows(s.star, address, id), 'the host must drop the denied resource\'s row').toBe(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // Two values of about 700 kB under a budget of 1 MB, so the first page carries the first of them
  // and the second page is held while the caller's `read` is removed. The answer is read from the
  // subscribes the batch settles, before any later batch could deny what the step applied.
  // MUTATION: check an id only on the page that reads its value, and the first page's value reaches
  // the tab.
  it('a grant removed between the pages is honored on the next page, for a resource an earlier page already sent', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const ids = [uuid(), uuid()].sort();
    for (const id of ids) await write(s.admin, { [id]: child(s.parent, s.team, big(700_000)) });
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.kv.put(KV_SYNC_PAGE, { bytes: 1_000_000 });
    });
    const held = holdSecondPage(tab);
    using first = tab.resources.subscribe('Child', ids[0]!);
    using second = tab.resources.subscribe('Child', ids[1]!);
    // Fixture guard: a second page is asked for, so the first stopped after the first value.
    await held.reached;
    await s.admin.orgTree.revokePermission(s.team, sub);
    held.release();
    const outcome = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect(await Promise.all([outcome(first.snapshot), outcome(second.snapshot)]), 'a resource an earlier page sent must be denied on the next')
      .toEqual([['PermissionDeniedError', s.team], ['PermissionDeniedError', s.team]]);
    const address = addressOfClient(tab);
    expect([await resourceRows(s.star, address, ids[0]!), await resourceRows(s.star, address, ids[1]!)]).toEqual([0, 0]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: write the row for a read-once resource. Second: patch a read-once resource from the
  // tab's moment, and it is answered no snapshot.
  it('a resource marked to be read once is answered whole and writes no row, and a held resource\'s absent row is written', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const [once, held] = [uuid(), uuid()];
    const v1 = await write(s.admin, { [once]: child(s.parent, s.team, 'once'), [held]: child(s.parent, s.team, 'held') });
    const v2 = await write(s.admin, { [once]: { op: 'update', ifUnchangedSince: v1, value: { parent: s.parent, label: 'once more' } } });
    const page = await syncCall(tab, s.star, { moment: v1, subscriptions: [{ resourceId: once, readOnce: true }, { resourceId: held }] });
    const read = page.resources[once];
    expect(read && 'snapshot' in read ? read.snapshot?.meta.validFrom : read, 'a read-once resource must be answered whole').toBe(v2);
    expect(page.resources[held]).toBeUndefined();
    const address = addressOfClient(tab);
    expect([await resourceRows(s.star, address, once), await resourceRows(s.star, address, held)], 'a read-once resource must write no row, and a held one its row').toEqual([0, 1]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // `lost` is an id the host holds nothing of, the shape a host wiped since leaves.
  // MUTATION: write a row only for a resource the host holds a snapshot of, and neither leaves one.
  it('a resource the host holds nothing of is answered null, from no moment and from one it does not hold, and leaves a row, so its create sends the tab its moment', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const [fresh, lost] = [uuid(), uuid()];
    expect((await syncCall(tab, s.star, { subscriptions: [{ resourceId: fresh }] })).resources).toEqual({ [fresh]: { snapshot: null } });
    const page = await syncCall(tab, s.star, { moment: '2000-01-01T00:00:00.000Z', subscriptions: [{ resourceId: fresh }, { resourceId: lost }] });
    expect(page.resources).toEqual({ [fresh]: { snapshot: null }, [lost]: { snapshot: null } });
    const address = addressOfClient(tab);
    expect([await resourceRows(s.star, address, fresh), await resourceRows(s.star, address, lost)], 'each resource named must leave a row').toEqual([1, 1]);
    const from = tab.pushes.length;
    const made = await write(s.admin, { [fresh]: child(s.parent, s.team, 'made') });
    await vi.waitFor(() => expect(after(tab, from)).toEqual([{ moment: made }]));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // A page's batch carries its version at its own mesh node, so no page of ours sends one with none
  // naming an app's resource on demand. The tab holds the id from a subscribe under a platform
  // type's name made while nothing held it, which a call with no version may make, and the id is
  // then created as a Child, whose message starts the batch that names it.
  // MUTATIONS: gate a resource by id on the type its subscribe named, and the resource arrives;
  // only log the refusal, and the next batch names the id again.
  it('a batch with no ontology version that names an app type\'s resource by id is refused in that subscription\'s answer and writes nothing, and the subscription ends', async () => {
    const s = await star();
    const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), s.star, s.star, adminOf.get(s.star)!, '');
    await tab.holdTree();
    const id = uuid();
    using held = tab.resources.subscribe('_About', id);
    expect(await held.snapshot).toBeNull();
    await write(s.admin, { [id]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(held.readError?.name).toBe('InvalidArgumentError'));
    expect(tab._heldForTest(id)).toBeUndefined();
    expect(batchesNaming(tab, id)).toBeGreaterThan(0);

    // From a client holding nothing, since a first page drops every row of its caller it does not name.
    const { client: bare } = await adminClientAt(NebulaClientTest, new Browser(), s.star, s.star, adminOf.get(s.star)!, '');
    let page: SyncPage | undefined;
    expect(await rowsWritten(s.star, async () => { page = await syncCall(bare, s.star, { subscriptions: [{ resourceId: id }] }, ''); })).toBe(0);
    const answer = page!.resources[id];
    expect(answer && 'refused' in answer ? answer.refused.name : answer).toBe('InvalidArgumentError');
    expect((answer as { refused: Error }).refused.message).toMatch(/carries no ontology version reaches only the platform's types, and 'Child' is not one/);

    // A tree change starts the tab's next batch, which no longer names the id.
    const named = batchesNaming(tab, id);
    const node = uuid();
    await s.admin.orgTree.ensureNode(node, ROOT_NODE_ID, `n-${uuid().slice(0, 8)}`, 'Seen');
    await vi.waitFor(() => expect(tab.tree?.[node]).toBeDefined());
    expect(batchesNaming(tab, id)).toBe(named);
    bare[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

// An edge change is a write of the child's node, with a moment, so it patches the lists it moves.
describe('an edge change', () => {
  // A co-owner's list: the node sits under `team` and under `mine`, and the query reads at `mine`.
  // MUTATION: walk only a node's first parent in `nodesAtOrAbove`, and the write beneath `shared`
  // never reaches the query at its second parent.
  it('a write beneath a node with two parents is pushed to a live query at the second', async () => {
    const s = await star();
    const [mine, shared] = [uuid(), uuid()];
    await s.admin.orgTree.ensureNode(mine, ROOT_NODE_ID, 'mine', 'Mine');
    await s.admin.orgTree.ensureNode(shared, s.team, 'shared', 'Shared');
    await s.admin.orgTree.addEdge(mine, shared);
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeCurrent(s.at(mine));
    await list.ready;
    expect(list.resourceIds).toEqual([]);
    const seen = tab.pushes.length;
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, shared) });
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    expect(after(tab, seen)).toHaveLength(1);
  });

  // MUTATION: send a tree change no message for the lists whose subtree it altered, and the Child
  // nobody wrote waits for a reload; skip the filter on what enters, and the stray Child joins it.
  it('patches the result when a second parent is added beneath a live query\'s node, and again when it is removed', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, elsewhere) });
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeCurrent(s.at(s.team));
    await list.ready;
    expect(list.resourceIds).toEqual([]);
    await strayChild(s, elsewhere);
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    await s.admin.orgTree.removeEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toEqual([]));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // A change to the tree's shape sends its moment to each query's row above or below the node, and
  // the batch it starts decides what moved. A second path to a node already under the query's node
  // moved nothing, so that batch reads no row in its moved part.
  // MUTATION: count a node as entering whether or not it was already under the query's node, and
  // the batch reads the Child at it.
  it('a second path to a node already under the query\'s node moves nothing in the batch it starts', async () => {
    const s = await star();
    const [kid, mid] = [uuid(), uuid()];
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    await s.admin.orgTree.ensureNode(mid, s.team, 'mid', 'Mid');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, kid) });
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeCurrent(s.at(s.team));
    await list.ready;
    const [seen, batches] = [tab.pushes.length, batchesOf(tab)];
    await s.admin.orgTree.addEdge(mid, kid);
    await vi.waitFor(() => expect(after(tab, seen), 'the edge must send the query above it the edge\'s moment').toHaveLength(1));
    await vi.waitFor(() => expect(batchesOf(tab)).toBeGreaterThan(batches));
    const parts = syncLines(tab).at(-1)!.data!.parts as Record<string, number>;
    expect(parts.moved ?? 0, 'a second path must read no row in the batch\'s moved part').toBe(0);
    expect(list.resourceIds).toEqual([id]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: leave a deleted node's resources out of the batch's moved part, and the list above
  // keeps them; admit a query at a deleted node, and the admin's list there is not ended.
  it('a delete takes a node\'s resources out of a list above it and denies a list at it, an admin\'s included, and the undelete brings them back', async () => {
    const s = await star();
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, kid) });
    await strayChild(s, kid);
    const tab = await adminTab(s.star);
    using above = tab.resources.subscribeCurrent(s.at(s.team));
    using atNode = tab.resources.subscribeCurrent(s.at(kid));
    await Promise.all([above.ready, atNode.ready]);
    expect([above.resourceIds, atNode.resourceIds]).toEqual([[id], [id]]);
    const seen = tab.pushes.length;
    await s.admin.orgTree.deleteNode(kid);
    await vi.waitFor(() => expect(above.resourceIds).toEqual([]));
    await vi.waitFor(() => expect(endedAt(atNode)).toBe(kid));
    expect(after(tab, seen)).toHaveLength(1);
    await s.admin.orgTree.undeleteNode(kid);
    await vi.waitFor(() => expect(above.resourceIds).toEqual([id]));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The member reads `below` through a grant at `team`, by way of `kid`. Deleting `kid` leaves
  // `below` with no path up, and nothing is written afterwards.
  // MUTATION: find the lists below a deleted node in the tree as it now stands, which no longer
  // holds the node, and a list beneath it is sent nothing.
  it('a delete denies a member\'s list at a node beneath the deleted one, at the delete', async () => {
    const s = await star();
    const [kid, below] = [uuid(), uuid()];
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    await s.admin.orgTree.ensureNode(below, kid, 'below', 'Below');
    await write(s.admin, { [uuid()]: child(s.parent, below) });
    const { client: tab } = await member(s, s.team);
    const query = s.at(below);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    expect(list.resourceIds).toHaveLength(1);
    const seen = tab.pushes.length;
    await s.admin.orgTree.deleteNode(kid);
    await vi.waitFor(() => expect(endedAt(list)).toBe(below));
    expect(Object.keys(after(tab, seen)[0]!)).toEqual(['moment']);
    expect(syncAnswers(tab, hashOf(query)).at(-1)).toBe('denied');
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // Two thousand small Children sit at a node that an edge then brings under the list's node.
  // MUTATION: read a list whole once the resources moved into it pass a page.
  it('a subtree of 2,000 resources entering arrives through the batch its message starts, never read whole, and the tab ends holding them all', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    for (let batch = 0; batch < 4; batch++) {
      await write(s.admin, Object.fromEntries(Array.from({ length: 500 }, () => [uuid(), child(s.parent, elsewhere, big(100))])));
    }
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const answered = syncAnswers(tab, hashOf(query)).length;
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2000), { timeout: 30_000 });
    const answers = syncAnswers(tab, hashOf(query)).slice(answered);
    expect([answers.length > 0, [...new Set(answers)]]).toEqual([true, ['patched']]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a batch reads through the tree at both moments', () => {
  /** A batch's first page for `query` from `moment`, asked on the wire as `client`. */
  const syncFrom = async (s: Awaited<ReturnType<typeof star>>, client: NebulaClientTest, query: QueryDescriptor, moment: string) => {
    const page = await syncQueries(client, s.star, [query], moment);
    return { page, entry: page.queries[hashOf(query)] as Exclude<SyncQueryEntry, { deniedNodes: string[] } | { refused: Error }> | undefined };
  };

  /** A Star with `kid` under `team` holding one Child, and the moment after it was written. */
  async function withKid() {
    const s = await star();
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, kid) });
    const moment = (await strayChild(s, kid), await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) }));
    return { s, kid, id, moment, query: s.at(s.team) };
  }

  // MUTATION: read a batch through the tree at the end moment alone, and nothing is sent for a
  // Child nobody wrote: neither the edge removed nor the node deleted takes it out of the tab's list.
  it.each(['an edge removed', 'a node deleted'])('%s in the gap takes out what sat beneath it', async (what) => {
    const { s, kid, id, moment, query } = await withKid();
    if (what === 'an edge removed') await s.admin.orgTree.removeEdge(s.team, kid);
    else await s.admin.orgTree.deleteNode(kid);
    const { page, entry } = await syncFrom(s, s.admin, query, moment);
    expect([entry, page.resources]).toEqual([{ left: [id] }, {}]);
    s.admin[Symbol.dispose]();
  });

  it('a node created in the gap with a resource brings the resource whole', async () => {
    const s = await star();
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, kid, 'new') });
    const { page, entry } = await syncFrom(s, s.admin, s.at(s.team), moment);
    expect(entry).toEqual({ entered: [id] });
    expect((page.resources[id] as { snapshot: Snapshot }).snapshot.value.label).toBe('new');
    s.admin[Symbol.dispose]();
  });

  // The tab's moment falls while the node is deleted, when the tree held no such node.
  // MUTATION: treat a node with no row at the earlier moment as it is today, and the undelete
  // brings nothing back.
  it('a node undeleted in the gap brings back what sat at it, though nothing wrote it', async () => {
    const { s, kid, id, query } = await withKid();
    await s.admin.orgTree.deleteNode(kid);
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    await s.admin.orgTree.undeleteNode(kid);
    const { page, entry } = await syncFrom(s, s.admin, query, moment);
    expect(entry).toEqual({ entered: [id] });
    expect((page.resources[id] as { snapshot: Snapshot }).snapshot.meta.nodeId).toBe(kid);
    s.admin[Symbol.dispose]();
  });

  // MUTATION: compare each tree change in the gap rather than the tree at its two ends, and a
  // change undone inside the gap is sent.
  it.each(['a delete and its undelete', 'an edge added and removed'])('%s, both in the gap, send nothing', async (what) => {
    const { s, kid, moment, query } = await withKid();
    if (what === 'a delete and its undelete') {
      await s.admin.orgTree.deleteNode(kid);
      await s.admin.orgTree.undeleteNode(kid);
    } else {
      const elsewhere = uuid();
      await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
      const far = uuid();
      await s.admin.orgTree.ensureNode(far, elsewhere, 'far', 'Far');
      await write(s.admin, { [uuid()]: child(s.parent, far) });
      // The gap begins once the far node and its Child exist, so only the edge moves them.
      const from = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
      await s.admin.orgTree.addEdge(s.team, far);
      await s.admin.orgTree.removeEdge(s.team, far);
      const { page, entry } = await syncFrom(s, s.admin, query, from);
      expect([entry, page.resources]).toEqual([undefined, {}]);
    }
    const { page, entry } = await syncFrom(s, s.admin, query, moment);
    expect([entry, page.resources]).toEqual([undefined, {}]);
    s.admin[Symbol.dispose]();
  });

  // The member's grant at `team` came after `kid` moved out from under it, and what was written at
  // `kid` was written while it sat there, after the tab's moment.
  // MUTATION: place a written resource in the tree at the tab's moment where the end moment
  // belongs, and the member is sent what was written at a node that has left.
  it('a member granted read after a node moved out is sent nothing written at that node, from a moment when it sat there', async () => {
    const s = await star();
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const secret = [uuid(), uuid(), uuid()];
    await write(s.admin, Object.fromEntries(secret.map((id) => [id, child(s.parent, kid, 'secret')])));
    await s.admin.orgTree.removeEdge(s.team, kid);
    const { client: tab } = await member(s, s.team);
    const { page, entry } = await syncFrom(s, tab, s.at(s.team), moment);
    expect([entry, page.resources], 'the member must be sent nothing written at the node that left').toEqual([undefined, {}]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The cursor is built by hand: a read of every Child under `team`, begun when `kid` sat there.
  // MUTATION: read a later page through the tree as it stood alone, and the member is sent the
  // Child at the node that has since left.
  it('a member granted read after a node moved out is sent nothing at that node, from a cursor naming a moment when it sat there', async () => {
    const s = await star();
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const [here, there] = [uuid(), uuid()];
    const moment = await write(s.admin, { [here]: child(s.parent, s.team), [there]: child(s.parent, kid) });
    await s.admin.orgTree.removeEdge(s.team, kid);
    const { client: tab } = await member(s, s.team);
    const every: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: {} };
    const cursor = JSON.stringify({ moment, index: 'idx_Snapshots_node', at: { keys: [''], id: ' ' }, bytes: 0 });
    const page = await tab.lmz.callAsync('STAR', s.star, (tab.ctn<StarTest>() as any).resources.queryCurrent(VERSION, every, cursor)) as { snapshots: Array<{ resourceId: string }> };
    expect(page.snapshots.map((x) => x.resourceId)).toEqual([here]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: place a written resource in the tree at the tab's moment where the end moment belongs,
  // and the one that came under is not sent; place it in the tree at the end moment where the
  // tab's moment belongs, and the one that left is not taken out.
  it.each(['came under', 'left'])('a resource at a node that %s the query\'s node, written after the tab\'s moment, is placed by the tree at each end', async (way) => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, way === 'left' ? s.team : ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const id = uuid();
    const first = await write(s.admin, { [id]: child(s.parent, elsewhere, 'old') });
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    if (way === 'left') await s.admin.orgTree.removeEdge(s.team, elsewhere);
    else await s.admin.orgTree.addEdge(s.team, elsewhere);
    await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: first, value: { parent: s.parent, label: 'new' } } as never });
    const { page, entry } = await syncFrom(s, s.admin, s.at(s.team), moment);
    if (way === 'left') expect([entry, page.resources], 'the resource that left must leave').toEqual([{ left: [id] }, {}]);
    else {
      expect(entry, 'the resource that came under must enter').toEqual({ entered: [id] });
      expect((page.resources[id] as { snapshot: Snapshot }).snapshot.value.label).toBe('new');
    }
    s.admin[Symbol.dispose]();
  });

  // The Child at the node that left has no current row there by the end moment.
  // MUTATION: send no tombstone of a resource that left a held query, and the deleted one's
  // tombstone does not come.
  it.each(['deleted', 'moved away'])('a resource at a node that left the query\'s node, %s after the tab\'s moment, leaves the list', async (how) => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, s.team, 'elsewhere', 'Elsewhere');
    const id = uuid();
    const first = await write(s.admin, { [id]: child(s.parent, elsewhere, 'old') });
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    await s.admin.orgTree.removeEdge(s.team, elsewhere);
    await write(s.admin, { [id]: (how === 'deleted'
      ? { op: 'delete', ifUnchangedSince: first }
      : { op: 'move', ifUnchangedSince: first, nodeId: ROOT_NODE_ID }) as never });
    const { page, entry } = await syncFrom(s, s.admin, s.at(s.team), moment);
    expect(entry).toEqual({ left: [id] });
    if (how === 'deleted') expect((page.resources[id] as { snapshot?: Snapshot } | undefined)?.snapshot?.meta.deleted, 'the deleted resource\'s tombstone must come').toBe(true);
    else expect(page.resources).toEqual({});
    s.admin[Symbol.dispose]();
  });

  // The Child moved, in the gap, from the query's node to a node the gap also brought under it.
  // MUTATION: count a resource as entering where it sits at a node that came under, and it is sent
  // whole where the version the tab holds serves as its patch's base.
  it('a resource moved in the gap to a node that came under the query\'s node is patched from the version the tab holds', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const id = uuid();
    const moment = await write(s.admin, { [id]: child(s.parent, s.team) });
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await write(s.admin, { [id]: { op: 'move', ifUnchangedSince: moment, nodeId: elsewhere } as never });
    const { page, entry } = await syncFrom(s, s.admin, s.at(s.team), moment);
    expect(entry).toBeUndefined();
    expect(Object.keys(page.resources[id]!).sort()).toEqual(['patch', 'previousValidFrom']);
    expect((page.resources[id] as { previousValidFrom: string }).previousValidFrom).toBe(moment);
    s.admin[Symbol.dispose]();
  });

  // MUTATION: refuse a batch's query whose node the tree no longer holds, and the tab's list ends
  // refused where a tab that was there ends denied.
  it('a query at a node deleted in the gap is answered a denial', async () => {
    const { s, kid, moment } = await withKid();
    await s.admin.orgTree.deleteNode(kid);
    expect((await syncFrom(s, s.admin, s.at(kid), moment)).page.queries[hashOf(s.at(kid))]).toEqual({ deniedNodes: [kid] });
    s.admin[Symbol.dispose]();
  });
});

describe('a batch\'s pages', () => {
  const sync = (name: string, tab: NebulaClientTest, request: SyncRequest) => syncCall(tab, name, request);

  // Here rather than on a running stack: the figures are lowered through an option only this app's
  // Star passes, so a page ends on its rows without 50,000 of them written.
  // MUTATION: count only the rows a page sends, and page 2 reads every write it passes over and ends
  // the batch.
  it('a page that reads its limit of rows passing over writes of one resource ends with more to come, and no resource', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = storedFormOf('current', s.at(s.team));
    const id = uuid();
    let at = await write(s.admin, { [id]: child(s.parent, s.team) });
    const { endMoment: moment } = await sync(s.star, tab, { subscriptions: [{ query }] });
    for (let i = 0; i < 12; i++) {
      at = await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: at, value: { parent: s.parent, label: `v${i}` } } });
    }
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.kv.put(KV_SYNC_PAGE, { rows: 4 });
    });
    const first = await sync(s.star, tab, { moment, subscriptions: [{ query }] });
    // Fixture guard: the first write is the page's first unit, which it takes, so page 1 carries
    // the resource's net change and stops at its next write.
    expect([Object.keys(first.resources), first.cursor !== undefined]).toEqual([[id], true]);
    const second = await sync(s.star, tab, { moment, subscriptions: [{ query }], endMoment: first.endMoment, cursor: first.cursor });
    expect([second.resources, second.cursor !== undefined]).toEqual([{}, true]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // Here rather than on a running stack: the budget is lowered through the option only this app's
  // Star passes, so a page ends on its bytes without megabytes written.
  // A page carries what fits its bytes, so the first carries two of the four 300 kB writes.
  // MUTATION: read one type's writes before the next's rather than in the order they were written,
  // and the first page carries both Children.
  it('the written part keeps the order of writes across types, so a page that ends at its budget carries the earliest', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const subscriptions = [
      { query: storedFormOf('current', s.at(s.team)) },
      { query: storedFormOf('current', { typeName: 'Parent', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true }) },
    ];
    const { endMoment: moment } = await sync(s.star, tab, { subscriptions });
    const parent = (name: string) => ({ op: 'create' as const, typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name } });
    const [c1, p2, c3, p4] = [uuid(), uuid(), uuid(), uuid()];
    await write(s.admin, { [c1]: child(s.parent, s.team, `1:${big(300_000)}`) });
    await write(s.admin, { [p2]: parent(`2:${big(300_000)}`) });
    await write(s.admin, { [c3]: child(s.parent, s.team, `3:${big(300_000)}`) });
    await write(s.admin, { [p4]: parent(`4:${big(300_000)}`) });
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.kv.put(KV_SYNC_PAGE, { bytes: 700_000 });
    });
    const first = await sync(s.star, tab, { moment, subscriptions });
    expect([Object.keys(first.resources).sort(), first.cursor !== undefined]).toEqual([[c1, p2].sort(), true]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // Here: `rowsWritten` reads the SQL cursor's count, which no running system shows.
  // MUTATION: write each named row again, and the second batch writes rows.
  it('a batch whose rows are all held writes no row, and one naming a new resource writes its row', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = storedFormOf('current', s.at(s.team));
    const [id, other] = [uuid(), uuid()];
    await write(s.admin, { [id]: child(s.parent, s.team), [other]: child(s.parent, s.team) });
    const subscriptions = [{ query }, { resourceId: id }];
    const { endMoment: moment } = await sync(s.star, tab, { subscriptions });
    expect(await rowsWritten(s.star, () => sync(s.star, tab, { moment, subscriptions }))).toBe(0);
    expect(await rowsWritten(s.star, () => sync(s.star, tab, { moment, subscriptions: [...subscriptions, { resourceId: other }] })))
      .toBeGreaterThan(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});
