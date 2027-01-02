/**
 * What `AgentTurns` does for a host that hands it more than an app's own agent needs: repeats that end a
 * turn, a reply stored with something else, an answer that comes in two parts, and the rest.
 *
 * vitest-plugin with a scripted model and the parts of `more-parts.ts`. No agent on a running system
 * makes a chosen mistake on demand, and each of these is about one, or about a restart at one moment.
 */
import { describe, it, expect, vi } from 'vitest';
import { APP_CHATS_NODE_ID } from '@lumenize/resources';
import type { ChatRecord } from '../../../src/agent-turn';
import { hear, scriptedStar, watchLogs, words, type Person } from './scripted-star';
import type { MoreParts } from './more-parts';

const { logged, untilHeld, untilLogged } = watchLogs();
/** Which of the test's tools ran, in order, each with its path. */
const ran = (): Array<[tool: string, path: string]> => logged('nebula.StarTest.parts', 'ran')
  .map(({ data }) => { const { tool, path } = data as { tool: string; path: string }; return [tool, path]; });
/** Each time a run of a turn in this chat began or was over, in order. */
const runs = (chat: string): string[] => logged('nebula.StarTest.parts')
  .filter(({ data }) => (data as { chat?: string }).chat === chat).map(({ message }) => message!);
/** What the turns logged at `error`, each with its detail. */
const errorsOfTurns = () => logged('nebula.Star.turn').filter(({ level }) => level === 'error')
  .map(({ message, data }) => [message, (data as { detail: string }).detail]);
const done = (message = 'Done.') => ({ tool: 'mark_complete', args: { message } });
const write = (path: string, more: object = {}) => ({ tool: 'write_test', args: { path, ...more } });
const read = (path: string) => ({ tool: 'read_test', args: { path } });
const build = (args: object = {}) => ({ tool: 'build_test', args });
const REFUSED = { tool: 'read_resource', args: { id: 7 } };

/** A Star whose turns have those parts, and Sally's chat with the agent. */
async function appWithParts(parts: MoreParts = {}) {
  const app = await scriptedStar();
  const chat = await app.sally.client.chats.open([]);
  await app.star().giveMorePartsForTest(parts);
  await app.restart();
  await app.postsOn(chat, app.sally); // so that her page is connected again
  const say = (text: string, by: Person = app.sally) => app.post(by, chat, text);
  const said = async (post: string): Promise<string> => (await app.reply(chat, post)).value.content;
  const callsFor = async (post: string) => app.callsOf((await app.reply(chat, post)).id);
  return { ...app, chat, say, said, callsFor };
}
type App = Awaited<ReturnType<typeof appWithParts>>;
/** What the model was sent in its request number `n`, after its own last round. */
const sentAfterRound = async (app: App, n: number) => {
  const messages = (await app.requests())[n]! as Array<{ role: string; content: any }>;
  return messages.slice(messages.map(({ role }) => role).lastIndexOf('assistant') + 1);
};

/** The call of a tool that has asked for its answer, once one has. */
const asked = (app: App) => vi.waitFor(async () => {
  const call = await app.star().askedForTest();
  expect(call, 'a tool asked for its answer').toBeDefined();
  return call;
}, { timeout: 15_000 });

describe('what is kept with a turn\'s prompt', { timeout: 60_000 }, () => {
  // MUTATIONS: read it as the reply is written. Leave it out of the record.
  it('is what it was as the prompt was made, although it has changed since and the host has restarted', async () => {
    const app = await appWithParts({ commit: 'a1' });
    await app.script([{ hold: true }, done()]);
    const post = await app.say('Go.');
    await untilHeld();
    expect((await app.record(app.chat))!.turn!.kept).toBe('a1');
    await app.star().giveMorePartsForTest({ commit: 'b2' });
    await app.script([done()], [done()]);
    await app.restart();
    expect(await app.said(post)).toBe('Done.\nFrom commit a1.');
    expect(await app.said(await app.say('And again.'))).toBe('Done.\nFrom commit b2.');
    app.dispose();
  });
});

