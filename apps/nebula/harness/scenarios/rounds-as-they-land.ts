/**
 * A turn's rounds are stored as the turn runs, each by the agent, before the turn's message.
 *
 * Jennifer founds the app and posts a request that asks for two reads in one reply. Austen, a
 * collaborator whose invite's `read` at `chat` covers the `rounds` node, subscribes to the chat's
 * rounds, so she sees each round as the Galaxy stores it. The model is the real one, so what it
 * calls is its own choice: each limb gates only on what holds whatever it calls, and says when
 * there was nothing to check.
 *
 *  1. **Every round arrives no later than the message.** The rounds and the thread ride one socket,
 *     so they land in the order the Galaxy sent them. A tab applies a batch's whole answer in one
 *     step, so the last round and the message can land together. The limb records the rounds the tab
 *     holds when the message first shows, and each stored round must be among them. No one-line edit
 *     makes the Galaxy write its rounds after the message, so this limb has no mutation of its own.
 *  2. **Each round is the agent's, and the indexes run from 1 with no gap.** The turn's
 *     `TurnSummary` is stored at the message's own moment.
 *  3. **Each call that ran ends with the message snapshot it acted for, its claims, and a result or an error.** A call
 *     refused before it ran, for its shape, has only its error. A turn that called no tool is
 *     reported as not exercised.
 *  4. **Each call's result is written as it lands.** For a round of two or more calls, the round's
 *     stored versions hold one with some of its calls answered before the one with them all.
 *     Mutation: store a round's results only once all of its calls have run, and no such version
 *     is there.
 */
import assert from 'node:assert/strict';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import type { Snapshot } from '@lumenize/resources';
import { roundsOf, turnCalls, MESSAGES_NODE_ID, ROUNDS_NODE_ID } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
import { chatCast } from '../lib/chat-cast';
import { waitForReply } from '../lib/replies';
import { scenarioApp } from '../lib/kept-apps';
import type { StoredRound } from '../../src/model-reply';
import { POST_TOOLS } from '../lib/turn-calls';

/** Chat and reads only: the request asks for two files to be read, never for code. */
export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** A real generation fits well inside this; silence past it is the failure. */
const TURN_TIMEOUT_MS = 240_000;
const chatQuery = postsOf(MESSAGES_NODE_ID);

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'rounds', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const cast = await chatCast(stack, SCOPE, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const { jennifer, austen } = cast;
  try {
    using thread = austen.client.resources.subscribeCurrent(chatQuery); await thread.ready;
    // Every round of the chat: a turn's rounds name its message, whose id is known once it is stored.
    using rounds = austen.client.resources.subscribeCurrent({ typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID, allowScan: true });
    await rounds.ready;
    // What the tab holds of the rounds as each post first shows in it: a step fires its listeners once
    // everything in it is applied.
    const heldAt = new Map<string, Set<string>>();
    const stamp = (): void => { for (const id of thread.resourceIds ?? []) if (!heldAt.has(id)) heldAt.set(id, new Set(rounds.resourceIds ?? [])); };
    thread.onChange(stamp);
    stamp();
    const posted = await jennifer.client.postUserMessage(
      '@agent In ONE reply, call read_file on AGENTS.md and read_file on src/App.vue together. Then reply with the one word READ and nothing else. Do not change any code.');
    const message = await waitForReply(austen, thread, posted, TURN_TIMEOUT_MS);
    const heldAtMessage = heldAt.get(message.id);
    assert.ok(heldAtMessage, `the message ${message.id} never showed in the tab's own thread`);

    // ── LIMB 1: every round arrives no later than the message ──
    const { snapshots } = await austen.client.resources.queryCurrent(roundsOf(message.id));
    assert.ok(snapshots.length > 0, 'a turn must store at least one round');
    for (const s of snapshots) {
      assert.ok(heldAtMessage.has(s.resourceId), `round ${(s.value as StoredRound).index} must arrive no later than the message`);
    }
    console.error(`  ✓ limb 1 — all ${snapshots.length} round(s) arrived no later than the message`);

    // ── LIMB 2: each is the agent's, indexes from 1 with no gap ──
    const indexes = snapshots.map((s) => (s.value as StoredRound).index).sort((a, b) => a - b);
    assert.deepEqual(indexes, indexes.map((_, i) => i + 1), `the rounds' indexes must run from 1 with no gap: ${JSON.stringify(indexes)}`);
    for (const s of snapshots) assert.equal(s.meta.recordedClaims.sub, NEBULA_SUB, 'every round must be written by the agent');
    console.error(`  ✓ limb 2 — every round is the agent's, indexes 1..${indexes.length}, and the turn's summary (stop ${message.summary.stop}) is stored with its message`);

    // ── LIMB 3: each call that ran ends with its message snapshot, claims, and an outcome ──
    const calls = turnCalls(snapshots);
    const ran = calls.filter((c) => POST_TOOLS.includes(c.name) && (c.result !== undefined || c.claims !== undefined));
    for (const c of ran) {
      assert.ok(c.messageSnapshot?.id === posted && c.claims?.sub && (c.result !== undefined || c.error !== undefined),
        `call ${c.round}.${c.call} (${c.name}) must end with its message snapshot, its claims and an outcome: ${JSON.stringify({ messageSnapshot: c.messageSnapshot, claims: c.claims, error: c.error })}`);
    }
    if (ran.length === 0) console.error('  · limb 3 not exercised: the turn ran no tool');
    else console.error(`  ✓ limb 3 — ${ran.length} call(s) ran, each with its message snapshot, claims and outcome`);

    // ── LIMB 4: a round's results are written as each lands ──
    const answeredIn = (round: unknown): number => (round as StoredRound).calls.filter((c) => c.result !== undefined || c.error !== undefined).length;
    const multi = snapshots.filter(({ value }) => answeredIn(value) >= 2);
    if (multi.length === 0) {
      console.error('  · limb 4 not exercised: no round had two or more calls answered');
    } else {
      const { snapshots: versions } = await austen.client.resources.querySnapshots({
        typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID, filter: { 'value.message': message.id }, allowScan: true,
      });
      for (const { resourceId, value } of multi) {
        const answered = versions.filter((version) => version.resourceId === resourceId)
          .sort((a, b) => (a.meta.validFrom < b.meta.validFrom ? -1 : 1)).map((version) => answeredIn(version.value));
        assert.ok(answered.some((n) => n > 0 && n < answeredIn(value)),
          `round ${(value as StoredRound).index} must be stored once its first call ran and again after; its versions have ${JSON.stringify(answered)} answered`);
      }
      console.error(`  ✓ limb 4 — each of ${multi.length} multi-call round(s) was written as its calls landed`);
    }
  } finally {
    cast.dispose();
  }
}
