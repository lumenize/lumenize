/**
 * `ontologyVersionOf` and `readOntologyFolder`: the id git gives an app's `src/ontology/` folder,
 * and the walk that lists the folder's files. Pure functions of their input, so they need no
 * running system. Each literal below was computed once with git itself, by the command beside it.
 */
import { describe, it, expect } from 'vitest';
import { ontologyVersionOf, readOntologyFolder } from '../src/ontology-version';
import type { OntologyFolderEntry } from '../src/ontology-version';

const TYPES = 'export interface Todo { title: string; done?: boolean }';
const PLATFORM = 'export interface _OrgNode { slug: string }\n';
const INDEX = "export type * from './types';\n";

/** The folder of the nested fixture below, each file by its path within it. */
const FOLDER = {
  'types.d.ts': TYPES,
  '_platform.d.ts': PLATFORM,
  'index.ts': INDEX,
  'foo.ts': 'export const FOO = 1;\n',
  'foo/bar.ts': 'export const BAR = 2;\n',
};

describe('ontologyVersionOf', () => {
  // Mutations: hash the files in the order given → the second expectation reds. Hash each blob
  // without git's header → every literal reds.
  it('answers git\'s tree id for a flat folder, whatever order its files are given in', async () => {
    // printf the two files into a fresh `git init`, `git add -A`, then `git write-tree`.
    expect(await ontologyVersionOf({ 'types.d.ts': TYPES, '_platform.d.ts': PLATFORM })).toBe('35e4ba92138552d097b0c31472997fc76149ec0c');
    expect(await ontologyVersionOf({ '_platform.d.ts': PLATFORM, 'types.d.ts': TYPES })).toBe('35e4ba92138552d097b0c31472997fc76149ec0c');
    // Four files, one empty, whose names sort by their bytes: `Z` before `_` before `a`, and
    // `a.d.ts` before `a.d.tsx`. `git write-tree` over an index holding exactly those files.
    expect(await ontologyVersionOf({ 'a.d.tsx': 'long\ntext\n', 'a.d.ts': 'y', 'Z.d.ts': '', '_b.d.ts': 'q\n' }))
      .toBe('4fd2643489d627f240980ac7f9777bc7dcbfc485');
  });

  // Mutations: sort a folder's entry by its bare name, without git's trailing `/` → `foo` sorts
  // before `foo.ts` and the id differs. Hash a nested path as one flat name → it differs too.
  it('answers git\'s tree id for a folder holding foo.ts beside foo/bar.ts', async () => {
    // The files of FOLDER under src/ontology/ in a fresh `git init`, committed; then
    // `git rev-parse HEAD:src/ontology`. `git ls-tree` lists foo.ts before foo, since `.` sorts before `/`.
    expect(await ontologyVersionOf(FOLDER)).toBe('ff53421ad4c5d1f4c2f01705ff135bfc9df524c0');
    const reversed = Object.fromEntries(Object.entries(FOLDER).reverse());
    expect(await ontologyVersionOf(reversed)).toBe('ff53421ad4c5d1f4c2f01705ff135bfc9df524c0');
  });

  // Mutation: hash `types.d.ts` alone → the index-only change and the nested change leave the
  // version as it was. Leave a file out of the hash → changing that file alone does too.
  it('changes with one byte of any file, with a file\'s name, and with a file added or removed', async () => {
    const base = await ontologyVersionOf(FOLDER);
    const others = await Promise.all([
      ontologyVersionOf({ ...FOLDER, 'types.d.ts': `${TYPES} ` }),
      ontologyVersionOf({ ...FOLDER, 'index.ts': `${INDEX}export const LISTS = 'x';\n` }),
      ontologyVersionOf({ ...FOLDER, '_platform.d.ts': PLATFORM.replace('slug', 'slag') }),
      ontologyVersionOf({ ...FOLDER, 'foo/bar.ts': 'export const BAR = 3;\n' }),
      ontologyVersionOf({ ...FOLDER, 'README.md': '' }),
      ontologyVersionOf({ 'types.d.ts': TYPES, '_platform.d.ts': PLATFORM, 'index.ts': INDEX, 'foo.ts': FOLDER['foo.ts'] }),
      ontologyVersionOf({ 'types.d.ts': TYPES, '_platform.d.ts': PLATFORM, 'index.ts': INDEX, 'foo.ts': FOLDER['foo.ts'], 'foo/baz.ts': FOLDER['foo/bar.ts'] }),
    ]);
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
    for (const version of [base, ...others]) expect(version).toMatch(/^[0-9a-f]{40}$/);
  });

  it('refuses a path that names no file within the folder, and a name used for a file and a folder', async () => {
    for (const path of ['', 'a//b.ts', './a.ts', '../a.ts', 'a/../b.ts', 'a\0.ts']) {
      await expect(ontologyVersionOf({ [path]: TYPES })).rejects.toThrow('is not one');
    }
    await expect(ontologyVersionOf({ 'foo': '', 'foo/bar.ts': '' })).rejects.toThrow('"foo" both as a file and as a folder');
  });
});

describe('readOntologyFolder', () => {
  /** A reader over an in-memory tree, keyed by full path, listing each directory in the order given. */
  function readerOver(tree: Record<string, string>) {
    const listed: string[] = [];
    return {
      listed,
      list: async (path: string): Promise<OntologyFolderEntry[]> => {
        listed.push(path);
        const names = new Map<string, boolean>();
        for (const full of Object.keys(tree)) {
          if (!full.startsWith(`${path}/`)) continue;
          const [name, ...rest] = full.slice(path.length + 1).split('/');
          names.set(name!, (names.get(name!) ?? false) || rest.length > 0);
        }
        if (names.size === 0) throw new Error(`ENOENT: ${path}`);
        return [...names].map(([name, isDirectory]) => ({ name, isDirectory }));
      },
      readFile: async (path: string) => {
        const text = tree[path];
        if (text === undefined) throw new Error(`ENOENT: ${path}`);
        return text;
      },
    };
  }

  // Mutation: skip a dotfile or a README in the walk → the folder it answers loses it, and the
  // version the Galaxy names no longer matches the one the box's files hash to.
  it('lists every file under the folder by its path within it, a README and a dotfile included', async () => {
    const tree = Object.fromEntries([
      ...Object.entries(FOLDER).map(([path, text]) => [`/workspace/src/ontology/${path}`, text]),
      ['/workspace/src/ontology/README.md', '# data\n'],
      ['/workspace/src/ontology/.notes', 'n\n'],
      ['/workspace/src/App.vue', '<template/>'],
    ]);
    const files = await readOntologyFolder(readerOver(tree), '/workspace/src/ontology');
    expect(files).toEqual({ ...FOLDER, 'README.md': '# data\n', '.notes': 'n\n' });
  });

  it('answers an absent folder with no files', async () => {
    expect(await readOntologyFolder(readerOver({ '/workspace/src/App.vue': '' }), '/workspace/src/ontology')).toEqual({});
  });
});
