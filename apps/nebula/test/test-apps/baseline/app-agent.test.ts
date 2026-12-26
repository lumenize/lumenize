/**
 * The agent of an app: which posts get a turn, what a turn stores and sends, and how it ends.
 *
 * vitest-plugin with a scripted model, for what the real one can't be made to do: a call kept open
 * while something else happens, a failure, a silence, or a tool call with wrong arguments. A
 * restart is made with `ctx.abort()`. The `/live` scenario `app-agent-answers` runs the real model.
 */
import { describe, it, expect, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { APP_CHATS_NODE_ID, ROOT_NODE_ID, writtenByAgent, type OrgNodeValue } from '@lumenize/resources';
import { AGENTS_FILES_NODE_ID } from '../../../src/chat-constants';
import { hear, scriptedStar, watchLogs, type Piece } from './scripted-star';
import { failingGalaxyReads, type ProfileTest, type StarTest } from './index';

const { logged, untilLogged } = watchLogs();
const words = (pieces: Piece[]): string => pieces.map(({ text }) => text).join('');
/** The last message the model was sent before its rounds, which ends with the post to answer. */
const toAnswer = (messages: Array<{ role: string; content: string }>): string =>
  messages[1]!.content.split('# The post to answer\n\n')[1]!;

describe('which posts get a turn', { timeout: 60_000 }, () => {
  // MUTATIONS: start a turn without reading the chat's record, and two turns run at once. Send the
  // model every post, and the second turn is sent the third's.
  it('gives each post that arrives during a turn one of its own, and sends the model none that came after it', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ hold: true }, { text: 'The first answer.' }], [{ text: 'The second answer.' }], [{ text: 'The third answer.' }]);
    const first = await app.post(app.sally, chat, 'What is on my list?');
    await untilLogged('nebula.StarTest.hold', 'held');
    const second = await app.post(app.sally, chat, 'And what did I buy?');
    const third = await app.post(app.sally, chat, 'And what is left?');
    // The commit starts whatever turn it starts before its answer leaves, so a second one is under way by now.
    expect(logged('nebula.Star.turn', 'turn started').map(({ data }) => (data as { post: string }).post)).toEqual([first]);
    expect((await app.record(chat))?.turn?.post?.id).toBe(first);

    await app.star().releaseForTest();
    expect((await app.reply(chat, first)).value).toEqual({ content: 'The first answer.', answers: [first] });
    expect((await app.reply(chat, second)).value).toEqual({ content: 'The second answer.', answers: [second] });
    expect((await app.reply(chat, third)).value).toEqual({ content: 'The third answer.', answers: [third] });
    const [one, two, three] = await app.requests();
    expect(toAnswer(one!)).toContain('What is on my list?');
    expect(one![1]!.content).not.toContain('And what did I buy?');
    expect(toAnswer(two!)).toContain('And what did I buy?');
    expect(two![1]!.content).toContain('The first answer.');
    expect(two![1]!.content).not.toContain('And what is left?');
    expect(toAnswer(three!)).toContain('And what is left?');
    expect((await app.requests()).length).toBe(3);
    app.dispose();
  });

  // MUTATIONS: start a turn for any `_ChatMessage` that commits, and the first or the second gets one.
  it('gives none to a post on a node of the app\'s own, or on one beneath a chat\'s', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const beneath = crypto.randomUUID();
    await app.jennifer.client.orgTree.ensureNode(beneath, chat, 'mine', 'Mine');
    await app.post(app.sally, app.lists, 'A note on the list.');
    await app.post(app.sally, beneath, 'A note beneath my chat.');
    // A post in the chat itself does get one, so the two above had their chance.
    await app.script([{ text: 'Hello.' }]);
    const asked = await app.post(app.sally, chat, 'Hello?');
    await app.reply(chat, asked);
    expect(logged('nebula.Star.turn', 'turn started').map(({ data }) => (data as { post: string }).post)).toEqual([asked]);
    expect((await app.requests())[0]![1]!.content).not.toContain('A note beneath my chat.');
    app.dispose();
  });

  // MUTATIONS: read `answers` without asking who wrote the post, and Sally's is never answered.
  it('answers a person\'s post although another person\'s says that it answers it', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([app.sam.sub]);
    await app.script([{ hold: true }, { text: 'One.' }], [{ text: 'Two.' }], [{ text: 'Three.' }]);
    const first = await app.post(app.sally, chat, 'First.');
    await untilLogged('nebula.StarTest.hold', 'held');
    const hers = await app.post(app.sally, chat, 'Is there milk?');
    const his = await app.post(app.sam, chat, 'I think so.', { answers: [hers] });
    await app.star().releaseForTest();
    await app.reply(chat, first);
    expect((await app.reply(chat, hers)).value.content).toBe('Two.');
    expect((await app.reply(chat, his)).value.content).toBe('Three.');
    app.dispose();
  });

  // The record goes with the chat's node, so what stops an old post being answered again is the
  // agent's own reply. MUTATIONS: take `agent:lumenize` as the only agent, or skip the replies.
  it('answers no post twice after the chat\'s node was deleted and came back', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ text: 'Yes.' }]);
    const old = await app.post(app.sally, chat, 'Is there milk?');
    await app.reply(chat, old);
    await app.settled(chat, old);
    await app.jennifer.client.orgTree.deleteNode(chat);
    await app.restart();
    expect(await app.record(chat)).toBeUndefined();
    await app.jennifer.client.orgTree.undeleteNode(chat);

    await app.script([{ text: 'And eggs.' }]);
    const next = await app.post(app.sally, chat, 'What else?');
    expect((await app.reply(chat, next)).value.content).toBe('And eggs.');
    await app.settled(chat, next);
    expect((await app.postsOn(chat)).map(({ value }) => value.content)).toEqual(['Is there milk?', 'Yes.', 'What else?', 'And eggs.']);
    app.dispose();
  });
});

