/**
 * Compile a MongoDB-style filter to a SQLite WHERE clause over a type's stored resources.
 *
 * `{ 'value.stage': 'open', 'value.amount': { $gt: 1000 } }` on `Deal` becomes
 * `(json_extract(value, '$.stage') = ? AND (json_extract(value, '$.amount') > ? AND …))` with the
 * values bound, never interpolated. The operator set and the filter's shape follow Larry
 * Maccherone's sql-from-mongo (https://github.com/lmaccherone/sql-from-mongo), which targeted
 * Azure DocumentDB's SQL; this targets SQLite, binds its values, and reads each field's type from
 * the ontology.
 *
 * What a clause means, where SQL and a document store differ:
 *
 * - **A field "holds a value" when it is present with a value of its declared type.** Absent,
 *   `null` and `undefined` all count as no value. `{ 'value.f': null }` and `{ 'value.f': { $exists: false } }`
 *   both select those, and `$exists: true` the rest.
 * - **`$ne`, `$nin`, `$not` and `$nor` also match a resource whose field holds no value,** as they
 *   do in MongoDB. In plain SQL a comparison with NULL is unknown and drops the row.
 * - **An ordering operator matches only a field that holds a value,** so a `null` amount is neither
 *   above nor below 1000.
 * - **A string compares by its UTF-8 bytes,** so `"Zeta" < "alpha"`.
 *
 * Everything the engine cannot do is refused here, by message, before any SQL exists: a field the
 * type does not declare, an array or a `Map`, an ordering comparison on a union of string
 * literals, a value of the wrong type.
 *
 * **A query must give an index something to look up.** {@link compileQuery} refuses a filter that
 * would read every resource of the type under its node. A type's indexes hold each resource's latest
 * row, so they serve a filter holding `'meta.latest': true` at its top level. A condition such an
 * index can look up is equality, `$in`, a range or `$startsWith`, on the first field of one of the
 * type's indexes, standing at the filter's top level or inside a top-level `$and`. The rest of the
 * filter then tests only the rows that lookup found, so `$ne`, `$nin`, `$not`, `$nor`, `$exists`,
 * `null`, `$endsWith` and `$contains` are all fine beside one, and refused alone. The table's key
 * looks up a filter that names `resourceId` by equality or `$in`. A filter that names only
 * `'meta.latest': true` and `meta.deleted` asks for every such resource of the type, and says so.
 *
 * A caller that means to read them all passes `allowScan: true`, which is right for a type that
 * will only ever hold a few resources: an index costs one more row written on every write of the
 * type, and a write costs a thousand times a read. A query that scans is answered with `access` set
 * to `'scan'`.
 */
import { QueryError } from './errors';
import { fieldsOfType, resolveFilterPath, typeRowsSql } from './fields';
import { writerNote, writerPathIn } from './writer-note';
import type { FieldsMap, ResolvedField, ScalarKind } from './fields';
import type { IndexSpec } from './indexes';

/** The columns of a snapshot's meta a filter may name. */
type MetaColumn = 'validFrom' | 'validTo' | 'deleted' | 'latest' | 'nodeId' | 'ontologyVersion' | 'typeName';

/**
 * A filter: paths into the row a reader holds, each mapped to a condition, and `$and`, `$or`,
 * `$nor` and `$not`. A field of the value is `'value.stage'`, a column of the meta is
 * `'meta.validFrom'`, a path into the recorded claims is `'meta.recordedClaims.sub'`, and the
 * resource's id is `'resourceId'`. The keys are typed, so a bare `stage` in an object literal fails
 * the type check.
 */
export type Filter = {
  [path in `value.${string}` | `meta.${MetaColumn}` | `meta.recordedClaims.${string}` | 'resourceId']?: unknown;
} & { $and?: Filter[]; $or?: Filter[]; $nor?: Filter[]; $not?: Filter };

/** A bound value. A boolean is never bound: it compiles to the literal 1 or 0. */
export type SqlParam = string | number;

export interface CompiledWhere {
  /** The clause, or `''` for a filter with no conditions. */
  sql: string;
  params: SqlParam[];
}

/**
 * What a query's pages look up in `Snapshots`, which {@link compileQuery} picks from the filter:
 * one of the type's indexes, the table's key `(resourceId, validFrom)`, or nothing, so it scans.
 */
export type QueryAccess = 'index' | 'key' | 'scan';

