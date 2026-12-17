/**
 * The compiled SQL, run by the SQLite a Durable Object has.
 *
 * The unit tests beside this file pin the SQL text. This file holds what text cannot show: that
 * SQLite accepts each statement, selects the resources the filter means, and uses an index compiled
 * from the same ontology. It writes rows straight into a host's `Snapshots` table, in the stored
 * form the serializer gives them, because the engine is not wired into the Resources plane yet and
 * so no client call reaches it. When it is, a `/live` scenario takes over the selecting half.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { stringify } from '@lumenize/structured-clone';
import { END_OF_TIME, ROOT_NODE_ID } from '../../src/index';
import { compileIndex, compileQuery, compileWhere, findUnqueryable, MAX_BOUND_PARAMS, QUERY_INDEX_PREFIX } from '../../src/query';
import { WRITTEN_SINCE, writtenInSpan } from '../../src/resources';
import type { Filter } from '../../src/query';
import { CLAUSES } from '../../src/query-hash';
import { fields } from './fixture';
import { requireOneLatest } from '../test-worker';

const shared = { city: 'Cary' };
const DEALS: Record<string, Record<string, unknown>> = {
  acme: { title: 'Acme renewal', stage: 'open', priority: 'urgent', amount: 1500, budget: 2000, won: false, due: new Date('2026-12-01T00:00:00Z'), owner: 'p1', address: { city: 'Raleigh', geo: { lat: 35.8 } } },
  globex: { title: 'Globex pilot', stage: 'lead', priority: 'low', amount: 500, budget: null, won: false, owner: 'p2', address: { city: 'Durham' }, note: 'call back' },
  upsell: { title: 'acme upsell', stage: 'won', priority: 'high', amount: 1000, won: true, due: new Date('2026-06-01T00:00:00Z'), owner: 'p1', note: undefined },
  initech: { title: 'Initech', stage: 'open', priority: 'blocker', won: false, owner: 'p2', note: 'Ünïcode 😀 tail' },
  infinite: { title: 'Infinite', stage: 'lead', amount: Infinity, budget: -Infinity, won: false, owner: 'p3' },
};

type Sql = { exec: (query: string, ...bindings: unknown[]) => { toArray: () => Array<Record<string, unknown>> } };

async function inHost<T>(name: string, run: (sql: Sql) => T | Promise<T>): Promise<T> {
  const stub = env.STAR.getByName(name);
  return (runInDurableObject as any)(stub, (_instance: unknown, state: { storage: { sql: Sql } }) => run(state.storage.sql));
}

async function seed(name: string): Promise<void> {
  const rows: Array<[string, string, string, string, number, string]> = [];
  for (const [id, value] of Object.entries(DEALS)) rows.push([id, 'Deal', '2026-01-01T00:00:00.000Z', END_OF_TIME, 0, await stringify(value)]);
  // Rows a query for current Deals must never return: superseded, deleted, and another type.
  rows.push(['acme', 'Deal', '2025-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 0, await stringify({ ...DEALS.acme, stage: 'lead' })]);
  // A deleted Deal: the version its delete closed, and the tombstone, which opened and closed there.
  rows.push(['gone', 'Deal', '2025-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 0, await stringify({ ...DEALS.acme })]);
  rows.push(['gone', 'Deal', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1, await stringify({ ...DEALS.acme })]);
  rows.push(['task', 'Task', '2026-01-01T00:00:00.000Z', END_OF_TIME, 0, await stringify({ title: 'Acme renewal', stage: 'open' })]);
  await inHost(name, (sql) => {
    for (const [id, typeName, validFrom, validTo, deleted, value] of rows) {
      // A resource's newest row is the one still open, or its tombstone, which opens and closes at once.
      const latest = validTo === END_OF_TIME || validFrom === validTo ? 1 : 0;
      sql.exec(
        `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
         VALUES (?, ?, ?, 'v1', ?, ?, '{}', ?, ?, ?)`,
        id, ROOT_NODE_ID, typeName, validFrom, validTo, deleted, latest, value,
      );
    }
    requireOneLatest(sql);
  });
}

/** A filter as `queryCurrent` stores it: its clause, then the filter as given. */
const current = (filter: Filter): Filter => ({ ...CLAUSES.current, ...filter });