describe('what stops a turn, and what takes it up again', { timeout: 60_000 }, () => {
  // MUTATIONS: read the chat's record only as a turn starts, and the round or the reply is written.
  it('writes nothing after a wipe of the app\'s data, and drops the chat\'s record', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ hold: true }, { text: 'Too late.' }]);
    await app.post(app.sally, chat, 'What is on my list?');
    await untilLogged('nebula.StarTest.hold', 'held');
    await app.jennifer.client.resources.resetDevData();
    await app.star().releaseForTest();
    await untilLogged('nebula.Star.turn', 'turn dropped, since its chat is gone');
    expect(await app.record(chat)).toBeUndefined();
    expect(await app.inside((ctx) => ctx.storage.sql.exec(`SELECT COUNT(*) AS n FROM Snapshots WHERE typeName IN ('_ChatMessage', '_ChatRound')`).one().n)).toBe(0);
    expect(logged('nebula.Star.turn', 'turn failed')).toEqual([]);
    app.dispose();
  });

  // MUTATIONS: choose the reply's id as the reply is written; run a resumed turn from no rounds;
  // make its first messages again, and they hold the name Sally took since.
  it('goes on from the last round after a restart, and writes one reply under the id chosen first', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script(
      [{ tool: 'write_resources', args: { ops: { 'new:item': { op: 'create', typeName: 'Item', nodeId: app.lists, value: { name: 'Bananas', bought: false } } } } }],
      [{ hold: true }],
    );
    const post = await app.post(app.sally, chat, 'Add bananas.');
    await untilLogged('nebula.StarTest.hold', 'held');
    const { turn } = (await app.record(chat))!;
    expect(turn!.post!.id).toBe(post);
    const [, before] = await app.requests();
    await app.sally.client.patchMyProfile({ nickname: 'Salamander' });
    await app.script([{ text: 'Added.' }]);
    await app.restart();

    const reply = await app.reply(chat, post);
    expect(reply).toMatchObject({ id: turn!.message, value: { content: 'Added.' } });
    expect((await app.requests())[2]).toEqual(before);
    expect((await app.items(app.lists)).map(({ name }) => name)).toEqual(['Bananas']);
    expect((await app.rounds()).map(({ index, message, text }) => [index, message, text])).toEqual([[1, turn!.message, ''], [2, turn!.message, 'Added.']]);
    expect((await app.postsOn(chat)).filter(({ meta }) => writtenByAgent(meta)).length).toBe(1);
    app.dispose();
  });

  // MUTATIONS: leave the call as it was found, and the tool runs twice.
  it('never runs again a tool that a restart cut off, and tells the model', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ tool: 'wait_for_test', args: { id: 'x' } }], [{ text: 'It was cut off.' }]);
    const post = await app.post(app.sally, chat, 'Wait.');
    await untilLogged('nebula.StarTest.hold', 'held');
    await app.restart();
    expect((await app.reply(chat, post)).value.content).toBe('It was cut off.');
    expect(await app.star().toolRunsForTest()).toBe(1);
    expect((await app.rounds())[0]!.calls[0]!.error).toMatch(/^The app restarted while this ran/);
    expect((await app.requests())[1]!.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('The app restarted while this ran') });
    app.dispose();
  });

  // MUTATIONS: keep no note of the first cut, and the third request is answered.
  it('gives up on a call to the model that two restarts cut off', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ hold: true }], [{ hold: true }], [{ text: 'A third try.' }]);
    const post = await app.post(app.sally, chat, 'Hello?');
    await untilLogged('nebula.StarTest.hold', 'held');
    await app.restart();
    await untilLogged('nebula.StarTest.hold', 'held', 2);
    await app.restart();
    expect((await app.reply(chat, post)).value.content).toMatch(/^Something went wrong/);
    expect((await app.requests()).length).toBe(2);
    app.dispose();
  });

  // MUTATIONS: count a cut before the first call to the model as one at it, and the second ends the
  // turn. Count none of them, and a post whose prompt stops the Star stops it at every start.
  it('goes on when it is cut off before it has asked the model, and ends the fifth time', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ text: 'Hello.' }]);
    await app.star().holdSettingsForTest();
    const post = await app.post(app.sally, chat, 'Hello?');
    await untilLogged('nebula.StarTest.hold', 'held');
    for (const held of [2, 3]) {
      await app.star().holdSettingsForTest();
      await app.restart();
      await untilLogged('nebula.StarTest.hold', 'held', held);
    }
    await app.star().releaseForTest();
    expect((await app.reply(chat, post)).value.content).toBe('Hello.');
    expect((await app.requests()).length).toBe(1);

    await app.star().holdSettingsForTest();
    const next = await app.post(app.sally, chat, 'And now?');
    await untilLogged('nebula.StarTest.hold', 'held', 4);
    for (const held of [5, 6, 7, 8]) {
      await app.star().holdSettingsForTest();
      await app.restart();
      await untilLogged('nebula.StarTest.hold', 'held', held);
    }
    await app.star().holdSettingsForTest();
    await app.restart();
    expect((await app.reply(chat, next)).value.content).toMatch(/^Something went wrong/);
    expect((await app.requests()).length, 'the model was never asked').toBe(1);
    app.dispose();
  });

  it('ends with a post that says so when the model fails, and answers the next post', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ status: 400 }], [{ text: 'Hello.' }]);
    const failed = await app.post(app.sally, chat, 'Hello?');
    expect((await app.reply(chat, failed)).value.content).toMatch(/^Something went wrong, and I couldn't finish/);
    const next = await app.post(app.sally, chat, 'Hello again?');
    expect((await app.reply(chat, next)).value.content).toBe('Hello.');
    const [entry] = logged('nebula.Star.turn', 'turn failed');
    expect(entry).toMatchObject({ level: 'error', data: { post: failed, sub: app.sally.sub, error: { message: expect.stringContaining('refused by the script') } } });
    app.dispose();
  });

  // MUTATIONS: drop the deadline; let a run whose post is taken up go on; leave its stream open.
  it('ends with a post that says so when it runs past its deadline, and stores and sends nothing after', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const pieces = await hear(app.sally, chat);
    await app.star().setTurnDeadlineForTest(1_000);
    await app.script([{ hold: true }, { text: 'Too late.' }]);
    const post = await app.post(app.sally, chat, 'Hello?');
    expect((await app.reply(chat, post)).value.content).toMatch(/^This took too long, so I stopped/);
    await app.star().releaseForTest();
    // A turn after it, whose round is written, gives the late one its chance to write.
    await app.script([{ text: 'In time.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello again?'));
    expect((await app.rounds()).map(({ text }) => text)).toEqual(['In time.']);
    expect(words(pieces)).toBe('In time.');
    app.dispose();
  });

  // MUTATIONS: ask whether the turn stands before the check of the arguments alone. Ask only whether
  // its record is still there, which it is until the post that says it stopped is stored.
  it('runs no tool once its post says that it stopped, where the time ran out as the arguments were checked', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.star().setTurnDeadlineForTest(1_000);
    await app.star().holdArgsForTest();
    await app.script([{ tool: 'wait_for_test', args: { id: 'x' } }]);
    const post = await app.post(app.sally, chat, 'Hello?');
    await untilLogged('nebula.StarTest.hold', 'held');
    // The post that says it stopped takes two seconds to store, and the tool's check ends in them.
    await app.land('slow', 2_000);
    await untilLogged('nebula.Star.turn', 'turn failed');
    await app.star().releaseForTest();
    await app.land('v1'); // so that her page may read again
    expect((await app.reply(chat, post)).value.content).toMatch(/^This took too long, so I stopped/);
    // The same check in a turn after it is as long, so the late one had its chance to run the tool.
    await app.script([{ tool: 'open_file', args: { path: 'types.d.ts' } }], [{ text: 'In time.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello again?'));
    expect(await app.star().toolRunsForTest()).toBe(0);
    app.dispose();
  });

  // Each build of the app brings its `.dev` Star a version, and a write that is being checked as one
  // lands is refused. MUTATIONS: make the write of a round once. Make the write of the reply once.
  it('makes a write again where a new version of the app landed as it was checked', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ hold: true }, { text: 'Hello.' }]);
    await app.post(app.sally, chat, 'Hello?');
    await untilLogged('nebula.StarTest.hold', 'held');
    await app.land('slow-1', 2_000);
    await app.star().releaseForTest();
    const stored = (typeName: string): Promise<number> => app.inside((ctx) =>
      ctx.storage.sql.exec(`SELECT COUNT(*) AS n FROM Snapshots WHERE typeName = ?`, typeName).one().n as number);
    // The version's validator loads as the write of the round comes to its check, which then waits.
    await vi.waitFor(() => {
      expect(logged('nebula.Resources.ontology', 'facet cold load').map(({ data }) => (data as { version: string }).version)).toContain('slow-1');
    }, { timeout: 15_000, interval: 20 });
    await app.land('slow-2', 2_000);
    await vi.waitFor(async () => { expect(await stored('_ChatRound')).toBe(1); }, { timeout: 15_000, interval: 20 });
    expect(await stored('_ChatMessage'), 'the reply is still being checked').toBe(1);
    await app.land('last');
    await untilLogged('nebula.Star.turn', 'turn replied');
    expect([await stored('_ChatRound'), await stored('_ChatMessage')]).toEqual([1, 2]);
    expect(logged('nebula.Star.turn', 'turn failed')).toEqual([]);
    app.dispose();
  });
});