describe('what the model is sent', { timeout: 60_000 }, () => {
  // MUTATIONS: call it the same way each time. Count a refused call as nothing to fix. Count nothing a
  // tool asks for. Go on with the lower one once a round has come out clean.
  it('is at a lower temperature right after a round that left something to fix, and only then', async () => {
    const app = await appWithParts();
    await app.script([read('a')], [REFUSED], [read('b')], [build({ clean: false })], [read('c')], [build({ install: 'later' })], [done()]);
    const post = await app.say('Go.');
    await app.star().answerForTest(await asked(app), { result: { install: 'refused' } });
    await app.reply(app.chat, post);
    expect(await app.star().temperaturesForTest()).toEqual([0.7, 0.7, 0.2, 0.7, 0.2, 0.7, 0.2]);
    app.dispose();
  });

  // MUTATIONS: take the `oid` of any result for a file to read. Send the picture's own result. Send
  // what is to be fixed ahead of the round's last result. Ask for a fix where the box did not run.
  it('is the content a result only names, a picture as a picture, and what is to be fixed after the results', async () => {
    const app = await appWithParts();
    await app.script([read('notes.md'), write('b.md'), read('pic.png'), build({ clean: false }), read('last.md')], [build({ box: false })], [done()]);
    await app.reply(app.chat, await app.say('Go.'));
    const [notes, written, picture, report, last, shown, fix, ...rest] = await sentAfterRound(app, 1);
    expect([notes, written, last].map((message) => JSON.parse(message!.content))).toEqual([
      { path: 'notes.md', content: 'what oid-of-notes.md holds' }, { path: 'b.md', oid: 'oid-of-b.md' }, { path: 'last.md', content: 'what oid-of-last.md holds' },
    ]);
    expect(JSON.parse(picture!.content)).toEqual({ file: { id: 'a-picture', name: 'pic.png', type: 'image/png' }, shown: expect.any(String) });
    expect(JSON.parse(report!.content)).toEqual({ box: true, clean: false });
    expect(shown).toMatchObject({ role: 'user', content: expect.arrayContaining([{ type: 'image_url', image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) } }]) });
    expect([fix, ...rest]).toEqual([{ role: 'user', content: 'Fix it, and build again.' }]);
    expect((await sentAfterRound(app, 2)).slice(1)).toEqual([{ role: 'user', content: 'Build no more.' }]);
    app.dispose();
  });

  // A turn may read a file early and make many calls after it. MUTATION: ask the tool for the content each
  // time the model is sent it.
  it('is content that was read once for the whole run, as it is a file\'s of that moment', async () => {
    const app = await appWithParts();
    const path = `once-${crypto.randomUUID()}.md`;
    await app.script([read(path)], [read('b.md')], [write('c.md')], [done()]);
    await app.reply(app.chat, await app.say('Go.'));
    const requests = await app.requests() as Array<Array<{ content: unknown }>>;
    const held = requests.map((messages) => messages.filter(({ content }) => typeof content === 'string' && content.includes(`what oid-of-${path} holds`)).length);
    expect(held, 'each request after the call holds it').toEqual([0, 1, 1, 1]);
    const asked = logged('nebula.StarTest.parts').filter(({ data }) => (data as { tool?: string; path?: string }).tool === 'content' && (data as { path?: string }).path === path);
    expect(asked, 'and it was read once').toHaveLength(1);
    app.dispose();
  });

  // MUTATION: give the tool that ends a turn the argument too.
  it('is each tool with the post its call is for, but for the one that ends a turn, which answers every post', async () => {
    const app = await appWithParts();
    await app.script([{ hold: true }, read('a')], [done('  ')], [done('Both.')]);
    const first = await app.say('One.');
    await untilHeld();
    const second = await app.say('Two.');
    await app.star().releaseForTest();
    expect((await app.reply(app.chat, first)).value).toEqual({ content: 'Both.', answers: [first, second] });
    expect((await app.callsFor(first)).map(({ error }) => error)).toEqual([undefined, 'the message is empty', undefined]);
    const { mark_complete, ...others } = await app.star().toolsOfferedForTest();
    expect(mark_complete).toEqual({ takes: ['message'], needs: [] });
    expect(Object.values(others).every(({ needs }) => needs.includes('post'))).toBe(true);
    app.dispose();
  });

  // MUTATIONS: leave the host's words out. Send the call back as the model wrote it.
  it('is the host\'s own words after what is wrong with arguments that are not JSON, where it has some', async () => {
    const [app, plain] = await Promise.all([appWithParts(), scriptedStar()]);
    await app.script([{ tool: 'write_test', args: '{"path":' }], [done()]);
    const error = (await app.callsFor(await app.say('Go.')))[0]!.error;
    const chat = await plain.sally.client.chats.open([]);
    await plain.script([{ tool: 'open_file', args: '{"path":' }], [{ text: 'Done.' }]);
    const without = (await plain.ask(plain.sally, chat, 'Go.')).calls[0]!.error!;
    // The model service refuses a request that holds such arguments, so its own call goes back without them.
    const sentBack = (await app.requests())[1]!.find(({ role }) => role === 'assistant') as unknown as { tool_calls: Array<{ function: { arguments: string } }> };
    expect(sentBack.tool_calls.map((call) => call.function.arguments)).toEqual(['{}']);
    expect(without).toMatch(/^the arguments of open_file are not JSON: .*[^.]$/);
    expect(error).toBe(`${without.replace('open_file', 'write_test')}. Write a smaller file.`);
    app.dispose();
    plain.dispose();
  });
});

