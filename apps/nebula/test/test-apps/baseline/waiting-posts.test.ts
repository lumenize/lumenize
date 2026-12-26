/**
 * A waiting post is worked under the claims its write recorded, and the agent decides which
 * waiting post to take up.
 *
 * Two people share one chat: the app's owner, here Jennifer, and a collaborator holding `write`
 * at the `messages` node and no admin bit, here Austen. Every test drives real clients, real posts
 * and the real commit hook, with only the model scripted (`GalaxyTest.seedChatScriptForTest`).
 * That is why these run here rather than against a running stack: the real model cannot be
 * made to pick a post, hang, or leave a post unanswered on demand, so a gate on any of those
 * could not fail there. The eviction case is here for a second reason: a local stack's
 * `ctx.abort()` wipes storage, where this lane's keeps it, as a deployed eviction does.
 * `waiting-posts-answered` runs the two-person scene with the real model and gates on what holds
 * whatever it picks.
 *
 * Each assertion reads a line the Galaxy logs in `nebula.Galaxy.turn`: `took up`, with the claims
 * a turn's tools run under; `decision`, with the post picked or none; and `request`, with the
 * tools one model request offered.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NEBULA_SUB, REGISTRY_INSTANCE_NAME } from '@lumenize/mesh/auth';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import { CHAT_NODE_ID, MESSAGES_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { postsOf, QUERY_PAGE_BYTES } from '@lumenize/resources';
import type { Galaxy } from '@lumenize/nebula';
import type { Snapshot, TransactionResult } from '@lumenize/resources';
import { universeAdminClient, createSubject, createInvitedClient, turnCallsOf, turnSummaryOf } from '../../test-helpers';
import { CODEGEN_TOOLS } from '../../../src/codegen-loop';
import type { TurnCall } from '../../../src/participants';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const uniqueScope = () => `hpt-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = postsOf(MESSAGES_NODE_ID);
const AGENT = { sub: NEBULA_SUB, profileId: NEBULA_SUB };

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

/** One model round that only speaks. */
const say = (content: string) => ({ choices: [{ message: { content, reasoning_content: '', tool_calls: [] } }] });
/** One model round that calls tools, with `content` beside the calls. */
const calls = (toolCalls: Array<[name: string, args: object]>, content = '') => ({
  choices: [{ message: { content, reasoning_content: '', tool_calls: toolCalls.map(([name, args]) => (
    { id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }
  )) } }],
});
/** One model round that calls one tool. */
const call = (name: string, args: object, content = '') => calls([[name, args]], content);