/**
 * Every current Deal `filter` matches, read through `queryCurrent`'s clause. It allows the scan, so
 * a filter is judged for what it selects whether or not an index could look anything up for it.
 */
async function select(name: string, filter: Filter): Promise<string[]> {
  const { where, params } = compileQuery(fields(), 'Deal', current(filter), [], { allowScan: true });
  return inHost(name, (sql) =>
    sql.exec(`SELECT resourceId FROM Snapshots WHERE ${where} ORDER BY resourceId`, ...params).toArray().map((row) => row.resourceId as string));
}

async function plan(name: string, query: string, ...params: unknown[]): Promise<string> {
  return inHost(name, (sql) => sql.exec(`EXPLAIN QUERY PLAN ${query}`, ...params).toArray().map((row) => String(row.detail)).join(' | '));
}

/**
 * The plan of a compiled filter read through `index`, named as the plane's page read names it.
 * Unnamed, SQLite takes `idx_Snapshots_written` for the filter's `typeName = ?`, and the plane never
 * leaves that choice to it.
 */
async function planThrough(name: string, index: string, where: string, params: unknown[]): Promise<string> {
  return plan(name, `SELECT resourceId FROM Snapshots INDEXED BY "${index}" WHERE ${where}`, ...params);
}

async function queryIndexes(name: string): Promise<string[]> {
  return inHost(name, (sql) =>
    sql.exec(`SELECT name FROM sqlite_master WHERE type = 'index' AND substr(name, 1, ?) = ?`, QUERY_INDEX_PREFIX.length, QUERY_INDEX_PREFIX)
      .toArray().map((row) => row.name as string));
}

