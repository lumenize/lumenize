/**
 * The one `Subscriptions` table a host's plane keeps — what its schema refuses, and that each
 * remover takes only its own kind — and how a Profile's table from before the address column is
 * rebuilt.
 *
 * The schema limbs write the table in-DO (`runInDurableObject`) because no client can construct
 * what they test. The table refuses a row that breaks its kind, so the CHECK is the whole control
 * for a query row missing its `sub`, and no limb could build one through the API. A Profile's
 * old table exists only on a Profile that ran the code before the address column. The remover and
 * audience limbs drive real clients, and read back rows no running stack shows from outside, which
 * is why they are in-lane too.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID, storedHashOf } from '@lumenize/resources';
import { ensureSubscribersTable } from '@lumenize/mesh/auth/profile';
import type { QueryDescriptor, SubscriptionKind, TransactionResult } from '@lumenize/resources';
import { adminClientAt, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

/** Each universe's founder has its own address: one address may own at most MAX_GALAXIES_PER_OWNER
 *  galaxies, and every founding's claim writes one, so a shared address hits the cap mid-file. */
const adminOf = (scope: string) => `admin-${scope.split('.')[0]}@example.com`;

const VERSION = 'v1';
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');
const uuid = () => crypto.randomUUID();
const uniqueStar = () => `subt-${uuid().slice(0, 8)}.app.tenant-a`;

async function starAdmin(star: string): Promise<NebulaClientTest> {
  const { client } = await adminClientAt(NebulaClientTest, new Browser(), star, star, adminOf(star));
  client.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  expect(client.lastError).toBeUndefined();
  return client;
}

async function commit(admin: NebulaClientTest, star: string, ops: Parameters<NebulaClientTest['callStarTransaction']>[2]) {
  admin.callStarTransaction(star, VERSION, ops);
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect((admin.lastResult as TransactionResult).ok).toBe(true);
}

const inStar = <T,>(star: string, fn: (inst: any, state: DurableObjectState) => T): Promise<T> =>
  (runInDurableObject as any)((env as any).STAR.getByName(star), fn);

const rows = (star: string, kind: SubscriptionKind, clientAddress: string) => inStar(star, (_i, s) =>
  s.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = ? AND clientAddress = ?', kind, clientAddress)
    .toArray()[0].n as number);

// ── The schema ─────────────────────────────────────────────────────────────────────────────────

type Row = {
  kind: string; topic: string; sub: string | null; profileId: string | null;
  dominionOverHost: number | null; query: string | null; typeName: string | null; nodeId: string | null;
};
/** A well-formed row of each kind; every refused case below is one of these with one column changed. */
const WELL_FORMED: Record<SubscriptionKind, Row> = {
  resource: { kind: 'resource', topic: 'r1', sub: null, profileId: null, dominionOverHost: null, query: null, typeName: null, nodeId: null },
  query: { kind: 'query', topic: 'h1', sub: 's', profileId: 'p', dominionOverHost: 1, query: '{}', typeName: 'T', nodeId: 'n' },
  roster: { kind: 'roster', topic: 'h1', sub: null, profileId: null, dominionOverHost: null, query: null, typeName: null, nodeId: null },
};

