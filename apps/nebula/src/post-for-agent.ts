/**
 * Whether a post is for the agent, in a chat that more than one person shares with it: an app's agent,
 * or Studio's. A tag says so outright. For any other post Clef 2 is asked, a small model of Cloudflare's that answers
 * a question with a probability for each choice.
 */
import { debug } from '@lumenize/debug';
import { askOnce, type ModelCaller } from './model-call';
import { bareName, oneLine } from './prompt-text';

const CLEF_MODEL = '@cf/cloudflare/clef-2';

/** The agent answers a post when the chance that it is for the agent is this or more. Most posts
 *  score below 0.1 or above 0.9 (`experiments/experiment-clef-in-a-chat/RESULTS.md`). */
const ANSWER_AT = 0.3;

/** The slowest of the measured calls took 0.4 seconds. */
const CLEF_LIMIT_MS = 5_000;

/** How much of a chat Clef 2 is sent: the last few posts, and the start of a long one. */
export const CLEF_POSTS = 10;
const CLEF_POST_CHARS = 1_000;

/** The tag that works in every app, whatever its agent is called. */
const ALWAYS = 'agent';

/** Every tag that calls an agent whose own are `tags`, each without its `@`. An app's settings hold them. */
export function tagsOf(tags: readonly string[] = []): string[] {
  return [ALWAYS, ...tags].map((tag) => tag.normalize('NFC').replace(/^[\s@]+/, '').trim()).filter((tag) => tag !== '');
}

const literally = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/**
 * Whether `text` tags the agent: `@agent`, or `@` and one of `tags`, in any letter case. A tag of
 * two words matches with the space or without it. A letter or a digit on either side makes it part
 * of something longer, such as the address `sue@agent.example`, or `@basilica` where a tag is
 * `basil`.
 */
export function tagsAgent(text: string, tags: readonly string[] = []): boolean {
  const names = tagsOf(tags).map((tag) => tag.split(/\s+/).map(literally).join('\\s*'));
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])@(?:${names.join('|')})(?![\\p{L}\\p{M}\\p{N}_])`, 'iu').test(text.normalize('NFC'));
}

/** Whether `name` is one of the tags already, whatever its letter case and with or without its spaces.
 *  A tag that is only its first word is another tag, so `@basilrathbone` needs one of its own. */
export function isTag(name: string, tags: readonly string[] = []): boolean {
  return tagsOf(tags).some((tag) => bareName(tag) === bareName(name));
}

/** What Clef 2 is told of a kind of chat, and of the agent in it. */
export interface ClefWording {
  /** What the chat is. */
  about: string;
  /** What the agent is, ahead of its name. */
  agentIs: string;
  /** Which posts are for the agent. */
  forAgent: string;
}

/**
 * The words for a chat inside an app, whose slug and types say what it is for. `agent` is a label, as
 * {@link ChatForClef.agent} is.
 *
 * ⚠️ The words decide how well this works, so measure a change to them on the experiment's chats.
 * These missed 4 of its 57 posts for the agent, and took 1 of 57 between people for one (measured
 * 2026-12-23). With the app's types left out, they missed 7 and took 2. Names in quotes got
 * as many right: 6 of the 114 were wrong with them and without (2026-12-27, `names.mjs` there).
 */
export const inAnApp = ({ app, types, agent }: { app: string; types: readonly string[]; agent: string }): ClefWording => ({
  about: `A group chat inside an app called ${app}.${types.length > 0 ? ` The app keeps these kinds of things: ${types.join(', ')}.` : ''}`,
  agentIs: "The app's assistant",
  forAgent: `${agent}, the app's assistant: it asks for something the app can do or look up, or it answers ${agent}`,
});

/**
 * The words for Studio's chat, where people say what an app should become. On the experiment's chats like
 * Studio's, these missed 4 of 62 posts for the agent and took 4 of 33 between people for one, where
 * {@link inAnApp}'s missed 8 and took none (measured 2026-12-29, `studio.mjs` there). A miss is the worse
 * error while someone builds. ⚠️ Measure a change to them there too.
 */
export const inStudio = ({ app, agent }: { app: string; agent: string }): ClefWording => ({
  about: `A group chat where people build an app called ${app} together with an AI agent.`,
  agentIs: 'The agent, which writes the app for them',
  forAgent: `${agent}, the agent that writes the app: it says what the app should do or look like, reports a problem with it, asks about it, or answers ${agent}`,
});

/** A chat as Clef 2 is told of it. */
export interface ChatForClef {
  wording: ClefWording;
  /** Each name as a line of ours has it, in quotes (`labelsOf`). */
  agent: string;
  people: readonly string[];
  /** The last {@link CLEF_POSTS} posts, in order. The question is about the last of them. */
  posts: ReadonlyArray<{ from: string; text: string }>;
}

/**
 * Whether the chat's last post is for the agent, as Clef 2 has it. A call that fails counts as yes,
 * since a person who asked something would otherwise wait for nothing.
 */
export async function isForAgent(caller: ModelCaller, chat: ChatForClef): Promise<boolean> {
  const log = debug(`${caller.log}.clef`);
  try {
    const chance = await chanceForAgent(caller, chat);
    log.info('asked whom a post is for', { ...caller.about, chance });
    return chance >= ANSWER_AT;
  } catch (error) {
    log.warn('nothing says whom a post is for, so the agent answers it', { ...caller.about, error });
    return true;
  }
}

/**
 * The chance, from 0 to 1, that the chat's last post is for the agent.
 *
 * @throws when the call fails, takes longer than {@link CLEF_LIMIT_MS}, or answers no probability.
 */
async function chanceForAgent(caller: ModelCaller, { wording, agent, people, posts }: ChatForClef): Promise<number> {
  const said = posts.map(({ from, text }) => `${from}: ${oneLine(text.slice(0, CLEF_POST_CHARS)).replace(/\s+/g, ' ')}`);
  const answer = await askOnce(caller, CLEF_MODEL, {
    model: 'clef-2',
    state: [
      wording.about,
      `People in it: ${people.join(', ')}.`,
      `${wording.agentIs}: ${agent}.`,
      '',
      ...said,
    ].join('\n'),
    questions: {
      whom: {
        type: 'choice',
        instructions: 'Who is the last post for?',
        criteria: {
          assistant: wording.forAgent,
          people: 'The other people in the chat: it is conversation, or it asks or answers a person',
        },
      },
    },
  }, CLEF_LIMIT_MS) as { answers?: { whom?: { probabilities?: { assistant?: number } } } } | null;
  const chance = answer?.answers?.whom?.probabilities?.assistant;
  if (typeof chance !== 'number') throw new Error(`Clef 2 answered no probability: ${JSON.stringify(answer).slice(0, 300)}`);
  return chance;
}