describe('a compiled filter selects the resources it means', () => {
  const host = `query-${crypto.randomUUID().slice(0, 8)}`;
  beforeAll(() => seed(host));

  const ALL = ['acme', 'globex', 'infinite', 'initech', 'upsell'];
  const cases: Array<[string, Filter, string[]]> = [
    ['no conditions: every current Deal, and no superseded, deleted or Task row', {}, ALL],
    ['equality on a string', { 'value.title': 'Acme renewal' }, ['acme']],
    ['equality on an enum', { 'value.stage': 'open' }, ['acme', 'initech']],
    ['equality on a number', { 'value.amount': 1000 }, ['upsell']],
    ['equality on a boolean', { 'value.won': true }, ['upsell']],
    ['equality on false', { 'value.won': false }, ['acme', 'globex', 'infinite', 'initech']],
    ['equality on a Date', { 'value.due': new Date('2026-12-01T00:00:00Z') }, ['acme']],
    ['equality on a relationship id', { 'value.owner': 'p1' }, ['acme', 'upsell']],
    ['a dotted path into an object', { 'value.address.city': 'Durham' }, ['globex']],
    ['a dotted path two levels down', { 'value.address.geo.lat': { $gt: 35 } }, ['acme']],
    ['several fields are ANDed', { 'value.stage': 'open', 'value.owner': 'p2' }, ['initech']],
    ['$gt on a number skips absent, null and Infinity', { 'value.amount': { $gt: 900 } }, ['acme', 'upsell']],
    ['$gte', { 'value.amount': { $gte: 1000 } }, ['acme', 'upsell']],
    ['$lt on a number skips -Infinity and null', { 'value.budget': { $lt: 5000 } }, ['acme']],
    ['$lte', { 'value.amount': { $lte: 500 } }, ['globex']],
    ['a range', { 'value.amount': { $gt: 500, $lt: 1500 } }, ['upsell']],
    ['$gt on a Date', { 'value.due': { $gt: new Date('2026-07-01T00:00:00Z') } }, ['acme']],
    ['$lt on a Date skips a Deal with no due date', { 'value.due': { $lt: new Date('2027-01-01T00:00:00Z') } }, ['acme', 'upsell']],
    ['$gt on a string compares bytes, so lower case sorts last', { 'value.title': { $gt: 'Z' } }, ['upsell']],
    ['$ne also matches a Deal whose field holds no value', { 'value.amount': { $ne: 1500 } }, ['globex', 'infinite', 'initech', 'upsell']],
    ['$in', { 'value.stage': { $in: ['lead', 'won'] } }, ['globex', 'infinite', 'upsell']],
    ['$in with no values matches nothing', { 'value.stage': { $in: [] } }, []],
    ['$gt on a fixed list follows declared order, not the alphabet', { 'value.priority': { $gt: 'low' } }, ['acme', 'initech', 'upsell']],
    ['$gte on a fixed list', { 'value.priority': { $gte: 'urgent' } }, ['acme', 'initech']],
    ['$lt on a fixed list', { 'value.priority': { $lt: 'urgent' } }, ['globex', 'upsell']],
    ['$lte on a fixed list skips a Deal with no value', { 'value.priority': { $lte: 'blocker' } }, ['acme', 'globex', 'initech', 'upsell']],
    ['$lt on the first value matches nothing', { 'value.priority': { $lt: 'low' } }, []],
    ['$nin also matches a Deal whose field holds no value', { 'value.amount': { $nin: [500, 1000] } }, ['acme', 'infinite', 'initech']],
    ['$nin with no values matches everything', { 'value.amount': { $nin: [] } }, ALL],
    ['$exists true: a value of the declared type', { 'value.amount': { $exists: true } }, ['acme', 'globex', 'upsell']],
    ['$exists false: absent, and Infinity', { 'value.amount': { $exists: false } }, ['infinite', 'initech']],
    ['null: absent, null and -Infinity', { 'value.budget': null }, ['globex', 'infinite', 'initech', 'upsell']],
    ['null on a field set to undefined', { 'value.note': null }, ['acme', 'infinite', 'upsell']],
    ['$exists on an object', { 'value.address': { $exists: true } }, ['acme', 'globex']],
    ['null on an object', { 'value.address': null }, ['infinite', 'initech', 'upsell']],
    ['$exists on a Date', { 'value.due': { $exists: false } }, ['globex', 'infinite', 'initech']],
    ['$startsWith is case-sensitive', { 'value.title': { $startsWith: 'Acme' } }, ['acme']],
    ['$startsWith with nothing matches every string', { 'value.note': { $startsWith: '' } }, ['globex', 'initech']],
    ['$startsWith ending in a character past the range form', { 'value.note': { $startsWith: 'Ünïcode 😀' } }, ['initech']],
    ['$endsWith', { 'value.title': { $endsWith: 'pilot' } }, ['globex']],
    ['$endsWith counts characters, not UTF-16 units', { 'value.note': { $endsWith: '😀 tail' } }, ['initech']],
    ['$contains', { 'value.title': { $contains: 'cme' } }, ['acme', 'upsell']],
    ['$or', { $or: [{ 'value.stage': 'won' }, { 'value.owner': 'p2' }] }, ['globex', 'initech', 'upsell']],
    ['$and', { $and: [{ 'value.stage': 'open' }, { 'value.amount': { $gt: 1000 } }] }, ['acme']],
    ['$nor also matches a Deal whose fields hold no value', { $nor: [{ 'value.amount': { $gt: 900 } }, { 'value.stage': 'lead' }] }, ['initech']],
    ['$not also matches a Deal whose field holds no value', { $not: { 'value.amount': { $gt: 900 } } }, ['globex', 'infinite', 'initech']],
    ['$not on a field', { 'value.amount': { $not: { $gt: 900 } } }, ['globex', 'infinite', 'initech']],
  ];

  it.each(cases)('%s', async (_name, filter, expected) => {
    expect(await select(host, filter)).toEqual(expected);
  });

  // The clause alone, against one snapshot by its key: the probe that asks whether a write
  // entered or left a query's results. The superseded `acme` row held `stage: 'lead'`.
  it('the clause alone judges one snapshot, current or not', async () => {
    const { sql: clause, params } = compileWhere(fields(), 'Deal', { 'value.stage': 'lead' });
    const matches = (validFrom: string) => inHost(host, (sql) =>
      sql.exec(`SELECT 1 AS hit FROM Snapshots WHERE resourceId = ? AND validFrom = ? AND ${clause}`, 'acme', validFrom, ...params).toArray().length);
    expect(await matches('2025-01-01T00:00:00.000Z')).toBe(1);
    expect(await matches('2026-01-01T00:00:00.000Z')).toBe(0);
  });

  it('the value check names exactly the rows whose numbers a comparison skips', async () => {
    const flagged: string[] = [];
    for (const [id, value] of Object.entries(DEALS)) {
      if (findUnqueryable(fields(), 'Deal', await stringify(value)).length > 0) flagged.push(id);
    }
    expect(flagged).toEqual(['infinite']);
    const aliased = await stringify({ ...DEALS.acme, address: shared, other: shared });
    expect(findUnqueryable(fields(), 'Deal', aliased)).toEqual([]);
  });
});

