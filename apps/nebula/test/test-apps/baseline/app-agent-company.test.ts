/**
 * The agent of an app in a chat that more than one person shares: which posts it answers, whom it
 * asks after a refusal, and whose claims it then acts under.
 *
 * vitest-plugin with Clef 2 and the model scripted, since neither can be made to give a chance of
 * exactly 0.3, to fail, or to wait while someone else posts. The `/live` scenario
 * `app-agent-in-company` asks the real ones.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { CHAT_LABEL, ORG_TREE_QUERY, writtenByAgent, type OrgNodeValue } from '@lumenize/resources';
import type { StoredRound } from '../../../src/model-reply';
import { hear, scriptedStar, watchLogs } from './scripted-star';
import { failingGalaxyReads, type ProfileTest } from './index';

const { logged, untilLogged } = watchLogs();
afterEach(() => { vi.useRealTimers(); });
const untilHeld = (): Promise<void> => untilLogged('nebula.StarTest.hold', 'held');

/** {@link scriptedStar}, with the chat of Sally and Sam open and a name on each one's Profile. */
async function inCompany() {
  const app = await scriptedStar();
  for (const [person, nickname] of [[app.sally, 'Sally'], [app.sam, 'Sam']] as const) {
    await person.client.patchMyProfile({ nickname });
    // A page holds the tree from the moment it connects, and the Star learns whose page it is from that.
    await person.client.resources.subscribeCurrent(ORG_TREE_QUERY).ready;
  }
  return {
    ...app,
    both: await app.sally.client.chats.open([app.sam.sub]),
    /** The post each question to Clef 2 was about. */
    askedAbout: async (): Promise<string[]> => (await app.clefAsked()).map((sent) => sent.split('\n').at(-1)!),
    /** The chats beneath the `chats` node, by their ids. */
    chats: async (): Promise<string[]> => Object.values((await app.jennifer.client.resources.queryCurrent(ORG_TREE_QUERY)).snapshots)
      .filter(({ value }) => (value as unknown as OrgNodeValue).label === CHAT_LABEL).map(({ resourceId }) => resourceId).sort(),
  };
}

