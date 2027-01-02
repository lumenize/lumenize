/**
 * **An app's agent makes the suggestions its app asks for, where the app asks for them — on a running
 * Star, with the real model.**
 *
 * Jennifer's grocery app. She writes what its agent is told in `AGENTS.md`, and Sally asks for things
 * in a chat of her own. Every limb turns on what the model writes, so each one reports.
 *
 *  1. **An idea with a condition comes with a reply that meets it.** The file says that rhubarb is in
 *     season, for a reply about fruit. Sally asks for bananas, and the reply names rhubarb. *Misses if
 *     the agent is not sent the file.*
 *  2. **An idea for some replies comes with a reply that is to have one, and with no other.** With no
 *     `suggestionChance`, a reply has no crumble in it, and with a chance of 1 it does. *Misses if the
 *     request does not say that this reply gets one.*
 *  3. **An idea for a quiet chat comes with none of the replies.** It names chutney. *Misses if the
 *     file does not say when that idea applies.*
 *
 * `app-agent-suggests.test.ts` has the daily run in which the agent speaks first, since a chat takes a
 * day to go quiet.
 *
 * `needsContainer = true`: the app is built once.
 */
import { writeAgentSettings, writeAgentsFile } from '../../test/lib/agents-file';
import { groceryApp } from '../lib/grocery-app';
import type { DevStack } from '../lib/harness';
import { reported } from '../lib/limbs';

export const needsContainer = true;

const GUIDANCE = `# Suggestions

- When a reply is about fruit, end it by saying that rhubarb is in season.
- In some of your replies, suggest baking an apple crumble.
- When you speak first in a quiet chat, suggest making a chutney.
`;

export async function run(stack: DevStack): Promise<void> {
  const app = await groceryApp(stack, 'suggests');
  const { report, finish } = reported('app-agent-suggests');
  const replies: string[] = [];
  try {
    const { sally, studio: { client: studio } } = app;
    await writeAgentsFile(studio, 'AGENTS.md', GUIDANCE);
    const chat = await sally.client.chats.open([]);
    const ask = async (content: string): Promise<string> => {
      const { said } = await app.ask(sally, chat, content);
      replies.push(said.content);
      return said.content;
    };

    const fruit = await ask('add bananas to this week\'s list');
    report('a reply about fruit names rhubarb', /rhubarb/i.test(fruit), fruit);
    const undrawn = await ask('and add washing powder');
    report('with no chance set, a reply suggests no crumble', !/crumble/i.test(undrawn), undrawn);
    await writeAgentSettings(studio, { suggestionChance: 1 });
    const drawn = await ask('and kitchen roll');
    report('with a chance of 1, it does', /crumble/i.test(drawn), drawn);
    await ask('what else could I make this weekend?');
    report('no reply has the idea for a quiet chat', !replies.some((said) => /chutney/i.test(said)), replies.at(-1)!);
    finish();
  } finally {
    app.dispose();
  }
}