describe('an index compiled from the same ontology serves the query', () => {
  const host = `index-${crypto.randomUUID().slice(0, 8)}`;
  beforeAll(() => seed(host));

  it('is created, used by a query on its leading field, and dropped', async () => {
    const spec = { type: 'Deal', fields: ['stage', 'amount'] };
    const index = compileIndex(fields(), spec);
    const { where, params } = compileQuery(fields(), 'Deal', current({ 'value.stage': 'open', 'value.amount': { $gt: 1000 } }), [spec]);
    const query = `SELECT resourceId FROM Snapshots WHERE ${where}`;

    expect(await plan(host, query, ...params)).not.toContain(QUERY_INDEX_PREFIX);
    await inHost(host, (sql) => { sql.exec(index.createSql); });
    expect(await queryIndexes(host)).toEqual([index.name]);
    // SEARCH is a lookup by the index's key; SCAN would be a walk of every row in it.
    const served = `SEARCH Snapshots USING INDEX ${index.name}`;
    expect(await planThrough(host, index.name, where, params)).toContain(served);
    // A second create is a no-op, and the query still answers as it did with no index.
    await inHost(host, (sql) => { sql.exec(index.createSql); });
    expect(await select(host, { 'value.stage': 'open', 'value.amount': { $gt: 1000 } })).toEqual(['acme']);

    // The leading field alone is looked up. The second field alone is not: SQLite may still walk
    // the index, since it holds only current Deals, but it cannot look a key up in it.
    const leading = compileQuery(fields(), 'Deal', current({ 'value.stage': 'lead' }), [spec]);
    expect(await planThrough(host, index.name, leading.where, leading.params)).toContain(served);
    const second = compileQuery(fields(), 'Deal', current({ 'value.amount': 1000 }), [spec], { allowScan: true });
    expect(second.access).toBe('scan');
    expect(await planThrough(host, index.name, second.where, second.params)).not.toContain('SEARCH');
    // Which is why the compiler refuses that filter with this index alone, unless the scan is allowed.
    expect(() => compileQuery(fields(), 'Deal', current({ 'value.amount': 1000 }), [spec])).toThrow('This filter would read every current Deal');

    // The drop is read from the catalogue: asked again in the same words, EXPLAIN here answers
    // with the plan it gave before the drop.
    await inHost(host, (sql) => { sql.exec(index.dropSql); });
    expect(await queryIndexes(host)).toEqual([]);
    expect(await select(host, { 'value.stage': 'open', 'value.amount': { $gt: 1000 } })).toEqual(['acme']);
  });

  it('serves a Date, a dotted path and a prefix', async () => {
    for (const [path, filter] of [
      ['due', { 'value.due': { $gt: new Date('2026-07-01T00:00:00Z') } }],
      ['address.city', { 'value.address.city': 'Durham' }],
      ['title', { 'value.title': { $startsWith: 'Acme' } }],
    ] as Array<[string, Filter]>) {
      const index = compileIndex(fields(), { type: 'Deal', fields: [path] });
      await inHost(host, (sql) => { sql.exec(index.createSql); });
      const { where, params } = compileQuery(fields(), 'Deal', current(filter), [{ type: 'Deal', fields: [path] }]);
      expect(await planThrough(host, index.name, where, params), path).toContain(`SEARCH Snapshots USING INDEX ${index.name}`);
      await inHost(host, (sql) => { sql.exec(index.dropSql); });
    }
  });
});

