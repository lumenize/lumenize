/**
 * The model's tools that read a reference and the workspace: `read_file` under the mount and in
 * parts, `list_files`, `grep` and `remove_reference`.
 *
 * Why this lane: which tool the real model calls, and with which path, cannot be asked of it, so a
 * refusal here could not fail against a running stack. The lane has no network, so the test writes
 * a small clone's files itself. That is enough for what a tool answers and refuses, and
 * `model-pulls-a-reference` reads a real clone.
 */
import { describe, it, expect } from 'vitest';
import { TOOL_OUTPUT_MAX_BYTES } from '../../../src/tool-output';
import { scriptedApp, type Call, type ToolCall } from './scripted-app';

const read = (path: string, offset?: number): Call => ['read_file', { path, ...(offset === undefined ? {} : { offset }) }];
const list = (path: string): Call => ['list_files', { path }];
const grep = (pattern: string, path: string, more: object = {}): Call => ['grep', { pattern, path, ...more }];
const remove = (name: string): Call => ['remove_reference', { name }];
const write = (path: string, content: string): Call => ['write_file', { path, content }];

/** A word that is nowhere but where the fixture puts it. */
const WORD = 'quokkaberry';
const CHAPTER = `# One\n\nThe ${WORD} ripens late.\n`;
// A PNG's first bytes, then the word, as a picture's text chunk may hold one.
const PICTURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...new TextEncoder().encode(`\n${WORD}\n`)]);

/** An app with a small clone at `/references/a`, as git would leave it. */
async function withReference() {
  const a = await scriptedApp();
  await a.put('/references/a/README.md', 'A book.\n');
  await a.put('/references/a/chapters/one.md', CHAPTER);
  await a.put('/references/a/chapters/deep/two.md', '# Two\n');
  await a.put('/references/a/pics/dot.bin', PICTURE);
  await a.put('/references/a/.git/HEAD', 'ref: refs/heads/main\n');
  await a.put('/references/a/.git/notes', `${WORD}\n`.repeat(20));
  await a.inside((g) => g.workspaceFs().symlink('chapters/one.md', '/references/a/latest'));
  return {
    ...a,
    /** What the model was sent for each read of `turn`'s, as text. */
    texts: async (...rounds: Call[][]): Promise<string[]> => {
      await a.probe((g) => g.takeSeenMessagesForTest());
      await a.turn(...rounds);
      const seen = await a.probe((g) => g.takeSeenMessagesForTest()) as Array<Array<{ role: string; content: string }>>;
      return seen.at(-1)!.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content) as { content?: string; error?: string })
        .map((r) => r.content ?? `ERROR ${r.error}`);
    },
  };
}
const resultOf = <T>(call: ToolCall | undefined): T => {
  expect(call?.error).toBeUndefined();
  return call!.result as T;
};
const entriesOf = (call: ToolCall | undefined) => resultOf<{ entries: string }>(call).entries.split('\n');
const matchesOf = (call: ToolCall | undefined) => resultOf<{ matches: string }>(call).matches;

describe('read_file in a reference', { timeout: 60_000 }, () => {
  // Mutation: read the mount's path in the workspace → each answers `no such file`.
  it('answers a clone\'s file and a file of its .git/, and a missing one with the path the model gave', async () => {
    const a = await withReference();
    expect(await a.texts([read('.references/a/chapters/one.md'), read('.references/a/.git/HEAD'), read('.references/a/none.md'), read('.references/a/pics/dot.bin'), read('.references/a')])).toEqual([
      CHAPTER, 'ref: refs/heads/main\n', 'ERROR no such file: .references/a/none.md', 'ERROR .references/a/pics/dot.bin is not a text file',
      'ERROR .references/a is a folder; list_files lists it',
    ]);
    a.dispose();
  });
});

