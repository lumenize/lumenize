/**
 * One turn answers every post that came, and does each thing under the claims of the post it is for.
 *
 * Two people share one chat: the app's owner, here Jennifer, and a collaborator holding `write`
 * at the `messages` node and no admin bit, here Austen. Every test drives real clients, real posts
 * and the real commit hook, with only the model scripted (`GalaxyTest.seedChatScriptForTest`).
 * That is why these run here rather than against a running stack: the real model cannot be made to
 * name one person's post for one call and the other's for the next, or be cut off between two chosen
 * lines, so a gate on any of those could not fail there. The evictions are here for a second reason:
 * a local stack's `ctx.abort()` wipes storage, where this lane's keeps it, as a deployed eviction
 * does. `studio-takes-in-new-posts` and `waiting-posts-answered` run the two-person scenes with the
 * real model. How a turn goes on is the shared code's, which `app-agent.test.ts` and
 * `agent-turn-parts.test.ts` hold on a Star. These hold that the Galaxy hands it the right parts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NEBULA_SUB, REGISTRY_INSTANCE_NAME } from '@lumenize/mesh/auth';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import { CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { postsOf, QUERY_PAGE_BYTES, ROOT_NODE_ID } from '@lumenize/resources';
import type { Galaxy } from '@lumenize/nebula';
import type { Snapshot, TransactionResult } from '@lumenize/resources';
import { universeAdminClient, createSubject, createInvitedClient, replyTo, turnCallsOf, turnSummaryOf } from '../../test-helpers';
import type { TurnCall } from '../../../src/participants';
import { evict } from './scripted-app';
import { call, calls, say } from './scripted-reply';
import { StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const uniqueScope = () => `hpt-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = postsOf(MESSAGES_NODE_ID);
const AGENT = { sub: NEBULA_SUB, profileId: NEBULA_SUB };

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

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
/** What a turn's reply says when it ran past its deadline. */
const DEADLINE = 'This ran past the time I am allowed, so I stopped. What I saved is kept: ask again and I will carry on from it.';
/** What the Galaxy's own check tells a turn working for someone who is not an admin of the app. */
const NOT_AN_ADMIN = 'Inviting into this app needs one of its admins, and whoever wrote the post this call names is not one. Say so, and ask an admin in the chat to ask for the invite.';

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

/** Resolve once a turn of `scope`'s has asked the model, so that a post sent next comes while it runs. */
const turnUnderWay = (scope: string) =>
  vi.waitFor(() => { expect(new Set(turnLines(scope, 'request').map((l) => JSON.stringify(l.posts))).size).toBeGreaterThanOrEqual(1); }, { timeout: 15_000 });

/** What one turn answers, by its reply: each of the agent's posts that names posts, oldest first. */
const answeredBy = async (client: StudioClientTest, ids: readonly string[]) =>
  [...(await agentMessages(client, ids)).values()].sort((x, y) => (x.meta.validFrom < y.meta.validFrom ? -1 : 1)).map(({ value }) => (value as { answers?: string[] }).answers ?? []);

/** The Galaxy's `nebula.Galaxy.turn` lines of one kind at `scope`, in order. */
const turnLines = (scope: string, message: string): Array<Record<string, unknown>> => entries
  .filter((e) => e.namespace === 'nebula.Galaxy.turn' && e.message === message && e.data?.instanceName === scope)
  .map((e) => e.data!);

