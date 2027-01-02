/**
 * The tools of Studio's agent, what they answer the model and what it is told of the app, on a real Galaxy:
 * its Workspace and its git, the real check of a tool's arguments, and the turn a post starts. The
 * model is scripted, since the real one can't be made to try a path it may not write, and the build is
 * faked, since this lane has no container. What a turn does around its tools is
 * `baseline/agent-turn-parts.test.ts`'s, and the call to the model is `model-call.test.ts`'s.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { asCaller } from './as-caller';
import type { GalaxyLoopProbe, RanTurn } from './index';
import type { ScriptedReply } from '../baseline/scripted-reply';
import type { BuildFaults } from '../fake-build';
import { scaffoldVersionWith } from '../fake-build';
import { Galaxy } from '../../../src/galaxy';
import { HISTORY_HEADER } from '../../../src/codegen-loop';
import { EMPTY_MESSAGE, GALAXY_LAYER_PREFACE, STUDIO_TOOLS, UNIVERSE_RESERVED_MESSAGE } from '../../../src/studio-agent';
import { PLATFORM_FILES } from '../../../src/platform-embed';

const GOOD_APP = `<template><h1>Todos</h1></template>\n`;
const VALID_ONTOLOGY = `interface Todo { title: string; done: boolean; }`;
const SEEDED = '<AppChat v-model:chat="chatId" />';

/** A Galaxy of its own, called in-process as its admin (`as-caller.ts`). */
function aGalaxy() {
  const scope = `u${crypto.randomUUID().slice(0, 8)}.app`;
  const within = <T>(fn: (galaxy: GalaxyLoopProbe) => T | Promise<T>): Promise<T> => (runInDurableObject as any)(
    (env as any).GALAXY.getByName(scope), (galaxy: GalaxyLoopProbe) => asCaller(scope, () => fn(galaxy), galaxy as never, 'GALAXY'),
  );
  const file = (path: string): Promise<string | null> => within((galaxy) => galaxy.readSource(path).catch(() => null));
  return {
    scope, within, file,
    /** Run a turn whose model makes these calls, a round for each list, and then ends it. */
    turn: (...rounds: ScriptedReply[]): Promise<RanTurn> => within((galaxy) => galaxy.runTurnForTest('Go on.', rounds)),
    faults: (faults: BuildFaults): Promise<void> => within((galaxy) => galaxy.setBuildFaultsForTest(faults)),
  };
}

type Call = [name: string, args: object, id?: string];
const round = (...calls: Call[]): ScriptedReply => ({
  choices: [{ message: { content: '', tool_calls: calls.map(([name, args, id]) => ({ ...(id ? { id } : {}), function: { name, arguments: JSON.stringify(args) } })) } }],
});
const says = (content: string): ScriptedReply => ({ choices: [{ message: { content } }] });
const DONE = round(['mark_complete', { message: 'Done.' }]);
/** What the model read as the result of the call with this id. */
const readBy = ({ sent }: RanTurn, id: string): string =>
  (sent.at(-1)!.messages as Array<{ role: string; tool_call_id?: string; content: string }>).find((m) => m.role === 'tool' && m.tool_call_id === id)!.content;
/** What the model was told in a message of its own after the results of request `n`. */
const toldBefore = ({ sent }: RanTurn, n: number): string => {
  const messages = sent[n]!.messages;
  return messages.slice(messages.map(({ role }) => role).lastIndexOf('assistant')).filter(({ role }) => role === 'user').map(({ content }) => content).join('\n');
};

