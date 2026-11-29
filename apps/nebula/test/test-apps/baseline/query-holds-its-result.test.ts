/**
 * A live query's subscriber holds the whole result, kept current by one message per commit.
 *
 * Every case drives real clients through the real login against a Star, with the plane's real
 * commit path. They run here rather than against a running stack for what each must place or read
 * that a running system does not show on demand: a write landing between two pages of one read,
 * a message dropped or held at a client, a host reset with `ctx.abort()`, a patch made to throw,
 * the plane's `Subscriptions` and `QueryMoments` rows, and the rows a commit writes. The
 * `query-holds-its-result` scenario drives a page's lists, its store and its pane the same way on
 * a running stack.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { ROOT_NODE_ID, canonicalQueryHash, Resources } from '@lumenize/resources';
import type { CatchUpPage, QueryDescriptor, PushMessage, WireOperationDescriptor } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, createSubject, uniqueStar, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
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

/** First reads a client started for `query`, from its own debug line. */
const firstReads = (query: QueryDescriptor) => entries.filter((e) =>
  e.namespace === 'lumenize.nebula-client' && e.message === 'first read' && e.data?.queryHash === canonicalQueryHash(query)).length;

/** Catch-up requests a client sent naming `query`, from its own debug line. */
const catchUps = (query: QueryDescriptor) => entries.filter((e) =>
  e.namespace === 'lumenize.nebula-client' && e.message === 'catch up' && (e.data?.queries as string[] | undefined)?.includes(canonicalQueryHash(query))).length;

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
  await admin.orgTree.createNode(team, ROOT_NODE_ID, 'team', 'Team');
  await write(admin, { [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
  const at = (nodeId: string): QueryDescriptor => ({ typeName: 'Child', nodeId, filter: { 'value.parent': parent } });
  return { star: name, admin, accessToken, parent, team, at };
}

/** Another tab of the Star's admin. Its random source answers 0, so a catch-up a shared cause
 *  sets off goes at once and has gone before a test counts. */
async function adminTab(name: string): Promise<NebulaClientTest> {
  return (await adminClientAt(NebulaClientTest, new Browser(), name, name, adminOf.get(name)!, 'v1', { random: () => 0 })).client;
}

/** A plain member of the Star holding `read` at `nodeId`. */
async function member(s: Awaited<ReturnType<typeof star>>, nodeId: string, email = `m-${uuid().slice(0, 8)}@example.com`) {
  await createSubject(new Browser(), s.star, s.accessToken, email);
  const { client, payload } = await createInvitedClient(NebulaClientTest, new Browser(), s.star, s.star, email, 'v1', { random: () => 0 });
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

const child = (parent: string, nodeId: string, label = 'c') => ({ op: 'create' as const, typeName: 'Child', nodeId, value: { parent, label } });
const big = (bytes: number) => 'x'.repeat(bytes);

/** The messages `client` was sent after `from` of them. */
const after = (client: NebulaClientTest, from: number): PushMessage[] => client.pushes.slice(from);

type HeldCall = { release: () => void; reached: Promise<void> };

/** Hold each call `client` makes after this is armed whose place among them `which` names, until
 *  that call's `release`: after a subscribe, call 2 is a read's second page. */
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

/** Hold the second call `client` makes after this is armed, a read's second page. */
const holdSecondPage = (client: NebulaClientTest): HeldCall => holdCalls(client, 2)(2);

/** Each row a client's address holds on the Star, by kind. */
async function rowsOf(name: string, clientAddress: string, kind: string): Promise<number> {
  return (runInDurableObject as any)((env as any).STAR.getByName(name), (_i: unknown, c: DurableObjectState) =>
    c.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? AND kind = ?', clientAddress, kind).toArray()[0].n as number);
}

describe('a message carries a commit to a tab as one step', () => {
  // MUTATION: strip `resources` with the patches, and the lone resource never arrives in the big
  // message; build the resource entry apart from the query entries, and they arrive in two.
  it('a resource subscribed alone rides the same message whole, and stays whole when the queries are stripped past 256 KiB', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    await tab.resources.subscribe('Parent', s.parent).snapshot;
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    let version = (await s.admin.resources.read('Parent', s.parent))!.meta.validFrom;

    let seen = tab.pushes.length;
    version = await write(s.admin, {
      [s.parent]: { op: 'put', ifValidFromMatches: version, value: { name: 'p2' } }, [uuid()]: child(s.parent, s.team),
    });
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    let message = after(tab, seen)[0]!;
    expect((message.resources[s.parent] as { value: { name: string } }).value.name).toBe('p2');
    expect(Object.keys(message.pushes[canonicalQueryHash(query)]!)).toContain('patch');

    seen = tab.pushes.length;
    await write(s.admin, {
      [s.parent]: { op: 'put', ifValidFromMatches: version, value: { name: 'p3' } }, [uuid()]: child(s.parent, s.team, big(300_000)),
    });
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    message = after(tab, seen)[0]!;
    expect((message.resources[s.parent] as { value: { name: string } }).value.name).toBe('p3');
    expect(Object.keys(message.pushes[canonicalQueryHash(query)]!)).toEqual(['previousMoment']);
    // Told it missed the patch, the list catches up and holds the big child.
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep a row after its denial, and the next commit sends a second one.
  it('a subscriber shut out is sent one denial across several later commits', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    const seen = tab.pushes.length;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(list.deniedNodes).toEqual([s.team]));
    for (let i = 0; i < 3; i++) await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    // The admin's own list hears every commit, the barrier for the member's silence.
    const watcher = await adminTab(s.star);
    using watched = watcher.resources.subscribeQuery(query);
    await watched.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(watched.resourceIds).toHaveLength(4));
    const denials = after(tab, seen).filter((m) => 'deniedNodes' in (m.pushes[canonicalQueryHash(query)] ?? {}));
    expect(denials).toHaveLength(1);
    expect(after(tab, seen).filter((m) => m.pushes[canonicalQueryHash(query)] !== undefined)).toHaveLength(1);
    tab[Symbol.dispose](); watcher[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: group tabs by the queries they hold, and the shut-out tab's message carries A's patch.
  it.each([{ size: 'in the usual form', bytes: 0 }, { size: 'past 256 KiB', bytes: 300_000 }])(
    'a tab shut out of one query\'s node gets its denial and the other query\'s entry, never the first one\'s values, $size',
    async ({ bytes }) => {
      const s = await star();
      const other = uuid();
      await s.admin.orgTree.createNode(other, ROOT_NODE_ID, 'other', 'Other');
      const side = uuid();
      await s.admin.orgTree.createNode(side, ROOT_NODE_ID, 'side', 'Side');
      await s.admin.orgTree.addEdge(side, s.team);
      const { client: tab, sub } = await member(s, side);
      await s.admin.orgTree.setPermission(other, sub, 'read');
      const watcher = await adminTab(s.star);
      const [a, b] = [s.at(s.team), s.at(other)];
      using tabA = tab.resources.subscribeQuery(a); await tabA.ready;
      using tabB = tab.resources.subscribeQuery(b); await tabB.ready;
      using watchA = watcher.resources.subscribeQuery(a); await watchA.ready;
      using watchB = watcher.resources.subscribeQuery(b); await watchB.ready;
      // The member reads `team` only through `side`; cutting the edge sends nothing and leaves its row.
      await s.admin.orgTree.removeEdge(side, s.team);
      const [seenTab, seenWatcher] = [tab.pushes.length, watcher.pushes.length];
      await write(s.admin, { [uuid()]: child(s.parent, s.team, big(bytes)), [uuid()]: child(s.parent, other, big(bytes)) });
      await vi.waitFor(() => expect(after(tab, seenTab)).toHaveLength(1));
      await vi.waitFor(() => expect(after(watcher, seenWatcher)).toHaveLength(1));
      const mine = after(tab, seenTab)[0]!.pushes;
      expect(mine[canonicalQueryHash(a)]).toEqual({ deniedNodes: [s.team] });
      expect(Object.keys(mine[canonicalQueryHash(b)]!)).toEqual(bytes ? ['previousMoment'] : ['previousMoment', 'patch']);
      const theirs = after(watcher, seenWatcher)[0]!.pushes;
      expect(Object.keys(theirs[canonicalQueryHash(a)]!)).toEqual(bytes ? ['previousMoment'] : ['previousMoment', 'patch']);
      tab[Symbol.dispose](); watcher[Symbol.dispose](); s.admin[Symbol.dispose]();
    });
});

describe('a grant or a path changes who is sent a query', () => {
  // MUTATION: call the who-reads check only at a grant change, and the cut edge sends no denial;
  // ask again at no tree change, and the path added fills nothing.
  it('an edge cut sends nothing; the next commit sends the denial and no patch and leaves no row; a path added reaches the tab in the tree, and it subscribes', async () => {
    const s = await star();
    const side = uuid();
    await s.admin.orgTree.createNode(side, ROOT_NODE_ID, 'side', 'Side');
    await s.admin.orgTree.addEdge(side, s.team);
    const { client: tab } = await member(s, side);
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    expect(list.resourceIds).toHaveLength(1);
    const id = addressOfClient(tab);

    const seen = tab.pushes.length;
    await s.admin.orgTree.removeEdge(side, s.team);
    expect(await rowsOf(s.star, id, 'query')).toBe(1);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    expect(after(tab, seen)[0]!.pushes[canonicalQueryHash(query)]).toEqual({ deniedNodes: [s.team] });
    expect(await rowsOf(s.star, id, 'query')).toBe(0);
    await vi.waitFor(() => expect(list.deniedNodes).toEqual([s.team]));
    expect(list.resourceIds).toEqual([]);

    await s.admin.orgTree.addEdge(side, s.team);
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    expect(list.deniedNodes).toEqual([]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: leave the tree to the server's denial alone, and a dropped denial leaves the result.
  it('a denial dropped before delivery leaves the tab holding nothing once the tree change reaches it', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    tab.callStarSubscribeTree(s.star);
    await vi.waitFor(() => expect(tab.orgTreeUpdateCount).toBeGreaterThanOrEqual(1));
    tab.dropPushes = 1;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0)); // the denial was sent, and dropped
    await vi.waitFor(() => expect(list.deniedNodes).toEqual([s.team]));
    expect(list.resourceIds).toEqual([]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a tab in step stays in step', () => {
  // MUTATION: name the host's previous moment as `previousMoment`, rather than the query's last
  // push, and a push looks lost, so the tab catches up.
  it('through commits to the query, to another type and outside its node, and a second subscriber joining, it reads nothing again and catches nothing up', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    const reads = firstReads(query);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await write(s.admin, { [uuid()]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'unrelated' } } });
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const second = await adminTab(s.star);
    using joined = second.resources.subscribeQuery(query);
    await joined.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    await vi.waitFor(() => expect(joined.resourceIds).toHaveLength(2));
    expect(firstReads(query)).toBe(reads + 1); // the second tab's own first read, and no other
    expect(catchUps(query)).toBe(0);
    tab[Symbol.dispose](); second[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // An abort drops the tab's socket in this lane, and its re-subscribe writes the row's moment again,
  // so what outlives the abort is read from storage, and reads are counted after the reconnect's own.
  // MUTATION: keep the last push's moment in a field, and no moment row outlives the abort.
  it('after an abort, the last push\'s moment is still stored, the next push names it and is applied as it is, and a tab shut out before it holds no row and is sent nothing', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const { client: out, sub } = await member(s, s.team);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    using outList = out.resources.subscribeQuery(query);
    await outList.ready;
    const first = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(outList.deniedNodes).toEqual([s.team]));
    const reads = firstReads(query);
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, ctx: DurableObjectState) => {
      ctx.abort('an eviction, in a test');
    }).catch(() => { /* the abort rejects the call that made it */ });
    expect(await rowsOf(s.star, addressOfClient(out), 'query')).toBe(0);
    const stored = await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) =>
      c.storage.sql.exec('SELECT moment FROM QueryMoments WHERE queryHash = ?', canonicalQueryHash(query)).toArray()[0]?.moment);
    expect(stored).toBe(first);
    // The tab comes back on a new socket and catches its list up from the moment it holds.
    const caughtUp = catchUps(query);
    await vi.waitFor(() => expect(catchUps(query)).toBeGreaterThan(caughtUp));
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
    expect(firstReads(query)).toBe(reads);
    const readsBack = firstReads(query);

    const [seenTab, seenOut] = [tab.pushes.length, out.pushes.length];
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    const entry = after(tab, seenTab).map((m) => m.pushes[canonicalQueryHash(query)]).find(Boolean) as { previousMoment: string } | undefined;
    expect(entry?.previousMoment).toBe(first);
    expect(firstReads(query)).toBe(readsBack);
    expect(after(out, seenOut).filter((m) => m.pushes[canonicalQueryHash(query)] !== undefined)).toEqual([]);
    tab[Symbol.dispose](); out[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: build every query's patch in one `try`, and the other tab reads again too.
  it('a patch that throws leaves its query\'s tabs reading again, and every other tab patched', async () => {
    const s = await star();
    const other = uuid();
    await s.admin.orgTree.createNode(other, ROOT_NODE_ID, 'other', 'Other');
    const [a, b] = [s.at(s.team), s.at(other)];
    const tabA = await adminTab(s.star);
    const tabB = await adminTab(s.star);
    using listA = tabA.resources.subscribeQuery(a); await listA.ready;
    using listB = tabB.resources.subscribeQuery(b); await listB.ready;
    const [readsA, readsB] = [firstReads(a), firstReads(b)];
    const [x, y] = [uuid(), uuid()];
    const original = Resources.prototype.patchOf;
    vi.spyOn(Resources.prototype, 'patchOf').mockImplementation(function (this: Resources, changes) {
      if (changes.some((c) => c.resourceId === x)) throw new Error('a patch made to throw, in a test');
      return original.call(this, changes);
    });
    const seenB = tabB.pushes.length;
    await write(s.admin, { [x]: child(s.parent, s.team), [y]: child(s.parent, other) });
    await vi.waitFor(() => expect(listA.resourceIds).toEqual([x]));
    await vi.waitFor(() => expect(listB.resourceIds).toEqual([y]));
    expect(firstReads(a)).toBe(readsA + 1);
    expect(firstReads(b)).toBe(readsB);
    expect(Object.keys(after(tabB, seenB)[0]!.pushes[canonicalQueryHash(b)]!)).toContain('patch');
    tabA[Symbol.dispose](); tabB[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The send is made to throw from inside the Star, since no product path makes a broadcast throw
  // on demand: a target it cannot route does, and the host-stamped address keeps those out.
  // MUTATION: write the moments after the send, and the throw skips them, so the next push names
  // the moment the tab holds and it is patched in step with the change it never received.
  it('a send that throws leaves the moment written, so the next push has the tab catch up', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    const reads = firstReads(query);
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (star: { lmz: { broadcast: (...args: unknown[]) => void } }) => {
      const original = star.lmz.broadcast;
      star.lmz.broadcast = () => { star.lmz.broadcast = original; throw new Error('a send made to throw, in a test'); };
    });
    const [lost, next] = [uuid(), uuid()];
    // The commit lands and its fan-out throws, which the plane logs, and the tab is sent nothing.
    s.admin.callStarTransaction(s.star, VERSION, { [lost]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(s.admin.callCompleted).toBe(true));
    await vi.waitFor(() => expect(entries.some((e) => e.message === 'handler threw'
      && String((e.data as { error?: Error } | undefined)?.error?.message).includes('a send made to throw'))).toBe(true));
    await write(s.admin, { [next]: child(s.parent, s.team) });
    await vi.waitFor(() => expect([...list.resourceIds].sort()).toEqual([lost, next].sort()));
    expect(firstReads(query)).toBe(reads);
    expect(catchUps(query)).toBe(1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a first read', () => {
  /** Three children of about 700 kB at `team`, so a read of them takes two pages. */
  async function threeLarge(s: Awaited<ReturnType<typeof star>>): Promise<Record<string, string>> {
    const at: Record<string, string> = {};
    for (let i = 0; i < 3; i++) {
      const id = uuid();
      at[id] = await write(s.admin, { [id]: child(s.parent, s.team, `${i}:${big(700_000)}`) });
    }
    return at;
  }

  // A list of open deals, in step, and a list of won deals that joins while a third list still
  // reads. The commit that won the deal reached the tab during that read, so it is held.
  // MUTATION: join a read when its last page lands, whatever else is reading, and the won list
  // holds the deal while the open list, its message held, holds it too, and `ready` resolves first.
  it('two reads under way join together, with every message held while they ran, and `ready` waits for both', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const r = uuid();
    const created = await write(s.admin, { [r]: child(s.parent, s.team, 'open') });
    const open: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'open' } };
    const won: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'won' } };
    using listOpen = tab.resources.subscribeQuery(open); await listOpen.ready;
    expect(listOpen.resourceIds).toEqual([r]);

    const held = holdCalls(tab, 1)(1);
    using reading = tab.resources.subscribeQuery(s.at(ROOT_NODE_ID));
    await held.reached;
    const seen = tab.pushes.length;
    await write(s.admin, { [r]: { op: 'put', ifValidFromMatches: created, value: { parent: s.parent, label: 'won' } } });
    await vi.waitFor(() => expect(tab.pushes.length).toBeGreaterThan(seen));
    using listWon = tab.resources.subscribeQuery(won);
    let bothHold = 0;
    const check = () => { if (listOpen.resourceIds.includes(r) && listWon.resourceIds.includes(r)) bothHold++; };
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

  // MUTATION: discard the messages a read held before `ready`, and the change between the pages
  // is lost; catch up after the read, and the count is one. Joining the pages over an entry
  // already at a later version changes nothing here, since nothing holds a later version as the
  // read joins.
  it('with writes between its pages, ends equal to a fresh read, an entry already at a later version kept, and sends no catch-up', async () => {
    const s = await star();
    const at = await threeLarge(s);
    const ids = Object.keys(at).sort();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeQuery(query);
    await held.reached;
    // Between the pages: one result changed, one added, and the last of them removed.
    const changed = await write(s.admin, { [ids[0]!]: { op: 'put', ifValidFromMatches: at[ids[0]!]!, value: { parent: s.parent, label: 'changed' } } });
    const added = uuid();
    await write(s.admin, { [added]: child(s.parent, s.team, 'added') });
    await write(s.admin, { [ids[2]!]: { op: 'delete', ifValidFromMatches: at[ids[2]!]! } });
    held.release();
    await list.ready;
    const fresh = await tab.resources.query(query);
    expect([...list.resourceIds].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort());
    expect(tab._heldForTest(ids[0]!)?.meta.validFrom).toBe(changed);
    expect(catchUps(query)).toBe(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep the moment before `ready`, and the restarted read ends short.
  it('interrupted by a reconnect told to subscribe again, starts over and ends equal to a fresh read', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeQuery(query);
    await held.reached;
    vi.mocked(tab.lmz.callAsync).mockRestore();
    tab._restoreSubscriptionsForTest();
    held.release();
    await list.ready;
    const fresh = await tab.resources.query(query);
    expect([...list.resourceIds].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort());
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: catch up for every stripped message held, and the count is above one; join a read
  // whose later page was denied, and the list holds the first page. The path is cut rather than the
  // grant revoked: a revoke sends the tab its denial, which the read holds and applies after it, so
  // the list would end empty either way, while a cut edge sends nothing (an edge change re-checks
  // no subscriber), so only the page's own denial can end the read denied.
  it('a stripped message held during it leads to exactly one catch-up, and a path cut between its pages ends it denied with nothing held', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeQuery(query);
    await held.reached;
    const reads = firstReads(query);
    await write(s.admin, { [uuid()]: child(s.parent, s.team, big(300_000)) });
    held.release();
    await list.ready;
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(4));
    expect(firstReads(query)).toBe(reads);
    expect(catchUps(query)).toBe(1);

    const side = uuid();
    await s.admin.orgTree.createNode(side, ROOT_NODE_ID, 'side', 'Side');
    await s.admin.orgTree.addEdge(side, s.team);
    const { client: denied } = await member(s, side);
    const heldDenied = holdSecondPage(denied);
    using deniedList = denied.resources.subscribeQuery(query);
    await heldDenied.reached;
    await s.admin.orgTree.removeEdge(side, s.team);
    heldDenied.release();
    await deniedList.ready;
    expect(deniedList.deniedNodes).toEqual([s.team]);
    expect(deniedList.resourceIds).toEqual([]);
    for (const id of list.resourceIds) expect(denied._heldForTest(id)).toBeUndefined();
    tab[Symbol.dispose](); denied[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: answer a message after applying it, and the held tab is answered only once its read
  // ends, past the Gateway's wait, so the host takes it for gone and reaps its rows.
  it('a tab holding a message while a list reads again has answered it, past the Gateway\'s wait', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using steady = tab.resources.subscribeQuery(s.at(ROOT_NODE_ID));
    await steady.ready;
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeQuery(query);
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
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    const id = uuid();
    const tags = new Map([['q1', 3]]);
    const created = await write(s.admin, { [id]: { op: 'create', typeName: 'Child', nodeId: s.team, value: {
      parent: s.parent, label: 'rich', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    const seen = tab.pushes.length;
    await write(s.admin, { [id]: { op: 'put', ifValidFromMatches: created, value: {
      parent: s.parent, label: 'patched', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(tab._heldForTest(id)?.value.label).toBe('patched'));
    expect(Object.keys(after(tab, seen)[0]!.pushes[canonicalQueryHash(query)]!)).toContain('previousValidFrom');
    const host = await tab.resources.read('Child', id);
    expect(tab._heldForTest(id)).toEqual(host);
    expect(tab._heldForTest(id)!.value.same).toBe(tab._heldForTest(id)!.value.tags);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('what a commit writes and what a subscribe answers', () => {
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

  // MUTATION: write the moment for each subscriber, and a second subscriber adds a row; write no
  // moment, and a commit costs nothing more.
  it('a commit touching one live query writes one row more, for a create and for an update, and two queries at one node two more', async () => {
    const s = await star();
    const quiet = uuid();
    await s.admin.orgTree.createNode(quiet, ROOT_NODE_ID, 'quiet', 'Quiet');
    const createAt = async (nodeId: string) => { const id = uuid(); return { id, at: await write(s.admin, { [id]: child(s.parent, nodeId) }) }; };
    const update = (id: string, at: string) => write(s.admin, { [id]: { op: 'put', ifValidFromMatches: at, value: { parent: s.parent, label: 'u' } } });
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

    const [one, two] = [await adminTab(s.star), await adminTab(s.star)];
    using q1 = one.resources.subscribeQuery(s.at(s.team)); await q1.ready;
    using q1again = two.resources.subscribeQuery(s.at(s.team)); await q1again.ready;
    // One row more than a create at a quiet node, the query's moment, which with the written index
    // is two more than a commit wrote before this task.
    expect(await rowsWritten(s.star, () => createAt(s.team))).toBe(baseCreate + 1);
    expect(await rowsWritten(s.star, () => update(seedTeam.id, seedTeam.at))).toBe(baseUpdate + 1);

    using q2 = one.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'c' } }); await q2.ready;
    expect(await rowsWritten(s.star, () => createAt(s.team))).toBe(baseCreate + 2);
    one[Symbol.dispose](); two[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: push a refusal rather than answer it, and `ready` never settles; answer a denied
  // subscribe as a refusal, and `ready` rejects.
  it('a subscribe past the cap and one naming a stale version reject `ready`, and one denied the node resolves it with the node', async () => {
    const s = await star();
    const { client: denied } = await member(s, s.team);
    await s.admin.orgTree.revokePermission(s.team, (denied.claims as { sub: string }).sub);
    using refused = denied.resources.subscribeQuery(s.at(s.team));
    await refused.ready;
    expect(refused.deniedNodes).toEqual([s.team]);

    const stale = (await adminClientAt(NebulaClientTest, new Browser(), s.star, s.star, adminOf.get(s.star)!, 'v0')).client;
    using old = stale.resources.subscribeQuery(s.at(s.team));
    await expect(old.ready).rejects.toMatchObject({ name: 'OntologyStaleError' });

    const tab = await adminTab(s.star);
    const held: Array<{ [Symbol.dispose](): void }> = [];
    for (let i = 0; i < 200; i++) {
      const q = tab.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } });
      held.push(q);
    }
    await Promise.all(held.map((q) => (q as unknown as { ready: Promise<void> }).ready));
    const past = tab.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'one too many' } });
    // The message api-reference § client.resources.subscribeQuery quotes, with `Child` for `Deal`.
    await expect(past.ready).rejects.toThrow('Child already has 200 different live queries at this node, which is the most a type may have at one node. Filter one of them further in the page');
    for (const q of held) q[Symbol.dispose]();
    denied[Symbol.dispose](); stale[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

/** The host's answers to catch-ups naming `query`, from its own debug line. */
const answered = (query: QueryDescriptor) => entries
  .filter((e) => e.message === 'catch-up answered' && (e.data?.queries as Record<string, unknown> | undefined)?.[canonicalQueryHash(query)] !== undefined)
  .map((e) => e.data as { moment: string; hasMore: boolean; queries: Record<string, string[] | string> });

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

/** A catch-up as a page sends it, answered by the Star. */
const catchUpCall = (client: NebulaClientTest, name: string, requests: Array<{ query: QueryDescriptor; moment?: string }>, version = VERSION) =>
  client.lmz.callAsync('STAR', name, client.ctn<StarTest>().resources.catchUp(version, requests)) as Promise<CatchUpPage>;

describe('a tab that missed writes catches up from the moment it holds', () => {
  // MUTATION: answer every catch-up with `readWhole`, and the tab reads again from the start.
  it('a message dropped before delivery is followed by a catch-up, which ends where a tab that missed nothing is', async () => {
    const s = await star();
    const [tab, steady] = [await adminTab(s.star), await adminTab(s.star)];
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    using kept = steady.resources.subscribeQuery(query); await kept.ready;
    const reads = firstReads(query);
    tab.dropPushes = 1;
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'one') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'two') });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    expect([...list.resourceIds].sort()).toEqual([...kept.resourceIds].sort());
    for (const id of kept.resourceIds) expect(tab._heldForTest(id)).toEqual(steady._heldForTest(id));
    expect(catchUps(query)).toBe(1);
    expect(firstReads(query)).toBe(reads);
    tab[Symbol.dispose](); steady[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: send a catch-up per query, and two requests go.
  it('one request names two queries at different moments and of different types, and one page brings each to its own write', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const children = s.at(s.team);
    const parents: QueryDescriptor = { typeName: 'Parent', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true };
    using a = tab.resources.subscribeQuery(children); await a.ready;
    // A write neither query holds moves the host past the first query's moment.
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID, 'elsewhere') });
    using b = tab.resources.subscribeQuery(parents); await b.ready;
    tab.dropPushes = 2;
    const [c, p] = [uuid(), uuid()];
    await write(s.admin, { [c]: child(s.parent, s.team, 'c') });
    await write(s.admin, { [p]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p2' } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(a.resourceIds).toContain(c));
    await vi.waitFor(() => expect(b.resourceIds).toContain(p));
    const both = [canonicalQueryHash(children), canonicalQueryHash(parents)];
    expect(entries.filter((e) => e.message === 'catch up' && both.every((h) => (e.data?.queries as string[]).includes(h)))).toHaveLength(1);
    const pages = answered(children);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.queries[both[0]!]).toEqual([c]);
    expect(pages[0]!.queries[both[1]!]).toEqual([p]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: split a moment across pages, or let the first page run on, and the tab stopped after
  // it holds a result that never existed.
  it('past 2 MB arrives in pages, each ending at a moment, and a tab stopped after a page holds the result as of its moment', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    tab.dropPushes = 2;
    // One moment of four large resources, past 2 MB before its last, then one more.
    const together = [uuid(), uuid(), uuid(), uuid()];
    const at = await write(s.admin, Object.fromEntries(together.map((id, i) => [id, child(s.parent, s.team, `${i}:${big(900_000)}`)])));
    const written: Array<[string, string]> = together.map((id) => [id, at]);
    const last = uuid();
    written.push([last, await write(s.admin, { [last]: child(s.parent, s.team, `4:${big(900_000)}`) })]);
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const held = holdSecondPage(tab);
    tab._restoreSubscriptionsForTest();
    await held.reached;
    const [first] = answered(query);
    expect(first!.hasMore).toBe(true);
    expect(written.map(([, moment]) => moment)).toContain(first!.moment);
    const asOf = written.filter(([, moment]) => moment <= first!.moment).map(([id]) => id).sort();
    expect(asOf.length).toBeGreaterThan(0);
    expect(asOf.length).toBeLessThan(5);
    await vi.waitFor(() => expect([...list.resourceIds].sort()).toEqual(asOf));
    held.release();
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(5));
    expect(answered(query).at(-1)!.hasMore).toBe(false);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The tab's row is reaped while its second page is held, as a failed send leaves it.
  // MUTATION: write a row only on a catch-up's first request, and the next commit reaches no one.
  it('a row reaped between a catch-up\'s pages is written again by the next request, so the next commit reaches the tab', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    // A page ends at the first moment past 2 MB, so four of these take two.
    tab.dropPushes = 4;
    for (let i = 0; i < 4; i++) await write(s.admin, { [uuid()]: child(s.parent, s.team, `${i}:${big(900_000)}`) });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const held = holdSecondPage(tab);
    tab._restoreSubscriptionsForTest();
    await held.reached;
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, addressOfClient(tab));
    });
    held.release();
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(4));
    expect(await rowsOf(s.star, addressOfClient(tab), 'query')).toBe(1);
    const next = uuid();
    await write(s.admin, { [next]: child(s.parent, s.team, 'next') });
    await vi.waitFor(() => expect(list.resourceIds).toContain(next));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: read one type's writes before the next's rather than merge them by moment, and the
  // first page ends at the Parent's moment, short of the budget.
  it('past 2 MB across two types, a page ends at the first moment past the budget in write order across both', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const children = s.at(s.team);
    const parents: QueryDescriptor = { typeName: 'Parent', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true };
    using a = tab.resources.subscribeQuery(children); await a.ready;
    using b = tab.resources.subscribeQuery(parents); await b.ready;
    tab.dropPushes = 4;
    const [c1, p2, c3, p4] = [uuid(), uuid(), uuid(), uuid()];
    const parent = (name: string) => ({ op: 'create' as const, typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name } });
    await write(s.admin, { [c1]: child(s.parent, s.team, `1:${big(900_000)}`) });
    await write(s.admin, { [p2]: parent(`2:${big(900_000)}`) });
    const third = await write(s.admin, { [c3]: child(s.parent, s.team, `3:${big(900_000)}`) });
    await write(s.admin, { [p4]: parent(`4:${big(900_000)}`) });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(b.resourceIds).toContain(p4));
    const [first] = answered(children);
    expect([first!.moment, first!.hasMore]).toEqual([third, true]);
    expect([[...(first!.queries[canonicalQueryHash(children)] as string[])].sort(), first!.queries[canonicalQueryHash(parents)]])
      .toEqual([[c1, c3].sort(), [p2]]);
    expect(a.resourceIds.sort()).toEqual([c1, c3].sort());
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: take writes landing between a catch-up's pages as written before it, and the tab ends
  // short of the fresh read.
  it('with commits between its pages and after its last, ends equal to a fresh read with no first read', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    const reads = firstReads(query);
    tab.dropPushes = 4;
    for (let i = 0; i < 4; i++) await write(s.admin, { [uuid()]: child(s.parent, s.team, `${i}:${big(900_000)}`) });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const held = holdSecondPage(tab);
    tab._restoreSubscriptionsForTest();
    await held.reached;
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'between') });
    held.release();
    await vi.waitFor(() => expect(answered(query).at(-1)?.hasMore).toBe(false));
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'after') });
    const fresh = await tab.resources.query(query);
    await vi.waitFor(() => expect([...list.resourceIds].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort()));
    expect(list.resourceIds).toHaveLength(6);
    expect(firstReads(query)).toBe(reads);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: count only the rows that match toward a page, and the writes elsewhere fit one page.
  it('past 2 MB of writes no query holds sends a page with `hasMore` and nothing to apply, and the tab ends at the host\'s latest', async () => {
    const s = await star();
    const other = uuid();
    await s.admin.orgTree.createNode(other, ROOT_NODE_ID, 'other', 'Other');
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    // Writes beneath another node touch no query of the tab's, so nothing is sent it.
    for (let i = 0; i < 4; i++) await write(s.admin, { [uuid()]: child(s.parent, other, `${i}:${big(900_000)}`) });
    tab.dropPushes = 1;
    const kept = uuid();
    const latest = await write(s.admin, { [kept]: child(s.parent, s.team, 'kept') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(answered(query).at(-1)?.hasMore).toBe(false));
    const pages = answered(query);
    expect(pages[0]!.hasMore).toBe(true);
    expect(pages[0]!.queries[canonicalQueryHash(query)]).toEqual([]);
    expect(pages.at(-1)!.moment).toBe(latest);
    await vi.waitFor(() => expect(list.resourceIds).toEqual([kept]));
    // At the host's latest, the next commit is a push it applies as it is.
    const caughtUp = catchUps(query);
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'next') });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    expect(catchUps(query)).toBe(caughtUp);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: skip the `read` check, and the revoked tab is patched.
  it('a tab revoked while away is answered a denial in its catch-up and drops its result', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    using list = tab.resources.subscribeQuery(query); await list.ready;
    expect(list.resourceIds).toHaveLength(1);
    tab.dropPushes = 1;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0)); // the denial was sent, and dropped
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(list.deniedNodes).toEqual([s.team]));
    expect(list.resourceIds).toEqual([]);
    expect(answered(query).at(-1)!.queries[canonicalQueryHash(query)]).toBe('denied');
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
    let page: CatchUpPage | undefined;
    const rows = await snapshotRowsRead(s.star, async () => { page = await catchUpCall(tab, s.star, [{ query, moment }]); });
    expect(page!.queries[canonicalQueryHash(query)]).toEqual({ deniedNodes: [s.team] });
    expect(rows).toBe(0);
    // Positive control: the same request granted reads rows.
    await s.admin.orgTree.setPermission(s.team, sub, 'read');
    expect(await snapshotRowsRead(s.star, () => catchUpCall(tab, s.star, [{ query, moment }]))).toBeGreaterThan(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: answer from a moment before the host's oldest, or from none, and the tab is patched
  // over a result it never held.
  it('a moment earlier than the host\'s oldest, and none, are told to read again, and an old version is refused as stale', async () => {
    const s = await star();
    const query = s.at(s.team);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    const other: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': s.parent } };
    const page = await catchUpCall(s.admin, s.star, [{ query }, { query: other, moment: '2000-01-01T00:00:00.000Z' }]);
    expect(page.queries[canonicalQueryHash(query)]).toEqual({ readWhole: true });
    expect(page.queries[canonicalQueryHash(other)]).toEqual({ readWhole: true });
    await expect(catchUpCall(s.admin, s.star, [{ query, moment: page.moment }], 'v0')).rejects.toMatchObject({ name: 'OntologyStaleError' });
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
    using list = tab.resources.subscribeQuery(query); await list.ready;
    expect(list.resourceIds).toEqual([before]);
    const reads = firstReads(query);
    tab.disconnect();
    await vi.waitFor(() => expect(tab.connectionState).toBe('disconnected'));
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), async (_i: unknown, ctx: DurableObjectState) => {
      await ctx.storage.deleteAll();
      await new Promise((r) => setTimeout(r, 0));
      ctx.abort('a wipe, in a test');
    }).catch(() => { /* the abort rejects the call that made it */ });
    s.admin.callStarInstallOntology(s.star, { version: VERSION, types: TYPES });
    await vi.waitFor(() => expect(s.admin.callCompleted).toBe(true));
    await s.admin.orgTree.createNode(s.team, ROOT_NODE_ID, 'team', 'Team');
    await write(s.admin, { [s.parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    const after = uuid();
    await write(s.admin, { [after]: child(s.parent, s.team, 'after') });
    tab.connect();
    await vi.waitFor(() => expect(list.resourceIds).toEqual([after]));
    expect(answered(query).at(-1)!.queries[canonicalQueryHash(query)]).toBe('readWhole');
    expect(firstReads(query)).toBe(reads + 1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 30_000);

  // The server copy is at each patch's base here, so nothing is read whole; the test after this is
  // the one where a patch's base is not the copy the tab holds.
  it('a tab\'s own write and another\'s after it, both missed, are caught up to the host\'s snapshot from the server copy', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const id = uuid();
    const created = await write(s.admin, { [id]: child(s.parent, s.team, 'r') });
    using list = tab.resources.subscribeQuery(query); await list.ready;
    tab.dropPushes = 2;
    const own = await tab.resources.transaction({ [id]: { op: 'put', typeName: 'Child', ifValidFromMatches: created, value: { parent: s.parent, label: 'r', at: new Date('2026-11-25T00:00:00.000Z') } } } as never);
    expect(own.kind).toBe('committed');
    const ownAt = (own as { validFrom?: string; results?: Record<string, { validFrom: string }> }).results?.[id]?.validFrom
      ?? (await s.admin.resources.read('Child', id))!.meta.validFrom;
    await write(s.admin, { [id]: { op: 'put', ifValidFromMatches: ownAt, value: { parent: s.parent, label: 'r' } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const reads = entries.filter((e) => e.message === 'read whole').length;
    tab._restoreSubscriptionsForTest();
    const host = await s.admin.resources.read('Child', id);
    await vi.waitFor(() => expect(tab._heldForTest(id)).toEqual(host));
    expect('at' in (tab._heldForTest(id)!.value as object)).toBe(false);
    expect(entries.filter((e) => e.message === 'read whole').length).toBe(reads);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  /**
   * Two lists holding X: `inTeam` at the team, and `all` at the root, which misses a write only it
   * holds. The next write gives X a key, and `inTeam` applies it while `all` starts a catch-up from
   * its moment before; `afterwards` runs once that catch-up's request is held, and the request is
   * answered after it.
   */
  async function sharedAndBehind(
    afterwards: (s: Awaited<ReturnType<typeof star>>, tab: NebulaClientTest, calls: (n: number) => HeldCall) => Promise<void>,
    also: number[] = [],
  ) {
    const s = await star();
    const tab = await adminTab(s.star);
    const x = uuid();
    const created = await write(s.admin, { [x]: child(s.parent, s.team, 'x') });
    const inTeam = tab.resources.subscribeQuery(s.at(s.team)); await inTeam.ready;
    const all = tab.resources.subscribeQuery(s.at(ROOT_NODE_ID)); await all.ready;
    tab.dropPushes = 1;
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID, 'root only') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const calls = holdCalls(tab, 1, ...also);
    const keyed = await write(s.admin, { [x]: { op: 'put', ifValidFromMatches: created, value: { parent: s.parent, label: 'x', at: new Date('2026-11-25T00:00:00.000Z') } } });
    await calls(1).reached;
    await vi.waitFor(() => expect('at' in (tab._heldForTest(x)!.value as object)).toBe(true));
    await write(s.admin, { [x]: { op: 'put', ifValidFromMatches: keyed, value: { parent: s.parent, label: 'x' } } });
    await afterwards(s, tab, calls);
    calls(1).release();
    return {
      s, tab, x, all, inTeam, calls,
      [Symbol.dispose]() { all[Symbol.dispose](); inTeam[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose](); },
    };
  }

  // MUTATION: apply every patch whatever `previousValidFrom` says, and `all`'s patch, cut from X
  // before its key, leaves the key on the copy `inTeam` moved on.
  it('a patch cut from a version the tab no longer holds is read whole, so a key removed since does not stay', async () => {
    const reads = entries.filter((e) => e.message === 'read whole').length;
    using run = await sharedAndBehind(async () => {});
    const host = await run.s.admin.resources.read('Child', run.x);
    await vi.waitFor(() => expect(run.tab._heldForTest(run.x)).toEqual(host));
    expect('at' in (run.tab._heldForTest(run.x)!.value as object)).toBe(false);
    expect(entries.filter((e) => e.message === 'read whole').length).toBe(reads + 1);
  });

  // Z is created at the root before run 1's page and deleted before run 2's, so only run 1's page
  // names it, and a list that applied run 1's page and then run 2's, asked from before it, keeps Z.
  // Run 1's page reads X whole. A restore replaces run 1 either while its request waits or while
  // that read is held.
  // MUTATION: apply a page answered after its run was replaced, and the first case keeps Z; build
  // run 2's requests at once rather than after the step under way, and the second does.
  it.each(['while its request waits', 'while its page is worked out'])('a catch-up replaced %s, and the run that replaces it, end where the host is', async (when) => {
    const z = uuid();
    const deleteZ = async (s: Awaited<ReturnType<typeof star>>) =>
      write(s.admin, { [z]: { op: 'delete', ifValidFromMatches: (await s.admin.resources.read('Child', z))!.meta.validFrom } });
    using run = await sharedAndBehind(async (s, tab, calls) => {
      await write(s.admin, { [z]: child(s.parent, ROOT_NODE_ID, 'z') });
      if (when !== 'while its request waits') return;
      tab._restoreSubscriptionsForTest();
      await calls(2).reached;   // run 2's request, asked from before Z
      // Run 1's page is answered while Z exists, after run 2 has asked.
      const pages = answered(s.at(ROOT_NODE_ID)).length;
      calls(1).release();
      await vi.waitFor(() => expect(answered(s.at(ROOT_NODE_ID))).toHaveLength(pages + 1));
      await deleteZ(s);
    }, [2, 3]);
    if (when === 'while its page is worked out') {
      await run.calls(2).reached;   // run 1's whole read of X
      run.tab._restoreSubscriptionsForTest();
      await deleteZ(run.s);
    }
    run.calls(2).release();
    run.calls(3).release();
    const fresh = await run.tab.resources.query(run.s.at(ROOT_NODE_ID));
    await vi.waitFor(() => expect([...run.all.resourceIds].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort()));
    expect(run.all.resourceIds).not.toContain(z);
  });

  // A catch-up's request lost as the socket closed, and a first read's: the reconnect is not
  // reported as a loss, so only the client knows to ask again.
  // MUTATION: do not restart a catch-up asking on a reconnect, or let a replaced run or read keep its
  // hold, and the lists apply nothing again.
  it('a reconnect sends again a catch-up and a first read whose answers never came, and the lists move on', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeQuery(s.at(s.team)); await list.ready;
    tab.dropPushes = 1;
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'missed') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const lost = holdCalls(tab, 1, 2);
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'next') });
    await lost(1).reached;   // the catch-up, never answered
    using reading = tab.resources.subscribeQuery(s.at(ROOT_NODE_ID));
    await lost(2).reached;   // the first read, never answered
    const told = vi.spyOn(tab, 'onSubscriptionRequired');
    tab.disconnect();
    await vi.waitFor(() => expect(tab.connectionState).toBe('disconnected'));
    tab.connect();
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    await reading.ready;
    expect(told).not.toHaveBeenCalled();
    lost(1).release(); lost(2).release();
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The host lost the tab's row, as a reaper leaves it, and another tab filled the cap since, so
  // the catch-up that writes the row again is refused.
  // MUTATION: only log the refusal at `warn`, through `debug`, and the page's console hears nothing.
  it('a ready list whose catch-up is refused says so in the page\'s console, naming the type, the node and the reason', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeQuery(s.at(s.team)); await list.ready;
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, addressOfClient(tab));
    });
    const other = await adminTab(s.star);
    const held = Array.from({ length: 200 }, (_, i) =>
      other.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } }));
    await Promise.all(held.map((q) => q.ready));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(answered(s.at(s.team)).at(-1)?.queries[canonicalQueryHash(s.at(s.team))]).toBe('refused'));
    await vi.waitFor(() => expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([
      `A live query of Child under the node ${s.team} was refused by its host and no longer updates: `
        + 'Child already has 200 different live queries at this node, which is the most a type may have at one node. Filter one of them further in the page',
    ]));
    for (const q of held) q[Symbol.dispose]();
    other[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);

  // MUTATION: keep the hold of a read whose list was let go, and the other list applies nothing
  // until that read's answer, which here never comes.
  it('a list let go of mid-read holds back no message for another', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeQuery(s.at(s.team)); await list.ready;
    const lost = holdCalls(tab, 1);
    const gone = tab.resources.subscribeQuery(s.at(ROOT_NODE_ID));
    await lost(1).reached;
    gone[Symbol.dispose]();
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'after') });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
    lost(1).release();
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  it('the non-JSON resource is caught up and deep-equals the host\'s snapshot, the alias kept', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    tab.dropPushes = 1;
    const id = uuid();
    const tags = new Map([['q1', 3]]);
    await write(s.admin, { [id]: { op: 'create', typeName: 'Child', nodeId: s.team, value: {
      parent: s.parent, label: 'rich', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    expect(answered(query).at(-1)!.queries[canonicalQueryHash(query)]).toEqual([id]);
    const host = await tab.resources.read('Child', id);
    expect(tab._heldForTest(id)).toEqual(host);
    expect(tab._heldForTest(id)!.value.same).toBe(tab._heldForTest(id)!.value.tags);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('what a catch-up writes', () => {
  /** The rows the Star's storage wrote while `run` ran. */
  async function rowsWritten(name: string, run: () => Promise<unknown>): Promise<number> {
    const stub = (env as any).STAR.getByName(name);
    await (runInDurableObject as any)(stub, (_i: unknown, c: DurableObjectState) => {
      const sql = c.storage.sql as any;
      sql.__originalExec ??= sql.exec;
      (globalThis as any).__rowsWritten = 0;
      sql.exec = (...args: unknown[]) => {
        const cursor = sql.__originalExec.apply(sql, args);
        const rows = cursor.toArray();
        (globalThis as any).__rowsWritten += cursor.rowsWritten;
        return Object.assign(rows[Symbol.iterator](), { toArray: () => rows, one: () => rows[0], rowsWritten: cursor.rowsWritten, rowsRead: cursor.rowsRead, raw: () => rows.map((r: object) => Object.values(r)) });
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

  // MUTATION: rewrite every row on every request, and the standing rows cost writes.
  it('with its rows standing and its claims unchanged, a catch-up writes no row', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    const moment = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    expect(await rowsWritten(s.star, () => catchUpCall(tab, s.star, [{ query, moment }]))).toBe(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: skip the cap for a row a catch-up writes, and the 201st registers.
  it('a query whose absent row would pass the cap is refused alone, and the request\'s other query is answered', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const held: Array<{ [Symbol.dispose](): void; ready: Promise<void> }> = [];
    for (let i = 0; i < 200; i++) held.push(tab.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } }) as never);
    await Promise.all(held.map((q) => q.ready));
    const moment = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    const past: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'one too many' } };
    const standing: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'l0' } };
    const page = await catchUpCall(tab, s.star, [{ query: past, moment }, { query: standing, moment }]);
    expect((page.queries[canonicalQueryHash(past)] as { refused: Error }).refused.message).toMatch(/already has 200 different live queries at this node/);
    expect(page.queries[canonicalQueryHash(standing)]).toEqual({ patch: {} });
    expect(await rowsOf(s.star, addressOfClient(tab), 'query')).toBe(200);
    for (const q of held) q[Symbol.dispose]();
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

describe('a cause every tab shares spreads the work it sets off', () => {
  /** A tab whose random source answers `value`, so a spread waits `value` of 2 s. */
  const spreadTab = async (name: string, value: number, extra: Record<string, unknown> = {}) =>
    (await adminClientAt(NebulaClientTest, new Browser(), name, name, adminOf.get(name)!, 'v1', { random: () => value, ...extra })).client;
  const at = (e: DebugLogOutput) => Date.parse((e as unknown as { timestamp: string }).timestamp);

  // MUTATION: drop the delay, and the catch-up goes at once; delay a person's subscribe, and its read waits.
  it('a catch-up after a message with moments alone waits the stubbed time, and a person\'s own subscribe waits none', async () => {
    const s = await star();
    const tab = await spreadTab(s.star, 0.5);
    const query = s.at(s.team);
    const asked = Date.now();
    using list = tab.resources.subscribeQuery(query);
    await list.ready;
    const read = entries.find((e) => e.message === 'first read' && e.data?.queryHash === canonicalQueryHash(query))!;
    expect(at(read) - asked).toBeLessThan(500);
    // Past 256 KiB, the message carries moments alone, which every tab of the query is sent.
    await write(s.admin, { [uuid()]: child(s.parent, s.team, big(300_000)) });
    await vi.waitFor(() => expect(catchUps(query)).toBe(1), { timeout: 5_000 });
    const received = entries.filter((e) => e.message === 'push received' && e.data?.client === tab.lmz.instanceName).at(-1)!;
    const waited = at(entries.find((e) => e.message === 'catch up')!) - at(received);
    expect(waited).toBeGreaterThanOrEqual(950);
    expect(waited).toBeLessThan(1_600);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: send the subscribe-again at once.
  it('the subscribe-again after a reconnect that lost the subscriptions waits the stubbed time', async () => {
    const s = await star();
    const connectedAt: number[] = [];
    const tab = await spreadTab(s.star, 0.5, { onConnectionStateChange: (state: string) => { if (state === 'connected') connectedAt.push(Date.now()); } });
    const query = s.at(s.team);
    using list = tab.resources.subscribeQuery(query); await list.ready;
    const connects = connectedAt.length;
    // A reset drops every socket, and the host it comes back to has no record of the tab.
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, ctx: DurableObjectState) => {
      ctx.abort('a reset, in a test');
    }).catch(() => { /* the abort rejects the call that made it */ });
    await vi.waitFor(() => expect(catchUps(query)).toBe(1), { timeout: 8_000 });
    expect(connectedAt.length).toBeGreaterThan(connects);
    // From the first connect after the reset, which the host reports as a loss: a later one, if the
    // socket drops again under load, starts a second wait and does not move the first.
    const waited = at(entries.find((e) => e.message === 'catch up')!) - connectedAt[connects]!;
    expect(waited).toBeGreaterThanOrEqual(950);
    expect(waited).toBeLessThan(1_600);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 20_000);

  // MUTATION: hand the notice to the page at once.
  it('a stale notice is handed to the page after the stubbed time', async () => {
    const s = await star();
    const refreshedAt: number[] = [];
    const tab = await spreadTab(s.star, 0.5, { onShouldRefreshUI: () => { refreshedAt.push(Date.now()); } });
    using list = tab.resources.subscribeQuery(s.at(s.team)); await list.ready;
    s.admin.callStarInstallOntology(s.star, { version: 'v2', types: TYPES });
    await vi.waitFor(() => expect(s.admin.callCompleted).toBe(true));
    const installed = Date.now();
    await vi.waitFor(() => expect(refreshedAt).toHaveLength(1), { timeout: 5_000 });
    expect(refreshedAt[0]! - installed).toBeGreaterThanOrEqual(900);
    expect(refreshedAt[0]! - installed).toBeLessThan(1_600);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

// An edge change sends nothing today: the temporal org tree makes it a write with a moment.
describe('an edge change', () => {
  // A co-owner's list: the node sits under `team` and under `mine`, and the query reads at `mine`.
  // MUTATION: walk only a node's first parent in `nodesAtOrAbove`, and the write beneath `shared`
  // never reaches the query at its second parent.
  it('a write beneath a node with two parents is pushed to a live query at the second', async () => {
    const s = await star();
    const [mine, shared] = [uuid(), uuid()];
    await s.admin.orgTree.createNode(mine, ROOT_NODE_ID, 'mine', 'Mine');
    await s.admin.orgTree.createNode(shared, s.team, 'shared', 'Shared');
    await s.admin.orgTree.addEdge(mine, shared);
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeQuery(s.at(mine));
    await list.ready;
    expect(list.resourceIds).toEqual([]);
    const seen = tab.pushes.length;
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, shared) });
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    expect(after(tab, seen)).toHaveLength(1);
  });

  it.skip('patches the result when a second parent is added beneath a live query\'s node — needs the temporal org tree', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.createNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, elsewhere) });
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeQuery(s.at(s.team));
    await list.ready;
    expect(list.resourceIds).toEqual([]);
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
  });
});
