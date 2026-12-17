/**
 * `client.resources.queryCurrent`: a query's current result, read once, through a real `NebulaClient`
 * logged in through Mesh's Registry and the plane on the package's test host.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not
 * show: the host's `Subscriptions` rows before and after a read, the debug line the read check
 * writes, and a thousand and one resources at one node. A write landing between two pages of one
 * read is placed by asking for each page through the plane's own `query` call, which a `/live`
 * scenario could do as well; it stays here, beside the row counts. `confine-org-plane.test.ts`
 * drives the admin cases against the Galaxy's chat plane, beside the subscription's, and Studio's
 * tool-call marks read through this path in the `/live` scenarios that show them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { END_OF_TIME, isOntologyStaleError, LARGE_QUERY_BYTES, QUERY_PAGE_BYTES } from '@lumenize/resources';
import type { OntologyStaleInfo, BuildStaleInfo, QueryDescriptor, QueryPage, TransactionResult, WireOperationDescriptor } from '@lumenize/resources';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';
import type { ResourcesHostDO } from './test-worker';

async function pageClient(
  login: Login, tab = 'tab1', version = ONTOLOGY_VERSION,
  onShouldRefreshUI?: (info: OntologyStaleInfo | BuildStaleInfo) => void,
): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.${tab}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: version, fetch: page.fetch, WebSocket: page.WebSocket, onShouldRefreshUI,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

/** Create a Deal at `nodeId` and answer its id. */
async function deal(client: NebulaClient, nodeId: string, title: string): Promise<string> {
  const id = crypto.randomUUID();
  const outcome = await client.resources.transaction({
    [id]: { op: 'create', typeName: 'Deal', nodeId, value: { title, stage: 'open' } },
  });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
  return id;
}

const OPEN: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } };

/**
 * A universe whose admin has made two nodes under the root, `a` and `b`, with `perNode` open Deals
 * at each, and two plain members holding no grant yet.
 */
async function twoNodes(perNode = 1) {
  const universe = uniqueScope('q');
  const adminLogin = await loginAt(universe);
  const admin = await pageClient(adminLogin);
  const a = crypto.randomUUID();
  await admin.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
  const b = crypto.randomUUID();
  await admin.orgTree.ensureNode(b, ROOT_NODE_ID, 'b', 'B');
  const atA: string[] = [];
  const atB: string[] = [];
  for (let i = 0; i < perNode; i++) {
    atA.push(await deal(admin, a, `A${i}`));
    atB.push(await deal(admin, b, `B${i}`));
  }
  const first = await loginAt(universe);
  const second = await loginAt(universe);
  expect(first.admin || second.admin).toBe(false);
  return { universe, admin, adminLogin, a, b, atA, atB, first, second };
}

