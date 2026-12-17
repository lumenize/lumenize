/**
 * How a query reaches one field of a stored resource.
 *
 * A snapshot's `value` column holds the structured-clone text of the resource. That text keeps a
 * string, a finite number and a boolean as plain JSON, and wraps the rest: a `Date` as
 * `{"$type":"date","iso":"…"}`, `null` as `{"$type":"null"}`, `Infinity` as
 * `{"$type":"number-special",…}`. So `json_extract(value, '$.stage')` reads a string field, and a
 * `Date` field is read one step deeper, at `$.due.iso`.
 *
 * This file is the one place that knows those shapes. The WHERE compiler and the index compiler
 * both build their SQL from {@link resolveField}, so a query's clause and an index's expression are
 * the same text, which is what lets SQLite use the index. `test/query/stored-form.test.ts` pins
 * each shape against the serializer, so a change to how a value is stored reds here first.
 */
import type { FieldInfo, FieldsMap } from '@lumenize/ts-runtime-parser-validator/compile';
import { SNAPSHOT_META_TYPE } from '../platform-types';
import { QueryError } from './errors';

export type { FieldInfo, FieldsMap };

/** The kinds a clause can compare, each read as one SQL scalar. */
export type ScalarKind = 'string' | 'number' | 'boolean' | 'date' | 'id' | 'enum';

/** One field of one type, or one path into a snapshot's meta, resolved for SQL. */
export interface ResolvedField {
  /** The dotted path as the query wrote it: `value.address.city` in a filter, `address.city` in an index. */
  path: string;
  info: FieldInfo;
  /** A value field's path as an index names it, `address.city`. Absent for a `meta.` path. */
  valuePath?: string;
  /** The SQL that reads the field's value: `json_extract(value, '$.address.city')`. */
  sql: string;
  /** SQL that is true only when the field holds a value of its declared type. */
  holdsValueSql: string;
}

/** A property name a JSON path can carry unquoted, which keeps every path free of a quote. */
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A type's name, which reaches SQL as a literal and so is held to the same shape. */
const TYPE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** What `json_type` answers for a stored value of each kind. */
const JSON_TYPES: Record<ScalarKind, string> = {
  string: `'text'`, id: `'text'`, enum: `'text'`, date: `'text'`,
  number: `'integer', 'real'`,
  boolean: `'true', 'false'`,
};

/** The fields of `typeName`, or a refusal naming the type. */
export function fieldsOfType(fields: FieldsMap, typeName: string): Record<string, FieldInfo> {
  const own = Object.hasOwn(fields, typeName) ? fields[typeName] : undefined;
  if (!own || !TYPE_NAME.test(typeName)) {
    throw new QueryError(`The ontology has no type named "${typeName}"`, typeName);
  }
  return own;
}

/**
 * The `meta.` fields a filter may name whole, each a column of `Snapshots`. Their kinds come from
 * the ontology's `_SnapshotMeta`; this says only where each is stored. `recordedClaims` is a column
 * too, of plain JSON, and a filter names a field inside it.
 */
const META_COLUMNS = new Set(['validFrom', 'validTo', 'deleted', 'latest', 'nodeId', 'ontologyVersion', 'typeName']);

/**
 * Resolve a filter's key: `value.<field>` to the type's field, `meta.<field>` to a column of the
 * snapshot or a path into its recorded claims, and `resourceId` to the resource's id.
 *
 * A filter names the paths a reader holds, so a page that reads `entry.value.stage` and
 * `entry.meta.validFrom` filters by `'value.stage'` and `'meta.validFrom'`, and a row's
 * `entry.resourceId` by `'resourceId'`. A meta path resolves against the ontology's
 * `_SnapshotMeta`, as a value's path does against its type, so only a name the ontology declares
 * reaches SQL. `resourceId` is an id, so it takes equality and `$in`.
 */