describe('the agent\'s own grant', { timeout: 60_000 }, () => {
  // An admin may take either away, and without it the agent reads no post and writes no reply.
  // MUTATION: put them back only as a chat is opened.
  it.each<[string, (app: Awaited<ReturnType<typeof scriptedStar>>) => Promise<unknown>]>([
    ['its grant was revoked', (app) => app.jennifer.client.orgTree.revokePermission(APP_CHATS_NODE_ID, app.agent)],
    ['its node was deleted', (app) => app.jennifer.client.orgTree.deleteNode(APP_CHATS_NODE_ID)],
  ])('is put back before a post is taken up, where %s', async (_what, takeAway) => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await takeAway(app);
    await app.script([{ text: 'Hello.' }]);
    expect((await app.reply(chat, await app.post(app.sally, chat, 'Hello?'))).value.content).toBe('Hello.');
    expect((await app.requests())[0]![1]!.content).toContain('Hello?');
    app.dispose();
  });

  // MUTATIONS: take a refused read for a chat with no posts, and the model is asked about nothing. Put
  // the grant back only as a turn starts, and nobody is told.
  it('ends the turn with a post that says so where it is revoked as the turn runs', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.star().holdSettingsForTest();
    await app.script([{ text: 'Hello.' }]);
    const post = await app.post(app.sally, chat, 'Hello?');
    await untilLogged('nebula.StarTest.hold', 'held');
    await app.jennifer.client.orgTree.revokePermission(APP_CHATS_NODE_ID, app.agent);
    await app.star().releaseForTest();
    expect((await app.reply(chat, post)).value.content).toMatch(/^Something went wrong/);
    expect(await app.requests()).toEqual([]);
    expect(logged('nebula.Star.turn', 'turn failed')[0]).toMatchObject({ data: { error: { name: 'PermissionDeniedError' } } });
    app.dispose();
  });
});

