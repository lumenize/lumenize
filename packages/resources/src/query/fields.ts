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
import type { RecordedClaims } from '@lumenize/mesh/auth';
import { END_OF_TIME } from '../snapshots';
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

/** The `meta.` columns a filter may name, each a column of `Snapshots` read as a string. */
const META_COLUMNS: Record<string, ScalarKind> = { validFrom: 'string', nodeId: 'id', ontologyVersion: 'string', typeName: 'string' };

/** A claims type's fields as a filter resolves them, each kind and `?` taken from the type itself. */
type ClaimFields<T> = { [K in keyof Required<T>]: { optional: undefined extends T[K] ? true : false } & (
  NonNullable<T[K]> extends string ? { kind: 'string' }
  : NonNullable<T[K]> extends boolean ? { kind: 'boolean' }
  : { kind: 'object'; fields: ClaimFields<NonNullable<T[K]>> }
) };

type ActChain = NonNullable<RecordedClaims['act']>;

/** One link of the `act` chain. Its own `act` is the same table, so a path reaches any depth. */
const ACT_FIELDS = {
  sub: { kind: 'string', optional: false },
  profileId: { kind: 'string', optional: false },
} as ClaimFields<ActChain>;
ACT_FIELDS.act = { kind: 'object', optional: true, fields: ACT_FIELDS };

/**
 * The recorded claims' fields, which no ontology declares. Typed against {@link RecordedClaims},
 * so a field added there, renamed, or given another kind fails to compile here.
 */
const CLAIM_FIELDS: ClaimFields<RecordedClaims> = {
  sub: { kind: 'string', optional: false },
  profileId: { kind: 'string', optional: false },
  aud: { kind: 'string', optional: true },
  access: { kind: 'object', optional: true, fields: {
    authScope: { kind: 'string', optional: false },
    scopeAdmin: { kind: 'boolean', optional: true },
  } },
  act: { kind: 'object', optional: true, fields: ACT_FIELDS },
};

/**
 * Resolve a filter's key: `value.<field>` to the type's field, and `meta.<field>` to a column of
 * the snapshot or a path into its recorded claims.
 *
 * A filter names the paths a reader holds, so a page that reads `entry.value.stage` and
 * `entry.meta.validFrom` filters by `'value.stage'` and `'meta.validFrom'`. A query covers each
 * resource at its current snapshot, where `validTo` is the end of time and `deleted` is false, so
 * neither says anything and both are refused. A path under `recordedClaims` resolves against the
 * claims' own fields, as a value's path does against its type, so only a name they declare
 * reaches SQL.
 */
export function resolveFilterPath(fields: FieldsMap, typeName: string, path: string): ResolvedField {
  if (path.startsWith('value.')) {
    const valuePath = path.slice('value.'.length);
    return { ...resolveField(fields, typeName, valuePath), path, valuePath };
  }
  if (!path.startsWith('meta.')) {
    throw new QueryError(
      `A filter names a snapshot's paths, so "${path}" is written "value.${path}". A field of the value is "value.<field>", ` +
      'and the snapshot\'s meta is "meta.<field>"', path);
  }
  fieldsOfType(fields, typeName);
  const [, name, ...rest] = path.split('.');
  if (name === 'validTo' || name === 'deleted') {
    throw new QueryError(
      `A filter cannot name "${path}": a query holds each resource at its current snapshot, whose validTo is the end of ` +
      'time and which is not deleted, so the condition says nothing', path);
  }
  if (name !== undefined && Object.hasOwn(META_COLUMNS, name) && rest.length === 0) {
    return {
      path, info: { kind: META_COLUMNS[name]!, optional: false } as FieldInfo,
      sql: name, holdsValueSql: `${name} IS NOT NULL`,
    };
  }
  if (name === 'recordedClaims' && rest.length > 0) {
    let level = CLAIM_FIELDS as Record<string, FieldInfo>;
    let info: FieldInfo | undefined;
    for (const [i, part] of rest.entries()) {
      info = Object.hasOwn(level, part) ? level[part] : undefined;
      const soFar = `meta.recordedClaims.${rest.slice(0, i + 1).join('.')}`;
      if (!info) throw new QueryError(`${typeName}.${soFar} is no field of a snapshot's recorded claims`, path);
      if (i < rest.length - 1) {
        if (info.kind !== 'object') throw new QueryError(`${typeName}.${soFar} has no fields of its own to reach into`, path);
        level = info.fields;
      }
    }
    // The column is plain JSON, written by `JSON.stringify`, so no value in it is wrapped.
    const jsonPath = `$.${rest.join('.')}`;
    const kind = info!.kind as ScalarKind | 'object';
    return {
      path, info: info!,
      sql: `json_extract(recordedClaims, '${jsonPath}')`,
      holdsValueSql: kind === 'object'
        ? `json_type(recordedClaims, '${jsonPath}') = 'object'`
        : `json_type(recordedClaims, '${jsonPath}') IN (${JSON_TYPES[kind]})`,
    };
  }
  throw new QueryError(
    `A snapshot's meta has no "${path}" a filter can name. It can name meta.validFrom, meta.nodeId, meta.ontologyVersion, ` +
    'meta.typeName, and the fields of meta.recordedClaims', path);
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
  let level = fieldsOfType(fields, typeName);
  const parts = path.split('.');
  let info: FieldInfo | undefined;
  for (const [i, part] of parts.entries()) {
    info = Object.hasOwn(level, part) ? level[part] : undefined;
    const soFar = parts.slice(0, i + 1).join('.');
    if (!info) throw new QueryError(`${typeName} has no field "${soFar}"`, path);
    if (!PLAIN_NAME.test(part)) {
      throw new QueryError(`${typeName}.${soFar} cannot be queried: its name is not a plain identifier`, path);
    }
    if (i < parts.length - 1) {
      if (info.kind !== 'object') {
        throw new QueryError(`${typeName}.${soFar} has no fields of its own to reach into`, path);
      }
      level = info.fields;
    }
  }
  const resolved = info!;
  if (resolved.kind === 'unsupported') {
    throw new QueryError(`${typeName}.${path} cannot be queried: it is ${resolved.reason}`, path);
  }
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
 * The SQL that selects a type's current rows. A deleted resource has none: its tombstone closes at
 * its own moment, so the end-of-time test alone leaves it out. A query's WHERE and an index's WHERE both start with
 * exactly this text, so SQLite sees at a glance that the query's rows are the index's. The type
 * and the end-of-time sentinel are literals because an index's WHERE takes no parameters; the type's
 * name comes from the ontology and is a plain identifier.
 */
export function currentRowsSql(fields: FieldsMap, typeName: string): string {
  fieldsOfType(fields, typeName);
  return `typeName = '${typeName}' AND validTo = '${END_OF_TIME}'`;
}