describe('one turn does what two people ask, each thing under its own poster\'s claims', () => {
  // Mutation: run every call under the turn's first post → Austen's file has Jennifer as its author, her
  // friend is invited, and her code runs in Jennifer's Studio.
  it('takes in Austen\'s post as it runs for Jennifer, and answers both with one reply', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using js = c.j.resources.subscribeCurrent(chatQuery); await js.ready;
    using as = c.a.resources.subscribeCurrent(chatQuery); await as.ready;
    const ran: string[] = [];
    c.j.setRunInTab(async () => { ran.push('jennifer'); return { ok: true, value: 1 }; });
    c.a.setRunInTab(async () => { ran.push('austen'); return { ok: true, value: 2 }; });
    const [forAusten, forJennifer] = [someone(), someone()];
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([
      { __delayMs: 1500 }, call('read_file', { path: 'src/App.vue' }),
      calls([
        ['write_file', { postSaying: 'a file of my own', path: 'src/austen.txt', content: 'asked for by Austen' }],
        ['write_file', { postSaying: 'shared lists', path: 'src/jennifer.txt', content: 'asked for by Jennifer' }],
        ['invite', { postSaying: 'a file of my own', email: forAusten }],
        ['invite', { postSaying: 'shared lists', email: forJennifer }],
        ['run_in_tab', { postSaying: 'a file of my own', tab: 'Studio', code: 'return 1' }],
      ]),
      call('mark_complete', { message: 'Jennifer, your page is there. Austen, so is your file.' }),
    ]);
    await post(c.j, j1, 'Add a shared lists page, and invite my friend.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Can I get a file of my own, and invite my friend?');
    const reply = await replyTo(c.j, a1);

    expect(reply.value).toEqual({ content: 'Jennifer, your page is there. Austen, so is your file.', answers: [j1, a1] });
    expect(turnLines(scope, 'turn took in new posts').map((l) => l.new)).toEqual([[a1]]);
    const claimsOf = { [a1]: { sub: c.aSub, profileId: c.aProfile, act: AGENT, access: { authScope: scope }, aud: scope },
      [j1]: { sub: c.jSub, profileId: c.jProfile, act: AGENT, access: { authScope: scope.split('.')[0], scopeAdmin: true }, aud: scope } };
    const made = await callsOf(c.j, scope, reply);
    expect(made.map((tc) => [tc.name, tc.messageSnapshot?.id, tc.claims, tc.error])).toEqual([
      ['read_file', j1, claimsOf[j1], undefined],
      ['write_file', a1, claimsOf[a1], undefined], ['write_file', j1, claimsOf[j1], undefined],
      ['invite', a1, claimsOf[a1], NOT_AN_ADMIN], ['invite', j1, claimsOf[j1], undefined],
      ['run_in_tab', a1, claimsOf[a1], undefined],
      ['mark_complete', undefined, undefined, undefined],
    ]);
    expect(ran).toEqual(['austen']);
    expect(await membershipsOf(forAusten)).toEqual([]);
    await vi.waitFor(async () => { expect((await membershipsOf(forJennifer)).map(([at]) => at)).toEqual([scope, `${scope}.dev`]); }, { timeout: 15_000 });
    // Each commit names the person its call was for, and the agent as the one who made it.
    const commits = entries.filter((e) => e.namespace === 'nebula.Galaxy.writeSource' && e.data?.instanceName === scope)
      .map((e) => [e.data!.path, (e.data!.recordedClaims as { sub: string }).sub, (e.data!.recordedClaims as { act?: { sub: string } }).act?.sub]);
    expect(commits).toEqual([['src/austen.txt', c.aSub, NEBULA_SUB], ['src/jennifer.txt', c.jSub, NEBULA_SUB]]);
    expect(await c.waiting()).toEqual([]);
    expect(turnLines(scope, 'turn started')).toHaveLength(1);
    c.dispose();
  });
});