describe('the path a tool is given', () => {
  // Each is refused before the write. MUTATION: drop `{ write: true }` from `edit_file`'s own check, so
  // that it reads first → `.platform/AGENTS.md` is "no such file" in place of reserved.
  it.each(['write_file', 'edit_file'])('%s refuses one that is reserved or outside the app, and nothing is written', async (tool) => {
    const { turn, file } = aGalaxy();
    const refused: Array<[path: string, why: RegExp]> = [
      ...['.platform/AGENTS.md', '.universe/AGENTS.md', '.nebula/ontology-row.json', '.git/config', '.env', '.gitignore']
        .map((path): [string, RegExp] => [path, /^Reserved path rejected for write/]),
      ['../escape', /'\.\.' segment/], ['/abs/path', /Absolute/],
    ];
    const args = (path: string) => (tool === 'write_file' ? { path, content: 'planted' } : { path, anchor: 'a', replacement: 'planted' });
    const { calls, summary } = await turn(round(...refused.map(([path]): Call => [tool, args(path)])), DONE);
    expect(calls.slice(0, -1).map(({ error }) => error)).toEqual(refused.map(([, why]) => expect.stringMatching(why)));
    expect(summary).toMatchObject({ stop: 'complete', appliedPaths: [] });
    // git's own `.git/config` is there and reads back, so what is asked is that none holds the text.
    for (const [path] of refused.slice(0, 6)) expect((await file(path)) ?? '', path).not.toContain('planted');
  });

  it('may be any other in the app, spelled with `./` or without', async () => {
    const { turn, file } = aGalaxy();
    const { calls, summary } = await turn(round(
      ['write_file', { path: '.agents/skills/x/SKILL.md', content: '---\nname: x\n---\n' }],
      ['write_file', { path: './src/App.vue', content: GOOD_APP }],
      ['edit_file', { path: './.agents/skills/x/SKILL.md', anchor: 'name: x', replacement: 'name: y' }],
    ), DONE);
    expect(calls.map(({ error }) => error)).toEqual([undefined, undefined, undefined, undefined]);
    expect(summary.appliedPaths).toEqual(['.agents/skills/x/SKILL.md', 'src/App.vue']);
    expect(await file('.agents/skills/x/SKILL.md')).toBe('---\nname: y\n---\n');
    expect(await file('src/App.vue')).toBe(GOOD_APP);
  });

  // MUTATION: read `.platform/` from the Workspace → there is no such file.
  it('is read from the platform\'s own pages under `.platform/`, and from the app\'s files otherwise', async () => {
    const { turn } = aGalaxy();
    const page = PLATFORM_FILES['.platform/docs/resources.md']!;
    const ran = await turn(round(
      ['read_file', { path: '.platform/docs/resources.md' }, 'page'], ['read_file', { path: 'src/App.vue' }, 'app'],
      ['read_file', { path: '.universe/AGENTS.md' }], ['read_file', { path: '.platform/docs/nope.md' }], ['read_file', { path: 'src/nope.vue' }],
    ), says('Looked around.'));
    expect(JSON.parse(readBy(ran, 'page'))).toEqual({ path: '.platform/docs/resources.md', content: page });
    expect(JSON.parse(readBy(ran, 'app')).content).toContain(SEEDED);
    // The record holds the page's size in bytes and the id of its content, never the content.
    expect(ran.calls[0]!.result).toEqual({ path: '.platform/docs/resources.md', bytes: new TextEncoder().encode(page).length, oid: expect.any(String) });
    expect(ran.calls.slice(2).map(({ error }) => error)).toEqual([
      UNIVERSE_RESERVED_MESSAGE, 'no such platform file: .platform/docs/nope.md', 'no such file: src/nope.vue',
    ]);
    expect([ran.reply, ran.summary.stop]).toEqual(['Looked around.', 'no-tool-calls']);
  });
});

describe('a call made again in its turn', () => {
  // Asking again for the same thing is no loop where the answer may differ, as after a failed run in a
  // persona's tab. MUTATION: let one of these tools not repeat, or let `write_file`.
  it('does not end the turn where its tool only reads, builds or runs', async () => {
    expect(STUDIO_TOOLS.filter(({ mayRepeat }) => mayRepeat).map(({ definition }) => definition.function.name).sort()).toEqual([
      'build', 'git', 'grep', 'list_files', 'query_resources', 'read_attachment', 'read_file', 'read_resource', 'run_in_tab',
    ]);
    const again: Call = ['read_file', { path: 'src/App.vue' }];
    const { calls, summary } = await aGalaxy().turn(round(again), round(again), DONE);
    expect(calls.map(({ name, error }) => [name, error])).toEqual([['read_file', undefined], ['read_file', undefined], ['mark_complete', undefined]]);
    expect(summary.stop).toBe('complete');
  });
});

describe('edit_file', () => {
  // MUTATION: edit the first match without counting them → the second call writes.
  it('replaces the one place its anchor matches, and writes nothing where that is none or several', async () => {
    const { turn, file } = aGalaxy();
    const seed = (await file('src/App.vue'))!;
    expect([seed.split('max-w-5xl').length - 1, seed.split('chatId').length - 1 > 1], 'one anchor matches once, the other more').toEqual([1, true]);
    const { calls, summary } = await turn(round(
      ['edit_file', { path: 'src/App.vue', anchor: 'zzz-absent', replacement: 'x' }], ['edit_file', { path: 'src/App.vue', anchor: 'chatId', replacement: 'x' }],
      ['edit_file', { path: 'src/App.vue', anchor: '', replacement: 'x' }], ['edit_file', { path: 'src/nope.vue', anchor: 'a', replacement: 'b' }],
      ['edit_file', { path: 'src/App.vue', anchor: 'max-w-5xl', replacement: 'max-w-2xl $&' }],
    ), DONE);
    expect(calls.slice(0, 4).map(({ error }) => error)).toEqual([
      expect.stringMatching(/anchor not found in src\/App\.vue — nothing written/), expect.stringMatching(/anchor matches \d+ times in src\/App\.vue — nothing written/),
      expect.stringMatching(/empty anchor matches everywhere/), 'no such file: src/nope.vue',
    ]);
    expect(calls[4]!.result).toEqual({ edited: 'src/App.vue', oid: expect.any(String) });
    expect(summary.appliedPaths).toEqual(['src/App.vue']);
    expect(await file('src/App.vue')).toBe(seed.split('max-w-5xl').join('max-w-2xl $&'));
  });
});

