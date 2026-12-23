/**
 * **The agent of an app does what a person asks in a chat, under that person's claims — on a
 * running Star, with the real model.**
 *
 * Jennifer's grocery app holds two lists, `This week` and `Sunday party`. Sally is a persona there,
 * so her page's claims name Jennifer as the one who opened it.
 *
 *  1. **Sally posts "add bananas to this week's list" in her own chat, and bananas are on that
 *     list and not on the other.** The agent's reply is a post of its own `sub`, and its `answers`
 *     names hers. *Reds if the agent's tools write nothing, or if its reply is written as Sally.*
 *  2. **Each call on the turn's rounds carries Sally's `sub`,** with the agent as the outermost
 *     `act` and Jennifer beneath it. *Reds if a tool runs as the agent or as the Star's system
 *     principal.*
 *  3. **Her page heard the turn while it ran.** The pieces name her post, and one is the line for a
 *     tool that saves. *Reds if the Star streams to another query than a page subscribes to.*
 *  4. **Sally's query for the rounds at `chats` is refused, and Jennifer's answers every one.**
 *     *Reds if the rounds are stored in the chat.*
 *
 * `needsContainer = true`: the app is built once.
 */
import assert from 'node:assert/strict';
import { APP_CHATS_NODE_ID, postsOf } from '@lumenize/resources/client';
import type { StoredRound } from '../../src/model-reply';
import type { DevStack } from '../lib/harness';
import { groceryApp } from '../lib/grocery-app';
import { limbs } from '../lib/limbs';
import { rejectionOf } from '../lib/rejection-of';
import { until } from '../lib/until';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star' };

/** How long the real model may take over one turn. */
const TURN_MS = 180_000;

export async function run(stack: DevStack): Promise<void> {
  const app = await groceryApp(stack, 'answers');
  const { limb, finish } = limbs();
  try {
    const { sally, jennifer } = app;
    const chat = await sally.client.chats.open([]);
    const heard: Array<{ text: string; replyTo?: string }> = [];
    sally.client.setOnStreamChunk((_, text, replyTo) => { heard.push({ text, replyTo }); });
    await sally.client.resources.subscribeCurrent(postsOf(chat)).ready;

    const post = crypto.randomUUID();
    await sally.client.resources.transaction({ [post]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content: 'add bananas to this week\'s list' } } });
    const replies = async () => (await sally.client.resources.queryCurrent(postsOf(chat))).snapshots.filter(({ resourceId }) => resourceId !== post);
    const [reply] = await until(replies, (all) => all.length > 0, 'the agent\'s reply', TURN_MS);
    const said = reply!.value as { content: string; answers?: string[] };
    console.error(`  the agent replied: ${JSON.stringify(said.content)}`);
    const rounds = (await jennifer.client.resources.queryCurrent({ typeName: '_ChatRound', nodeId: APP_CHATS_NODE_ID, filter: {} })).snapshots
      .map(({ value }) => value as unknown as StoredRound).sort((a, b) => a.index - b.index);
    const calls = rounds.flatMap((round) => round.calls);
    console.error(`  its rounds: ${JSON.stringify(calls.map(({ raw, error }) => [(raw as { function?: { name?: string } }).function?.name, error]))}`);

    await limb('limb 1 — bananas are on this week\'s list, and the reply is the agent\'s own post, answering hers', async () => {
      const [thisWeek, party] = [await app.itemsOn(app.lists.thisWeek), await app.itemsOn(app.lists.party)];
      assert.deepEqual(thisWeek.map((name) => name.toLowerCase()), ['bananas', 'milk'], 'this week\'s list');
      assert.deepEqual(party, [], 'the party\'s list');
      assert.equal(reply!.meta.recordedClaims.sub, app.agent, 'who wrote the reply');
      assert.deepEqual(said.answers, [post], 'what the reply answers');
    });

    await limb('limb 2 — each call ran under Sally\'s claims, with the agent as the outermost act and Jennifer beneath', async () => {
      assert.ok(calls.length > 0, 'the turn must have called a tool');
      for (const { claims } of calls) {
        assert.equal(claims?.sub, sally.sub, 'the sub of a call');
        assert.equal(claims?.act?.sub, app.agent, 'the outermost act of a call');
        assert.equal(claims?.act?.act?.sub, jennifer.sub, 'who opened Sally\'s page');
      }
    });

    await limb('limb 3 — her page heard the turn, by lines that name her post', async () => {
      assert.ok(heard.length > 0, 'the page must have been sent something');
      assert.deepEqual([...new Set(heard.map(({ replyTo }) => replyTo))], [post], 'the post the pieces name');
      assert.match(heard.at(-1)!.text, /Saving a change/, 'the line for a tool that saves');
    });

    await limb('limb 4 — Sally may not query the rounds, and Jennifer may', async () => {
      const refused = await rejectionOf<Error & { nodeId?: string }>(
        sally.client.resources.queryCurrent({ typeName: '_ChatRound', nodeId: APP_CHATS_NODE_ID, filter: {} }), 'Sally\'s query for the rounds');
      assert.deepEqual([refused.name, refused.nodeId], ['PermissionDeniedError', APP_CHATS_NODE_ID], 'the refusal');
      assert.deepEqual(rounds.map(({ index }) => index), rounds.map((_, i) => i + 1), 'the rounds Jennifer reads');
      assert.equal(rounds.at(-1)?.text, said.content, 'the last round\'s text, which is the reply');
    });

    finish();
  } finally {
    app.dispose();
  }
}
