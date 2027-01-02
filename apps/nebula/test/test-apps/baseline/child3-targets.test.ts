/**
 * Child 3 — who a turn's progress chunks reach: the per-operand test of the plane's target filter.
 *
 * `streamProgress` sends a chunk to the chat query's subscribers that pass
 * `evaluatePermissions([nodeId], 'read', sub, dominionOverHost).allowed.size > 0` — a
 * COMPOUND gate (`dominionOverHost || resolvePermission`). testing.md requires each
 * operand be exercised + mutation-checked independently. The filter is private to the plane, so
 * this drives it the way production does — a real scripted turn, whose progress streams under
 * `MESSAGES_NODE_ID` — with three subscribers on the chat query:
 *   - admin@example.com  → access.scopeAdmin, NO DAG grant → IN via the dominionOverHost operand
 *                          (the Galaxy seeds no root admin, so the admin holds no grant on the root)
 *   - granted (non-admin) → explicit read grant on MESSAGES_NODE_ID → IN via the resolvePermission operand
 *   - denied  (non-admin) → no grant                           → OUT (the negative)
 *
 * Mutation-checks (run by the verifier / by hand against resources.ts `#targetsForQuery`):
 *   - force `.allowed.size > 0` always-true → `denied` receives a chunk → red
 *   - force `Boolean(r.dominionOverHost)` → false → `admin` receives none → red
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { postsOf } from '@lumenize/resources';
import type { QueryDescriptor } from '@lumenize/resources';
import { universeAdminClient, createInvitedClient, createSubject, addressOfClient } from '../../test-helpers';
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

const uniqueChatScope = () => `c3t-${crypto.randomUUID().slice(0, 8)}.app`;

/** A round that calls `build` (its step streams `building…`), then one that marks complete. */
const BUILD_THEN_COMPLETE = [
  { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
    { id: 'b1', type: 'function', function: { name: 'build', arguments: '{}' } },
  ] } }] },
  { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
    { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: JSON.stringify({ message: 'Done.' }) } },
  ] } }] },
];

  // ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
  // post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
  // a galaxy is administered.
function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
}

describe('child3 — a turn\'s chunks reach the readers of the `messages` node, and no one else', () => {
  it('reaches the dominionOverHost-bypass + read-granted subscribers, not the read-denied one', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devClient(scope);
    const query: QueryDescriptor = postsOf(MESSAGES_NODE_ID);

    // Non-admin "granted": explicit read on the `messages` node.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'granted@example.com');
    const { client: granted, payload: grantedP } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'granted@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    await admin.orgTree.setPermission(MESSAGES_NODE_ID, grantedP.sub, 'read');

    // Non-admin "denied": reads MESSAGES_NODE_ID when it subscribes, and its row is then left
    // naming a subscriber who holds nothing, a row the chunk's recheck has to exclude.
    await createSubject(adminBrowser, scope, accessToken, 'denied@example.com');
    const { client: denied, payload: deniedP } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'denied@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    await admin.orgTree.setPermission(MESSAGES_NODE_ID, deniedP.sub, 'read');

    // All three subscribe the chat query → three query rows, each carrying its own sub +
    // dominionOverHost flag. Permission is enforced per chunk, per target.
    using sa = admin.resources.subscribeCurrent(query); await sa.ready;
    using sg = granted.resources.subscribeCurrent(query); await sg.ready;
    using sd = denied.resources.subscribeCurrent(query); await sd.ready;
    expect(sd.readError).toBeUndefined();

    // The turn's first commit is the post, which would drop a planted row before any chunk is
    // sent. So the turn is held at its first model call, after that commit, and the row is
    // planted there: the chunks that follow are the first thing to meet it.
    const galaxy = (remote: (g: any) => unknown) => admin.lmz.callAsync('GALAXY', scope, remote(admin.ctn()) as never) as Promise<any>;
    await galaxy((g) => g.holdModelCallForTest(1));
    admin.callGalaxyChatScripted(scope, 'build it', BUILD_THEN_COMPLETE);
    await vi.waitFor(async () => expect(await galaxy((g) => g.modelCallsForTest())).toBe(1));
    // The post's message starts a batch on `denied`, and a batch writes its rows again under the
    // tab's own claims, so a row planted before that batch lands is undone. The batch is what
    // brings the post, so the plant waits until `denied` holds it.
    await vi.waitFor(() => expect(sd.resourceIds?.length, 'fixture guard: denied holds the post').toBe(1));
    // The turn has sent chunks already, as it began and as it called the model, and `denied` could read
    // then. Its own read is answered on the connection those chunks came on, after them.
    await denied.resources.queryCurrent(query);
    const chunksBefore = denied.streamChunkCount;
    await plantRowThatReadsNothing(scope, denied);
    const deniedMessages = denied.pushes.length;
    await galaxy((g) => g.releaseForTest());
    await vi.waitFor(() => expect(admin.streamChunkCount, 'the admin must receive a chunk through dominion').toBeGreaterThan(chunksBefore));
    await vi.waitFor(() => expect(granted.streamChunkCount).toBeGreaterThan(chunksBefore));  // resolvePermission operand
    // A same-connection barrier before the negative: the turn's commit sends `denied` a message,
    // after every chunk was sent.
    await vi.waitFor(() => expect(denied.pushes.length).toBeGreaterThan(deniedMessages));
    expect(denied.streamChunkCount, 'denied must receive no chunk').toBe(chunksBefore);

    admin[Symbol.dispose](); granted[Symbol.dispose](); denied[Symbol.dispose]();
  });
});
