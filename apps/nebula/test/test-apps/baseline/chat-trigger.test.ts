/**
 * THE codegen trigger: the committed human `Message` starts the turn,
 * and the DAG `write` check on that commit is the ONLY door.
 *
 *  - T1 the trigger e2e: a real `postUserMessage` commit → the Galaxy's commit hook runs
 *    a (scripted) generation → the agent reply lands durably, `replyTo`-linked,
 *    written by the agent as itself, observed on the SUBSCRIPTION (the product's own shape).
 *  - T2 one turn at a time: two human Messages committed during ONE generation → one turn;
 *    the second waits, and no turn starts beside the first.
 *  - T3 only a waiting post starts a turn, BOUNDED: an agent message yields nothing past an
 *    idle window (never asserted by watching for non-termination). Mutation: count an agent
 *    message as a waiting post in `waitingPosts` → Nebula answers itself.
 *  - T4 the DAG door: an ungranted member's post is REFUSED at the DAG (the MESSAGE is
 *    matched — a boundary refusal and a DAG refusal are indistinguishable as booleans)
 *    with zero trigger markers (no AI spend), alongside the positive control (the same
 *    member reaches the query surface; the denial is DISCLOSED, ADR-008).
 *  - T5a–d the container WARM LATCH (T5's successor — the fork is gone): a run's first
 *    write warms, before the build cycle; the hint warms a no-tool-calls turn and a
 *    teardown follows; a verdict landing after the turn warms nothing; hint plus write is
 *    still one warm. T8: the reply is `mark_complete`'s message, and a blank one is
 *    refused. T8b: a turn whose last build did not land says so in the Galaxy's own line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, deriveKind } from '@lumenize/nebula';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot } from '@lumenize/resources';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { universeAdminClient, createSubject, createInvitedClient } from '../../test-helpers';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';
import { STUDIO_ALT_MODEL, STUDIO_MODEL } from '../../../src/studio-model';

const uniqueChatScope = () => `ctr-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = {
  typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID },
};

function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
}

/** One OpenAI-shaped text-only model round (→ the loop's safe no-tool-calls stop). */
const round = (content: string) => ({
  choices: [{ message: { content, reasoning_content: '', tool_calls: [] } }],
});

async function seedScript(client: StudioClientTest, scope: string, script: unknown[]) {
  client.callGalaxySeedChatScript(scope, script);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  expect(client.lastError).toBeUndefined();
}

/** The agent replies currently in the thread, replyTo → snapshot. */
async function agentReplies(client: StudioClientTest, ids: readonly string[]): Promise<Map<string, Snapshot>> {
  const out = new Map<string, Snapshot>();
  for (const id of ids) {
    const snap = await client.resources.read('Message', id) as Snapshot | null;
    if (!snap) continue;
    if (deriveKind(snap.meta.recordedClaims) === 'agent') {
      out.set((snap.value as { replyTo?: string }).replyTo ?? '', snap);
    }
  }
  return out;
}

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