describe('which posts wait for an answer', () => {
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

  // MUTATIONS: read the thread under the root rather than `messages`, and the post at `chat` waits and
  // starts a turn. Read a chat the agent is refused as an empty one, and no error says so.
  it('are those under messages, and a chat the agent cannot read is an error and never an empty chat', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [atChat, atMessages] = [crypto.randomUUID(), crypto.randomUUID()];
    const elsewhere = await c.j.resources.transaction({
      [atChat]: { op: 'create', typeName: '_ChatMessage', nodeId: CHAT_NODE_ID, value: { content: 'Written beside the chat.' } },
    });
    expect(elsewhere.kind).toBe('committed');
    // No script is seeded, so the post at `messages` waits, the positive control.
    await post(c.j, atMessages, 'Please add a page.');
    expect(await c.waiting()).toEqual([atMessages]);

    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().resources.orgTree().revokePermission(CHAT_NODE_ID, NEBULA_SUB));
    await expect(c.waiting()).rejects.toThrow(/permission required/);
    // The next post brings the grant back, and its turn answers the one before it too.
    await c.seed([say('Added.')]);
    const next = crypto.randomUUID();
    await post(c.j, next, 'And a second one.');
    expect((await replyTo(c.j, next)).value).toEqual({ content: 'Added.', answers: [atMessages, next] });
    c.dispose();
  });

  // Mutation: let the throw out of the commit hook → the post is stored and its Client is told that it
  // failed, so the person posts it again.
  it('are stored even where no turn could be started for them, and our log says so once', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const faults = (f: object) => c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().setStoreFaultsForTest(f));
    await c.seed([say('Here you go.')]);
    await faults({ postRead: true });
    const [j1, j2] = [crypto.randomUUID(), crypto.randomUUID()];
    await post(c.j, j1, 'A post whose turn could not start.');
    const errors = entries.filter((e) => e.level === 'error' && (e.data?.name === scope || e.data?.instanceName === scope));
    expect(errors.map((e) => [e.namespace, e.message, (e.data!.error as Error).message])).toEqual([['nebula.Galaxy.trigger', 'a post was not taken up', 'injected post read failure (test)']]);
    await faults({});
    await post(c.j, j2, 'The next one.');
    expect((await replyTo(c.j, j1)).value).toEqual({ content: 'Here you go.', answers: [j1, j2] });
    c.dispose();
  });
});