describe('a call made before in its turn', { timeout: 60_000 }, () => {
  const ENDED = 'Stopped by loop-detected: repeated tool call write_test.';

  // MUTATIONS: keep what was made in memory, and the restart hides it. Let the call run. Run the
  // call after it.
  it('ends the turn without running, across a restart too, and nothing after it runs', async () => {
    const app = await appWithParts();
    await app.script([write('a')], [{ hold: true }]);
    const post = await app.say('Go.');
    await untilHeld();
    await app.script([write('a'), write('b')]);
    await app.restart();
    expect(await app.said(post)).toBe(ENDED);
    expect(ran()).toEqual([['write_test', 'a']]);
    const [, again, after] = await app.callsFor(post);
    expect(again!.error).toMatch(/^The turn had made this call before/);
    expect([after!.result, after!.error, after!.claims]).toEqual([undefined, undefined, undefined]);
    app.dispose();
  });

  // MUTATIONS: leave the post out of what is compared. Count what was made before a post came.
  it('runs again for another post, and for one whose turn was shown a post in between', async () => {
    const app = await appWithParts();
    await app.script([write('a'), { hold: true }], [{ hold: true }], [done()]);
    const first = await app.say('One.');
    await untilHeld();
    const second = await app.say('Two.');
    // Shown both posts, it makes the first one's call again, and then the same for the second.
    await app.script([write('a', { post: first }), write('a', { post: second })], [done()]);
    await app.star().releaseForTest();
    expect(await app.said(second)).toBe('Done.');
    expect(ran()).toEqual([['write_test', 'a'], ['write_test', 'a'], ['write_test', 'a']]);
    app.dispose();
  });

  // MUTATIONS: count a call that a restart cut off. Count one of a tool that may repeat.
  it('runs again where a restart cut the first off, or where its tool may repeat', async () => {
    const app = await appWithParts();
    const wait = { tool: 'wait_for_test', args: { id: 'x' } };
    await app.script([wait], [wait], [read('a')], [read('a')], [done()]);
    const post = await app.say('Go.');
    await untilHeld();
    await app.restart();
    await untilHeld(2);
    await app.star().releaseForTest();
    expect(await app.said(post)).toBe('Done.');
    expect(await app.star().toolRunsForTest()).toBe(2);
    app.dispose();
  });

  // MUTATIONS: compare no words. Compare a round's words with none, so two silent rounds end it.
  it('is like the same words said twice, which end the turn, and nothing they came with runs', async () => {
    const app = await appWithParts();
    await app.script([write('a')], [{ text: 'Hm.' }, write('b')], [write('c')], [{ text: 'Hm. ' }, write('d')]);
    const post = await app.say('Go.');
    expect(await app.said(post)).toBe('Hm. \nStopped by loop-detected: repeated model text.');
    expect(errorsOfTurns()).toEqual([['turn failed: loop-detected', 'repeated model text']]);
    expect(ran().map(([, path]) => path)).toEqual(['a', 'b', 'c']);
    app.dispose();
  });
});

