/**
 * The agent of an app that suggests something: in the replies a draw picks, and first in a chat that
 * has gone quiet.
 *
 * vitest-plugin with the model and the draw scripted, and the clock moved a day at a time. A running
 * system can't be asked for a draw of exactly 0.2, or for a week to pass. The `/live` scenario
 * `app-agent-suggests` asks the real model for a suggestion.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { APP_CHATS_NODE_ID, ROOT_NODE_ID, writtenByAgent } from '@lumenize/resources';
import type { RecordedClaims } from '@lumenize/mesh';
import { notesOn } from './agent-notes';
import type { StarTest } from './index';
import { hear, scriptedStar, watchLogs } from './scripted-star';

const { logged, untilLogged } = watchLogs();
afterEach(() => { vi.useRealTimers(); });

const DAY = 24 * 60 * 60 * 1000;
const SUGGEST = 'This reply gets one of the suggestions', NONE = 'This reply gets none of the suggestions';

/**
 * {@link scriptedStar} on the day after its first posts: Sally's, in a chat of her own, and one of hers
 * in a chat with Sam. Each has its reply. The clock stands where the daily run is due.
 */
async function quietApp() {
  const app = await scriptedStar();
  const alone = await app.sally.client.chats.open([]);
  const both = await app.sally.client.chats.open([app.sam.sub]);
  await app.script([{ text: 'A crumble.' }], [{ text: 'Hello, both.' }]);
  const hers = await app.post(app.sally, alone, 'What can I bake?');
  await app.reply(alone, hers);
  await app.ask(app.sally, both, 'Hello.');
  const [{ due }] = await app.star().jobsForTest() as unknown as [{ due: number }];

  /** Go to a day of the run, the first after the posts being 1, and some time after it. */
  const at = (day: number, afterMs = 0): void => { vi.setSystemTime(due + day * DAY + afterMs); };
  at(1);
  return {
    ...app, alone, both, at,
    /** Her first post, which has its reply. */
    hers,
    /** Run what is due, and answer the posts in which the agent has spoken first to Sally alone. */
    run: async (): Promise<string[]> => {
      await app.star().runDueJobsForTest();
      return app.spokeFirst(alone);
    },
  };
}

