/**
 * Waiting for the agent's reply to a post, the way the product observes it: on the subscription to
 * the chat's posts, with no reply channel. A turn runs detached server-side, so a broken trigger or
 * transport is silence, and the deadline is what makes it loud.
 */
import assert from 'node:assert/strict';
import { deriveKind, MESSAGES_NODE_ID, roundsOf, TURN_SUMMARIES, type TurnSummary } from '@lumenize/nebula/client';
import type { _File, Snapshot } from '@lumenize/resources';
import { postsOf } from '@lumenize/resources/client';
import type { Driver } from './harness';
import type { Reader } from './turn-calls';

/** A turn's reply, with what the turn came to. */
export type Reply = StudioPost & { summary: TurnSummary };

/**
 * What the turn that wrote `reply` came to, `undefined` for a post of the agent's that no turn wrote,
 * such as what came of an invite. A turn stores its reply and its `TurnSummary` in one transaction, so
 * this fails where a reply that has a round has no summary, or one of another moment.
 */
export async function summaryOf(client: Reader, reply: { id: string; meta: { validFrom: string } }): Promise<TurnSummary | undefined> {
  const mine = (await client.resources.queryCurrent(TURN_SUMMARIES)).snapshots.filter(({ value }) => (value as TurnSummary).message === reply.id);
  if (mine.length === 0 && (await client.resources.queryCurrent(roundsOf(reply.id))).snapshots.length === 0) return undefined;
  assert.deepEqual(mine.map(({ meta }) => meta.validFrom), [reply.meta.validFrom],
    `reply ${reply.id} came from a turn, so it must have one TurnSummary, stored at the reply's own moment`);
  return mine[0]!.value as TurnSummary;
}

/** A post in Studio's chat, with its id. */
export type StudioPost = { id: string; value: { content: string; answers?: string[]; attachments?: _File[] }; meta: Snapshot['meta'] };

/** Every post in the chat now, in no order. */
export async function threadOf(client: Reader): Promise<StudioPost[]> {
  return (await client.resources.queryCurrent(postsOf(MESSAGES_NODE_ID))).snapshots
    .map(({ resourceId, value, meta }) => ({ id: resourceId, value: value as StudioPost['value'], meta }));
}

/** The first post `is` accepts, once it commits; fails with `missing` past `timeoutMs`. A post never
 *  changes, so each is read once, when `sub`, a subscription to the chat's posts, first names it. */
export async function firstPost(
  driver: Driver, sub: { resourceIds: string[] | undefined }, is: (post: StudioPost) => boolean, missing: string, timeoutMs: number,
): Promise<StudioPost> {
  const seen = new Set<string>();
  for (const deadline = Date.now() + timeoutMs; ;) {
    for (const id of sub.resourceIds ?? []) {
      if (seen.has(id)) continue;
      const snap = await driver.client.resources.read('_ChatMessage', id) as Snapshot | null;
      if (!snap) continue;
      seen.add(id);
      const post = { id, value: snap.value as StudioPost['value'], meta: snap.meta };
      if (is(post)) return post;
    }
    assert.ok(Date.now() < deadline, `${missing} within ${timeoutMs / 1000}s`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** The id of the post `by` typed in a Studio composer, found by its whole text once it commits. */
export const waitForPost = async (driver: Driver, sub: { resourceIds: string[] | undefined }, by: string, text: string): Promise<string> =>
  (await firstPost(driver, sub, ({ meta, value }) => meta.recordedClaims.sub === by && value.content === text, `no post of "${text.slice(0, 60)}" by ${by}`, 120_000)).id;

/** The agent's reply that answers the post `repliedTo`, once it lands, with what its turn came to. One reply
 *  can answer several posts. A reply with no `TurnSummary` fails, since every reply ends a turn. */
export async function waitForReply(
  driver: Driver, sub: { resourceIds: string[] | undefined }, repliedTo: string, timeoutMs: number,
): Promise<Reply> {
  const reply = await firstPost(driver, sub, ({ meta, value }) => deriveKind(meta.recordedClaims) === 'agent' && !!value.answers?.includes(repliedTo),
    `the triggered turn is silent server-side: no agent reply to ${repliedTo}`, timeoutMs);
  const summary = await summaryOf(driver.client, reply);
  assert.ok(summary, `reply ${reply.id} answers a post, so a turn wrote it, and its TurnSummary is missing`);
  return { ...reply, summary };
}
