/**
 * The WHERE compiler's text, its bound values and its refusals. Pure: a filter and an ontology in,
 * SQL out, so it needs no running system. `query-sqlite.test.ts` runs the same SQL in SQLite.
 */
import { describe, it, expect } from 'vitest';
import { compileQuery, compileWhere, MAX_BOUND_PARAMS, QueryError } from '../../src/query';
import type { Filter } from '../../src/query';
import { CLAUSES } from '../../src/query-hash';
import { fields } from './fixture';

const where = (filter: Filter) => compileWhere(fields(), 'Deal', filter);
/** A filter as `queryCurrent` stores it: its clause, then the filter as given. */
const current = (filter: Filter): Filter => ({ ...CLAUSES.current, ...filter });
const refusal = (filter: unknown, typeName = 'Deal'): string => {
  try {
    compileWhere(fields(), typeName, filter as Filter);
  } catch (e) {
    expect((e as Error).name).toBe('QueryError');
    expect(e).toBeInstanceOf(QueryError);
    return (e as Error).message;
  }
  throw new Error(`compiled, where a refusal was expected: ${JSON.stringify(filter)}`);
};

const STAGE = `json_extract(value, '$.stage')`;
const OWNER = `json_extract(value, '$.owner')`;
const PRIORITY = `json_extract(value, '$.priority')`;
const AMOUNT = `json_extract(value, '$.amount')`;
const AMOUNT_HOLDS = `json_type(value, '$.amount') IN ('integer', 'real')`;
const TITLE = `json_extract(value, '$.title')`;
const TITLE_HOLDS = `json_type(value, '$.title') IN ('text')`;