export interface CompiledQuery {
  /** The whole WHERE: the type's rows, `typeName = 'Deal'`, then the filter's clause. */
  where: string;
  params: SqlParam[];
  access: QueryAccess;
  /** Whether the filter holds `'meta.latest': true` at its top level, so only latest snapshots
   *  match, which every partial index of the table holds. */
  latest: boolean;
  /** The index whose lookup serves the query, when `access` is `'index'`: the first of the type's
   *  indexes whose leading field the filter looks up. */
  index?: IndexSpec;
  /** The columns the filter holds to one value by equality at its top level, each as SQL names
   *  it: `deleted` for `'meta.deleted': false`, `json_extract(value, '$.stage')` for
   *  `'value.stage': 'open'`. Every result has the same value there, so a read's order leaves them out. */
  held: string[];
}

/**
 * The most values one statement may bind in a Durable Object's SQLite.
 * `test/query/query-sqlite.test.ts` holds it against the running limit.
 */
export const MAX_BOUND_PARAMS = 100;

const ORDERING: Record<string, string> = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' };

/** The last UTF-16 unit a prefix may end in and still be a key range: below the surrogates. */
const RANGE_PREFIX_LIMIT = 0xd7ff;
const ARRAY_OPERATORS = new Set(['$elemMatch', '$size', '$all']);
const FIELD_OPERATORS = [
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$exists', '$not',
  '$startsWith', '$endsWith', '$contains',
];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
}

function show(v: unknown): string {
  if (v instanceof Date) return `Date(${Number.isNaN(v.getTime()) ? 'invalid' : v.toISOString()})`;
  if (typeof v === 'bigint') return `${v}n`;
  if (typeof v === 'number' || v === undefined) return String(v);
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
}

class Compilation {
  readonly params: SqlParam[] = [];
  constructor(readonly fields: FieldsMap, readonly typeName: string) {}

  filter(filter: unknown, where: string): string {
    if (!isPlainObject(filter)) {
      throw new QueryError(`A filter is an object of fields and conditions; ${where} is ${show(filter)}`, where);
    }
    const keys = Object.keys(filter);
    if (keys.length === 0) throw new QueryError(`${where} is an empty filter, which selects nothing in particular`, where);
    const parts = keys.map((key) => (key.startsWith('$') ? this.logical(key, filter[key]) : this.field(key, filter[key])));
    return parts.length === 1 ? parts[0]! : `(${parts.join(' AND ')})`;
  }

  logical(operator: string, operand: unknown): string {
    if (operator === '$not') return `((${this.filter(operand, '$not')}) IS NOT TRUE)`;
    if (operator !== '$and' && operator !== '$or' && operator !== '$nor') {
      throw new QueryError(`${operator} is not an operator a filter can open with; use $and, $or, $nor or $not`, operator);
    }
    if (!Array.isArray(operand) || operand.length === 0) {
      throw new QueryError(`${operator} takes a list of filters, and got ${show(operand)}`, operator);
    }
    const parts = operand.map((each, i) => this.filter(each, `${operator}[${i}]`));
    if (operator === '$and') return `(${parts.join(' AND ')})`;
    const any = `(${parts.join(' OR ')})`;
    return operator === '$or' ? any : `(${any} IS NOT TRUE)`;
  }

  field(path: string, condition: unknown): string {
    const field = resolveFilterPath(this.fields, this.typeName, path);
    if (condition === null) return `(${field.holdsValueSql} IS NOT TRUE)`;
    if (!isPlainObject(condition)) return this.operator(field, '$eq', condition);
    const keys = Object.keys(condition);
    const operators = keys.filter((key) => key.startsWith('$'));
    if (keys.length === 0 || operators.length !== keys.length) {
      throw new QueryError(
        `${this.named(field)} is compared with ${show(condition)}. Compare a field with a value or with ` +
        `operators such as { $gt: 5 }, and reach a field inside it by a dotted path, "${path}.name"`, path);
    }
    const parts = keys.map((key) => this.operator(field, key, condition[key]));
    return parts.length === 1 ? parts[0]! : `(${parts.join(' AND ')})`;
  }

