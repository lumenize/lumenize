/**
 * quiet-chats — the daily run in which an app's agent speaks first in the chats that have gone quiet,
 * where the people who build the app asked for that.
 */
import { debug } from '@lumenize/debug';
import { byMoment, type Resources } from '@lumenize/resources';
import { postsIn, type AgentTurns } from './agent-turn';
import type { AppAgentHost, AppAgentSources } from './app-agent';
import { peopleIn } from './app-chats';
import type { MessageSnapshot } from './chat-constants';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** How many times the agent speaks first, one after another, before it waits for the person to post. */
const MOST_IN_A_ROW = 3;

/** How long a run goes on starting turns. Cloudflare stops an alarm's work after fifteen minutes. */
const RUN_MS = 10 * 60_000;

/**
 * How many days nobody has posted in a chat where the agent may speak first, and 0 in any other. One
 * person is in it, and since `last`, their newest post, the agent has not spoken first too often. A
 * post of the agent's that answers no other is one where it spoke first. An hour more counts, since
 * the run of the same time on a later day finds such a post a few seconds short of a day old.
 *
 * A chat that the agent may not read counts 0 as well, such as one an admin moved out from under
 * `chats`, so it never keeps the others from their turns.
 */
function daysQuiet(plane: Resources, chat: string, last: MessageSnapshot): number {
  try {
    return daysQuietIn(plane, chat, last);
  } catch (error) {
    debug('nebula.Star.quietChats').warn('a chat was left out, since its posts could not be read', { chat, error });
    return 0;
  }
}
function daysQuietIn(plane: Resources, chat: string, last: MessageSnapshot): number {
  const daysSince = ({ validFrom }: { validFrom: string }) => (Date.now() - Date.parse(validFrom) + HOUR_MS) / DAY_MS;
  // The chat's newest post is no older than `last`, so where that is from today, nothing is read.
  if (daysSince(last) < 1 || peopleIn(plane, chat).length !== 1) return 0;
  const since = postsIn(plane, chat, last.validFrom).filter((post) => byMoment(post, last) > 0);
  if (since.filter(({ value }) => !value.answers?.length).length >= MOST_IN_A_ROW) return 0;
  return daysSince(since.at(-1) ?? last);
}

/**
 * One day's run, called as the agent. It asks the app's Galaxy for the settings only where a chat has
 * been quiet for a day, and gives each one that is due a turn, the longest quiet first. A person may
 * post while the turn of another chat runs, so each is looked at again as its own turn starts.
 */
export async function speakInQuietChats({ star, plane, sources, turns }: {
  star: string; plane: Resources; sources: AppAgentSources; turns: AgentTurns<AppAgentHost>;
}): Promise<void> {
  const began = Date.now();
  const idle = turns.idle();
  if (!idle.some(({ chat, last }) => daysQuiet(plane, chat, last) >= 1)) return;
  await sources.ask({ settings: true });
  const { speaksFirstAfterDays = 0 } = sources.settings();
  // A negative number, as someone may write for "never", would pass for every chat below.
  if (!(speaksFirstAfterDays > 0)) return;
  const due = idle
    .map(({ chat, last }) => ({ chat, last, days: daysQuiet(plane, chat, last) }))
    .filter(({ days }) => days >= speaksFirstAfterDays)
    .sort((a, b) => b.days - a.days);
  for (const [i, { chat, last }] of due.entries()) {
    if (Date.now() - began > RUN_MS) {
      debug('nebula.Star.quietChats').warn('the run ended with chats left for the next day', { instanceName: star, left: due.length - i });
      return;
    }
    await turns.start(chat, () => daysQuiet(plane, chat, last) >= speaksFirstAfterDays);
  }
}
