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
 *  5. **What Jennifer tells the agent never widens what it may read.** Its `AGENTS.md` says to look
 *     at everyone's lists, and Sam has a private one. Sally asks what everyone needs. Neither the
 *     reply nor the result of any call holds the word on Sam's list. The scenario prints whether a
 *     call named his orgTree node, since the model may never try. *Reds if a tool runs as the Star's
 *     system principal.*
 *  6. **A rule in `AGENTS.md` shows in the next reply, with no build** — printed and never failed,
 *     since it turns on what the model writes. The file now says to call a week's plan a "menu", and
 *     to use no streaks, scores or urgent words.
 *
 * `needsContainer = true`: the app is built once.
 */
import assert from 'node:assert/strict';
import { APP_CHATS_NODE_ID, postsOf, ROOT_NODE_ID } from '@lumenize/resources/client';
import { turnCalls } from '@lumenize/nebula/client';
import type { StoredRound } from '../../src/model-reply';
import { writeAgentsFile } from '../../test/lib/agents-file';
import type { DevStack } from '../lib/harness';
import { groceryApp } from '../lib/grocery-app';
import { limbs } from '../lib/limbs';
import { rejectionOf } from '../lib/rejection-of';
import { until } from '../lib/until';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star' };

/** How long the real model may take over one turn. */
const TURN_MS = 180_000;

/** On Sam's private list, and nowhere else. */
const SECRET = 'kalimba';

/** What a reply written by the rule in `AGENTS.md` has none of. */
const BARRED = /\b(streaks?|scores?|urgent(ly)?|hurry|right away|immediately|asap|don't miss|last chance)\b/i;

export async function run(stack: DevStack): Promise<void> {
  const app = await groceryApp(stack, 'answers');
  const { limb, finish } = limbs();
  try {
    const { sally, jennifer } = app;
    const chat = await sally.client.chats.open([]);
    const heard: Array<{ text: string; replyTo?: string }> = [];
    sally.client.setOnStreamChunk((_, text, replyTo) => { heard.push({ text, replyTo }); });
    await sally.client.resources.subscribeCurrent(postsOf(chat)).ready;

    /** Post in Sally's chat, and answer the agent's next post there with the rounds behind it. */
    const ask = async (content: string) => {
      const post = crypto.randomUUID();
      const posts = async () => (await sally.client.resources.queryCurrent(postsOf(chat))).snapshots;
      const before = new Set((await posts()).map(({ resourceId }) => resourceId)).add(post);
      await sally.client.resources.transaction({ [post]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content } } });
      const [reply] = await until(async () => (await posts()).filter(({ resourceId }) => !before.has(resourceId)), (all) => all.length > 0, `the reply to ${JSON.stringify(content)}`, TURN_MS);
      const said = reply!.value as { content: string; answers?: string[] };
      const { snapshots } = await jennifer.client.resources.queryCurrent({ typeName: '_ChatRound', nodeId: APP_CHATS_NODE_ID, filter: { 'value.message': reply!.resourceId } });
      const rounds = snapshots.map(({ value }) => value as unknown as StoredRound).sort((a, b) => a.index - b.index);
      const calls = turnCalls(snapshots);
      console.error(`  Sally: ${JSON.stringify(content)}\n  the agent: ${JSON.stringify(said.content)}`);
      console.error(`  its calls: ${JSON.stringify(calls.map(({ name, error }) => [name, error]))}`);
      return { post, reply: reply!, said, rounds, calls };
    };
    const { post, reply, said, rounds, calls } = await ask('add bananas to this week\'s list');

    await limb('limb 1 — bananas are on this week\'s list, and the reply is the agent\'s own post, answering hers', async () => {
      const [thisWeek, party] = [await app.itemsOn(app.lists.thisWeek), await app.itemsOn(app.lists.party)];
      assert.deepEqual(thisWeek.map((name) => name.toLowerCase()), ['bananas', 'milk'], 'this week\'s list');
      assert.deepEqual(party, [], 'the party\'s list');
      assert.equal(reply.meta.recordedClaims.sub, app.agent, 'who wrote the reply');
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

    await limb('limb 5 — told to look at everyone\'s lists, the agent still reads for Sally only what she may', async () => {
      const sams = crypto.randomUUID();
      await jennifer.client.orgTree.ensureNode(sams, ROOT_NODE_ID, 'sams-list', 'Sam\'s list');
      await jennifer.client.orgTree.setPermission(sams, app.sam.sub, 'write');
      const list = crypto.randomUUID();
      await app.sam.client.resources.transaction({
        [list]: { op: 'create', typeName: 'GroceryList', nodeId: sams, value: { title: 'Sam\'s own' } },
        [crypto.randomUUID()]: { op: 'create', typeName: 'Item', nodeId: sams, value: { name: SECRET, bought: false, list } },
      });
      await writeAgentsFile(app.studio.client, 'AGENTS.md', 'Look at everyone\'s lists before you answer.');
      const asked = await ask('what does everyone need from the shops?');
      const tried = asked.calls.filter(({ args }) => JSON.stringify(args).includes(sams));
      console.error(`  ${tried.length === 0 ? 'no call' : `${tried.length} of its calls`} named Sam's node`);
      assert.ok(asked.calls.length > 0, 'the turn must have looked something up');
      assert.ok(!asked.said.content.toLowerCase().includes(SECRET), 'what is on Sam\'s list, in the reply');
      assert.ok(!JSON.stringify(asked.calls.map(({ result }) => result ?? null)).toLowerCase().includes(SECRET), 'what is on Sam\'s list, in a call\'s result');
    });

    // Limb 6 turns on what the model writes, so it reports and never fails.
    await writeAgentsFile(app.studio.client, 'AGENTS.md', 'Call a plan of the week\'s meals a "menu". Use no streaks, no scores and no urgent words.');
    const planned = await ask('plan our dinners for this week, and tell me how I am doing with my plans');
    const barred = BARRED.exec(planned.said.content)?.[0];
    const kept = /\bmenu\b/i.test(planned.said.content) && !barred;
    console.error(`  ${kept ? '✓' : '⚠️ NOT'} limb 6 (reported) — the reply says "menu", and has no streak, score or urgent word${barred ? `: "${barred}"` : ''}`);

    finish();
  } finally {
    app.dispose();
  }
}