describe('a turn that a tool ends', { timeout: 60_000 }, () => {
  // MUTATIONS: hand `ends` no calls that came before. Run what follows the call that ended it.
  it('stops at the second build whose box did not run, runs nothing after it, and logs that once', async () => {
    const app = await appWithParts();
    await app.script([build({ box: false })], [build()], [build({ box: false }), write('a')]);
    const post = await app.say('Go.');
    expect(await app.said(post)).toBe('Stopped by build-unavailable: the box failed twice.');
    expect(ran()).toEqual([]);
    expect(errorsOfTurns()).toEqual([['turn failed: build-unavailable', 'the box failed twice']]);
    app.dispose();
  });

  // MUTATIONS: run what follows the call that ended it. As a turn is taken up again, say of the next
  // call that a restart cut it off, whatever came before it.
  it('leaves the calls after it as they are, also where a restart came before the reply', async () => {
    const app = await appWithParts();
    await app.script([{ hold: true }, done(), write('a')]);
    const post = await app.say('Go.');
    await untilHeld();
    // Each write takes two seconds now, so the restart comes while the reply is being stored.
    await app.land('slow', 2_000);
    await app.star().releaseForTest();
    const versionsOf = (typeName: string) => app.inside(({ storage }) =>
      storage.sql.exec('SELECT count(*) AS n FROM Snapshots WHERE typeName = ?', typeName).one().n);
    await vi.waitFor(async () => { expect(await versionsOf('_ChatRound'), 'the call that ends it is stored').toBe(2); }, { timeout: 15_000 });
    expect(await versionsOf('_ChatMessage'), 'the reply is not stored yet').toBe(1);
    await app.restart();
    await app.land('v1'); // so that her page may read again
    expect(await app.said(post)).toBe('Done.');
    expect(ran()).toEqual([]);
    const [, after] = await app.callsFor(post);
    expect(Object.keys(after!)).toEqual(['raw']);
    expect((await app.requests()).length).toBe(1);
    app.dispose();
  });
});

describe('a turn that can\'t finish', { timeout: 60_000 }, () => {
  const twice = async (app: App) => {
    await app.restart();
    await untilHeld(2);
    await app.restart();
  };
  // MUTATIONS: say of each that it is an `error`. Leave out what the model last wrote. Log one line
  // for all of them.
  it.each<[stop: string, detail: string, parts: MoreParts, script: Parameters<App['script']>, during?: (app: App) => Promise<void>]>([
    ['max-depth', 'the turn took 2 rounds and had not replied', { maxRounds: 2 }, [[read('a')], [read('b')], [done()]]],
    ['deadline', 'the turn ran past its 1500 ms', {}, [[read('a')], [{ hold: true }, done()]]],
    ['interrupted', 'the model call of round 2 was cut off twice', {}, [[read('a')], [{ hold: true }], [{ hold: true }]], twice],
    ['model-refused', 'the call to the model failed', {}, [[read('a')], [{ status: 400 }]]],
    ['empty-reply', 'the model replied twice with no text and no tool call', {}, [[read('a')], [], []]],
    ['error', 'our own code failed', {}, [[read('gone')], [done()]]],
  ])('replies with its last words and the line for %s, and logs that once', async (stop, detail, parts, [[first], ...later], during) => {
    const app = await appWithParts(parts);
    if (stop === 'deadline') await app.star().setTurnDeadlineForTest(1_500);
    await app.script([{ text: 'Let me see.' }, first!], ...later);
    const post = await app.say('Go.');
    if (during) { await untilHeld(); await during(app); }
    expect(await app.said(post)).toBe(`Let me see.\nStopped by ${stop}: ${detail}.`);
    expect(errorsOfTurns()).toEqual([[`turn failed: ${stop}`, detail]]);
    app.dispose();
  });
});

