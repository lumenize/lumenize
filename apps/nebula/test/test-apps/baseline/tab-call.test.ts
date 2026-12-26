/**
 * A turn waits for a tab's answer without holding the Galaxy awake: the run that asks ends, and the
 * answer, stored on the round, starts the next run.
 *
 * Two people share one chat, as in `run-in-tab.test.ts`: the app's owner, Jennifer, and a
 * collaborator, Austen, each with Studio open. Every test drives real clients, real posts and
 * the real commit hook, with only the model scripted, and each Studio answers a run with a handler
 * the test holds, which is what lets a test act while a call is out. The real model cannot be made
 * to call `run_in_tab` on cue, so these run here; `cast-from-a-tab` runs the scene with the real
 * model, a real browser and real frames.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { postsOf } from '@lumenize/resources';
import type { Galaxy } from '@lumenize/nebula';
import type { RunAnswer } from '@lumenize/resources/frontend';
import type { StoredRound } from '../../../src/model-reply';
import { universeAdminClient, createSubject, createInvitedClient, addressOfClient, turnSummaryOf, replyTo, agentPostSaying, turnRoundsOf } from '../../test-helpers';
import { evict } from './scripted-app';
import { call } from './scripted-reply';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';
import type { TurnRecord } from '../../../src/agent-turn';

const V = CHAT_MESSAGE_ONTOLOGY_VERSION;
const uniqueScope = () => `tc-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = postsOf(MESSAGES_NODE_ID);
const DEADLINE = 'This ran past the time I am allowed, so I stopped. What I saved is kept: ask again and I will carry on from it.';

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());
const lineAt = (namespace: string, message: string, match: (d: Record<string, unknown>) => boolean = () => true) =>
  entries.findIndex((e) => e.namespace === namespace && e.message === message && match(e.data ?? {}));

/** An answer a test lets go of when it chooses. */
function held<T>(value: () => T | Promise<T>): { answer: () => Promise<T>; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  return { answer: async () => { await gate; return value(); }, release };
}