/** Every row of the host's `Subscriptions` table, as stored. */
function subscriptionRows(universe: string): Promise<unknown[]> {
  return (runInDurableObject as any)(env.STAR.getByName(universe), (_instance: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec('SELECT kind, topic, clientAddress, subscribedAt FROM Subscriptions ORDER BY kind, topic, clientAddress').toArray());
}

const message = (promise: Promise<unknown>): Promise<string> =>
  promise.then(() => 'resolved', (e: Error) => e.message);

describe('a query read once', { timeout: 60000 }, () => {
  // MUTATION: register the query before answering, and the table holds a row it did not before.
  it('answers each snapshot\'s value and meta at two nodes beneath its own, and writes no subscription', async () => {
    const { universe, admin, a, b, atA, atB, first } = await twoNodes();
    await admin.orgTree.setPermission(ROOT_NODE_ID, first.sub, 'read');
    using member = await pageClient(first);

    const before = await subscriptionRows(universe);
    const result = await member.resources.queryCurrent(OPEN);
    expect(await subscriptionRows(universe)).toEqual(before);

    expect(result.snapshots.map((s) => s.resourceId)).toEqual([atA[0], atB[0]]);
    expect(result.snapshots.map((s) => s.value.title)).toEqual(['A0', 'B0']);
    expect(result.snapshots.map((s) => s.meta.nodeId)).toEqual([a, b]);
    expect(result.snapshots.every((s) => s.meta.typeName === 'Deal' && s.meta.deleted === false)).toBe(true);
    admin[Symbol.dispose]();
  });

  // MUTATION: skip the check at the node, and the query at the root answers both Deals. Drop the
  // subtree clause, and the query at `a` answers `b`'s Deal too.
  // MUTATION: answer a denied page as an empty list again, and the root and `b` resolve.
  it('answers what sits under a node the member reads, and rejects naming a node they cannot read', async () => {
    const { admin, a, b, atA, first } = await twoNodes();
    await admin.orgTree.setPermission(a, first.sub, 'read');
    using member = await pageClient(first);

    const atNode = await member.resources.queryCurrent({ ...OPEN, nodeId: a });
    expect(atNode.snapshots.map((s) => s.resourceId)).toEqual([atA[0]]);
    // A one-time read has no list to give someone who cannot read the node (ADR-026), so it
    // rejects naming the node (ADR-008). A grant at `a` reaches nothing above it.
    const denied = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string; tier?: string }) => [e.name, e.nodeId, e.tier]);
    expect(await denied(member.resources.queryCurrent(OPEN))).toEqual(['PermissionDeniedError', ROOT_NODE_ID, 'read']);
    expect(await denied(member.resources.queryCurrent({ ...OPEN, nodeId: b }))).toEqual(['PermissionDeniedError', b, 'read']);
    admin[Symbol.dispose]();
  });

  // In this lane because a filter the Client refuses reaches the host only by a call made past
  // the Client's own check. MUTATION: a plain `Error` in `refuseClauseKeys` → the host's refusal is unnamed.
  it('a filter the Client refuses, sent to the host past that check, is refused there as a QueryError too', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    const bad = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.deleted': true } };
    const onClient = await client.resources.queryCurrent(bad).then(() => 'resolved', (e: Error) => e.name);
    const onHost = await client.lmz.callAsync('STAR', universe,
      client.ctn<ResourcesHostDO>().resources.queryCurrent(ONTOLOGY_VERSION, bad)).then(() => 'resolved', (e: Error) => e.name);
    expect([onClient, onHost]).toEqual(['QueryError', 'QueryError']);
  });

  // MUTATION: answer a node the tree does not hold, and the read resolves empty.
  it('refuses a node the tree does not hold, and a query that names no node, each by a message naming it', async () => {
    const { admin } = await twoNodes();
    const absent = crypto.randomUUID();
    expect(await message(admin.resources.queryCurrent({ ...OPEN, nodeId: absent }))).toContain(absent);
    const { nodeId: _gone, ...oldShape } = OPEN;
    expect(await message(admin.resources.queryCurrent(oldShape as QueryDescriptor))).toContain('nodeId');
    admin[Symbol.dispose]();
  });

  // MUTATION: read the caller's `act` chain, or the impersonating admin's dominion, and the child
  // reads `b`.
  it('answers one descriptor by each caller\'s own grants, and an impersonated child by the subject\'s', async () => {
    const { admin, a, b, atA, first, second } = await twoNodes();
    await admin.orgTree.setPermission(a, first.sub, 'read');
    await admin.orgTree.setPermission(b, second.sub, 'read');
    using one = await pageClient(first);
    using two = await pageClient(second);
    const descriptor = JSON.stringify({ ...OPEN, nodeId: a });

    const r1 = await one.resources.queryCurrent(JSON.parse(descriptor));
    const r2 = await two.resources.queryCurrent(JSON.parse(descriptor)).then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect(r1.snapshots.map((s) => s.resourceId)).toEqual([atA[0]]);
    expect(r2).toEqual(['PermissionDeniedError', a]);

    // The admin itself reads the whole tree: dominion over the host, with no grant.
    expect((await admin.resources.queryCurrent(OPEN)).snapshots).toHaveLength(2);
    using child = await admin.impersonate(first.sub);
    expect(child.claims?.act?.sub).toBe(admin.claims?.sub);
    await vi.waitFor(() => expect(child.connectionState).toBe('connected'), { timeout: 10000 });
    const asFirstAtA = await child.resources.queryCurrent({ ...OPEN, nodeId: a });
    const asFirstAtB = await child.resources.queryCurrent({ ...OPEN, nodeId: b }).then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect([asFirstAtA.snapshots.map((s) => s.resourceId), asFirstAtB]).toEqual([[atA[0]], ['PermissionDeniedError', b]]);
    admin[Symbol.dispose]();
  });

  // MUTATION: hand a reader a pick of `sub`, `act` and `profileId` in `metaOfRow` → `access` and
  // `aud` are absent.
  it('records who wrote each snapshot as `read` does, whole: the writer\'s `access` and `aud` among it', async () => {
    const { admin, atA } = await twoNodes();
    const { snapshots } = await admin.resources.queryCurrent(OPEN);
    const queried = snapshots.find((s) => s.resourceId === atA[0])!;
    const read = await admin.resources.read('Deal', atA[0]);
    expect(queried.meta.recordedClaims).toEqual(read!.meta.recordedClaims);
    expect(Object.keys(queried.meta.recordedClaims).sort()).toEqual(['access', 'aud', 'profileId', 'sub']);
    expect(queried.meta.recordedClaims.access).toEqual(admin.claims.access);
    expect(queried.meta.recordedClaims.aud).toBe(admin.claims.aud);
    expect(queried.meta).toEqual(read!.meta);
    admin[Symbol.dispose]();
  });

  describe('the read check', () => {
    const entries: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
    beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
    afterEach(() => clearDebugSink());

    // MUTATION: check `read` at each result's node rather than at the query's, and the lines name
    // `a` and `b`.
    it('checks once, at the query\'s node, however many results sit beneath it', async () => {
      const { admin, first } = await twoNodes(3);
      await admin.orgTree.setPermission(ROOT_NODE_ID, first.sub, 'read');
      using member = await pageClient(first);
      entries.length = 0;

      const result = await member.resources.queryCurrent(OPEN);
      expect(result.snapshots).toHaveLength(6);
      const checked = entries.filter((e) =>
        e.namespace === 'nebula.Resources.query' && e.message === 'read checked' && e.data?.sub === first.sub);
      expect(checked.map((e) => e.data!.nodeId)).toEqual([ROOT_NODE_ID]);
      admin[Symbol.dispose]();
    });
  });

  // MUTATION: drop the version gate from `requests.queryCurrent`, and the stale page's read is answered.
  it('answers a page on another version stale, as `read` does', async () => {
    const universe = uniqueScope('q');
    const login = await loginAt(universe);
    using current = await pageClient(login);
    const id = await deal(current, ROOT_NODE_ID, 'Acme');
    const told: Array<OntologyStaleInfo | BuildStaleInfo> = [];
    using old = await pageClient(login, 'tab2', 'v0', (info) => { told.push(info); });

    const refused = await old.resources.queryCurrent(OPEN).then(() => undefined, (e: unknown) => e);
    expect(isOntologyStaleError(refused)).toBe(true);
    expect(refused).toMatchObject({ clientVersion: 'v0', currentVersion: ONTOLOGY_VERSION });
    expect(told).toEqual([{ reason: 'ontology-stale', clientVersion: 'v0', currentVersion: ONTOLOGY_VERSION }]);
    // `read` from the same page is answered the same way.
    const readRefused = await old.resources.read('Deal', id).then(() => undefined, (e: unknown) => e);
    expect(isOntologyStaleError(readRefused)).toBe(true);
  });

  // MUTATION: put `LIMIT 1000` back on the read, and the last of them is missing.
  it('answers every result past a thousand, by latest write, oldest first', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    const newest = await deal(client, ROOT_NODE_ID, 'installs the version');
    await env.STAR.getByName(universe).seedDealsForTest(1000, ROOT_NODE_ID, 'open');
    const result = await client.resources.queryCurrent(OPEN);
    expect(result.snapshots).toHaveLength(1001);
    // The seeded rows carry an older moment than the Deal written through a transaction.
    expect(result.snapshots[0].resourceId).toBe('seed-00000');
    expect(result.snapshots.at(-1)!.resourceId).toBe(newest);
  });

  it.each([
    ['a filter the engine refuses', { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.nope': 1 } }, 'Deal has no field "nope"'],
    ['a filter no index can look up', { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.owner': 'p1' } }, 'This filter would read every current Deal'],
    ['a descriptor that is not an object', 'Deal', 'A query names a type, a node and a filter: { typeName, nodeId, filter }'],
  ])('refuses %s, by the message a subscription is refused with', async (_what, query, expected) => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    await deal(client, ROOT_NODE_ID, 'Acme');
    expect(await message(client.resources.queryCurrent(query as QueryDescriptor))).toContain(expected);
  });
});

/** One page of a read, asked for on the wire with the cursor the last page carried. */
function pageOf(client: NebulaClient, universe: string, query: QueryDescriptor, cursor?: string): Promise<QueryPage> {
  return client.lmz.callAsync('STAR', universe,
    client.ctn<ResourcesHostDO>().resources.queryCurrent(ONTOLOGY_VERSION, query, cursor)) as Promise<QueryPage>;
}

/** Write `ops` in one transaction on the wire, which must commit, and answer its moment. */
async function tx(client: NebulaClient, universe: string, ops: Record<string, WireOperationDescriptor>): Promise<string> {
  const result = await client.lmz.callAsync('STAR', universe,
    client.ctn<ResourcesHostDO>().resources.transaction(ONTOLOGY_VERSION, ops)) as TransactionResult;
  if (!result.ok) throw new Error(`the transaction did not commit: ${JSON.stringify(result.errors)}`);
  return result.validFrom;
}

/** `count` resource ids in the order a read by resource id returns them. */
const sortedIds = (count: number): string[] => Array.from({ length: count }, () => crypto.randomUUID()).sort();

/** A title of about `bytes` characters, so a few resources pass a page. */
const big = (bytes: number, tag: string): string => `${tag}:${'x'.repeat(bytes)}`;
/** Two of these fit a page and a third does not. */
const SEVEN_TENTHS = Math.floor(QUERY_PAGE_BYTES * 0.35);

describe('a query read in pages', { timeout: 120000 }, () => {
  // MUTATION: read each page's rows with no start moment, and the Note written between the pages
  // arrives as it is now. Carry a row written since without its lookup by key, and the Note
  // created between the pages, and the one that came to match, arrive too. Skip a resource whose
  // latest row is a tombstone in the second pass, and the Note deleted between the pages is missing.
  it('arrives in more than one page, each result once and as it stood when the read began', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    const [board, other] = [crypto.randomUUID(), crypto.randomUUID()];
    await tx(client, universe, {
      [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'B' } },
      [other]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'C' } },
    });
    // n0 and n1 fill the first page; n2 and n3 follow. `moved` sorts between them, on another board.
    const ids = sortedIds(5);
    const [n0, n1, n2, moved, n3] = ids;
    const at: Record<string, string> = {};
    for (const [id, onBoard] of [[n0, board], [n1, board], [n2, board], [n3, board], [moved, other]] as const) {
      at[id] = await tx(client, universe, {
        [id]: { op: 'create', typeName: 'Note', nodeId: ROOT_NODE_ID, value: { title: big(SEVEN_TENTHS, id), board: onBoard } },
      });
    }
    const notes: QueryDescriptor = { typeName: 'Note', nodeId: ROOT_NODE_ID, filter: { 'value.board': board } };

    const first = await pageOf(client, universe, notes);
    expect(first.snapshots.map((s) => s.resourceId)).toEqual([n0, n1]);
    expect(first.cursor).toBeTypeOf('string');

    // Between the pages: n2 changes, n3 is deleted, a Note is created that sorts last, and `moved`
    // comes to match.
    const last = `ffffffff-${crypto.randomUUID().slice(9)}`;
    await tx(client, universe, {
      [n2]: { op: 'update', ifUnchangedSince: at[n2], value: { title: 'changed', board } },
      [n3]: { op: 'delete', ifUnchangedSince: at[n3] },
      [moved]: { op: 'update', ifUnchangedSince: at[moved], value: { title: 'moved', board } },
      [last]: { op: 'create', typeName: 'Note', nodeId: ROOT_NODE_ID, value: { title: 'created', board } },
    });

    const second = await pageOf(client, universe, notes, first.cursor);
    expect(second.cursor).toBeUndefined();
    expect(second.moment).toBe(first.moment);
    // n2 as it stood, and n3, current when the read began, though deleted before this page.
    expect(second.snapshots.map((s) => [s.resourceId, (s.value.title as string).slice(0, 37)])).toEqual([[n2, `${n2}:`], [n3, `${n3}:`]]);
    expect(second.snapshots.map((s) => [s.meta.validFrom, s.meta.validTo, s.meta.deleted, s.meta.latest]))
      .toEqual([[at[n2], END_OF_TIME, false, true], [at[n3], END_OF_TIME, false, true]]);
  });

  describe('through the client', () => {
    const entries: Array<{ namespace: string; level: string; message: string; data?: Record<string, unknown> }> = [];
    beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
    afterEach(() => { clearDebugSink(); vi.restoreAllMocks(); });

    // MUTATION: answer the first page alone, and two of the four Notes are missing; drop the
    // client's sort, and they arrive in resource-id order.
    it('asks until no cursor comes back, and answers every result by write order', async () => {
      const universe = uniqueScope('q');
      const login = await loginAt(universe);
      using client = await pageClient(login);
      const board = crypto.randomUUID();
      await tx(client, universe, { [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'B' } } });
      // Written newest id first, so write order is the reverse of resource-id order.
      const ids = sortedIds(4).reverse();
      for (const id of ids) {
        await tx(client, universe, { [id]: { op: 'create', typeName: 'Note', nodeId: ROOT_NODE_ID, value: { title: big(SEVEN_TENTHS, id), board } } });
      }
      entries.length = 0;
      const result = await client.resources.queryCurrent({ typeName: 'Note', nodeId: ROOT_NODE_ID, filter: { 'value.board': board } });
      expect(result.snapshots.map((s) => s.resourceId)).toEqual(ids);
      const checks = entries.filter((e) => e.message === 'read checked' && e.data?.sub === login.sub);
      expect(checks).toHaveLength(2);
    });

    // MUTATION: drop the host's warn, or the client's, and its expectation fails; warn at every
    // page past the threshold rather than at the crossing, and each warns twice.
    it(`warns once on the host and once in the page's console past ${LARGE_QUERY_BYTES} bytes`, async () => {
      const universe = uniqueScope('q');
      using client = await pageClient(await loginAt(universe));
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // Each a page of its own. The sixth carries the read past the threshold, and the seventh is a
      // page past it, which a warning at every such page would warn for again.
      for (let i = 0; i < 7; i++) await deal(client, ROOT_NODE_ID, big(1_800_000, `d${i}`));
      const result = await client.resources.queryCurrent(OPEN);
      expect(result.snapshots).toHaveLength(7);
      const host = entries.filter((e) => e.namespace === 'nebula.Resources.query' && e.message === 'large query read');
      expect(host).toHaveLength(1);
      expect(host[0]).toMatchObject({ level: 'warn', data: { typeName: 'Deal', nodeId: ROOT_NODE_ID } });
      expect(host[0].data!.bytes as number).toBeGreaterThan(LARGE_QUERY_BYTES);
      const page = warned.mock.calls.map((args) => String(args[0])).filter((m) => m.startsWith('A query read of'));
      expect(page).toHaveLength(1);
      expect(page[0]).toContain(`of Deal under the node ${ROOT_NODE_ID}`);
      expect(Number(/received (\d+) bytes/.exec(page[0])![1])).toBeGreaterThan(LARGE_QUERY_BYTES);
    });
  });

  // MUTATION: leave out the second pass over rows written since the read began, and the Deal moved
  // behind the read is missed. Drop that pass's lower bound, and the Deal moved ahead of the read
  // arrives twice. Look up a moved row by key during the scan instead, and it arrives twice too.
  it('through a range filter, answers every result once when a write moves results across the read', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    // The read orders by stage, then resource id: La and Lb first, then O, then Wa and Wb.
    const [wa, la, lb, o, wb] = sortedIds(5);
    const at: Record<string, string> = {};
    for (const [id, stage] of [[la, 'lead'], [lb, 'lead'], [o, 'open'], [wa, 'won'], [wb, 'won']] as const) {
      at[id] = await tx(client, universe, {
        [id]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: big(SEVEN_TENTHS, id), stage } },
      });
    }
    const range: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': { $gte: 'lead' } } };
    const first = await pageOf(client, universe, range);
    expect(first.snapshots.map((s) => s.resourceId)).toEqual([la, lb]);

    // Wa moves behind the read, to `lead`; La, already read, moves ahead of it, to `won`.
    await tx(client, universe, {
      [wa]: { op: 'update', ifUnchangedSince: at[wa], value: { title: 'now lead', stage: 'lead' } },
      [la]: { op: 'update', ifUnchangedSince: at[la], value: { title: 'now won', stage: 'won' } },
    });
    const answered = [...first.snapshots];
    let cursor = first.cursor;
    while (cursor) {
      const page = await pageOf(client, universe, range, cursor);
      expect(page.moment).toBe(first.moment);
      answered.push(...page.snapshots);
      cursor = page.cursor;
    }
    expect(answered.map((s) => s.resourceId).sort()).toEqual([wa, la, lb, o, wb].sort());
    // Each as it stood when the read began.
    expect(Object.fromEntries(answered.map((s) => [s.resourceId, s.value.stage]))).toEqual({ [wa]: 'won', [la]: 'lead', [lb]: 'lead', [o]: 'open', [wb]: 'won' });
  });

  // Four Deals rewritten after the first page, keeping their stage, so the scan leaves each to the
  // second pass. Two fit a page.
  // MUTATION: count only the rows a page carries toward its budget, and the second page carries all
  // four as they stood, past the budget, with no cursor.
  it('through a range filter, a page whose rows were all rewritten since the read began still ends at its budget', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    const ids = sortedIds(6);
    const at: Record<string, string> = {};
    for (const id of ids) {
      at[id] = await tx(client, universe, { [id]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: big(SEVEN_TENTHS, id), stage: 'lead' } } });
    }
    const range: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': { $gte: 'lead' } } };
    const first = await pageOf(client, universe, range);
    expect(first.snapshots.map((s) => s.resourceId)).toEqual(ids.slice(0, 2));
    await tx(client, universe, Object.fromEntries(ids.slice(2).map((id) =>
      [id, { op: 'update', ifUnchangedSince: at[id], value: { title: big(SEVEN_TENTHS, `now ${id}`), stage: 'lead' } }])));
    const pages = [first];
    let cursor = first.cursor;
    while (cursor) {
      const page = await pageOf(client, universe, range, cursor);
      pages.push(page);
      cursor = page.cursor;
    }
    expect(pages.map((page) => page.snapshots.length)).toEqual([2, 2, 2]);
    const answered = pages.flatMap((page) => page.snapshots);
    expect(answered.map((s) => s.resourceId).sort()).toEqual([...ids].sort());
    expect(answered.every((s) => s.meta.validFrom === at[s.resourceId])).toBe(true);
  });

  // MUTATION: drop the node from the cursor, and a result repeats or is missed across the nodes.
  it('with no filter index, pages by node and answers every result once across several nodes', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    const nodes = sortedIds(3);
    for (const [i, node] of nodes.entries()) await client.orgTree.ensureNode(node, ROOT_NODE_ID, `n${i}`, `N${i}`);
    const expected: string[] = [];
    for (const node of [nodes[0], nodes[0], nodes[1], nodes[2], nodes[2]]) {
      expected.push(await deal(client, node, big(SEVEN_TENTHS, node)));
    }
    const all: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} };
    const answered: string[] = [];
    let pages = 0;
    let cursor: string | undefined;
    do {
      const page = await pageOf(client, universe, all, cursor);
      answered.push(...page.snapshots.map((s) => s.resourceId));
      cursor = page.cursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(answered.sort()).toEqual(expected.sort());
  });

  // MUTATION: parse a value through JSON on the way to the page, and the Date, the BigInt and the
  // Map do not come back; build the page's snapshot apart from `read`'s, and the alias is lost.
  it('carries a Date, a BigInt and a Map named by two fields across a page boundary, the alias kept', async () => {
    const universe = uniqueScope('q');
    using client = await pageClient(await loginAt(universe));
    await deal(client, ROOT_NODE_ID, big(SEVEN_TENTHS, 'one'));
    await deal(client, ROOT_NODE_ID, big(SEVEN_TENTHS, 'two'));
    await deal(client, ROOT_NODE_ID, big(SEVEN_TENTHS, 'three'));
    // Its id sorts last, so it lands on the second page.
    const rich = `ffffffff-${crypto.randomUUID().slice(9)}`;
    const scores = new Map([['q1', 3]]);
    await tx(client, universe, { [rich]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: {
      title: 'rich', stage: 'open', at: new Date('2026-11-24T12:00:00.000Z'), big: 2n ** 70n, scores, also: scores,
    } } });
    const first = await pageOf(client, universe, OPEN);
    expect(first.snapshots.map((s) => s.resourceId)).not.toContain(rich);
    const second = await pageOf(client, universe, OPEN, first.cursor);
    const paged = second.snapshots.find((s) => s.resourceId === rich)!;
    const { resourceId: _id, ...asPaged } = paged;
    expect(asPaged).toEqual(await client.resources.read('Deal', rich));
    expect(paged.value.at).toEqual(new Date('2026-11-24T12:00:00.000Z'));
    expect(paged.value.big).toBe(2n ** 70n);
    expect(paged.value.scores).toBeInstanceOf(Map);
    expect(paged.value.also).toBe(paged.value.scores);
  });

  describe('a cursor', () => {
    /** A read under `a` with three Deals at `a`, and the cursor its first page carried. */
    async function underA() {
      const universe = uniqueScope('q');
      const client = await pageClient(await loginAt(universe));
      const [a, b] = sortedIds(2);
      await client.orgTree.ensureNode(a, ROOT_NODE_ID, 'a', 'A');
      await client.orgTree.ensureNode(b, ROOT_NODE_ID, 'b', 'B');
      for (let i = 0; i < 3; i++) await deal(client, a, big(SEVEN_TENTHS, `a${i}`));
      const query: QueryDescriptor = { typeName: 'Deal', nodeId: a, filter: {} };
      const first = await pageOf(client, universe, query);
      expect(first.cursor).toBeTypeOf('string');
      const forged = (change: (state: { moment: string; at: { keys: unknown[] } }) => void): string => {
        const state = JSON.parse(first.cursor!);
        change(state);
        return JSON.stringify(state);
      };
      return { client: client as NebulaClient, universe, query, b, cursor: first.cursor!, forged, dispose: () => client[Symbol.dispose]() };
    }

    // MUTATION: drop the shape check or the latest-moment check, and its case answers a page.
    it.each([
      ['one this host did not make', () => 'not a cursor', 'is not one this host made'],
      ['one naming a moment after the host\'s latest', (f: Awaited<ReturnType<typeof underA>>) => f.forged((s) => { s.moment = '2999-01-01T00:00:00.000Z'; }), 'names a moment after this host\'s latest'],
    ])('is refused when it is %s', async (_what, make, expected) => {
      const f = await underA();
      const refused = await message(pageOf(f.client, f.universe, f.query, make(f)));
      expect(refused).toContain(expected);
      expect(refused).toContain('Read the query again from its start');
      // The cursor the host made still reads the next page.
      expect((await pageOf(f.client, f.universe, f.query, f.cursor)).snapshots).toHaveLength(1);
    });

    // The first page ends at `c1`, which then moves out from under `p`: the read goes on from its
    // place, through the subtree as it stood when the read began, where `c1` still sits under `p`.
    // MUTATION: refuse a cursor whose node is no longer under the query's node, and the second page
    // is refused.
    it('goes on when the node where the last page ended has moved out of the query\'s subtree', async () => {
      const universe = uniqueScope('q');
      using client = await pageClient(await loginAt(universe));
      const [p, c1, c2] = sortedIds(3);
      await client.orgTree.ensureNode(p, ROOT_NODE_ID, 'p', 'P');
      await client.orgTree.ensureNode(c1, p, 'c1', 'C1');
      await client.orgTree.ensureNode(c2, p, 'c2', 'C2');
      const atC1 = [await deal(client, c1, big(SEVEN_TENTHS, 'c1a')), await deal(client, c1, big(SEVEN_TENTHS, 'c1b'))];
      const atC2 = [await deal(client, c2, big(SEVEN_TENTHS, 'c2a')), await deal(client, c2, big(SEVEN_TENTHS, 'c2b'))];
      const query: QueryDescriptor = { typeName: 'Deal', nodeId: p, filter: {} };
      const first = await pageOf(client, universe, query);
      expect([first.snapshots.map((s) => s.resourceId).sort(), JSON.parse(first.cursor!).at.keys]).toEqual([[...atC1].sort(), [c1]]);
      await client.orgTree.addEdge(ROOT_NODE_ID, c1);
      await client.orgTree.removeEdge(p, c1);
      const second = await pageOf(client, universe, query, first.cursor);
      expect([second.snapshots.map((s) => s.resourceId).sort(), second.cursor]).toEqual([[...atC2].sort(), undefined]);
    });
  });
});
