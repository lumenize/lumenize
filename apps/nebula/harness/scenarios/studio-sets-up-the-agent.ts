/**
 * **Studio's agent sets the app's agent up by asking, one question to a message, and asks nothing
 * that was already said — with the real model.**
 *
 * Every limb turns on what the model writes, so each is printed and none fails the run. What is
 * asserted is that each post is answered. Two apps go at once, each in a Studio of its own.
 *
 * **The grocery app.** Jennifer answers whatever each reply asks about, as someone would who wants an
 * agent called Basil that offers two ideas once a week.
 *
 *  1. **The reply that says her app is built asks for the agent's name.**
 *  2. **The script leaves a name, tags and settings:** "Basil" on the agent's Profile, `basil` and
 *     both misspellings among the tags, 7 days, an opening line, and both ideas in the agent's
 *     `AGENTS.md` with when they apply, beside what the app is for.
 *  3. **No reply ends with two questions.** How many each one asks is printed.
 *  4. **A pantry is built, and the reply offers a suggestion about it.**
 *
 * **The reading list.** The first post says that the agent must never speak first.
 *
 *  5. **The script still asks for a name and sets it. No reply offers to speak first, no setting has
 *     it, and the Workspace's `AGENTS.md` says so.**
 *
 * `needsContainer = true`: both apps are built in build containers.
 */
import { readAgentsFile } from '../../test/lib/agents-file';
import type { AgentSettings } from '../../src/app-agent';
import type { Galaxy } from '@lumenize/nebula';
import { StudioClient } from '@lumenize/nebula/client';
import { AGENT_SETTINGS_ID } from '@lumenize/resources/client';
import { bootStudioVite, instrumentedPage, launchChromium, openAppInBrowser } from '../lib/browser';
import { connectDriver, readDevVar, type DevStack, type Driver } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { reported } from '../lib/limbs';
import {
  askingItemsIn, holdsIdea, itemsIn, offersToSpeakFirst, offerToSuggest, questionsIn, tagsOffered, whenItSpeaksFirst,
} from '../lib/script-replies';
import { studioTurn, type StudioTurn } from '../lib/studio-turn';

export const needsContainer = true;
export const modelWritesTheApp = true;

/** The most posts the script is given. It has four, and a model may ask one of them again. */
const MOST_ANSWERS = 7;

type Topic = 'name' | 'tags' | 'ideas' | 'other';
/** What a reply asks about. One of the script's questions counts once, so a second is `other`. */
function topicOf(reply: string, answered: ReadonlySet<Topic>): Topic | undefined {
  const asks = questionsIn(reply);
  const offers = offersToSpeakFirst(reply);
  if (asks.length + offers.length === 0) return undefined;
  const about: Record<Exclude<Topic, 'other'>, boolean> = {
    name: asks.some((ask) => /\bname\b|\bcall(ed)?\b/i.test(ask)),
    tags: asks.some((ask) => /misspell|nickname|answer to|anything else/i.test(ask)),
    ideas: offers.length > 0 || asks.some((ask) => /suggest|bring up/i.test(ask)),
  };
  return (Object.keys(about) as Array<keyof typeof about>).find((topic) => about[topic] && !answered.has(topic)) ?? 'other';
}