describe('read_file of a long file', { timeout: 120_000 }, () => {
  // Each line differs, so a lost or repeated one shows.
  const LONG = Array.from({ length: 6000 }, (_, i) => `line ${i + 1} — ${'x'.repeat(50)}\n`).join('');
  /** The offset the last line of a cut answer names. */
  const next = (text: string): number => Number(/read on with offset (\d+)\]$/.exec(text)?.[1]);

  // Mutations: count the offset from 0 → a line is repeated or lost; cut in `readSource` → the
  // edit past the limit finds no anchor; keep the whole text in the round → the rebuilt turn differs.
  it.each([['.references/a/long.txt', '/references/a/long.txt'], ['src/long.txt', '/workspace/src/long.txt']])(
    'answers whole lines of %s up to the limit, and each offset reads on to the end', async (path, abs) => {
      const a = await withReference();
      await a.put(abs, LONG);
      const [first] = await a.texts([read(path)]);
      const at = next(first!);
      const [again, second] = await a.texts([read(path)], [read(path, at)]);
      expect(again).toBe(first);
      const whole = (text: string) => text.replace(/\[lines [^\]]*\]$/, '');
      expect(whole(first!) + second).toBe(LONG);
      expect(first).toContain(`\n[lines 1 to ${at - 1} of 6000; read on with offset ${at}]`);
      expect(new TextEncoder().encode(whole(first!)).length).toBeLessThanOrEqual(TOOL_OUTPUT_MAX_BYTES);
      expect(new TextEncoder().encode(whole(first!)).length).toBeGreaterThan(TOOL_OUTPUT_MAX_BYTES - 100);
      // What a round keeps is what the model was shown, so a turn rebuilt from its rounds repeats it.
      const [call] = await a.turn([read(path)]);
      expect(await a.inside((g) => g.readBlob(resultOf<{ oid: string }>(call).oid))).toBe(first);
      a.dispose();
    });

  it('edit_file changes an anchor past the limit, an offset past the end errors, and one line too long is cut inside', async () => {
    const a = await withReference();
    await a.put('/workspace/src/long.txt', LONG);
    await a.put('/references/a/min.js', `${'é'.repeat(TOOL_OUTPUT_MAX_BYTES)}\nsecond\n`);
    const [edited] = await a.turn([['edit_file', { path: 'src/long.txt', anchor: 'line 5999 —', replacement: 'changed 5999 —' }]]);
    expect(edited!.error).toBeUndefined();
    expect(await a.read('/workspace/src/long.txt')).toContain('\nchanged 5999 —');
    const [past, cut, rest, zero] = await a.texts([read('src/long.txt', 6001), read('.references/a/min.js'), read('.references/a/min.js', 2), read('src/long.txt', 0)]);
    expect(past).toBe('ERROR offset 6001 is past the end of src/long.txt, which has 6000 lines');
    expect(cut).toBe(`${'é'.repeat(TOOL_OUTPUT_MAX_BYTES / 2)}\n[line 1 of 2 is cut at ${TOOL_OUTPUT_MAX_BYTES} of its ${2 * TOOL_OUTPUT_MAX_BYTES + 1} bytes; read on with offset 2]`);
    expect(rest).toBe('second\n');
    expect(zero).toMatch(/^ERROR offset is a line number/);
    a.dispose();
  });
});

describe('list_files', { timeout: 60_000 }, () => {
  // Mutation: count `.git/` → `a/ (24 files)`. Mutation: follow the link → it lists a size.
  it('lists files with sizes, folders with their counts and a link with its target, and no .git', async () => {
    const empty = await scriptedApp();
    expect(resultOf(((await empty.turn([list('.references')])))[0])).toEqual({ path: '.references', entries: '' });
    empty.dispose();
    const a = await withReference();
    const [mount, clone, workspace, gone, file] = await a.turn([list('.references'), list('.references/a/'), list('src'), list('.references/b'), list('.references/a/README.md')]);
    expect(entriesOf(mount)).toEqual(['a/ (5 files)']);
    expect(entriesOf(clone).sort()).toEqual(['README.md (8 bytes)', 'chapters/ (2 files)', 'latest -> chapters/one.md', 'pics/ (1 files)']);
    expect(entriesOf(workspace)).toContainEqual(expect.stringMatching(/^App\.vue \(\d+ bytes\)$/));
    expect(entriesOf(workspace)).toContainEqual(expect.stringMatching(/^ontology\/ \(\d+ files\)$/));
    expect(gone!.error).toBe('no such folder: .references/b');
    expect(file!.error).toBe('.references/a/README.md is a file, not a folder');
    a.dispose();
  });
});

