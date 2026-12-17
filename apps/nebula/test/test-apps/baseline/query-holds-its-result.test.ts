/**
 * A live query's subscriber holds the whole result, kept current by one message per commit.
 *
 * Every case drives real clients through the real login against a Star, with the plane's real
 * commit path. They run here rather than against a running stack for what each must place or read
 * that a running system does not show on demand: a write landing between two pages of one read,
 * a message dropped or held at a client, a host reset with `ctx.abort()`, a patch made to throw,
 * the plane's `Subscriptions` and `QueryMoments` rows, the rows a commit writes, and a batch's
 * page ended by figures that only this app's Star lowers. The
 * `query-holds-its-result` scenario drives a page's lists, its store and its pane the same way on
 * a running stack.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { ORG_TREE_QUERY, Resources, ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import type { CatchUpPage, CatchUpRequest, QueryDescriptor, PushMessage, Snapshot, SyncPage, SyncRequest, WireOperationDescriptor } from '@lumenize/resources';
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

/** First reads a client started for `query`, from its own debug line. */
const firstReads = (query: QueryDescriptor) => entries.filter((e) =>
  e.namespace === 'lumenize.nebula-client' && e.message === 'first read' && e.data?.queryHash === storedHashOf('current', query)).length;

/** Catch-up requests a client sent naming `query`, from its own debug line. */
const catchUps = (query: QueryDescriptor) => entries.filter((e) =>
  e.namespace === 'lumenize.nebula-client' && e.message === 'catch up' && (e.data?.queries as string[] | undefined)?.includes(storedHashOf('current', query))).length;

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

/** Each row a client's address holds on the Star, by kind, the tree's own query left out: a tab
 *  denied a list holds the tree, so it can ask again, and that row is not what these cases count. */
async function rowsOf(name: string, clientAddress: string, kind: string): Promise<number> {
  return (runInDurableObject as any)((env as any).STAR.getByName(name), (_i: unknown, c: DurableObjectState) =>
    c.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? AND kind = ? AND topic != ?',
      clientAddress, kind, storedHashOf('current', ORG_TREE_QUERY)).toArray()[0].n as number);
}

describe('a message carries a commit to a tab as one step', () => {
  // MUTATION: strip `resources` with the patches, and the lone resource never arrives in the big
  // message; build the resource entry apart from the query entries, and they arrive in two.
  it('a resource subscribed alone rides the same message whole, and stays whole when the queries are stripped past 256 KiB', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    await tab.resources.subscribe('Parent', s.parent).snapshot;
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    let version = (await s.admin.resources.read('Parent', s.parent))!.meta.validFrom;

    let seen = tab.pushes.length;
    version = await write(s.admin, {
      [s.parent]: { op: 'update', ifUnchangedSince: version, value: { name: 'p2' } }, [uuid()]: child(s.parent, s.team),
    });
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    let message = after(tab, seen)[0]!;
    expect((message.resources[s.parent] as { value: { name: string } }).value.name).toBe('p2');
    expect(Object.keys(message.pushes[storedHashOf('current', query)]!)).toContain('patch');

    seen = tab.pushes.length;
    await write(s.admin, {
      [s.parent]: { op: 'update', ifUnchangedSince: version, value: { name: 'p3' } }, [uuid()]: child(s.parent, s.team, big(300_000)),
    });
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    message = after(tab, seen)[0]!;
    expect((message.resources[s.parent] as { value: { name: string } }).value.name).toBe('p3');
    expect(Object.keys(message.pushes[storedHashOf('current', query)]!)).toEqual(['previousMoment']);
    // Told it missed the patch, the list catches up and holds the big child.
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep a row after its denial, and the next commit sends a second one.
  it('a subscriber shut out is sent one denial across several later commits', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const seen = tab.pushes.length;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
    for (let i = 0; i < 3; i++) await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    // The admin's own list hears every commit, the barrier for the member's silence.
    const watcher = await adminTab(s.star);
    using watched = watcher.resources.subscribeCurrent(query);
    await watched.ready;
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(watched.resourceIds).toHaveLength(4));
    const denials = after(tab, seen).filter((m) => 'deniedNodes' in (m.pushes[storedHashOf('current', query)] ?? {}));
    expect(denials).toHaveLength(1);
    expect(after(tab, seen).filter((m) => m.pushes[storedHashOf('current', query)] !== undefined)).toHaveLength(1);
    tab[Symbol.dispose](); watcher[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: group tabs by the queries they hold, and the shut-out tab's message carries A's patch.
  it.each([{ size: 'in the usual form', bytes: 0 }, { size: 'past 256 KiB', bytes: 300_000 }])(
    'a tab shut out of one query\'s node gets its denial and the other query\'s entry, never the first one\'s values, $size',
    async ({ bytes }) => {
      const s = await star();
      const other = uuid();
      await s.admin.orgTree.ensureNode(other, ROOT_NODE_ID, 'other', 'Other');
      const side = uuid();
      await s.admin.orgTree.ensureNode(side, ROOT_NODE_ID, 'side', 'Side');
      await s.admin.orgTree.addEdge(side, s.team);
      const { client: tab, sub } = await member(s, side);
      await s.admin.orgTree.setPermission(other, sub, 'read');
      const watcher = await adminTab(s.star);
      const [a, b] = [s.at(s.team), s.at(other)];
      using tabA = tab.resources.subscribeCurrent(a); await tabA.ready;
      using tabB = tab.resources.subscribeCurrent(b); await tabB.ready;
      using watchA = watcher.resources.subscribeCurrent(a); await watchA.ready;
      using watchB = watcher.resources.subscribeCurrent(b); await watchB.ready;
      // Every change that shuts a subscriber out tells them itself, so a commit's own check is
      // reached only by a row that outlived one. This plants it: the tab's row for `a` names a
      // subscriber holding nothing.
      await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) =>
        c.storage.sql.exec(`UPDATE Subscriptions SET sub = ? WHERE kind = 'query' AND topic = ? AND clientAddress = ?`,
          uuid(), storedHashOf('current', a), addressOfClient(tab)));
      const [seenTab, seenWatcher] = [tab.pushes.length, watcher.pushes.length];
      await write(s.admin, { [uuid()]: child(s.parent, s.team, big(bytes)), [uuid()]: child(s.parent, other, big(bytes)) });
      await vi.waitFor(() => expect(after(tab, seenTab)).toHaveLength(1));
      await vi.waitFor(() => expect(after(watcher, seenWatcher)).toHaveLength(1));
      const mine = after(tab, seenTab)[0]!.pushes;
      expect(mine[storedHashOf('current', a)]).toEqual({ deniedNodes: [s.team] });
      expect(Object.keys(mine[storedHashOf('current', b)]!)).toEqual(bytes ? ['previousMoment'] : ['previousMoment', 'patch']);
      const theirs = after(watcher, seenWatcher)[0]!.pushes;
      expect(Object.keys(theirs[storedHashOf('current', a)]!)).toEqual(bytes ? ['previousMoment'] : ['previousMoment', 'patch']);
      tab[Symbol.dispose](); watcher[Symbol.dispose](); s.admin[Symbol.dispose]();
    });
});

