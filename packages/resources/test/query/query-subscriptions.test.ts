/**
 * A query subscription that takes a filter, through a real `NebulaClient` and the plane.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not
 * show on demand: a host's index catalogue, a push that was NOT sent, a row compiled before queries
 * took a filter, a type at its bound of two hundred live queries at one node, and a thousand resources in one
 * result. The `/live` scenario `query-by-filter` drives the same path through Nebula's pages with
 * two members, where the permission half is shown.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { canonicalQueryHash, MAX_LIVE_QUERIES_PER_TYPE } from '@lumenize/resources';
import type { QueryDescriptor } from '@lumenize/resources';
import { stringify } from '@lumenize/structured-clone';
import { PLATFORM } from '../../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../../mesh/test/support/login';
import { ONTOLOGY_VERSION, TYPES } from '../test-worker';

async function pageClient(login: Login, tab = 'tab1', version = ONTOLOGY_VERSION): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.${tab}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: version, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

/** Create a Deal and answer its id. */
async function deal(client: NebulaClient, value: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID();
  const outcome = await client.resources.transaction({ [id]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
  return id;
}

/** Replace a Deal's value, from the version the host holds. */
async function put(client: NebulaClient, id: string, value: Record<string, unknown>): Promise<void> {
  const current = await client.resources.read('Deal', id);
  const outcome = await client.resources.transaction({ [id]: { op: 'put', typeName: 'Deal', ifUnchangedSince: current!.meta.validFrom, value } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
}

async function remove(client: NebulaClient, id: string): Promise<void> {
  const current = await client.resources.read('Deal', id);
  const outcome = await client.resources.transaction({ [id]: { op: 'delete', typeName: 'Deal', ifUnchangedSince: current!.meta.validFrom } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
}

const rejection = async (ready: Promise<void>): Promise<string> => ready.then(() => 'resolved', (e: Error) => e.message);

/** A result's ids carry no order, so a test compares them sorted. */
const sorted = (ids: readonly string[]): string[] => [...ids].sort();

/** Create a Deal at `nodeId` and answer its id. */
async function dealAt(client: NebulaClient, nodeId: string, value: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID();
  const outcome = await client.resources.transaction({ [id]: { op: 'create', typeName: 'Deal', nodeId, value } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
  return id;
}

/** Move a Deal to `nodeId`, from the version the host holds. */
async function move(client: NebulaClient, id: string, nodeId: string): Promise<void> {
  const current = await client.resources.read('Deal', id);
  const outcome = await client.resources.transaction({ [id]: { op: 'move', typeName: 'Deal', ifUnchangedSince: current!.meta.validFrom, nodeId } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
}

/** The distinct live queries the host holds, by `queryHash`. */
function liveQueryHashes(universe: string): Promise<string[]> {
  return (runInDurableObject as any)(env.STAR.getByName(universe), (_instance: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec(`SELECT DISTINCT topic FROM Subscriptions WHERE kind = 'query' ORDER BY topic`).toArray().map((r) => r.topic as string));
}

/** A node under the root, made by `client`, which needs `write` at the root. */
async function nodeUnder(client: NebulaClient, parent: string, slug: string): Promise<string> {
  const id = crypto.randomUUID();
  await client.orgTree.ensureNode(id, parent, slug, slug);
  return id;
}

describe('a query subscription takes a filter', { timeout: 120000 }, () => {
  it('delivers the resources that match, and reruns only for a write that touches the result', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const acme = await deal(client, { title: 'Acme', stage: 'open', amount: 1500 });
    await deal(client, { title: 'Globex', stage: 'lead', amount: 9000 });

    using open = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open', 'value.amount': { $gt: 1000 } } });
    let pushes = 0;
    open.onChange(() => { pushes++; });
    await open.ready;
    expect(sorted(open.resourceIds!)).toEqual(sorted([acme]));
    const settled = async (expected: string[]) => {
      const before = pushes;
      await vi.waitFor(() => expect(pushes).toBeGreaterThan(before));
      expect(sorted(open.resourceIds!)).toEqual(sorted(expected));
    };

    // Entering: a new Deal that matches. Its id is known only once it is written, so the push is
    // waited for here and the ids checked after.
    const beforeEntering = pushes;
    const initech = await deal(client, { title: 'Initech', stage: 'open', amount: 2000 });
    await vi.waitFor(() => expect(pushes).toBeGreaterThan(beforeEntering));
    expect(sorted(open.resourceIds!)).toEqual(sorted([acme, initech]));

    // A write of the same type that matches neither before nor after sends nothing. The Deal that
    // enters next is the barrier: exactly one push arrives for the two writes.
    const quiet = pushes;
    const hooli = await deal(client, { title: 'Hooli', stage: 'lead', amount: 50 });
    await put(client, hooli, { title: 'Hooli', stage: 'lead', amount: 60 });
    const umbrella = await deal(client, { title: 'Umbrella', stage: 'open', amount: 3000 });
    await vi.waitFor(() => expect(sorted(open.resourceIds!)).toEqual(sorted([acme, initech, umbrella])));
    expect(pushes).toBe(quiet + 1);

    // Staying: a matching Deal written again moves to the end of the order.
    let wait = settled([initech, umbrella, acme]);
    await put(client, acme, { title: 'Acme renewal', stage: 'open', amount: 1600 });
    await wait;

    // Leaving: it no longer matches.
    wait = settled([umbrella, acme]);
    await put(client, initech, { title: 'Initech', stage: 'won', amount: 2000 });
    await wait;

    // Entering by an edit: the one that matched neither now matches.
    wait = settled([umbrella, acme, hooli]);
    await put(client, hooli, { title: 'Hooli', stage: 'open', amount: 6000 });
    await wait;

    // Deleted while matching.
    wait = settled([acme, hooli]);
    await remove(client, umbrella);
    await wait;
  });

  it('refuses a filter the engine refuses, and one no index can look up, by the engine\'s message', async () => {
    using client = await pageClient(await loginAt(uniqueScope()));
    await deal(client, { title: 'Acme', stage: 'open', owner: 'p1' });
    const refused = (query: QueryDescriptor) => rejection(client.resources.subscribeQuery(query).ready);

    expect(await refused({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.nope': 1 } })).toBe('Deal has no field "nope"');
    expect(await refused({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.scores': 1 } })).toBe('Deal.scores cannot be queried: it is a Map');
    expect(await refused({ typeName: 'Nope', nodeId: ROOT_NODE_ID, filter: {} })).toBe('The ontology has no type named "Nope"');
    expect(await refused({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.owner': 'p1' } })).toContain('This filter would read every current Deal');
    expect(await refused({ typeName: 'Deal', nodeId: ROOT_NODE_ID } as never)).toContain('A filter is an object of fields and conditions');
    // The shape every query had before it named a node, and a node the tree does not hold.
    expect(await refused({ typeName: 'Deal', filter: { 'value.stage': 'open' } } as never)).toContain('nodeId');
    const absent = crypto.randomUUID();
    expect(await refused({ typeName: 'Deal', nodeId: absent, filter: { 'value.stage': 'open' } })).toContain(absent);
    // Nothing was registered for any of them.
    using all = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} });
    await all.ready;
    expect(all.resourceIds).toHaveLength(1);
  });

  describe('an allowed scan', () => {
    const entries: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
    beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
    afterEach(() => clearDebugSink());

    it('runs, and the host logs the query that scans and no query an index serves', async () => {
      using client = await pageClient(await loginAt(uniqueScope()));
      const acme = await deal(client, { title: 'Acme', stage: 'open', owner: 'p1' });
      await deal(client, { title: 'Globex', stage: 'open', owner: 'p2' });
      const scanning: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.owner': 'p1' }, allowScan: true };
      using mine = client.resources.subscribeQuery(scanning);
      await mine.ready;
      expect(sorted(mine.resourceIds!)).toEqual(sorted([acme]));
      using open = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } });
      await open.ready;

      const logged = entries.filter((entry) => entry.namespace === 'nebula.Resources.query' && entry.message === 'query scans');
      expect(logged.map((entry) => [entry.data?.typeName, entry.data?.queryHash, entry.data?.allowScan]))
        .toEqual([['Deal', canonicalQueryHash(scanning), true]]);
    });
  });

  it('a write holding a value a query would read wrongly is refused, and writes nothing', async () => {
    using client = await pageClient(await loginAt(uniqueScope()));
    const id = crypto.randomUUID();
    const refusal = await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'Infinite', stage: 'open', amount: Infinity } },
    }).catch((e: Error & { resources?: unknown }) => e);
    expect((refusal as Error).name).toBe('TransactionRefusedError');
    expect(JSON.stringify((refusal as { resources?: unknown }).resources)).toContain('Deal.amount is Infinity, which a query cannot compare');
    using all = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} });
    await all.ready;
    expect(sorted(all.resourceIds!)).toEqual(sorted([]));
    // The same number where no query reaches is stored.
    await deal(client, { title: 'Scored', stage: 'open', scores: new Map([['k', Infinity]]) });
  });

  // MUTATION: count the type's live queries across the host, and the query at `a` is refused.
  it('holds a type to its bound of live queries at one node, counting queries and not subscribers', async () => {
    const universe = uniqueScope();
    const login = await loginAt(universe);
    using client = await pageClient(login);
    const query = (i: number): QueryDescriptor => ({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open', 'value.amount': { $gt: i } } });
    const held = Array.from({ length: MAX_LIVE_QUERIES_PER_TYPE }, (_, i) => client.resources.subscribeQuery(query(i)));
    await Promise.all(held.map((handle) => handle.ready));

    const capped = await client.resources.subscribeQuery(query(MAX_LIVE_QUERIES_PER_TYPE)).ready
      .then(() => undefined, (e: Error & { retryable?: true }) => e);
    expect(capped?.message)
      .toBe(`Deal already has ${MAX_LIVE_QUERIES_PER_TYPE} different live queries at this node, which is the most a type may have at one node. Filter one of them further in the page`);
    // Named, and with no `retryable`: only the page closing another query at the node helps.
    // MUTATION: make the cap's `QuotaExceededError` retryable, and the second element reds.
    expect([capped?.name, capped !== undefined && 'retryable' in capped]).toEqual(['QuotaExceededError', false]);
    // The bound is per node: the same type at another node is admitted.
    const a = await nodeUnder(client, ROOT_NODE_ID, 'a');
    using elsewhere = client.resources.subscribeQuery({ ...query(MAX_LIVE_QUERIES_PER_TYPE), nodeId: a });
    expect(await rejection(elsewhere.ready)).toBe('resolved');
    // Another subscriber to a query already live is admitted, and so is a query on another type.
    using second = await pageClient(login, 'tab2');
    using again = second.resources.subscribeQuery(query(0));
    await again.ready;
    using notes = client.resources.subscribeQuery({ typeName: 'Note', nodeId: ROOT_NODE_ID, filter: { 'value.board': crypto.randomUUID() } });
    await notes.ready;
    // Releasing one makes room for another.
    held[0]![Symbol.dispose]();
    again[Symbol.dispose]();
    await vi.waitFor(async () => {
      using retry = client.resources.subscribeQuery(query(MAX_LIVE_QUERIES_PER_TYPE + 1));
      expect(await rejection(retry.ready)).toBe('resolved');
    });
    for (const handle of held) handle[Symbol.dispose]();
  });

  // MUTATION: send the whole result on every change, and the message names every id; patch every
  // result the query holds, and the patch names more than the one written.
  it('sends a change to one result of a thousand as a patch of that one result', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    await deal(client, { title: 'first', stage: 'lead' });
    await env.STAR.getByName(universe).seedDealsForTest(1000, ROOT_NODE_ID, 'open');
    const query: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } };
    using open = client.resources.subscribeQuery(query);
    await open.ready;
    expect(open.resourceIds).toHaveLength(1000);

    const pushes = vi.spyOn(client, 'handlePush');
    await put(client, 'seed-00500', { title: 'changed', stage: 'open' });
    await vi.waitFor(() => expect(pushes).toHaveBeenCalled());
    const message = pushes.mock.calls.at(-1)![0];
    const entry = message.pushes[canonicalQueryHash(query)]!;
    expect(Object.keys(entry).sort()).toEqual(['patch', 'previousMoment', 'previousValidFrom']);
    expect(Object.keys((entry as { patch: object }).patch)).toEqual(['seed-00500']);
    expect(stringify(message).length).toBeLessThan(2000);
    await vi.waitFor(() => expect(client._heldForTest('seed-00500')?.value.title).toBe('changed'));
    expect(open.resourceIds).toHaveLength(1000);
  });
});

/**
 * The node half of a query, in the lane for what it reads: the host's live-query rows, and a push
 * that was not sent, counted from the debug line the plane writes for each live query a commit
 * tests. The `/live` scenario `query-by-filter` drives the permission half through Nebula's pages.
 */
describe('a query reads under the node it names', { timeout: 120000 }, () => {
  const entries: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
  beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
  afterEach(() => clearDebugSink());
  const tested = (queryHash: string, touched: boolean) => entries.filter((e) =>
    e.namespace === 'nebula.Resources.query' && e.message === 'query tested' && e.data?.queryHash === queryHash && e.data?.touched === touched).length;

  // MUTATION: drop the subtree clause, `IN_SUBTREE`, from the read, and the query at `a` holds the
  // Deal at `b`. Add no edge, and the query at `shared` misses the list's Deal.
  it('answers what sits at its node or beneath it, along every parent a node has', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const a = await nodeUnder(client, ROOT_NODE_ID, 'a');
    const b = await nodeUnder(client, ROOT_NODE_ID, 'b');
    const shared = await nodeUnder(client, ROOT_NODE_ID, 'shared');
    const list = await nodeUnder(client, a, 'list');
    await client.orgTree.addEdge(shared, list);
    const inList = await dealAt(client, list, { title: 'Acme', stage: 'open' });
    const atB = await dealAt(client, b, { title: 'Globex', stage: 'open' });

    const at = (nodeId: string) => client.resources.query({ typeName: 'Deal', nodeId, filter: { 'value.stage': 'open' } });
    expect((await at(a)).snapshots.map((x) => x.resourceId)).toEqual([inList]);
    expect((await at(shared)).snapshots.map((x) => x.resourceId)).toEqual([inList]);
    expect((await at(b)).snapshots.map((x) => x.resourceId)).toEqual([atB]);
    expect((await at(ROOT_NODE_ID)).snapshots.map((x) => x.resourceId).sort()).toEqual([inList, atB].sort());
  });

  // MUTATION: test a commit against every query of the type, and the write at `b` tests the query at
  // `a`. Read only the written row's node, and the move out leaves the Deal in the result.
  it('reruns for a write beneath its node and no other, and for a move into or out of it', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const a = await nodeUnder(client, ROOT_NODE_ID, 'a');
    const b = await nodeUnder(client, ROOT_NODE_ID, 'b');
    const query = { typeName: 'Deal', nodeId: a, filter: { 'value.stage': 'open' } };
    const queryHash = canonicalQueryHash(query);
    using open = client.resources.subscribeQuery(query);
    await open.ready;

    // A write beside the node, then one beneath it as the barrier: only the second tests the query.
    entries.length = 0;
    const atB = await dealAt(client, b, { title: 'Globex', stage: 'open' });
    const atA = await dealAt(client, a, { title: 'Acme', stage: 'open' });
    await vi.waitFor(() => expect(sorted(open.resourceIds!)).toEqual(sorted([atA])));
    expect([tested(queryHash, true), tested(queryHash, false)]).toEqual([1, 0]);

    await move(client, atB, a);
    await vi.waitFor(() => expect(sorted(open.resourceIds!)).toEqual(sorted([atA, atB])));
    await move(client, atA, b);
    await vi.waitFor(() => expect(sorted(open.resourceIds!)).toEqual(sorted([atB])));
  });

  // MUTATION: select every query row of the type on a commit, and the write at `a` reads the row at
  // `b` too and tests its query. Test only the written row's own node, and the query at the root is
  // never tested.
  it('reads and tests only the queries at a written node or above it', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const a = await nodeUnder(client, ROOT_NODE_ID, 'a');
    const b = await nodeUnder(client, ROOT_NODE_ID, 'b');
    const at = (nodeId: string) => ({ typeName: 'Deal', nodeId, filter: { 'value.stage': 'open' } });
    const handles = [ROOT_NODE_ID, a, b].map((nodeId) => client.resources.subscribeQuery(at(nodeId)));
    await Promise.all(handles.map((h) => h.ready));

    const rowsReadFor = async (title: string): Promise<number> => {
      entries.length = 0;
      const id = await dealAt(client, a, { title, stage: 'open' });
      await vi.waitFor(() => expect(handles[1]!.resourceIds).toContain(id));
      const testedHashes = entries.filter((e) => e.namespace === 'nebula.Resources.query' && e.message === 'query tested').map((e) => e.data!.queryHash);
      expect(testedHashes.sort()).toEqual([canonicalQueryHash(at(ROOT_NODE_ID)), canonicalQueryHash(at(a))].sort());
      const selected = entries.filter((e) => e.namespace === 'nebula.Resources.query' && e.message === 'queries selected');
      expect(selected).toHaveLength(1);
      return selected[0]!.data!.rowsRead as number;
    };
    const before = await rowsReadFor('Acme');
    // Twenty more queries at `b`, beside the written node: a write at `a` reads no more rows.
    const atB = Array.from({ length: 20 }, (_, i) => client.resources.subscribeQuery({ typeName: 'Deal', nodeId: b, filter: { 'value.stage': 'open', 'value.amount': { $gt: i } } }));
    await Promise.all(atB.map((h) => h.ready));
    expect(await rowsReadFor('Globex')).toBe(before);
    for (const h of [...handles, ...atB]) h[Symbol.dispose]();
  });

  // MUTATION: register a denied caller's query, and its hash is among the host's live queries.
  // The tab holds no query of the tree's nodes either: a refused list asks nothing again, so
  // nothing here opens the tree (ADR-026).
  it('writes no row for a caller who cannot read the node, so a denied member fills no cap', async () => {
    const universe = uniqueScope();
    using admin = await pageClient(await loginAt(universe));
    const member = await loginAt(universe);
    const a = await nodeUnder(admin, ROOT_NODE_ID, 'a');
    const b = await nodeUnder(admin, ROOT_NODE_ID, 'b');
    await admin.orgTree.setPermission(a, member.sub, 'read');
    using page = await pageClient(member);
    const denied = Array.from({ length: 3 }, (_, i) => page.resources.subscribeQuery({ typeName: 'Deal', nodeId: b, filter: { 'value.stage': 'open', 'value.amount': { $gt: i } } }));
    const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect(await Promise.all(denied.map((h) => deniedAt(h.ready)))).toEqual(Array(3).fill(['PermissionDeniedError', b]));
    expect(denied.map((h) => h.readError?.name)).toEqual(Array(3).fill('PermissionDeniedError'));
    using reads = page.resources.subscribeQuery({ typeName: 'Deal', nodeId: a, filter: { 'value.stage': 'open' } });
    await reads.ready;
    expect(await liveQueryHashes(universe)).toEqual([canonicalQueryHash({ typeName: 'Deal', nodeId: a, filter: { 'value.stage': 'open' } })]);
    for (const h of denied) h[Symbol.dispose]();
  });

  // MUTATION: leave the node out of `canonicalQueryHash`, and the two nodes share one live query.
  // A second tab of the admin's, since a member who cannot read the root holds no row.
  it('is one live query per type, node and filter', async () => {
    const universe = uniqueScope();
    const login = await loginAt(universe);
    using client = await pageClient(login);
    using two = await pageClient(login, 'tab2');
    const a = await nodeUnder(client, ROOT_NODE_ID, 'a');
    const atRoot = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } };
    using one = client.resources.subscribeQuery(atRoot);
    using again = two.resources.subscribeQuery(atRoot);
    using atA = client.resources.subscribeQuery({ ...atRoot, nodeId: a });
    await Promise.all([one.ready, again.ready, atA.ready]);
    expect(await liveQueryHashes(universe)).toEqual([canonicalQueryHash(atRoot), canonicalQueryHash({ ...atRoot, nodeId: a })].sort());
    const topics: string[] = await (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) =>
      ctx.storage.sql.exec(`SELECT topic FROM Subscriptions WHERE kind = 'query'`).toArray().map((r) => r.topic as string));
    expect(topics.filter((topic) => topic === canonicalQueryHash(atRoot))).toHaveLength(2);
  });

  // The recheck at the revoke and the check made when the next commit is pushed each end this
  // denied, so only skipping both reddens it. The second alone is the edge-cut test's, in
  // `query-holds-its-result.test.ts`, since cutting an edge rechecks nothing.
  it('tells a subscriber whose grant went that it cannot read the node, and sends it nothing after', async () => {
    const universe = uniqueScope();
    using admin = await pageClient(await loginAt(universe));
    const member = await loginAt(universe);
    const a = await nodeUnder(admin, ROOT_NODE_ID, 'a');
    await admin.orgTree.setPermission(a, member.sub, 'read');
    using page = await pageClient(member);
    const first = await dealAt(admin, a, { title: 'Acme', stage: 'open' });
    using open = page.resources.subscribeQuery({ typeName: 'Deal', nodeId: a, filter: { 'value.stage': 'open' } });
    await open.ready;
    let changes = 0;
    open.onChange(() => { changes += 1; });
    expect([open.resourceIds, open.readError]).toEqual([[first], undefined]);

    await admin.orgTree.revokePermission(a, member.sub);
    await dealAt(admin, a, { title: 'Globex', stage: 'open' });
    await vi.waitFor(() => expect([open.readError?.name, (open.readError as { nodeId?: string } | undefined)?.nodeId]).toEqual(['PermissionDeniedError', a]));
    expect([open.resourceIds, changes]).toEqual([undefined, 1]);
  });
});