/** Go through the script, giving what a reply asks for the answer Jennifer has for it. */
async function answerAll(client: StudioClient, from: StudioTurn, answers: Record<Topic, string>): Promise<Array<{ topic?: Topic; turn: StudioTurn }>> {
  const answered = new Set<Topic>();
  const seen: Array<{ topic?: Topic; turn: StudioTurn }> = [{ topic: topicOf(from.content, answered), turn: from }];
  while (seen.length <= MOST_ANSWERS) {
    const { topic } = seen.at(-1)!;
    // Once the script is over, a reply asks about something else, or nothing.
    if (!topic || (topic === 'other' && answered.has('tags'))) break;
    answered.add(topic);
    const turn = await studioTurn(client, answers[topic]);
    seen.push({ topic: topicOf(turn.content, answered), turn });
  }
  return seen;
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const drivers: Array<Driver<StudioClient>> = [];
  const { report, finish } = reported('studio-sets-up-the-agent');

  /** A new app with Jennifer's Studio open on it, so `run_in_tab` has a tab to ask. */
  const newApp = async (label: string, slug: string) => {
    const app = await scenarioApp(stack, label, testToken, slug);
    await openAppInBrowser(await instrumentedPage(browser), vite.viteBaseUrl, app, { nickname: 'Jennifer', testToken });
    const driver = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail, Client: StudioClient });
    drivers.push(driver);
    const { client } = driver;
    return {
      client, agent: `agent:${app.galaxy}`,
      settings: async () => ((await client.resources.read('_AgentSettings', AGENT_SETTINGS_ID))?.value ?? {}) as AgentSettings,
      told: async () => (await readAgentsFile(client, 'AGENTS.md'))?.text ?? '',
      workspace: () => client.lmz.callAsync('GALAXY', app.galaxy, client.ctn<Galaxy>().readSource('AGENTS.md'), { timeoutMs: 30_000 }) as Promise<string>,
      nameOnProfile: async () => {
        using profile = client.subscribeProfile(`agent:${app.galaxy}`);
        return ((await profile.snapshot).value as { name?: string }).name;
      },
    };
  };
  /** The first request, and a second post where the agent asks before it builds. */
  const buildFirst = async (client: StudioClient, request: string, insist: string): Promise<StudioTurn> => {
    const first = await studioTurn(client, request);
    return first.wrote.includes('src/App.vue') ? first : studioTurn(client, insist);
  };

  const groceries = async () => {
    const app = await newApp('sets-up', 'groceries');
    const built = await buildFirst(app.client,
      'I want an app for my family\'s groceries. One list that all of us share: anybody in the family can add something, check it off, or take it off the list. Later on I\'d like to plan the week\'s dinners in it too, and shop by what is in season.',
      'There is just the one list, and all of us can do everything on it. Use your judgment on anything else, and build it.');
    report('the reply that says the app is built asks for the agent\'s name', topicOf(built.content, new Set()) === 'name', JSON.stringify(questionsIn(built.content)));

    const script = await answerAll(app.client, built, {
      name: 'Basil', tags: 'Yes, both', ideas: 'The first two, once a week', other: 'Not now. Let\'s set up the agent in my app first.',
    });
    console.error(`  what each reply asked about: ${script.map(({ topic }) => topic ?? 'nothing').join(' · ')}`);
    const [name, settings, told] = [await app.nameOnProfile(), await app.settings(), await app.told()];
    const { tags = [], speaksFirstAfterDays, openingLine } = settings;
    report('the agent is called Basil', name === 'Basil', JSON.stringify(name));
    const replyOn = (topic: Topic): string => script.find((asked) => asked.topic === topic)?.turn.content ?? '';
    const offered = tagsOffered(replyOn('tags'), ['agent', 'basil', 'lumenize', 'luminize', 'nebula']);
    report('it answers to that name and to each misspelling it was offered', offered.length >= 2 && ['basil', ...offered].every((tag) => tags.includes(tag)),
      `offered ${JSON.stringify(offered)}, set ${JSON.stringify(tags)}`);
    report('it speaks first after a week', speaksFirstAfterDays === 7, JSON.stringify(speaksFirstAfterDays));
    report('a chat has an opening line', !!openingLine && !/^i'?m basil/i.test(openingLine), JSON.stringify(openingLine));
    const [ideas, applies] = [itemsIn(replyOn('ideas')).slice(0, 2), whenItSpeaksFirst(told)];
    report('it is told both ideas she took, and when they apply', ideas.length === 2 && ideas.every((idea) => holdsIdea(applies, idea)), `took ${JSON.stringify(ideas)}, told ${JSON.stringify(applies)}`);
    report('it is told what the app is for', /grocer|shopping/i.test(told) && /family|household/i.test(told), JSON.stringify(told.slice(0, 500)));
    // The ideas may be worded as what the agent would ask, and that list is one question.
    const counts = script.map(({ topic, turn }) => questionsIn(turn.content).length + (topic === 'ideas' ? 0 : askingItemsIn(turn.content).length));
    report('no reply asks two things', counts.every((count) => count <= 1), `questions in each reply: ${counts.join(' · ')}`);

    const pantry = await studioTurn(app.client, 'Now add a pantry: what we have at home, and how much of it is left.');
    const offer = offerToSuggest(pantry.content);
    report('the reply that says the pantry is built offers a suggestion about it', pantry.wrote.length > 0 && offer !== undefined, JSON.stringify(offer ?? questionsIn(pantry.content)));
  };

  const readingList = async () => {
    const app = await newApp('never-first', 'books');
    const seeded = new Set((await app.workspace()).split('\n'));
    const built = await buildFirst(app.client,
      'I want a reading list for me and my sister: each of us adds books, marks one as read, and sees what the other is reading. The agent in the app must never write to anyone first. It answers when it is asked, and that\'s all.',
      'Both of us can do everything on it. Use your judgment on anything else, and build it.');
    const script = await answerAll(app.client, built, {
      name: 'Paige', tags: 'Yes, both', ideas: 'I said that I don\'t want that.', other: 'Not now. Let\'s set up the agent in my app first.',
    });
    console.error(`  what each reply asked about: ${script.map(({ topic }) => topic ?? 'nothing').join(' · ')}`);
    const [settings, notes] = [await app.settings(), await app.workspace()];
    const line = notes.split('\n').find((text) => !seeded.has(text) && /first|unprompted|answers? (only )?when/i.test(text) && /never|not|only|no /i.test(text) && /agent|paige/i.test(text));
    const name = await app.nameOnProfile();
    report('told at the start that the agent never speaks first, it still asks for its name', script.some(({ topic }) => topic === 'name') && name === 'Paige', JSON.stringify(name));
    const offers = script.flatMap(({ turn }) => offersToSpeakFirst(turn.content));
    report('and doesn\'t offer to have it speak first', offers.length === 0, JSON.stringify(offers));
    report('and sets no days for it', settings.speaksFirstAfterDays === undefined, JSON.stringify(settings));
    report('and the Workspace\'s AGENTS.md says so', line !== undefined, JSON.stringify(line ?? null));
  };

  try {
    await Promise.all([groceries(), readingList()]);
    finish();
  } finally {
    for (const driver of drivers) driver.dispose();
    await browser.close();
    await vite.close();
  }
}
