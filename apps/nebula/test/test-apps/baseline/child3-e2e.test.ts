/**
 * Child 3 Phase 6 — history-restore + multi-participant + disconnect-recovery (Flow B/C).
 *
 * The capstone: a mini conversation (user → assistant → user → assistant) is built from
 * DURABLE posts (a person's via postUserMessage; the agent's via its commit).
 * A LATE-joining participant (the "coach") — which received NONE of the ephemeral progress
 * pushes — subscribes the chat's query and gets the FULL, ORDERED history from the durable
 * posts alone. That single property IS the fix for all three motivating failures:
 *   - history-restore on refresh (a reload is just a fresh subscribe → full membership),
 *   - completed-while-disconnected / "thinking forever" (the reply is a durable post,
 *     recovered via the query sub with no pending-Promise / ephemeral-push dependency),
 *   - multi-participant (a 2nd participant sees the conversation).
 * The ephemeral one-shot delivery path is GONE entirely (deleted with the turn machinery) — the
 * durable post is the source of truth.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { postsOf } from '@lumenize/resources';
import type { Snapshot } from '@lumenize/resources';
import { universeAdminClient, replyTo, turnSummaryOf } from '../../test-helpers';
import { deriveKind, TURN_SUMMARIES } from '@lumenize/nebula';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { STUDIO_MODEL } from '../../../src/studio-model';
import { StudioClientTest } from './index';

const uniqueChatScope = () => `c3e-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = postsOf(MESSAGES_NODE_ID);

  // ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
  // post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
  // a galaxy is administered.
function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
}

describe('child3 Phase 6 — history-restore + multi-participant e2e', () => {
  it('a late-joining participant restores the full ordered conversation from durable posts alone', async () => {
    const scope = uniqueChatScope();
    const { client: sender } = await devClient(scope);
    const a1 = crypto.randomUUID(), a2 = crypto.randomUUID();

    // Build the conversation as durable posts, a person's and the agent's in turn. Sequential
    // awaits → advancing clock → chronological (validFrom, resourceId) order.
    const u1 = await sender.postUserMessage('add a counter');
    sender.callGalaxyCommitAgent(scope, a1, 'Added the counter.', [u1]);
    await vi.waitFor(() => expect(sender.callCompleted).toBe(true));
    expect(sender.lastError).toBeUndefined();

    const u2 = await sender.postUserMessage('make it blue');
    sender.callGalaxyCommitAgent(scope, a2, 'Styled it blue.', [u2]);
    await vi.waitFor(() => expect(sender.callCompleted).toBe(true));
    expect(sender.lastError).toBeUndefined();

    // A LATE participant joins — it never saw any live push — and subscribes. It gets the
    // WHOLE ordered history from the durable posts (history-restore + recovery + multi-
    // participant, all at once). Capable-of-failing: if the agent's reply were only an
    // ephemeral push (not a durable post), the coach would miss a1/a2 entirely.
    const { client: coach } = await devClient(scope);
    using sc = coach.resources.subscribeCurrent(chatQuery); await sc.ready;
    // A query's ids carry no order: write order is each held snapshot's `validFrom`.
    const at = (id: string) => coach._heldForTest(id)?.meta.validFrom ?? '';
    const ordered = () => [...sc.resourceIds!].sort((x, y) => (at(x) < at(y) ? -1 : at(x) > at(y) ? 1 : 0));
    await vi.waitFor(() => expect(ordered()).toEqual([u1, a1, u2, a2]));

    // Kinds alternate human/agent across the restored history — DERIVED from each
    // message's stamped recordedClaims (never a stored role) — and content is intact.
    const snaps: Snapshot[] = [];
    for (const id of ordered()) {
      snaps.push(await coach.resources.read('_ChatMessage', id) as Snapshot);
    }
    expect(snaps.map((m) => deriveKind(m.meta.recordedClaims))).toEqual(['human', 'agent', 'human', 'agent']);
    expect(snaps.map((m) => (m.value as { content?: string }).content)).toEqual([
      'add a counter', 'Added the counter.', 'make it blue', 'Styled it blue.',
    ]);
    // Each of the agent's posts names the post it answers (the corpus prompt→reply link)
    // and records the agent as their subject, with its `profileId` beside its `sub`, so no
    // Registry lookup is ever needed to display an agent reply.
    expect((snaps[1].value as { answers?: string[] }).answers?.[0]).toBe(u1);
    expect((snaps[3].value as { answers?: string[] }).answers?.[0]).toBe(u2);
    expect(snaps[1].meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB, profileId: NEBULA_SUB });
    expect(snaps[1].meta.recordedClaims.act).toBeUndefined();
    // The coach received the conversation with ZERO ephemeral chunks (pure durable recovery).
    expect(coach.streamChunkCount).toBe(0);

    sender[Symbol.dispose](); coach[Symbol.dispose]();
  });

  it('CODEGEN CORPUS: what a turn came to is stored whole beside its reply, in one transaction, and a person\'s post has none', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const calls = (...made: Array<[name: string, args: object]>) => ({ choices: [{ message: { content: '', reasoning_content: '', tool_calls:
      made.map(([name, args], i) => ({ id: `t${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } }] });
    const u1 = crypto.randomUUID();
    client.callGalaxyChatScripted(scope, 'add a ping button', [
      calls(['write_file', { path: 'src/App.vue', content: '<template><p>ping</p></template>' }], ['write_file', { path: 'src/ping.ts', content: 'export const ping = 1;' }]),
      calls(['build', {}]),
      calls(['mark_complete', { message: 'Added it.' }]),
    ], u1);
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    expect(client.lastError).toBeUndefined();

    const { id: replyId, value } = await replyTo(client, u1);
    expect(value.content).toBe('Added it.');
    // Mutation: leave the build out of what a turn's reply hands over → the outcome a reader joins to the reply lacks it.
    expect(await turnSummaryOf(client, replyId)).toEqual({
      message: replyId, model: STUDIO_MODEL, sourceCommit: expect.stringMatching(/^[0-9a-f]{40}$/), rounds: 3, stop: 'complete', detail: 'mark_complete',
      appliedPaths: ['src/App.vue', 'src/ping.ts'],
      build: { checked: expect.any(Array), findings: [], refusals: [] },
    });
    // One transaction writes both, so there is never a reply without its summary. MUTATION: write
    // the summary in a transaction of its own → its `validFrom` differs.
    const reply = await client.resources.read('_ChatMessage', replyId) as Snapshot;
    const stored = (await client.resources.queryCurrent(TURN_SUMMARIES)).snapshots;
    expect(stored.map(({ meta }) => meta.validFrom)).toEqual([reply.meta.validFrom]);
    expect(await turnSummaryOf(client, u1)).toBeUndefined();

    client[Symbol.dispose]();
  });
});
