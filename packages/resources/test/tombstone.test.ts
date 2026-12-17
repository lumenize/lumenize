/**
 * A delete writes a tombstone that covers no time, through a real `NebulaClient` and the plane.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not show
 * on demand: a resource's stored rows, an index's statement in the catalogue, a request that was
 * NOT sent a second time, and a catch-up named at a chosen moment. The `/live` scenario
 * `each-transaction-gets-one-moment` drives a delete through a real page, with two members.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient, ROOT_NODE_ID, END_OF_TIME } from '@lumenize/resources/client';
import { storedFormOf, storedHashOf } from '@lumenize/resources';
import type { QueryDescriptor, Snapshot, CatchUpPage, TransactionResult } from '@lumenize/resources';
import type { OperationDescriptor } from '../src/snapshots';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION, requireOneLatest, TYPES } from './test-worker';
import type { ResourcesHostDO } from './test-worker';

/** A page's client that keeps every resource update it is sent, in order. */
class RecordingClient extends NebulaClient {
  readonly updates: Array<{ resourceId: string; result: unknown }> = [];
  override applyResourceUpdate(resourceType: string, resourceId: string, result: Parameters<NebulaClient['applyResourceUpdate']>[2], from?: Parameters<NebulaClient['applyResourceUpdate']>[3]): void {
    this.updates.push({ resourceId, result });
    super.applyResourceUpdate(resourceType, resourceId, result, from);
  }
}