describe('which posts the agent answers where two people are in the chat', { timeout: 60_000 }, () => {
  /** The cast, with a name on each Profile, and what Clef 2 is asked. */
  async function inCompany(scope: string) {
    const c = await cast(scope);
    await c.j.patchMyProfile({ nickname: 'Jennifer' });
    await c.a.patchMyProfile({ nickname: 'Austen' });
    const galaxy = () => c.j.ctn<GalaxyTest>();
    return {
      ...c,
      clef: (...answers: Array<number | { status: number }>) => c.j.lmz.callAsync('GALAXY', scope, galaxy().scriptClefForTest(answers)),
      clefAsked: () => c.j.lmz.callAsync('GALAXY', scope, galaxy().clefAskedForTest()) as Promise<string[]>,
    };
  }
  const passedOver = (scope: string, id: string) =>
    vi.waitFor(() => { expect(turnLines(scope, 'post passed over').map((l) => l.post)).toContain(id); }, { timeout: 15_000 });

  // The model is scripted for one turn, so a turn that began for the first post would use it up.
  // MUTATIONS: hand back every post → the first is answered. Show a page the turn before the choice is
  // made → a chunk names the first post. Leave out the line on posts for someone else.
  it('a post for someone else starts nothing a page can see, and the next turn reads it and is told it was not for the agent', async () => {
    const scope = uniqueScope();
    const c = await inCompany(scope);
    using js = c.j.resources.subscribeCurrent(chatQuery); await js.ready;
    const heard: Array<string | undefined> = [];
    c.j.onStreamChunk((_stream, _text, of) => { heard.push(of); });
    await c.clef(0.29, 0.3);
    await c.seed([say('The header is green.')]);
    const [toAusten, toAgent] = [crypto.randomUUID(), crypto.randomUUID()];
    await post(c.j, toAusten, 'Austen, can you check the wording?');
    await passedOver(scope, toAusten);
    expect((await agentMessages(c.j, js.resourceIds!)).size).toBe(0);

    await post(c.a, toAgent, 'make the header green');
    expect((await replyTo(c.j, toAgent)).value).toEqual({ content: 'The header is green.', answers: [toAgent] });
    expect(new Set(heard)).toEqual(new Set([toAgent]));
    // Austen's grant names no Profile here, so nobody knows their name until they post.
    expect(await c.clefAsked()).toEqual([
      ['A group chat where people build an app called app together with an AI agent.', 'People in it: "Jennifer", someone who has given no name yet.', 'The agent, which writes the app for them: "Lumenize".', '',
        '"Jennifer": Austen, can you check the wording?'].join('\n'),
      expect.stringMatching(/^People in it: "Jennifer", "Austen"\.$[^]*\n"Jennifer": Austen, can you check the wording\?\n"Austen": make the header green$/m),
    ]);
    const [sent] = await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().takeSeenMessagesForTest()) as Array<Array<{ content: string }>>;
    const read = sent!.map(({ content }) => content).join('\n');
    expect(read).toContain(`(post ${toAusten}): Austen, can you check the wording?`);
    expect(read).toContain('Any other post that you have not answered was for someone else in the chat. Do not answer it.');
    expect(read).toContain(`Answer these posts: ${toAgent}`);
    c.dispose();
  });

  // MUTATIONS: say the same words mid-turn as at its start → they cover the post the turn began with; have
  // a turn answer every post it takes in; name the first posts alone to a page → it never says the second was read.
  it('a post for someone else that comes mid-turn is shown to the model and told apart, and the reply does not answer it', async () => {
    const scope = uniqueScope();
    const c = await inCompany(scope);
    await c.clef(1, 0);
    await c.seed([{ __delayMs: 1500 }, call('read_file', { path: 'src/App.vue' }), say('The header is green.')]);
    const [toAgent, toAusten] = [crypto.randomUUID(), crypto.randomUUID()];
    using js = c.j.resources.subscribeCurrent(chatQuery); await js.ready;
    const read = new Set<string>();
    c.j.onStreamChunk((_stream, _text, _of, posts) => { read.add(JSON.stringify(posts)); });
    await post(c.j, toAgent, 'make the header green');
    await turnUnderWay(scope);
    await post(c.j, toAusten, 'Austen, can you check the wording?');
    expect((await replyTo(c.j, toAgent)).value).toEqual({ content: 'The header is green.', answers: [toAgent] });
    // What the page heard was read, call by call. The chunks before the first call name none.
    expect([...read].filter(Boolean).map((posts) => JSON.parse(posts))).toEqual([[toAgent], [toAgent, toAusten]]);
    const [first, second] = await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().takeSeenMessagesForTest()) as Array<Array<{ content: string }>>;
    expect(JSON.stringify(first)).not.toContain('was for someone else');
    const came = second!.map(({ content }) => content).filter((content) => content?.startsWith?.('These posts came while you worked'));
    expect(came).toHaveLength(1);
    expect(came[0]).toContain(`(post ${toAusten}): Austen, can you check the wording?`);
    expect(came[0]).toMatch(/\n\nAny other new post was for someone else in the chat\. Do not answer it\.$/);
    c.dispose();
  });

  // MUTATION: take a failed call for a no → nobody answers, and nothing says so.
  it('a post is answered where Clef 2 gives no chance', async () => {
    const scope = uniqueScope();
    const c = await inCompany(scope);
    await c.clef({ status: 500 });
    await c.seed([say('Here.')]);
    const j1 = crypto.randomUUID();
    await post(c.j, j1, 'Austen, can you check the wording?');
    expect((await replyTo(c.j, j1)).value).toEqual({ content: 'Here.', answers: [j1] });
    expect(await c.clefAsked()).toHaveLength(1);
    c.dispose();
  });

  // Clef 2 would say no to each, so an answer comes from the tag.
  // MUTATION: leave a tag out of the list → its post is passed over.
  it.each(['@agent', '@Lumenize', '@luminize', '@NEBULA'])('a post that tags it by %s is answered, with nothing asked', async (tag) => {
    const scope = uniqueScope();
    const c = await inCompany(scope);
    await c.clef(0);
    await c.seed([say('Here.')]);
    const j1 = crypto.randomUUID();
    await post(c.j, j1, `${tag} Austen likes it, do you?`);
    expect((await replyTo(c.j, j1)).value).toEqual({ content: 'Here.', answers: [j1] });
    expect(await c.clefAsked()).toEqual([]);
    c.dispose();
  });

  // MUTATION: ask Clef 2 about every post with no tag → a person who builds alone is left with no answer.
  it('every post of someone alone in the chat is answered, with nothing asked', async () => {
    const scope = uniqueScope();
    const c = await inCompany(scope);
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().resources.orgTree().revokePermission(MESSAGES_NODE_ID, c.aSub));
    await c.clef(0);
    await c.seed([say('Here.')]);
    const j1 = crypto.randomUUID();
    await post(c.j, j1, 'good night');
    expect((await replyTo(c.j, j1)).value).toEqual({ content: 'Here.', answers: [j1] });
    expect(await c.clefAsked()).toEqual([]);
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

describe('every post ends up in the answers of one agent\'s post, and nobody posts again', { timeout: 60_000 }, () => {
  const back = (c: Awaited<ReturnType<typeof cast>>) => vi.waitFor(() => { expect([c.j.connectionState, c.a.connectionState]).toEqual(['connected', 'connected']); }, { timeout: 15_000 });
  const reset = (c: Awaited<ReturnType<typeof cast>>, scope: string, at: 'before the model' | 'as a turn ends') =>
    c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().resetAtForTest(at));
  const hold = (c: Awaited<ReturnType<typeof cast>>, scope: string, nth: number) =>
    c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().holdModelCallForTest(nth));
  const held = (scope: string) => vi.waitFor(() => { expect(entries.some((e) => e.namespace === 'nebula.GalaxyTest.hold' && e.data?.instanceName === scope)).toBe(true); }, { timeout: 15_000 });

  // Mutation: begin the run before the record of the turn is stored → the restart finds no turn, and the
  // post waits until someone posts again.
  it('where a restart comes after a post is stored and before the model is called', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    await c.seed([say('Your wishlist is built.')]);
    await reset(c, scope, 'before the model');
    const j1 = crypto.randomUUID();
    await post(c.j, j1, 'Build me a wishlist.');
    await vi.waitFor(() => { expect(turnLines(scope, 'turn taken up again')).toHaveLength(1); }, { timeout: 15_000 });
    await back(c);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    expect((await replyTo(c.j, j1)).value).toEqual({ content: 'Your wishlist is built.', answers: [j1] });
    await vi.waitFor(async () => expect(await answeredBy(c.j, sub.resourceIds!)).toEqual([[j1]])); // `sub` can hear a reply after `replyTo` has read it
    c.dispose();
  });

  // Austen's turn is stored as Jennifer's ends, and the restart comes before it has begun.
  // Mutation: store a turn only as its run begins → her post waits until someone posts again.
  it('where a restart comes as the turn before it ends', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([say('Done, Jennifer.'), say('Done, Austen.')]);
    await hold(c, scope, 1);
    await post(c.j, j1, 'Sort by date.');
    await held(scope);
    await post(c.a, a1, 'Add a search box.');
    await reset(c, scope, 'as a turn ends');
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().releaseForTest());
    await vi.waitFor(() => { expect(turnLines(scope, 'turn taken up again')).toHaveLength(1); }, { timeout: 15_000 });
    await back(c);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    expect(turnLines(scope, 'turn started')).toHaveLength(1);
    expect((await replyTo(c.j, a1)).value).toEqual({ content: 'Done, Austen.', answers: [a1] });
    await vi.waitFor(async () => expect(await answeredBy(c.j, sub.resourceIds!)).toEqual([[j1], [a1]])); // `sub` can hear a reply after `replyTo` has read it
    c.dispose();
  });

  // Mutation: answer only the turn's first post with the line that says why → Austen's is left waiting.
  it('where the turn fails with two of them taken in', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.seed([{ __delayMs: 1500 }, call('read_file', { path: 'src/App.vue' }, 'Looking at the page.'), { __throws: { refused: true, message: 'refused by the script' } }]);
    await post(c.j, j1, 'Sort by date.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Add a search box.');
    const reply = await replyTo(c.j, a1);
    expect((reply.value as { answers: string[] }).answers).toEqual([j1, a1]);
    expect((reply.value as { content: string }).content).toMatch(/^Looking at the page\.\n\nThe AI model refused what I sent it, so I stopped\./);
    expect((await turnSummaryOf(c.j, reply.id))!.stop).toBe('model-refused');
    await new Promise((r) => setTimeout(r, 600));
    expect(turnLines(scope, 'turn started')).toHaveLength(1);
    c.dispose();
  });

  // Mutations: bring none of the chat's nodes back → the reply has nowhere to go. End the turn where its
  // chat is gone for a moment → no post answers Jennifer's.
  it.each([['messages', MESSAGES_NODE_ID], ['rounds', ROUNDS_NODE_ID], ['chat', CHAT_NODE_ID]])('where someone deletes the `%s` node while the turn runs', async (_, nodeId) => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const j1 = crypto.randomUUID();
    await c.seed([call('write_file', { path: 'src/lists.txt', content: 'lists' }), say('Your page is there.')]);
    await hold(c, scope, 2);
    await post(c.j, j1, 'Add a lists page.');
    await held(scope);
    await c.j.orgTree.deleteNode(nodeId);
    await vi.waitFor(async () => { expect(await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().nodeStandsForTest(nodeId))).toBe(true); });
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().releaseForTest());
    const reply = await replyTo(c.j, j1);
    expect(reply.value).toEqual({ content: 'Your page is there.', answers: [j1] });
    expect((await turnSummaryOf(c.j, reply.id))!).toMatchObject({ stop: 'no-tool-calls', rounds: 2, appliedPaths: ['src/lists.txt'] });
    expect(await c.waiting()).toEqual([]);
    c.dispose();
  });
});

