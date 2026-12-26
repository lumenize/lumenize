/**
 * What a chat's pages are sent while a turn runs, driven through a real scripted turn.
 *
 * It rides a transient `lmz.broadcast(handleStreamChunk)` push, with no Resource write, and the one
 * durable reply comes as the turn ends. Each test runs a turn against the scripted model
 * (`chatScriptedForTest`), so the chunks come from the turn's own steps — a `build` round streams
 * `building…` — and the plane's `streamProgress` decides who receives them. That a page drops a
 * turn's streams by the post it answers is held in `app-agent.test.ts`.
 *
 * It runs here, since the moment between a chunk and the reply that follows it cannot be held open
 * against the real model.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID } from '@lumenize/nebula';
import { postsOf } from '@lumenize/resources';
import type { Snapshot } from '@lumenize/resources';
import { universeAdminClient, createInvitedClient, createSubject, addressOfClient } from '../../test-helpers';
import { deriveKind } from '@lumenize/nebula';
import { stepLine } from '@lumenize/resources/turn-liveness';
import { NebulaClientTest } from './index';

/**
 * Leave `client`'s query rows naming a subscriber who holds nothing. Every change that shuts a
 * subscriber out, a grant revoked or an edge cut, drops their row as it tells them, and so does
 * the next commit, so a row whose subscriber no longer reads is one no Client can leave behind
 * for a chunk to meet: it is planted here, in storage.
 */
function plantRowThatReadsNothing(scope: string, client: NebulaClientTest): Promise<void> {
  return (runInDurableObject as any)((env as any).GALAXY.getByName(scope), (_i: unknown, c: DurableObjectState) => {
    c.storage.sql.exec(`UPDATE Subscriptions SET sub = ? WHERE kind = 'query' AND clientAddress = ?`, crypto.randomUUID(), addressOfClient(client));
  });
}

const uniqueChatScope = () => `c3st-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = postsOf(MESSAGES_NODE_ID);

  // ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
  // post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
  // a galaxy is administered.
function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
}

/** Round 1 calls `build` (its step streams `building…`); round 2 marks complete. */
const BUILD_ROUND = { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
  { id: 'b1', type: 'function', function: { name: 'build', arguments: '{}' } },
] } }] };
const COMPLETE_ROUND = { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
  { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Done.' }) } },
] } }] };

describe('what a chat\'s pages are sent while a turn runs', () => {
  // MUTATION: store the reply before the first step is sent → a reply is in the chat with the chunk.
  it('comes before the turn\'s reply, under an id that is not the reply\'s', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    using sub = client.resources.subscribeCurrent(chatQuery);
    await sub.ready;
    expect(sub.resourceIds).toEqual([]);

    // The model is held 500 ms after the build round, so the turn's commit trails its chunk.
    const post = crypto.randomUUID();
    client.callGalaxyChatScripted(scope, 'build it', [BUILD_ROUND, { __delayMs: 500 }, COMPLETE_ROUND], post);
    await vi.waitFor(() => expect(client.lastStreamChunk?.progress).toBe(stepLine('building…')));
    const streamId = client.lastStreamChunk!.messageId;
    expect(client.streamingProgress(streamId)).toContain(stepLine('building…'));
    expect(sub.resourceIds).toEqual([post]);

    await vi.waitFor(() => expect(sub.resourceIds).toHaveLength(2));
    // A page told the reply's id first could store a post of its own under it.
    expect(sub.resourceIds).not.toContain(streamId);
    const durable = await client.resources.read('_ChatMessage', sub.resourceIds!.find((id) => id !== post)!) as Snapshot;
    // Agent-ness is DERIVED from the record's subject, never a stored role.
    expect(deriveKind(durable.meta.recordedClaims)).toBe('agent');
    client[Symbol.dispose]();
  });

  // MUTATION: skip the per-target read check on a chunk, and the subscriber whose path was cut gets one.
  it('a row whose subscriber no longer reads the `messages` node receives ZERO chunks (M1 transient recheck)', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devClient(scope);

    // A non-admin who reads MESSAGES_NODE_ID when it subscribes, whose row is then left naming a
    // subscriber who holds nothing. It WOULD receive chunks if the transient push skipped the
    // recheck. A caller denied at subscribe holds no row and could receive nothing either way.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'denied@example.com');
    const { client: denied, payload: deniedP } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'denied@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    await admin.orgTree.setPermission(MESSAGES_NODE_ID, deniedP.sub, 'read');

    using sa = admin.resources.subscribeCurrent(chatQuery); await sa.ready;
    using sd = denied.resources.subscribeCurrent(chatQuery); await sd.ready;
    expect(sd.readError).toBeUndefined();

    // The turn streams to MESSAGES_NODE_ID's readers: admin (access.scopeAdmin bypass) is one; denied is not.
    // The turn's first commit is the post, which would drop a planted row before any chunk is
    // sent. So the turn is held at its first model call, after that commit, and the row is
    // planted there: the chunks that follow are the first thing to meet it.
    const galaxy = (remote: (g: any) => unknown) => admin.lmz.callAsync('GALAXY', scope, remote(admin.ctn()) as never) as Promise<any>;
    await galaxy((g) => g.holdModelCallForTest(1));
    admin.callGalaxyChatScripted(scope, 'build it', [BUILD_ROUND, COMPLETE_ROUND]);
    await vi.waitFor(async () => expect(await galaxy((g) => g.modelCallsForTest())).toBe(1));
    // The post's message starts a batch on `denied`, and a batch writes its rows again under the
    // tab's own claims, so a row planted before that batch lands is undone. The batch is what
    // brings the post, so the plant waits until `denied` holds it.
    await vi.waitFor(() => expect(sd.resourceIds?.length, 'fixture guard: denied holds the post').toBe(1));
    await plantRowThatReadsNothing(scope, denied);
    const deniedMessages = denied.pushes.length;
    // The turn said that it was at work before its model was called, when `denied` could still read.
    const [adminHad, deniedHad] = [admin.streamChunkCount, denied.streamChunkCount];
    await galaxy((g) => g.releaseForTest());
    await vi.waitFor(() => expect(admin.streamChunkCount).toBeGreaterThan(adminHad));
    // A same-connection barrier: the turn's commit sends `denied` a message, and the chunks were
    // sent before it, so any chunk that leaked would have landed by now.
    await vi.waitFor(() => expect(denied.pushes.length).toBeGreaterThan(deniedMessages));

    // The admin received a chunk (proves the push fired); the denied subscriber received NONE.
    expect(denied.streamChunkCount).toBe(deniedHad);

    admin[Symbol.dispose](); denied[Symbol.dispose]();
  });

  // The stream goes to the whole chat, and a page tells by this id which turn it hears.
  // MUTATION: send the run's own id as the post → a page cannot match it to a post.
  it('names the post that its turn answers', async () => {
    const scope = uniqueChatScope();
    const { client } = await devClient(scope);
    const triggeringUserMessage = crypto.randomUUID();

    using sub = client.resources.subscribeCurrent(chatQuery); await sub.ready;
    client.callGalaxyChatScripted(scope, 'build it', [BUILD_ROUND, COMPLETE_ROUND], triggeringUserMessage);
    await vi.waitFor(() => expect(client.streamChunkCount).toBeGreaterThanOrEqual(1));

    expect(client.lastStreamReplyTo).toBe(triggeringUserMessage);

    client[Symbol.dispose]();
  });
});
