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
   * Every file of the app's ontology folder, each by its path within the folder: the app's
   * `types.d.ts` and `index.ts`, any file `index.ts` imports, and the platform's `_platform.d.ts`.
   * An app's version is {@link ontologyVersionOf} these, so a host can hash a row again and see it
   * is the version it says.
   */
  files: Record<string, string>;
  validatorBundle: string;
  relationships: TypeMetadata['relationships'];
  fields?: FieldsMap;
  indexes?: IndexDeclaration[];
  /**
   * The folder's `index.ts`, bundled alone into one ES module that imports nothing: what a host
   * runs when it installs this version. Absent from a row whose folder holds no `index.ts`, and
   * from the Galaxy's chat seed, which has none.
   */
  indexBundle?: string;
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

/** One entry of a folder listing, as {@link readOntologyFolder} asks a reader for it. */
export interface OntologyFolderEntry {
  name: string;
  isDirectory: boolean;
}

/** What {@link readOntologyFolder} reads through: a Workspace's file system, or Node's. */
export interface OntologyFolderReader {
  /** The entries of the directory at `path`; rejects when there is none. */
  list(path: string): Promise<OntologyFolderEntry[]>;
  readFile(path: string): Promise<string>;
}

/**
 * Every file under the folder at `dir`, each by its path within it and with its text: the files an
 * ontology version hashes ({@link ontologyVersionOf}), and the ones a row carries. It lists every
 * file, a README or a dotfile included, so the Galaxy that names a version and the build box that
 * compiles it read the same files. A folder that is absent answers `{}`.
 */
export async function readOntologyFolder(reader: OntologyFolderReader, dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  let top: OntologyFolderEntry[];
  try { top = await reader.list(dir); } catch { return files; }
  const walk = async (rel: string, entries: OntologyFolderEntry[]): Promise<void> => {
    for (const entry of entries) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory) await walk(path, await reader.list(`${dir}/${path}`));
      else files[path] = await reader.readFile(`${dir}/${path}`);
    }
  };
  await walk('', top);
  return files;
}

/** One entry of a git tree object: a file's blob, or a subfolder's tree. */
interface TreeEntry {
  bytes: Uint8Array;
  mode: '100644' | '40000';
  id: Uint8Array;
}

/** A git tree object's id, over entries git would order by name, a subfolder's name read with a trailing `/`. */
async function treeId(entries: TreeEntry[]): Promise<Uint8Array> {
  const key = (e: TreeEntry) => e.mode === '40000' ? concat([e.bytes, encoder.encode('/')]) : e.bytes;
  entries.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] !== y[i]) return x[i]! - y[i]!;
    }
    return x.length - y.length;
  });
  const parts: Uint8Array[] = [];
  for (const e of entries) parts.push(encoder.encode(`${e.mode} `), e.bytes, new Uint8Array([0]), e.id);
  return objectId('tree', concat(parts));
}

/**
 * The version of an ontology whose folder holds `files`, each a path within the folder and its
 * text: the id git gives that folder's tree, as 40 hex characters, so `git rev-parse
 * HEAD:src/ontology` prints it for a commit holding the same files. A changed byte in any file, a
 * renamed file, or a file added or removed gives another version. Versions are compared by
 * equality and carry no order (ADR-024).
 *
 * It builds git's tree objects by hand: each file an entry `100644 <name>`, a NUL and its blob's
 * id, and each folder in a path an entry `40000 <name>`, a NUL and its own tree's id. It hashes
 * with `crypto.subtle`, which is why it is async. A path with an empty segment, a `.` or `..`
 * segment or a NUL is refused, as is a name used both for a file and for a folder.
 */
export async function ontologyVersionOf(files: Record<string, string>): Promise<string> {
  const tree = await treeOf(files, '');
  return Array.from(tree, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function treeOf(files: Record<string, string>, prefix: string): Promise<Uint8Array> {
  const blobs = new Map<string, string>();
  const folders = new Map<string, Record<string, string>>();
  for (const [path, text] of Object.entries(files)) {
    const segments = path.split('/');
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..' || segment.includes('\0'))) {
      // Plain: only the Galaxy, the build box and a script name these files, so a bad path is a bug in that code.
      throw new Error(`An ontology version's file is named by its path within the folder, and "${prefix}${path}" is not one`);
    }
    const [head, ...rest] = segments as [string, ...string[]];
    if (rest.length === 0) blobs.set(head, text);
    else {
      const sub = folders.get(head) ?? {};
      sub[rest.join('/')] = text;
      folders.set(head, sub);
    }
  }
  const entries: TreeEntry[] = [];
  for (const [name, text] of blobs) {
    if (folders.has(name)) throw new Error(`An ontology version's folder names "${prefix}${name}" both as a file and as a folder`);
    entries.push({ bytes: encoder.encode(name), mode: '100644', id: await objectId('blob', encoder.encode(text)) });
  }
  for (const [name, sub] of folders) {
    entries.push({ bytes: encoder.encode(name), mode: '40000', id: await treeOf(sub, `${prefix}${name}/`) });
  }
  return treeId(entries);
}