describe('compileWhere: the SQL and the bound values', () => {
  it.each<[string, Filter, string, Array<string | number>]>([
    ['a bare value is equality', { 'value.stage': 'open' }, `${STAGE} = ?`, ['open']],
    ['$eq', { 'value.amount': { $eq: 5 } }, `${AMOUNT} = ?`, [5]],
    ['$ne matches a missing value too', { 'value.amount': { $ne: 5 } }, `${AMOUNT} IS NOT ?`, [5]],
    ['a boolean is the literal 1, and binds nothing', { 'value.won': true }, `json_extract(value, '$.won') = 1`, []],
    ['false is the literal 0', { 'value.won': false }, `json_extract(value, '$.won') = 0`, []],
    ['a Date is read at .iso and bound as its ISO string', { 'value.due': new Date('2026-12-01T00:00:00Z') },
      `json_extract(value, '$.due.iso') = ?`, ['2026-12-01T00:00:00.000Z']],
    ['a dotted path', { 'value.address.geo.lat': 3 }, `json_extract(value, '$.address.geo.lat') = ?`, [3]],
    ['ordering on a number carries its type guard', { 'value.amount': { $gt: 1000 } }, `(${AMOUNT} > ? AND ${AMOUNT_HOLDS})`, [1000]],
    ['ordering on a Date needs no guard', { 'value.due': { $lte: new Date('2026-01-01T00:00:00Z') } },
      `json_extract(value, '$.due.iso') <= ?`, ['2026-01-01T00:00:00.000Z']],
    ['two operators on one field are ANDed, in the order written', { 'value.amount': { $gte: 1, $lt: 9 } },
      `((${AMOUNT} >= ? AND ${AMOUNT_HOLDS}) AND (${AMOUNT} < ? AND ${AMOUNT_HOLDS}))`, [1, 9]],
    ['two fields are ANDed, in the order written', { 'value.stage': 'open', 'value.amount': 5 }, `(${STAGE} = ? AND ${AMOUNT} = ?)`, ['open', 5]],
    ['$in', { 'value.stage': { $in: ['lead', 'won'] } }, `${STAGE} IN (?, ?)`, ['lead', 'won']],
    ['$gt on a fixed list of values is the values declared after it', { 'value.priority': { $gt: 'low' } }, `${PRIORITY} IN (?, ?, ?)`, ['high', 'urgent', 'blocker']],
    ['$gte includes the value named', { 'value.priority': { $gte: 'urgent' } }, `${PRIORITY} IN (?, ?)`, ['urgent', 'blocker']],
    ['$lt is the values declared before it', { 'value.priority': { $lt: 'urgent' } }, `${PRIORITY} IN (?, ?)`, ['low', 'high']],
    ['$lte includes the value named, a deprecated one too', { 'value.priority': { $lte: 'high' } }, `${PRIORITY} IN (?, ?)`, ['low', 'high']],
    ['$gt on the last value matches nothing', { 'value.priority': { $gt: 'blocker' } }, '0 = 1', []],
    ['$lt on the first value matches nothing', { 'value.priority': { $lt: 'low' } }, '0 = 1', []],
    ['a range on a fixed list of values', { 'value.priority': { $gt: 'low', $lt: 'blocker' } }, `(${PRIORITY} IN (?, ?, ?) AND ${PRIORITY} IN (?, ?, ?))`, ['high', 'urgent', 'blocker', 'low', 'high', 'urgent']],
    ['$in with no values', { 'value.stage': { $in: [] } }, '0 = 1', []],
    ['$nin', { 'value.amount': { $nin: [1, 2] } }, `(${AMOUNT} IS NULL OR ${AMOUNT} NOT IN (?, ?))`, [1, 2]],
    ['$nin with no values', { 'value.amount': { $nin: [] } }, '1 = 1', []],
    ['$exists true', { 'value.amount': { $exists: true } }, AMOUNT_HOLDS, []],
    ['$exists false', { 'value.amount': { $exists: false } }, `(${AMOUNT_HOLDS} IS NOT TRUE)`, []],
    ['null is $exists false', { 'value.amount': null }, `(${AMOUNT_HOLDS} IS NOT TRUE)`, []],
    ['$exists on an object tells a real one from a wrapped null', { 'value.address': { $exists: true } },
      `(json_type(value, '$.address') = 'object' AND json_type(value, '$.address."$type"') IS NULL)`, []],
    ['$startsWith is a key range', { 'value.title': { $startsWith: 'Ac' } }, `(${TITLE} >= ? AND ${TITLE} < ? AND ${TITLE_HOLDS})`, ['Ac', 'Ad']],
    ['$startsWith past the range form compares the prefix', { 'value.title': { $startsWith: 'A😀' } },
      `(substr(${TITLE}, 1, ?) = ? AND ${TITLE_HOLDS})`, [2, 'A😀']],
    ['$startsWith with nothing', { 'value.title': { $startsWith: '' } }, TITLE_HOLDS, []],
    ['$endsWith counts characters', { 'value.title': { $endsWith: '😀x' } }, `(substr(${TITLE}, -?) = ? AND ${TITLE_HOLDS})`, [2, '😀x']],
    ['$contains', { 'value.title': { $contains: 'cm' } }, `(instr(${TITLE}, ?) > 0 AND ${TITLE_HOLDS})`, ['cm']],
    ['$or', { $or: [{ 'value.stage': 'won' }, { 'value.amount': 5 }] }, `(${STAGE} = ? OR ${AMOUNT} = ?)`, ['won', 5]],
    ['$and', { $and: [{ 'value.stage': 'won' }, { 'value.amount': 5 }] }, `(${STAGE} = ? AND ${AMOUNT} = ?)`, ['won', 5]],
    ['$nor', { $nor: [{ 'value.stage': 'won' }, { 'value.amount': 5 }] }, `((${STAGE} = ? OR ${AMOUNT} = ?) IS NOT TRUE)`, ['won', 5]],
    ['$not', { $not: { 'value.stage': 'won' } }, `((${STAGE} = ?) IS NOT TRUE)`, ['won']],
    ['$not on a field', { 'value.amount': { $not: { $gt: 5 } } }, `((${AMOUNT} > ? AND ${AMOUNT_HOLDS}) IS NOT TRUE)`, [5]],
    ['no conditions', {}, '', []],
  ])('%s', (_name, filter, sql, params) => {
    expect(where(filter)).toEqual({ sql, params });
  });

  // A call's clause is in the filter it hands the compiler, which writes none of its own: so the
  // latest snapshots and the tombstones are whatever the filter says, as literals a partial
  // index's `latest = 1` matches. MUTATION: write `latest = 1` into every WHERE → the first reds.
  it('compileQuery opens with the type\'s rows, and writes no clause of its own', () => {
    expect(compileQuery(fields(), 'Deal', {}, [], { allowScan: true })).toMatchObject({ where: `typeName = 'Deal'`, params: [], access: 'scan', latest: false });
    const rows = `typeName = 'Deal' AND (latest = 1 AND deleted = 0`;
    expect(compileQuery(fields(), 'Deal', current({}), [])).toEqual({
      where: `${rows})`, params: [], access: 'scan', latest: true, held: ['latest', 'deleted'],
    });
    expect(compileQuery(fields(), 'Deal', current({ 'value.stage': 'open' }), [{ type: 'Deal', fields: ['stage'] }])).toEqual({
      where: `${rows} AND ${STAGE} = ?)`, params: ['open'], access: 'index', latest: true,
      index: { type: 'Deal', fields: ['stage'] }, held: ['latest', 'deleted', STAGE],
    });
  });

  // A read pages in its index's order, less the fields held to one value, so these decide the order.
  // Mutation: answer the first index of the type rather than the first the filter looks up → the
  // `owner` case names the `stage` index; count `$in` as one value → it lands in `held`.
  it('names the index that serves the lookup, and the fields the filter holds to one value', () => {
    const two = [{ type: 'Deal', fields: ['stage', 'amount'] }, { type: 'Deal', fields: ['owner'] }];
    const served = (filter: Record<string, unknown>) => {
      const { index, held } = compileQuery(fields(), 'Deal', current(filter as Filter), two);
      return { index: index?.fields, held: held.filter((column) => column !== 'latest' && column !== 'deleted') };
    };
    expect(served({ 'value.owner': 'p1' })).toEqual({ index: ['owner'], held: [OWNER] });
    expect(served({ 'value.stage': { $eq: 'open' }, 'value.amount': { $gt: 5 } })).toEqual({ index: ['stage', 'amount'], held: [STAGE] });
    expect(served({ $and: [{ 'value.stage': 'open' }, { 'value.owner': 'p1' }] })).toEqual({ index: ['stage', 'amount'], held: [STAGE, OWNER] });
    expect(served({ 'value.stage': { $in: ['lead', 'open'] } })).toEqual({ index: ['stage', 'amount'], held: [] });
    expect(served({ 'value.stage': { $gte: 'open' }, 'value.owner': null })).toEqual({ index: ['stage', 'amount'], held: [] });
  });

  it('is pure: the same filter compiles to the same text twice, and leaves the filter as it was', () => {
    const filter = { 'value.stage': { $in: ['lead', 'open'] }, 'value.amount': { $gt: 1 } };
    const before = JSON.stringify(filter);
    expect(where(filter)).toEqual(where(filter));
    expect(JSON.stringify(filter)).toBe(before);
  });
});

