/**
 * THE codegen trigger: a person's committed post starts the turn,
 * and the DAG `write` check on that commit is the ONLY door.
 *
 *  - T1 the trigger e2e: a real `postUserMessage` commit → the Galaxy's commit hook runs
 *    a (scripted) generation → the agent's reply lands durably, naming the post it answers,
 *    written by the agent as itself, observed on the SUBSCRIPTION (the product's own shape).
 *  - T2 one turn at a time: a post committed during a turn's last model call starts none beside it,
 *    and gets a turn of its own once the first has replied (`waiting-posts.test.ts` has the rest).
 *  - T3 only a waiting post starts a turn, BOUNDED: an agent message yields nothing past an
 *    idle window (never asserted by watching for non-termination). Mutation: count an agent
 *    message as waiting, in `waitingPosts` and in the turn's own read of the posts → it answers itself.
 *  - T4 the DAG door: an ungranted member's post is REFUSED at the DAG (the MESSAGE is
 *    matched — a boundary refusal and a DAG refusal are indistinguishable as booleans)
 *    with no turn started (no AI spend), alongside the positive control (the same
 *    member reaches the query surface; the denial is DISCLOSED, ADR-008).
 *  - T5a, T5b, T5d the build box: a run's first write starts it, before the build cycle and once
 *    however many writes follow, and every run tears it down, one that never wrote included.
 *  - T8 the reply is `mark_complete`'s message, and a blank one is refused. T8b: a turn whose
 *    last build did not land says so in the Galaxy's own line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { ROOT_NODE_ID, postsOf } from '@lumenize/resources';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { universeAdminClient, createSubject, createInvitedClient, turnSummaryOf, replyTo } from '../../test-helpers';
import { call, say } from './scripted-reply';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';
import { STUDIO_ALT_MODEL, STUDIO_MODEL } from '../../../src/studio-model';
import { NAMELESS } from '../../../src/profile-names';

const uniqueChatScope = () => `ctr-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = postsOf(MESSAGES_NODE_ID);

function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
}

async function seedScript(client: StudioClientTest, scope: string, script: unknown[]) {
  client.callGalaxySeedChatScript(scope, script);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  expect(client.lastError).toBeUndefined();
}

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

describe('the commit IS the codegen trigger', () => {
  it('T1: a real postUserMessage commit triggers a generation; the reply lands durably, naming the post it answers, written by the agent as itself', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, [say('Here is your change.')]);

    const posted = await client.postUserMessage('add a counter');

    const reply = await replyTo(client, posted);
    expect(reply.value.content).toBe('Here is your change.');
    // The agent posts as itself: it is the reply's subject, and nobody acts for it. Mutation:
    // commit the reply under the turn's own context → the subject is the poster.
    expect(reply.meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB, profileId: NEBULA_SUB });
    expect(reply.meta.recordedClaims.act).toBeUndefined();

    client[Symbol.dispose]();
  });

  it('T2: ONE TURN AT A TIME — a post sent during a turn\'s last model call starts none beside it, and has its own once the first has replied', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, [{ __delayMs: 1500 }, say('reply one'), say('reply two')]);

    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const m1 = await client.postUserMessage('first');
    const m2 = await client.postUserMessage('second (during the generation)');

    expect((await replyTo(client, m2)).value).toEqual({ content: 'reply two', answers: [m2] });
    expect((await replyTo(client, m1)).value).toEqual({ content: 'reply one', answers: [m1] });
    expect(sub.resourceIds).toHaveLength(4);
    // Mutation: start a turn whether one runs or not → the second starts before the first replied.
    const lines = () => entries.filter((e) => e.namespace === 'nebula.Galaxy.turn' && ['turn started', 'turn replied'].includes(e.message) && e.data?.instanceName === scope);
    await vi.waitFor(() => { expect(lines()).toHaveLength(4); });
    expect(lines().map((e) => [e.message, e.data!.posts])).toEqual([['turn started', [m1]], ['turn replied', [m1]], ['turn started', [m2]], ['turn replied', [m2]]]);

    client[Symbol.dispose]();
  });

  it('T3: only a waiting post starts a turn, BOUNDED — an agent post committed while no turn runs starts nothing', async () => {
    // ⚠️ The shape matters. While a turn runs no other starts, so a turn's own reply cannot show that
    // the agent's posts start none. What can is a post of the agent's while no turn runs, such as what came
    // of an invite. The test asserts it BOUNDED, and never by watching for an endless run: past an idle
    // window the thread holds ONLY the agent's post.
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    // A round available ON PURPOSE: with an agent message counted as waiting, its commit starts a turn
    // that CAN complete — that is what reds the count.
    await seedScript(client, scope, [say('self-answer'), say('self-answer 2')]);

    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const a1 = crypto.randomUUID();
    client.callGalaxyCommitAgent(scope, a1, 'agent says something', [crypto.randomUUID()]);
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    expect(client.lastError).toBeUndefined();
    await vi.waitFor(() => expect(sub.resourceIds).toContain(a1));
    await new Promise((r) => setTimeout(r, 1200)); // the idle window
    expect(sub.resourceIds).toHaveLength(1); // the agent message alone — no self-answer
    expect(entries.filter((e) => e.namespace === 'nebula.Galaxy.trigger')).toEqual([]); // and none was tried

    client[Symbol.dispose]();
  });

  it('T4: the DAG door — an ungranted member is refused at the DAG (message matched), zero AI spend; the denial is DISCLOSED', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devClient(scope);
    // Put REAL content at the `messages` node first (the admin's own turn), so the member's
    // denial below withholds something that exists — an empty node reports nothing.
    await seedScript(admin, scope, [say('seeded reply')]);
    const seeded = await admin.postUserMessage('seed the thread');
    await replyTo(admin, seeded);

    // A real non-admin member at the scope: passage yes, session-node grant NO.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'member@example.com');
    const { client: member } = await createInvitedClient(
      StudioClientTest, new Browser(), scope, scope, 'member@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
    );

    // POSITIVE CONTROL first: the member REACHES the chat query surface (passage +
    // the subscribe op are theirs) — and the `messages` node's denial is DISCLOSED there
    // (ADR-008: the denied-node set is always disclosed, never hidden).
    using memberSub = member.resources.subscribeCurrent(chatQuery);
    expect(await memberSub.ready.then(() => 'resolved', (e: Error) => e.name)).toBe('PermissionDeniedError');

    // THE DOOR: the post is refused at the DAG — match the MESSAGE (a boundary refusal
    // and a DAG refusal are indistinguishable as booleans).
    entries = [];
    await expect(member.postUserMessage('let me in')).rejects.toThrow(/permission/i);
    // No AI spend: no turn started, the line T2 finds for each that does.
    expect(entries.filter((e) => e.message === 'turn started')).toHaveLength(0);

    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // ── T5: the build box starts at a run's first write, and never because of what a post says.
  // Each test reads the ORDER of the markers in the log.

  /** Marker indices, in emission order, for the namespaces these tests read — filtered
   *  by the Galaxy's `instanceName`, the discriminator every marker carries (`testing.md`),
   *  so a marker from another scope's turn cannot enter a window. Order is then asserted
   *  WITHIN one Galaxy's markers, which is the property under test. (`testing.md`'s "call
   *  order MUST NOT be relied on" is about telling one unit's markers from another's, which
   *  the stamp does; the order inside one turn is causal — the warm fires before the write it
   *  wraps, the cycle after the build call, the teardown in the `finally` — and is the thing
   *  asserted, never a stand-in for a count.) */
  const markerIndices = (scope: string, ns: string, message?: string) =>
    entries.map((e, i) => (e.namespace === ns && e.data?.instanceName === scope && (message === undefined || e.message === message) ? i : -1)).filter((i) => i >= 0);
  const warmMarkers = (scope: string) => entries.filter((e) => e.namespace === 'nebula.Galaxy.warm' && e.data?.instanceName === scope);
  const WRITE_THEN_BUILD = [
    { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
      { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: '<template><p>x</p></template>' }) } },
    ] } }] },
    { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
      { id: 'b1', type: 'function', function: { name: 'build', arguments: '{}' } },
    ] } }] },
    { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
      { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Wrote and built it.' }) } },
    ] } }] },
  ];

  it('T5a: a run\'s FIRST WRITE warms — exactly one warm marker before the build cycle starts', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, WRITE_THEN_BUILD);
    entries = [];
    const q = await client.postUserMessage('build it');
    await replyTo(client, q);
    // Mutation: remove the write warm → zero markers. Let every write warm → two (T5d).
    const warms = warmMarkers(scope);
    expect(warms).toHaveLength(1);
    expect(warms[0]!.data).toMatchObject({ instanceName: scope });
    const [warmAt] = markerIndices(scope, 'nebula.Galaxy.warm');
    const [cycleAt] = markerIndices(scope, 'nebula.Galaxy.build', 'cycle start');
    expect(cycleAt).toBeGreaterThan(warmAt!);

    client[Symbol.dispose]();
  });

  it('T5b: a no-tool-calls run never warms, and its teardown still runs exactly once — every run owes one', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, [say('It already does that.')]);
    entries = [];
    const q = await client.postUserMessage('does it already do that?');
    const reply = await replyTo(client, q);
    // Mutation: tear down nothing as a run ends → no marker, since no build tore the box down either.
    // Only a write warms, so a question's run has none.
    await vi.waitFor(() => expect(markerIndices(scope, 'nebula.Galaxy.teardown')).toHaveLength(1), { timeout: 5000 });
    expect(warmMarkers(scope)).toHaveLength(0);
    // …and the reply is the model's own text (the single path answers a question).
    expect(reply.value.content).toBe('It already does that.');

    client[Symbol.dispose]();
  });

  it('T5d: TWO writes in one run warm the box once', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const secondWrite = { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
      { id: 'w2', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/nebula.ts', content: 'export const x = 1;' }) } },
    ] } }] };
    await seedScript(client, scope, [WRITE_THEN_BUILD[0], secondWrite, WRITE_THEN_BUILD[1], WRITE_THEN_BUILD[2]]);
    entries = [];
    const q = await client.postUserMessage('build it again');
    await replyTo(client, q);
    expect(warmMarkers(scope)).toHaveLength(1); // mutation: let every write warm → two

    client[Symbol.dispose]();
  });

  it('T9: ONE assembly for a plain question — the current source rides the user message and the FULL tool set rides the call', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    // Drain the captures, then a question the model answers in prose (no tools used).
    client.callGalaxyTakeSeenMessages(scope); await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    entries = [];
    await seedScript(client, scope, [say('It shows a warming-up placeholder.')]);
    const q = await client.postUserMessage('what does it do so far?');
    await replyTo(client, q);
    client.callGalaxyTakeSeenMessages(scope); await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    const calls = client.lastResult as Array<Array<{ role: string; content: string }>>;
    expect(calls).toHaveLength(1); // one model round for a prose answer
    // Mutation: withhold the current source from the assembly → red. The seed App.vue is
    // what a fresh Galaxy holds, so its text is the witness.
    expect(calls[0]![1]!.content).toContain('<AppChat v-model:chat="chatId" />');
    expect(calls[0]![1]!.content).toContain(`${NAMELESS} (post ${q}): what does it do so far?`);
    const tools = entries.filter((e) => e.namespace === 'nebula.Galaxy.turn' && e.message === 'request' && e.data?.instanceName === scope).map((e) => e.data!.tools);
    // The full tool set on a question's turn — no answer fork strips it (the deleted
    // `#answerTurn` sent no tools at all).
    expect(tools).toEqual([['read_file', 'read_attachment', 'keep_attachment', 'write_file', 'edit_file', 'build', 'invite', 'set_agent_profile', 'run_in_tab', 'git', 'list_files', 'grep', 'remove_reference', 'read_resource', 'query_resources', 'write_resources', 'mark_complete']]);

    client[Symbol.dispose]();
  });

  it('T8: the reply is mark_complete\'s message, or the model\'s final text on any other stop', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const complete = (message: string, applied: boolean) => [
      ...(applied ? [call('write_file', { path: 'src/App.vue', content: `<template><p>${message.length}</p></template>` })] : []),
      call('mark_complete', { message }, `Let me say this: ${message}`),
    ];
    const turn = async (script: unknown[], text: string) => {
      await seedScript(client, scope, script);
      const q = await client.postUserMessage(text);
      return (await replyTo(client, q)).value.content;
    };
    // Mutation: take the reply from the text beside the call → the first two red.
    expect(await turn(complete('Added the counter you asked for.', true), 'add a counter')).toBe('Added the counter you asked for.');
    expect(await turn(complete('Nothing to change here.', false), 'anything to fix?')).toBe('Nothing to change here.');
    // A blank message is refused, so the turn goes on to the call that carries one. Mutation:
    // accept a blank `mark_complete` → the turn ends there with an empty reply → red.
    expect(await turn([...complete('  ', false), ...complete('Now with words.', false)], 'and now?')).toBe('Now with words.');
    expect(await turn([say('Just chatting.')], 'hi')).toBe('Just chatting.');
    // A turn that stops early replies with its last words and the line that says why. This one wrote
    // the same words twice, each time beside another write. Mutation: leave the line out → red.
    const looped = ['a', 'b'].map((letter) => call('write_file', { path: 'src/App.vue', content: `<template><p>${letter}</p></template>` }, 'Still tweaking it.'));
    const REPEATING = 'I was repeating myself, so I stopped. What I saved is kept: ask again and I will carry on from it.';
    // Every turn so far ended well, so none logged at error.
    const badTurns = () => entries.filter((e) => e.level === 'error' && e.data?.instanceName === scope).map((e) => [e.message, e.data?.detail]);
    expect(badTurns()).toEqual([]);
    expect(await turn(looped, 'keep going')).toBe(`Still tweaking it.\n\n${REPEATING}`);
    // The line that raises a Workers Issue for it.
    expect(badTurns()).toEqual([['turn failed: loop-detected', 'repeated model text']]);
    const again = (letter: string, words = '') => call('write_file', { path: 'src/App.vue', content: `<template><p>${letter}</p></template>` }, words);
    expect(await turn([again('c'), again('c')], 'and again')).toBe(REPEATING);
    // The round that ends a turn may hold no words, so the last ones are an earlier round's. Mutation:
    // take the last round's alone → only the line is left → red.
    expect(await turn([again('d', 'One more try.'), again('d')], 'once more')).toBe(`One more try.\n\n${REPEATING}`);

    client[Symbol.dispose]();
  });

  // The baseline lane, because the real model cannot be made to repeat a call.
  // Mutation: leave the turn's `detail` out of the summary → the page can say only that the turn
  // stopped, and not on what.
  it('a turn that repeats a call says in its summary which call it was', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const edit = call('edit_file', { path: 'docs/vision.md', anchor: 'no such words', replacement: 'x' });
    await seedScript(client, scope, [edit, edit]);
    const post = await client.postUserMessage('Change the vision.');
    expect(await turnSummaryOf(client, (await replyTo(client, post)).id)).toMatchObject({ stop: 'loop-detected', detail: 'repeated tool call edit_file' });

    client[Symbol.dispose]();
  });

  // The baseline lane, because no scenario can make the model service fail on demand.
  it('T8c: a turn that an error ended says so in plain words, after whatever the model wrote, and nothing a person can read holds the error\'s text', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const SECRETIVE = 'Workers AI REST 400: account 0123abcd model @cf/some/model';
    const fails = (refused: boolean) => ({ __throws: { refused, message: SECRETIVE } });
    const wrote = (content: string) => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: [
      { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: `<template><p>${content}</p></template>` }) } },
    ] } }] });
    const turn = async (script: unknown[], text: string) => {
      await seedScript(client, scope, script);
      const q = await client.postUserMessage(text);
      const { id, value } = await replyTo(client, q);
      return { ...value, summary: (await turnSummaryOf(client, id))! };
    };
    const silent = 'The AI model did not answer, so I stopped. What I saved is kept: ask again in a moment and I will carry on from it.';
    const refused = 'The AI model refused what I sent it, so I stopped. What I saved is kept. Asking for the same thing may end the same way, so try asking for a smaller part of it.';
    // Mutation: say the same line for both → one of them reds.
    const outage = await turn([fails(false)], 'add a counter');
    expect(outage.content).toBe(silent);
    const refusal = await turn([fails(true)], 'add every feature');
    expect(refusal.content).toBe(refused);
    // Mutation: let the model's own text stand alone → red, and the person never learns it stopped.
    const midway = await turn([wrote('Adding the counter now.'), fails(false)], 'add a counter again');
    expect(midway.content).toBe(`Adding the counter now.\n\n${silent}`);
    // A throw in our own code: the turn's round cannot be stored.
    const faults = (f: object) => client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().setStoreFaultsForTest(f));
    await faults({ roundWrite: true });
    const ours = await turn([wrote('Adding the counter once more.')], 'add a counter, please');
    await faults({});
    const FAULT = 'injected round write failure';
    expect(ours.content).toBe('Something went wrong on my side, so I stopped. What I saved is kept: ask again and I will carry on from it.');
    // Mutation: take `detail` from the Error that was caught → the service's text, our account's id
    // in it, is in the stored summary.
    expect([outage, refusal, midway, ours].map(({ summary }) => [summary.stop, summary.detail])).toEqual([
      ['error', 'the call to the model failed'], ['model-refused', 'the call to the model failed'],
      ['error', 'the call to the model failed'], ['error', 'our own code failed'],
    ]);
    for (const read of [outage, refusal, midway, ours]) {
      expect(JSON.stringify(read)).not.toContain('0123abcd');
      expect(JSON.stringify(read)).not.toContain(FAULT);
    }
    // Our logs keep it, and each way of ending raises an issue of its own.
    // Mutation: log one message for every way of ending → red.
    const holding = (text: string) => entries.filter((e) => e.data?.instanceName === scope && String((e.data?.error as Error | undefined)?.message ?? '').includes(text)).map((e) => [e.level, e.message]);
    expect(holding('0123abcd')).toEqual([['error', 'turn failed: error'], ['error', 'turn failed: model-refused'], ['error', 'turn failed: error']]);
    expect(holding(FAULT)).toEqual([['error', 'turn failed: error']]);

    client[Symbol.dispose]();
  });

  // An eval that compares models reads which one answered from the turn's record. A turn whose call
  // failed keeps the record too, so this needs no reply from the alternate model.
  // Mutation: record `STUDIO_MODEL` whatever the boot chose → red.
  it("T8d: a turn's record names the model the boot chose", async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const chooses = (effort?: string) => client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().setAltModelEffortForTest(effort));
    const modelOf = async (text: string) => {
      // The alternate model's turn reads no script, and needs one seeded to run at all.
      await seedScript(client, scope, [say('Hello.')]);
      const q = await client.postUserMessage(text);
      return (await turnSummaryOf(client, (await replyTo(client, q)).id))?.model;
    };
    expect(await modelOf('hi')).toBe(STUDIO_MODEL);
    await chooses('high');
    try {
      expect(await modelOf('hi again')).toBe(`${STUDIO_ALT_MODEL}@high`);
    } finally {
      await chooses(); // the Galaxies of one file share their `env`
    }

    client[Symbol.dispose]();
  });

  // The scripted turn builds over the faked job (`fake-build.ts`), whose `findings` stand in for a
  // real type error, so the landing runs unchanged. The baseline lane, because which build ends a
  // turn is the model's choice, and a scripted model makes it certain.
  // Mutations: append the line on every turn (the landed cases red), or on none (the held-back
  // case reds).
  it("T8b: a turn whose last build did not land says so, after the model's own message", async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    let n = 0;
    const built = (content: string, buildArgs: object = {}) => {
      n += 1;
      return [
        { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
          { id: `w${n}`, type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: `<template><p>${n}</p></template>` }) } },
        ] } }] },
        { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
          { id: `b${n}`, type: 'function', function: { name: 'build', arguments: JSON.stringify(buildArgs) } },
        ] } }] },
        { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
          { id: `c${n}`, type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: content }) } },
        ] } }] },
      ];
    };
    const faults = (f: object) => client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().setBuildFaultsForTest(f));
    const turn = async (script: unknown[], text: string) => {
      await seedScript(client, scope, script);
      const q = await client.postUserMessage(text);
      return (await replyTo(client, q)).value.content;
    };
    const HELD = 'The preview was not updated: the last build was held back for its type findings.';
    await faults({});
    expect(await turn(built('Added the counter.'), 'add a counter')).toBe('Added the counter.');
    await faults({ findings: ['src/App.vue(1,1): error TS2322: Type x is not assignable to type y.'] });
    const badTurns = () => entries.filter((e) => e.level === 'error' && e.message.startsWith('a turn ended badly')
      && e.data?.instanceName === scope).map((e) => [e.message, e.data?.stop, e.data?.findings]);
    expect(badTurns()).toEqual([]);
    expect(await turn(built('Added the title.'), 'add a subtitle')).toBe(`Added the title.\n\n${HELD}`);
    // A completed turn whose last build had findings raises a Workers Issue too. Mutation: read
    // only the stop → red.
    expect(badTurns()).toEqual([['a turn ended badly: type findings', 'complete', 1]]);
    // The model's call lands it anyway, and nothing is appended.
    expect(await turn(built('Landed it; the finding is a checker blind spot.', { preview: true }), 'ship it'))
      .toBe('Landed it; the finding is a checker blind spot.');
    client[Symbol.dispose]();
  });

  it('T7: RESTORE is a DISTINCT path from reload — the in-heap walk re-registers the thread query', async () => {
    // The RELOAD path (a fresh heap rebuilding from the durable thread) is child3-e2e's
    // late-joiner test; THIS is the other path: the same heap's re-subscribe walk, which runs
    // when the host node reports a loss. The idempotent end-state would hide a broken walk (testing.md), so the
    // server is given AMNESIA first — only the walk can restore fanout.
    const scope = uniqueChatScope();
    const { client: a } = await devClient(scope);
    const { client: b } = await devClient(scope);
    await seedScript(a, scope, []); // no generation in this test — raw posts only
    using subA = a.resources.subscribeCurrent(chatQuery); await subA.ready;

    // Baseline: A receives B's post via the fanout.
    await seedScript(b, scope, []);
    const m1 = crypto.randomUUID();
    let out = await b.resources.transaction({
      [m1]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content: 'one' } },
    });
    expect(out.kind).toBe('committed');
    await vi.waitFor(() => expect(subA.resourceIds).toContain(m1));

    // SERVER AMNESIA, then the walk. Without the walk (mutation: gut #restoreSubscriptions's
    // query loop) the next post never reaches A.
    a.callGalaxyClearQuerySubscribers(scope);
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    a._batchForTest();

    const m2 = crypto.randomUUID();
    out = await b.resources.transaction({
      [m2]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content: 'two' } },
    });
    expect(out.kind).toBe('committed');
    await vi.waitFor(() => expect(subA.resourceIds).toContain(m2), { timeout: 10000 });

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  // Mutation: start a turn at the orgTree node the post is on → the agent holds no grant there, and the start fails.
  it('T6: a post committed on another orgTree node starts no turn, and none is tried', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, [say('should never generate')]);

    const nodeId = crypto.randomUUID();

    await client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'side', 'Side');
    entries = [];
    const out = await client.resources.transaction({
      [crypto.randomUUID()]: {
        op: 'create', typeName: '_ChatMessage', nodeId,
        value: { content: 'off-node note' },
      },
    });
    expect(out.kind).toBe('committed');
    await new Promise((r) => setTimeout(r, 800));
    expect(entries.filter((e) => e.message === 'turn started' || e.namespace === 'nebula.Galaxy.trigger')).toEqual([]);

    client[Symbol.dispose]();
  });
});