describe('grep', { timeout: 60_000 }, () => {
  // Mutations: answer the file system's own path → the model could not pass it back; drop either
  // filter → a line of `.git/` or the picture; filter after the search → `.git/` spends the limit.
  it('answers the lines of text files, under the path the model types, and none of .git/ or a picture', async () => {
    const a = await withReference();
    const raw = await a.inside((g) => g.workspaceFs().grep(WORD, '/references/a')) as Array<{ path: string }>;
    expect([...new Set(raw.map((m) => m.path))].sort(), 'the file system\'s own grep finds all of them').toEqual(
      ['/references/a/.git/notes', '/references/a/chapters/one.md', '/references/a/pics/dot.bin']);
    const line = `.references/a/chapters/one.md:3:The ${WORD} ripens late.`;
    const calls = await a.turn([
      grep(WORD, '.references/a'), grep(WORD, '.references/a', { limit: 1 }), grep(WORD, './.references/a/chapters/one.md'),
      grep('^# (one|two)$', '.references/a', { regex: true, ignoreCase: true }), grep('^# (one|two)$', '.references/a'),
      grep('^#', '.references/a', { regex: true, limit: 1 }), grep(WORD, '.references/b'),
    ]);
    expect(calls.slice(0, 3).map(matchesOf)).toEqual([line, line, line]);
    expect(matchesOf(calls[3]).split('\n').sort()).toEqual(['.references/a/chapters/deep/two.md:1:# Two', '.references/a/chapters/one.md:1:# One']);
    expect(matchesOf(calls[4])).toBe('');
    expect(matchesOf(calls[5])).toMatch(/^\.references\/a\/chapters\/[^\n]*\n\[stopped at 1 matches; there are more\]$/);
    expect(calls[6]!.error).toBe('no such file or folder: .references/b');
    a.dispose();
  });

  // Mutation: leave either tool out of the exempt ones → the repeated call ends the turn before its close.
  it('answers the same list and the same search again', async () => {
    const a = await withReference();
    const again = [list('.references/a'), grep(WORD, '.references/a')];
    const calls = await a.turn(again, again, again);
    expect(calls.map((c) => c.error)).toEqual(calls.map(() => undefined));
    expect(calls).toHaveLength(6);
    a.dispose();
  });

  // Mutation: leave the answer uncut → it has no last line that says so.
  it('searches the workspace, and cuts a long answer', async () => {
    const a = await withReference();
    const [, all] = await a.turn([write('docs/long.md', `${WORD} ${'x'.repeat(TOOL_OUTPUT_MAX_BYTES)}\n`), grep(WORD, '.')]);
    expect(matchesOf(all)).toContain(`docs/long.md:1:${WORD} xxx`);
    expect(matchesOf(all)).toMatch(/\[cut: the first 262144 of \d+ bytes\. Search a narrower path/);
    a.dispose();
  });
});

describe('remove_reference', { timeout: 60_000 }, () => {
  // Mutations: join the name onto `/references` unchecked → `../workspace` deletes the workspace, and
  // `.` every reference; drop the check that it is there → `missing` answers that it was removed.
  it('deletes that reference and nothing else, and refuses a name that is not one folder', async () => {
    const a = await withReference();
    await a.put('/references/b/x.md', 'kept');
    const refused = await a.turn(['../workspace', 'a/chapters', 'missing', '.', './', '', './a', 'a/'].map(remove));
    expect(refused.map((c) => [c.error !== undefined, c.result])).toEqual(refused.map(() => [true, undefined]));
    expect(refused).toHaveLength(8);
    expect(refused[2]!.error).toBe('no such reference: missing');
    expect(await a.exists('/references/a/chapters/one.md')).toBe(true);
    expect(await a.exists('/workspace/src/App.vue')).toBe(true);
    const [gone, listed] = await a.turn([remove('a'), list('.references')]);
    expect(resultOf(gone)).toEqual({ removed: '.references/a' });
    expect(await a.exists('/references/a')).toBe(false);
    expect(entriesOf(listed)).toEqual(['b/ (1 files)']);
    expect(await a.read('/references/b/x.md')).toBe('kept');
    expect(await a.exists('/workspace/.git/HEAD')).toBe(true);
    a.dispose();
  });
});