describe('a filter names a snapshot\'s meta', { timeout: 60000 }, () => {
  // Two real writers at one host: its admin, and a member granted `write` at the root.
  // MUTATIONS: compare a boolean with a claim as text → the admin's query holds nothing. Warn on
  // every subscribe → the count of warnings is 2. Drop the note from the host's refusal → the
  // refusal no longer says what the filter answers.
  it('holds what an admin wrote, what changed since a moment, and tells a filter by writer what it answers', async () => {
    const universe = uniqueScope();
    using admin = await pageClient(await loginAt(universe));
    using member = await pageClient(await loginAt(universe));
    await admin.orgTree.setPermission(ROOT_NODE_ID, member.claims.sub, 'write');
    const byAdmin = await deal(admin, { title: 'By the admin', stage: 'open' });
    const early = await deal(member, { title: 'Early', stage: 'open' });
    const moment = (await member.resources.read('Deal', early))!.meta.validFrom;
    const late = await deal(member, { title: 'Late', stage: 'open' });
    await deal(member, { title: 'Late lead', stage: 'lead' });

    const read = async (filter: QueryDescriptor['filter'], allowScan = false) => sorted((await member.resources.query(
      { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter, ...(allowScan ? { allowScan: true } : {}) })).snapshots.map((s) => s.resourceId));
    expect(await read({ 'meta.recordedClaims.access.scopeAdmin': true }, true)).toEqual([byAdmin]);
    expect(await read({ 'meta.recordedClaims.aud': universe }, true)).toHaveLength(4);
    expect(await read({ 'meta.recordedClaims.aud': `${universe}.elsewhere` }, true)).toEqual([]);
    expect(await read({ 'meta.validFrom': { $gt: moment }, 'value.stage': 'open' })).toEqual(sorted([late]));

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mine: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open', 'meta.recordedClaims.sub': member.claims.sub } };
      using first = member.resources.subscribeQuery(mine);
      using second = member.resources.subscribeQuery(mine);
      await first.ready;
      await second.ready;
      expect(sorted(first.resourceIds!)).toEqual(sorted([early, late]));
      const told = warn.mock.calls.map((call) => String(call[0])).filter((text) => text.includes('answers who last changed a resource, never whose it is'));
      expect(told).toHaveLength(1);
      expect(told[0]).toContain('"meta.recordedClaims.sub"');
      // The admin's edit takes `early` out of the member's "mine", which is what the note warns of.
      await put(admin, early, { title: 'Early, edited', stage: 'open' });
      await vi.waitFor(() => expect(first.resourceIds).toEqual([late]));
      // With no index to look anything up, the host refuses, and says the same.
      expect(await rejection(member.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.recordedClaims.sub': member.claims.sub } }).ready))
        .toContain('"meta.recordedClaims.sub" answers who last changed a resource, never whose it is');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('a host\'s indexes match the version it installs', { timeout: 60000 }, () => {
  it('creates what the version declares, and drops what the next version does not', async () => {
    const universe = uniqueScope();
    const login = await loginAt(universe);
    using client = await pageClient(login);
    await deal(client, { title: 'Acme', stage: 'open' }); // the first op installs the version
    const host = env.STAR.getByName(universe);
    expect(await host.queryIndexesForTest()).toEqual(['idx_Snapshots_q_Deal:stage,amount', 'idx_Snapshots_q_Note:board', 'idx_Snapshots_q__InviteStatus:node']);

    // The next version keeps one index, drops one and adds one.
    const next = TYPES.replace('/** @index stage, amount */', '/** @index owner */');
    await host.installTypesForTest('v2', next);
    expect(await host.queryIndexesForTest()).toEqual(['idx_Snapshots_q_Deal:owner', 'idx_Snapshots_q_Note:board', 'idx_Snapshots_q__InviteStatus:node']);

    // A query the new index serves now runs, and one only the dropped index served is refused.
    using v2 = await pageClient(login, 'tab2', 'v2');
    using mine = v2.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.owner': 'p1' } });
    expect(await rejection(mine.ready)).toBe('resolved');
    expect(await rejection(v2.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } }).ready))
      .toContain(`Deal's indexes start with "owner"`);
  });

  it('a version compiled before queries took a filter refuses every query, and says to build again', async () => {
    const universe = uniqueScope();
    const login = await loginAt(universe);
    using client = await pageClient(login);
    await deal(client, { title: 'Acme', stage: 'open' });
    const host = env.STAR.getByName(universe);
    await host.installTypesForTest('old', TYPES, { fields: false });
    expect(await host.queryIndexesForTest()).toEqual([]);

    using old = await pageClient(login, 'tab2', 'old');
    expect(await rejection(old.resources.subscribeQuery({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } }).ready))
      .toBe('This app was built before queries could filter. Build it again, and its queries will run');
    // Its writes still land, unchecked for what a query would read wrongly.
    await deal(old, { title: 'Infinite', stage: 'open', amount: Infinity });
  });
});

describe('canonicalQueryHash', () => {
  const hash = canonicalQueryHash;
  it('is one hash for filters that differ only in the order of their keys, at any depth', () => {
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open', 'value.amount': { $gt: 1, $lt: 9 } } }))
      .toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.amount': { $lt: 9, $gt: 1 }, 'value.stage': 'open' } }));
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { $and: [{ 'value.b': 1, 'value.a': 2 }] } })).toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { $and: [{ 'value.a': 2, 'value.b': 1 }] } }));
    expect(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } })).toBe(hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' }, allowScan: false }));
  });

  it('differs for another type, value, list order, Date or allowed scan', () => {
    const base = hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } });
    const others = [
      hash({ typeName: 'Task', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'lead' } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' }, allowScan: true }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': { $in: ['open', 'lead'] } } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': { $in: ['lead', 'open'] } } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.due': new Date('2026-01-01T00:00:00Z') } }),
      hash({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.due': new Date('2026-01-02T00:00:00Z') } }),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });
});
