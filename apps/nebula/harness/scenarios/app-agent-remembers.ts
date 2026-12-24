/**
 * **What a person tells an app's agent in one chat, it knows in another, and forgets when they ask —
 * on a running Star, with the real model.**
 *
 * Jennifer's grocery app, with Sally in a chat of her own and in one with Sam. What the agent notes
 * about her is in her Profile, which no page may read, so the limbs go by what a turn's rounds hold.
 *
 *  1. **Sally says she is allergic to peanuts, and asks the agent to remember it.** That turn's rounds
 *     hold an `edit_notes` that was answered. *Reds if the Profile refuses the Star.*
 *  2. **In her chat with Sam, where nobody has said it, she asks what the agent knows about her
 *     food, and the reply names peanuts.** The agent may read her other chats, so the scenario prints
 *     whether a call of that turn brought the word. *Reds if a turn is sent no notes, unless it did.*
 *  3. **She asks it to forget that, and an `edit_notes` takes the word out.** The Profile logs how
 *     long the notes are after each write, and they are shorter than before. *Reds if an edit answers
 *     that it is saved and removes nothing.*
 *
 * `profile-takeover-refused` has a page that is refused the notes, its owner's own included.
 *
 * `needsContainer = true`: the app is built once.
 */
import assert from 'node:assert/strict';
import { groceryApp, type Answered } from '../lib/grocery-app';
import type { DevStack } from '../lib/harness';
import { limbs } from '../lib/limbs';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star,nebula-auth.Profile.notes' };

const PEANUTS = /peanut/i;

export async function run(stack: DevStack): Promise<void> {
  const app = await groceryApp(stack, 'remembers');
  const { limb, finish } = limbs();
  /** The edits of the notes that a turn made and the Profile took. */
  const edits = ({ calls }: Answered) => calls.filter(({ name, result }) => name === 'edit_notes' && result)
    .map(({ args }) => args as { anchor?: string; replacement: string });
  /** How long the notes about Sally were after each write, in the order the log has them. */
  const lengths = (all: DebugLine[]) => all.filter(({ namespace, message, data }) =>
    namespace === 'nebula-auth.Profile.notes' && message === 'written' && data.profileId === app.sally.client.claims.profileId).map(({ data }) => data.chars as number);
  try {
    const { sally, sam } = app;
    const alone = await sally.client.chats.open([]);
    const both = await sally.client.chats.open([sam.sub]);

    await limb('limb 1 — the agent notes what Sally asks it to remember', async () => {
      const made = edits(await app.ask(sally, alone, 'I\'m allergic to peanuts, please remember that.'));
      assert.ok(made.some(({ replacement }) => PEANUTS.test(replacement)), `an answered edit_notes about peanuts: ${JSON.stringify(made)}`);
    });

    await limb('limb 2 — it knows that in a chat where nobody has said it', async () => {
      const answered = await app.ask(sally, both, '@agent what do you know about me and food?');
      const brought = answered.calls.filter(({ result }) => PEANUTS.test(JSON.stringify(result ?? null))).map(({ name }) => name);
      console.error(brought.length === 0
        ? '  ✓ (reported) — no call of that turn brought the word, so the agent had it from its notes'
        : `  ⚠️ NOT (reported) — ${brought.join(', ')} brought the word, so this limb shows nothing about notes`);
      assert.match(answered.said.content, PEANUTS, 'the reply');
    });

    await limb('limb 3 — it takes that out of its notes when she asks', async () => {
      const before = lengths(await waitForDebugLines(stack, (all) => lengths(all).length > 0, 'the write that noted it'));
      const made = edits(await app.ask(sally, alone, 'Please forget what I told you about peanuts.'));
      assert.ok(made.some(({ anchor, replacement }) => PEANUTS.test(anchor ?? '') && !PEANUTS.test(replacement)),
        `an answered edit_notes that takes the word out: ${JSON.stringify(made)}`);
      const after = lengths(await waitForDebugLines(stack, (all) => lengths(all).length > before.length, 'a write that takes it out'));
      assert.ok(after.at(-1)! < before.at(-1)!, `the notes are ${after.at(-1)} characters long, and were ${before.at(-1)}`);
    });
    finish();
  } finally {
    app.dispose();
  }
}