/** Jennifer, who owns the app, and Austen, a collaborator with `write` at the `messages` node. */
async function cast(scope: string) {
  const jennifer = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, `owner-${crypto.randomUUID().slice(0, 8)}@example.com`, V,
  );
  const austenEmail = `member-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await createSubject(new Browser(), scope, jennifer.accessToken, austenEmail);
  const austen = await createInvitedClient(StudioClientTest, new Browser(), scope, scope, austenEmail, V);
  await jennifer.client.lmz.callAsync('GALAXY', scope,
    jennifer.client.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, austen.payload.sub, 'write'));
  const j = jennifer.client;
  const a = austen.client;
  const ran: Array<[who: string, tab: string, code: string]> = [];
  /** Have `client`'s Studio answer a run as `who`, with `answer` or the value `{ from: who }`. */
  const answers = (client: StudioClientTest, who: string, answer?: () => Promise<RunAnswer>) =>
    client.setRunInTab(async (tab, code) => { ran.push([who, tab, code]); return answer ? answer() : { ok: true, value: { from: who } }; });
  answers(j, 'jennifer');
  answers(a, 'austen');
  const probe = async (remote: (g: any) => unknown): Promise<any> => {
    await vi.waitFor(() => expect(j.connectionState).toBe('connected'), { timeout: 15_000 });
    return j.lmz.callAsync('GALAXY', scope, remote(j.ctn<GalaxyTest>()) as never);
  };
  const thread = j.resources.subscribeCurrent(chatQuery);
  await thread.ready;
  const message = (content: string) => agentPostSaying(j, content);
  const rounds = async (id: string): Promise<Array<{ id: string; round: StoredRound }>> =>
    (await turnRoundsOf(j, id)).map((s) => ({ id: s.resourceId, round: s.value as StoredRound }));
  return {
    j, a, ran, answers, probe, message, rounds,
    seed: (script: unknown[]) => probe((g) => g.seedChatScriptForTest(script)),
    calls: (): Promise<number> => probe((g) => g.modelCallsForTest()),
    turn: (): Promise<TurnRecord | undefined> => probe((g) => g.turnForTest()),
    requests: (): Promise<Array<Array<{ role: string; content?: unknown }>>> => probe((g) => g.takeSeenMessagesForTest()),
    dispose: () => { thread[Symbol.dispose](); j[Symbol.dispose](); a[Symbol.dispose](); },
  };
}

/** Wait until the tab call is out: the Studio tab has been asked to run the code. */
const asked = (c: { ran: unknown[] }, n = 1) => vi.waitFor(() => expect(c.ran.length).toBeGreaterThanOrEqual(n), { timeout: 15_000 });

describe('a turn waits for a tab without holding the Galaxy awake', { timeout: 120_000 }, () => {
  // MUTATION: go on with only the posts the turn had as it asked → Austen's post waits for a turn of its own.
  it('and a post that comes meanwhile joins the turn, whose next request has the answer and the post', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const tab = held<RunAnswer>(() => ({ ok: true, value: 'ran in her tab' }));
    c.answers(c.j, 'jennifer', tab.answer);
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' }), call('mark_complete', { message: 'Ran it, Jennifer. Austen, yours is next.' })]);
    const j1 = await c.j.postUserMessage('Run something in my tab.');
    await asked(c);
    const a1 = await c.a.postUserMessage('And something for me, please.');
    expect(await c.calls()).toBe(1);

    tab.release();
    expect((await replyTo(c.j, a1)).value).toEqual({ content: 'Ran it, Jennifer. Austen, yours is next.', answers: [j1, a1] });
    const [, second] = await c.requests();
    expect(second!.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['{"ok":true,"value":"ran in her tab"}']);
    expect(JSON.stringify(second!.at(-1))).toContain('And something for me, please.');
    expect(await c.calls()).toBe(2);
    c.dispose();
  });

  // MUTATIONS: ask the tab again as the turn is taken up → Jennifer's tab runs the code twice. End the
  // call as the turn is taken up → the model reads an error, and the tab's answer goes nowhere.
  it('and a reset before the tab answers loses nothing: the answer that comes after it is the call\'s result', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    c.answers(c.j, 'jennifer', () => new Promise<RunAnswer>(() => { /* its answer is given by hand below */ }));
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' }), call('mark_complete', { message: 'Done after the reset.' })]);
    const j1 = await c.j.postUserMessage('Run something in my tab.');
    await asked(c);
    const waiting = await vi.waitFor(async () => { const turn = await c.turn(); expect(turn?.waiting).toBeDefined(); return turn!.waiting!; }, { timeout: 15_000 });
    await evict(scope);
    await vi.waitFor(async () => { expect((await c.turn())?.waiting).toEqual(waiting); }, { timeout: 15_000 });
    expect(await c.calls()).toBe(1);

    await c.probe((g) => g.tabAnswersForTest({ call: waiting.id, tab: 'me', code: 'return 1' }, addressOfClient(c.j), { ok: true, value: 'late' }));
    const reply = await replyTo(c.j, j1);
    expect((reply.value as { content: string }).content).toBe('Done after the reset.');
    const [first] = await c.rounds(reply.id);
    expect([first!.round.calls[0]!.result, first!.round.calls[0]!.error]).toEqual([{ ok: true, value: 'late' }, undefined]);
    expect(c.ran).toHaveLength(1);
    expect(await c.calls()).toBe(2);
    c.dispose();
  });

  // MUTATION: store an answer whether or not its call still waits → the repeat adds a snapshot.
  it('and the same answer delivered twice adds one snapshot, and the model is called once', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' }), call('mark_complete', { message: 'Answered once.' })]);
    await c.probe((g) => g.holdModelCallForTest(2));
    await c.j.postUserMessage('Run something in my tab.');
    await vi.waitFor(() => expect(entries.some((e) => e.namespace === 'nebula.GalaxyTest.hold' && e.data?.call === 2)).toBe(true), { timeout: 15_000 });
    const { message } = (await c.turn())!;
    const [round] = await c.rounds(message);

    await c.probe((g) => g.replayTabAnswerForTest());
    expect(lineAt('nebula.Galaxy.runInTab', 'a tab answered a call that no turn waits on')).toBeGreaterThan(-1);
    expect(await c.probe((g) => g.snapshotRowsForTest(round!.id))).toHaveLength(2);
    await c.probe((g) => g.releaseForTest());
    await c.message('Answered once.');
    expect(await c.calls()).toBe(2);
    expect(await c.probe((g) => g.snapshotRowsForTest(round!.id))).toHaveLength(2);
    c.dispose();
  });

  // A tab whose host reports it gone after its call's wait has ended: the Galaxy would ask Jennifer's next
  // tab. MUTATION: ask the next tab before reading whether the turn still waits → the code runs in it.
  it('and an answer that comes once its wait has ended sends the code nowhere', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' }), call('mark_complete', { message: 'All done.' })]);
    await c.j.postUserMessage('Run something in my tab.');
    await c.message('All done.');
    expect(c.ran).toHaveLength(1);

    // It comes from an address ahead of every tab, so that a next one is there to ask.
    await c.probe((g) => g.tabAnswersForTest({ call: 'gone', tab: 'me', code: 'return "late"' }, '', Object.assign(new Error('that tab has gone'), { name: 'ClientDisconnectedError' })));
    expect(lineAt('nebula.Galaxy.runInTab', 'a tab answered a call that no turn waits on', (d) => d.call === 'gone')).toBeGreaterThan(-1);
    expect(lineAt('nebula.Galaxy.runInTab', 'passed over a tab that ran nothing')).toBe(-1);
    // Whatever was sent to her tab has come by now, since this call to the same client goes and comes back.
    await c.j.orgTree.ensureNode(crypto.randomUUID(), MESSAGES_NODE_ID, 'after', 'After');
    expect(c.ran).toHaveLength(1);
    c.dispose();
  });

  // MUTATION: give the warm start and the teardown to the turn rather than the run → run 1 keeps
  // the box through the wait, and its teardown comes after the answer.
  it('run 1 warms and tears down before the tab answers, and run 2 tears down only', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    // The first build of a fresh app lands the scaffold's row, so land it before the turn: the
    // turn's build then sends `.dev` nothing, and no answer starts a run of its own.
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().buildNow({}), { timeoutMs: 60_000 });
    await vi.waitFor(() => expect(lineAt('nebula.Galaxy.install', '.dev answered a landing\'s install')).toBeGreaterThan(-1), { timeout: 20_000 });
    entries.length = 0;
    const tab = held<RunAnswer>(() => ({ ok: true, value: 'ran' }));
    c.answers(c.j, 'jennifer', tab.answer);
    await c.seed([
      call('write_file', { path: 'src/hello.txt', content: 'hello' }),
      call('run_in_tab', { tab: 'me', code: 'return 1' }),
      call('build', {}),
      call('mark_complete', { message: 'Wrote, ran and built.' }),
    ]);
    await c.j.postUserMessage('Write, run, build.');
    await asked(c);
    const warms = () => entries.filter((e) => e.namespace === 'nebula.Galaxy.warm' && e.data?.instanceName === scope);
    await vi.waitFor(() => expect(warms()).toHaveLength(1));
    const run1 = warms()[0]!.data!.run as string;
    await vi.waitFor(() => expect(lineAt('nebula.Galaxy.teardown', 'build container destroyed', (d) => d.run === run1)).toBeGreaterThan(-1));
    tab.release();

    await c.message('Wrote, ran and built.');
    const answered = lineAt('nebula.Galaxy.runInTab', 'a tab answered');
    expect(answered).toBeGreaterThan(lineAt('nebula.Galaxy.teardown', 'build container destroyed', (d) => d.run === run1));
    const runs = new Set(entries.filter((e) => e.namespace === 'nebula.Galaxy.teardown' && e.data?.instanceName === scope && e.data?.run !== undefined)
      .map((e) => e.data!.run as string));
    const [run2, ...others] = [...runs].filter((r) => r !== run1);
    expect(others).toEqual([]);
    expect(run2).toBeDefined();
    expect(warms().map((e) => e.data!.run)).toEqual([run1]);
    c.dispose();
  });

  // `git` asks for the box once its command has answered, so it is the tool that can ask too late.
  // MUTATION: leave `#run` as it is when a run ends → the late answer starts a box that nothing destroys.
  it('a git command that answers after its run ended starts no build box', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const warms = () => entries.filter((e) => e.namespace === 'nebula.Galaxy.warm' && e.data?.instanceName === scope);
    const stage = call('git', { args: ['add', '-A'] });
    // The control: such a command starts it while its run is at work.
    await c.seed([stage, call('mark_complete', { message: 'Staged.' })]);
    await c.j.postUserMessage('Stage it.');
    await c.message('Staged.');
    expect(warms()).toHaveLength(1);

    await c.probe((g) => g.setGenerationDeadlineForTest(1_000));
    await c.probe((g) => g.slowGitForTest(2_500));
    await c.seed([stage, call('mark_complete', { message: 'never sent' })]);
    await c.j.postUserMessage('Stage it again.');
    await c.message(DEADLINE);
    expect(lineAt('nebula.GalaxyTest.git', 'git answered'), 'the run is over before git answers').toBe(-1);
    await vi.waitFor(() => expect(lineAt('nebula.GalaxyTest.git', 'git answered')).toBeGreaterThan(-1), { timeout: 10_000 });
    // One more turn, so that whatever followed git's answer has been logged.
    await c.probe((g) => g.slowGitForTest(0));
    await c.seed([call('mark_complete', { message: 'All quiet.' })]);
    await c.j.postUserMessage('Anything else?');
    await c.message('All quiet.');
    expect(warms(), 'the late answer started a build box').toHaveLength(1);
    c.dispose();
  });

  // MUTATIONS: measure the deadline from the turn's start → the two short runs end in the deadline
  // line; start the answer's run with no deadline → the long second run never ends.
  it('each run has a deadline of its own', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    await c.probe((g) => g.setGenerationDeadlineForTest(3_000));
    await c.seed([
      { __delayMs: 1_800 }, call('run_in_tab', { tab: 'me', code: 'return 1' }),
      { __delayMs: 1_800 }, call('mark_complete', { message: 'Two short runs.' }),
    ]);
    await c.j.postUserMessage('Two short runs, please.');
    const short = await c.message('Two short runs.');
    expect((await turnSummaryOf(c.j, short.id))!.stop).toBe('complete');

    await c.seed([
      call('run_in_tab', { tab: 'me', code: 'return 2' }),
      { __delayMs: 4_000 }, call('mark_complete', { message: 'never sent' }),
    ]);
    const post = await c.j.postUserMessage('A short run, then a long one.');
    const long = await c.message(DEADLINE);
    expect((long.value as { answers?: string[] }).answers).toEqual([post]);
    expect((await turnSummaryOf(c.j, long.id))!.stop).toBe('deadline');
    c.dispose();
  });
});
