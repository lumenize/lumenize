/**
 * The model's `git` tool: what it answers in the workspace and in a reference, where it refuses to
 * write, and the credentials it keeps out.
 *
 * Why this lane: which command the real model runs, and with which arguments, cannot be asked of
 * it, so a refusal here could not fail against a running stack. These drive a real Client, a real
 * Message, the real commit hook and the Galaxy's own file system and git, with only the model
 * scripted. The lane has no network, so a clone here always fails: each test of one reads the
 * refusal's own words, and `init` shows what was written.
 */
import { describe, it, expect, vi } from 'vitest';
import { CREDENTIAL_REFUSED } from '../../../src/git-tool';
import { TOOL_OUTPUT_MAX_BYTES } from '../../../src/tool-output';
import { scriptedApp as app, type GitResult, type ToolCall, type Call } from './scripted-app';

const git = (...args: string[]): Call => ['git', { args }];
const write = (path: string, content: string): Call => ['write_file', { path, content }];

const answer = (call: ToolCall | undefined): GitResult => {
  expect(call?.error).toBeUndefined();
  return call!.result as GitResult;
};

describe('git in the workspace and in a reference', { timeout: 60_000 }, () => {
  // Mutation: leave `git` out of the exempt tools → the repeated call ends the turn before its close.
  it('log answers the last write\'s commit, and the same call again answers the same', async () => {
    const a = await app();
    const log = [git('log', '-n', '1')];
    const calls = await a.turn([write('docs/note.md', 'one')], log, log, log, log);
    const { oid } = calls[0]!.result as { oid: string };
    for (const call of calls.slice(1)) {
      expect(answer(call)).toMatchObject({ exitCode: 0, stderr: '' });
      expect(answer(call).stdout).toContain(`commit ${oid}\n`);
    }
    expect(calls).toHaveLength(5);
    a.dispose();
  });

  // Mutation: run every command at the workspace's root → the reference's status lists the
  //   workspace's branch, and the missing one answers.
  it('-C runs in a reference, answers git\'s own error for one that is not there, and takes . as the workspace', async () => {
    const a = await app();
    await a.put('/references/a/cloned.md', 'x');
    const [made, inside, missing, root] = await a.turn([
      git('init', '-b', 'trunk', '.references/a'), git('-C', '.references/a', 'status', '--short'),
      git('-C', '.references/missing', 'status'), git('-C', '.', 'log', '-n', '1'),
    ]);
    expect(answer(made).exitCode).toBe(0);
    expect(await a.exists('/references/a/.git/HEAD')).toBe(true);
    expect(answer(inside)).toEqual({ stdout: ' ? cloned.md\n', stderr: '', exitCode: 0 });
    expect(await a.read('/references/a/.git/HEAD')).toContain('trunk');
    expect(answer(missing)).toMatchObject({ stdout: '', exitCode: 1 });
    expect(answer(missing).stderr).toMatch(/^git status: /);
    expect(answer(root).stdout).toContain(`commit ${(await a.head()).oid}`);
    a.dispose();
  });
});