export function resolveFilterPath(fields: FieldsMap, typeName: string, path: string): ResolvedField {
  if (path.startsWith('value.')) {
    const valuePath = path.slice('value.'.length);
    return { ...resolveField(fields, typeName, valuePath), path, valuePath };
  }
  if (path === 'resourceId') {
    fieldsOfType(fields, typeName);
    return { path, info: { kind: 'id', target: typeName, optional: false }, sql: 'resourceId', holdsValueSql: 'resourceId IS NOT NULL' };
  }
  if (!path.startsWith('meta.')) {
    throw new QueryError(
      `A filter names a snapshot's paths, so "${path}" is written "value.${path}". A field of the value is "value.<field>", ` +
      'the snapshot\'s meta is "meta.<field>", and its id is "resourceId"', path);
  }
  fieldsOfType(fields, typeName);
  const [, name, ...rest] = path.split('.');
  const columnHeld = name !== undefined && META_COLUMNS.has(name) && rest.length === 0;
  if (!columnHeld && !(name === 'recordedClaims' && rest.length > 0)) {
    throw new QueryError(
      `A snapshot's meta has no "${path}" a filter can name. It can name meta.validFrom, meta.validTo, meta.deleted, meta.latest, ` +
      'meta.nodeId, meta.ontologyVersion, meta.typeName, and the fields of meta.recordedClaims', path);
  }
  if (!Object.hasOwn(fields, SNAPSHOT_META_TYPE)) {
    throw new QueryError(
      `This ontology version was compiled before a snapshot's meta joined it, so "${path}" cannot be resolved. ` +
      'Build the app again', path);
  }
  const info = walkFields(fields[SNAPSHOT_META_TYPE]!, [name!, ...rest], `${typeName}.meta`, path);
  if (columnHeld) return { path, info, sql: name!, holdsValueSql: `${name} IS NOT NULL` };
  // The column is plain JSON, written by `JSON.stringify`, so no value in it is wrapped.
  const jsonPath = `$.${rest.join('.')}`;
  return {
    path, info,
    sql: `json_extract(recordedClaims, '${jsonPath}')`,
    holdsValueSql: info.kind === 'object'
      ? `json_type(recordedClaims, '${jsonPath}') = 'object'`
      : `json_type(recordedClaims, '${jsonPath}') IN (${JSON_TYPES[info.kind]})`,
  };
}

/** A field a clause can read: every kind but one the ontology could not classify. */
type QueryableField = Exclude<FieldInfo, { kind: 'unsupported' }>;

/**
 * Walk `parts` down a type's fields, refusing a name the level does not declare, a step into a
 * field with none of its own, and a field the ontology could not classify. `named` is what a
 * message calls the starting level: `Deal` for a value's path, `Deal.meta` for a meta path.
 */
function walkFields(top: Record<string, FieldInfo>, parts: string[], named: string, path: string): QueryableField {
  let level = top;
  let info: FieldInfo | undefined;
  for (const [i, part] of parts.entries()) {
    info = Object.hasOwn(level, part) ? level[part] : undefined;
    const soFar = parts.slice(0, i + 1).join('.');
    if (!info) throw new QueryError(`${named} has no field "${soFar}"`, path);
    if (!PLAIN_NAME.test(part)) {
      throw new QueryError(`${named}.${soFar} cannot be queried: its name is not a plain identifier`, path);
    }
    if (i < parts.length - 1) {
      if (info.kind !== 'object') {
        throw new QueryError(`${named}.${soFar} has no fields of its own to reach into`, path);
      }
      level = info.fields;
    }
  }
  const resolved = info!;
  if (resolved.kind === 'unsupported') {
    throw new QueryError(`${named}.${parts.join('.')} cannot be queried: it is ${resolved.reason}`, path);
  }
  return resolved;
}

/**
 * Resolve a dotted path into a type's value against the ontology, refusing a name the type does
 * not declare. An index names its fields this way, `stage`, and a filter's `value.stage` resolves
 * through it, so the two build the same SQL text.
 *
 * The ontology is the allow-list: a path reaches SQL only as text built here from names it
 * declares, so nothing a caller sends is ever interpolated.
 */
export function resolveField(fields: FieldsMap, typeName: string, path: string): ResolvedField {
  const parts = path.split('.');
  const resolved = walkFields(fieldsOfType(fields, typeName), parts, typeName, path);
  const jsonPath = `$.${parts.join('.')}`;
  if (resolved.kind === 'object') {
    // A wrapped value, `null` among them, is an object carrying `$type`; a real one carries none.
    return {
      path, info: resolved, sql: `json_extract(value, '${jsonPath}')`,
      holdsValueSql: `(json_type(value, '${jsonPath}') = 'object' AND json_type(value, '${jsonPath}."$type"') IS NULL)`,
    };
  }
  const valuePath = resolved.kind === 'date' ? `${jsonPath}.iso` : jsonPath;
  return {
    path, info: resolved, sql: `json_extract(value, '${valuePath}')`,
    holdsValueSql: `json_type(value, '${valuePath}') IN (${JSON_TYPES[resolved.kind]})`,
  };
}

/**
 * The SQL that selects a type's rows: `typeName = 'Deal'`. A query's WHERE and an index's WHERE
 * both start with exactly this text, so SQLite sees at a glance that the query's rows are the
 * index's. The type is a literal because an index's WHERE takes no parameters, and its name comes
 * from the ontology, a plain identifier. Which of the type's rows, latest or not, deleted or not,
 * each caller says after it.
 */
export function typeRowsSql(fields: FieldsMap, typeName: string): string {
  fieldsOfType(fields, typeName);
  return `typeName = '${typeName}'`;
}