/** Jennifer, who owns the app, and Austen, a collaborator with `write` at the `messages` node. */
async function cast(scope: string) {
  // An address of their own per test, for both. With one address shared by every test in this
  // file, an Accept or a refresh answered 401 once that address held about two dozen
  // memberships: Austen's from the thirteenth test on, and the owner's once the file passed
  // twenty tests. With an address per test neither does. Why is not established.
  const jennifer = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, `owner-${crypto.randomUUID().slice(0, 8)}@example.com`, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const austenEmail = `member-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await createSubject(new Browser(), scope, jennifer.accessToken, austenEmail);
  const austen = await createInvitedClient(
    StudioClientTest, new Browser(), scope, scope, austenEmail, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  expect(austen.payload.access?.scopeAdmin).toBeFalsy();
  await jennifer.client.lmz.callAsync('GALAXY', scope,
    jennifer.client.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, austen.payload.sub, 'write'));
  const j = jennifer.client;
  const a = austen.client;
  return {
    j, a,
    jSub: jennifer.payload.sub as string, aSub: austen.payload.sub as string, jToken: jennifer.accessToken,
    jProfile: jennifer.payload.profileId as string, aProfile: austen.payload.profileId as string,
    seed: (script: unknown[]) => j.lmz.callAsync('GALAXY', scope, j.ctn<GalaxyTest>().seedChatScriptForTest(script)),
    waiting: () => j.lmz.callAsync('GALAXY', scope, j.ctn<GalaxyTest>().waitingPostsForTest()) as Promise<string[]>,
    dispose: () => { j[Symbol.dispose](); a[Symbol.dispose](); },
  };
}

/** The memberships the Registry holds for `email`: each scope, and whether it carries the admin bit. */
async function membershipsOf(email: string): Promise<Array<[scope: string, admin: boolean]>> {
  return (runInDurableObject as any)(env.AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME), (_i: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec(
      `SELECT m.universeGalaxyStarId AS scope, m.scopeAdmin AS admin FROM Emails e JOIN Memberships m ON m.emailId = e.emailId
       WHERE e.email = ? ORDER BY m.universeGalaxyStarId`, email,
    ).toArray().map((r) => [r.scope as string, Boolean(r.admin)] as [string, boolean]));
}
const someone = () => `friend-${crypto.randomUUID().slice(0, 8)}@example.com`;
/** What a turn's message says when its run passed the generation deadline. */
const DEADLINE = 'This ran past the time I am allowed, so I stopped. What I saved is kept: ask again and I will carry on from it.';
/** What the Galaxy's own check tells a turn working for someone who is not an admin of the app. */
const NOT_AN_ADMIN = 'Inviting into this app needs one of its admins, and the person this turn is working for is not one. Say so, and ask an admin in the chat to ask for the invite.';

/** Post at an id the test chose, so a script written beforehand can name it. */
async function post(client: StudioClientTest, id: string, content: string, extra: Record<string, unknown> = {}): Promise<void> {
  const out = await client.resources.transaction({
    [id]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content, ...extra } },
  });
  expect(out.kind).toBe('committed');
}

/** Every agent message in the thread, by its content, each with its id. */
async function agentMessages(client: StudioClientTest, ids: readonly string[]): Promise<Map<string, Snapshot & { id: string }>> {
  const out = new Map<string, Snapshot & { id: string }>();
  for (const id of ids) {
    const snap = await client.resources.read('_ChatMessage', id) as Snapshot | null;
    if (snap && snap.meta.recordedClaims.sub === NEBULA_SUB) out.set((snap.value as { content: string }).content, { ...snap, id });
  }
  return out;
}

/** The calls of the turn that committed `message`, read from its rounds as `client` may. */
const callsOf = (client: StudioClientTest, scope: string, message: { id: string }): Promise<TurnCall[]> =>
  turnCallsOf(client, scope, message.id);

/**
 * Resolve once the turn now starting at `scope` has read the thread and sent its first request.
 * A post sent before that is in the turn's history; one sent after it arrived while the turn
 * ran, which is what a closing step reads, so a test that means the second waits for this.
 */
const turnUnderWay = (scope: string, turns = 1) =>
  vi.waitFor(() => expect(turnLines(scope, 'request').filter((l) => l.step === 'turn').length).toBeGreaterThanOrEqual(turns));

/** The Galaxy's `nebula.Galaxy.turn` lines of one kind at `scope`, in order. */
const turnLines = (scope: string, message: string): Array<Record<string, unknown>> => entries
  .filter((e) => e.namespace === 'nebula.Galaxy.turn' && e.message === message && e.data?.instanceName === scope)
  .map((e) => e.data!);

describe('a waiting post is worked under its own poster\'s recorded claims, and a decision takes waiting posts up', () => {
  // Mutations: act under the record of the post the first turn took up → Austen's file logs
  // Jennifer; send the decision the loop's tools → its request lists `write_file`; log the
  // turn's ambient claims, or the caller's from the chain's origin → the `took up` and commit
  // lines name the wrong claims.
  it('Austen\'s post, sent during Jennifer\'s turn, is taken up after it under her own claims', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1, j2] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([
      { __delayMs: 1500 }, say('A draft for Jennifer.'),
      // Two posts arrived while that turn ran, so it ends with a closing step, which here
      // answers only the post the turn took up.
      say('Done, Jennifer.'),
      call('take_up', { postId: a1 }),
      call('write_file', { path: 'src/austen.txt', content: 'asked for by Austen' }),
      call('mark_complete', { message: 'Done, Austen.' }),
      call('mark_complete', { message: 'Jennifer, your file is written too.', answers: [j2] }),
    ]);

    await post(c.j, j1, 'Add a shared lists page.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Can I get a file of my own?');
    await post(c.j, j2, 'And one for me.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(3), { timeout: 20_000 });

    // Each turn's tools run under the poster of the post it took up, with the agent as actor.
    expect(turnLines(scope, 'took up').map((l) => [l.postId, l.claims])).toEqual([
      [j1, { sub: c.jSub, profileId: c.jProfile, act: AGENT, access: { authScope: scope.split('.')[0], scopeAdmin: true }, aud: scope }],
      [a1, { sub: c.aSub, profileId: c.aProfile, act: AGENT, access: { authScope: scope }, aud: scope }],
    ]);
    // The first decision picked Austen's post; the second only answered, naming Jennifer's.
    expect(turnLines(scope, 'decision').map((l) => [l.postId, l.answers])).toEqual([[a1, undefined], [null, [j2]]]);
    // A decision is offered a pick and a message, and no tool that acts.
    const decisionRequests = turnLines(scope, 'request').filter((l) => l.step === 'decision');
    expect(decisionRequests.map((l) => l.tools)).toEqual([['take_up', 'mark_complete'], ['take_up', 'mark_complete']]);
    // The commit records whose claims it ran under: Austen's, in the turn that took up her post,
    // though Jennifer's second post was waiting too.
    const commits = entries.filter((e) => e.namespace === 'nebula.Galaxy.writeSource' && e.data?.instanceName === scope)
      .map((e) => [e.data!.path, (e.data!.recordedClaims as { sub: string }).sub, (e.data!.recordedClaims as { act?: { sub: string } }).act?.sub]);
    expect(commits).toEqual([['src/austen.txt', c.aSub, NEBULA_SUB]]);

    // What each agent message answers: the post its turn took up, and what the model named.
    const messages = await agentMessages(c.j, sub.resourceIds!);
    const value = (content: string) => messages.get(content)!.value as { answers?: string[] };
    expect(value('Done, Jennifer.').answers).toEqual([j1]);
    expect(value('Done, Austen.').answers).toEqual([a1]);
    expect(value('Jennifer, your file is written too.').answers).toEqual([j2]);
    expect(await c.waiting()).toEqual([]);
    c.dispose();
  });

  // Mutation: decide after every turn, waiting posts or not → the decision's request appears,
  // and the spare round becomes a second agent message.
  it('a lone post\'s turn ends with no decision', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    await c.seed([say('Here you go.'), say('a round only a needless decision would use')]);
    await c.j.postUserMessage('What does this app do?');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 15_000 });
    // A decision would follow the turn's final message, so the absence is read past an idle window.
    await new Promise((r) => setTimeout(r, 1200));
    expect(turnLines(scope, 'decision')).toEqual([]);
    // Nor a closing step: no post arrived while the turn ran. Mutation: close every turn → a
    // closing request follows the turn's own.
    expect(turnLines(scope, 'closing step')).toEqual([]);
    expect(turnLines(scope, 'request').map((l) => l.step)).toEqual(['turn']);
    expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1);
    c.dispose();
  });

  // Mutation: count `answers` on any message, whoever wrote it → Austen's message answers
  // Jennifer's post, and the first waiting list loses it.
  it('only the agent\'s own message answers a post: a person naming one leaves it waiting', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [j1, a1, agentMessage] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    // No script is seeded, so no turn runs and the posts simply wait.
    await post(c.j, j1, 'Please add a page.');
    await post(c.a, a1, 'I am answering that for you.', { answers: [j1] });
    expect(await c.waiting()).toEqual([j1, a1]);

    // The positive control: the agent's own message, naming Austen's post, answers it.
    await c.j.lmz.callAsync('GALAXY', scope,
      c.j.ctn<GalaxyTest>().commitAgentForTest(agentMessage, 'Thanks, Austen.', [a1]));
    expect(await c.waiting()).toEqual([j1]);
    c.dispose();
  });

  // MUTATIONS: read the thread under the root rather than `messages`, and the post at `chat`
  // waits and starts a turn. Read a thread the agent is refused as anything but empty, and the
  // post at `messages` still waits once the agent's grant is gone.
  it('reads the thread under messages: a post at chat never waits or starts a turn, and a thread the agent cannot read is empty, with a warning naming the node', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [atChat, atMessages] = [crypto.randomUUID(), crypto.randomUUID()];
    const elsewhere = await c.j.resources.transaction({
      [atChat]: { op: 'create', typeName: '_ChatMessage', nodeId: CHAT_NODE_ID, value: { content: 'Written beside the thread.' } },
    });
    expect(elsewhere.kind).toBe('committed');
    // No script is seeded, so the post at `messages` waits, the positive control.
    await post(c.j, atMessages, 'Please add a page.');
    expect(await c.waiting()).toEqual([atMessages]);
    const started = entries.filter((e) => e.namespace === 'nebula.Galaxy.trigger' && e.message.endsWith('turn starts'));
    expect(started.map((e) => e.data?.resourceId)).toEqual([atMessages]);

    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().resources.orgTree().revokePermission(CHAT_NODE_ID, NEBULA_SUB));
    entries = [];
    expect(await c.waiting()).toEqual([]);
    expect(entries.filter((e) => e.namespace === 'nebula.Galaxy.thread' && e.level === 'warn').map((e) => e.data?.nodeId)).toEqual([MESSAGES_NODE_ID]);
    c.dispose();
  });
});

describe('a decision may pick only a post it was offered', () => {
  // Mutation: pass the model's id on without checking it against the waiting posts → a turn
  // starts on a post already answered, and then on the agent's own message.
  it('a pick of an answered post, of the agent\'s own message, or of a resource that is no post, is refused and starts no turn', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1, a2] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([
      { __delayMs: 1500 }, say('A draft for Jennifer.'), say('Done, Jennifer.'),
      // Austen's post waits; the decision names Jennifer's, which "Done, Jennifer." answered.
      call('take_up', { postId: j1 }),
    ]);
    await post(c.j, j1, 'First request.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Austen\'s request.');
    await vi.waitFor(() => expect(turnLines(scope, 'decision')).toHaveLength(1), { timeout: 20_000 });
    expect(turnLines(scope, 'decision').map((l) => [l.postId, l.refusedPick])).toEqual([[null, j1]]);

    // A second decision, which names the agent's own message. Jennifer's list holds it once the
    // batch its commit's message started is answered, which can come after the decision's line.
    let agentMessage: (Snapshot & { id: string }) | undefined;
    await vi.waitFor(async () => {
      agentMessage = [...(await agentMessages(c.j, sub.resourceIds!)).values()][0];
      expect(agentMessage).toBeDefined();
    }, { timeout: 10_000 });
    const agentMessageId = sub.resourceIds!.find((id) => id !== j1 && id !== a1)!;
    expect(agentMessage!.meta.recordedClaims.sub).toBe(NEBULA_SUB);
    await c.seed([say('Hello again, Austen.'), call('take_up', { postId: agentMessageId })]);
    await post(c.a, a2, 'Hello?');
    await vi.waitFor(() => expect(turnLines(scope, 'decision')).toHaveLength(2), { timeout: 20_000 });
    expect(turnLines(scope, 'decision')[1]).toMatchObject({ postId: null, refusedPick: agentMessageId });
    // A third decision, which names the node its posts sit on: a resource, and no post.
    const a3 = crypto.randomUUID();
    await c.seed([say('Hello a third time.'), call('take_up', { postId: MESSAGES_NODE_ID })]);
    await post(c.a, a3, 'Still there?');
    await vi.waitFor(() => expect(turnLines(scope, 'decision')).toHaveLength(3), { timeout: 20_000 });
    expect(turnLines(scope, 'decision')[2]).toMatchObject({ postId: null, refusedPick: MESSAGES_NODE_ID });
    // Three turns took a post up, one for each post that started one. No refused pick did.
    expect(turnLines(scope, 'took up').map((l) => l.postId)).toEqual([j1, a2, a3]);
    c.dispose();
  });
});

describe('a turn that ends after posts arrived mid-turn closes by reading them', () => {
  // Mutations: skip the closing step → no line, and the turn's draft is its message; send the
  // step the loop's tools → its request lists `write_file`; drop the posts the closing message
  // names → Austen's post still waits, and a decision uses the spare round.
  it('a closing message that names both posts answers both, and no decision follows', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([
      { __delayMs: 1500 }, say('A draft for Jennifer.'),
      call('mark_complete', { message: 'Done, Jennifer. Austen, yours conflicts with it, so I held it.', answers: [a1] }),
      say('a round only a needless decision would use'),
    ]);
    await post(c.j, j1, 'Sort by when items were added.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Sort by name instead.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 1200));

    // The step names the post that arrived, and is offered a message and nothing that acts.
    expect(turnLines(scope, 'closing step').map((l) => [l.postId, l.posts])).toEqual([[j1, [a1]]]);
    expect(turnLines(scope, 'request').map((l) => [l.step, l.tools])).toEqual([
      ['turn', CODEGEN_TOOLS.map((tool) => tool.function.name)],
      ['closing', ['mark_complete']],
    ]);
    // Its message replaced the draft, and answers the post the turn took up and the one it named.
    const messages = await agentMessages(c.j, sub.resourceIds!);
    expect([...messages.keys()]).toEqual(['Done, Jennifer. Austen, yours conflicts with it, so I held it.']);
    expect(messages.values().next().value!.value).toMatchObject({ answers: [j1, a1] });
    expect(await c.waiting()).toEqual([]);
    expect(turnLines(scope, 'decision')).toEqual([]);
    c.dispose();
  });

  // Mutation: count every post the closing step read as answered → nothing waits, no decision
  // runs, and Austen's post is never taken up.
  it('a closing message that names only the turn\'s own post leaves the other waiting, and a decision takes it up', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([
      { __delayMs: 1500 }, say('A draft for Jennifer.'), say('Done, Jennifer.'),
      call('take_up', { postId: a1 }), say('Done, Austen.'),
    ]);
    await post(c.j, j1, 'Sort by when items were added.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Add a search box.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(2), { timeout: 20_000 });

    expect(turnLines(scope, 'closing step').map((l) => l.posts)).toEqual([[a1]]);
    expect(turnLines(scope, 'decision').map((l) => l.postId)).toEqual([a1]);
    expect(turnLines(scope, 'took up').map((l) => l.postId)).toEqual([j1, a1]);
    const messages = await agentMessages(c.j, sub.resourceIds!);
    expect((messages.get('Done, Jennifer.')!.value as { answers?: string[] }).answers).toEqual([j1]);
    expect((messages.get('Done, Austen.')!.value as { answers?: string[] }).answers).toEqual([a1]);
    c.dispose();
  });
});

describe('a closing step that names a post and writes no message', () => {
  // Mutation: take the posts a wordless closing step names as answered → Austen's post is
  // answered by a draft written before the model saw it, and no decision takes it up.
  it('answers nothing more: the turn\'s own reply stands, and the named post waits for a decision', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([
      { __delayMs: 1500 }, say('A draft for Jennifer.'),
      call('mark_complete', { answers: [a1] }),
      call('take_up', { postId: a1 }), say('Done, Austen.'),
    ]);
    await post(c.j, j1, 'Sort by when items were added.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Add a search box.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(2), { timeout: 20_000 });

    expect(turnLines(scope, 'closing step').map((l) => l.posts)).toEqual([[a1]]);
    const messages = await agentMessages(c.j, sub.resourceIds!);
    expect((messages.get('A draft for Jennifer.')!.value as { answers?: string[] }).answers).toEqual([j1]);
    expect(turnLines(scope, 'decision').map((l) => l.postId)).toEqual([a1]);
    expect((messages.get('Done, Austen.')!.value as { answers?: string[] }).answers).toEqual([a1]);
    c.dispose();
  });
});

describe('each source commit names whose authority it used', () => {
  // Mutations: leave the claims off a tool call's record → the entry has no `claims`; record the
  // full projection → `access` and `aud` reach every subscriber; commit a turn's write as the
  // person alone → the committer is Austen; commit every write as the agent → her direct write
  // names the agent as its committer.
  it('a turn\'s write records the post and the claims it ran under, and its commit names the person and the agent; a direct write names its caller alone', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const a1 = crypto.randomUUID();
    const head = () => c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().headCommitForTest()) as Promise<{ oid: string; author: string; committer: string }>;
    await c.seed([
      call('write_file', { path: 'src/austen.txt', content: 'asked for by Austen' }),
      call('mark_complete', { message: 'Done, Austen.' }),
    ]);
    await post(c.a, a1, 'Write me a file.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 15_000 });

    // The record on the agent's message: which post the call acted for, and the claims it ran
    // under, whole, as a snapshot's `meta.recordedClaims` holds them (ADR-016).
    const reply = (await agentMessages(c.j, sub.resourceIds!)).get('Done, Austen.')!;
    const [write] = (await callsOf(c.j, scope, reply)) as Array<{ name: string; messageSnapshot?: { id: string; validFrom: string }; claims?: object; result?: { oid?: string } }>;
    expect(write!.messageSnapshot?.id).toBe(a1);
    expect(write!.claims).toEqual({ sub: c.aSub, profileId: c.aProfile, act: AGENT, access: { authScope: scope }, aud: scope });
    // The commit that call made: Austen's authority, the agent's hand.
    const turnCommit = await head();
    expect(turnCommit.oid).toBe(write!.result!.oid);
    expect(turnCommit.author).toBe(`${c.aProfile}@profiles.lumenize.invalid`);
    expect(turnCommit.committer).toBe('agent@lumenize.invalid');

    // Austen's own direct write: she is both.
    const direct = await c.a.lmz.callAsync('GALAXY', scope, c.a.ctn<Galaxy>().writeSource('src/direct.txt', 'by hand')) as { oid: string };
    const directCommit = await head();
    expect(directCommit.oid).toBe(direct.oid);
    expect(directCommit.author).toBe(`${c.aProfile}@profiles.lumenize.invalid`);
    expect(directCommit.committer).toBe(`${c.aProfile}@profiles.lumenize.invalid`);
    c.dispose();
  });
});

describe('a post whose turn an eviction cut off', () => {
  // The post, the claims its write recorded and the turn's row are in storage, so nothing is lost
  // with the isolate. Mutations: keep the claims a turn acts under in a map in memory → the reset
  // empties it and the write is refused; wake nothing when a Client reconnects → no turn goes on.
  it('is continued once a Client reconnects, under its own poster\'s recorded claims', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const j1 = crypto.randomUUID();
    await c.seed([
      call('write_file', { path: 'src/wishlist.txt', content: 'asked for by Jennifer, before the reset' }),
      call('mark_complete', { message: 'Jennifer, your wishlist is built.' }),
    ]);
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().holdModelCallForTest(1));
    await post(c.j, j1, 'Build me a wishlist.');
    await vi.waitFor(() => expect(entries.some((e) => e.namespace === 'nebula.GalaxyTest.hold' && e.data?.instanceName === scope)).toBe(true), { timeout: 15_000 });

    // The Galaxy is reset mid-turn: its storage stays, and everything it held in memory goes,
    // the held model call and the latch among them.
    await (runInDurableObject as any)(env.GALAXY.getByName(scope), (_instance: unknown, ctx: DurableObjectState) => { ctx.abort('an eviction, in a test'); })
      .catch(() => { /* the abort rejects the call that made it */ });
    await vi.waitFor(() => { expect(c.j.connectionState).toBe('connected'); expect(c.a.connectionState).toBe('connected'); }, { timeout: 15_000 });
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 20_000 });

    // The one turn was taken up before the reset, and the wake went on with it.
    expect(turnLines(scope, 'took up').map((l) => [l.postId, l.claims])).toEqual([
      [j1, { sub: c.jSub, profileId: c.jProfile, act: AGENT, access: { authScope: scope.split('.')[0], scopeAdmin: true }, aud: scope }],
    ]);
    const built = (await agentMessages(c.j, sub.resourceIds!)).get('Jennifer, your wishlist is built.')!;
    expect((built.value as { answers?: string[] }).answers).toEqual([j1]);
    expect((await callsOf(c.j, scope, built)).filter((tc) => tc.name === 'write_file').map((tc) => [tc.messageSnapshot?.id, tc.claims?.sub, tc.error])).toEqual([[j1, c.jSub, undefined]]);
    const commits = entries.filter((e) => e.namespace === 'nebula.Galaxy.writeSource' && e.data?.instanceName === scope)
      .map((e) => [e.data!.path, (e.data!.recordedClaims as { sub: string }).sub, (e.data!.recordedClaims as { act?: { sub: string } }).act?.sub]);
    expect(commits).toEqual([['src/wishlist.txt', c.jSub, NEBULA_SUB]]);
    expect(await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().readSource('src/wishlist.txt'))).toBe('asked for by Jennifer, before the reset');
    expect(await c.waiting()).toEqual([]);
    c.dispose();
  });
});

describe('a turn the generation deadline cuts off', () => {
  // Mutations: start a decision when the deadline cuts a turn off → a decision's request follows
  // the deadline; leave the cut-off turn without a message → its post still waits, and the
  // decision after Austen's second post takes it up again.
  it('ends in our own line answering its post, starts no decision, and its post is never taken up again', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1, a2] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().setGenerationDeadlineForTest(800));
    await c.seed([{ __delayMs: 60_000 }]);
    await post(c.j, j1, 'A request whose turn hangs.');
    await post(c.a, a1, 'Sent while it hangs.');
    const cutOff = () => entries.findIndex((e) => e.namespace === 'nebula.Galaxy.trigger' && e.message === 'turn failed: generation exceeded the deadline');
    await vi.waitFor(() => expect(cutOff()).toBeGreaterThan(-1), { timeout: 10_000 });
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 10_000 });
    const [cut] = [...(await agentMessages(c.j, sub.resourceIds!)).values()];
    expect(cut!.value).toEqual({ content: DEADLINE, answers: [j1] });
    expect((await turnSummaryOf(c.j, cut!.id))!.stop).toBe('deadline');
    // Past the deadline the latch is free and Austen's post still waits, with nothing started.
    await new Promise((r) => setTimeout(r, 600));
    expect(turnLines(scope, 'request').filter((l) => l.step === 'decision')).toEqual([]);
    expect(await c.waiting()).toEqual([a1]);

    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().setGenerationDeadlineForTest(60_000));
    await c.seed([
      say('Reply to the second.'),
      call('take_up', { postId: a1 }), say('Reply to the first.'),
      call('take_up', { postId: j1 }), say('a second turn on the cut-off post'),
    ]);
    await post(c.a, a2, 'A second post from Austen.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(3), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 600));
    expect(turnLines(scope, 'took up').map((l) => l.postId)).toEqual([j1, a2, a1]);
    expect(turnLines(scope, 'decision').map((l) => l.postId)).toEqual([a1]);
    c.dispose();
  });
});

describe('the agent invites, under the claims of the post its turn took up', () => {
  // Mutations: send an admin invite through the node invite, which asks for no bit → the invitee
  // is a plain member; post the handler's message under the call it answers in, the inviter's →
  // it records Jennifer and starts a turn of its own.
  it('for an admin of the app, a collaborator invite and an admin invite both land, and only the admin invite\'s result is posted', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [collaborator, admin] = [someone(), someone()];
    await c.seed([
      call('invite', { email: collaborator }),
      call('invite', { email: admin, scopeAdmin: true }),
      call('mark_complete', { message: 'Both invites are on their way.' }),
    ]);
    await c.j.postUserMessage('Invite a collaborator and an admin.');
    // The turn's message, then the handler's post with the admin invite's result.
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(2), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 1200));

    const messages = await agentMessages(c.j, sub.resourceIds!);
    const calls = await callsOf(c.j, scope, messages.get('Both invites are on their way.')!);
    expect(calls.map((tc) => [tc.name, (tc.result as { as?: string } | undefined)?.as, tc.claims?.sub])).toEqual([
      ['invite', 'collaborator', c.jSub], ['invite', 'admin', c.jSub], ['mark_complete', undefined, undefined],
    ]);
    // A collaborator: a plain member of the app, and the admin of its `.dev` workspace.
    expect(await membershipsOf(collaborator)).toEqual([[scope, false], [`${scope}.dev`, true]]);
    // An admin: the app's admin bit.
    expect(await membershipsOf(admin)).toEqual([[scope, true], [`${scope}.dev`, true]]);
    // The handler's post is the agent's own and answers nothing, and no turn took it up: the only turn is the one on Jennifer's post.
    const outcome = messages.get(`${admin} is invited as an admin of this app. The email is on its way.`)!;
    expect(outcome.meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB });
    expect(outcome.meta.recordedClaims.act).toBeUndefined();
    expect('answers' in (outcome.value as object)).toBe(false);
    expect(turnLines(scope, 'took up')).toHaveLength(1);
    c.dispose();
  });

  // What we accept (the stored record's passage and dominion are as of posting): Morgan, an
  // admin of the app, asks for an invite, loses the admin bit at the Registry before the turn
  // reaches it, and the invite still lands, on the record as Morgan's with the agent as actor.
  // No product path demotes an admin yet, so the Registry's own method does it, as
  // `client-resources.test.ts` does. Morgan is an invited admin and not the account's founder:
  // demoting the founder leaves the account with no accepted founder, which refuses every
  // invite for a reason of its own. The mitigation for a customer who objects is a live check,
  // which would change this test on purpose.
  // Mutation, of the fixture: leave the demotion out → the Registry still shows the bit, and the
  // line that proves the demotion took reds.
  it('an invite lands under a record whose poster has lost the admin bit since posting', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const morganEmail = `morgan-${crypto.randomUUID().slice(0, 8)}@example.com`;
    await createSubject(new Browser(), scope, c.jToken, morganEmail, { scopeAdmin: true });
    const morgan = await createInvitedClient(
      StudioClientTest, new Browser(), scope, scope, morganEmail, CHAT_MESSAGE_ONTOLOGY_VERSION,
    );
    expect(morgan.payload.access?.scopeAdmin).toBe(true);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const friend = someone();
    const adminAt = async () => (await membershipsOf(morganEmail)).find(([at]) => at === scope)?.[1];
    expect(await adminAt()).toBe(true);
    await c.seed([{ __delayMs: 1500 }, call('invite', { email: friend }), call('mark_complete', { message: 'Invited.' })]);
    const m1 = await morgan.client.postUserMessage('Invite my friend as a collaborator.');
    await turnUnderWay(scope);
    await (env.AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME) as unknown as {
      setIdentityAdmin(sub: string, scopeAdmin: boolean, callerClaims: unknown): Promise<void>;
    }).setIdentityAdmin(morgan.payload.sub, false, c.j.claims);
    expect(await adminAt()).toBe(false);
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).has('Invited.')).toBe(true), { timeout: 20_000 });

    const [invite] = await callsOf(c.j, scope, (await agentMessages(c.j, sub.resourceIds!)).get('Invited.')!);
    expect([invite!.name, invite!.error, invite!.messageSnapshot?.id, invite!.claims?.sub]).toEqual(['invite', undefined, m1, morgan.payload.sub]);
    await vi.waitFor(async () => expect((await membershipsOf(friend)).map(([at]) => at)).toEqual([scope, `${scope}.dev`]), { timeout: 15_000 });
    // Nothing was posted about a failure: the turn's message is the agent's only one.
    expect([...(await agentMessages(c.j, sub.resourceIds!)).keys()]).toEqual(['Invited.']);
    morgan.client[Symbol.dispose]();
    c.dispose();
  });

  // Mutation: let an invite run under any waiting post whose poster is an admin → it runs under
  // Jennifer's, and Austen's friend is invited on Jennifer's authority.
  it('an invite in Austen\'s turn runs under Austen\'s claims, though Jennifer\'s post is waiting too, and is refused', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1, j2] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const friend = someone();
    await c.seed([
      { __delayMs: 1500 }, say('A draft for Jennifer.'), say('Done, Jennifer.'),
      call('take_up', { postId: a1 }),
      call('invite', { email: friend }),
      say('Austen, I cannot invite your friend: that needs an admin of the app.'),
      call('mark_complete', { message: 'Jennifer, noted.', answers: [j2] }),
    ]);
    await post(c.j, j1, 'First request.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Please invite my friend.');
    await post(c.j, j2, 'A second request, so my post is waiting while Austen\'s turn runs.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(3), { timeout: 20_000 });

    const reply = (await agentMessages(c.j, sub.resourceIds!)).get('Austen, I cannot invite your friend: that needs an admin of the app.')!;
    const [refused] = await callsOf(c.j, scope, reply);
    expect(refused).toMatchObject({ name: 'invite', error: NOT_AN_ADMIN });
    // The refused call still records whose claims it ran under. Mutation: record a failed
    // call without them → `messageSnapshot` and `claims` are absent.
    expect([refused.messageSnapshot?.id, refused.claims?.sub]).toEqual([a1, c.aSub]);
    expect(await membershipsOf(friend)).toEqual([]);
    c.dispose();
  });

  // Mutation: drop the Galaxy's own check → the invite passes the `messages` node's `admin` gate, the
  // facade refuses it after the turn has ended, and the handler posts that refusal: a second
  // agent message, after the turn's.
  it('an inviter with admin at the `messages` node and no dominion is refused within the turn, by the Galaxy\'s own check', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, c.aSub, 'admin'));
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const friend = someone();
    await c.seed([call('invite', { email: friend }), say('I cannot invite them: that needs an admin of the app.')]);
    await c.a.postUserMessage('Please invite my friend.');
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 15_000 });
    await new Promise((r) => setTimeout(r, 1500));

    const messages = await agentMessages(c.j, sub.resourceIds!);
    expect([...messages.keys()]).toEqual(['I cannot invite them: that needs an admin of the app.']);
    expect((await callsOf(c.j, scope, messages.values().next().value!))[0]).toMatchObject({ name: 'invite', error: NOT_AN_ADMIN });
    expect(await membershipsOf(friend)).toEqual([]);
    c.dispose();
  });

  // Mutations: let a member of an app invite into it, as a member of a Star may → Austen's direct
  // call lands and her friend is an admin of the workspace; drop the post a failed node invite
  // makes → nothing tells the chat that the invite she was acknowledged for never happened.
  it('a member of the app is refused at the facade, and a node invite the facade refuses is posted to the chat', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    // `admin` at every node the invite names, which is what its own door asks.
    for (const { nodeId } of COLLABORATOR_GRANTS) {
      await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().resources.orgTree().setPermission(nodeId, c.aSub, 'admin'));
    }
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [direct, viaNode] = [someone(), someone()];
    const refusal = `Inviting into the app "${scope}" needs dominion over it, which a member of it does not hold: ask one of its admins`;

    // Straight to the facade: the app rule, by its own message.
    await expect(c.a.lmz.callAsync('AUTH_FACADE', undefined, c.a.ctn<AuthFacade>().invite(scope, [{ email: direct }])))
      .rejects.toThrow(refusal);
    expect(await membershipsOf(direct)).toEqual([]);

    // Through the node invite, whose own gate is DAG `admin` at each node it names, which Austen holds: it
    // acknowledges, the facade refuses afterwards, and the Galaxy posts that as the agent.
    const ack = await c.a.lmz.callAsync('GALAXY', scope,
      c.a.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: viaNode, grants: COLLABORATOR_GRANTS }]));
    expect(ack).toEqual({ accepted: 1, errors: [] });
    await vi.waitFor(async () => expect((await agentMessages(c.j, sub.resourceIds!)).size).toBe(1), { timeout: 15_000 });
    const [[text, posted]] = [...(await agentMessages(c.j, sub.resourceIds!))];
    expect(text).toBe(`I could not invite ${viaNode}: ${refusal}`);
    expect(posted!.meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB });
    expect(await membershipsOf(viaNode)).toEqual([]);
    c.dispose();
  });
});

describe('the thread the agent reads', () => {
  /** An id that sorts after every random one, or before it. */
  const sortsLast = () => `ffffffff-${crypto.randomUUID().slice(9)}`;
  const sortsFirst = () => `00000000-${crypto.randomUUID().slice(9)}`;

  // The chat's size is the subject, which is why this runs here rather than against a running
  // stack: the real model would take a turn for each post.
  // Mutation: read only the first page of the query → the newest post is outside the thread, never
  // waits, and starts no turn.
  it('holds every post of a chat longer than one page of its query, so the newest is taken up', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    // Those before it are the agent's, written through real transactions, so none waits.
    const fill = 'x'.repeat(100_000);
    for (let written = 0; written <= QUERY_PAGE_BYTES; written += 5 * fill.length) {
      const ops: Record<string, { op: 'create'; typeName: string; nodeId: string; value: unknown }> = {};
      for (let i = 0; i < 5; i++) {
        ops[crypto.randomUUID()] = { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content: fill } };
      }
      const result = await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().writeAsAgentForTest(ops)) as TransactionResult;
      expect(result.ok, JSON.stringify(result)).toBe(true);
    }
    await c.seed([say('Got it.')]);
    // It sorts after every other id, so a cap by resource id would leave it out, as the old cap
    // by write order did.
    const newest = sortsLast();
    await post(c.j, newest, 'The newest message.');
    await vi.waitFor(() => expect(turnLines(scope, 'took up').map((l) => l.postId)).toEqual([newest]), { timeout: 20_000 });
    c.dispose();
  });

  // Mutation: drop `#thread()`'s sort → the waiting posts, and the history, come back in
  // resource-id order.
  it('reads posts whose ids sort against their write order in write order, for the waiting posts and the history', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [first, second] = [sortsLast(), sortsFirst()];
    // No script is seeded, so no turn runs and the posts simply wait.
    await post(c.j, first, 'Written first.');
    await post(c.a, second, 'Written second.');
    expect(await c.waiting()).toEqual([first, second]);

    // A third post starts a turn, and the two before it ride its history. The decision after it
    // answers both, so no further turn runs.
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().takeSeenMessagesForTest());
    await c.seed([say('Done.'), call('mark_complete', { message: 'Both answered.', answers: [first, second] })]);
    await post(c.j, crypto.randomUUID(), 'Written third.');
    await vi.waitFor(() => expect(turnLines(scope, 'decision')).toHaveLength(1), { timeout: 20_000 });
    const seen = await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().takeSeenMessagesForTest()) as Array<Array<{ content?: string }>>;
    const prompt = seen[0]!.map((m) => m.content ?? '').join('\n');
    expect(prompt.indexOf('Written first.')).toBeGreaterThan(-1);
    expect(prompt.indexOf('Written first.')).toBeLessThan(prompt.indexOf('Written second.'));
    c.dispose();
  });
});