describe('the commit IS the codegen trigger', () => {
  it('T1: a real postUserMessage commit triggers a generation; the reply lands durably, replyTo-linked, written by the agent as itself', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, [round('Here is your change.')]);

    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const posted = await client.postUserMessage('add a counter');

    await vi.waitFor(async () => {
      const replies = await agentReplies(client, sub.resourceIds!);
      expect(replies.get(posted)).toBeTruthy();
    }, { timeout: 15000 });
    const reply = (await agentReplies(client, sub.resourceIds!)).get(posted)!;
    expect((reply.value as { content?: string }).content).toBe('Here is your change.');
    // The agent posts as itself: it is the reply's subject, and nobody acts for it. Mutation:
    // commit the reply under the turn's own context → the subject is the poster.
    expect(reply.meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB, profileId: NEBULA_SUB });
    expect(reply.meta.recordedClaims.act).toBeUndefined();

    client[Symbol.dispose]();
  });

  it('T2: ONE TURN AT A TIME — a post sent during a generation waits, and no turn starts beside the first', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    // Rounds for TWO turns, so the MUTATED world — latch dropped — can start a second turn
    // on the second post and red the assertions: a slow first generation spanning both
    // commits. With the latch, the second round goes to whichever step reads the waiting
    // post, the first turn's closing step or the decision after it, and names nothing, so
    // that post still waits.
    await seedScript(client, scope, [
      { __delayMs: 1500 }, round('reply one'),
      round('reply two'),
    ]);

    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const m1 = await client.postUserMessage('first');
    const m2 = await client.postUserMessage('second (during the generation)');

    // The first turn completes…
    await vi.waitFor(async () => {
      const replies = await agentReplies(client, sub.resourceIds!);
      expect(replies.get(m1)).toBeTruthy();
    }, { timeout: 15000 });
    // …then, past an idle window, no turn has taken m2 up: it waited while the first ran
    // (`waiting-posts.test.ts` drives the decision that takes a waiting post up).
    await new Promise((r) => setTimeout(r, 1200));
    const replies = await agentReplies(client, sub.resourceIds!);
    expect(replies.get(m2)).toBeUndefined();
    const here = (e: SinkEntry) => e.data?.instanceName === scope;
    expect(entries.filter((e) => e.namespace === 'nebula.Galaxy.turn' && e.message === 'took up' && here(e)).map((e) => e.data!.postId)).toEqual([m1]);
    expect(entries.some((e) => e.namespace === 'nebula.Galaxy.trigger' && e.message === 'waiting: a turn is in flight' && e.data?.resourceId === m2)).toBe(true);

    client[Symbol.dispose]();
  });

  it('T3: only a waiting post starts a turn, BOUNDED — an agent Message committed with the latch FREE fires nothing', async () => {
    // ⚠️ The shape matters: INSIDE a turn the single-flight latch already blocks the
    // self-trigger (measured — counting an agent message as waiting cannot red the in-turn
    // path), so the predicate's LIVE case is an agent commit landing while no turn is
    // in flight: a deadline-abandoned turn's late commit, or any direct agent commit.
    // Drive that exact shape and assert BOUNDED (never by watching for
    // non-termination): the thread past an idle window holds ONLY the agent message.
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    // A round available ON PURPOSE: with an agent message counted as waiting, the latch-free agent
    // commit triggers a generation that CAN complete — that is what reds the count.
    await seedScript(client, scope, [round('self-answer'), round('self-answer 2')]);

    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const a1 = crypto.randomUUID();
    client.callGalaxyCommitAgent(scope, DEFAULT_CHAT_ID, a1, 'agent says something', MESSAGES_NODE_ID, crypto.randomUUID());
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    expect(client.lastError).toBeUndefined();
    await vi.waitFor(() => expect(sub.resourceIds).toContain(a1));
    await new Promise((r) => setTimeout(r, 1200)); // the idle window
    expect(sub.resourceIds).toHaveLength(1); // the agent message alone — no self-answer

    client[Symbol.dispose]();
  });

  it('T4: the DAG door — an ungranted member is refused at the DAG (message matched), zero AI spend; the denial is DISCLOSED', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devClient(scope);
    // Put REAL content at the `messages` node first (the admin's own turn), so the member's
    // denial below withholds something that exists — an empty node reports nothing.
    await seedScript(admin, scope, [round('seeded reply')]);
    using adminSub = admin.resources.subscribeCurrent(chatQuery); await adminSub.ready;
    const seeded = await admin.postUserMessage('seed the thread');
    await vi.waitFor(async () => {
      expect((await agentReplies(admin, adminSub.resourceIds!)).get(seeded)).toBeTruthy();
    }, { timeout: 15000 });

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
    // No AI spend: zero trigger markers (asserted as a marker COUNT, not silence).
    const triggerMarkers = entries.filter((e) => e.namespace === 'nebula.Galaxy.trigger');
    expect(triggerMarkers).toHaveLength(0);

    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // ── T5 (retired 2026-09-05): the classifier FORK — a plain question took an answer path
  // with no tools and ZERO warms. The fork is deleted (one assembly, every tool, the model
  // decides); the container warm is STRUCTURAL — the turn's first write — and the
  // classifier's last job, an earlier warm hint, was deleted on 2026-09-06 after five real
  // turns showed the write warm hiding the cold start on its own. The successors below
  // assert the latch, as MARKER ORDER: one warm per run however many writes, a teardown
  // on every run, and no warm at all on a run that never writes.

  /** Marker indices, in emission order, for the namespaces the latch tests read — filtered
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
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    await seedScript(client, scope, WRITE_THEN_BUILD);
    entries = [];
    const q = await client.postUserMessage('build it');
    await vi.waitFor(async () => {
      expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy();
    }, { timeout: 15000 });
    // Mutation: remove the write warm → zero markers. Remove the latch → two (T5d).
    const warms = warmMarkers(scope);
    expect(warms).toHaveLength(1);
    expect(warms[0]!.data).toMatchObject({ instanceName: scope });
    const [warmAt] = markerIndices(scope, 'nebula.Galaxy.warm');
    const [cycleAt] = markerIndices(scope, 'nebula.Galaxy.build', 'cycle start');
    expect(cycleAt).toBeGreaterThan(warmAt!);
    // The reply carries the record on every turn now — there is no fork to leave it off.
    const reply = (await agentReplies(client, sub.resourceIds!)).get(q)!;
    expect('codegen' in (reply.value as Record<string, unknown>)).toBe(true);

    client[Symbol.dispose]();
  });

  it('T5b: a no-tool-calls run never warms, and its teardown still runs exactly once — every run owes one', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    await seedScript(client, scope, [round('It already does that.')]);
    entries = [];
    const q = await client.postUserMessage('does it already do that?');
    await vi.waitFor(async () => {
      expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy();
    }, { timeout: 15000 });
    // Mutation: remove the `finally` teardown → no marker; the run's `finally` is the only
    // destroy on a run with no build. Only a write warms, so a question's run has none.
    await vi.waitFor(() => expect(markerIndices(scope, 'nebula.Galaxy.teardown')).toHaveLength(1), { timeout: 5000 });
    expect(warmMarkers(scope)).toHaveLength(0);
    // …and the reply is the model's own text (the single path answers a question).
    const reply = (await agentReplies(client, sub.resourceIds!)).get(q)!;
    expect((reply.value as { content?: string }).content).toBe('It already does that.');

    client[Symbol.dispose]();
  });

  it('T5d: TWO writes in one run — the latch admits exactly one warm', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const secondWrite = { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
      { id: 'w2', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/nebula.ts', content: 'export const x = 1;' }) } },
    ] } }] };
    await seedScript(client, scope, [WRITE_THEN_BUILD[0], secondWrite, WRITE_THEN_BUILD[1], WRITE_THEN_BUILD[2]]);
    entries = [];
    const q = await client.postUserMessage('build it again');
    await vi.waitFor(async () => {
      expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy();
    }, { timeout: 15000 });
    expect(warmMarkers(scope)).toHaveLength(1); // mutation: remove the latch → two

    client[Symbol.dispose]();
  });

  it('T9: ONE assembly for a plain question — the current source rides the user message and the FULL tool set rides the call', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    // Drain the captures, then a question the model answers in prose (no tools used).
    client.callGalaxyTakeSeenMessages(scope); await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    client.callGalaxyTakeSeenToolNames(scope); await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    await seedScript(client, scope, [round('It shows a warming-up placeholder.')]);
    const q = await client.postUserMessage('what does it do so far?');
    await vi.waitFor(async () => {
      expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy();
    }, { timeout: 15000 });
    client.callGalaxyTakeSeenMessages(scope); await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    const calls = client.lastResult as Array<Array<{ role: string; content: string }>>;
    expect(calls).toHaveLength(1); // one model round for a prose answer
    // Mutation: withhold the current source from the assembly → red. The seed App.vue is
    // what a fresh Galaxy holds, so its text is the witness.
    expect(calls[0]![1]!.content).toContain('<AppChat v-model:chat="chatId" />');
    expect(calls[0]![1]!.content).toContain('User request (human 1): what does it do so far?');
    client.callGalaxyTakeSeenToolNames(scope); await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    const tools = client.lastResult as string[][];
    // The full tool set on a question's turn — no answer fork strips it (the deleted
    // `#answerTurn` sent no tools at all).
    expect(tools).toEqual([['read_file', 'read_attachment', 'keep_attachment', 'write_file', 'edit_file', 'build', 'invite', 'set_agent_profile', 'run_in_tab', 'git', 'list_files', 'grep', 'remove_reference', 'read_resource', 'query_resources', 'write_resources', 'mark_complete']]);

    client[Symbol.dispose]();
  });

  it('T8: the reply is mark_complete\'s message, or the model\'s final text on any other stop', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const complete = (content: string, applied: boolean) => [
      ...(applied ? [{ choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
        { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: `<template><p>${content.length}</p></template>` }) } },
      ] } }] }] : []),
      { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
        { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: content }) } },
      ] } }] },
    ];
    const contentOf = async (q: string) => (((await agentReplies(client, sub.resourceIds!)).get(q)!).value as { content?: string }).content;
    const turn = async (script: unknown[], text: string) => {
      await seedScript(client, scope, script);
      const q = await client.postUserMessage(text);
      await vi.waitFor(async () => { expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy(); }, { timeout: 15000 });
      return contentOf(q);
    };
    // Mutation: take the reply from the text beside the call → the first two red.
    expect(await turn(complete('Added the counter you asked for.', true), 'add a counter')).toBe('Added the counter you asked for.');
    expect(await turn(complete('Nothing to change here.', false), 'anything to fix?')).toBe('Nothing to change here.');
    // A blank message is refused, so the turn goes on to the call that carries one. Mutation:
    // accept a blank `mark_complete` → the turn ends there with an empty reply → red.
    expect(await turn([...complete('  ', false), ...complete('Now with words.', false)], 'and now?')).toBe('Now with words.');
    expect(await turn([round('Just chatting.')], 'hi')).toBe('Just chatting.');
    // The failure stops too — "every stop": a `loop-detected` turn (identical text twice,
    // each round with a distinct write so only the text detector trips) replies with its
    // last text, not the fixed apology. Mutation: hardwire the failure branch → red.
    const looped = [
      { choices: [{ message: { content: 'Still tweaking it.', reasoning_content: '', tool_calls: [
        { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: '<template><p>a</p></template>' }) } },
      ] } }] },
      { choices: [{ message: { content: 'Still tweaking it.', reasoning_content: '', tool_calls: [
        { id: 'w2', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: '<template><p>b</p></template>' }) } },
      ] } }] },
    ];
    // Every turn so far ended well, so none logged at error. Mutation: log the line on every
    // stop → red.
    const badTurns = () => entries.filter((e) => e.level === 'error' && e.message.startsWith('a turn ended badly')
      && e.data?.instanceName === scope).map((e) => [e.message, e.data?.stop]);
    expect(badTurns()).toEqual([]);
    expect(await turn(looped, 'keep going')).toBe('Still tweaking it.');
    // The line that raises a Workers Issue for it. Mutation: drop `loop-detected` from
    // `BAD_STOPS` → red.
    expect(badTurns()).toEqual([['a turn ended badly: loop-detected', 'loop-detected']]);
    const loopedSilent = [
      { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
        { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: '<template><p>c</p></template>' }) } },
      ] } }] },
      { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
        { id: 'w2', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: '<template><p>c</p></template>' }) } },
      ] } }] },
    ];
    expect(await turn(loopedSilent, 'and again')).toBe("I couldn't finish cleanly — see the thought process.");

    client[Symbol.dispose]();
  });

  // The baseline lane, because no scenario can make the model service fail on demand.
  it('T8c: a failed model call says so in plain words, after whatever the model wrote, and shows no error text', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const SECRETIVE = 'Workers AI REST 400: account 0123abcd model @cf/some/model';
    const fails = (refused: boolean) => ({ __throws: { refused, message: SECRETIVE } });
    const wrote = (content: string) => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: [
      { id: 'w1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/App.vue', content: `<template><p>${content}</p></template>` }) } },
    ] } }] });
    const turn = async (script: unknown[], text: string) => {
      await seedScript(client, scope, script);
      const q = await client.postUserMessage(text);
      await vi.waitFor(async () => { expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy(); }, { timeout: 15000 });
      return (await agentReplies(client, sub.resourceIds!)).get(q)!.value as { content: string; thought?: string };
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
    // Nobody reads the service's own error, in the reply or in the thought process beside it.
    // Mutation: put `result.detail` back in either → red.
    for (const [reply, line] of [[outage, silent], [refusal, refused], [midway, silent]] as const) {
      expect(reply.thought).toContain(`🔧 ${line}`);
      expect(JSON.stringify(reply)).not.toContain('0123abcd');
    }
    // Our logs keep it: a refusal at error, which raises an issue, and an outage at warn.
    // Mutation: drop `model-refused` from `BAD_STOPS` → red.
    const logged = entries.filter((e) => e.data?.instanceName === scope && String(e.data?.detail ?? '').includes('0123abcd')).map((e) => [e.level, e.message]);
    expect(logged).toEqual([['warn', 'the turn ended on an error'], ['error', 'a turn ended badly: model-refused'], ['warn', 'the turn ended on an error']]);

    client[Symbol.dispose]();
  });

  // An eval that compares models reads which one answered from the turn's record. A turn whose call
  // failed keeps the record too, so this needs no reply from the alternate model.
  // Mutation: record `STUDIO_MODEL` whatever the boot chose → red.
  it("T8d: a turn's record names the model the boot chose", async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const chooses = (effort?: string) => client.lmz.callAsync('GALAXY', scope, client.ctn<GalaxyTest>().setAltModelEffortForTest(effort));
    const modelOf = async (text: string) => {
      // The alternate model's turn reads no script, and needs one seeded to run at all.
      await seedScript(client, scope, [round('Hello.')]);
      const q = await client.postUserMessage(text);
      await vi.waitFor(async () => { expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy(); }, { timeout: 15000 });
      return ((await agentReplies(client, sub.resourceIds!)).get(q)!.value as { codegen?: { model: string } }).codegen?.model;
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
    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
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
    const contentOf = async (q: string) => (((await agentReplies(client, sub.resourceIds!)).get(q)!).value as { content?: string }).content;
    const turn = async (script: unknown[], text: string) => {
      await seedScript(client, scope, script);
      const q = await client.postUserMessage(text);
      await vi.waitFor(async () => { expect((await agentReplies(client, sub.resourceIds!)).get(q)).toBeTruthy(); }, { timeout: 15000 });
      return contentOf(q);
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
      [m1]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'one' } },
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
      [m2]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'two' } },
    });
    expect(out.kind).toBe('committed');
    await vi.waitFor(() => expect(subA.resourceIds).toContain(m2), { timeout: 10000 });

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('T6: a Message committed at a NON-chat node fires NO trigger (the nodeId operand)', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    await seedScript(client, scope, [round('should never generate')]);

    const nodeId = crypto.randomUUID();

    await client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'side', 'Side');
    entries = [];
    const out = await client.resources.transaction({
      [crypto.randomUUID()]: {
        op: 'create', typeName: 'Message', nodeId,
        value: { chat: DEFAULT_CHAT_ID, content: 'off-node note' },
      },
    });
    expect(out.kind).toBe('committed');
    await new Promise((r) => setTimeout(r, 800));
    expect(entries.filter((e) => e.namespace === 'nebula.Galaxy.trigger')).toHaveLength(0);

    client[Symbol.dispose]();
  });
});