describe('what a turn may do', { timeout: 60_000 }, () => {
  // MUTATIONS: run the tools as the Star's system principal, and the query answers. Run them as the
  // agent, and each call's claims carry its `sub`.
  it('is refused what the person who posted may not read', async () => {
    const app = await scriptedStar();
    const secret = crypto.randomUUID();
    await app.sam.client.resources.transaction({ [secret]: { op: 'create', typeName: 'Item', nodeId: app.sams, value: { name: 'quinoa', bought: false } } });
    const chat = await app.sally.client.chats.open([]);
    await app.script([
      { tool: 'query_resources', args: { typeName: 'Item', nodeId: app.sams } }, { tool: 'read_resource', args: { id: secret } },
      { tool: 'query_resources', args: { typeName: 'Item', nodeId: app.lists } },
    ], [{ text: 'I may not.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'What does Sam need?'));
    const rounds = await app.rounds();
    const [queried, read, allowed] = rounds[0]!.calls;
    for (const refused of [queried, read]) expect(refused).toMatchObject({ error: expect.stringMatching(/permission/i), claims: { sub: app.sally.sub, act: { sub: app.agent } } });
    expect(allowed).toMatchObject({ result: { resources: [] }, claims: { sub: app.sally.sub, act: { sub: app.agent } } });
    expect(JSON.stringify(rounds)).not.toContain('quinoa');
    app.dispose();
  });

  it('changes no orgTree node, writes no post, and is told of a change it did not know of', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const item = crypto.randomUUID();
    await app.sally.client.resources.transaction({ [item]: { op: 'create', typeName: 'Item', nodeId: app.lists, value: { name: 'Milk', bought: false } } });
    const old = (await app.sally.client.resources.read('Item', item))!.meta.validFrom;
    await app.sam.client.resources.transaction({ [item]: { op: 'update', typeName: 'Item', ifUnchangedSince: old, value: { name: 'Milk', bought: true } } });
    const node = (await app.jennifer.client.resources.read('_OrgNode', app.lists))!;
    await app.script([
      { tool: 'write_resources', args: { ops: { [app.lists]: { op: 'update', ifUnchangedSince: node.meta.validFrom, value: { ...(node.value as object), label: 'Mine' } } } } },
      { tool: 'write_resources', args: { ops: { 'new:post': { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content: 'As Sally.' } } } } },
      { tool: 'write_resources', args: { ops: { [item]: { op: 'update', ifUnchangedSince: old, value: { name: 'Oat milk', bought: false } } } } },
    ], [{ text: 'None of it.' }]);
    await app.post(app.jennifer, await app.jennifer.client.chats.open([]), 'Change everything.');
    await vi.waitFor(async () => { expect((await app.rounds()).length).toBe(2); }, { timeout: 15_000 });
    const [onNode, onPost, stale] = (await app.rounds())[0]!.calls;
    expect(onNode!.error).toMatch(/orgTree|_OrgNode/);
    expect(onPost!.error).toMatch(/^write_resources writes no post/);
    expect(stale!.error).toMatch(/conflict|changed/i);
    expect((await app.postsOn(chat)).length).toBe(0);
    expect((await app.items(app.lists)).map(({ name }) => name)).toEqual(['Milk']);
    app.dispose();
  });

  // MUTATIONS: drop the check of a call's arguments, or the one on the keys a tool does not have.
  it('runs no call whose arguments are not the tool\'s', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const create = { op: 'create', typeName: 'Item', nodeId: app.lists, value: { name: 'Eggs', bought: false } };
    await app.script([
      { tool: 'read_resource', args: { id: 7 } }, { tool: 'write_resources', args: { ops: { 'new:item': create }, dryRun: true } },
      { tool: 'write_resources', args: '{"ops":' }, { tool: 'delete_everything', args: {} },
    ], [{ text: 'No.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Go.'));
    const [round] = await app.rounds();
    expect(round!.calls.map(({ error }) => error)).toEqual([
      expect.stringMatching(/^invalid read_resource args — .*id: expected string/), 'unknown key on write_resources args: \'dryRun\'',
      expect.stringMatching(/^the arguments of write_resources are not JSON/), 'there is no tool \'delete_everything\'',
    ]);
    expect(round!.calls.every((call) => !('claims' in call))).toBe(true);
    expect(await app.items(app.lists)).toEqual([]);
    app.dispose();
  });

  // MUTATIONS: take whatever post the call names. Hand the tool the name along with its own arguments.
  // Leave the argument out of the tools that are sent.
  it('is for the post a call names, and nothing where it names one the turn does not answer', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const elsewhere = await app.post(app.sam, app.lists, 'A note on the list.');
    await app.script([{ text: 'Hello.' }]);
    const earlier = await app.post(app.sally, chat, 'Hello?');
    const { id: mine } = await app.reply(chat, earlier);
    await app.settled(chat, earlier);

    const add = (post: unknown) => ({ tool: 'write_resources', args: { post, ops: { 'new:item': { op: 'create', typeName: 'Item', nodeId: app.lists, value: { name: 'Eggs', bought: false } } } } });
    await app.script([{ hold: true }, add(mine), add(earlier), add(elsewhere), add(7)], [{ text: 'None of those.' }]);
    const asked = await app.post(app.sally, chat, 'Add eggs.');
    await untilLogged('nebula.StarTest.hold', 'held');
    for (const args of Object.values(await app.star().toolsOfferedForTest())) expect(args[0]).toBe('post');
    await app.star().releaseForTest();
    const refused = await app.callsOf((await app.reply(chat, asked)).id);
    expect(refused.map(({ error }) => error)).toEqual([mine, earlier, elsewhere, 7]
      .map((named) => `post is ${JSON.stringify(named)}, which is no post you are to answer. Name one of these: ${asked}`));
    expect(refused.every((call) => !('claims' in call))).toBe(true);
    expect(await app.items(app.lists)).toEqual([]);
    await app.settled(chat, asked);

    const read = { tool: 'query_resources', args: { typeName: 'Item', nodeId: app.lists } };
    await app.script([{ hold: true }, read], [{ text: 'Nothing.' }]);
    const last = await app.post(app.sally, chat, 'What is on the list?');
    await untilLogged('nebula.StarTest.hold', 'held', 2);
    await app.script([{ ...read, args: { ...read.args, post: last } }], [{ text: 'Nothing.' }]);
    await app.star().releaseForTest();
    const allowed = await app.callsOf((await app.reply(chat, last)).id);
    expect(allowed.map(({ messageSnapshot, claims, error }) => [messageSnapshot?.id, claims?.sub, error])).toEqual([[last, app.sally.sub, undefined], [last, app.sally.sub, undefined]]);
    app.dispose();
  });

  it('says in the log of each call to the model whose post it answers', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([app.sam.sub]);
    await app.script([{ text: 'To Sally.' }], [{ text: 'To Sam.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'From Sally.'));
    await app.reply(chat, await app.post(app.sam, chat, 'From Sam.'));
    expect(logged('nebula.Star.model').map(({ data }) => (data as { sub?: string }).sub))
      .toEqual([app.sally.sub, app.sam.sub]);
    app.dispose();
  });

  // MUTATIONS: decorate `agentResults`, and the first resolves.
  it('refuses a page\'s call to where a Profile\'s answer lands', async () => {
    const app = await scriptedStar();
    const call = app.sally.client.lmz.callAsync('STAR', app.dev, app.sally.client.ctn<StarTest>().agentResults.onProfileRead('a wait', app.sam.profileId, { value: { name: 'Mallory' } } as never));
    await expect(call).rejects.toThrow(/not mesh-callable|@mesh/i);
    app.dispose();
  });
});

describe('the names a turn knows people by', { timeout: 60_000 }, () => {
  // MUTATIONS: wait for every answer with no limit, and the turn never starts.
  it('goes on with the last name it had when a Profile does not answer', async () => {
    const app = await scriptedStar();
    const { profileId } = app.sally;
    await app.sally.client.lmz.callAsync('PROFILE', profileId, app.sally.client.ctn<ProfileTest>().patchProfile({ nickname: 'Sal' }));
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ text: 'Hi Sal.' }], [{ text: 'Hi again.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello?'));
    await (env.PROFILE.getByName(profileId) as unknown as DurableObjectStub<ProfileTest>).setSilentForTest(true);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello again?'));
    const [first, second] = await app.requests();
    for (const request of [first, second]) expect(toAnswer(request!)).toContain('"from":"Sal"');
    expect(logged('nebula.Star.firstCalls', 'a call was not answered in time').map(({ data }) => (data as { calls: string[] }).calls)).toEqual([[`profile:${profileId}`]]);
    app.dispose();
  });
});

