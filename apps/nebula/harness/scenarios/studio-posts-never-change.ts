/**
 * **Nobody changes what was said in Studio's chat, and a collaborator can neither pass off a turn's
 * summary as the agent's nor take the chat away.**
 *
 * Jennifer owns the app, so she holds dominion over its Galaxy, and Austen is a collaborator with
 * `write` at `messages` and `read` at `chat`. Both are real logins. The model is the real one and is
 * asked for one word: no limb rests on what it says.
 *
 *  1. **Once the agent has replied, nobody changes or deletes a post.** Austen's `update` and
 *     `delete` of Jennifer's post, of the agent's reply and of Austen's own post are each refused,
 *     and so are Jennifer's. Each post keeps its `validFrom`. *Reds if `_ChatMessage`'s entry in
 *     `PLATFORM_RESOURCE_TYPES` lists `update` or `delete`.*
 *  2. **Every op on a `_ChatRound` is refused to both.** *Reds if its entry lists any op.*
 *  3. **Austen's `TurnSummary` at `rounds` is refused for want of `write` there.** *Reds if a
 *     collaborator's grant is `write` at `chat`.*
 *  4. **One Austen stores among the posts, naming the agent's reply, is in no answer to the page's
 *     own query.** The same query at the root finds it, so it is there to be found. *Reds if
 *     `TURN_SUMMARIES` asks at the root.* `history-bundle.test.ts` holds that no prompt has it either.
 *  5. **Austen deletes the `messages` orgTree node, and the Galaxy brings it back.** Each post has
 *     the `validFrom` it had, and Jennifer's next post commits. *Reds if the Galaxy's post-commit
 *     hook stops restoring the chat's own nodes.*
 *
 * `needsContainer = false` — nothing here builds.
 */