// The rule `compileQuery` holds: every filter it accepts gives SQLite a key to look up, whatever
// else the filter carries, so none of them reads every current Deal.
describe('every filter compileQuery accepts is looked up in an index', () => {
  const host = `lookup-${crypto.randomUUID().slice(0, 8)}`;
  const specs = [{ type: 'Deal', fields: ['stage', 'amount'] }, { type: 'Deal', fields: ['title'] }, { type: 'Deal', fields: ['owner'] }];
  beforeAll(async () => {
    await seed(host);
    await inHost(host, (sql) => { for (const spec of specs) sql.exec(compileIndex(fields(), spec).createSql); });
  });

  it.each<[string, Filter, string[]]>([
    ['equality', { 'value.stage': 'open' }, ['acme', 'initech']],
    ['$in', { 'value.stage': { $in: ['lead', 'won'] } }, ['globex', 'infinite', 'upsell']],
    ['ordering on a fixed list of values', { 'value.stage': { $gt: 'lead' } }, ['acme', 'initech', 'upsell']],
    ['a prefix', { 'value.title': { $startsWith: 'Acme' } }, ['acme']],
    ['a range on a string', { 'value.title': { $gte: 'Globex' } }, ['globex', 'infinite', 'initech', 'upsell']],
    ['equality beside $ne', { 'value.stage': 'open', 'value.amount': { $ne: 1500 } }, ['initech']],
    ['equality beside null', { 'value.stage': 'lead', 'value.budget': null }, ['globex', 'infinite']],
    ['equality beside $exists false', { 'value.owner': 'p2', 'value.amount': { $exists: false } }, ['initech']],
    ['equality beside $nin and $not', { 'value.owner': 'p1', 'value.amount': { $nin: [1000] }, $not: { 'value.won': true } }, ['acme']],
    ['equality beside $nor and $contains', { 'value.owner': 'p2', $nor: [{ 'value.stage': 'lead' }], 'value.title': { $contains: 'tech' } }, ['initech']],
    ['equality inside $and', { $and: [{ 'value.owner': 'p1' }, { $or: [{ 'value.won': true }, { 'value.amount': { $gt: 1200 } }] }] }, ['acme', 'upsell']],
  ])('%s', async (_name, filter, expected) => {
    const { where, params, access, index } = compileQuery(fields(), 'Deal', current(filter), specs);
    expect(access).toBe('index');
    expect(await planThrough(host, compileIndex(fields(), index!).name, where, params)).toContain('SEARCH Snapshots USING INDEX idx_Snapshots_q_Deal:');
    expect(await select(host, filter)).toEqual(expected);
  });
});