describe('the daily run', { timeout: 60_000 }, () => {
  // MUTATIONS: count a day as a whole one, so the second day of three has no post. Count the agent's
  // answers with the posts where it spoke first, and it stops a day early. Let it speak first a fourth
  // time. Take a chat of two. Set a job for each chat. Speak first where no setting asks for it. Count
  // the days from the person's last post alone.
  it('has the agent speak first on three quiet days in a row, and then not until the person has posted', async () => {
    const app = await quietApp();
    expect((await app.star().jobsForTest() as unknown as Array<{ id: string }>).length).toBe(1);

    await app.script([{ text: 'Not wanted.' }]);
    expect(await app.run()).toEqual([]); // no setting asks for it
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.script([{ text: 'Plan the week?' }], [{ text: 'A pie?' }], [{ text: 'Soup?' }], [{ text: 'A fourth.' }]);
    app.at(2);
    expect(await app.run()).toEqual(['Plan the week?']);
    app.at(3);
    expect(await app.run()).toEqual(['Plan the week?', 'A pie?']);
    app.at(4);
    expect(await app.run()).toEqual(['Plan the week?', 'A pie?', 'Soup?']);
    app.at(5);
    expect(await app.run()).toEqual(['Plan the week?', 'A pie?', 'Soup?']);

    app.at(5, 60_000);
    await app.script([{ text: 'Leek and potato.' }], [{ text: 'A crumble?' }]);
    await app.ask(app.sally, app.alone, 'Which soup?');
    app.at(6);
    expect(await app.run()).toEqual(['Plan the week?', 'A pie?', 'Soup?', 'A crumble?']);

    // Two days are counted from the agent's own post, and not from Sally's.
    await app.settings({ speaksFirstAfterDays: 2 });
    await app.script([{ text: 'Bread?' }]);
    app.at(7);
    expect((await app.run()).length).toBe(4);
    app.at(8);
    expect((await app.run()).at(-1)).toBe('Bread?');
    expect(await app.spokeFirst(app.both)).toEqual([]);
    app.dispose();
  });

  // MUTATIONS: send the notes; send every tool; run any tool the model names; send the page a signal.
  it('starts a turn that has no notes and two tools, and sends a page nothing until it posts', async () => {
    const app = await quietApp();
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.tell('ideas.md', 'Ask whether they want to plan the week.');
    await notesOn(app.sally.profileId, app.sally.client.claims as unknown as RecordedClaims, { star: app.dev, write: ['- Her knee is bad.'] });
    const heard = await hear(app.sally, app.alone);
    await app.script(
      [
        { tool: 'open_file', args: { path: 'ideas.md' } }, { tool: 'query_resources', args: { typeName: 'Item', nodeId: app.lists } },
        { tool: 'open_file', args: { path: 'ideas.md', post: app.hers } },
      ],
      [{ text: 'Plan the week?' }],
    );
    expect(await app.run()).toEqual(['Plan the week?']);

    const calls = (await app.rounds()).flatMap((round) => round.calls);
    expect(calls[0]!.result).toBe('Ask whether they want to plan the week.');
    expect(calls[1]!.error).toMatch(/query_resources/);
    expect(calls[1]!.result).toBeUndefined();
    expect(calls[2]!.error).toBe('unknown key on open_file args: \'post\'');
    expect(calls.every(({ claims, messageSnapshot }) => claims === undefined && messageSnapshot === undefined)).toBe(true);
    expect(await app.star().toolsOfferedForTest()).toEqual({ find_people: ['name'], open_file: ['path', 'offset'] });
    const sent = (await app.requests()).at(-1)!.map(({ content }) => JSON.stringify(content)).join('\n');
    expect(sent).toContain('# You speak first');
    expect(sent).toContain('What can I bake?');
    expect(sent).not.toContain('Your notes about');
    expect(sent).not.toContain('Her knee is bad.');
    expect(sent).not.toContain('# The post to answer');
    expect(heard).toEqual([]);
    app.dispose();
  });

  // MUTATIONS: choose the chats before the settings come. Have a post wait for the turn in progress, and
  // the turn that spoke first posts as well. Don't look at a chat again after the turn of another.
  it('leaves a chat to the person who posts there while it waits, or while the agent is about to speak', async () => {
    const app = await quietApp();
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.script([{ text: 'Rye.' }], [{ text: 'Not wanted.' }]);
    await app.star().holdSettingsForTest();
    const run = app.run();
    await untilLogged('nebula.StarTest.hold', 'held');
    await app.ask(app.sally, app.alone, 'And which bread?');
    await app.star().releaseForTest();
    expect(await run).toEqual([]);

    app.at(2);
    await app.script([{ hold: true }, { text: 'Not wanted.' }], [{ text: 'Spelt.' }]);
    const next = app.run();
    await untilLogged('nebula.StarTest.hold', 'held', 2);
    expect((await app.ask(app.sally, app.alone, 'And which flour?')).said).toBe('Spelt.');
    await app.star().releaseForTest();
    expect(await next).toEqual([]);

    // Sam posts while the agent is writing to Sally, whose chat has been quiet for longer.
    const sams = await app.sam.client.chats.open([]);
    await app.script([{ text: 'Yes.' }]);
    await app.ask(app.sam, sams, 'Can I freeze bread?');
    app.at(4);
    await app.script([{ hold: true }, { text: 'Plan the week?' }], [{ text: 'Three months.' }], [{ text: 'Not wanted.' }]);
    const last = app.run();
    await untilLogged('nebula.StarTest.hold', 'held', 3);
    await app.ask(app.sam, sams, 'For how long?');
    await app.star().releaseForTest();
    expect(await last).toEqual(['Plan the week?']);
    expect(await app.spokeFirst(sams)).toEqual([]);
    app.dispose();
  });

  // MUTATION: count a chat as due whenever its days are no fewer than the setting's.
  it('speaks first nowhere where the setting is below nothing, as someone may write for "never"', async () => {
    const app = await quietApp();
    await app.settings({ speaksFirstAfterDays: -1 });
    await app.script([{ text: 'Not wanted.' }], [{ text: 'Not wanted.' }]);
    expect(await app.run()).toEqual([]);
    expect(await app.spokeFirst(app.both)).toEqual([]);
    app.dispose();
  });

  // MUTATION: put its grant back only as a turn starts.
  it('speaks first although an admin took the agent\'s grant away since', async () => {
    const app = await quietApp();
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.jennifer.client.orgTree.revokePermission(APP_CHATS_NODE_ID, app.agent);
    await app.script([{ text: 'Plan the week?' }]);
    expect(await app.run()).toEqual(['Plan the week?']);
    app.dispose();
  });

  // MUTATION: let what a chat's read throws end the run, and Sally hears nothing.
  it('leaves out a chat that the agent may no longer read, and speaks first in the rest', async () => {
    const app = await quietApp();
    const sams = await app.sam.client.chats.open([]);
    await app.script([{ text: 'Yes.' }]);
    await app.ask(app.sam, sams, 'Can I freeze bread?');
    app.at(2);
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.jennifer.client.orgTree.reparentNode(sams, APP_CHATS_NODE_ID, ROOT_NODE_ID);
    await app.script([{ text: 'Plan the week?' }]);
    expect(await app.run()).toEqual(['Plan the week?']);
    expect(logged('nebula.Star.quietChats').map(({ level, data }) => [level, (data as { chat: string }).chat])).toContainEqual(['warn', sams]);
    app.dispose();
  });

  // The person's post may commit while the agent's own is checked, with nothing left between the two
  // to ask. MUTATION: ask whether the turn stands only before that check, and both posts are there.
  it('posts nothing where the person posts as its own post is being stored', async () => {
    const app = await quietApp();
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.script([{ text: 'Plan the week?' }], [{ text: 'Spelt.' }]);
    // Each check takes two seconds: the round's, then the post's. Hers starts halfway into the first.
    await app.land('slow', 2_000);
    const run = app.star().runDueJobsForTest();
    await vi.waitFor(() => {
      expect(logged('nebula.Resources.ontology', 'facet cold load').map(({ data }) => (data as { version: string }).version)).toContain('slow');
    }, { timeout: 15_000, interval: 20 });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    // Her page still runs the version before, so this names none, as a call for a platform type may.
    const { client } = app.sally;
    const hers = crypto.randomUUID();
    await client.lmz.callAsync('STAR', app.dev, client.ctn<StarTest>().resources.transaction(undefined, {
      [hers]: { op: 'create', typeName: '_ChatMessage', nodeId: app.alone, value: { content: 'And which flour?' } },
    }), { timeoutMs: 30_000 });
    await run;
    await app.land('v1'); // so that her page may read again
    expect((await app.reply(app.alone, hers)).value.content).toBe('Spelt.');
    expect(await app.spokeFirst(app.alone)).toEqual([]);
    expect((await app.rounds()).map(({ text }) => text)).toContain('Plan the week?');
    app.dispose();
  });

  // MUTATIONS: take the chats in the other order. Begin every turn at once. Go on for as long as it takes.
  it('takes the chats one after another, the longest quiet first, and starts no turn after ten minutes', async () => {
    const app = await quietApp();
    const sams = await app.sam.client.chats.open([]);
    await app.script([{ text: 'Yes.' }]);
    await app.ask(app.sam, sams, 'Can I freeze bread?');
    app.at(2);
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.script([{ hold: true }, { text: 'Plan the week?' }], [{ text: 'Not wanted.' }]);
    const run = app.run();
    await untilLogged('nebula.StarTest.hold', 'held');
    app.at(2, 11 * 60_000);
    await app.star().releaseForTest();
    expect(await run).toEqual(['Plan the week?']);
    expect(await app.spokeFirst(sams)).toEqual([]);
    expect(logged('nebula.Star.quietChats').map(({ data }) => (data as { left: number }).left)).toEqual([1]);
    app.dispose();
  });

  // MUTATION: post that the turn failed, as a turn that answers somebody does.
  it('posts nothing where the turn fails, says so in the log, and tries again the next day', async () => {
    const app = await quietApp();
    await app.settings({ speaksFirstAfterDays: 1 });
    await app.script([{ status: 400 }], [{ text: 'Plan the week?' }]);
    const before = (await app.postsOn(app.alone)).length;
    expect(await app.run()).toEqual([]);
    expect((await app.postsOn(app.alone)).length).toBe(before);
    expect(logged('nebula.Star.turn', 'turn failed').map(({ data }) => (data as { chat: string }).chat)).toEqual([app.alone]);
    app.at(2);
    expect(await app.run()).toEqual(['Plan the week?']);
    app.dispose();
  });
});

describe('a suggestion in some of the replies', { timeout: 60_000 }, () => {
  // MUTATIONS: take a draw of exactly the chance. Take a chance nobody set as one of 1. Tell a
  // reply that wasn't drawn nothing.
  it('is asked for where the draw is under the chance the app sets, and never where it sets none', async () => {
    const app = await scriptedStar();
    const chat = await app.sally.client.chats.open([]);
    await app.script([{ text: 'One.' }], [{ text: 'Two.' }], [{ text: 'Three.' }]);
    await app.star().scriptDrawsForTest(0, 0.19, 0.2);
    await app.ask(app.sally, chat, 'one');
    await app.settings({ suggestionChance: 0.2 });
    await app.ask(app.sally, chat, 'two');
    await app.ask(app.sally, chat, 'three');
    const sent = (await app.requests()).map((messages) => messages[1]!.content as string);
    expect(sent.map((content) => [SUGGEST, NONE].filter((line) => content.includes(line)))).toEqual([[NONE], [SUGGEST], [NONE]]);
    app.dispose();
  });
});