describe('an empty round', { timeout: 60_000 }, () => {
  // MUTATIONS: end the turn at the first empty round. Leave its thinking out of what is sent. Count the empty
  // rounds of the whole turn, and not only the two last. Ask again at the temperature of a first try.
  it('has the model asked once more, with what it was thinking, and the turn goes on', async () => {
    const app = await appWithParts();
    await app.script([{ reasoning: 'I will read a, and then stop.' }], [read('a')], [], [done()]);
    const post = await app.say('Go.');
    expect(await app.said(post)).toBe('Done.');
    const requests = await app.requests() as Array<Array<{ role: string; content: string }>>;
    expect(requests.length).toBe(4);
    const last = (n: number) => requests[n]!.at(-1)!;
    expect(last(1)).toMatchObject({ role: 'user', content: expect.stringContaining('Your last reply was empty') });
    expect(last(1).content).toContain('which was:\n\nI will read a, and then stop.');
    expect(last(3).content, 'an empty round with no thinking quotes none').not.toContain('which was');
    expect(await app.star().temperaturesForTest()).toEqual([0.7, 0.2, 0.7, 0.2]);
    app.dispose();
  });
});

describe('what is stored with a turn\'s reply', { timeout: 60_000 }, () => {
  // MUTATIONS: store it in a transaction of its own. As a turn is taken up again, look for no reply.
  it('has the reply\'s own moment, and is stored once although a restart hid that it was', async () => {
    const id = crypto.randomUUID();
    const app = await appWithParts({ creates: { id, nodeId: APP_CHATS_NODE_ID } });
    await app.script([{ hold: true }, done()]);
    const post = await app.say('Go.');
    await untilHeld();
    const before = (await app.record(app.chat)) as ChatRecord;
    await app.star().releaseForTest();
    const reply = await app.reply(app.chat, post);
    expect(await app.items(APP_CHATS_NODE_ID)).toMatchObject([{ id, name: 'complete', meta: { validFrom: reply.meta.validFrom } }]);
    await untilLogged('nebula.Star.turn', 'turn replied');

    // As it was a moment before the reply was stored, which is what a restart just after that leaves.
    await app.star().putChatRecordForTest(app.chat, before);
    await app.restart();
    await app.settled(app.chat, post);
    expect((await app.postsOn(app.chat)).length).toBe(2);
    expect((await app.requests()).length).toBe(1);
    expect(logged('nebula.Star.turn').filter(({ level }) => level === 'error' || level === 'warn')).toEqual([]);
    expect(logged('nebula.Star.turn', 'turn replied').length).toBe(1);
    app.dispose();
  });

  // MUTATION: store the reply first, and the rest after it.
  it('takes the reply with it where it is refused', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    // The agent holds no grant there.
    await app.star().giveMorePartsForTest({ creates: { id: crypto.randomUUID(), nodeId: app.lists } });
    await app.restart();
    await app.script([done()]);
    const post = await app.post(app.sally, chat, 'Go.');
    await app.settled(chat, post);
    expect((await app.postsOn(chat)).map(({ id }) => id)).toEqual([post]);
    expect(await app.items(app.lists)).toEqual([]);
    expect(logged('nebula.Star.turn', 'the post that says so was not written').length).toBe(1);
    app.dispose();
  });

  // A turn that is taken up again with its reply stored is over at its first step, and the next turn begins
  // inside that step.
  // MUTATION: put a run on `#runs` once its first step is done → the next run finds none there, and
  // begins before this one is over.
  it('leaves the next turn to begin once that run is over, where a restart hid that the reply was stored', async () => {
    const app = await appWithParts();
    await app.script([{ hold: true }, done('First.')]);
    const first = await app.say('Go.');
    await untilHeld();
    const before = (await app.record(app.chat)) as ChatRecord;
    await app.star().releaseForTest();
    expect(await app.said(first)).toBe('First.');
    await vi.waitFor(() => expect(runs(app.chat)).toEqual(['run began', 'run over']));
    await app.star().putChatRecordForTest(app.chat, before);
    // The record has a turn at work, so this one waits.
    const second = await app.say('And this.');
    expect(runs(app.chat)).toHaveLength(2);
    await app.script([done('Second.')]);
    await app.restart();
    expect(await app.said(second)).toBe('Second.');
    await vi.waitFor(() => expect(runs(app.chat).slice(2), 'each run is over before the next begins').toEqual(['run began', 'run over', 'run began', 'run over']));
    app.dispose();
  });

  // MUTATIONS: store what goes with a reply whose id is taken. Go on with the turn there. Log the line
  // without what was to be stored, or with the ids alone.
  it('is not stored where somebody took the reply\'s id first, and the turn is over', async () => {
    const id = crypto.randomUUID();
    const app = await appWithParts({ creates: { id, nodeId: APP_CHATS_NODE_ID } });
    await app.script([{ hold: true }, done()]);
    const post = await app.say('Go.');
    await untilHeld();
    const { message } = (await app.record(app.chat))!.turn!;
    // A post like any other, so it gets the turn after this one.
    await app.sally.client.resources.transaction({ [message]: { op: 'create', typeName: '_ChatMessage', nodeId: app.chat, value: { content: 'Mine.' } } });
    await app.script([done('For yours.')]);
    await app.star().releaseForTest();
    expect(await app.said(message)).toBe('For yours.');
    expect(await app.items(APP_CHATS_NODE_ID), 'what the next turn stored with its reply').toMatchObject([{ id }]);
    expect((await app.items(APP_CHATS_NODE_ID))[0]!.meta.validFrom).toBe((await app.reply(app.chat, message)).meta.validFrom);
    expect((await app.postsOn(app.chat)).filter(({ value }) => value.answers?.includes(post))).toEqual([]);
    expect(logged('nebula.Star.turn', 'the id of a reply was taken, so the reply was not stored').map(({ data }) => data))
      .toMatchObject([{ chat: app.chat, message, creates: [{ name: 'complete', bought: false }] }]);
    app.dispose();
  });
});

