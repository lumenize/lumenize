/**
 * The platform's declarations against the TypeScript types the code writes. The declarations are
 * text, compiled into every ontology, and `SnapshotMeta` is the type `Snapshots` builds a row's
 * meta from. Nothing else ties the two, so this does: a table typed from `SnapshotMeta` fails to
 * compile when that type gains, loses or retypes a field, and the assertions fail when the text
 * disagrees with the table. Pure: text in, a field map out, so it needs no running system.
 */
import { describe, it, expect } from 'vitest';
import { extractTypeMetadata } from '@lumenize/ts-runtime-parser-validator/compile';
import type { FieldInfo } from '@lumenize/ts-runtime-parser-validator/compile';
import { FILE_TYPE, PLATFORM_RESOURCE_TYPES, PLATFORM_TYPE_DECLARATIONS, SNAPSHOT_META_TYPE } from '../src/platform-types';
import { PLATFORM_FIELDS } from '../src/platform-fields';
import type { SnapshotMeta } from '../src/snapshots';

/** A type's fields as the ontology describes them, each kind and `?` taken from the type itself. */
type Declared<T> = { [K in keyof Required<T>]: { optional: undefined extends T[K] ? true : false } & (
  NonNullable<T[K]> extends string ? { kind: 'string' } | { kind: 'id'; target: string }
  : NonNullable<T[K]> extends boolean ? { kind: 'boolean' }
  : { kind: 'object'; fields: Declared<NonNullable<T[K]>> }
) };

type Claims = SnapshotMeta['recordedClaims'];
type Act = NonNullable<Claims['act']>;

/** One link of the `act` chain; its own `act` is the same shape again, checked one level down. */
const ACT = {
  sub: { kind: 'string', optional: false },
  profileId: { kind: 'string', optional: false },
} as Declared<Act>;
ACT.act = { kind: 'object', optional: true, fields: ACT };

/**
 * `SnapshotMeta` as the declaration states it. A platform type gains a field only as optional
 * (ADR-024), so `latest`, which every row the code writes carries, is declared `latest?`.
 */
type DeclaredMeta = Omit<SnapshotMeta, 'latest'> & Partial<Pick<SnapshotMeta, 'latest'>>;

const META: Declared<DeclaredMeta> = {
  nodeId: { kind: 'id', target: '_OrgNode', optional: false },
  typeName: { kind: 'string', optional: false },
  ontologyVersion: { kind: 'string', optional: false },
  validFrom: { kind: 'string', optional: false },
  validTo: { kind: 'string', optional: false },
  deleted: { kind: 'boolean', optional: false },
  latest: { kind: 'boolean', optional: true },
  recordedClaims: { kind: 'object', optional: false, fields: {
    sub: { kind: 'string', optional: false },
    profileId: { kind: 'string', optional: false },
    aud: { kind: 'string', optional: true },
    access: { kind: 'object', optional: true, fields: {
      authScope: { kind: 'string', optional: false },
      scopeAdmin: { kind: 'boolean', optional: true },
    } },
    act: { kind: 'object', optional: true, fields: ACT },
  } },
};

/** Assert `declared` holds exactly `expected`'s fields, each of its kind, following `act` `depth` links. */
function expectSame(declared: Record<string, FieldInfo>, expected: Record<string, any>, at: string, depth: number): void {
  expect(Object.keys(declared).sort(), at).toEqual(Object.keys(expected).sort());
  for (const [name, want] of Object.entries(expected)) {
    const got = declared[name]!;
    expect({ kind: got.kind, optional: got.optional }, `${at}.${name}`).toEqual({ kind: want.kind, optional: want.optional });
    if (want.kind === 'id') expect((got as { target?: string }).target, `${at}.${name}`).toBe(want.target);
    if (want.kind === 'object' && (name !== 'act' || depth > 0)) {
      expectSame((got as { fields: Record<string, FieldInfo> }).fields, want.fields, `${at}.${name}`, name === 'act' ? depth - 1 : depth);
    }
  }
}

describe("the platform's declaration of a snapshot's meta", () => {
  const fields = extractTypeMetadata(PLATFORM_TYPE_DECLARATIONS).fields;

  // Mutation: drop `aud?` from the declaration, make `scopeAdmin` a string there, or add a field
  // `SnapshotMeta` lacks → the key list or the kind differs.
  it('declares exactly the fields SnapshotMeta has, each of its kind', () => {
    expectSame(fields[SNAPSHOT_META_TYPE]!, META, SNAPSHOT_META_TYPE, 2);
  });

  it('declares every platform type under a name starting with _', () => {
    expect(Object.keys(fields).length).toBeGreaterThan(0);
    for (const name of Object.keys(fields)) expect(name.startsWith('_'), name).toBe(true);
  });
});

describe("the platform's declarations as one text", () => {
  const fields = extractTypeMetadata(PLATFORM_TYPE_DECLARATIONS).fields;

  // MUTATION: join the entries themselves, and the text holds `[object Object]`, which declares
  // no type at all.
  it('compile to each entry\'s type, _About.name and _OrgNode.slug among them, as the generated PLATFORM_FIELDS holds them', () => {
    // An alias such as `_File` is a value a field holds, and has no field map of its own.
    for (const { name, dts } of PLATFORM_RESOURCE_TYPES) {
      if (dts.startsWith('export interface ')) expect(fields[name], name).toBeDefined();
    }
    expect(fields._About!.name).toMatchObject({ kind: 'string', optional: true });
    expect(fields._OrgNode!.slug).toMatchObject({ kind: 'string', optional: false });
    expect(PLATFORM_FIELDS).toEqual(fields);
  });
});

describe('a field typed as _File', () => {
  // Mutation: declare `_File` as an `interface`, and both fields become references by id.
  it('is a value held whole, never a reference by id', () => {
    const md = extractTypeMetadata(`${PLATFORM_TYPE_DECLARATIONS}\ninterface Entry { cover: ${FILE_TYPE}; photos: ${FILE_TYPE}[] }`);
    expect(md.relationships.Entry ?? {}).toEqual({});
    expect(md.fields.Entry!.cover!.kind).not.toBe('id');
    expect(md.fields.Entry!.photos!.kind).not.toBe('id');
  });
});