describe('which posts the agent answers where two people are', { timeout: 60_000 }, () => {
  // MUTATIONS: answer above 0.3 and not at it; take a failed call as "no"; leave the record as it
  // was after a post passed over; send the page a signal before the choice.
  it('are the ones Clef 2 gives a chance of 0.3, and the ones it gives no answer for', async () => {
    const app = await inCompany();
    const pieces = await hear(app.sam, app.both);
    await app.clef(0.3, 0.29, { status: 500 });
    await app.script([{ text: 'Added.' }], [{ text: 'Eggs.' }]);
    const at = await app.post(app.sally, app.both, 'add milk');
    expect((await app.reply(app.both, at)).value.content).toBe('Added.');
    const under = await app.post(app.sally, app.both, 'can you stop for milk?');
    await app.settled(app.both, under);
    const failed = await app.post(app.sam, app.both, 'what else is there?');
    expect((await app.reply(app.both, failed)).value.content).toBe('Eggs.');

    expect((await app.postsOn(app.both)).filter(({ meta }) => writtenByAgent(meta)).map(({ value }) => value.answers)).toEqual(expect.arrayContaining([[at], [failed]]));
    expect((await app.postsOn(app.both)).length).toBe(5);
    expect(new Set(pieces.map(({ replyTo }) => replyTo))).toEqual(new Set([at, failed]));
    expect(await app.askedAbout()).toEqual(['Sally: add milk', 'Sally: can you stop for milk?', 'Sam: what else is there?']);
    // A post passed over is still among the posts the next turn is sent.
    const [, last] = await app.requests();
    expect(last![1]!.content).toContain('can you stop for milk?');
    expect((await app.requests()).length).toBe(2);
    app.dispose();
  });

  // MUTATIONS: ask before the turn is in the chat's record, and Sally's post is asked about twice.
  // Send the posts that came later.
  it('are asked about once each, in order, when one comes while Clef 2 is asked about another', async () => {
    const app = await inCompany();
    await app.clef({ hold: 0.1 }, 0.9, 0.1);
    await app.script([{ text: 'There is.' }]);
    const hers = await app.post(app.sally, app.both, 'I am so tired');
    await untilHeld();
    const his = await app.post(app.sam, app.both, 'is there milk?');
    const last = await app.post(app.sally, app.both, 'off to bed');
    expect(await app.askedAbout()).toEqual(['Sally: I am so tired']);
    await app.star().releaseForTest();
    expect((await app.reply(app.both, his)).value).toEqual({ content: 'There is.', answers: [his] });
    await app.settled(app.both, last);
    expect(await app.askedAbout()).toEqual(['Sally: I am so tired', 'Sam: is there milk?', 'Sally: off to bed']);
    expect((await app.clefAsked())[1]).not.toContain('off to bed');
    expect(logged('nebula.Star.turn', 'post passed over').map(({ data }) => (data as { post: string }).post)).toEqual([hers, last]);
    app.dispose();
  });

  // MUTATIONS: keep no turn in the record until the choice is made, and the post is never taken up again.
  it('are asked about again after a restart cut the question off, and passed over once', async () => {
    const app = await inCompany();
    await app.clef({ hold: 0.9 }, 0.1);
    const post = await app.post(app.sally, app.both, 'I am so tired');
    await untilHeld();
    await app.restart();
    await app.settled(app.both, post);
    expect(await app.askedAbout()).toEqual(['Sally: I am so tired', 'Sally: I am so tired']);
    expect((await app.postsOn(app.both)).length).toBe(1);
    app.dispose();
  });

  // The app's own tag comes first, before any turn has asked the Galaxy for the settings.
  // MUTATIONS: read no list of tags. Ask Clef 2 about each post and let a tag outrank its answer.
  // Ask it in a chat with one person. Tell the model its name alone, and it leaves a post that tags
  // "@grocery helper" to somebody of that name.
  it('are every post that tags it and every post in a chat with one person, with nothing asked', async () => {
    const app = await inCompany();
    await app.settings({ tags: ['Grocery Helper'] });
    await app.clef(0, 0, 0, 0);
    await app.script(...['One.', 'Two.', 'Three.', 'Four.'].map((text) => [{ text }]));
    for (const text of ['@Grocery Helper milk?', '@Agent, milk?', 'and eggs, @groceryhelper?']) await app.reply(app.both, await app.post(app.sally, app.both, text));
    const alone = await app.sally.client.chats.open([]);
    await app.reply(alone, await app.post(app.sally, alone, 'I am so tired'));
    expect(await app.clefAsked()).toEqual([]);
    expect((await app.requests())[0]![0]!.content).toContain('Your name is Agent. A post that says @agent or @Grocery Helper is talking to you, whatever your name is.');
    app.dispose();
  });

  // MUTATION: ask for its name once a day, as for a person's.
  it('are told by the name the agent has now, though it was another a moment ago', async () => {
    const app = await inCompany();
    await app.clef(0, 0);
    await app.settled(app.both, await app.post(app.sally, app.both, 'I am so tired'));
    const studio = await app.studio();
    await studio.lmz.callAsync('PROFILE', app.agent, studio.ctn<ProfileTest>().patchProfile({ name: 'Basil' }));
    await app.settled(app.both, await app.post(app.sally, app.both, 'basil is all we need'));
    expect((await app.clefAsked()).map((sent) => /assistant: (\w+)/.exec(sent)![1])).toEqual(['Agent', 'Basil']);
    app.dispose();
  });

  // MUTATIONS: send every post there is. Leave out the app's types. Ask for the settings each time.
  it('are told from the rest by what Clef 2 is sent: the app, who is there, and the last few posts', async () => {
    const app = await inCompany();
    await app.clef(0, 0.9);
    await app.script([{ text: 'Shall I add\nmilk?' }]);
    await app.reply(app.both, await app.post(app.sally, app.both, '@agent we are out of milk'));
    // A Galaxy that refuses is one the Star's log names, and this post holds no `@` to ask it about.
    failingGalaxyReads.add(app.galaxy);
    await app.settled(app.both, await app.post(app.sam, app.both, 'I can stop'));
    expect(logged('nebula.Star.firstCalls', 'a call failed')).toEqual([]);
    expect(await app.clefAsked()).toEqual([[
      `A group chat inside an app called ${app.galaxy.split('.')[1]}. The app keeps these kinds of things: Item.`,
      'People in it: Sally, Sam.', 'The app\'s assistant: Agent.', '',
      'Sally: @agent we are out of milk', 'Agent: Shall I add milk?', 'Sam: I can stop',
    ].join('\n')]);
    await app.clef(0);
    await app.settled(app.both, await app.post(app.sally, app.both, 'thanks @sam'));
    expect(logged('nebula.Star.firstCalls', 'a call failed').map(({ data }) => (data as { call: string }).call)).toEqual(['settings']);
    failingGalaxyReads.delete(app.galaxy);
    for (let i = 0; i < 10; i++) await app.post(app.jennifer, app.both, `${i}`.repeat(1_200));
    await app.clef(0);
    const last = await app.post(app.sam, app.both, '@sam the end');
    await app.settled(app.both, last);
    const posts = (await app.clefAsked()).at(-1)!.split('\n').slice(4);
    expect(posts.length).toBe(10);
    expect(posts.at(-1)).toBe('Sam: @sam the end');
    expect(posts[0]!.length).toBeLessThan(1_100);
    app.dispose();
  });
});