describe('an answer that comes later', { timeout: 60_000 }, () => {
  // MUTATIONS: store the first part with the rest. Put the rest in place of the first part. Take a
  // second answer to a call that has had one.
  it('is stored part by part, the first while the turn still waits, and the model reads both', async () => {
    const app = await appWithParts();
    await app.script([build({ install: 'later' })], [done()]);
    const post = await app.say('Go.');
    const call = await asked(app);
    expect((await app.rounds())[0]!.calls[0]).toMatchObject({ result: { box: true, clean: true }, claims: { sub: app.sally.sub } });
    expect((await app.requests()).length).toBe(1);
    await app.restart();
    expect(await app.star().waitsForTest(call)).toEqual({ post: expect.objectContaining({ id: post }) });
    // The second comes before the first is on the call, and a third once the turn is over.
    await app.star().answerForTest(call, { result: { install: 'took' } }, { result: { install: 'refused' } });
    expect(await app.said(post)).toBe('Done.');
    expect(JSON.parse((await sentAfterRound(app, 1))[0]!.content)).toEqual({ box: true, clean: true, install: 'took' });
    await app.star().answerForTest(call, { result: { install: 'refused' } });
    expect((await app.callsFor(post))[0]!.result).toEqual({ box: true, clean: true, install: 'took' });
    app.dispose();
  });

  // MUTATIONS: put the answer on the round's last call. Say of the call after it that it was cut off.
  it('goes on the call that waited, and the calls after that one run then, also after a restart', async () => {
    const app = await appWithParts();
    await app.script([{ tool: 'ask_test', args: { question: 'Which?' } }, write('a')], [{ hold: true }]);
    const post = await app.say('Go.');
    const call = await asked(app);
    expect(ran()).toEqual([]);
    await app.star().answerForTest(call, { result: 'This one.' });
    await untilHeld();
    expect(ran()).toEqual([['write_test', 'a']]);
    await app.script([done()]);
    await app.restart();
    expect(await app.said(post)).toBe('Done.');
    expect((await app.callsFor(post)).slice(0, 2).map(({ result }) => result)).toEqual(['This one.', { path: 'a', oid: 'oid-of-a' }]);
    app.dispose();
  });

  // MUTATIONS: ask before the record says that the turn waits. Let what a question throws end the run
  // with the turn still waiting.
  it('loses nothing where it comes as it is asked for, and none is waited for where it could not be asked', async () => {
    const app = await appWithParts();
    await app.script([build({ install: 'at once' })], [build({ install: 'throws' }), { tool: 'ask_test', args: { question: 'throws' } }], [done()]);
    const post = await app.say('Go.');
    const [one, two, three] = await app.callsFor(post);
    expect(one!.result).toEqual({ box: true, clean: true, install: 'took' });
    expect(two!.result).toEqual({ box: true, clean: true });
    expect(three!.error).toBe('it could not be asked');
    app.dispose();
  });

  // MUTATIONS: let a wait that is asked for again keep its first end. Say that a turn waits which has
  // its answer.
  it('is waited for as long again where its question is sent on, and a turn that has it waits no more', async () => {
    const app = await appWithParts();
    await app.star().setWaitForTest(2_000);
    await app.script([{ tool: 'ask_test', args: { question: 'Which?' } }], [{ hold: true }, done()]);
    const post = await app.say('Go.');
    const call = await asked(app);
    const from = Date.now();
    await new Promise((r) => setTimeout(r, 1_200));
    await app.star().waitAgainForTest(call);
    await untilHeld();
    expect(Date.now() - from).toBeGreaterThan(3_000);
    expect(await app.star().waitsForTest(call)).toBeUndefined();
    expect(await app.star().waitsForTest({ ...call, call: 'another' })).toBeUndefined();
    await app.star().releaseForTest();
    expect((await app.callsFor(post))[0]!.error).toBe('no answer');
    app.dispose();
  });
});