describe('the line a chat with one person begins with', { timeout: 60_000 }, () => {
  // MUTATIONS: leave the line out, or put it after her posts. Send it in a chat of two.
  it('is ahead of that person\'s posts in what the model is sent, and of nobody\'s where two people are in the chat', async () => {
    const app = await scriptedStar();
    const alone = await app.sally.client.chats.open([]);
    const both = await app.sally.client.chats.open([app.sam.sub]);
    await app.script([{ text: 'A crumble.' }], [{ text: 'Another.' }], [{ text: 'Hello, both.' }]);
    await app.reply(alone, await app.post(app.sally, alone, 'The second one.'));
    await app.settings({ openingLine: 'Want to plan meals, or find a recipe?' });
    await app.reply(alone, await app.post(app.sally, alone, 'And another?'));
    await app.reply(both, await app.post(app.sally, both, 'Hello.'));
    const said = (await app.requests()).map((messages) => messages[1]!.content.split('\n').filter((line) => line.startsWith('{')).map((line) => (JSON.parse(line) as { text: string }).text));
    expect(said).toEqual([
      ["I'm Agent. What can I do for you?", 'The second one.'],
      ["I'm Agent. Want to plan meals, or find a recipe?", 'The second one.', 'A crumble.', 'And another?'],
      ['Hello.'],
    ]);
    app.dispose();
  });
});

