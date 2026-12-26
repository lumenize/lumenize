/**
 * A turn's `run_in_tab` call leaves the Galaxy by its result handler, and nothing waits for it:
 * the run that sends it ends, and the tab's answer, written on the round, starts the next run.
 *
 * Two people share one chat, as in `run-in-tab.test.ts`: the app's owner, Jennifer, and a
 * collaborator, Austen, each with Studio open. Every test drives real clients, real posts and
 * the real commit hook, with only the model scripted, and each Studio answers a run with a handler
 * the test holds, which is what lets a test act while a call is out. The real model cannot be made
 * to call `run_in_tab` on cue, so these run here; `cast-from-a-tab` runs the scene with the real
 * model, a real browser and real frames.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { postsOf } from '@lumenize/resources';
import type { Galaxy } from '@lumenize/nebula';
import type { RunAnswer } from '@lumenize/resources/frontend';
import { INTERRUPTED_CALL_ERROR } from '../../../src/codegen-loop';
import type { StoredRound } from '../../../src/model-reply';
import { universeAdminClient, createSubject, createInvitedClient, turnSummaryOf, agentPostSaying, turnRoundsOf } from '../../test-helpers';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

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

/** One model round that calls one tool, with `content` beside the call. */
const call = (name: string, args: object, content = '') => ({
  choices: [{ message: { content, reasoning_content: '', tool_calls: [
    { id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } },
  ] } }],
});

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
    row: (): Promise<{ message: string; interrupted: number[] } | undefined> => probe((g) => g.turnRowForTest()),
    dispose: () => { thread[Symbol.dispose](); j[Symbol.dispose](); a[Symbol.dispose](); },
  };
}

/** Wait until the tab call is out: the Studio tab has been asked to run the code. */
const asked = (c: { ran: unknown[] }, n = 1) => vi.waitFor(() => expect(c.ran.length).toBeGreaterThanOrEqual(n), { timeout: 15_000 });

describe('a tab call leaves by its result handler', { timeout: 120_000 }, () => {
  // MUTATION: let the trigger ignore the row → Austen's post starts a turn while the call is out.
  it('a second person\'s post waits while a tab call is out, and a decision takes it up once the first turn commits', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const tab = held<RunAnswer>(() => ({ ok: true, value: 'ran' }));
    c.answers(c.j, 'jennifer', tab.answer);
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' })]);
    const j1 = await c.j.postUserMessage('Run something in my tab.');
    await asked(c);
    const a1 = await c.a.postUserMessage('And something for me, please.');
    await vi.waitFor(() => expect(lineAt('nebula.Galaxy.trigger', 'waiting: a turn\'s row is open', (d) => d.resourceId === a1)).toBeGreaterThan(-1), { timeout: 15_000 });
    expect(await c.calls()).toBe(1);

    await c.seed([
      call('mark_complete', { message: 'Ran it.' }),
      // The closing step sees Austen's post and answers nobody.
      call('mark_complete', { message: 'Ran it, and saw your post, Austen.' }),
      call('take_up', { postId: a1 }),
      call('mark_complete', { message: 'Done for Austen.' }),
    ]);
    tab.release();
    const first = await c.message('Ran it, and saw your post, Austen.');
    expect((first.value as { answers?: string[] }).answers?.[0]).toBe(j1);
    const second = await c.message('Done for Austen.');
    expect((second.value as { answers?: string[] }).answers?.[0]).toBe(a1);
    expect(entries.filter((e) => e.namespace === 'nebula.Galaxy.turn' && e.message === 'decision').map((e) => e.data?.postId)).toEqual([a1]);
    expect(await c.calls()).toBe(5);
    c.dispose();
  });

  // MUTATION: run the cut call again on the wake → Jennifer's tab is asked twice.
  it('a reset before the tab answers: the call holds the interrupted error, and the model is called once for the next round', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    c.answers(c.j, 'jennifer', () => new Promise<RunAnswer>(() => { /* never answers */ }));
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' }), call('mark_complete', { message: 'Done after the reset.' })]);
    await c.probe((g) => g.holdModelCallForTest(2));
    await c.j.postUserMessage('Run something in my tab.');
    await asked(c);
    const { message } = (await c.row())!;
    await (runInDurableObject as any)(env.GALAXY.getByName(scope), (_i: unknown, ctx: DurableObjectState) => { ctx.abort('an eviction, in a test'); })
      .catch(() => { /* the abort rejects the call that made it */ });
    await vi.waitFor(() => expect(entries.some((e) => e.namespace === 'nebula.GalaxyTest.hold' && e.data?.call === 2)).toBe(true), { timeout: 15_000 });

    expect((await c.row())!.interrupted).toEqual([]);
    expect(await c.calls()).toBe(2);
    expect((await c.rounds(message))[0]!.round.calls[0]!.error).toBe(INTERRUPTED_CALL_ERROR);
    await c.probe((g) => g.releaseForTest());
    await c.message('Done after the reset.');
    expect(c.ran).toHaveLength(1);
    c.dispose();
  });

  // MUTATION: write the answer whatever the round's version → the repeat adds a snapshot.
  it('the same answer delivered twice adds one snapshot, and the model is called once', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    await c.seed([call('run_in_tab', { tab: 'me', code: 'return 1' }), call('mark_complete', { message: 'Answered once.' })]);
    await c.probe((g) => g.holdModelCallForTest(2));
    await c.j.postUserMessage('Run something in my tab.');
    await vi.waitFor(() => expect(entries.some((e) => e.namespace === 'nebula.GalaxyTest.hold' && e.data?.call === 2)).toBe(true), { timeout: 15_000 });
    const { message } = (await c.row())!;
    const [round] = await c.rounds(message);

    await c.probe((g) => g.replayTabAnswerForTest());
    expect(await c.probe((g) => g.snapshotRowsForTest(round!.id))).toHaveLength(2);
    await c.probe((g) => g.releaseForTest());
    await c.message('Answered once.');
    expect(await c.calls()).toBe(2);
    expect(await c.probe((g) => g.snapshotRowsForTest(round!.id))).toHaveLength(2);
    c.dispose();
  });

  // MUTATION: give the warm latch and the teardown to the turn rather than the run → run 1 keeps
  // the box through the tab call, and its teardown comes after the answer.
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