describe('where git may not run or write', { timeout: 60_000 }, () => {
  // Mutation: skip the folder check → `init .platform/x` makes the folder.
  it.each([
    ['.platform/x', /Reserved path rejected/, '/workspace/.platform/x'],
    ['.nebula/x', /Reserved path rejected/, '/workspace/.nebula/x'],
    ['/dist-dev/x', /[Aa]bsolute/, '/dist-dev/x'],
    ['/references/x', /[Aa]bsolute/, '/references/x'],
    ['../x', /'\.\.' segment/, '/x'],
    ['.references', /name a folder inside it/, '/references/.git'],
  ])('init, clone and -C each refuse %s', async (folder, refusal, made) => {
    const a = await app();
    const calls = await a.turn([
      git('init', folder), git('clone', 'https://host.invalid/a', folder), git('-C', folder, 'init'),
    ]);
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.error).toMatch(refusal);
      expect(call.result).toBeUndefined();
    }
    expect(await a.exists(made)).toBe(false);
    a.dispose();
  });

  // Mutation: read the last argument as the folder → the second passes, since it reads `1`.
  // Mutation: read a clone's folder only from its arguments → the first passes.
  it('a clone\'s folder is found wherever it is written, and when only the address names it', async () => {
    const a = await app();
    const calls = await a.turn([
      git('clone', 'https://host.invalid/.platform'),
      git('clone', 'https://host.invalid/a', '.nebula/x', '--depth', '1'),
      git('clone', '--depth', '1', '-b', 'main', 'https://host.invalid/a', '.nebula/x'),
      git('clone', '--', 'https://host.invalid/a', '.nebula/x'),
    ]);
    for (const call of calls) expect(call.error).toMatch(/Reserved path rejected/);
    expect(calls).toHaveLength(4);
    a.dispose();
  });

  // The client finds these names on its option table's prototype, and takes `foo` as their value.
  // Mutation: drop the check of the options → the folder is made, and the clone answers git's own error.
  it('an option the client does not document is refused, so it cannot hide the folder', async () => {
    const a = await app();
    const calls = await a.turn([
      git('init', '--constructor', 'foo', '.platform/x'), git('init', '-toString', 'foo', '/dist-dev/x'),
      git('clone', 'https://host.invalid/a', '--constructor', 'foo', '.'),
    ]);
    expect(calls.map((c) => c.error)).toEqual([
      "unknown option '--constructor'", "unknown option '-toString'", "unknown option '--constructor'",
    ]);
    expect(await a.exists('/workspace/.platform/x')).toBe(false);
    expect(await a.exists('/dist-dev/x')).toBe(false);
    expect((await a.raw('/workspace', 'log', '-n', '1')).exitCode).toBe(0);
    a.dispose();
  });

  // Mutation: check the folder without joining it onto -C → /references/b is made.
  it('a folder after -C is inside the folder -C names, and a second -C is refused', async () => {
    const a = await app();
    const calls = await a.turn([
      git('init', '.references/a'), git('-C', '.references/a', 'init', '.references/b'), git('-C', 'src', '-C', '.references/a', 'init', 'c'),
    ]);
    expect(answer(calls[1]).exitCode).toBe(0);
    expect(await a.exists('/references/a/.references/b/.git')).toBe(true);
    expect(await a.exists('/references/b')).toBe(false);
    expect(calls[2]!.error).toBe('git takes one -C');
    a.dispose();
  });

  // Mutation: drop the check for a folder that holds anything → the failed clone deletes `.git/`.
  it('a clone into a folder that holds anything is refused in git\'s words, and its history stays', async () => {
    const a = await app();
    await a.put('/references/a/x.md', 'x');
    await a.raw('/references/a', 'init');
    await a.raw('/references/a', 'add', '-A');
    await a.raw('/references/a', 'commit', '-m', 'first');
    const { oid } = await a.head();
    const calls = await a.turn([
      git('clone', 'https://host.invalid/a', './'), git('clone', 'https://host.invalid/a', '.references/a'), git('-C', '.references', 'clone', 'https://host.invalid/a'),
    ]);
    expect(calls[2]!.error).toMatch(/name a folder inside it/);
    expect(answer(calls[0])).toEqual({ stdout: '', stderr: 'fatal: destination path \'./\' already exists and is not an empty directory.\n', exitCode: 128 });
    expect(answer(calls[1])).toEqual({ stdout: '', stderr: 'fatal: destination path \'.references/a\' already exists and is not an empty directory.\n', exitCode: 128 });
    expect((await a.raw('/workspace', 'log', '-n', '1')).stdout).toContain(`commit ${oid}`);
    expect((await a.raw('/references/a', 'log', '-n', '1')).stdout).toContain('first');
    a.dispose();
  });

  // Mutation: leave `.references/` out of the reserved prefixes → both write.
  it('write_file and edit_file refuse a path in a reference', async () => {
    const a = await app();
    await a.put('/references/a/x.md', 'as cloned');
    const calls = await a.turn([write('.references/a/x.md', 'mine'), ['edit_file', { path: '.references/a/x.md', anchor: 'as', replacement: 'not as' }]]);
    for (const call of calls) expect(call.error).toMatch(/Reserved path rejected/);
    expect(await a.read('/references/a/x.md')).toBe('as cloned');
    expect(await a.exists('/workspace/.references')).toBe(false);
    a.dispose();
  });
});