describe('asking the person who can say yes', { timeout: 60_000 }, () => {
  const QUESTION = 'Sam, Sally would like to know what is on your list. May I tell her?';

  // MUTATIONS: run Sam's turn under the claims of the chat's first post, and the read is refused.
  // Write the agent's question under Sally's claims, and it starts a turn.
  it('is a post in the chat of both, and his yes is what the read then runs under', async () => {
    const app = await inCompany();
    await app.sam.client.resources.transaction({ [crypto.randomUUID()]: { op: 'create', typeName: 'Item', nodeId: app.sams, value: { name: 'quinoa', bought: false } } });
    const alone = await app.sally.client.chats.open([]);
    const query = { tool: 'query_resources', args: { typeName: 'Item', nodeId: app.sams } };
    await app.script(
      [query], [{ tool: 'find_people', args: {} }], [{ text: 'I can\'t read that one. Shall I ask Sam?' }],
      [{ tool: 'open_chat', args: { people: [app.sam.sub], text: QUESTION } }], [{ text: 'I\'ve asked.' }],
      [query], [{ text: 'Sam said yes, so I looked with his access. His list has quinoa on it.' }],
    );
    const refused = await app.reply(alone, await app.post(app.sally, alone, 'what is on Sam\'s list?'));
    const [query1, found] = await app.callsOf(refused.id);
    expect(query1!.error).toMatch(/permission/i);
    expect(found!.result).toEqual({ people: expect.arrayContaining([{ sub: app.sally.sub, name: 'Sally' }, { sub: app.sam.sub, name: 'Sam' }]) });
    const chats = await app.chats();
    const asked = await app.reply(alone, await app.post(app.sally, alone, 'yes please'));
    expect((await app.callsOf(asked.id))[0]).toMatchObject({ result: { opened: app.both }, claims: { sub: app.sally.sub, act: { sub: app.agent } } });
    expect(await app.chats()).toEqual(chats);

    const [question, ...none] = await app.postsOn(app.both, app.sam);
    expect(none).toEqual([]);
    expect(question!.value).toEqual({ content: QUESTION });
    expect(question!.meta.recordedClaims.sub).toBe(app.agent);
    expect(question!.meta.recordedClaims.act).toBeUndefined();
    expect(await app.record(app.both)).toBeUndefined();
    expect(JSON.stringify([await app.rounds(), await app.postsOn(alone), await app.postsOn(app.both)])).not.toContain('quinoa');

    await app.clef(0.95);
    const told = await app.reply(app.both, await app.post(app.sam, app.both, 'sure'));
    expect(told.value.content).toMatch(/quinoa/);
    const [read] = await app.callsOf(told.id);
    expect(read).toMatchObject({ claims: { sub: app.sam.sub, act: { sub: app.agent } } });
    expect(JSON.stringify(read!.result)).toContain('quinoa');
    expect((await app.clefAsked()).at(-1)).toContain(`Agent: ${QUESTION}\nSam: sure`);
    expect((await app.requests())[5]![1]!.content).toContain(QUESTION);
    app.dispose();
  });

  // MUTATIONS: send Clef 2 or the model what the agent wrote later, as if it came first. Leave it out
  // of the model's request, and the agent asks him the same thing again.
  it('is not answered by a post that he wrote before the agent asked', async () => {
    const app = await inCompany();
    await app.script([{ hold: true }, { text: QUESTION }], [{ text: 'Sure what?' }]);
    const hers = await app.post(app.sally, app.both, '@agent what is on his list?');
    await untilHeld();
    const his = await app.post(app.sam, app.both, 'sure');
    await app.star().releaseForTest();
    expect((await app.reply(app.both, hers)).value.content).toBe(QUESTION);
    expect((await app.reply(app.both, his)).value.content).toBe('Sure what?');
    const [toClef] = await app.clefAsked();
    expect(toClef).toMatch(/list\?\nSam: sure$/);
    expect(toClef).not.toContain(QUESTION);
    const [, { content }] = (await app.requests())[1] as [unknown, { content: string }];
    const [soFar, after] = content.split('# The post to answer');
    expect(soFar).not.toContain(QUESTION);
    expect(after!.indexOf('"sure"')).toBeLessThan(after!.indexOf('# What you wrote after that post'));
    expect(after!.indexOf(QUESTION)).toBeGreaterThan(after!.indexOf('# What you wrote after that post'));
    app.dispose();
  });

  // MUTATIONS: open the chat before the names are checked. Post where the turn's own reply goes.
  it('is refused with an agent or a name for a person, with no text, and in the chat it is already in', async () => {
    const app = await inCompany();
    const before = await app.chats();
    await app.script([
      { tool: 'open_chat', args: { people: [app.agent], text: 'Hello?' } },
      { tool: 'open_chat', args: { people: ['anyone'], text: 'Hello?' } },
      { tool: 'open_chat', args: { people: [app.jennifer.sub], text: ' ' } },
      { tool: 'open_chat', args: { people: [app.sam.sub], text: 'Hello?' } },
    ], [{ text: 'I could not.' }]);
    const reply = await app.reply(app.both, await app.post(app.sally, app.both, '@agent ask everyone'));
    expect((await app.callsOf(reply.id)).map(({ error }) => error)).toEqual([
      expect.stringContaining(JSON.stringify(app.agent)), expect.stringContaining('"anyone"'),
      expect.stringMatching(/text is empty/), expect.stringMatching(/^That is the chat you are in/),
    ]);
    expect(await app.chats()).toEqual(before);
    expect((await app.postsOn(app.both)).length).toBe(2);
    app.dispose();
  });

  it('opens a chat that was not there, and says in the log for whom', async () => {
    const app = await inCompany();
    const alone = await app.sally.client.chats.open([]);
    await app.script([{ tool: 'open_chat', args: { people: [app.sam.sub, app.jennifer.sub], text: 'Hello, all.' } }], [{ text: 'Done.' }]);
    const reply = await app.reply(alone, await app.post(app.sally, alone, 'say hello to everyone'));
    const { opened } = (await app.callsOf(reply.id))[0]!.result as { opened: string };
    expect(opened).toBe(await app.jennifer.client.chats.open([app.sally.sub, app.sam.sub]));
    expect((await app.postsOn(opened, app.sam)).map(({ value }) => value.content)).toEqual(['Hello, all.']);
    expect(logged('nebula.Star.chats', 'chat created').at(-1)!.data).toMatchObject({ nodeId: opened, recordedClaims: { sub: app.sally.sub, act: { sub: app.agent } } });
    app.dispose();
  });

  // MUTATIONS: run `grant` as the agent, or under the claims of whoever posted first.
  it('lets the agent share his list on his yes, and not on hers', async () => {
    const app = await inCompany();
    await app.jennifer.client.orgTree.setPermission(app.sams, app.sam.sub, 'admin');
    const grant = { tool: 'grant', args: { nodeId: app.sams, sub: app.sally.sub, permission: 'read' } };
    await app.script([grant], [{ text: 'Only Sam can.' }], [grant], [{ text: 'Shared.' }]);
    const hers = await app.reply(app.both, await app.post(app.sally, app.both, '@agent share his list with me'));
    expect((await app.callsOf(hers.id))[0]!.error).toMatch(/permission/i);
    const his = await app.reply(app.both, await app.post(app.sam, app.both, 'fine by me, @agent'));
    expect((await app.callsOf(his.id))[0]).toMatchObject({ result: { holds: 'read' }, claims: { sub: app.sam.sub } });
    expect((await app.sally.client.resources.queryCurrent({ typeName: 'Item', nodeId: app.sams, filter: {} })).snapshots).toEqual([]);
    app.dispose();
  });
});