describe('compileQuery: a filter must give an index something to look up', () => {
  const INDEXES = [
    { type: 'Deal', fields: ['stage', 'amount'] }, { type: 'Deal', fields: ['title'] }, { type: 'Task', fields: ['owner'] },
  ];
  const served = (filter: Filter, indexes = INDEXES): string => {
    try { compileQuery(fields(), 'Deal', current(filter), indexes); } catch (e) { expect((e as Error).name).toBe('QueryError'); return (e as Error).message; }
    return 'served';
  };

  it.each<[string, Filter]>([
    ['equality on an index\'s first field', { 'value.stage': 'open' }],
    ['$eq', { 'value.stage': { $eq: 'open' } }],
    ['$in with values', { 'value.stage': { $in: ['open'] } }],
    ['a range', { 'value.title': { $gte: 'A', $lt: 'B' } }],
    ['one end of a range', { 'value.title': { $gt: 'A' } }],
    ['a prefix', { 'value.title': { $startsWith: 'Ac' } }],
    ['a lookup beside conditions no index can look up', { 'value.stage': 'open', 'value.owner': { $ne: 'p1' }, 'value.note': null, 'value.due': { $exists: false } }],
    ['a lookup beside a negative on the same field', { 'value.title': { $gt: 'A', $ne: 'B' } }],
    ['a lookup inside a top-level $and', { $and: [{ 'value.note': null }, { 'value.stage': 'open' }] }],
    ['a lookup inside a nested $and', { $and: [{ $and: [{ 'value.stage': 'open' }] }] }],
    ['no conditions at all, which asks for every Deal', {}],
  ])('serves %s', (_name, filter) => {
    expect(served(filter)).toBe('served');
  });

  const REFUSED = 'This filter would read every current Deal. Give it a condition an index can look up';
  it.each<[string, Filter]>([
    ['a field with no index', { 'value.owner': 'p1' }],
    ['an index\'s second field alone', { 'value.amount': 5 }],
    ['a field only another type indexes', { 'value.owner': { $in: ['p1'] } }],
    ['null alone', { 'value.stage': null }],
    ['$exists alone, true or false', { 'value.stage': { $exists: true } }],
    ['$ne alone', { 'value.stage': { $ne: 'open' } }],
    ['$nin alone', { 'value.stage': { $nin: ['open'] } }],
    ['$in with no values', { 'value.stage': { $in: [] } }],
    ['$not on the field', { 'value.title': { $not: { $gt: 'A' } } }],
    ['$endsWith alone', { 'value.title': { $endsWith: 'x' } }],
    ['$contains alone', { 'value.title': { $contains: 'x' } }],
    ['a prefix of nothing', { 'value.title': { $startsWith: '' } }],
    ['a prefix past the range form', { 'value.title': { $startsWith: 'A😀' } }],
    ['a lookup only inside $or', { $or: [{ 'value.stage': 'open' }, { 'value.stage': 'won' }] }],
    ['a lookup only inside $not', { $not: { 'value.stage': 'open' } }],
    ['a lookup only inside $nor', { $nor: [{ 'value.stage': 'open' }] }],
    ['a lookup inside an $or inside $and', { $and: [{ $or: [{ 'value.stage': 'open' }] }] }],
  ])('refuses %s', (_name, filter) => {
    expect(served(filter)).toContain(REFUSED);
  });

  it('says which fields the type\'s indexes start with, or that it has none', () => {
    expect(served({ 'value.owner': 'p1' })).toContain(`Deal's indexes start with "stage", "title"`);
    expect(served({ 'value.owner': 'p1' }, [{ type: 'Task', fields: ['owner'] }])).toContain('Deal has no index');
    expect(served({ 'value.owner': 'p1' }, [])).toContain('Deal has no index');
  });

  it('still refuses what compileWhere refuses, before it looks at the indexes', () => {
    expect(served({ 'value.nope': 1 })).toBe('Deal has no field "nope"');
    expect(() => compileQuery(fields(), 'Deal', current({ 'value.nope': 1 }), [], { allowScan: true })).toThrow('Deal has no field "nope"');
  });

  it('compiles a filter no index serves when the scan is allowed, and says it scans', () => {
    const rows = `typeName = 'Deal' AND (latest = 1 AND deleted = 0`;
    expect(compileQuery(fields(), 'Deal', current({ 'value.owner': 'p1' }), INDEXES, { allowScan: true })).toEqual({
      where: `${rows} AND ${OWNER} = ?)`, params: ['p1'], access: 'scan', latest: true,
      held: ['latest', 'deleted', OWNER],
    });
    // Only `true` allows it, and a filter an index serves is still reported as looked up.
    expect(() => compileQuery(fields(), 'Deal', current({ 'value.owner': 'p1' }), INDEXES, { allowScan: false })).toThrow(REFUSED);
    expect(() => compileQuery(fields(), 'Deal', current({ 'value.owner': 'p1' }), INDEXES, { allowScan: 'yes' as never })).toThrow(REFUSED);
    expect(compileQuery(fields(), 'Deal', current({ 'value.stage': 'open' }), INDEXES, { allowScan: true }).access).toBe('index');
    expect(served({ 'value.owner': 'p1' })).toContain('For a type that will only ever hold a few resources, allow the scan instead');
  });
});