describe('a call whose arguments do not fit its tool', () => {
  // The check ignores a key it does not know, so without a refusal by name `{ publish: true }` would build
  // without the preview the model asked for. MUTATIONS: drop the check of unknown keys, or the check of
  // types → a build runs.
  it('is refused before the tool runs, with the key or the type that is wrong', async () => {
    const built = vi.spyOn(Galaxy.prototype, 'buildForTurn');
    try {
      const { turn, file } = aGalaxy();
      const { calls } = await turn(round(['build', { publish: true }], ['build', { preview: 'yes' }], ['write_file', { path: 123, content: 'x' }]), DONE);
      expect(calls.slice(0, 3).map(({ error }) => error)).toEqual([
        "unknown key on build args: 'publish'", expect.stringMatching(/^invalid build args — \$input\.preview: expected/),
        expect.stringMatching(/^invalid write_file args — \$input\.path: expected/),
      ]);
      expect(built).not.toHaveBeenCalled();
      expect(await file('src/App.vue')).toContain(SEEDED);
    } finally {
      built.mockRestore();
    }
  });

  // MUTATIONS: end the turn on a refused `mark_complete`; accept a blank message.
  it('does not end the turn, so `mark_complete` with a stray key or no words is tried again', async () => {
    const { turn } = aGalaxy();
    const { calls, sent, reply } = await turn(
      round(['mark_complete', { reason: 'done' }]), round(['mark_complete', { message: '  ' }]),
      { choices: [{ message: { ...round(['mark_complete', { message: 'Built the wishlist.' }]).choices[0]!.message, content: 'beside the call' } }] },
    );
    expect(calls.map(({ error }) => error)).toEqual([expect.stringMatching(/^invalid mark_complete args — \$input\.message/), EMPTY_MESSAGE, undefined]);
    expect(sent).toHaveLength(3);
    expect(reply, 'the message is the reply, whatever stands beside the call').toBe('Built the wishlist.');
  });
});

describe('build', () => {
  // MUTATION: leave `preview` out of what the tool hands on → it is called with nothing.
  it('is handed the model\'s own word on the preview, and its report is what the model reads', async () => {
    const built = vi.spyOn(Galaxy.prototype, 'buildForTurn');
    try {
      const ran = await aGalaxy().turn(round(['build', { preview: true }, 'b1']), DONE);
      expect(built.mock.calls).toEqual([[{ preview: true }, { chat: expect.any(String), call: expect.any(String) }]]);
      expect(ran.calls[0]!.result).toMatchObject({ container: { ran: true, ok: true }, preview: { refreshed: true, why: 'clean build, landed' } });
      expect(JSON.parse(readBy(ran, 'b1'))).toEqual(ran.calls[0]!.result);
      expect(toldBefore(ran, 1), 'a clean build leaves nothing to fix').toBe('');
    } finally {
      built.mockRestore();
    }
  });

  // MUTATIONS: leave the findings out of what the model is told; leave out the files; make the next call
  // at the usual temperature.
  it('that found problems has the model told of them, and of the files it wrote, for its next call', async () => {
    const { turn, faults } = aGalaxy();
    const FINDING = "src/App.vue(3,7): error TS2339: Property 'frobnicate' does not exist on type 'Client'.";
    await faults({ findings: [FINDING] });
    const ran = await turn(round(['write_file', { path: 'src/App.vue', content: GOOD_APP }], ['build', {}]), DONE);
    const told = toldBefore(ran, 1);
    expect(told).toContain('The build reported problems');
    expect(told).toContain(FINDING);
    expect(told).toContain('Files written this turn: src/App.vue');
    expect(told).toContain('Fix and call build again.');
    expect(ran.sent.map(({ temperature }) => temperature)).toEqual([0.7, 0.2]);
    expect(ran.summary.build).toMatchObject({ findings: [FINDING] });
  });

  // MUTATION: drop the ontology step from the steps whose last lines are told.
  it('whose types do not compile has the model told what the compiler said', async () => {
    const { turn } = aGalaxy();
    const ran = await turn(round(['write_file', { path: 'src/ontology/types.d.ts', content: 'interface _Bad { title: string }' }], ['build', {}]), DONE);
    expect(toldBefore(ran, 1)).toMatch(/ontology step failed:\n```\n[^`]*"_Bad"/);
  });

  // The code can't fix a box that does not run, so it is not told to. MUTATIONS: tell it what a failed step
  // is told; go on after the second.
  it('whose box does not run has the model told to build no more, and a second one ends the turn', async () => {
    const { turn, within } = aGalaxy();
    await within((galaxy) => { galaxy.failBoxForTest('the build job was killed, exit 137'); });
    const ran = await turn(round(['build', {}]), round(['build', { preview: true }], ['write_file', { path: 'src/App.vue', content: GOOD_APP }]));
    const why = 'the build job did not run';
    expect(ran.calls[0]!.result).toEqual({
      container: { ran: true, ok: false, tail: 'the build job was killed, exit 137' }, ontology: { ran: false, why },
      typeCheck: { ran: false, checked: [], findings: [] }, sourceCheck: { ran: false, why }, bundle: { ran: false, why }, preview: { refreshed: false, why },
    });
    const told = toldBefore(ran, 1);
    expect(told).toContain('The build box did not run');
    expect(told).toContain('exit 137');
    expect(told).toMatch(/Do not call build again this turn/);
    expect(told).not.toContain('Fix and call build again');
    expect(ran.summary).toMatchObject({ stop: 'build-unavailable', detail: 'the container step failed twice in one turn', appliedPaths: [] });
  });

  // A landing stores `.dev`'s row, which the Galaxy then sends to `.dev` alone. MUTATION: land the row from
  // `write_file` → it is there before the build.
  it('is the only call that lands the app\'s types', async () => {
    const { turn, file, within } = aGalaxy();
    const landed = () => within((galaxy) => (galaxy as any).ctx.storage.kv.get('galaxy:devOntologyRow')?.version ?? null);
    const wrote = await turn(round(['write_file', { path: 'src/ontology/types.d.ts', content: VALID_ONTOLOGY }]), DONE);
    expect([wrote.summary.build, await file('src/ontology/types.d.ts'), await landed()]).toEqual([undefined, VALID_ONTOLOGY, null]);
    const built = await turn(round(['build', {}]), DONE);
    expect(built.calls[0]!.result).toMatchObject({ ontology: { ran: true, ok: true } });
    expect(await landed()).toBe(await scaffoldVersionWith(VALID_ONTOLOGY));
  });
});