describe('what goes on around each run of a turn', { timeout: 60_000 }, () => {
  // MUTATIONS: leave the end out where a run throws, or where it waits. Begin a chat's next run before
  // the end of the last.
  it('begins and ends once, however the run ended, and before the chat\'s next one begins', async () => {
    const app = await appWithParts();
    const pair = ['run began', 'run over'];
    const untilRuns = (count: number) => vi.waitFor(() => { expect(runs(app.chat)).toEqual(Array.from({ length: count }, () => pair).flat()); });
    await app.script([done()]);
    await app.reply(app.chat, await app.say('One.'));
    await untilRuns(1);
    await app.script([{ status: 400 }]);
    await app.reply(app.chat, await app.say('Two.'));
    await untilRuns(2);
    // A call that waits ends its run, and the answer begins the next.
    await app.script([build({ install: 'at once' })], [done()]);
    await app.reply(app.chat, await app.say('Three.'));
    await untilRuns(4);
    // A post that comes during the last call begins the next turn as the reply is stored.
    await app.script([{ hold: true }, done()], [done()]);
    await app.say('Four.');
    await untilHeld();
    const five = await app.say('Five.');
    await app.star().releaseForTest();
    await app.reply(app.chat, five);
    await untilRuns(6);
    await app.star().setTurnDeadlineForTest(1_000);
    await app.script([{ hold: true }, done()]);
    await app.reply(app.chat, await app.say('Six.'));
    await untilRuns(7);
    await app.script([{ hold: true }, done()]);
    await app.star().setTurnDeadlineForTest(20_000);
    await app.say('Seven.');
    await untilHeld(3);
    await app.jennifer.client.orgTree.deleteNode(app.chat);
    await app.star().releaseForTest();
    await untilRuns(8);
    app.dispose();
  });

  // MUTATIONS: send none while a tool runs. Go on sending them once the run is over.
  it('tells the chat\'s pages that the run goes on while a tool takes its time, and no more after it', async () => {
    const app = await appWithParts({ signalMs: 200 });
    const pieces = await hear(app.sally, app.chat);
    await app.script([{ tool: 'wait_for_test', args: { id: 'x' } }], [done()]);
    const post = await app.say('Go.');
    await untilHeld();
    const from = pieces.length;
    await vi.waitFor(() => { expect(pieces.slice(from).filter(({ text }) => text === '').length).toBeGreaterThanOrEqual(3); });
    await app.star().releaseForTest();
    await app.reply(app.chat, post);
    await vi.waitFor(() => { expect(runs(app.chat).at(-1)).toBe('run over'); });
    const after = pieces.length;
    await new Promise((r) => setTimeout(r, 1_000));
    expect(pieces.slice(after)).toEqual([]);
    app.dispose();
  });
});