const SKILL = `---
name: add-a-recipe
description: Turns a recipe someone pasted into one in the app.
---

Read conversions.md first.
`;

describe('what the person who builds the app tells its agent', { timeout: 60_000 }, () => {
  // MUTATIONS: ask for the files as the Star starts and never again. List every file as a skill.
  it('is in the next turn\'s request, whole for AGENTS.md and by name for a skill', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.tell('AGENTS.md', 'Use no streaks.');
    await app.script([{ text: 'One.' }], [{ text: 'Two.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello?'));
    await app.tell('AGENTS.md', 'Use no scores.');
    await app.tell('skills/add-a-recipe/SKILL.md', SKILL);
    await app.tell('skills/add-a-recipe/conversions.md', 'A cup is 240 ml.');
    await app.tell('skills/unnamed/SKILL.md', 'No name here.');
    await app.reply(chat, await app.post(app.sally, chat, 'Hello again?'));
    const [first, second] = (await app.requests()).map((messages) => messages[0]!.content);
    expect(first).toContain('Use no streaks.');
    expect(first).not.toContain('# Skills');
    expect(second).toContain('Use no scores.');
    expect(second).not.toContain('Use no streaks.');
    expect(second!.split('\n').filter((line) => line.includes('skills/'))).toEqual([
      '- add-a-recipe — Turns a recipe someone pasted into one in the app. (skills/add-a-recipe/SKILL.md)', '- skills/unnamed/SKILL.md',
    ]);
    expect(second).not.toMatch(/conversions|240 ml/);
    app.dispose();
  });

  // MUTATIONS: keep no copy. Let a call that fails leave the wait running, and the turn waits it out.
  it('is the copy the Star has, at once, when its Galaxy\'s calls fail', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.tell('AGENTS.md', 'Use no streaks.');
    await app.script([{ text: 'One.' }], [{ text: 'Two.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello?'));
    failingGalaxyReads.add(app.galaxy);
    try {
      await app.reply(chat, await app.post(app.sally, chat, 'Hello again?'));
    } finally {
      failingGalaxyReads.delete(app.galaxy);
    }
    expect((await app.requests())[1]![0]!.content).toContain('Use no streaks.');
    expect(logged('nebula.Star.firstCalls', 'a call failed').map(({ data }) => (data as { call: string }).call).sort()).toEqual(['files', 'settings']);
    expect(logged('nebula.Star.firstCalls', 'a call was not answered in time')).toEqual([]);
    app.dispose();
  });

  // MUTATIONS: answer nothing for a path with no file. Read from the start whatever the offset.
  it('opens a file by its path, and says which there are when there is no such file', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.tell('skills/add-a-recipe/SKILL.md', SKILL);
    await app.tell('skills/add-a-recipe/conversions.md', 'A cup is 240 ml.\nA stick is 113 g.');
    await app.script([
      { tool: 'open_file', args: { path: 'skills/add-a-recipe/SKILL.md' } }, { tool: 'open_file', args: { path: 'conversions.md' } },
      { tool: 'open_file', args: { path: 'skills/add-a-recipe/conversions.md', offset: 2 } },
    ], [{ text: 'Done.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Add my recipe.'));
    const [opened, missing, onward] = (await app.rounds())[0]!.calls;
    expect(opened!.result).toBe(SKILL);
    expect(missing!.error).toBe('there is no file at "conversions.md". The files are skills/add-a-recipe/SKILL.md, skills/add-a-recipe/conversions.md');
    expect(onward!.result).toBe('A stick is 113 g.');
    app.dispose();
  });

  // MUTATIONS: take the older of two files at one path. Delete nothing. Compare the moment alone,
  // and the second of two files written in one transaction is never taken when the first goes.
  it.each([['one after the other', false], ['in one transaction', true]])(
    'is the newest file at a path, and the other once that goes, where two were written %s', async (_, together) => {
      const app = await scriptedStar();
      const chat = await app.sally.client.chats.open([]);
      const studio = await app.studio();
      const file = (text: string) => ({ op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'AGENTS.md', text } }) as const;
      const remove = async (id: string): Promise<void> => {
        await studio.resources.transaction({ [id]: { op: 'delete', typeName: '_AgentsFile', ifUnchangedSince: (await studio.resources.read('_AgentsFile', id))!.meta.validFrom } });
      };
      // The answer has them in the order of their ids, so the newest comes first.
      const [newest, other] = ['11111111-0000-4000-8000-000000000000', 'ffffffff-0000-4000-8000-000000000000'] as const;
      if (together) {
        await studio.resources.transaction({ [other]: file('Use no streaks.'), [newest]: file('Use no scores.') });
      } else {
        await studio.resources.transaction({ [other]: file('Use no streaks.') });
        await studio.resources.transaction({ [newest]: file('Use no scores.') });
      }
      const told = async (answer: string): Promise<string[]> => {
        await app.script([{ text: answer }]);
        await app.reply(chat, await app.post(app.sally, chat, `${answer}?`));
        return (await app.requests()).at(-1)![0]!.content.match(/Use no \w+/g) ?? [];
      };
      expect(await told('Both')).toEqual(['Use no scores']);
      await remove(newest);
      expect(await told('One')).toEqual(['Use no streaks']);
      await remove(other);
      expect(await told('None')).toEqual([]);
      app.dispose();
    });

  // MUTATIONS: delete what the answer lacks, and the next request has no guidance. Log nothing.
  it('keeps a file that an answer has no room for, and logs an error', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const studio = await app.studio();
    // An answer is read in the order of the ids, and this one is the last.
    await studio.resources.transaction({
      'ffffffff-0000-4000-8000-000000000000': { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'AGENTS.md', text: 'Use no streaks.' } },
    });
    await app.script([{ text: 'One.' }], [{ text: 'Two.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Hello?'));
    for (const name of ['a', 'b', 'c']) await app.tell(`${name}.md`, name.repeat(900_000));
    await app.reply(chat, await app.post(app.sally, chat, 'Hello again?'));
    expect((await app.requests())[1]![0]!.content).toContain('Use no streaks.');
    expect(logged('nebula.Star.files', 'one answer does not hold every file, so the copy may be old').map(({ level }) => level)).toEqual(['error']);
    app.dispose();
  });
});