describe('a post whose turn an eviction cut off', () => {
  // The post, the claims its write recorded and the turn's record are in storage, so nothing is lost
  // with the isolate. Mutation: keep the claims a turn acts under in a map in memory → the reset empties
  // it and the write is refused.
  it('is answered once the Galaxy is back, under its own poster\'s recorded claims', async () => {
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

    // The Galaxy is reset mid-turn: its storage stays, and everything it held in memory goes, the
    // held model call among it.
    await evict(scope);
    await vi.waitFor(() => { expect(c.j.connectionState).toBe('connected'); expect(c.a.connectionState).toBe('connected'); }, { timeout: 15_000 });
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const reply = await replyTo(c.j, j1);

    // The one turn began before the reset, and went on after it.
    expect([turnLines(scope, 'turn started').length, turnLines(scope, 'turn taken up again').length]).toEqual([1, 1]);
    expect(reply.value).toEqual({ content: 'Jennifer, your wishlist is built.', answers: [j1] });
    expect((await callsOf(c.j, scope, reply)).filter((tc) => tc.name === 'write_file').map((tc) => [tc.messageSnapshot?.id, tc.claims?.sub, tc.error])).toEqual([[j1, c.jSub, undefined]]);
    const commits = entries.filter((e) => e.namespace === 'nebula.Galaxy.writeSource' && e.data?.instanceName === scope)
      .map((e) => [e.data!.path, (e.data!.recordedClaims as { sub: string }).sub, (e.data!.recordedClaims as { act?: { sub: string } }).act?.sub]);
    expect(commits).toEqual([['src/wishlist.txt', c.jSub, NEBULA_SUB]]);
    expect(await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<Galaxy>().readSource('src/wishlist.txt'))).toBe('asked for by Jennifer, before the reset');
    expect(await c.waiting()).toEqual([]);
    c.dispose();
  });
});