import assert from 'node:assert/strict';
import { MESSAGES_NODE_ID, ROUNDS_NODE_ID, roundsOf, TURN_SUMMARIES, type TurnSummary } from '@lumenize/nebula/client';
import type { Snapshot, TransactionRefusedError } from '@lumenize/resources';
import { postsOf, ROOT_NODE_ID } from '@lumenize/resources/client';
import { readDevVar, treeOf, type DevStack } from '../lib/harness';
import { chatCast } from '../lib/chat-cast';
import { scenarioApp } from '../lib/kept-apps';
import { limbs } from '../lib/limbs';
import { rejectionOf } from '../lib/rejection-of';
import { waitForReply } from '../lib/replies';
import { until } from '../lib/until';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** A real generation fits well inside this; silence past it is the failure. */
const TURN_TIMEOUT_MS = 240_000;

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'fixed', readDevVar('TEST_TOKEN'));
  const cast = await chatCast(stack, app.galaxy, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const { jennifer, austen, austenSub } = cast;
  const both = Object.entries({ austen: austen.client, jennifer: jennifer.client });
  const { limb, finish } = limbs();
  try {
    using thread = austen.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID)); await thread.ready;
    const asked = await jennifer.client.postUserMessage('@agent Reply with the one word READY and nothing else. Do not change any code.');
    const reply = await waitForReply(austen, thread, asked, TURN_TIMEOUT_MS);
    assert.ok(reply.summary, 'the agent\'s reply must have come from a turn, with a TurnSummary');
    const own = await austen.client.postUserMessage('@agent Thanks. Reply with the one word DONE and nothing else. Do not change any code.');
    await waitForReply(austen, thread, own, TURN_TIMEOUT_MS);

    const momentOf = async (id: string) => (await austen.client.resources.read('_ChatMessage', id) as Snapshot | null)?.meta.validFrom;
    const posts = await Promise.all(Object.entries({ 'Jennifer\'s post': asked, 'the agent\'s reply': reply.id, 'Austen\'s own post': own })
      .map(async ([what, id]) => ({ what, id, validFrom: (await momentOf(id))! })));
    assert.ok(posts.every(({ validFrom }) => validFrom), `every post must be stored before a limb tries to change it: ${JSON.stringify(posts)}`);

    await limb('limb 1 — nobody changes or deletes a post, the owner included', async () => {
      for (const [who, client] of both) {
        for (const { what, id, validFrom: ifUnchangedSince } of posts) {
          for (const op of [
            { op: 'update', typeName: '_ChatMessage', ifUnchangedSince, value: { content: 'not what was said' } },
            { op: 'delete', typeName: '_ChatMessage', ifUnchangedSince },
          ] as const) {
            const refused = await rejectionOf(client.resources.transaction({ [id]: op }), `${who}'s ${op.op} of ${what}`);
            assert.match(String(refused), /^InvalidArgumentError: _ChatMessage is a platform type a Client may only create/, `${who}'s ${op.op} of ${what}`);
          }
        }
      }
      for (const { what, id, validFrom } of posts) assert.equal(await momentOf(id), validFrom, `${what} must have no later version`);
    });

    await limb('limb 2 — every op on a round is refused to both', async () => {
      const [round] = (await austen.client.resources.queryCurrent(roundsOf(reply.id))).snapshots;
      assert.ok(round, 'the turn must have stored a round for a limb to try to change');
      const { resourceId, value, meta: { validFrom: ifUnchangedSince } } = round;
      const typeName = '_ChatRound';
      for (const [who, client] of both) {
        for (const [id, op] of [
          [crypto.randomUUID(), { op: 'create', typeName, nodeId: ROUNDS_NODE_ID, value }],
          [resourceId, { op: 'update', typeName, ifUnchangedSince, value }],
          [resourceId, { op: 'move', typeName, ifUnchangedSince, nodeId: MESSAGES_NODE_ID }],
          [resourceId, { op: 'delete', typeName, ifUnchangedSince }],
          [resourceId, { op: 'undelete', typeName, ifUnchangedSince }],
        ] as const) {
          const refused = await rejectionOf(client.resources.transaction({ [id]: op }), `${who}'s ${op.op} of a round`);
          assert.match(String(refused), /^InvalidArgumentError: _ChatRound is a platform type, which only the platform writes/, `${who}'s ${op.op} of a round`);
        }
      }
    });

    const forged: TurnSummary = { message: reply.id, model: 'forged', rounds: 9, stop: 'complete', appliedPaths: ['src/stolen.vue'] };
    await limb('limb 3 — Austen\'s TurnSummary at rounds is refused for want of write there', async () => {
      const id = crypto.randomUUID();
      const refused = await rejectionOf<TransactionRefusedError>(
        austen.client.resources.transaction({ [id]: { op: 'create', typeName: 'TurnSummary', nodeId: ROUNDS_NODE_ID, value: forged } }), 'Austen\'s TurnSummary at rounds');
      assert.equal(refused.name, 'TransactionRefusedError', `the refusal: ${refused}`);
      assert.deepEqual(refused.resources[id], { kind: 'permission-denied', nodeId: ROUNDS_NODE_ID, permission: 'write' }, 'why Austen\'s TurnSummary was refused');
    });

    await limb('limb 4 — one Austen stores among the posts is in no answer to the page\'s query', async () => {
      const id = crypto.randomUUID();
      const stored = await austen.client.resources.transaction({ [id]: { op: 'create', typeName: 'TurnSummary', nodeId: MESSAGES_NODE_ID, value: forged } });
      assert.equal(stored.kind, 'committed', 'Austen\'s TurnSummary on messages must commit, or its absence shows nothing');
      const ids = async (query: Parameters<typeof jennifer.client.resources.queryCurrent>[0]) =>
        (await jennifer.client.resources.queryCurrent(query)).snapshots.filter(({ value }) => (value as TurnSummary).message === reply.id).map(({ resourceId }) => resourceId);
      assert.ok((await ids({ ...TURN_SUMMARIES, nodeId: ROOT_NODE_ID })).includes(id), 'the same query at the root must find Austen\'s TurnSummary');
      const answered = await ids(TURN_SUMMARIES);
      assert.equal(answered.length, 1, `the page's query must hold the one summary of the agent's reply, and held ${answered.length}`);
      assert.ok(!answered.includes(id), 'the page\'s query must not hold Austen\'s TurnSummary');
    });

    await limb('limb 5 — Austen deletes messages, and it comes back with every post as it was', async () => {
      // The node's moment tells the one that came back from the one that never went.
      const node = async () => (await treeOf(jennifer.client, 'GALAXY', app.galaxy))[MESSAGES_NODE_ID];
      const before = (await node())!.meta!.validFrom;
      await austen.client.orgTree.deleteNode(MESSAGES_NODE_ID);
      const back = await until(node, (now) => !!now?.meta && now.meta.validFrom > before, 'the messages orgTree node to come back', 20_000);
      assert.equal(back!.meta!.recordedClaims.sub, `system:${app.galaxy}`, 'the Galaxy itself must have brought the node back');
      for (const { what, id, validFrom } of posts) assert.equal(await momentOf(id), validFrom, `${what} must have the validFrom it had`);
      const next = await jennifer.client.postUserMessage('@agent Still here? Reply with the one word YES and nothing else. Do not change any code.');
      assert.equal((await jennifer.client.resources.read('_ChatMessage', next))?.meta.nodeId, MESSAGES_NODE_ID, 'Jennifer\'s next post must commit on messages');
      assert.ok((await node())?.value.grants[austenSub], 'Austen\'s grant must come back with the node');
    });

    finish();
  } finally {
    cast.dispose();
  }
}