describe('compileWhere: what it refuses, by message', () => {
  it.each<[string, unknown, string]>([
    ['a field the type does not declare', { 'value.nope': 1 }, 'Deal has no field "nope"'],
    ['a path past a declared object', { 'value.address.zip': 1 }, 'Deal has no field "address.zip"'],
    ['a path through a scalar', { 'value.title.length': 1 }, 'Deal.title has no fields of its own to reach into'],
    ['an inherited name is no field', { 'value.constructor': 1 }, 'Deal has no field "constructor"'],
    ['an array field', { 'value.tags': 'a' }, 'Deal.tags cannot be queried: it is an array'],
    ['a Map field', { 'value.scores': 1 }, 'Deal.scores cannot be queried: it is a Map'],
    ['a bigint field', { 'value.big': 1 }, 'Deal.big cannot be queried: it is a bigint'],
    ['a string for a number', { 'value.amount': '5' }, '$eq on Deal.amount takes a finite number, and got "5"'],
    ['Infinity', { 'value.amount': { $lt: Infinity } }, '$lt on Deal.amount takes a finite number, and got Infinity'],
    ['NaN', { 'value.amount': NaN }, '$eq on Deal.amount takes a finite number, and got NaN'],
    ['a number for a string', { 'value.title': 5 }, '$eq on Deal.title takes a string, and got 5'],
    ['a string for a boolean', { 'value.won': 'true' }, '$eq on Deal.won takes true or false, and got "true"'],
    ['a string for a Date', { 'value.due': '2026-01-01' }, '$eq on Deal.due takes a valid Date, and got "2026-01-01"'],
    ['an invalid Date', { 'value.due': new Date('nope') }, '$eq on Deal.due takes a valid Date, and got Date(invalid)'],
    ['a number for an id', { 'value.owner': 7 }, "$eq on Deal.owner takes a resource's id, and got 7"],
    ['a value outside an enum', { 'value.stage': 'closed' }, '$eq on Deal.stage takes one of "lead", "open", "won", and got "closed"'],
    ['a value outside an enum, in a list', { 'value.stage': { $in: ['open', 'x'] } }, '$in on Deal.stage takes one of "lead", "open", "won", and got "x"'],
    ['ordering on an enum by a value outside it', { 'value.stage': { $gt: 'closed' } }, '$gt on Deal.stage takes one of "lead", "open", "won", and got "closed"'],
    ['ordering on an enum by a number', { 'value.stage': { $lte: 2 } }, '$lte on Deal.stage takes one of "lead", "open", "won", and got 2'],
    ['ordering on a boolean', { 'value.won': { $gt: false } }, '$gt on Deal.won: a boolean has no order to compare by'],
    ['ordering on an id', { 'value.owner': { $lt: 'p2' } }, '$lt on Deal.owner: an id has no order to compare by'],
    ['$in without a list', { 'value.stage': { $in: 'open' } }, '$in on Deal.stage takes a list of values, and got "open"'],
    ['$exists without a boolean', { 'value.amount': { $exists: 1 } }, '$exists takes true or false, and Deal.amount got 1'],
    ['$startsWith on a number', { 'value.amount': { $startsWith: '1' } }, '$startsWith on Deal.amount needs a string field, and Deal.amount is a number'],
    ['$contains on an enum', { 'value.stage': { $contains: 'o' } }, '$contains on Deal.stage needs a string field, and Deal.stage is a fixed list of values'],
    ['$endsWith without a string', { 'value.title': { $endsWith: 5 } }, '$endsWith on Deal.title takes a string, and got 5'],
    ['$elemMatch', { 'value.title': { $elemMatch: {} } }, '$elemMatch on Deal.title: a query cannot look inside an array yet'],
    ['$size', { 'value.title': { $size: 2 } }, '$size on Deal.title: a query cannot look inside an array yet'],
    ['an operator nobody defined', { 'value.title': { $regex: 'a' } }, '$regex on Deal.title is not an operator this engine knows'],
    ['an object compared whole', { 'value.address': { city: 'Raleigh' } }, 'Deal.address is compared with {"city":"Raleigh"}'],
    ['an operator on an object', { 'value.address': { $eq: 1 } }, 'Deal.address holds an object, so it takes only $exists or null'],
    ['operators mixed with plain keys', { 'value.amount': { $gt: 1, more: 2 } }, 'Deal.amount is compared with {"$gt":1,"more":2}'],
    ['an empty condition', { 'value.amount': {} }, 'Deal.amount is compared with {}'],
    ['an array as a value', { 'value.title': ['a'] }, '$eq on Deal.title takes a string, and got ["a"]'],
    ['$and without a list', { $and: { 'value.stage': 'open' } }, '$and takes a list of filters, and got {"value.stage":"open"}'],
    ['$or with an empty list', { $or: [] }, '$or takes a list of filters, and got []'],
    ['an empty filter in a list', { $or: [{}] }, '$or[0] is an empty filter'],
    ['a top-level operator nobody defined', { $where: 'x' }, '$where is not an operator a filter can open with'],
    ['$not on a field without operators', { 'value.amount': { $not: 5 } }, '$not on Deal.amount takes operators'],
    ['a filter that is no object', 'stage = open', 'A filter is an object of fields and conditions; the filter is "stage = open"'],
    ['a filter that is a list', [{ stage: 'open' }], 'A filter is an object of fields and conditions'],
  ])('%s', (_name, filter, message) => {
    expect(refusal(filter)).toContain(message);
  });

  // A filter names the paths a reader holds: `value.<field>` and `meta.<field>`.
  // MUTATIONS: resolve a bare key as a value field → the first row compiles. Interpolate an
  // unknown `meta.` path as a column → `meta.foo` compiles. Pass a path under
  // `recordedClaims` through without resolving it → the quoted, the empty and the misspelled one
  // compile, and the quote reaches the SQL. Compare a claim as its operand's kind → `scopeAdmin: 1`
  // and `aud: 5` compile. Change a kind in the claims' table → it no longer type-checks.
  it.each<[string, unknown, string]>([
    ['a bare key, naming the path it meant', { stage: 'open' }, 'A filter names a snapshot\'s paths, so "stage" is written "value.stage"'],
    ['a bare dotted key', { 'address.city': 'Cary' }, '"address.city" is written "value.address.city"'],
    ['a meta path the snapshot has none of', { 'meta.foo': 1 }, 'A snapshot\'s meta has no "meta.foo" a filter can name'],
    ['a path past a meta column', { 'meta.validFrom.year': 1 }, 'A snapshot\'s meta has no "meta.validFrom.year" a filter can name'],
    ['recordedClaims with no path', { 'meta.recordedClaims': 1 }, 'A snapshot\'s meta has no "meta.recordedClaims" a filter can name'],
    ['a recordedClaims path holding a quote', { "meta.recordedClaims.a'b": 1 }, `Deal.meta has no field "recordedClaims.a'b"`],
    ['a recordedClaims path with an empty segment', { 'meta.recordedClaims..sub': 'x' }, 'Deal.meta has no field "recordedClaims."'],
    ['a claim the record does not have', { 'meta.recordedClaims.acess.scopeAdmin': true }, 'Deal.meta has no field "recordedClaims.acess"'],
    ['a claim one link too deep', { 'meta.recordedClaims.act.email': 'a' }, 'Deal.meta has no field "recordedClaims.act.email"'],
    ['an act chain deeper than the ontology follows', { [`meta.recordedClaims.${'act.'.repeat(9)}sub`]: 'a' }, 'has no fields of its own to reach into'],
    ['a path past a claim that is a string', { 'meta.recordedClaims.sub.x': 'a' }, 'Deal.meta.recordedClaims.sub has no fields of its own to reach into'],
    ['a boolean claim compared with a number', { 'meta.recordedClaims.access.scopeAdmin': 1 }, '$eq on Deal.meta.recordedClaims.access.scopeAdmin takes true or false, and got 1'],
    ['a string claim compared with a number', { 'meta.recordedClaims.aud': 5 }, '$eq on Deal.meta.recordedClaims.aud takes a string, and got 5'],
    ['a boolean claim compared by order', { 'meta.recordedClaims.access.scopeAdmin': { $gt: false } }, '$gt on Deal.meta.recordedClaims.access.scopeAdmin: a boolean has no order to compare by'],
    ['a moment that is no string', { 'meta.validFrom': { $gt: 5 } }, '$gt on Deal.meta.validFrom takes a string, and got 5'],
    ['a claim compared with an object', { 'meta.recordedClaims.access': { $eq: {} } }, 'Deal.meta.recordedClaims.access holds an object, so it takes only $exists or null'],
  ])('%s', (_name, filter, message) => {
    expect(refusal(filter)).toContain(message);
  });

  // MUTATION: bind a boolean compared with a claim as the text 'true' → the bound value is no
  // longer 1, and in SQLite the query holds nothing (query-sqlite.test.ts).
  it.each<[string, Filter, string, Array<string | number>]>([
    ['a moment by its column', { 'meta.validFrom': { $gt: '2026-12-01T00:00:00.000Z' } }, '(validFrom > ? AND validFrom IS NOT NULL)', ['2026-12-01T00:00:00.000Z']],
    ['a node by its column', { 'meta.nodeId': 'n1' }, 'nodeId = ?', ['n1']],
    ['a version by its column', { 'meta.ontologyVersion': { $ne: '' } }, 'ontologyVersion IS NOT ?', ['']],
    ['a claim that is a string', { 'meta.recordedClaims.aud': 'acme.crm' }, `json_extract(recordedClaims, '$.aud') = ?`, ['acme.crm']],
    ['a claim that is a boolean is the literal 1', { 'meta.recordedClaims.access.scopeAdmin': true }, `json_extract(recordedClaims, '$.access.scopeAdmin') = 1`, []],
    // Every column of a row is a path, which a call's clause and `querySnapshots` both name.
    // MUTATION: bind `meta.latest`'s true → the bound value is 1, not the literal a partial index matches.
    ['the latest snapshot as the literal a partial index matches', { 'meta.latest': true }, 'latest = 1', []],
    ['a tombstone, or not, as a literal', { 'meta.deleted': false }, 'deleted = 0', []],
    ['the end of a version by its column', { 'meta.validTo': { $lt: '2026-12-01T00:00:00.000Z' } }, '(validTo < ? AND validTo IS NOT NULL)', ['2026-12-01T00:00:00.000Z']],
    ['a resource by its id', { resourceId: 'd1' }, 'resourceId = ?', ['d1']],
    ['resources by their ids', { resourceId: { $in: ['d1', 'd2'] } }, 'resourceId IN (?, ?)', ['d1', 'd2']],
    ['a claim two actors deep', { 'meta.recordedClaims.act.act.sub': { $in: ['a', 'b'] } }, `json_extract(recordedClaims, '$.act.act.sub') IN (?, ?)`, ['a', 'b']],
    ['a claim that is absent', { 'meta.recordedClaims.act': null }, `(json_type(recordedClaims, '$.act') = 'object' IS NOT TRUE)`, []],
    ['a boolean claim that is present', { 'meta.recordedClaims.access.scopeAdmin': { $exists: true } }, `json_type(recordedClaims, '$.access.scopeAdmin') IN ('true', 'false')`, []],
    ['a meta path beside a value field', { 'meta.validFrom': { $gt: 'm' }, 'value.stage': 'open' }, `((validFrom > ? AND validFrom IS NOT NULL) AND ${STAGE} = ?)`, ['m', 'open']],
  ])('compiles %s', (_name, filter, sql, params) => {
    expect(where(filter)).toEqual({ sql, params });
  });

  // A meta path gives no index anything to look up, so alone it needs the scan allowed, and a
  // filter naming who wrote the snapshot is told what that answers.
  // MUTATION: leave the writer's note out of the refusal → the last expectation reds.
  it('a meta path alone is refused without the scan, and a writer path is told what it answers', () => {
    const two = [{ type: 'Deal', fields: ['stage', 'amount'] }];
    const refused = (filter: Filter): string => {
      try { compileQuery(fields(), 'Deal', current(filter), two); } catch (e) { return (e as Error).message; }
      return 'compiled';
    };
    expect(refused({ 'meta.validFrom': { $gt: 'm' } })).toContain('This filter would read every current Deal');
    expect(refused({ 'meta.validFrom': { $gt: 'm' } })).not.toContain('who last changed');
    // An index on a value's field of the same name serves `value.validFrom`, never the meta path.
    const sameName = [{ type: 'Deal', fields: ['validFrom'] }];
    expect((() => { try { compileQuery(fields(), 'Deal', current({ 'meta.validFrom': { $gt: 'm' } }), sameName); } catch (e) { return (e as Error).message; } return 'compiled'; })())
      .toContain('This filter would read every current Deal');
    expect(compileQuery(fields(), 'Deal', current({ 'meta.validFrom': { $gt: 'm' }, 'value.stage': 'open' }), two))
      .toMatchObject({ access: 'index', index: two[0], held: ['latest', 'deleted', STAGE] });
    expect(refused({ 'meta.recordedClaims.sub': 's1' }))
      .toContain('"meta.recordedClaims.sub" answers who last changed a resource, never whose it is');
    expect(refused({ $and: [{ 'meta.recordedClaims.profileId': 'p1' }] })).toContain('"meta.recordedClaims.profileId" answers who last changed');
    // Beside an index it compiles: the note is the client's to give, in the page's console.
    expect(refused({ 'value.stage': 'open', 'meta.recordedClaims.sub': 's1' })).toBe('compiled');
  });

  it('refuses a type the ontology does not declare, an inherited name among them', () => {
    expect(refusal({}, 'Nope')).toBe('The ontology has no type named "Nope"');
    expect(refusal({}, 'toString')).toBe('The ontology has no type named "toString"');
    expect(refusal({ 'value.stage': 'open' }, `Deal' OR 1=1 --`)).toContain('has no type named');
  });

  it(`binds ${MAX_BOUND_PARAMS} values and refuses one more`, () => {
    const numbers = (count: number) => Array.from({ length: count }, (_, i) => i);
    expect(where({ 'value.amount': { $in: numbers(MAX_BOUND_PARAMS) } }).params).toHaveLength(MAX_BOUND_PARAMS);
    expect(refusal({ 'value.amount': { $in: numbers(MAX_BOUND_PARAMS + 1) } })).toContain(`binds ${MAX_BOUND_PARAMS + 1} values, and one query may bind ${MAX_BOUND_PARAMS}`);
    expect(refusal({ 'value.amount': { $in: numbers(MAX_BOUND_PARAMS) }, 'value.stage': 'open' })).toContain(`binds ${MAX_BOUND_PARAMS + 1} values`);
  });

  // The extractor only lists plain identifiers, so these come from a hand-built map: the resolver
  // holds the line itself, since a name reaches the SQL as text.
  it('refuses a field or a type whose name is not a plain identifier', () => {
    const odd = { 'Bad"Type': { a: { kind: 'string', optional: false } }, T: { "a'b": { kind: 'string', optional: false } } } as const;
    const message = (typeName: string, filter: Filter) => {
      try { compileWhere(odd as never, typeName, filter); } catch (e) { return (e as Error).message; }
      return 'compiled';
    };
    expect(message('T', { "value.a'b": 'x' })).toBe(`T.a'b cannot be queried: its name is not a plain identifier`);
    expect(message('Bad"Type', { 'value.a': 'x' })).toBe('The ontology has no type named "Bad"Type"');
  });

  it('puts nothing a caller sends into the SQL text', () => {
    const hostile = `x' OR '1'='1`;
    const { sql, params } = where({ 'value.title': hostile, 'value.note': { $startsWith: hostile }, 'value.owner': { $in: [hostile] } });
    expect(sql).not.toContain(hostile);
    expect(sql).not.toContain(`OR '1'`);
    expect(params).toEqual([hostile, hostile, hostile.slice(0, -1) + '2', hostile]);
  });
});