describe('what a page is sent', { timeout: 60_000 }, () => {
  // MUTATIONS: send a tool's own words before it has run. Send no reasoning. Say nothing as a call begins.
  it('is the reasoning, which call has begun, and a tool\'s words about what it did once it has done it, where the host sends those', async () => {
    const app = await appWithParts();
    const pieces = await hear(app.sally, app.chat);
    await app.script([{ reasoning: 'A file is missing.' }, write('a.md')], [done()]);
    await app.reply(app.chat, await app.say('Go.'));
    expect(words(pieces)).toMatch(/A file is missing\.\s*\n\S* preparing write_test…\s*\n\S* wrote a\.md as oid-of-a\.md/);
    app.dispose();
  });

  // A page is sent words from a timer as well as from the turn's own steps. MUTATION: let a send that fails throw.
  it('costs the turn nothing where it cannot be sent', async () => {
    const app = await appWithParts({ signalMs: 20, sendsFail: true });
    await app.script([{ hold: true }, { reasoning: 'A file is missing.\n' }, write('a.md')], [done()]);
    const post = await app.say('Go.');
    await untilHeld();
    await untilLogged('nebula.StarTest.parts', 'a send failed', 3); // of the timer's, since the model has said nothing
    await app.star().releaseForTest();
    expect(await app.said(post)).toBe('Done.');
    expect(logged('nebula.Star.turn', 'a page was not sent what a turn streamed').length).toBeGreaterThan(3);
    app.dispose();
  });

  // MUTATION: send each piece as it comes.
  it('is joined up from the model\'s small pieces, so that a page hears a few times a second', async () => {
    const app = await appWithParts();
    const pieces = await hear(app.sally, app.chat);
    const thought = 'First I read the file, then I look at what it lacks, and then I write it.';
    await app.script([...thought.split(/(?<= )/).map((reasoning) => ({ reasoning })), ...[done()].flat()]);
    await app.reply(app.chat, await app.say('Go.'));
    expect(words(pieces)).toContain(thought);
    // Its longest word and the space after it are 6 characters, so a page that heard every piece heard none this long.
    const said = pieces.filter(({ text }) => text !== '' && thought.includes(text));
    expect(said.map(({ text }) => text.length >= 32)).toEqual([true, true]);
    app.dispose();
  });
});