describe('a grant or a path changes who is sent a query', () => {
  // MUTATION: re-check no list at a change to the tree's shape, and the cut edge sends no denial.
  it('an edge cut sends the denial at once, with no patch, and leaves no row; with the path added back, the ended list stays ended and a new subscribe reads', async () => {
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
    // Nothing is written after the cut, so only the cut itself can tell the tab.
    await s.admin.orgTree.removeEdge(side, s.team);
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    expect(after(tab, seen)[0]!.pushes[storedHashOf('current', query)]).toEqual({ deniedNodes: [s.team] });
    expect(await rowsOf(s.star, id, 'query')).toBe(0);
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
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

  // The revoke's one message carries the denial and the tree's patch, and the tab loses both. The
  // next tree change finds the tab's tree a push behind, so the tree catches up, and the tab works
  // the denial out from the tree it then holds.
  // MUTATION: leave a denial to the host's message alone, and a dropped one leaves the result.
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
  // MUTATION: name the host's previous moment as `previousMoment`, rather than the query's last
  // push, and a push looks lost, so the tab catches up.
  it('through commits to the query, to another type and outside its node, and a second subscriber joining, it reads nothing again and catches nothing up', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const reads = firstReads(query);
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await write(s.admin, { [uuid()]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'unrelated' } } });
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const second = await adminTab(s.star);
    using joined = second.resources.subscribeCurrent(query);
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
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    using outList = out.resources.subscribeCurrent(query);
    await outList.ready;
    const first = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(endedAt(outList)).toBe(s.team));
    const reads = firstReads(query);
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, ctx: DurableObjectState) => {
      ctx.abort('an eviction, in a test');
    }).catch(() => { /* the abort rejects the call that made it */ });
    expect(await rowsOf(s.star, addressOfClient(out), 'query')).toBe(0);
    const stored = await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) =>
      c.storage.sql.exec('SELECT moment FROM QueryMoments WHERE queryHash = ?', storedHashOf('current', query)).toArray()[0]?.moment);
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
    const entry = after(tab, seenTab).map((m) => m.pushes[storedHashOf('current', query)]).find(Boolean) as { previousMoment: string } | undefined;
    expect(entry?.previousMoment).toBe(first);
    expect(firstReads(query)).toBe(readsBack);
    expect(after(out, seenOut).filter((m) => m.pushes[storedHashOf('current', query)] !== undefined)).toEqual([]);
    tab[Symbol.dispose](); out[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: build every query's patch in one `try`, and the other tab reads again too.
  it('a patch that throws leaves its query\'s tabs reading again, and every other tab patched', async () => {
    const s = await star();
    const other = uuid();
    await s.admin.orgTree.ensureNode(other, ROOT_NODE_ID, 'other', 'Other');
    const [a, b] = [s.at(s.team), s.at(other)];
    const tabA = await adminTab(s.star);
    const tabB = await adminTab(s.star);
    using listA = tabA.resources.subscribeCurrent(a); await listA.ready;
    using listB = tabB.resources.subscribeCurrent(b); await listB.ready;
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
    expect(Object.keys(after(tabB, seenB)[0]!.pushes[storedHashOf('current', b)]!)).toContain('patch');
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
    using list = tab.resources.subscribeCurrent(query);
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
    await vi.waitFor(() => expect([...list.resourceIds ?? []].sort()).toEqual([lost, next].sort()));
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
    using listOpen = tab.resources.subscribeCurrent(open); await listOpen.ready;
    expect(listOpen.resourceIds).toEqual([r]);

    const held = holdCalls(tab, 1)(1);
    using reading = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
    await held.reached;
    const seen = tab.pushes.length;
    await write(s.admin, { [r]: { op: 'update', ifUnchangedSince: created, value: { parent: s.parent, label: 'won' } } });
    await vi.waitFor(() => expect(tab.pushes.length).toBeGreaterThan(seen));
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
    using list = tab.resources.subscribeCurrent(query);
    await held.reached;
    // Between the pages: one result changed, one added, and the last of them removed.
    const changed = await write(s.admin, { [ids[0]!]: { op: 'update', ifUnchangedSince: at[ids[0]!]!, value: { parent: s.parent, label: 'changed' } } });
    const added = uuid();
    await write(s.admin, { [added]: child(s.parent, s.team, 'added') });
    await write(s.admin, { [ids[2]!]: { op: 'delete', ifUnchangedSince: at[ids[2]!]! } });
    held.release();
    await list.ready;
    const fresh = await tab.resources.queryCurrent(query);
    expect([...list.resourceIds!].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort());
    expect(tab._heldForTest(ids[0]!)?.meta.validFrom).toBe(changed);
    expect(catchUps(query)).toBe(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep the moment before `ready`, and the restarted read ends short. Pass over a read
  // under way at any restore, as the first connection's own notice does, and no read is sent
  // again, so a host that dropped the row in a wipe or an install never pushes this list.
  it('interrupted by a reconnect told to subscribe again, starts over and ends equal to a fresh read', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeCurrent(query);
    await held.reached;
    vi.mocked(tab.lmz.callAsync).mockRestore();
    const sent = vi.spyOn(tab.lmz, 'callAsync');
    tab._restoreSubscriptionsForTest();
    expect(sent).toHaveBeenCalled();
    sent.mockRestore();
    held.release();
    await list.ready;
    const fresh = await tab.resources.queryCurrent(query);
    expect([...list.resourceIds!].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort());
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: catch up for every stripped message held, and the count is above one; join a read
  // whose later page was denied, and the list holds the first page. A cut edge and a revoke each
  // send the tab its denial, which the read holds and applies after it, so the list would end
  // empty either way; the page's own answer is what the page's check is read from.
  it('a stripped message held during it leads to exactly one catch-up, and a path cut between its pages ends it denied with nothing held', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeCurrent(query);
    await held.reached;
    const reads = firstReads(query);
    await write(s.admin, { [uuid()]: child(s.parent, s.team, big(300_000)) });
    held.release();
    await list.ready;
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(4));
    expect(firstReads(query)).toBe(reads);
    expect(catchUps(query)).toBe(1);

    const side = uuid();
    await s.admin.orgTree.ensureNode(side, ROOT_NODE_ID, 'side', 'Side');
    await s.admin.orgTree.addEdge(side, s.team);
    const { client: denied } = await member(s, side);
    const heldDenied = holdSecondPage(denied);
    using deniedList = denied.resources.subscribeCurrent(query);
    await heldDenied.reached;
    await s.admin.orgTree.removeEdge(side, s.team);
    heldDenied.release();
    await expect(deniedList.ready).rejects.toMatchObject({ name: 'PermissionDeniedError', nodeId: s.team });
    // The cut's own message also denies the tab, once the read ends, so the list ends denied
    // either way: what shows the page's check is the page's own answer.
    expect(await vi.mocked(denied.lmz.callAsync).mock.results[1]!.value).toEqual({ snapshots: [], deniedNodes: [s.team] });
    expect(endedAt(deniedList)).toBe(s.team);
    expect(deniedList.resourceIds).toBeUndefined();
    for (const id of list.resourceIds!) expect(denied._heldForTest(id)).toBeUndefined();
    tab[Symbol.dispose](); denied[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // In the lane because a running host cannot be made to hold a read's page while two commits land.
  // MUTATION: plan the messages behind one that starts a catch-up, and the other list moves while
  // the catch-up is held.
  it('at its join, a stripped message held during it is applied in no part, and a message held behind it waits for the catch-up it starts', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const other = uuid();
    await s.admin.orgTree.ensureNode(other, ROOT_NODE_ID, 'other', 'Other');
    using otherList = tab.resources.subscribeCurrent(s.at(other));
    await otherList.ready;
    // Call 2 is the read's second page, and call 3 the catch-up its join starts.
    const held = holdCalls(tab, 2, 3);
    using list = tab.resources.subscribeCurrent(s.at(s.team));
    await held(2).reached;
    const received = tab.pushes.length;
    const behind = uuid();
    await write(s.admin, { [uuid()]: child(s.parent, s.team, big(300_000)) });
    await write(s.admin, { [behind]: child(s.parent, other, 'behind') });
    await vi.waitFor(() => expect(tab.pushes.length).toBe(received + 2));
    held(2).release();
    await held(3).reached;
    expect(otherList.resourceIds).toEqual([]);
    held(3).release();
    await list.ready;
    await vi.waitFor(() => expect(otherList.resourceIds).toEqual([behind]));
    expect(list.resourceIds).toHaveLength(4);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: answer a message after applying it, and the held tab is answered only once its read
  // ends, past the Gateway's wait, so the host takes it for gone and reaps its rows.
  it('a tab holding a message while a list reads again has answered it, past the Gateway\'s wait', async () => {
    const s = await star();
    await threeLarge(s);
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using steady = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
    await steady.ready;
    const held = holdSecondPage(tab);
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
    const seen = tab.pushes.length;
    await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: created, value: {
      parent: s.parent, label: 'patched', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(tab._heldForTest(id)?.value.label).toBe('patched'));
    expect(Object.keys(after(tab, seen)[0]!.pushes[storedHashOf('current', query)]!)).toContain('previousValidFrom');
    const host = await tab.resources.read('Child', id);
    expect(tab._heldForTest(id)).toEqual(host);
    expect(tab._heldForTest(id)!.value.same).toBe(tab._heldForTest(id)!.value.tags);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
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
  // MUTATION: write the moment for each subscriber, and a second subscriber adds a row; write no
  // moment, and a commit costs nothing more.
  it('a commit touching one live query writes one row more, for a create and for an update, and two queries at one node two more', async () => {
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

    const [one, two] = [await adminTab(s.star), await adminTab(s.star)];
    using q1 = one.resources.subscribeCurrent(s.at(s.team)); await q1.ready;
    using q1again = two.resources.subscribeCurrent(s.at(s.team)); await q1again.ready;
    // One row more than a create at a quiet node, the query's moment, which with the written index
    // is two more than a commit wrote before this task.
    expect(await rowsWritten(s.star, () => createAt(s.team))).toBe(baseCreate + 1);
    expect(await rowsWritten(s.star, () => update(seedTeam.id, seedTeam.at))).toBe(baseUpdate + 1);

    using q2 = one.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'c' } }); await q2.ready;
    expect(await rowsWritten(s.star, () => createAt(s.team))).toBe(baseCreate + 2);
    one[Symbol.dispose](); two[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: push a refusal rather than answer it, and `ready` never settles; resolve `ready` on a
  // denied subscribe, and it resolves.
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

/** The host's answers to catch-ups naming `query`, from its own debug line. */
const answered = (query: QueryDescriptor) => entries
  .filter((e) => e.message === 'catch-up answered' && (e.data?.queries as Record<string, unknown> | undefined)?.[storedHashOf('current', query)] !== undefined)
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

/** A catch-up as a page sends it, each query in the form its subscription stored, answered by the Star. */
const catchUpCall = (client: NebulaClientTest, name: string, requests: CatchUpRequest[], version = VERSION) =>
  client.lmz.callAsync('STAR', name, client.ctn<StarTest>().resources.catchUp(version, requests.map((r) =>
    'query' in r ? { ...r, query: storedFormOf('current', r.query) } : r))) as Promise<CatchUpPage>;

describe('a tab that missed writes catches up from the moment it holds', () => {
  // MUTATION: answer every catch-up with `readWhole`, and the tab reads again from the start.
  it('a message dropped before delivery is followed by a catch-up, which ends where a tab that missed nothing is', async () => {
    const s = await star();
    const [tab, steady] = [await adminTab(s.star), await adminTab(s.star)];
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    using kept = steady.resources.subscribeCurrent(query); await kept.ready;
    const reads = firstReads(query);
    tab.dropPushes = 1;
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'one') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'two') });
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2));
    expect([...list.resourceIds!].sort()).toEqual([...kept.resourceIds!].sort());
    for (const id of kept.resourceIds!) expect(tab._heldForTest(id)).toEqual(steady._heldForTest(id));
    expect(catchUps(query)).toBe(1);
    expect(firstReads(query)).toBe(reads);
    tab[Symbol.dispose](); steady[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // In the lane because no running host sends a push out of order on demand: a message dropped on
  // arrival is the one way to make the next show a gap.
  // MUTATION: apply the rest of a message that shows a gap, and the second list and the resource
  // move while the catch-up is held.
  it('a message that shows a gap for one query is applied in no part, nor is any message behind it, and the catch-up brings both queries and a resource by id to one moment', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const other = uuid();
    await s.admin.orgTree.ensureNode(other, ROOT_NODE_ID, 'other', 'Other');
    const [qa, qb, r] = [s.at(s.team), s.at(other), uuid()];
    const v1 = await write(s.admin, { [r]: child(s.parent, ROOT_NODE_ID, 'r one') });
    using listA = tab.resources.subscribeCurrent(qa);
    using listB = tab.resources.subscribeCurrent(qb);
    using byId = tab.resources.subscribe('Child', r);
    await Promise.all([listA.ready, listB.ready, byId.snapshot]);
    // The first commit, to the first list alone, is lost on its way to the tab.
    tab.dropPushes = 1;
    const lost = uuid();
    await write(s.admin, { [lost]: child(s.parent, s.team, 'lost') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    // The next touches both lists and the resource, and shows the first list a gap.
    const held = holdCalls(tab, 1)(1);
    const [inA, inB, behind] = [uuid(), uuid(), uuid()];
    const v2 = await write(s.admin, {
      [inA]: child(s.parent, s.team, 'a'), [inB]: child(s.parent, other, 'b'),
      [r]: { op: 'update', ifUnchangedSince: v1, value: { parent: s.parent, label: 'r two' } },
    });
    await held.reached;
    const received = tab.pushes.length;
    await write(s.admin, { [behind]: child(s.parent, other, 'behind') });
    await vi.waitFor(() => expect(tab.pushes.length).toBe(received + 1));
    expect([listA.resourceIds, listB.resourceIds, tab._heldForTest(r)?.meta.validFrom]).toEqual([[], [], v1]);
    held.release();
    await vi.waitFor(() => expect(tab._heldForTest(r)?.meta.validFrom).toBe(v2));
    expect([[...listA.resourceIds!].sort(), [...listB.resourceIds!].sort()]).toEqual([[lost, inA].sort(), [inB, behind].sort()]);
    expect([catchUps(qa), catchUps(qb)]).toEqual([1, 1]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: send a catch-up per query, and two requests go.
  it('one request names two queries at different moments and of different types, and one page brings each to its own write', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const children = s.at(s.team);
    const parents: QueryDescriptor = { typeName: 'Parent', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true };
    using a = tab.resources.subscribeCurrent(children); await a.ready;
    // A write neither query holds moves the host past the first query's moment.
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID, 'elsewhere') });
    using b = tab.resources.subscribeCurrent(parents); await b.ready;
    tab.dropPushes = 2;
    const [c, p] = [uuid(), uuid()];
    await write(s.admin, { [c]: child(s.parent, s.team, 'c') });
    await write(s.admin, { [p]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p2' } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(a.resourceIds).toContain(c));
    await vi.waitFor(() => expect(b.resourceIds).toContain(p));
    const both = [storedHashOf('current', children), storedHashOf('current', parents)];
    expect(entries.filter((e) => e.message === 'catch up' && both.every((h) => (e.data?.queries as string[]).includes(h)))).toHaveLength(1);
    const pages = answered(children);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.queries[both[0]!]).toEqual([c]);
    expect(pages[0]!.queries[both[1]!]).toEqual([p]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: split a moment across pages, or let the first page run on, and its moment is no
  // write's. Apply each page as its own step, and the tab holds the first page's result while it
  // waits for the second.
  it('past 2 MB arrives in pages, each ending at a moment, and the tab applies none of them until the last is in', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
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
    // The first page is in, since the tab is asking for the second: it holds nothing it brought.
    expect(list.resourceIds).toEqual([]);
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
    using list = tab.resources.subscribeCurrent(query); await list.ready;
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
    using a = tab.resources.subscribeCurrent(children); await a.ready;
    using b = tab.resources.subscribeCurrent(parents); await b.ready;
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
    expect([[...(first!.queries[storedHashOf('current', children)] as string[])].sort(), first!.queries[storedHashOf('current', parents)]])
      .toEqual([[c1, c3].sort(), [p2]]);
    expect(a.resourceIds!.sort()).toEqual([c1, c3].sort());
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: take writes landing between a catch-up's pages as written before it, and the tab ends
  // short of the fresh read.
  it('with commits between its pages and after its last, ends equal to a fresh read with no first read', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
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
    const fresh = await tab.resources.queryCurrent(query);
    await vi.waitFor(() => expect([...list.resourceIds ?? []].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort()));
    expect(list.resourceIds).toHaveLength(6);
    expect(firstReads(query)).toBe(reads);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: count only the rows that match toward a page, and the writes elsewhere fit one page.
  it('past 2 MB of writes no query holds sends a page with `hasMore` and nothing to apply, and the tab ends at the host\'s latest', async () => {
    const s = await star();
    const other = uuid();
    await s.admin.orgTree.ensureNode(other, ROOT_NODE_ID, 'other', 'Other');
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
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
    expect(pages[0]!.queries[storedHashOf('current', query)]).toEqual([]);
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
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    expect(list.resourceIds).toHaveLength(1);
    tab.dropPushes = 1;
    await s.admin.orgTree.revokePermission(s.team, sub);
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0)); // the denial was sent, and dropped
    await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(endedAt(list)).toBe(s.team));
    expect(list.resourceIds).toBeUndefined();
    expect(answered(query).at(-1)!.queries[storedHashOf('current', query)]).toBe('denied');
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
    expect(page!.queries[storedHashOf('current', query)]).toEqual({ deniedNodes: [s.team] });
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
    expect(page.queries[storedHashOf('current', query)]).toEqual({ readWhole: true });
    expect(page.queries[storedHashOf('current', other)]).toEqual({ readWhole: true });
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
    using list = tab.resources.subscribeCurrent(query); await list.ready;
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
    await s.admin.orgTree.ensureNode(s.team, ROOT_NODE_ID, 'team', 'Team');
    await write(s.admin, { [s.parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    const after = uuid();
    await write(s.admin, { [after]: child(s.parent, s.team, 'after') });
    tab.connect();
    await vi.waitFor(() => expect(list.resourceIds).toEqual([after]));
    expect(answered(query).at(-1)!.queries[storedHashOf('current', query)]).toBe('readWhole');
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
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    tab.dropPushes = 2;
    const own = await tab.resources.transaction({ [id]: { op: 'update', typeName: 'Child', ifUnchangedSince: created, value: { parent: s.parent, label: 'r', at: new Date('2026-11-25T00:00:00.000Z') } } } as never);
    expect(own.kind).toBe('committed');
    const ownAt = (own as { validFrom?: string; results?: Record<string, { validFrom: string }> }).results?.[id]?.validFrom
      ?? (await s.admin.resources.read('Child', id))!.meta.validFrom;
    await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: ownAt, value: { parent: s.parent, label: 'r' } } });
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
   * Two lists holding X: `inTeam` at the team, which misses the write giving X a key, and `all` at
   * the root, whose first read comes after it and holds X with its key. The next write takes the key
   * away and shows `inTeam` its gap, so the tab catches up from `inTeam`'s moment before the key,
   * while it holds X with it; `afterwards` runs once that catch-up's request is held, and the
   * request is answered after it.
   */
  async function sharedAndBehind(
    afterwards: (s: Awaited<ReturnType<typeof star>>, tab: NebulaClientTest, calls: (n: number) => HeldCall) => Promise<void>,
    also: number[] = [],
  ) {
    const s = await star();
    const tab = await adminTab(s.star);
    const x = uuid();
    const created = await write(s.admin, { [x]: child(s.parent, s.team, 'x') });
    const inTeam = tab.resources.subscribeCurrent(s.at(s.team)); await inTeam.ready;
    tab.dropPushes = 1;
    const keyed = await write(s.admin, { [x]: { op: 'update', ifUnchangedSince: created, value: { parent: s.parent, label: 'x', at: new Date('2026-11-25T00:00:00.000Z') } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const all = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID)); await all.ready;
    expect('at' in (tab._heldForTest(x)!.value as object)).toBe(true);
    const calls = holdCalls(tab, 1, ...also);
    await write(s.admin, { [x]: { op: 'update', ifUnchangedSince: keyed, value: { parent: s.parent, label: 'x' } } });
    await calls(1).reached;
    await afterwards(s, tab, calls);
    calls(1).release();
    return {
      s, tab, x, all, inTeam, calls,
      [Symbol.dispose]() { all[Symbol.dispose](); inTeam[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose](); },
    };
  }

  // MUTATION: apply every patch whatever `previousValidFrom` says, and `inTeam`'s patch, cut from X
  // before its key, leaves the key on the copy `all` read.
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
      write(s.admin, { [z]: { op: 'delete', ifUnchangedSince: (await s.admin.resources.read('Child', z))!.meta.validFrom } });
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
    // A later write is the barrier: the tab applies its push only after every step queued before it,
    // run 1's included, so the list is not read before a step that would put Z back.
    const after = uuid();
    await write(run.s.admin, { [after]: child(run.s.parent, ROOT_NODE_ID, 'after') });
    await vi.waitFor(() => expect(run.all.resourceIds).toContain(after));
    const fresh = await run.tab.resources.queryCurrent(run.s.at(ROOT_NODE_ID));
    expect([...run.all.resourceIds!].sort()).toEqual(fresh.snapshots.map((x) => x.resourceId).sort());
    expect(run.all.resourceIds).not.toContain(z);
  });

  // A catch-up's request lost as the socket closed, and a first read's: the reconnect is not
  // reported as a loss, so only the client knows to ask again.
  // MUTATION: do not restart a catch-up asking on a reconnect, or let a replaced run or read keep its
  // hold, and the lists apply nothing again.
  it('a reconnect sends again a catch-up and a first read whose answers never came, and the lists move on', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    using list = tab.resources.subscribeCurrent(s.at(s.team)); await list.ready;
    tab.dropPushes = 1;
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'missed') });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const lost = holdCalls(tab, 1, 2);
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'next') });
    await lost(1).reached;   // the catch-up, never answered
    using reading = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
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
    using list = tab.resources.subscribeCurrent(s.at(s.team)); await list.ready;
    await (runInDurableObject as any)((env as any).STAR.getByName(s.star), (_i: unknown, c: DurableObjectState) => {
      c.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, addressOfClient(tab));
    });
    const other = await adminTab(s.star);
    const held = Array.from({ length: 200 }, (_, i) =>
      other.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } }));
    await Promise.all(held.map((q) => q.ready));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(answered(s.at(s.team)).at(-1)?.queries[storedHashOf('current', s.at(s.team))]).toBe('refused'));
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
    using list = tab.resources.subscribeCurrent(s.at(s.team)); await list.ready;
    const lost = holdCalls(tab, 1);
    const gone = tab.resources.subscribeCurrent(s.at(ROOT_NODE_ID));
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
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    tab.dropPushes = 1;
    const id = uuid();
    const tags = new Map([['q1', 3]]);
    await write(s.admin, { [id]: { op: 'create', typeName: 'Child', nodeId: s.team, value: {
      parent: s.parent, label: 'rich', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, tags, same: tags,
    } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    tab._restoreSubscriptionsForTest();
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    expect(answered(query).at(-1)!.queries[storedHashOf('current', query)]).toEqual([id]);
    const host = await tab.resources.read('Child', id);
    expect(tab._heldForTest(id)).toEqual(host);
    expect(tab._heldForTest(id)!.value.same).toBe(tab._heldForTest(id)!.value.tags);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('what a catch-up writes', () => {
  // MUTATION: rewrite every row on every request, and the standing rows cost writes.
  it('with its rows standing and its claims unchanged, a catch-up writes no row', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    const moment = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    expect(await rowsWritten(s.star, () => catchUpCall(tab, s.star, [{ query, moment }]))).toBe(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: skip the cap for a row a catch-up writes, and the 201st registers.
  it('a query whose absent row would pass the cap is refused alone, and the request\'s other query is answered', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const held: Array<{ [Symbol.dispose](): void; ready: Promise<void> }> = [];
    for (let i = 0; i < 200; i++) held.push(tab.resources.subscribeCurrent({ typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': `l${i}` } }) as never);
    await Promise.all(held.map((q) => q.ready));
    const moment = await write(s.admin, { [uuid()]: child(s.parent, s.team) });
    const past: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'one too many' } };
    const standing: QueryDescriptor = { typeName: 'Child', nodeId: s.team, filter: { 'value.parent': s.parent, 'value.label': 'l0' } };
    const page = await catchUpCall(tab, s.star, [{ query: past, moment }, { query: standing, moment }]);
    expect((page.queries[storedHashOf('current', past)] as { refused: Error }).refused.message).toMatch(/already has 200 different live queries at this node/);
    expect(page.queries[storedHashOf('current', standing)]).toEqual({ patch: {} });
    expect(await rowsOf(s.star, addressOfClient(tab), 'query')).toBe(200);
    for (const q of held) q[Symbol.dispose]();
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

/** Rows the Star holds for `resourceId` at the client's address. */
async function resourceRows(name: string, clientAddress: string, resourceId: string): Promise<number> {
  return (runInDurableObject as any)((env as any).STAR.getByName(name), (_i: unknown, c: DurableObjectState) =>
    c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? AND kind = 'resource' AND topic = ?`,
      clientAddress, resourceId).toArray()[0].n as number);
}

/** The catch-ups a client sent naming `resourceId` by id, from its own debug line. */
const catchUpsNaming = (resourceId: string) => entries.filter((e) =>
  e.namespace === 'lumenize.nebula-client' && e.message === 'catch up' && (e.data?.resources as string[] | undefined)?.includes(resourceId)).length;

describe('a catch-up names each resource the tab holds by id', () => {
  // These send requests no page of ours builds on demand, a version that is no snapshot's or a
  // member to be read once with nothing refused, and read the `Subscriptions` rows they leave.
  // MUTATION: answer every member whole, and the first answer is no patch. Second: patch from a
  // version to a tombstone, and the deleted resource is answered a patch.
  it('a member is answered a patch from the version it names, nothing when that is current, whole when it is no snapshot\'s, and its tombstone once deleted', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const id = uuid();
    const v1 = await write(s.admin, { [id]: child(s.parent, s.team, 'one') });
    const v2 = await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: v1, value: { parent: s.parent, label: 'two' } } });
    const patched = (await catchUpCall(tab, s.star, [{ resourceId: id, validFrom: v1 }])).resources?.[id];
    expect(patched && 'patch' in patched ? patched.previousValidFrom : patched).toBe(v1);
    expect((patched as { patch: unknown[] }).patch.length).toBeGreaterThan(0);
    expect((await catchUpCall(tab, s.star, [{ resourceId: id, validFrom: v2 }])).resources).toEqual({});
    const whole = (await catchUpCall(tab, s.star, [{ resourceId: id, validFrom: '2000-01-01T00:00:00.000Z' }])).resources?.[id];
    expect(whole && 'snapshot' in whole ? whole.snapshot?.meta.validFrom : whole).toBe(v2);
    const v3 = await write(s.admin, { [id]: { op: 'delete', ifUnchangedSince: v2 } });
    const tombstone = (await catchUpCall(tab, s.star, [{ resourceId: id, validFrom: v2 }])).resources?.[id];
    expect(tombstone && 'snapshot' in tombstone ? [tombstone.snapshot?.meta.validFrom, tombstone.snapshot?.meta.deleted] : tombstone).toEqual([v3, true]);
    expect(await resourceRows(s.star, addressOfClient(tab), id)).toBe(1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: keep the row of a member whose node the caller no longer reads.
  it('a member whose node the caller no longer reads is answered its node in `deniedNodes`, and the host drops its row', async () => {
    const s = await star();
    const { client: tab, sub } = await member(s, s.team);
    const id = uuid();
    const v1 = await write(s.admin, { [id]: child(s.parent, s.team) });
    using held = tab.resources.subscribe('Child', id); await held.snapshot;
    const address = addressOfClient(tab);
    expect(await resourceRows(s.star, address, id)).toBe(1);
    // A revoke leaves a resource's rows alone: the next commit to the resource, or a catch-up,
    // finds the caller shut out.
    await s.admin.orgTree.revokePermission(s.team, sub);
    expect(await resourceRows(s.star, address, id)).toBe(1);
    const page = await catchUpCall(tab, s.star, [{ resourceId: id, validFrom: v1 }]);
    expect(page.resources?.[id]).toEqual({ deniedNodes: [s.team] });
    expect(await resourceRows(s.star, address, id)).toBe(0);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: write the row for a read-once member. Second: patch a read-once member from the
  // version it names, and it is answered no snapshot.
  it('a member marked to be read once is answered whole and writes no row, and a held member\'s absent row is written', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const [once, held] = [uuid(), uuid()];
    const v1 = await write(s.admin, { [once]: child(s.parent, s.team, 'once'), [held]: child(s.parent, s.team, 'held') });
    const v2 = await write(s.admin, { [once]: { op: 'update', ifUnchangedSince: v1, value: { parent: s.parent, label: 'once more' } } });
    const page = await catchUpCall(tab, s.star, [{ resourceId: once, validFrom: v1, readOnce: true }, { resourceId: held, validFrom: v1 }]);
    const read = page.resources?.[once];
    expect(read && 'snapshot' in read ? read.snapshot?.meta.validFrom : read).toBe(v2);
    expect(page.resources?.[held]).toBeUndefined();
    const address = addressOfClient(tab);
    expect([await resourceRows(s.star, address, once), await resourceRows(s.star, address, held)]).toEqual([0, 1]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // `lost` names a version of an id the host holds nothing of, the shape a host wiped since leaves.
  // MUTATION: answer only a member the host holds a snapshot of, and no row is written.
  it('a member named with no version, and one naming a version the host does not hold, are answered null and leave a row, so the create is pushed', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const [fresh, lost] = [uuid(), uuid()];
    const page = await catchUpCall(tab, s.star, [{ resourceId: fresh }, { resourceId: lost, validFrom: '2000-01-01T00:00:00.000Z' }]);
    expect(page.resources).toEqual({ [fresh]: { snapshot: null }, [lost]: { snapshot: null } });
    const address = addressOfClient(tab);
    expect([await resourceRows(s.star, address, fresh), await resourceRows(s.star, address, lost)]).toEqual([1, 1]);
    const from = tab.pushes.length;
    await write(s.admin, { [fresh]: child(s.parent, s.team, 'made') });
    await vi.waitFor(() => expect(after(tab, from).some((m) => m.resources[fresh] !== undefined)).toBe(true));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: answer members by id on a page with `hasMore`, and the first page carries them.
  // Second: apply each page as its own step, and the tab holds the first page's result while it
  // waits for the second.
  it('a first page that stops short answers no member by id, the tab moves nothing until the last, and a resource moved back from a node the caller cannot read arrives current', async () => {
    const s = await star();
    const { client: tab } = await member(s, s.team);
    const hidden = uuid();
    await s.admin.orgTree.ensureNode(hidden, ROOT_NODE_ID, 'hidden', 'Hidden');
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    // A Parent the tab holds by id alone, since its list holds Children.
    const r = uuid();
    const v1 = await write(s.admin, { [r]: { op: 'create', typeName: 'Parent', nodeId: s.team, value: { name: 'here' } } });
    using byId = tab.resources.subscribe('Parent', r); await byId.snapshot;
    expect(list.resourceIds).not.toContain(r);
    const seen: string[] = [];
    const apply = tab.applyResourceUpdate.bind(tab);
    vi.spyOn(tab, 'applyResourceUpdate').mockImplementation((type, id, result, from) => {
      if (id === r && result && !(result instanceof Error) && 'meta' in result) seen.push(result.meta.validFrom);
      apply(type, id, result, from);
    });
    // r's denial and three large writes are dropped. The move back sends the tab nothing, since the
    // denial took its row, and the fourth large write's message, with moments alone, sets off the
    // catch-up. Three large writes pass 2 MB, so its first page stops short.
    tab.dropPushes = 4;
    const v2 = await write(s.admin, { [r]: { op: 'move', ifUnchangedSince: v1, nodeId: hidden } });
    for (let i = 0; i < 3; i++) await write(s.admin, { [uuid()]: child(s.parent, s.team, `${i}:${big(900_000)}`) });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const v3 = await write(s.admin, { [r]: { op: 'move', ifUnchangedSince: v2, nodeId: s.team } });
    const held = holdSecondPage(tab);
    await write(s.admin, { [uuid()]: child(s.parent, s.team, `3:${big(900_000)}`) });
    await held.reached;
    expect(answered(query)[0]!.hasMore).toBe(true);
    expect([list.resourceIds, tab._heldForTest(r)?.meta.validFrom]).toEqual([[], v1]);
    held.release();
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(4));
    expect(tab._heldForTest(r)?.meta.validFrom).toBe(v3);
    expect(seen).not.toContain(v2);
    // The same request from the tab's own moment, page by page, as the server answers it.
    const first = await catchUpCall(tab, s.star, [{ query, moment: v2 }, { resourceId: r, validFrom: v1 }]);
    expect([first.hasMore, first.resources]).toEqual([true, undefined]);
    const last = await catchUpCall(tab, s.star, [{ query, moment: first.moment }, { resourceId: r, validFrom: v1 }]);
    expect(last.hasMore).toBeUndefined();
    const answer = last.resources?.[r];
    expect(answer && 'patch' in answer ? answer.previousValidFrom : answer).toBe(v1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);

  // A page's catch-up carries its version at its own mesh node, so no page of ours sends one with
  // none naming an app's resource on demand. The tab holds the id from a subscribe under a platform
  // type's name made while nothing held it, which a call with no version may make, and the id is
  // then created as a Child. A gap in the tree the tab holds sets off each catch-up. MUTATION: gate a member by id by `request.query?.typeName` alone, and the
  // resource arrives. Second: only log the refusal, and the next catch-up names the member again.
  it('a catch-up with no ontology version that names an app type\'s resource by id is refused in that member\'s answer and writes nothing, and the member ends', async () => {
    const s = await star();
    const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), s.star, s.star, adminOf.get(s.star)!, '', { random: () => 0 });
    await tab.holdTree();
    const id = uuid();
    using held = tab.resources.subscribe('_About', id);
    expect(await held.snapshot).toBeNull();
    const v1 = await write(s.admin, { [id]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(tab._heldForTest(id)?.meta.validFrom).toBe(v1));

    let page: CatchUpPage | undefined;
    expect(await rowsWritten(s.star, async () => { page = await catchUpCall(tab, s.star, [{ resourceId: id }], ''); })).toBe(0);
    const answer = page!.resources?.[id];
    expect(answer && 'refused' in answer ? answer.refused.name : answer).toBe('InvalidArgumentError');
    expect((answer as { refused: Error }).refused.message).toMatch(/carries no ontology version reaches only the platform's types, and 'Child' is not one/);

    // A gap in the tree's messages: its first change is dropped, and the second names a moment the
    // tab never held.
    const gap = async () => {
      tab.dropPushes = 1;
      await s.admin.orgTree.ensureNode(uuid(), ROOT_NODE_ID, `n-${uuid().slice(0, 8)}`, 'Dropped');
      await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
      const node = uuid();
      await s.admin.orgTree.ensureNode(node, ROOT_NODE_ID, `n-${uuid().slice(0, 8)}`, 'Seen');
      await vi.waitFor(() => expect(tab.tree?.[node]).toBeDefined());
    };
    // Each gap's dropped node arrives only by its catch-up's step, so it has been applied by then.
    await gap();
    expect(catchUpsNaming(id)).toBe(1);
    await gap();
    expect(catchUpsNaming(id)).toBe(1);
    expect(held.readError?.name).toBe('InvalidArgumentError');
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // A running stack answers `readWhole` for a subtree past a page entering, or a moment before the
  // host's oldest, which no page of ours builds on demand, so the patch for one query is made to
  // throw. MUTATION: apply the read in a step of its own after the catch-up's, and one list
  // changes while the other still lacks what it read.
  it('a member answered `readWhole` is read, and that read, the patches, and every message put off meanwhile apply in one step', async () => {
    const s = await star();
    const tab = await adminTab(s.star);
    const children = s.at(s.team);
    const parents: QueryDescriptor = { typeName: 'Parent', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true };
    using a = tab.resources.subscribeCurrent(children); await a.ready;
    using b = tab.resources.subscribeCurrent(parents); await b.ready;
    tab.dropPushes = 2;
    const [c1, p1] = [uuid(), uuid()];
    await write(s.admin, { [c1]: child(s.parent, s.team, 'missed') });
    await write(s.admin, { [p1]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'missed' } } });
    await vi.waitFor(() => expect(tab.dropPushes).toBe(0));
    const original = Resources.prototype.patchOf;
    vi.spyOn(Resources.prototype, 'patchOf').mockImplementation(function (this: Resources, changes) {
      if (changes.some((c) => c.resourceId === c1)) throw new Error('a patch made to throw, in a test');
      return original.call(this, changes);
    });
    // Each list records what the other held when it changed.
    const bWhenA: string[][] = [];
    const aWhenB: string[][] = [];
    a.onChange(() => bWhenA.push([...b.resourceIds!].sort()));
    b.onChange(() => aWhenB.push([...a.resourceIds!].sort()));
    // Call 1 is the catch-up's page, call 2 the read of the list answered `readWhole`.
    const read = holdCalls(tab, 2)(2);
    tab._restoreSubscriptionsForTest();
    await read.reached;
    expect(answered(children).at(-1)!.queries[storedHashOf('current', children)]).toBe('readWhole');
    const [c2, p2] = [uuid(), uuid()];
    await write(s.admin, { [c2]: child(s.parent, s.team, 'meanwhile') });
    await write(s.admin, { [p2]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'meanwhile' } } });
    expect([bWhenA, aWhenB]).toEqual([[], []]);
    read.release();
    const finalA = [c1, c2].sort();
    const finalB = [s.parent, p1, p2].sort();
    await vi.waitFor(() => expect([[...a.resourceIds!].sort(), [...b.resourceIds!].sort()]).toEqual([finalA, finalB]));
    expect([bWhenA[0], aWhenB[0]]).toEqual([finalB, finalA]);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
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
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const read = entries.find((e) => e.message === 'first read' && e.data?.queryHash === storedHashOf('current', query))!;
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
    using list = tab.resources.subscribeCurrent(query); await list.ready;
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

  // MUTATION: send a tree change no patch for the lists whose subtree it altered, and the Child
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
    const seen = tab.pushes.length;
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toEqual([id]));
    expect(Object.keys((after(tab, seen)[0]!.pushes[storedHashOf('current', s.at(s.team))] as { patch: object }).patch)).toEqual([id]);
    await s.admin.orgTree.removeEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toEqual([]));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: count a node as entering whether or not it was already under the query's node, and
  // the second path sends the list every Child it already holds.
  it('a second path to a node already under the query\'s node sends that query nothing', async () => {
    const s = await star();
    const [kid, mid] = [uuid(), uuid()];
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    await s.admin.orgTree.ensureNode(mid, s.team, 'mid', 'Mid');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, kid) });
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const seen = tab.pushes.length;
    await s.admin.orgTree.addEdge(mid, kid);
    // The barrier: a write the list does hear, after the edge.
    const next = uuid();
    await write(s.admin, { [next]: child(s.parent, s.team) });
    await vi.waitFor(() => expect(list.resourceIds).toContain(next));
    expect(after(tab, seen).filter((m) => m.pushes[storedHashOf('current', query)] !== undefined)).toHaveLength(1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: leave a deleted node's resources in the lists above it, and the delete sends nothing;
  // skip the re-check at a delete, and the admin's list at the node is told nothing.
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
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    const sent = after(tab, seen)[0]!.pushes;
    expect((sent[storedHashOf('current', s.at(s.team))] as { patch: unknown }).patch).toEqual({ [id]: null });
    expect(sent[storedHashOf('current', s.at(kid))]).toEqual({ deniedNodes: [kid] });
    await vi.waitFor(() => expect(above.resourceIds).toEqual([]));
    await s.admin.orgTree.undeleteNode(kid);
    await vi.waitFor(() => expect(above.resourceIds).toEqual([id]));
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The member reads `below` through a grant at `team`, by way of `kid`. Deleting `kid` leaves
  // `below` with no path up, and nothing is written afterwards.
  // MUTATION: re-check only the lists at the node as the tree now holds it, and a list beneath a
  // deleted node, which the tree no longer reaches from it, is told nothing.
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
    await vi.waitFor(() => expect(after(tab, seen)).toHaveLength(1));
    expect(after(tab, seen)[0]!.pushes[storedHashOf('current', query)]).toEqual({ deniedNodes: [below] });
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // Two thousand small Children sit at a node that an edge then brings under the list's node.
  // MUTATION: send a message past 256 KiB whole, and no catch-up follows it.
  it('a subtree of 2,000 resources entering arrives as a message of moments, then a catch-up, and the tab ends holding them all', async () => {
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
    const [seen, reads] = [tab.pushes.length, firstReads(query)];
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(2000), { timeout: 30_000 });
    expect(Object.keys(after(tab, seen)[0]!.pushes[storedHashOf('current', query)]!)).toEqual(['previousMoment']);
    expect(catchUps(query)).toBe(1);
    expect(firstReads(query)).toBe(reads);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // MUTATION: build a catch-up's patch however large the subtree that entered, and the tab reads
  // nothing again.
  it('a subtree past one page entering has the tab read the list again from its start', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    for (let i = 0; i < 3; i++) await write(s.admin, { [uuid()]: child(s.parent, elsewhere, big(700_000)) });
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    using list = tab.resources.subscribeCurrent(query);
    await list.ready;
    const reads = firstReads(query);
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(3), { timeout: 30_000 });
    expect(firstReads(query)).toBe(reads + 1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });

  // The ids are chosen so the read's order is known: the large rows first, then the row at the
  // node the edge brings in, which a page reading today's tree would carry.
  // MUTATION: read every page through today's tree, and the second page carries the row the edge
  // brought, which then arrives twice.
  it('a first read paging across an edge change reads each page through the tree as it stood when it began, and the change arrives once, by its own push', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const stamp = uuid().slice(0, 8);
    const large = [1, 2, 3].map((n) => `${stamp}-0000-4000-8000-00000000000${n}`);
    for (const id of large) await write(s.admin, { [id]: child(s.parent, s.team, big(700_000)) });
    const brought = `${stamp}-ffff-4fff-8fff-ffffffffffff`;
    await write(s.admin, { [brought]: child(s.parent, elsewhere) });
    const tab = await adminTab(s.star);
    const query = s.at(s.team);
    const held = holdSecondPage(tab);
    using list = tab.resources.subscribeCurrent(query);
    await held.reached;
    const seen = tab.pushes.length;
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    held.release();
    await list.ready;
    const second = await vi.mocked(tab.lmz.callAsync).mock.results[1]!.value as { snapshots: Array<{ resourceId: string }> };
    expect(second.snapshots.map((x) => x.resourceId)).toEqual([large[2]]);
    await vi.waitFor(() => expect([...list.resourceIds!].sort()).toEqual([...large, brought].sort()));
    const carrying = after(tab, seen).filter((m) => brought in ((m.pushes[storedHashOf('current', query)] as { patch?: object } | undefined)?.patch ?? {}));
    expect(carrying).toHaveLength(1);
    tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  });
});

describe('a catch-up reads through the tree as it stood', () => {
  /** One page of a catch-up for `query` from `moment`, asked on the wire as `client`. */
  const catchUp = async (s: Awaited<ReturnType<typeof star>>, client: NebulaClientTest, query: QueryDescriptor, moment: string) => {
    const page = await client.lmz.callAsync('STAR', s.star,
      (client.ctn<StarTest>() as any).resources.catchUp(VERSION, [{ query: storedFormOf('current', query), moment }])) as CatchUpPage;
    return { page, entry: page.queries[storedHashOf('current', query)] as { patch: Record<string, unknown> } };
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

  // MUTATION: read a catch-up through today's tree alone, and nothing is sent for a Child nobody
  // wrote: neither the edge removed nor the node deleted takes it out of the tab's list.
  it.each(['an edge removed', 'a node deleted'])('%s in the gap takes out what sat beneath it', async (what) => {
    const { s, kid, id, moment, query } = await withKid();
    if (what === 'an edge removed') await s.admin.orgTree.removeEdge(s.team, kid);
    else await s.admin.orgTree.deleteNode(kid);
    expect((await catchUp(s, s.admin, query, moment)).entry).toEqual({ patch: { [id]: null } });
    s.admin[Symbol.dispose]();
  });

  it('a node created in the gap with a resource brings the resource whole', async () => {
    const s = await star();
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const id = uuid();
    await write(s.admin, { [id]: child(s.parent, kid, 'new') });
    const { entry } = await catchUp(s, s.admin, s.at(s.team), moment);
    expect(Object.keys(entry.patch)).toEqual([id]);
    expect((entry.patch[id] as { value: { label: string } }).value.label).toBe('new');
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
    const { entry } = await catchUp(s, s.admin, query, moment);
    expect(Object.keys(entry.patch)).toEqual([id]);
    expect((entry.patch[id] as { meta: { nodeId: string } }).meta.nodeId).toBe(kid);
    s.admin[Symbol.dispose]();
  });

  // MUTATION: patch from each tree change in the gap rather than from the two ends, and a change
  // undone inside the gap is sent.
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
      expect((await catchUp(s, s.admin, query, from)).entry).toEqual({ patch: {} });
    }
    expect((await catchUp(s, s.admin, query, moment)).entry).toEqual({ patch: {} });
    s.admin[Symbol.dispose]();
  });

  // Past 2 MB of writes ends the first page at their moment, before the edge was added.
  // MUTATION: compare against today's tree where the page's own moment belongs, and the first page
  // brings the Child the edge moved, which the second page then brings again.
  it('a tree change between two pages moves its results on the page whose moment it falls in', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const moved = uuid();
    const moment = await write(s.admin, { [moved]: child(s.parent, elsewhere) });
    const query = s.at(s.team);
    const together = [uuid(), uuid(), uuid()];
    await write(s.admin, Object.fromEntries(together.map((id) => [id, child(s.parent, s.team, big(900_000))])));
    await write(s.admin, { [uuid()]: child(s.parent, s.team, 'after') });
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    const first = await catchUp(s, s.admin, query, moment);
    expect(first.page.hasMore).toBe(true);
    expect(Object.keys(first.entry.patch).sort()).toEqual([...together].sort());
    const second = await catchUp(s, s.admin, query, first.page.moment);
    expect(second.page.hasMore).toBeUndefined();
    expect(Object.keys(second.entry.patch)).toContain(moved);
    s.admin[Symbol.dispose]();
  });

  // The member's grant at `team` came after `kid` moved out from under it. The first page ends
  // before the move, when `kid` still sat under `team`, and what was written at `kid` is in its gap.
  // MUTATION: test a result's node against the tree at the page's moment alone, and the member is
  // sent what was written at a node that has left.
  it('a member granted read after a node moved out is sent nothing at that node, from a catch-up naming a moment when it sat there', async () => {
    const s = await star();
    const kid = uuid();
    await s.admin.orgTree.ensureNode(kid, s.team, 'kid', 'Kid');
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    const secret = [uuid(), uuid(), uuid()];
    await write(s.admin, Object.fromEntries(secret.map((id) => [id, child(s.parent, kid, big(900_000))])));
    await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID, 'after') });
    await s.admin.orgTree.removeEdge(s.team, kid);
    const { client: tab } = await member(s, s.team);
    const first = await catchUp(s, tab, s.at(s.team), moment);
    expect(first.page.hasMore).toBe(true);
    expect(first.entry).toEqual({ patch: {} });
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

  // Past 2 MB of writes ends the first page before the Child at the moved node was last written,
  // so the page reads it as it then stood, by its key.
  // MUTATION: send what sits at a node that entered as it is now, and the first page carries a
  // version from after its own moment; pass over one written since at a node that left, and the
  // tab keeps it for good.
  it.each(['came under', 'left'])('a resource at a node that %s the query\'s node, written after the page\'s moment, is read as it stood', async (way) => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, way === 'left' ? s.team : ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const id = uuid();
    const first = await write(s.admin, { [id]: child(s.parent, elsewhere, 'old') });
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    if (way === 'left') await s.admin.orgTree.removeEdge(s.team, elsewhere);
    else await s.admin.orgTree.addEdge(s.team, elsewhere);
    await write(s.admin, Object.fromEntries([uuid(), uuid(), uuid()].map((big3) => [big3, child(s.parent, ROOT_NODE_ID, big(900_000))])));
    await write(s.admin, { [id]: { op: 'update', ifUnchangedSince: first, value: { parent: s.parent, label: 'new' } } as never });
    const { page, entry } = await catchUp(s, s.admin, s.at(s.team), moment);
    expect(page.hasMore).toBe(true);
    if (way === 'left') expect(entry).toEqual({ patch: { [id]: null } });
    else expect((entry.patch[id] as { value: { label: string } }).value.label).toBe('old');
    s.admin[Symbol.dispose]();
  });

  // The Child at the node that left has no current row there by the time the first page is read,
  // and a later page reads it through a tree the node has already left.
  // MUTATION: look only among current rows at a node that left, and the tab keeps the Child for good.
  it.each(['deleted', 'moved away'])('a resource at a node that left the query\'s node, %s after the page\'s moment, leaves on that page', async (how) => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, s.team, 'elsewhere', 'Elsewhere');
    const id = uuid();
    const first = await write(s.admin, { [id]: child(s.parent, elsewhere, 'old') });
    const moment = await write(s.admin, { [uuid()]: child(s.parent, ROOT_NODE_ID) });
    await s.admin.orgTree.removeEdge(s.team, elsewhere);
    await write(s.admin, Object.fromEntries([uuid(), uuid(), uuid()].map((big3) => [big3, child(s.parent, ROOT_NODE_ID, big(900_000))])));
    await write(s.admin, { [id]: (how === 'deleted'
      ? { op: 'delete', ifUnchangedSince: first }
      : { op: 'move', ifUnchangedSince: first, nodeId: ROOT_NODE_ID }) as never });
    const { page, entry } = await catchUp(s, s.admin, s.at(s.team), moment);
    expect(page.hasMore).toBe(true);
    expect(entry).toEqual({ patch: { [id]: null } });
    s.admin[Symbol.dispose]();
  });

  // The Child moved, in the gap, from the query's node to a node the gap also brought under it.
  // MUTATION: place it again with what sits at a node that entered, and it is sent whole beside the
  // version its patch was cut from.
  it('a resource moved in the gap to a node that came under the query\'s node is patched from the version the tab holds', async () => {
    const s = await star();
    const elsewhere = uuid();
    await s.admin.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    const id = uuid();
    const moment = await write(s.admin, { [id]: child(s.parent, s.team) });
    await s.admin.orgTree.addEdge(s.team, elsewhere);
    await write(s.admin, { [id]: { op: 'move', ifUnchangedSince: moment, nodeId: elsewhere } as never });
    const { entry } = await catchUp(s, s.admin, s.at(s.team), moment);
    expect(Array.isArray(entry.patch[id])).toBe(true);
    expect((entry as unknown as { previousValidFrom: Record<string, string> }).previousValidFrom).toEqual({ [id]: moment });
    s.admin[Symbol.dispose]();
  });

  // MUTATION: refuse a catch-up whose query's node the tree no longer holds, and the tab's list
  // ends refused where a tab that was there ends denied.
  it('a query at a node deleted in the gap is answered a denial', async () => {
    const { s, kid, moment } = await withKid();
    await s.admin.orgTree.deleteNode(kid);
    expect((await catchUp(s, s.admin, s.at(kid), moment)).page.queries[storedHashOf('current', s.at(kid))]).toEqual({ deniedNodes: [kid] });
    s.admin[Symbol.dispose]();
  });
});

describe('a batch\'s pages', () => {
  /** One call of a batch, as `tab` makes it. */
  const sync = (name: string, tab: NebulaClientTest, request: SyncRequest): Promise<SyncPage> =>
    tab.lmz.callAsync('STAR', name, tab.ctn<StarTest>().resources.sync(VERSION, request)) as Promise<SyncPage>;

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