describe("a meta path's kinds come from the ontology's _SnapshotMeta", () => {
  // Mutation: resolve a meta path from a table in the engine again → a kind the ontology changes
  // is not seen, and an ontology with no `_SnapshotMeta` compiles.
  it('follows the kind the ontology declares, not one the engine holds', () => {
    const changed = structuredClone(fields());
    (changed._SnapshotMeta!.recordedClaims as { fields: Record<string, unknown> }).fields.aud = { kind: 'number', optional: true };
    expect(compileWhere(changed, 'Deal', { 'meta.recordedClaims.aud': 5 }).params).toEqual([5]);
    expect(() => compileWhere(changed, 'Deal', { 'meta.recordedClaims.aud': 'acme' })).toThrow('takes a finite number');
    changed._SnapshotMeta!.validFrom = { kind: 'number', optional: false };
    expect(() => compileWhere(changed, 'Deal', { 'meta.validFrom': '2026-01-01T00:00:00.000Z' })).toThrow('takes a finite number');
  });

  it('refuses a meta path on an ontology compiled before meta joined it, and still resolves a value', () => {
    const { _SnapshotMeta: _gone, ...older } = fields();
    expect(() => compileWhere(older, 'Deal', { 'meta.recordedClaims.sub': 's1' })).toThrow('compiled before a snapshot\'s meta joined it');
    expect(() => compileWhere(older, 'Deal', { 'meta.validFrom': 'x' })).toThrow('Build the app again');
    expect(compileWhere(older, 'Deal', { 'value.stage': 'open' }).params).toEqual(['open']);
  });
});
