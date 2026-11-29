/**
 * Child 3 — who a turn's progress chunks reach: the per-operand test of the plane's target filter.
 *
 * `streamProgress` sends a chunk to the chat query's subscribers that pass
 * `evaluatePermissions([nodeId], 'read', sub, dominionOverHostAtSubscribe).allowed.size > 0` — a
 * COMPOUND gate (`dominionOverHostAtSubscribe || resolvePermission`). testing.md requires each
 * operand be exercised + mutation-checked independently. The filter is private to the plane, so
 * this drives it the way production does — a real scripted turn, whose progress streams under
 * `MESSAGES_NODE_ID` — with three subscribers on the chat query:
 *   - admin@example.com  → access.scopeAdmin, NO DAG grant → IN via the dominionOverHostAtSubscribe operand
 *                          (the Galaxy seeds no root admin, so the admin holds no grant on the root)
 *   - granted (non-admin) → explicit read grant on MESSAGES_NODE_ID → IN via the resolvePermission operand
 *   - denied  (non-admin) → no grant                           → OUT (the negative)
 *
 * Mutation-checks (run by the verifier / by hand against resources.ts `#targetsForQuery`):
 *   - force `.allowed.size > 0` always-true → `denied` receives a chunk → red
 *   - force `Boolean(r.dominionOverHostAtSubscribe)` → false → `admin` receives none → red
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { MESSAGES_NODE_ID, DEFAULT_CHAT_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { QueryDescriptor } from '@lumenize/resources';
import { universeAdminClient, createInvitedClient, createSubject } from '../../test-helpers';
import { NebulaClientTest } from './index';

const uniqueChatScope = () => `c3t-${crypto.randomUUID().slice(0, 8)}.app`;

/** A round that calls `build` (its step streams `building…`), then one that marks complete. */
const BUILD_THEN_COMPLETE = [
  { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
    { id: 'b1', type: 'function', function: { name: 'build', arguments: '{}' } },
  ] } }] },
  { choices: [{ message: { content: '', reasoning_content: '', tool_calls: [
    { id: 'c1', type: 'function', function: { name: 'mark_complete', arguments: '{}' } },
  ] } }] },
];

  // ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
  // post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
  // a galaxy is administered.
function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
    { resourceHostBinding: 'GALAXY' },
  );
}

describe('child3 — a turn\'s chunks reach the readers of the `messages` node, and no one else', () => {
  it('reaches the dominionOverHostAtSubscribe-bypass + read-granted subscribers, not the read-denied one', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devClient(scope);
    const query: QueryDescriptor = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
    const resourcePair = { resourceHostBinding: 'GALAXY' } as const;

    // Non-admin "granted": explicit read on the `messages` node.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'granted@example.com');
    const { client: granted, payload: grantedP } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'granted@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION, resourcePair);
    await admin.orgTree.setPermission(MESSAGES_NODE_ID, grantedP.sub, 'read');

    // Non-admin "denied": reads MESSAGES_NODE_ID through a second parent when it subscribes, and
    // that edge is cut before the turn. An edge change sends nothing and leaves its row, so it holds
    // a row the chunk's recheck has to exclude. (A revoked grant would delete the row at once.)
    await createSubject(adminBrowser, scope, accessToken, 'denied@example.com');
    const { client: denied, payload: deniedP } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'denied@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION, resourcePair);
    const side = crypto.randomUUID();
    await admin.orgTree.createNode(side, ROOT_NODE_ID, 'side', 'Side');
    await admin.orgTree.addEdge(side, MESSAGES_NODE_ID);
    await admin.orgTree.setPermission(side, deniedP.sub, 'read');

    // All three subscribe the chat query → three query rows, each carrying its own sub +
    // dominionOverHostAtSubscribe flag. Permission is enforced per push, per target.
    using sa = admin.resources.subscribeQuery(query); await sa.ready;
    using sg = granted.resources.subscribeQuery(query); await sg.ready;
    using sd = denied.resources.subscribeQuery(query); await sd.ready;
    expect(sd.deniedNodes).toEqual([]);
    await admin.orgTree.removeEdge(side, MESSAGES_NODE_ID);
    const deniedUpdates = denied.queryUpdateCount;

    admin.callGalaxyChatScripted(scope, 'build it', BUILD_THEN_COMPLETE);
    await vi.waitFor(() => expect(admin.streamChunkCount).toBeGreaterThanOrEqual(1));    // dominionOverHostAtSubscribe operand
    await vi.waitFor(() => expect(granted.streamChunkCount).toBeGreaterThanOrEqual(1));  // resolvePermission operand
    // A same-connection barrier before the negative: the turn's commit reaches `denied` as its
    // denial, after every chunk was sent.
    await vi.waitFor(() => expect(denied.queryUpdateCount).toBeGreaterThan(deniedUpdates));
    expect(denied.streamChunkCount).toBe(0);                                              // neither → excluded

    admin[Symbol.dispose](); granted[Symbol.dispose](); denied[Symbol.dispose]();
  });
});