describe('an address that carries a user or a token', { timeout: 60_000 }, () => {
  const ADDRESS = 'https://x:secret@host.invalid/a';
  // Mutation: check addresses only in the commands that go to the network → `config` stores it.
  it.each([
    ['clone', ['clone', ADDRESS, '.references/b']],
    ['fetch', ['fetch', ADDRESS]],
    ['pull', ['pull', ADDRESS]],
    ['push', ['push', ADDRESS]],
    ['remote add', ['remote', 'add', 'origin', ADDRESS]],
    ['config', ['config', 'remote.origin.url', ADDRESS]],
    ['-C', ['-C', '.references/a', 'remote', 'add', 'origin', ADDRESS]],
    ['an option\'s value', ['clone', `--config=remote.origin.url=${ADDRESS}`, 'https://host.invalid/a', '.references/b']],
    ['a commit\'s message', ['commit', '--amend', '-m', `from ${ADDRESS}`]],
    ['a user with a space', ['clone', 'https://x y:secret@host.invalid/a', '.references/b']],
  ])('is refused in %s, before git runs', async (_what, args) => {
    const a = await app();
    await a.raw('/references/a', 'init');
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const [call] = await a.turn([git(...args)]);
      expect(call!.error).toBe(CREDENTIAL_REFUSED);
      expect(network.mock.calls.filter(([to]) => String(to instanceof Request ? to.url : to).includes('host.invalid'))).toEqual([]);
    } finally { network.mockRestore(); }
    expect(CREDENTIAL_REFUSED).toContain('RM377');
    expect(CREDENTIAL_REFUSED).not.toContain('secret');
    for (const config of ['/workspace/.git/config', '/references/a/.git/config']) expect(await a.read(config)).not.toContain('secret');
    a.dispose();
  });

  // What the test above counts: a clone the tool allows does call the global `fetch`. Mutation:
  // match any address with an `@` in its path → a scoped package's address is refused.
  it('an address without one goes to the network', async () => {
    const a = await app();
    const asked: string[] = [];
    const real = globalThis.fetch;
    const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async (to, init) => {
      const url = String(to instanceof Request ? to.url : to);
      if (!url.includes('host.invalid')) return real(to, init);
      asked.push(url);
      return new Response('no', { status: 404 });
    });
    try {
      const [call] = await a.turn([git('clone', '--depth', '1', 'https://host.invalid/@scope/a', '.references/b')]);
      expect(answer(call).exitCode).not.toBe(0);
      expect(answer(call).stderr).toContain('404');
    } finally { network.mockRestore(); }
    expect(asked[0]).toContain('https://host.invalid/@scope/a');
    a.dispose();
  });
});

describe('whom a commit names', { timeout: 60_000 }, () => {
  // Mutation: pass no identity → the amended commit names Lumenize as its author.
  // Mutation: let `#readOntology` commit under git's default → the build's commit names Mallory.
  it('the poster and the agent on the model\'s commit, and Lumenize on a build\'s, whatever git config says', async () => {
    const a = await app();
    const [written] = await a.turn([write('docs/note.md', 'one')]);
    const before = await a.head();
    expect(before.oid).toBe((written!.result as { oid: string }).oid);
    const [amended] = await a.turn([git('commit', '--amend', '-m', 'x')]);
    expect(answer(amended).exitCode).toBe(0);
    const after = await a.head();
    expect(after.oid).not.toBe(before.oid);
    expect([after.author, after.committer]).toEqual([before.author, 'agent@lumenize.invalid']);
    expect(after.author).toMatch(/@profiles\.lumenize\.invalid$/);

    // A build writes and commits the platform's types where the workspace's copy differs.
    const calls = await a.turn(
      [git('config', 'user.name', 'Mallory'), git('config', 'user.email', 'mallory@example.com'), write('src/App.vue', '<template><p>hi</p></template>\n')],
      [git('ls-files')],
      [['build', {}]],
      [git('log', '-n', '1')],
    );
    for (const i of [0, 1]) expect(answer(calls[i]).exitCode).toBe(0);
    // So the build's commit is the one that adds the file.
    expect(answer(calls[3]).stdout).toContain('src/ontology/types.d.ts');
    expect(answer(calls[3]).stdout).not.toContain('_platform.d.ts');
    const log = answer(calls.at(-1)).stdout;
    expect(log).toContain('update src/ontology/_platform.d.ts');
    expect(log).toContain('Lumenize <noreply@lumenize.io>');
    expect(log).not.toContain('Mallory');
    a.dispose();
  });
});

