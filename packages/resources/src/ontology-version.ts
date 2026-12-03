/**
 * The ontology version a host installs: what is compiled (a config), what is stored (the compiled
 * row), and the one function that says what a set of files' version is. The compiler that turns
 * a config into a row runs in the build container (`apps/nebula/src/ontology-compile.ts`), never
 * in a Worker; this module imports nothing at run time, so a Worker, the container and a script
 * all take it.
 */
import type { FieldsMap, IndexDeclaration, TypeMetadata } from '@lumenize/ts-runtime-parser-validator/compile';

export interface OntologyVersionConfig {
  version: string;
  types: string;
}

/**
 * Compiled, stored-per-version row. Immutable after write.
 *
 * `relationships` is stored beside `validatorBundle` so nothing re-extracts it: a lazy migrator
 * would read it on every cold migration.
 *
 * `fields` and `indexes` are what the query engine takes as its ontology (`src/query`): each
 * field's kind, and every index the types declare with `@index`. A host compiles a query's filter
 * from `fields`, and makes its indexes match `indexes` when it installs the row. Both are absent
 * from a row compiled before queries took a filter; a host holding one refuses every query, by a
 * message saying the app needs a build.
 */
export interface OntologyVersionRow {
  version: string;
  /**
   * The declaration files the row was compiled from, each by its name in the folder: the app's
   * `ontology.d.ts` and the platform's `_platform.d.ts`. An app's version is
   * {@link ontologyVersionOf} these, so a host can hash a row again and see it is the version it
   * says.
   */
  files: Record<string, string>;
  validatorBundle: string;
  relationships: TypeMetadata['relationships'];
  fields?: FieldsMap;
  indexes?: IndexDeclaration[];
}

const encoder = new TextEncoder();

async function sha1(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>));
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** A git object's id: the SHA-1 of its header, `<kind> <length>` and a NUL, then its body. */
function objectId(kind: 'blob' | 'tree', body: Uint8Array): Promise<Uint8Array> {
  return sha1(concat([encoder.encode(`${kind} ${body.length}\0`), body]));
}

/**
 * The version of an ontology whose declaration files are `files`, each a name in one folder and
 * its text: the id git gives a tree holding exactly those files, as 40 hex characters. A changed
 * byte in any file, a renamed file, or a file added or removed gives another version. Versions are
 * compared by equality and carry no order (ADR-024).
 *
 * It builds git's tree object by hand, each entry `100644 <name>`, a NUL and the file's blob id,
 * in the byte order of the names, and hashes with `crypto.subtle`, which is why it is async. The
 * names are plain file names: one holding a `/` or a NUL is refused, since git would store a
 * subfolder another way.
 */
export async function ontologyVersionOf(files: Record<string, string>): Promise<string> {
  const names = Object.keys(files).map((name) => ({ name, bytes: encoder.encode(name) }));
  for (const { name } of names) {
    if (name === '' || name.includes('/') || name.includes('\0')) {
      // Plain: only the Galaxy and a script name these files, so a bad name is a bug in that code.
      throw new Error(`An ontology version's file is named by a plain file name, and "${name}" is not one`);
    }
  }
  // git orders a tree's entries by the bytes of their names.
  names.sort((a, b) => {
    for (let i = 0; i < Math.min(a.bytes.length, b.bytes.length); i++) {
      if (a.bytes[i] !== b.bytes[i]) return a.bytes[i]! - b.bytes[i]!;
    }
    return a.bytes.length - b.bytes.length;
  });
  const entries: Uint8Array[] = [];
  for (const { name, bytes } of names) {
    const blob = await objectId('blob', encoder.encode(files[name]!));
    entries.push(encoder.encode('100644 '), bytes, new Uint8Array([0]), blob);
  }
  const tree = await objectId('tree', concat(entries));
  return Array.from(tree, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
