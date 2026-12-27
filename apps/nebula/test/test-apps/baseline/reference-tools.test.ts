/**
 * The model's tools that read a reference, the workspace and the platform's own files: `read_file`
 * under a mount and in parts, `list_files`, `grep` and `remove_reference`.
 *
 * Why this lane: which tool the real model calls, and with which path, cannot be asked of it, so a
 * refusal here could not fail against a running stack. The lane has no network, so the test writes
 * a small clone's files itself. That is enough for what a tool answers and refuses, and
 * `model-pulls-a-reference` reads a real clone.
 */
import { describe, it, expect } from 'vitest';
import { ATTACHMENT_PICTURE_LIMIT } from '../../../src/attachments';
import { PLATFORM_FILES } from '../../../src/platform-embed';
import { TOOL_OUTPUT_MAX_BYTES } from '../../../src/tool-output';
import { images, PNG, scriptedApp, type Call, type Part, type ToolCall } from './scripted-app';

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

// A byte longer: the git client takes a file of the same size, changed in the same second, as unchanged.
const PNG_2 = new Uint8Array([...PNG, 0]);
// A JPEG's first bytes.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const LFS = 'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a\nsize 12345\n';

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
  /** A turn's calls, and the messages of each request it sent, in order. */
  const watched = async (rounds: Call[][]) => {
    await a.probe((g) => g.takeSeenMessagesForTest());
    const calls = await a.turn(...rounds);
    const seen = await a.probe((g) => g.takeSeenMessagesForTest()) as Array<Array<{ role: string; content: string | Part[] }>>;
    return { calls, seen };
  };
  return {
    ...a,
    /** The pictures each request of a turn carried, and the turn's calls. */
    pictures: async (...rounds: Call[][]): Promise<{ sent: string[][]; calls: ToolCall[] }> => {
      const { calls, seen } = await watched(rounds);
      return { calls, sent: seen.map((messages) => messages.flatMap((m) => images(m.content))) };
    },
    /** What the model was sent for each read of `turn`'s, as text. */
    texts: async (...rounds: Call[][]): Promise<string[]> => {
      const { seen } = await watched(rounds);
      return seen.at(-1)!.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content as string) as { content?: string; error?: string })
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
  // Mutation: count `.git/` → `a/ (7 files)`. Mutation: follow the link → it lists a size.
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

  // Mutation: pass the limit on unchecked → 0 answers that it stopped, with more to find.
  it.each([0, -1, 1.5])('refuses a limit of %s', async (limit) => {
    const a = await withReference();
    const [call] = await a.turn([['grep', { pattern: WORD, path: '.references/a', limit }]]);
    expect(call!.error).toBe(`limit is a number of matches, 1 or more: ${limit}`);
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

describe('the platform\'s own files', { timeout: 60_000 }, () => {
  const DOCS = Object.keys(PLATFORM_FILES).filter((path) => path.startsWith('.platform/docs/'));
  const bytes = (path: string) => new TextEncoder().encode(PLATFORM_FILES[path]).length;

  // Mutation: look for the mount in the workspace → `no such folder`. Mutation: count characters →
  // a page with a dash in it lists too small a size.
  it('list_files answers the mount and a folder in it', async () => {
    const a = await scriptedApp();
    const [mount, docs, skills, gone, file] = await a.turn([list('.platform'), list('./.platform/docs/'), list('.platform/skills'), list('.platform/doc'), list('.platform/AGENTS.md')]);
    expect(entriesOf(mount).sort()).toEqual([`AGENTS.md (${bytes('.platform/AGENTS.md')} bytes)`, `docs/ (${DOCS.length} files)`, expect.stringMatching(/^skills\/ \(\d+ files\)$/)]);
    expect(entriesOf(docs).sort()).toEqual(DOCS.map((path) => `${path.slice('.platform/docs/'.length)} (${bytes(path)} bytes)`).sort());
    expect(entriesOf(skills)).toContain('define-ontology/ (1 files)');
    expect(gone!.error).toBe('no such folder: .platform/doc');
    expect(file!.error).toBe('.platform/AGENTS.md is a file, not a folder');
    a.dispose();
  });

  // Mutation: count lines from 0 → the read starts a line early. Mutation: take the pattern as an
  // expression → `loadFileImages()` matches a line without its parentheses.
  it('grep finds a line of the docs, and read_file reads on from it', async () => {
    const a = await scriptedApp();
    const heading = '## Print, or save as a PDF';
    const [found, call, any, limited, none, gone] = await a.turn([
      grep(heading, '.platform/docs'), grep('loadFileImages()', '.platform/docs/coding-your-ui.md'),
      grep('^## PRINT', './.platform', { regex: true, ignoreCase: true }), grep('the', '.platform', { limit: 2 }),
      grep(WORD, '.platform'), grep('the', '.platform/doc'),
    ]);
    const [, path, line] = /^(.*):(\d+):## Print, or save as a PDF$/.exec(matchesOf(found))!;
    expect(path).toBe('.platform/docs/coding-your-ui.md');
    const calls = matchesOf(call).split('\n');
    expect(calls.length).toBeGreaterThan(0);
    for (const match of calls) expect(match).toContain('loadFileImages()');
    expect(matchesOf(any)).toBe(matchesOf(found));
    expect(matchesOf(limited).split('\n')).toEqual([expect.stringContaining('.platform/'), expect.stringContaining('.platform/'), '[stopped at 2 matches; there are more]']);
    expect(matchesOf(none)).toBe('');
    expect(gone!.error).toBe('no such file or folder: .platform/doc');
    const [part, folder] = await a.turn([read(path!, Number(line)), read('.platform/docs')]);
    expect(await a.inside((g) => g.readBlob(resultOf<{ oid: string }>(part).oid))).toMatch(new RegExp(`^${heading}\n`));
    expect(folder!.error).toBe('.platform/docs is a folder; list_files lists it');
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

/** A picture as the default lane sends it. */
const sentAs = (bytes: Uint8Array, type: string) => `data:${type};base64,${btoa(String.fromCharCode(...bytes))}`;
type PictureResult = { file: { name: string; type: string }; picture: { type: string; mediaType: string; oid: string } };

describe('read_file of a picture in a reference', { timeout: 60_000 }, () => {
  // Each request is built from the turn's stored rounds, so the later ones here carry what a
  // rebuilt turn does. Mutations: read the path again for each request → `no such file` once the
  // reference is gone; keep the bytes through the text form → the picture sent is not the file's.
  it('shows the picture in every later request, though the reference is gone, and records its blob and no bytes', async () => {
    const a = await withReference();
    await a.put('/references/a/pics/dot.png', PNG);
    const { sent, calls } = await a.pictures([read('.references/a/pics/dot.png')], [remove('a')], [list('.references')]);
    expect(calls.map((c) => c.error)).toEqual([undefined, undefined, undefined]);
    expect(await a.exists('/references/a')).toBe(false);
    const picture = sentAs(PNG, 'image/png');
    expect(sent).toEqual([[], [picture], [picture], [picture]]);
    const result = resultOf<PictureResult>(calls[0]);
    expect(result).toEqual({ file: { name: '.references/a/pics/dot.png', type: 'image/png' }, picture: { type: 'image', mediaType: 'image/png', bytes: PNG.length, oid: expect.stringMatching(/^[0-9a-f]{40}$/) } });
    a.dispose();
  });

  // Mutation: key the blob by its path → one picture has two ids, and two pictures share one.
  it('keeps one blob for the same bytes at two paths, and two for a file that changed between reads', async () => {
    const a = await withReference();
    await a.put('/references/a/one.png', PNG);
    await a.put('/references/a/two.png', PNG);
    await a.turn([['git', { args: ['init', '.references/p'] }]]);
    const commits: string[] = [];
    for (const bytes of [PNG, PNG_2]) {
      await a.put('/references/p/dot.png', bytes);
      await a.turn([['git', { args: ['-C', '.references/p', 'add', '-A'] }], ['git', { args: ['-C', '.references/p', 'commit', '-m', 'draw'] }]]);
      commits.push((await a.raw('/references/p', 'rev-parse', 'HEAD')).stdout.trim());
    }
    expect(commits[0]).not.toBe(commits[1]);
    const { sent, calls } = await a.pictures(
      [read('.references/a/one.png'), read('.references/a/two.png'), read('.references/p/dot.png')],
      [['git', { args: ['-C', '.references/p', 'reset', '--hard', commits[0]!] }]], [read('.references/p/dot.png')],
    );
    const oids = [calls[0], calls[1], calls[2], calls[4]].map((c) => resultOf<PictureResult>(c).picture.oid);
    expect(oids[1]).toBe(oids[0]);
    expect(oids[2]).not.toBe(oids[0]);
    expect(oids[3]).toBe(oids[0]);
    const [first, second] = [sentAs(PNG, 'image/png'), sentAs(PNG_2, 'image/png')];
    expect(sent.at(-1)).toEqual([first, first, second, first]);
    a.dispose();
  });

  // Mutations: drop the size check → the large picture is sent; take the type from the name → the
  // JPEG goes out as image/png; drop the check of the bytes → the text file is sent as a picture.
  it('refuses one too large, an LFS pointer and a file that is no picture, and takes the type from the bytes', async () => {
    const a = await withReference();
    const big = new Uint8Array(ATTACHMENT_PICTURE_LIMIT + 1);
    big.set(PNG);
    await a.put('/references/a/big.png', big);
    await a.put('/references/a/lfs.png', LFS);
    await a.put('/references/a/text.png', 'not a picture');
    await a.put('/references/a/empty.png', '');
    const refused = await a.pictures(['big', 'lfs', 'text', 'empty'].map((name) => read(`.references/a/${name}.png`)));
    expect(refused.calls.map((c) => c.error)).toEqual([
      `.references/a/big.png is ${ATTACHMENT_PICTURE_LIMIT + 1} bytes, too large to show you: a picture may have ${ATTACHMENT_PICTURE_LIMIT}. Ask for a smaller copy.`,
      expect.stringContaining('is a Git LFS pointer: the picture is kept in LFS'),
      '.references/a/text.png is named as a picture, and its bytes are not one you can be shown',
      '.references/a/empty.png is named as a picture, and its bytes are not one you can be shown',
    ]);
    expect(refused.sent.at(-1)).toEqual([]);
    await a.put('/references/a/photo.png', JPEG);
    await a.put('/references/a/icon.svg', '<svg/>');
    const shown = await a.pictures([read('.references/a/photo.png')]);
    expect(shown.sent.at(-1)).toEqual([sentAs(JPEG, 'image/jpeg')]);
    expect(await a.texts([read('.references/a/icon.svg')])).toEqual(['<svg/>']);
    a.dispose();
  });

  // Mutation: leave a name out of the picture's names, or match its case → that file is `not a text file`.
  it('shows a picture by any of its names', async () => {
    const a = await withReference();
    const names = ['a.jpg', 'a.jpeg', 'a.gif', 'a.webp', 'A.PNG'];
    for (const name of names) await a.put(`/references/a/${name}`, PNG);
    const { sent } = await a.pictures(names.map((name) => read(`.references/a/${name}`)));
    expect(sent.at(-1)).toEqual(names.map(() => sentAs(PNG, 'image/png')));
    a.dispose();
  });
});