describe('the orgTree an agent may change', { timeout: 60_000 }, () => {
  const grantsAt = async (app: Awaited<ReturnType<typeof scriptedStar>>, nodeId: string): Promise<OrgNodeValue['grants']> =>
    ((await app.jennifer.client.resources.read('_OrgNode', nodeId))!.value as unknown as OrgNodeValue).grants;

  // MUTATIONS: run `grant` as the agent, and the grant names no one who asked. Swap `grant` and `revoke`.
  it('is changed under the claims of the person who posted', async () => {
    const app = await scriptedStar();
    const chat = await app.jennifer.client.chats.open([]);
    await app.script([
      { tool: 'create_node', args: { parentNodeId: app.lists, slug: 'party', label: 'Party' } },
      { tool: 'grant', args: { nodeId: app.sams, sub: app.sally.sub, permission: 'read' } },
      { tool: 'revoke', args: { nodeId: app.lists, sub: app.sam.sub } },
      { tool: 'grant', args: { nodeId: app.sams, sub: 'Sally', permission: 'read' } },
      { tool: 'revoke', args: { nodeId: app.sams, sub: 'Sam' } },
    ], [{ text: 'Done.' }]);
    await app.reply(chat, await app.post(app.jennifer, chat, 'Set up the party.'));
    const calls = (await app.rounds())[0]!.calls;
    for (const { claims } of calls) expect(claims).toMatchObject({ sub: app.jennifer.sub, act: { sub: app.agent } });
    expect(calls.slice(1).map(({ result, error }) => result ?? error)).toEqual([{ holds: 'read' }, { holds: 'none' }, '"Sally" is no person\'s sub, nor "anyone"', '"Sam" is no person\'s sub, nor "anyone"']);
    const { nodeId } = calls[0]!.result as { nodeId: string };
    const made = (await app.jennifer.client.resources.read('_OrgNode', nodeId))!;
    expect(made.value).toMatchObject({ slug: 'party', label: 'Party', parents: [app.lists] });
    expect(made.meta.recordedClaims).toMatchObject({ sub: app.jennifer.sub, act: { sub: app.agent } });
    expect((await grantsAt(app, app.sams))[app.sally.sub]).toMatchObject({ permission: 'read' });
    expect(await grantsAt(app, app.lists)).not.toHaveProperty(app.sam.sub);
    app.dispose();
  });

  // MUTATIONS: answer that the revoke is done, whatever the person still holds.
  it('says what a person still holds from a node above, after a revoke that changed nothing', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const party = crypto.randomUUID();
    await app.jennifer.client.orgTree.ensureNode(party, app.lists, 'party', 'Party');
    await app.script([{ tool: 'revoke', args: { nodeId: party, sub: app.sam.sub } }], [{ text: 'He still can.' }]);
    await app.reply(chat, await app.post(app.sally, chat, 'Stop Sam seeing the party list.'));
    expect((await app.rounds())[0]!.calls[0]!.result).toEqual({ holds: 'write' });
    app.dispose();
  });

  // MUTATIONS: run each of the tools as the Star's system principal, and it is refused nothing.
  it('is not changed for a person who may not, and the turn goes on', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const before = [await grantsAt(app, app.lists), await grantsAt(app, app.sams)];
    await app.script([
      { tool: 'create_node', args: { parentNodeId: app.sams, slug: 'mine', label: 'Mine' } },
      { tool: 'grant', args: { nodeId: app.sams, sub: app.sally.sub, permission: 'read' } },
      { tool: 'revoke', args: { nodeId: app.lists, sub: app.sam.sub } },
      { tool: 'grant', args: { nodeId: ROOT_NODE_ID, sub: 'anyone', permission: 'write' } },
    ], [{ text: 'I may not.' }]);
    const reply = await app.reply(chat, await app.post(app.sally, chat, 'Let me in.'));
    expect(reply.value.content).toBe('I may not.');
    for (const { error } of (await app.rounds())[0]!.calls) expect(error).toMatch(/permission/i);
    expect([await grantsAt(app, app.lists), await grantsAt(app, app.sams)]).toEqual(before);
    app.dispose();
  });
});