// A filter on a snapshot's meta, run in SQLite against rows seeded in stored form. Seeded rather
// than written through a client because the rows differ in what no one login can vary: the page
// a write came from, and an agent acting for a person.
describe('a filter names a snapshot\'s meta', () => {
  const host = `meta-${crypto.randomUUID().slice(0, 8)}`;
  const claims = {
    admin: { sub: 's-admin', profileId: 'p-admin', access: { authScope: 'acme.crm', scopeAdmin: true }, aud: 'acme.crm' },
    member: { sub: 's-member', profileId: 'p-member', access: { authScope: 'acme.crm' }, aud: 'acme.crm' },
    elsewhere: { sub: 's-member', profileId: 'p-member', access: { authScope: 'acme' }, aud: 'acme.crm.tenant1' },
    agent: { sub: 's-member', profileId: 'p-member', act: { sub: 'agent:lumenize' }, access: { authScope: 'acme.crm' }, aud: 'acme.crm' },
  };
  // id, stage, the moment it was written, and who wrote it.
  const rows: Array<[string, string, string, keyof typeof claims]> = [
    ['early-open', 'open', '2026-11-30T00:00:00.000Z', 'admin'],
    ['late-open', 'open', '2026-12-02T00:00:00.000Z', 'member'],
    ['late-lead', 'lead', '2026-12-03T00:00:00.000Z', 'elsewhere'],
    ['by-agent', 'open', '2026-12-04T00:00:00.000Z', 'agent'],
  ];
  const spec = { type: 'Deal', fields: ['stage'] };
  beforeAll(async () => {
    const seeded = await Promise.all(rows.map(async ([id, stage]) => [id, await stringify({ title: id, stage })] as const));
    await inHost(host, (sql) => {
      for (const [i, [id, , validFrom, who]] of rows.entries()) {
        sql.exec(
          `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
           VALUES (?, ?, 'Deal', 'v1', ?, ?, ?, 0, 1, ?)`,
          id, ROOT_NODE_ID, validFrom, END_OF_TIME, JSON.stringify(claims[who]), seeded[i]![1]);
      }
      requireOneLatest(sql);
      sql.exec(compileIndex(fields(), spec).createSql);
    });
  });

  // MUTATION: compile `meta.validFrom` to a path into `value` → no row matches.
  it('what changed since a moment, beside an indexed field, is looked up in that field\'s index', async () => {
    const filter: Filter = { 'meta.validFrom': { $gt: '2026-12-01T00:00:00.000Z' }, 'value.stage': 'open' };
    const { where, params, access, index } = compileQuery(fields(), 'Deal', current(filter), [spec]);
    expect(access).toBe('index');
    expect(await planThrough(host, compileIndex(fields(), index!).name, where, params)).toContain('SEARCH Snapshots USING INDEX idx_Snapshots_q_Deal:stage');
    expect(await select(host, filter)).toEqual(['by-agent', 'late-open']);
  });

  // MUTATION: bind a boolean as the text 'true' → the first holds nothing.
  it.each<[string, Filter, string[]]>([
    ['what an admin wrote', { 'meta.recordedClaims.access.scopeAdmin': true }, ['early-open']],
    ['what was written from one page', { 'meta.recordedClaims.aud': 'acme.crm.tenant1' }, ['late-lead']],
    ['what the agent wrote for a person', { 'meta.recordedClaims.act.sub': 'agent:lumenize' }, ['by-agent']],
    ['what no admin wrote', { 'meta.recordedClaims.access.scopeAdmin': { $ne: true } }, ['by-agent', 'late-lead', 'late-open']],
    ['what a person wrote themselves', { 'meta.recordedClaims.act': null, 'meta.recordedClaims.sub': 's-member' }, ['late-lead', 'late-open']],
  ])('%s', async (_name, filter, expected) => {
    expect(await select(host, filter)).toEqual(expected);
  });
});

// The statement a page read runs for a query that scans, as `#readPage` builds it: the node index,
// named, with the subtree bound as one array.
describe('a query that scans reads its node\'s subtree through the node index', () => {
  const host = `node-${crypto.randomUUID().slice(0, 8)}`;
  beforeAll(() => seed(host));

  // MUTATION: drop `nodeId IN (…)` from the page read, or the index's `nodeId` column, and the plan scans.
  it('`{}` at a node is a search of `idx_Snapshots_node`, not a scan', async () => {
    const { where, params, access } = compileQuery(fields(), 'Deal', current({}), [], { allowScan: true });
    expect(access).toBe('scan');
    const detail = await plan(host,
      // It reads `value`, as a page read does. A statement that reads only what the index holds is
      // answered from the index alone, since the index holds `deleted` and its WHERE says `latest`.
      `SELECT resourceId, value FROM Snapshots INDEXED BY "idx_Snapshots_node" WHERE ${where} AND nodeId IN (SELECT value FROM json_each(?))`,
      ...params, JSON.stringify([ROOT_NODE_ID]));
    expect(detail).toContain('SEARCH Snapshots USING INDEX idx_Snapshots_node (nodeId=?');
  });
});

