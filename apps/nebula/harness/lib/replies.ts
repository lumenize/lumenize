/**
 * Waiting for the agent's reply to a post, the way the product observes it: on the chat's `Message`
 * subscription, with no reply channel. A turn runs detached server-side, so a broken trigger or
 * transport is silence, and the deadline is what makes it loud.
 */
import assert from 'node:assert/strict';
import { deriveKind } from '@lumenize/nebula/client';
import type { Snapshot } from '@lumenize/resources';
import type { Driver } from './harness';

/** The agent's `Message` whose `replyTo` is `repliedTo`, with its id, once it lands; fails past `timeoutMs`.
 *  Each id is read once it appears and not again, so the poll costs one read per new message. */
export async function waitForReply(
  driver: Driver, sub: { resourceIds: string[] | undefined }, repliedTo: string, timeoutMs: number,
): Promise<Snapshot & { id: string }> {
  const deadline = Date.now() + timeoutMs;
  const seen = new Set<string>([repliedTo]);
  for (;;) {
    for (const id of sub.resourceIds ?? []) {
      if (seen.has(id)) continue;
      const snap = await driver.client.resources.read('Message', id) as Snapshot | null;
      if (!snap) continue;
      seen.add(id);
      if (deriveKind(snap.meta.recordedClaims) === 'agent'
        && (snap.value as { replyTo?: string }).replyTo === repliedTo) return { ...snap, id };
    }
    assert.ok(Date.now() < deadline,
      `no agent reply to ${repliedTo} within ${timeoutMs / 1000}s — the triggered turn is silent server-side, so this deadline is the loud form of a broken trigger/transport`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