  operator(field: ResolvedField, operator: string, operand: unknown): string {
    const named = `${this.named(field)}`;
    if (operator === '$exists') {
      if (typeof operand !== 'boolean') throw new QueryError(`$exists takes true or false, and ${named} got ${show(operand)}`, field.path);
      return operand ? field.holdsValueSql : `(${field.holdsValueSql} IS NOT TRUE)`;
    }
    if (operator === '$not') {
      if (!isPlainObject(operand) || Object.keys(operand).length === 0 || !Object.keys(operand).every((key) => key.startsWith('$'))) {
        throw new QueryError(`$not on ${named} takes operators, such as { $not: { $gt: 5 } }, and got ${show(operand)}`, field.path);
      }
      return `(${this.field(field.path, operand)} IS NOT TRUE)`;
    }
    if (ARRAY_OPERATORS.has(operator)) {
      throw new QueryError(`${operator} on ${named}: a query cannot look inside an array yet`, field.path);
    }
    if (!FIELD_OPERATORS.includes(operator)) {
      throw new QueryError(`${operator} on ${named} is not an operator this engine knows. It knows ${FIELD_OPERATORS.join(', ')}`, field.path);
    }
    const kind = field.info.kind;
    if (kind === 'object' || kind === 'unsupported') {
      throw new QueryError(
        `${named} holds an object, so it takes only $exists or null. Compare one of its fields by a dotted path, "${field.path}.name"`,
        field.path);
    }
    if (operator === '$eq') return `${field.sql} = ${this.bind(field, kind, operator, operand)}`;
    if (operator === '$ne') return `${field.sql} IS NOT ${this.bind(field, kind, operator, operand)}`;
    if (operator === '$in' || operator === '$nin') {
      if (!Array.isArray(operand)) throw new QueryError(`${operator} on ${named} takes a list of values, and got ${show(operand)}`, field.path);
      if (operand.length === 0) return operator === '$in' ? '0 = 1' : '1 = 1';
      const list = operand.map((each) => this.bind(field, kind, operator, each)).join(', ');
      return operator === '$in' ? `${field.sql} IN (${list})` : `(${field.sql} IS NULL OR ${field.sql} NOT IN (${list}))`;
    }
    if (operator in ORDERING) {
      if (kind === 'enum') {
        // A fixed list of values is ordered as it is declared, which the stored strings are not.
        // So the comparison becomes the list of values on that side of the operand, and an index
        // looks each one up.
        const values = this.enumValues(field, operator, operand);
        const at = values.indexOf(operand as string);
        const side = operator === '$gt' ? values.slice(at + 1)
          : operator === '$gte' ? values.slice(at)
          : operator === '$lt' ? values.slice(0, at)
          : values.slice(0, at + 1);
        if (side.length === 0) return '0 = 1';
        return `${field.sql} IN (${side.map((each) => this.push(each)).join(', ')})`;
      }
      if (kind === 'boolean' || kind === 'id') {
        throw new QueryError(`${operator} on ${named}: ${kind === 'id' ? 'an id' : 'a boolean'} has no order to compare by`, field.path);
      }
      const compare = `${field.sql} ${ORDERING[operator]} ${this.bind(field, kind, operator, operand)}`;
      // A date is read at `.iso`, which a wrapped `null` does not have, so it needs no guard.
      return kind === 'date' ? compare : `(${compare} AND ${field.holdsValueSql})`;
    }
    // $startsWith, $endsWith, $contains
    if (kind !== 'string') throw new QueryError(`${operator} on ${named} needs a string field, and ${named} is ${kind === 'enum' ? 'a fixed list of values' : `a ${kind}`}`, field.path);
    if (typeof operand !== 'string') throw new QueryError(`${operator} on ${named} takes a string, and got ${show(operand)}`, field.path);
    if (operand === '') return field.holdsValueSql;
    const length = [...operand].length;
    if (operator === '$contains') return `(instr(${field.sql}, ${this.push(operand)}) > 0 AND ${field.holdsValueSql})`;
    if (operator === '$endsWith') return `(substr(${field.sql}, -${this.push(length)}) = ${this.push(operand)} AND ${field.holdsValueSql})`;
    const last = operand.charCodeAt(operand.length - 1);
    if (last < RANGE_PREFIX_LIMIT) {
      // A prefix is a key range, which an index can serve: from the prefix up to, and not including,
      // the prefix with its last character raised by one.
      const upper = operand.slice(0, -1) + String.fromCharCode(last + 1);
      return `(${field.sql} >= ${this.push(operand)} AND ${field.sql} < ${this.push(upper)} AND ${field.holdsValueSql})`;
    }
    return `(substr(${field.sql}, 1, ${this.push(length)}) = ${this.push(operand)} AND ${field.holdsValueSql})`;
  }