describe('a turn that runs past its deadline', () => {
  // Mutation: leave the cut-off turn without a reply → its post still waits, and the next turn takes it up again.
  it('ends in our own line answering its post, which no turn takes up again, and the next post has a turn of its own', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    using sub = c.j.resources.subscribeCurrent(chatQuery); await sub.ready;
    const [j1, a1] = [crypto.randomUUID(), crypto.randomUUID()];
    await c.j.lmz.callAsync('GALAXY', scope, c.j.ctn<GalaxyTest>().setGenerationDeadlineForTest(800));
    await c.seed([{ __delayMs: 60_000 }, say('Done, Austen.')]);
    await post(c.j, j1, 'A request whose turn hangs.');
    await turnUnderWay(scope);
    await post(c.a, a1, 'Sent while it hangs.');
    const cut = await replyTo(c.j, j1);
    expect(cut.value).toEqual({ content: DEADLINE, answers: [j1] });
    expect(await turnSummaryOf(c.j, cut.id)).toMatchObject({ stop: 'deadline', detail: 'the turn ran past its 800 ms' });
    expect(turnLines(scope, 'turn failed: deadline')).toHaveLength(1);

    expect((await replyTo(c.j, a1)).value).toEqual({ content: 'Done, Austen.', answers: [a1] });
    expect(turnLines(scope, 'turn started').map((l) => l.posts)).toEqual([[j1], [a1]]);
    await vi.waitFor(async () => expect(await answeredBy(c.j, sub.resourceIds!)).toEqual([[j1], [a1]])); // `sub` can hear a reply after `replyTo` has read it
    c.dispose();
  });
});