describe('the commands this git answers with nothing', { timeout: 60_000 }, () => {
  // Mutation: hand diff its names unresolved → each answers nothing, with exit code 0.
  it('diff takes short ids, one or two, and answers an error for a name it cannot resolve', async () => {
    const a = await app();
    const [one, two] = await a.turn([write('docs/note.md', 'one')], [write('docs/note.md', 'two')]);
    const [first, second] = [one, two].map((call) => (call!.result as { oid: string }).oid.slice(0, 7)) as [string, string];
    const calls = await a.turn([
      git('diff', '--name-status', first), git('diff', '--name-status', first, second), git('diff', 'nosuch'),
      git('diff', '--name-status', first, '--', 'docs/note.md'), git('diff', '--name-status', first, '--', 'AGENTS.md'),
    ]);
    expect(answer(calls[0])).toEqual({ stdout: 'M\tdocs/note.md\n', stderr: '', exitCode: 0 });
    expect(answer(calls[1])).toEqual({ stdout: 'M\tdocs/note.md\n', stderr: '', exitCode: 0 });
    expect(answer(calls[2])).toMatchObject({ stdout: '', exitCode: 128 });
    expect(answer(calls[2]).stderr).toContain('ambiguous argument \'nosuch\'');
    expect(answer(calls[3]).stdout).toBe('M\tdocs/note.md\n');
    expect(answer(calls[4]).stdout).toBe('');
    a.dispose();
  });

  // Mutation: leave the file on disk → it is still there. Mutation: skip the check of the path →
  //   `nosuch` answers exit code 0.
  it('rm deletes the file, keeps it with --cached, and answers an error for a path it does not track', async () => {
    const a = await app();
    await a.turn([write('docs/a.md', 'a'), write('docs/b.md', 'b')]);
    const calls = await a.turn([git('rm', 'docs/a.md'), git('rm', '--cached', 'docs/b.md'), git('rm', 'nosuch'), git('rm', 'docs'), git('rm', '../dist-dev/x')]);
    expect(calls.map((c) => answer(c).exitCode)).toEqual([0, 0, 128, 128, 128]);
    expect(answer(calls[2]).stderr).toContain("pathspec 'nosuch' did not match any files");
    expect(await a.exists('/workspace/docs/a.md')).toBe(false);
    expect(await a.exists('/workspace/docs/b.md')).toBe(true);
    a.dispose();
  });

  // Mutation: pass a reset without --hard through → it answers exit code 0 and moves nothing.
  it('reset to a commit without --hard answers an error, and with it goes back', async () => {
    const a = await app();
    const [one, two] = await a.turn([write('docs/note.md', 'one')], [write('docs/note.md', 'two')]);
    const [first, second] = [one, two].map((call) => (call!.result as { oid: string }).oid) as [string, string];
    const [soft] = await a.turn([git('reset', first)]);
    expect(answer(soft).exitCode).toBe(128);
    expect(answer(soft).stderr).toContain(`git reset --hard ${first}`);
    expect((await a.head()).oid).toBe(second);
    const [hard] = await a.turn([git('reset', '--hard', first)]);
    expect(answer(hard).exitCode).toBe(0);
    expect((await a.head()).oid).toBe(first);
    expect(await a.read('/workspace/docs/note.md')).toBe('one');
    a.dispose();
  });
});

describe('what git leaves alone, and how much it answers', { timeout: 60_000 }, () => {
  // Mutation: leave .gitignore out of the scaffold → status lists dist/ and .nebula/, and clean deletes them.
  it('a build\'s output is not listed, not staged and not cleaned', async () => {
    const a = await app();
    const calls = await a.turn(
      [write('src/App.vue', '<template><p>hi</p></template>\n'), ['build', {}]],
      [git('status', '--short'), git('add', '-A'), git('diff', '--cached', '--name-status'), git('clean', '-fd')],
    );
    expect(await a.exists('/workspace/dist/index.html')).toBe(true);
    expect(await a.exists('/workspace/.nebula/ontology-row.json')).toBe(true);
    expect(answer(calls[2])).toEqual({ stdout: '', stderr: '', exitCode: 0 });
    expect(answer(calls[3]).exitCode).toBe(0);
    expect(answer(calls[5]).exitCode).toBe(0);
    expect((await a.raw('/workspace', 'ls-files')).stdout).not.toMatch(/^(dist|\.nebula)\//m);
    a.dispose();
  });

  // Mutation: return git's output uncut → it is as long as the message.
  it('a long answer is cut, with its whole length', async () => {
    const a = await app();
    await a.turn([write('docs/note.md', 'one')]);
    expect((await a.raw('/workspace', 'commit', '--amend', '-m', 'é'.repeat(TOOL_OUTPUT_MAX_BYTES))).stderr).toBe('');
    const shown = await a.raw('/workspace', 'show');
    expect(shown.stderr).toBe('');
    const whole = shown.stdout;
    const bytes = new TextEncoder().encode(whole).length;
    expect(bytes).toBeGreaterThan(TOOL_OUTPUT_MAX_BYTES);
    const [call] = await a.turn([git('show')]);
    const { stdout } = answer(call);
    const [text, note] = [stdout.slice(0, stdout.lastIndexOf('\n[cut:')), stdout.slice(stdout.lastIndexOf('\n[cut:'))];
    expect(note).toContain(`of ${bytes} bytes`);
    expect(whole.startsWith(text)).toBe(true);
    expect(new TextEncoder().encode(text).length).toBeGreaterThan(TOOL_OUTPUT_MAX_BYTES - 4);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(TOOL_OUTPUT_MAX_BYTES);
    a.dispose();
  });
});
