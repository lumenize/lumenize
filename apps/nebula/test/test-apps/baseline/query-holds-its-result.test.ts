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
import type { QueryDescriptor, PushMessage, WireOperationDescriptor } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, createSubject, uniqueStar, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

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

/** A Star with the ontology, its admin, one Parent, and a node `team` beneath the root. */
async function star() {
  const name = uniqueStar();
  const { client: admin, accessToken } = await adminClientAt(NebulaClientTest, new Browser(), name, name, 'admin@example.com');
  admin.callStarInstallOntology(name, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  const parent = uuid();
  const team = uuid();
  await admin.orgTree.createNode(team, ROOT_NODE_ID, 'team', 'Team');
  await write(admin, { [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
  const at = (nodeId: string): QueryDescriptor => ({ typeName: 'Child', nodeId, filter: { parent } });
  return { star: name, admin, accessToken, parent, team, at };
}

/** Another tab of the Star's admin. */
async function adminTab(name: string): Promise<NebulaClientTest> {
  return (await adminClientAt(NebulaClientTest, new Browser(), name, name, 'admin@example.com')).client;
}

/** A plain member of the Star holding `read` at `nodeId`. */
async function member(s: Awaited<ReturnType<typeof star>>, nodeId: string, email = `m-${uuid().slice(0, 8)}@example.com`) {
  await createSubject(new Browser(), s.star, s.accessToken, email);
  const { client, payload } = await createInvitedClient(NebulaClientTest, new Browser(), s.star, s.star, email);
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

/** Hold the second call `client` makes after this is armed, a read's second page, until `gate` resolves. */
function holdSecondPage(client: NebulaClientTest): { release: () => void; reached: Promise<void> } {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let reach!: () => void;
  const reached = new Promise<void>((r) => { reach = r; });
  const original = client.lmz.callAsync.bind(client.lmz);
  let calls = 0;
  vi.spyOn(client.lmz, 'callAsync').mockImplementation((async (...args: Parameters<typeof original>) => {
    calls++;
    if (calls === 2) { reach(); await gate; }
    return original(...args);
  }) as typeof original);
  return { release, reached };
}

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
    // Told it missed the patch, the list reads again and holds the big child.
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
  // MUTATION: name the host's previous moment as `previousMoment`, or drop the subscription row's
  // moment from it, and a push looks lost, so the tab reads again.
  it('through commits to the query, to another type and outside its node, and a second subscriber joining, it reads nothing again', async () => {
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
    // The tab comes back on a new socket and reads its list again, as a tab coming back does until a
    // catch-up replaces that read.
    await vi.waitFor(() => expect(firstReads(query)).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(list.resourceIds).toHaveLength(1));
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
  it('a send that throws leaves the moment written, so the next push has the tab read again', async () => {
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
    expect(firstReads(query)).toBe(reads + 1);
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

  // MUTATION: discard the messages a read held before `ready`, and the change between the pages
  // is lost; join the pages over an entry already at a later version, and it goes back.
  it('with writes between its pages, ends equal to a fresh read, an entry already at a later version kept', async () => {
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

  // MUTATION: read again for every stripped message held, and the count is above one; join a read
  // whose later page was denied, and the list holds the first page. The path is cut rather than the
  // grant revoked: a revoke sends the tab its denial, which the read holds and applies after it, so
  // the list would end empty either way, while a cut edge sends nothing (an edge change re-checks
  // no subscriber), so only the page's own denial can end the read denied.
  it('a stripped message held during it leads to exactly one more read, and a path cut between its pages ends it denied with nothing held', async () => {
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
    expect(firstReads(query)).toBe(reads + 1);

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

    const [one, two] = [await adminTab(s.star), await adminTab(s.star)];
    using q1 = one.resources.subscribeQuery(s.at(s.team)); await q1.ready;
    using q1again = two.resources.subscribeQuery(s.at(s.team)); await q1again.ready;
    expect(await rowsWritten(s.star, () => createAt(s.team))).toBe(baseCreate + 1);
    expect(await rowsWritten(s.star, () => update(seedTeam.id, seedTeam.at))).toBe(baseUpdate + 1);

    using q2 = one.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { parent: s.parent, label: 'c' } }); await q2.ready;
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

    const stale = (await adminClientAt(NebulaClientTest, new Browser(), s.star, s.star, 'admin@example.com', 'v0')).client;
    using old = stale.resources.subscribeQuery(s.at(s.team));
    await expect(old.ready).rejects.toMatchObject({ name: 'OntologyStaleError' });

    const tab = await adminTab(s.star);
    const held: Array<{ [Symbol.dispose](): void }> = [];
    for (let i = 0; i < 200; i++) {
      const q = tab.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { parent: s.parent, label: `l${i}` } });
      held.push(q);
    }
    await Promise.all(held.map((q) => (q as unknown as { ready: Promise<void> }).ready));
    const past = tab.resources.subscribeQuery({ typeName: 'Child', nodeId: s.team, filter: { parent: s.parent, label: 'one too many' } });
    await expect(past.ready).rejects.toThrow(/already has 200 different live queries at this node/);
    for (const q of held) q[Symbol.dispose]();
    denied[Symbol.dispose](); stale[Symbol.dispose](); tab[Symbol.dispose](); s.admin[Symbol.dispose]();
  }, 60_000);
});

// An edge change sends nothing today: the temporal org tree makes it a write with a moment.
describe('an edge change', () => {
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