  /** Check `value` against the field's kind, bind it, and answer its placeholder. */
  bind(field: ResolvedField, kind: ScalarKind, operator: string, value: unknown): string {
    const named = `${this.named(field)}`;
    const wrong = (expected: string) => new QueryError(`${operator} on ${named} takes ${expected}, and got ${show(value)}`, field.path);
    switch (kind) {
      case 'string':
      case 'id':
        if (typeof value !== 'string') throw wrong(kind === 'id' ? "a resource's id" : 'a string');
        return this.push(value);
      case 'enum':
        this.enumValues(field, operator, value);
        return this.push(value as string);
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) throw wrong('a finite number');
        return this.push(value);
      case 'boolean':
        // A literal, never a bound value: a statement naming a partial index with `INDEXED BY`
        // must state the index's condition as one (`durable-objects.md` § *A partial index and
        // a bound parameter*), and `'meta.latest': true` is that condition.
        if (typeof value !== 'boolean') throw wrong('true or false');
        return value ? '1' : '0';
      case 'date':
        if (!(value instanceof Date) || Number.isNaN(value.getTime())) throw wrong('a valid Date');
        return this.push(value.toISOString());
    }
  }

  /** The field's values in declared order, once `value` is checked to be one of them. */
  enumValues(field: ResolvedField, operator: string, value: unknown): string[] {
    const values = (field.info as { values: string[] }).values;
    if (typeof value !== 'string' || !values.includes(value)) {
      throw new QueryError(
        `${operator} on ${this.named(field)} takes one of ${values.map((v) => JSON.stringify(v)).join(', ')}, and got ${show(value)}`,
        field.path);
    }
    return values;
  }

  /** A field as a message names it: `Deal.stage` for `value.stage`, `Deal.meta.validFrom` for a meta path. */
  named(field: ResolvedField): string {
    return `${this.typeName}.${field.valuePath ?? field.path}`;
  }

  push(value: SqlParam): string {
    this.params.push(value);
    return '?';
  }

  done(sql: string): CompiledWhere {
    if (this.params.length > MAX_BOUND_PARAMS) {
      throw new QueryError(
        `This filter binds ${this.params.length} values, and one query may bind ${MAX_BOUND_PARAMS}. Shorten its $in lists`);
    }
    return { sql, params: this.params };
  }
}

/**
 * Compile `filter` for resources of `typeName`. Pure: the same inputs give the same SQL text,
 * which is what an index compiled from the same ontology matches.
 *
 * The clause tests one row by its own columns, `value` among them, and names each by its stored
 * name, so it runs unchanged on a row read as it stood at a moment. A caller adds what selects the
 * rows: a type's through {@link compileQuery}, or one snapshot by its `resourceId` and `validFrom`,
 * to ask whether a write just entered or left a query's results. An absent filter is `{}`, which
 * compiles to `''`.
 *
 * @throws QueryError for anything it refuses, before it produces SQL.
 */
export function compileWhere(fields: FieldsMap, typeName: string, filter: Filter | undefined): CompiledWhere {
  const compilation = new Compilation(fields, typeName);
  fieldsOfType(fields, typeName); // refuses a type the version does not declare
  const given = filter ?? {};
  if (isPlainObject(given) && Object.keys(given).length === 0) return compilation.done('');
  return compilation.done(compilation.filter(given, 'the filter'));
}

/** Whether `condition` on a field is one an index on that field can look up. */
function looksUp(condition: unknown): boolean {
  if (condition === null) return false;
  if (!isPlainObject(condition)) return true;
  return Object.entries(condition).some(([operator, operand]) => {
    if (operator === '$eq' || operator in ORDERING) return true;
    if (operator === '$in') return Array.isArray(operand) && operand.length > 0;
    if (operator === '$startsWith') {
      // An empty prefix has no last character, so its code is NaN and this is false.
      return typeof operand === 'string' && operand.charCodeAt(operand.length - 1) < RANGE_PREFIX_LIMIT;
    }
    return false;
  });
}

/** Whether `condition` holds a field to one value: a bare value, or `$eq`. */
function fixesValue(condition: unknown): boolean {
  if (condition === null || condition === undefined) return false;
  if (!isPlainObject(condition)) return true;
  return condition.$eq !== undefined && condition.$eq !== null;
}

/** Whether `condition` holds a field to `value`: the bare value, or `$eq` with it. */
function holdsValue(condition: unknown, value: boolean): boolean {
  return condition === value || (isPlainObject(condition) && condition.$eq === value);
}

/** Whether `condition` on `resourceId` is one the table's key can look up: equality, or `$in` with values. */
function looksUpId(condition: unknown): boolean {
  if (condition === null) return false;
  if (!isPlainObject(condition)) return true;
  return condition.$eq !== undefined || (Array.isArray(condition.$in) && condition.$in.length > 0);
}