async function pageClient(login: Login, tab = 'tab1'): Promise<RecordingClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new RecordingClient({
    instanceName: `${login.sub}.${tab}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

type Row = { validFrom: string; validTo: string; deleted: number; value: string; recordedClaims: string };

/** Every stored row of one resource, oldest first. */
function rowsOf(universe: string, resourceId: string): Promise<Row[]> {
  return (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec('SELECT validFrom, validTo, deleted, value, recordedClaims FROM Snapshots WHERE resourceId = ? ORDER BY validFrom, validTo DESC', resourceId).toArray());
}

function inHost<T>(universe: string, run: (ctx: DurableObjectState) => T): Promise<T> {
  return (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => run(ctx));
}

async function deal(client: NebulaClient, value: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID();
  const outcome = await client.resources.transaction({ [id]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
  return id;
}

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

/** A transaction as the wire carries it, with no client engine between the test and the host. */
function wireTransaction(client: NebulaClient, universe: string, ops: Record<string, OperationDescriptor>): Promise<TransactionResult> {
  return client.lmz.callAsync('STAR', universe, client.ctn<ResourcesHostDO>().resources.transaction(ONTOLOGY_VERSION, ops)) as Promise<TransactionResult>;
}

const sorted = (ids: readonly string[]): string[] => [...ids].sort();

/** The statement a host stores for the test types' Deal index, as SQLite keeps it in `sqlite_master`. */
const DEAL_INDEX_SQL = `CREATE INDEX "idx_Snapshots_q_Deal:stage,amount" ON Snapshots(json_extract(value, '$.stage'), json_extract(value, '$.amount'), deleted) WHERE typeName = 'Deal' AND latest = 1`;

describe('a delete writes a tombstone that covers no time', { timeout: 120000 }, () => {
  // MUTATIONS: leave the tombstone's `validTo` at the end of time → the last expectation and both
  // queries below red. End it 1 ms after its `validFrom` → `validFrom` no longer equals `validTo`,
  // and the read as of the delete's moment finds it.
  it('leaves a row for the create, the change and the delete, none of them current, and a second delete writes none', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const id = await deal(client, { title: 'Acme', stage: 'open' });
    await put(client, id, { title: 'Acme renewal', stage: 'open' });
    const changed = (await client.resources.read('Deal', id))!.meta.validFrom;
    await remove(client, id);

    const rows = await rowsOf(universe, id);
    expect(rows.map((r) => r.deleted)).toEqual([0, 0, 1]);
    const [created, changedRow, tombstone] = rows as [Row, Row, Row];
    expect(created.validTo).toBe(changedRow.validFrom);
    expect(changedRow.validFrom).toBe(changed);
    expect(tombstone.validFrom).toBe(tombstone.validTo);
    expect(changedRow.validTo).toBe(tombstone.validFrom);
    expect(tombstone.validFrom > changedRow.validFrom).toBe(true);
    expect(tombstone.value).toBe(changedRow.value);
    expect(rows.filter((r) => r.validTo === END_OF_TIME)).toEqual([]);

    // The same delete sent again is recognized as the one that committed, and answers its moment.
    expect(await wireTransaction(client, universe, { [id]: { op: 'delete', ifUnchangedSince: changed } }))
      .toEqual({ ok: true, validFrom: tombstone.validFrom });
    // A delete naming the tombstone is refused. Neither writes a row.
    const again = await wireTransaction(client, universe, { [id]: { op: 'delete', ifUnchangedSince: tombstone.validFrom } });
    expect(again.ok).toBe(false);
    expect(await rowsOf(universe, id)).toEqual(rows);

    // A read as of the delete's own moment, by the statement a catch-up runs, finds no row, and
    // one a millisecond earlier finds the version the delete closed.
    const asOf = (moment: string) => inHost(universe, (ctx) => ctx.storage.sql.exec(
      'SELECT validFrom FROM Snapshots WHERE resourceId = ? AND validFrom <= ? AND validTo > ?', id, moment, moment).toArray().map((r) => r.validFrom));
    expect(await asOf(tombstone.validFrom)).toEqual([]);
    expect(await asOf(new Date(Date.parse(tombstone.validFrom) - 1).toISOString())).toEqual([changed]);
  });

  // MUTATION: write `AND deleted = 0` into `compileIndex`'s WHERE → the index's statement holds it.
  it('a query with no conditions and one by an indexed field leave it out, through an index whose key ends in `deleted`', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const kept = await deal(client, { title: 'Kept', stage: 'open', amount: 10 });
    const gone = await deal(client, { title: 'Gone', stage: 'open', amount: 20 });
    await remove(client, gone);

    expect(sorted((await client.resources.queryCurrent({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} })).snapshots.map((s) => s.resourceId))).toEqual([kept]);
    expect(sorted((await client.resources.queryCurrent({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } })).snapshots.map((s) => s.resourceId))).toEqual([kept]);

    const { indexSql, plan, held } = await inHost(universe, (ctx) => ({
      indexSql: ctx.storage.sql.exec(`SELECT sql FROM sqlite_master WHERE name = 'idx_Snapshots_q_Deal:stage,amount'`).one().sql as string,
      plan: ctx.storage.sql.exec(
        `EXPLAIN QUERY PLAN SELECT resourceId, value FROM Snapshots WHERE typeName = 'Deal' AND latest = 1 AND deleted = 0 AND json_extract(value, '$.stage') = ?`, 'open',
      ).toArray().map((r) => r.detail as string).join('\n'),
      // The rows the index's own condition selects: each Deal's latest row, the tombstone among them.
      held: ctx.storage.sql.exec(`SELECT resourceId, deleted FROM Snapshots WHERE typeName = 'Deal' AND latest = 1 ORDER BY deleted`)
        .toArray().map((r) => [r.resourceId as string, r.deleted as number]),
    }));
    expect(indexSql).toBe(DEAL_INDEX_SQL);
    expect(plan).toContain('idx_Snapshots_q_Deal:stage,amount');
    expect(held).toEqual([[kept, 0], [gone, 1]]);
  });

  // MUTATION: keep an index by its name alone in `#matchIndexes` → the old statement stays.
  it('a host that built an index under the old condition builds it again when it installs another version', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    await deal(client, { title: 'Acme', stage: 'open' }); // the first op installs the version
    const name = 'idx_Snapshots_q_Deal:stage,amount';
    const indexSql = () => inHost(universe, (ctx) => ctx.storage.sql.exec('SELECT sql FROM sqlite_master WHERE name = ?', name).one().sql as string);
    const current = await indexSql();
    // The index as a host built it before a tombstone covered no time.
    await inHost(universe, (ctx) => {
      ctx.storage.sql.exec(`DROP INDEX "${name}"`);
      ctx.storage.sql.exec(`${current.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS')} AND deleted = 0`);
    });
    expect(await indexSql()).toContain('AND deleted = 0');

    // An install of another version matches the host's indexes to its row.
    const host = env.STAR.getByName(universe);
    await host.installTypesForTest('v2', TYPES);
    expect(await indexSql()).toBe(DEAL_INDEX_SQL);
  });

  // A deploy changes how an index is compiled and installs nothing on a host that keeps its version.
  // MUTATION: drop the match from `#ensureFacet` → the old statement stays, and the read finds no plan.
  it('a host that keeps its version builds such an index again at its first read after the constructor runs', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const id = await deal(client, { title: 'Acme', stage: 'open' });
    const name = 'idx_Snapshots_q_Deal:stage,amount';
    const indexSql = () => inHost(universe, (ctx) => ctx.storage.sql.exec('SELECT sql FROM sqlite_master WHERE name = ?', name).one().sql as string);
    const current = await indexSql();
    await inHost(universe, (ctx) => {
      ctx.storage.sql.exec(`DROP INDEX "${name}"`);
      ctx.storage.sql.exec(`${current.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS')} AND deleted = 0`);
    });
    expect(await indexSql()).toContain('AND deleted = 0');

    await inHost(universe, (ctx) => { ctx.abort('an eviction, in a test'); }).catch(() => { /* the abort rejects the call that made it */ });
    await vi.waitFor(async () => {
      const read = await client.resources.queryCurrent({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } });
      expect(read.snapshots.map((s) => s.resourceId)).toEqual([id]);
    }, { timeout: 15000 });
    expect(await indexSql()).toBe(current);
  });

  // MUTATION: have a subscriber's push skip a deleted snapshot → the subscriber's last update is the change.
  it('a read by id answers the tombstone, with the value it deleted and who deleted it, and a subscriber to the resource receives it', async () => {
    const universe = uniqueScope();
    const founder = await loginAt(universe);
    using writer = await pageClient(founder);
    using watcher = await pageClient(await loginAt(universe), 'tab1');
    await writer.orgTree.setPermission(ROOT_NODE_ID, watcher.claims.sub, 'write');
    const id = await deal(watcher, { title: 'Acme', stage: 'open' });
    using held = watcher.resources.subscribe('Deal', id);
    await held.snapshot;
    await put(writer, id, { title: 'Acme renewal', stage: 'won' });
    await remove(writer, id);

    const tombstone = (await watcher.resources.read('Deal', id))!;
    expect(tombstone.meta.deleted).toBe(true);
    expect(tombstone.meta.validTo).toBe(tombstone.meta.validFrom);
    expect(tombstone.value).toEqual({ title: 'Acme renewal', stage: 'won' });
    // The deleter, not the member who created it.
    expect(tombstone.meta.recordedClaims.sub).toBe(writer.claims.sub);

    await vi.waitFor(() => {
      const last = watcher.updates.filter((u) => u.resourceId === id).at(-1)?.result as Snapshot | undefined;
      expect(last?.meta?.deleted).toBe(true);
      expect(last?.meta?.validFrom).toBe(tombstone.meta.validFrom);
    });
  });

  describe('a write to a deleted resource', () => {
    const entries: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
    beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
    afterEach(() => clearDebugSink());
    /** The frames a Client sent its host, each one request. */
    const framesTo = (universe: string) => entries.filter((e) => e.namespace === 'lmz.mesh.ClientGateway.route' && e.data?.instance === universe).length;

    // MUTATIONS: let a put through → a row appears after the tombstone, and the outcome is
    // `committed`. Have the client's engine treat a deleted copy as a conflict → its resolver keeps
    // its own value, and it sends a second transaction.
    it('is refused as deleted, writes no row, and the client ends holding the tombstone without sending again', async () => {
      const universe = uniqueScope();
      const founder = await loginAt(universe);
      using client = await pageClient(founder);
      using other = await pageClient(await loginAt(universe));
      await client.orgTree.setPermission(ROOT_NODE_ID, other.claims.sub, 'write');
      const id = await deal(client, { title: 'Acme', stage: 'open' });
      const live = (await client.resources.read('Deal', id))!.meta.validFrom;
      await remove(client, id);
      const rows = await rowsOf(universe, id);
      const tombstone = rows.at(-1)!.validFrom;
      const target = crypto.randomUUID();
      await client.orgTree.ensureNode(target, ROOT_NODE_ID, 'second', 'Second');

      // The refusal names the resource alone and carries the host's latest moment, which the
      // tombstone's write was: the caller's catch-up to it brings the tombstone.
      const refused = (result: TransactionResult) => {
        expect(result.ok).toBe(false);
        const refusal = result as Extract<TransactionResult, { ok: false }>;
        expect(refusal.errors[id]).toEqual({ type: 'deleted' });
        expect(refusal.latestMoment! >= tombstone).toBe(true);
      };
      // Each names the tombstone's version, the one a read by id hands a page.
      refused(await wireTransaction(client, universe, { [id]: { op: 'put', ifUnchangedSince: tombstone, value: { title: 'Back', stage: 'open' } } }));
      refused(await wireTransaction(client, universe, { [id]: { op: 'move', ifUnchangedSince: tombstone, nodeId: target } }));
      refused(await wireTransaction(client, universe, { [id]: { op: 'delete', ifUnchangedSince: tombstone } }));
      // A put by someone else naming the version the delete closed is no repeat of anything, and
      // is refused as deleted too: a conflict would hand them the tombstone to write again from.
      refused(await wireTransaction(other, universe, { [id]: { op: 'put', ifUnchangedSince: live, value: { title: 'Back', stage: 'open' } } }));
      // The deleter's own put and move naming that version, holding what the resource held, are
      // no repeat of the delete, though the tombstone follows that version and holds that value.
      refused(await wireTransaction(client, universe, { [id]: { op: 'put', ifUnchangedSince: live, value: { title: 'Acme', stage: 'open' } } }));
      refused(await wireTransaction(client, universe, { [id]: { op: 'move', ifUnchangedSince: live, nodeId: ROOT_NODE_ID } }));
      expect(await rowsOf(universe, id)).toEqual(rows);

      // Through the client's engine, with a resolver that would keep its own value on a conflict.
      const before = framesTo(universe);
      const refusal = await client.resources.transaction(
        { [id]: { op: 'put', typeName: 'Deal', ifUnchangedSince: tombstone, value: { title: 'Back', stage: 'open' } } },
        { onTransactionResourceResolution: (_rid: string, r: { kind: string; local?: { value: unknown } }) => (r.kind === 'conflict-pending' ? { kind: 'use-this', value: r.local!.value } : undefined) } as never,
      ).catch((e: Error) => e);
      expect((refusal as Error).name).toBe('TransactionRefusedError');
      expect('retryable' in (refusal as object)).toBe(false);
      const resolution = (refusal as unknown as { resources: Record<string, { kind: string; tombstone?: Snapshot }> }).resources[id]!;
      expect(resolution.kind).toBe('deleted');
      expect(resolution.tombstone?.meta.validFrom).toBe(tombstone);
      // The transaction and the catch-up that read the tombstone; a resend would be a third.
      expect(framesTo(universe) - before).toBe(2);
      expect(await rowsOf(universe, id)).toEqual(rows);
    });
  });

  // MUTATIONS: take the version before a write by `validTo` alone in `#changes`, as the last such
  // row → the push patches from the tombstone, and the list keeps the resource. (Taken as the
  // first such row it holds only because rows arrive in primary-key order, which nothing asks for.)
  // Drop the tombstone test from the push → the list keeps the resource.
  it('a live query holding it receives `null` at the delete, and a catch-up from before the delete answers `null`', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const kept = await deal(client, { title: 'Kept', stage: 'open' });
    const gone = await deal(client, { title: 'Gone', stage: 'open' });
    const query: QueryDescriptor = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': 'open' } };
    using open = client.resources.subscribeCurrent(query);
    await open.ready;
    expect(sorted(open.resourceIds!)).toEqual(sorted([kept, gone]));
    const before = (await client.resources.read('Deal', gone))!.meta.validFrom;

    await remove(client, gone);
    await vi.waitFor(() => expect(open.resourceIds).toEqual([kept]));

    const page = await client.lmz.callAsync('STAR', universe,
      client.ctn<ResourcesHostDO>().resources.catchUp(ONTOLOGY_VERSION, [{ query: storedFormOf('current', query), moment: before }])) as CatchUpPage;
    expect(page.queries[storedHashOf('current', query)]).toEqual({ patch: { [gone]: null } });
  });

  // No door writes a snapshot after a tombstone until a node can be undeleted, so this one is
  // seeded into storage: the row an undelete would open, a millisecond after the gap begins.
  // MUTATION: join a version's `validTo` to the next one's `validFrom` in `#successorOf` → the
  // tombstone is found as its own successor, the repeat is not recognized, and it is refused.
  it('the snapshot after a tombstone is the tombstone\'s successor, so a repeat of the write that opened it is recognized', async () => {
    const universe = uniqueScope();
    using client = await pageClient(await loginAt(universe));
    const id = await deal(client, { title: 'Acme', stage: 'open' });
    const back = { title: 'Back', stage: 'won' };
    const twin = await deal(client, back); // its stored text is what a write of `back` stores
    await remove(client, id);
    const [, tombstone] = await rowsOf(universe, id) as [Row, Row];
    const after = new Date(Date.parse(tombstone.validFrom) + 1).toISOString();
    const stored = (await rowsOf(universe, twin))[0]!.value;
    await inHost(universe, (ctx) => {
      ctx.storage.sql.exec('UPDATE Snapshots SET latest = 0 WHERE resourceId = ? AND validFrom = ?', id, tombstone.validFrom);
      ctx.storage.sql.exec(
        `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
         VALUES (?, ?, 'Deal', ?, ?, ?, ?, 0, 1, ?)`,
        id, ROOT_NODE_ID, ONTOLOGY_VERSION, after, END_OF_TIME, tombstone.recordedClaims, stored);
      requireOneLatest(ctx.storage.sql);
    });

    // The write that would have opened the seeded row names the tombstone's version. Sent again,
    // it is answered the moment the row was written at, and writes nothing.
    expect(await wireTransaction(client, universe, { [id]: { op: 'put', ifUnchangedSince: tombstone.validFrom, value: back } }))
      .toEqual({ ok: true, validFrom: after });
    // The delete's own repeat still finds the tombstone as the successor of the version it closed.
    const [created] = await rowsOf(universe, id) as [Row];
    expect(await wireTransaction(client, universe, { [id]: { op: 'delete', ifUnchangedSince: created.validFrom } }))
      .toEqual({ ok: true, validFrom: tombstone.validFrom });
    expect((await rowsOf(universe, id)).map((r) => r.validFrom)).toEqual([created.validFrom, tombstone.validFrom, after]);
    // The tombstone is as the delete left it.
    expect((await rowsOf(universe, id))[1]!.validTo).toBe(tombstone.validFrom);
  });
});