describe('find_people', { timeout: 60_000 }, () => {
  // MUTATIONS: ask for every name each time. Never ask again for one it has. Count the day from
  // each turn that hears a name and not from when it was written down.
  it('asks a Profile for the name it lacks, not again that day, and again a day later', async () => {
    const app = await inCompany();
    const sams = env.PROFILE.getByName(app.sam.profileId) as unknown as DurableObjectStub<ProfileTest>;
    const alone = await app.sally.client.chats.open([]);
    const find = async (args = {}): Promise<unknown> => {
      await app.script([{ tool: 'find_people', args }], [{ text: 'Those.' }]);
      return (await app.ask(app.sally, alone, 'who is here?')).calls[0]!.result;
    };
    const before = await sams.readsForTest();
    const everyone = { people: expect.arrayContaining([{ sub: app.sally.sub, name: 'Sally' }, { sub: app.sam.sub, name: 'Sam' }]) };
    expect(await find()).toEqual(everyone);
    expect(await sams.readsForTest()).toBe(before + 1);
    expect(await find()).toEqual(everyone);
    expect(await find({ name: 'sa' })).toEqual(everyone);
    expect(await find({ name: ' SAM' })).toEqual({ people: [{ sub: app.sam.sub, name: 'Sam' }] });
    expect(await sams.readsForTest()).toBe(before + 1);

    // The day passes while the model is at work, since no page's token would outlive it. The agent
    // then looks twice, and the second look finds the name as fresh as the first one left it.
    const look = { tool: 'find_people', args: {} };
    const asked = (await app.requests()).length;
    await app.script([{ hold: true }, look], [look], [{ text: 'Still those.' }]);
    const post = await app.post(app.sally, alone, 'and now?');
    await untilHeld();
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    await app.star().releaseForTest();
    await vi.waitFor(async () => { expect((await app.requests()).length).toBe(asked + 3); }, { timeout: 10_000 });
    vi.useRealTimers();
    expect(await sams.readsForTest()).toBe(before + 2);
    expect((await app.callsOf((await app.reply(alone, post)).id))[0]!.result).toEqual(everyone);
    app.dispose();
  });
});
