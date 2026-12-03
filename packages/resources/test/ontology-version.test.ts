/**
 * `ontologyVersionOf`: the id git gives a folder holding an ontology's declaration files. A pure
 * function of its input, so it needs no running system. Each literal below was computed once
 * with git itself, `git write-tree` over an index holding exactly those files.
 */
import { describe, it, expect } from 'vitest';
import { ontologyVersionOf } from '../src/ontology-version';

const APP = 'export interface Todo { title: string; done?: boolean }';
const PLATFORM = 'export interface _OrgNode { slug: string }\n';

describe('ontologyVersionOf', () => {
  // Mutations: hash the files in the order given → the second expectation reds. Hash each blob
  // without git's header → every literal reds.
  it('answers git\'s tree id for the files, whatever order they are given in', async () => {
    expect(await ontologyVersionOf({ 'ontology.d.ts': APP, '_platform.d.ts': PLATFORM })).toBe('a810f8cfe97fde1d6e56223744139b7a711fb3b6');
    expect(await ontologyVersionOf({ '_platform.d.ts': PLATFORM, 'ontology.d.ts': APP })).toBe('a810f8cfe97fde1d6e56223744139b7a711fb3b6');
    // Four files, one empty, whose names sort by their bytes: `Z` before `_` before `a`, and
    // `a.d.ts` before `a.d.tsx`.
    expect(await ontologyVersionOf({ 'a.d.tsx': 'long\ntext\n', 'a.d.ts': 'y', 'Z.d.ts': '', '_b.d.ts': 'q\n' }))
      .toBe('4fd2643489d627f240980ac7f9777bc7dcbfc485');
  });

  // Mutation: leave a file out of the hash → changing that file alone leaves the version as it was.
  it('changes with one byte of either file, with a file\'s name, and with a file added', async () => {
    const base = await ontologyVersionOf({ 'ontology.d.ts': APP, '_platform.d.ts': PLATFORM });
    const others = await Promise.all([
      ontologyVersionOf({ 'ontology.d.ts': `${APP} `, '_platform.d.ts': PLATFORM }),
      ontologyVersionOf({ 'ontology.d.ts': APP, '_platform.d.ts': PLATFORM.replace('slug', 'slag') }),
      ontologyVersionOf({ 'ontology.d.ts': APP, 'platform.d.ts': PLATFORM }),
      ontologyVersionOf({ 'ontology.d.ts': APP, '_platform.d.ts': PLATFORM, 'hook.ts': '' }),
      ontologyVersionOf({ 'ontology.d.ts': APP }),
    ]);
    expect(new Set([base, ...others]).size).toBe(6);
    for (const version of [base, ...others]) expect(version).toMatch(/^[0-9a-f]{40}$/);
  });

  it('refuses a name that is no plain file name', async () => {
    await expect(ontologyVersionOf({ 'src/ontology.d.ts': APP })).rejects.toThrow('"src/ontology.d.ts" is not one');
    await expect(ontologyVersionOf({ '': APP })).rejects.toThrow('is not one');
  });
});