function insert(state: DurableObjectState, row: Row, clientAddress: string): void {
  state.storage.sql.exec(
    `INSERT INTO Subscriptions (kind, topic, clientAddress, sub, profileId, dominionOverHost, query, typeName, nodeId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.kind, row.topic, clientAddress, row.sub, row.profileId, row.dominionOverHost, row.query,
    row.typeName, row.nodeId,
  );
}

describe('the Subscriptions table refuses a row that breaks its kind', () => {
  it('a well-formed row of each kind inserts', async () => {
    const star = uniqueStar();
    await starAdmin(star);
    const written = await inStar(star, (_i, s) => {
      for (const row of Object.values(WELL_FORMED)) insert(s, row, `ok-${row.kind}`);
      return s.storage.sql.exec(`SELECT kind FROM Subscriptions WHERE clientAddress LIKE 'ok-%' ORDER BY kind`).toArray().map((r) => r.kind);
    });
    expect(written).toEqual(['query', 'resource', 'roster']);
  });

  // One case per (kind, column) pair a rule names, plus a dominion bit of 2 and a kind outside the
  // three. Each CHECK is its own constraint, so removing one reds exactly its own cases — a rule
  // written as `sub IS NOT NULL` alone, say, reds every `profileId` case. Only a query row carries
  // whose it is and their verdict: the agent's reply stream reads them, and a resource row sends
  // only a moment.
  it.each([
    ['resource', 'sub', 's'], ['resource', 'profileId', 'p'], ['resource', 'dominionOverHost', 0], ['resource', 'query', '{}'],
    ['query', 'sub', null], ['query', 'profileId', null], ['query', 'dominionOverHost', null], ['query', 'query', null],
    ['query', 'dominionOverHost', 2],
    ['query', 'typeName', null], ['query', 'nodeId', null],
    ['resource', 'typeName', 'T'], ['resource', 'nodeId', 'n'], ['roster', 'typeName', 'T'], ['roster', 'nodeId', 'n'],
    ['roster', 'sub', 's'], ['roster', 'profileId', 'p'], ['roster', 'dominionOverHost', 0], ['roster', 'query', '{}'],
    // The tree is held as a query of its nodes, so `tree` is no kind of row.
    ['roster', 'kind', 'bogus'], ['roster', 'kind', 'tree'],
  ] as Array<[SubscriptionKind, keyof Row, string | number | null]>)('a %s row with %s = %s is refused', async (kind, column, value) => {
    const star = uniqueStar();
    await starAdmin(star);
    const outcome = await inStar(star, (_i, s) => {
      try { insert(s, { ...WELL_FORMED[kind], [column]: value }, 'bad'); return 'inserted'; }
      catch (e) { return (e as Error).message; }
    });
    expect(outcome).toMatch(/CHECK constraint failed/);
  });
});

// ── Each kind hears only its own updates ───────────────────────────────────────────────────────

describe('each kind hears only its own updates', () => {
  it('a resource, a query and a roster subscriber on one topic each receive their own kind and no other', async () => {
    const star = uniqueStar();
    const admin = await starAdmin(star);
    const P = uuid();
    const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } };
    const topic = storedHashOf('current', query); // the resource shares the query's topic, so a missing kind filter shows
    await commit(admin, star, {
      [P]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } },
      [topic]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 't' } },
    });
    const tab = async () => (await adminClientAt(NebulaClientTest, new Browser(), star, star, adminOf(star))).client;
    const r = await tab();
    await r.resources.subscribe('Parent', topic).snapshot;
    const w = await tab();
    await w.subscribeCurrentSubscribers(query).ready;
    const q = await tab();
    const data = q.resources.subscribeCurrent(query);
    await data.ready;
    await vi.waitFor(() => expect(w.lastQuerySubscribersUpdate?.roster).toHaveLength(1)); // q's join
    const counts = (c: NebulaClientTest) => ({
      message: c.pushes.length, resource: c.resourceUpdateCount, roster: c.querySubscribersUpdateCount,
    });
    const before = { r: counts(r), q: counts(q), w: counts(w) };

    // One update of each kind: a resource update, a query member, and q's leave (a roster change).
    admin.callStarRead(star, VERSION, topic);
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    const version = (admin.lastResult as { meta: { validFrom: string } }).meta.validFrom;
    await commit(admin, star, { [topic]: { op: 'update', ifUnchangedSince: version, value: { name: 't2' } } });
    await commit(admin, star, { [uuid()]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c' } } });
    await vi.waitFor(() => expect(data.resourceIds).toHaveLength(1));
    data[Symbol.dispose]();
    await vi.waitFor(() => {
      expect(r.resourceUpdateCount).toBe(before.r.resource + 1);
      expect(w.querySubscribersUpdateCount).toBe(before.w.roster + 1);
    });
    // A round trip on each socket, so a wrong-kind push sent during those updates has landed.
    for (const c of [r, q, w]) await c.resources.read('Parent', P);

    // Mutations: drop the kind filter from the resource or roster audience → a row of
    // another kind on the same topic receives it → red.
    const delta = (c: NebulaClientTest, b: ReturnType<typeof counts>) => {
      const now = counts(c);
      return { message: now.message - b.message, resource: now.resource - b.resource, roster: now.roster - b.roster };
    };
    // A commit's message names only its moment, so the message counts tell the resource row from
    // the query row: r is sent the resource's commit, q the Child's, and w neither.
    expect(delta(r, before.r)).toEqual({ message: 1, resource: 1, roster: 0 });
    expect(delta(q, before.q)).toEqual({ message: 1, resource: 0, roster: 0 });
    expect(delta(w, before.w)).toEqual({ message: 0, resource: 0, roster: 1 });
  });
});

// ── Each remover takes only its own kind ───────────────────────────────────────────────────────

/**
 * One client holding a row of every kind ON ONE TOPIC. Query and roster rows share a topic
 * naturally; the resource is given the query's hash as its id so its row does too. Without that,
 * a remover that dropped its `kind =` filter would still find only its own row.
 */
async function holdEveryKind() {
  const star = uniqueStar();
  const admin = await starAdmin(star);
  const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': uuid() } };
  const topic = storedHashOf('current', query);
  await commit(admin, star, { [topic]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'h' } } });

  const { client } = await adminClientAt(NebulaClientTest, new Browser(), star, star, adminOf(star));
  const resource = client.resources.subscribe('Parent', topic);
  await resource.snapshot;
  const data = client.resources.subscribeCurrent(query);
  await data.ready;
  const watch = client.subscribeCurrentSubscribers(query);
  await watch.ready;
  const id = addressOfClient(client);
  const held = await inStar(star, (_i, s) => s.storage.sql.exec(
    'SELECT kind, topic FROM Subscriptions WHERE clientAddress = ? ORDER BY kind', id).toArray());
  expect(held).toEqual([
    { kind: 'query', topic }, { kind: 'resource', topic }, { kind: 'roster', topic },
  ]);
  return { star, admin, client, id, resource, data, watch };
}

const surviving = async (star: string, id: string) => Object.fromEntries(await Promise.all(
  (['resource', 'query', 'roster'] as const).map(async (k) => [k, await rows(star, k, id)])));

describe('each remover takes only its own kind', () => {
  it('unsubscribing the resource drops the resource row alone', async () => {
    const { star, id, resource } = await holdEveryKind();
    resource[Symbol.dispose]();
    // Mutation: drop `kind = 'resource'` from its remover → the query and roster rows go too → red.
    await vi.waitFor(async () => expect(await rows(star, 'resource', id)).toBe(0));
    expect(await surviving(star, id)).toEqual({ resource: 0, query: 1, roster: 1 });
  });

  it('unsubscribing the data drops the query row alone, and the client, still watching, gets the shrunk roster', async () => {
    const { star, client, id, data } = await holdEveryKind();
    await vi.waitFor(() => expect(client.lastQuerySubscribersUpdate?.roster).toHaveLength(1)); // it watches itself
    data[Symbol.dispose]();
    // Mutation: drop `kind = 'query'` from its remover → the roster row goes too, so no shrunk
    // roster arrives, and the resource row with it → red.
    await vi.waitFor(() => expect(client.lastQuerySubscribersUpdate?.roster).toEqual([]));
    expect(await surviving(star, id)).toEqual({ resource: 1, query: 0, roster: 1 });
  });

  it('unsubscribing the roster drops the roster row alone', async () => {
    const { star, id, watch } = await holdEveryKind();
    watch[Symbol.dispose]();
    // Mutation: drop `kind = 'roster'` from its remover → the resource and query rows go too → red.
    await vi.waitFor(async () => expect(await rows(star, 'roster', id)).toBe(0));
    expect(await surviving(star, id)).toEqual({ resource: 1, query: 1, roster: 0 });
  });

  it('reaping a closed tab from one failed send drops every row of its address', async () => {
    const { star, admin, client, id } = await holdEveryKind();
    await client.holdTree();
    client.disconnect();
    await vi.waitFor(() => expect(client.connectionState).toBe('disconnected'));
    // A tree change reaches this client through the row of its tree query alone, so only that
    // send finds it gone. Its Client subscribes to everything again when it returns.
    await admin.orgTree.ensureNode(uuid(), ROOT_NODE_ID, 'reap', 'Reap');
    // Mutation: remove only the row the failed send went to → the other kinds survive → red.
    await vi.waitFor(async () => expect(await rows(star, 'query', id)).toBe(0));
    expect(await surviving(star, id)).toEqual({ resource: 0, query: 0, roster: 0 });
  });
});

// ── A Profile's table from before the address column ───────────────────────────────────────────
// In-lane, because only storage written by an older build has this shape: no running system can
// produce it now. A pinned identity's Profile on the deployed `test-nebula` outlives every run, so
// it is where one would meet it.

describe('a Profile\'s subscriber table keyed on clientId is rebuilt on the address', () => {
  it('a Profile\'s Subscribers drops its old rows once, and keeps the rows written after', async () => {
    const profile = (env as any).PROFILE.getByName(uuid());
    const seen = await (runInDurableObject as any)(profile, (_i: unknown, s: DurableObjectState) => {
      const sql = s.storage.sql;
      const cols = () => sql.exec('PRAGMA table_info(Subscribers)').toArray().map((c: any) => c.name);
      // A Profile nobody has written has no table yet; the old one is built here as a live one held it.
      sql.exec('DROP TABLE IF EXISTS Subscribers');
      sql.exec(`CREATE TABLE Subscribers (clientId TEXT PRIMARY KEY, subscriberBinding TEXT NOT NULL,
        subscribedAt TEXT NOT NULL DEFAULT '') WITHOUT ROWID`);
      sql.exec(`INSERT INTO Subscribers (clientId, subscriberBinding) VALUES ('old.tab1', 'NEBULA_CLIENT_GATEWAY')`);
      ensureSubscribersTable(sql);
      const migrated = { columns: cols(), rows: sql.exec('SELECT COUNT(*) AS n FROM Subscribers').toArray()[0].n };
      sql.exec(`INSERT INTO Subscribers (clientAddress, subscribedAt) VALUES ('STAR/x/new.tab1', '2026-10-06T00:00:00.000Z')`);
      ensureSubscribersTable(sql);
      return { ...migrated, kept: sql.exec('SELECT clientAddress FROM Subscribers').toArray() };
    });
    // Mutation: drop the table whatever its columns, and the row written after goes too.
    expect(seen.columns).toEqual(['clientAddress', 'subscribedAt']);
    expect(seen.rows).toBe(0);
    expect(seen.kept).toEqual([{ clientAddress: 'STAR/x/new.tab1' }]);
  });
});