// The plane's own statement for a catch-up's find, run as `doCatchUp` runs it, once per type.
describe('a catch-up finds what was written since from the index alone', () => {
  const host = `written-${crypto.randomUUID().slice(0, 8)}`;
  beforeAll(() => seed(host));

  // MUTATION: read several types through `typeName IN`, or select `length(value)` in the find, and
  // the plan sorts or opens each row.
  it('one type is a search of `idx_Snapshots_written` that opens no row and sorts nothing', async () => {
    const detail = await plan(host, WRITTEN_SINCE, 'Deal', '');
    expect(detail).toBe('SEARCH Snapshots USING COVERING INDEX idx_Snapshots_written (typeName=? AND validFrom>?)');
  });
});

// The plane's own statement for a batch's written part, as `doSync` builds it for each type.
// Forty writes of each of three types, one a second, and a second Deal at the twentieth second.
// A later page resumes after `d20`, the Deal written at the twentieth second, which the merge
// reads after that second's Contact and before its Task.
describe('a batch\'s later page reads from where the last one stopped', () => {
  const host = `span-${crypto.randomUUID().slice(0, 8)}`;
  const second = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
  const ids = (prefix: string, from: number) => Array.from({ length: 40 - from }, (_, i) => `${prefix}${String(from + i).padStart(2, '0')}`);
  beforeAll(() => inHost(host, (sql) => {
    const write = (resourceId: string, typeName: string, at: number) => sql.exec(
      `INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
       VALUES (?, ?, ?, 'v1', ?, ?, '{}', 0, 1, '{}')`,
      resourceId, ROOT_NODE_ID, typeName, second(at), END_OF_TIME,
    );
    for (let i = 0; i < 40; i++) for (const [prefix, typeName] of [['c', 'Contact'], ['d', 'Deal'], ['t', 'Task']]) write(`${prefix}${String(i).padStart(2, '0')}`, typeName, i);
    write('e20', 'Deal', 20);
  }));
  const at = { moment: second(20), typeName: 'Deal', resourceId: 'd20' };

  // MUTATION: bound a later page below by the span's start, with the resume a filter beside it
  // (`validFrom > ? AND (validFrom > ? OR (validFrom = ? AND resourceId > ?))`), and every case
  // but the first reads the twenty writes before the resume again.
  it.each([
    ['the first page, from the span\'s start', 'Contact', undefined, ids('c', 0), 'validFrom>?'],
    ['a type the last page read past', 'Contact', at, ids('c', 21), 'validFrom>?'],
    ['the type the last page stopped in', 'Deal', at, ['e20', ...ids('d', 21)], '(validFrom,resourceId)>(?,?)'],
    ['a type the last page has not reached', 'Task', at, ids('t', 20), 'validFrom>?'],
  ] as const)('%s reads only its own writes, from `idx_Snapshots_written` alone', async (_name, typeName, resume, expected, lower) => {
    const { sql, params } = writtenInSpan(typeName, second(-1), second(39), resume);
    const read = await inHost(host, (s) => {
      const cursor = (s as unknown as SqlStorage).exec<{ resourceId: string }>(sql, ...params);
      return { ids: cursor.toArray().map((row) => row.resourceId), rowsRead: cursor.rowsRead };
    });
    expect(read.ids).toEqual(expected);
    // SQLite also counts the entry past the last it returns, and a seek by row value the one it seeks past.
    expect(read.rowsRead, 'rows read').toBeLessThanOrEqual(expected.length + 2);
    expect(await plan(host, sql, ...params)).toBe(`SEARCH Snapshots USING COVERING INDEX idx_Snapshots_written (typeName=? AND ${lower} AND validFrom<?)`);
  });
});

describe('the bound-parameter limit the compiler holds', () => {
  it(`is what SQLite here enforces: ${MAX_BOUND_PARAMS} bind, one more is refused`, async () => {
    const host = `limit-${crypto.randomUUID().slice(0, 8)}`;
    const run = (count: number) => inHost(host, (sql) => {
      try {
        sql.exec(`SELECT ${Array.from({ length: count }, () => '?').join(' + ')} AS total`, ...Array.from({ length: count }, () => 1)).toArray();
        return 'ran';
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(await run(MAX_BOUND_PARAMS)).toBe('ran');
    expect(await run(MAX_BOUND_PARAMS + 1)).not.toBe('ran');
  });
});