describe('what the model is told of the app', () => {
  const said = (ran: RanTurn, role: string): string => ran.sent[0]!.messages.find((message) => message.role === role)!.content as string;

  // The parts stand in the order of how seldom each changes, since the provider keeps a prompt's start and
  // bills it less. MUTATION: put the ontology in the system message.
  it('is Studio\'s rules, the platform\'s and the app\'s own, and then its types and its first page', async () => {
    const ran = await aGalaxy().turn(says('Hi.'));
    const system = said(ran, 'system');
    const at = ['You are Studio', 'Resources are the only place user data lives', '(.platform/skills/define-ontology/SKILL.md)', '# Guidance for this app']
      .map((words) => system.indexOf(words));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(system).not.toContain('interface Item');
    expect(system, 'there is no chat before the first post').not.toContain(HISTORY_HEADER);
    const user = said(ran, 'user');
    const then = ['interface Item', SEEDED, ': Go on.'].map((words) => user.indexOf(words));
    expect(then).not.toContain(-1);
    expect(then).toEqual([...then].sort((a, b) => a - b));
  });

  // MUTATION: leave the app's own `AGENTS.md` out.
  it('has the app\'s `AGENTS.md` as it stands, and is whole without one', async () => {
    const { turn, file, within } = aGalaxy();
    const LINE = '- Never show the draw to anyone but the organizer.';
    const text = (await file('AGENTS.md'))!;
    await within((galaxy) => galaxy.writeSource('AGENTS.md', `${text}${LINE}\n`));
    const withOne = said(await turn(says('Ok.')), 'system');
    expect(withOne).toContain(`${GALAXY_LAYER_PREFACE}\n\n${text}${LINE}`);
    await within((galaxy) => galaxy.removeFileForTest('AGENTS.md'));
    const without = await turn(says('Still fine.'));
    expect(said(without, 'system')).not.toContain(GALAXY_LAYER_PREFACE);
    expect(said(without, 'system'), 'the first turn\'s post came before this one').toContain(HISTORY_HEADER);
    expect(said(without, 'system')).toContain('Resources are the only place user data lives');
    expect(without.reply).toBe('Still fine.');
  });

  // Workers AI keeps the start of a prompt where it last ran, and this header sends the next call there.
  // MUTATION: key it by anything but the Galaxy.
  it('is sent where the model ran for this Galaxy before', async () => {
    const { within, scope } = aGalaxy();
    expect(await within((galaxy) => galaxy.realLanesForTest().headers)).toEqual({ 'x-session-affinity': `${scope}:main` });
  });
});