/** The keys of `filter` whose condition passes `test`, at its top level and through `$and`. */
function topLevelKeys(filter: Filter, test: (condition: unknown) => boolean, into = new Set<string>()): Set<string> {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(condition)) {
      for (const each of condition) if (isPlainObject(each)) topLevelKeys(each as Filter, test, into);
    } else if (!key.startsWith('$') && test(condition)) {
      into.add(key);
    }
  }
  return into;
}

/** The value fields among `keys`, each as an index names it: `stage` for the key `value.stage`. */
function valueFields(keys: Set<string>): string[] {
  return [...keys].filter((key) => key.startsWith('value.')).map((key) => key.slice('value.'.length));
}

/**
 * The whole WHERE for the rows of a type that `filter` matches, and how a read finds them. The
 * WHERE is the type's rows, `typeName = 'Deal'`, then the filter's clause, which says which of a
 * resource's snapshots it wants. A read's call writes `'meta.latest': true` into the filter for
 * each resource's latest snapshot, and `meta.deleted` beside it for the current or the deleted
 * ones, so a filter for every current Deal compiles to `typeName = 'Deal' AND (latest = 1 AND
 * deleted = 0)`. Its first term is the text every index of the type carries in its WHERE.
 *
 * `access` says what a read looks up, by the first of these the filter allows:
 *
 * - **`index`**: a filter holding `'meta.latest': true` at its top level, with a condition one of
 *   `indexes` can look up on its first field. Every index holds only latest snapshots.
 * - **`key`**: a filter naming `resourceId` by equality or `$in`, looked up by the table's key.
 * - **`scan`**: anything else, which reads every row of the type under the query's node that
 *   `meta.latest` lets in. It needs `allowScan: true`, unless the filter names only
 *   `'meta.latest': true` and `meta.deleted`, which asks for all of them and says so.
 *
 * An absent filter is `{}`.
 *
 * @throws QueryError for a filter {@link compileWhere} refuses, and for one that would scan
 * without `allowScan`.
 */
export function compileQuery(
  fields: FieldsMap, typeName: string, filter: Filter | undefined, indexes: readonly IndexSpec[],
  options: { allowScan?: boolean } = {},
): CompiledQuery {
  const given = filter ?? {};
  const { sql, params } = compileWhere(fields, typeName, given);
  const rows = typeRowsSql(fields, typeName);
  const where = sql ? `${rows} AND ${sql}` : rows;
  const held = [...topLevelKeys(given, fixesValue)].map((key) => resolveFilterPath(fields, typeName, key).sql);
  const latest = topLevelKeys(given, (condition) => holdsValue(condition, true)).has('meta.latest');
  const shape = { where, params, held, latest };
  const ofType = indexes.filter((index) => index.type === typeName && index.fields.length > 0);
  const lookedUp = new Set(valueFields(topLevelKeys(given, looksUp)));
  const index = latest ? ofType.find((each) => lookedUp.has(each.fields[0]!)) : undefined;
  if (index) return { ...shape, access: 'index', index };
  if (topLevelKeys(given, looksUpId).has('resourceId')) return { ...shape, access: 'key' };
  const onlyItsRows = latest && Object.keys(given).every((key) => key === 'meta.latest' || key === 'meta.deleted');
  if (onlyItsRows || options.allowScan === true) return { ...shape, access: 'scan' };
  const deleted = (given as Record<string, unknown>)['meta.deleted'];
  const which = !latest ? `every snapshot of every ${typeName}`
    : holdsValue(deleted, true) ? `every deleted ${typeName}`
    : holdsValue(deleted, false) ? `every current ${typeName}`
    : `the latest snapshot of every ${typeName}`;
  const leading = [...new Set(ofType.map((each) => each.fields[0]!))];
  const have = leading.length > 0
    ? `${typeName}'s indexes start with ${leading.map((field) => `"${field}"`).join(', ')}`
    : `${typeName} has no index`;
  // An index holds each resource's latest snapshot alone, so it serves only a filter that asks for those.
  const besideLatest = latest ? '' : ", beside 'meta.latest': true, since an index holds only each resource's latest snapshot";
  const writer = writerPathIn(given);
  throw new QueryError(
    `This filter would read ${which}. Give it a condition an index can look up, which is equality, $in, ` +
    `a range or $startsWith on the first field of an index, at the filter's top level or inside a top-level $and${besideLatest}. ` +
    `Or name resourceId, which the table's key looks up. ${have}. ` +
    `For a type that will only ever hold a few resources, allow the scan instead${writer ? `. ${writerNote(writer)}` : ''}`);
}