describe('what a page is sent while a turn runs', { timeout: 60_000 }, () => {
  const script = (lists: string) => [
    [{ reasoning: 'Perhaps she wants ' }, { reasoning: 'tapioca.' }, { text: 'Let me look ' }, { text: 'for rhubarb.' }, { tool: 'query_resources', args: { typeName: 'Item', nodeId: lists, filter: { 'value.name': 'celeriac' } } }],
    [{ reasoning: 'None.' }, { text: 'There is no ' }, { text: 'salsify.' }],
  ] as Parameters<Awaited<ReturnType<typeof scriptedStar>>['script']>;

  // MUTATIONS: stream every piece, and the reasoning shows. Stream under the reply's own id.
  it('is the model\'s words in order, where one person is in the chat, and never its reasoning', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const pieces = await hear(app.sally, chat);
    await app.script(...script(app.lists));
    const post = await app.post(app.sally, chat, 'Is there salsify?');
    const reply = await app.reply(chat, post);
    expect(words(pieces)).toMatch(/^Let me look for rhubarb\.\s*\S* Looking something up\s*There is no salsify\.$/);
    expect(pieces.every(({ replyTo }) => replyTo === post)).toBe(true);
    expect(new Set(pieces.map(({ stream }) => stream)).size).toBe(1);
    expect(JSON.stringify(pieces)).not.toContain(reply.id);
    expect((await app.rounds()).map(({ text, reasoning }) => [text, reasoning])).toEqual([
      ['Let me look for rhubarb.', 'Perhaps she wants tapioca.'], ['There is no salsify.', 'None.'],
    ]);
    app.dispose();
  });

  // MUTATIONS: send the words without asking how many people are in the chat; make a tool's line
  // from its arguments.
  it('is a line for each step and none of the words, where two people are in the chat', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([app.sam.sub]);
    const heard = await Promise.all([hear(app.sally, chat), hear(app.sam, chat)]);
    await app.script(...script(app.lists));
    const reply = await app.reply(chat, await app.post(app.sally, chat, 'Is there salsify?'));
    for (const pieces of heard) {
      expect(words(pieces)).toContain('Looking something up');
      expect(words(pieces)).toContain('writing…');
      expect(words(pieces)).not.toMatch(/tapioca|rhubarb|celeriac|salsify/);
      expect(JSON.stringify(pieces)).not.toContain(reply.id);
    }
    expect(reply.value.content).toBe('There is no salsify.');
    app.dispose();
  });

  // MUTATIONS: drop no stream; drop every one.
  it('goes from the page by the post it answers, and leaves what another turn sent', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const pieces = await hear(app.sally, chat);
    await app.script([{ text: 'Milk.' }], [{ text: 'Bread.' }]);
    const posts = [await app.post(app.sally, chat, 'What first?'), await app.post(app.sally, chat, 'And then?')];
    for (const post of posts) await app.reply(chat, post);
    const kept = () => posts.map((post) => app.sally.client.streamingProgress(pieces.find(({ replyTo }) => replyTo === post)!.stream));
    await vi.waitFor(() => { expect(kept()).toEqual(['Milk.', 'Bread.']); });
    app.sally.client.dropStreams(posts[0]!);
    expect(kept()).toEqual([undefined, 'Bread.']);
    app.dispose();
  });

  // MUTATIONS: send a signal on a timer, and one comes in the silence. Send one for each piece.
  it('is a signal every two seconds at most while the model sends, and none while it does not', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    const pieces = await hear(app.sally, chat);
    const thinking = Array.from({ length: 25 }, () => [{ reasoning: 'Hm. ' }, { waitMs: 200 }]).flat();
    await app.script([...thinking, { hold: true }, { waitMs: 5_000 }, { text: 'Yes.' }]);
    const post = await app.post(app.sally, chat, 'Is there milk?');
    await untilLogged('nebula.StarTest.hold', 'held');
    const quietFrom = Date.now();
    await app.star().releaseForTest();
    await app.reply(chat, post);
    const signals = pieces.filter(({ text }) => text === '').map(({ at }) => at);
    const thoughts = signals.filter((at) => at < quietFrom);
    expect(thoughts.length).toBeGreaterThanOrEqual(3);
    // The first two are the turn's start and the call's, which no piece caused.
    const caused = thoughts.slice(2);
    for (const [i, at] of caused.entries()) if (i > 0) expect(at - caused[i - 1]!).toBeGreaterThan(1_900);
    expect(pieces.filter(({ at }) => at >= quietFrom + 100 && at < quietFrom + 4_900)).toEqual([]);
    expect(words(pieces)).toBe('Yes.');
    app.dispose();
  });
});