describe('the agent invites, under the claims of the post its call is for', () => {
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
    // The handler's post is the agent's own and answers nothing, and no turn began on it: the only turn is the one on Jennifer's post.
    const outcome = messages.get(`${admin} is invited as an admin of this app. The email is on its way.`)!;
    expect(outcome.meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB });
    expect(outcome.meta.recordedClaims.act).toBeUndefined();
    expect('answers' in (outcome.value as object)).toBe(false);
    expect(turnLines(scope, 'turn started')).toHaveLength(1);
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

describe('the chat the agent reads', () => {
  /** An id that sorts after every random one, or before it. */
  const sortsLast = () => `ffffffff-${crypto.randomUUID().slice(9)}`;
  const sortsFirst = () => `00000000-${crypto.randomUUID().slice(9)}`;

  // The chat's size is the subject, which is why this runs here rather than against a running
  // stack: the real model would take a turn for each post.
  // Mutation: read only the first page of the query → the newest post is outside the chat, never
  // waits, and starts no turn.
  it('holds every post of a chat longer than one page of its query, so the newest has a turn', async () => {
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
    // It sorts after every other id, so a cap by resource id would leave it out.
    const newest = sortsLast();
    await post(c.j, newest, 'The newest message.');
    await vi.waitFor(() => expect(turnLines(scope, 'turn replied').map((l) => l.posts)).toEqual([[newest]]), { timeout: 20_000 });
    c.dispose();
  });

  // Mutation: leave the posts in the order the query answers → they come back by resource id.
  it('is in the order its posts were written, whatever their ids', async () => {
    const scope = uniqueScope();
    const c = await cast(scope);
    const [first, second, third] = [sortsLast(), sortsFirst(), crypto.randomUUID()];
    // No script is seeded, so no turn runs and the posts simply wait.
    await post(c.j, first, 'Written first.');
    await post(c.a, second, 'Written second.');
    expect(await c.waiting()).toEqual([first, second]);
    await c.seed([say('Done.')]);
    await post(c.j, third, 'Written third.');
    expect((await replyTo(c.j, third)).value).toEqual({ content: 'Done.', answers: [first, second, third] });
    c.dispose();
  });
});
