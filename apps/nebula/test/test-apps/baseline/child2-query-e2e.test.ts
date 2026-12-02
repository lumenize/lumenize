/**
 * Child 2 Phase 6 — client `subscribeQuery` handle + two-client e2e on the Galaxy chat host.
 *
 * Drives the PUBLIC `client.resources.subscribeQuery` (NOT a callXxx initiator —
 * the unit under test is client-side membership / windowed content subs / grace,
 * m7) over the full integration path (real JWTs, host node). Client A subscribes
 * `Message where session == S`; client B creates / reparents / deletes Messages; A's
 * `resourceIds` tracks the full ordered membership, content arrives via lazy
 * per-resource subs for the rendered window ONLY, a resource A loses read on falls
 * out at the next write, and a windowed id that leaves+returns within grace keeps
 * its content sub.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID } from '@lumenize/nebula';
import type { Snapshot } from '@lumenize/resources';
import { universeAdminClient, createInvitedClient, createSubject } from '../../test-helpers';
import { NebulaClientTest } from './index';

const uniqueChatScope = () => `c2e-${crypto.randomUUID().slice(0, 8)}.app`;

  // ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
  // post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
  // a galaxy is administered.
function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
    { resourceHostBinding: 'GALAXY' },
  );
}

/** A result's ids carry no order, so both sides of a comparison are sorted. */
const sortedIds = (ids?: readonly string[]): string[] => [...(ids ?? [])].sort();

describe('child2 query subscription e2e (Galaxy, public client.resources.subscribeQuery)', () => {
  it('membership tracks create / reparent-out / delete', async () => {
    const scope = uniqueChatScope();
    const { client: a } = await devClient(scope);
    const { client: b } = await devClient(scope);
    const S = crypto.randomUUID();
    const Other = crypto.randomUUID();

    using sub = a.resources.subscribeQuery({ typeName: 'Message', nodeId: ROOT_NODE_ID, filter: { 'value.chat': S } });
    await sub.ready;
    expect(sub.resourceIds).toEqual([]);

    // B creates t1, t2 (one txn → same validFrom → resourceId tiebreaker).
    const t1 = crypto.randomUUID(), t2 = crypto.randomUUID();
    const versions = await b.resources.transaction({
      [t1]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: S, content: 't1' } },
      [t2]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: S, content: 't2' } },
    });
    await vi.waitFor(() => expect(sortedIds(sub.resourceIds)).toEqual(sortedIds([t1, t2])));

    // B creates t3 (later) belonging to S, and a noise Message of Other.
    const t3 = crypto.randomUUID(), tn = crypto.randomUUID();
    await b.resources.transaction({
      [t3]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: S, content: 't3' } },
      [tn]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: Other, content: 'noise' } },
    });
    await vi.waitFor(() => expect(sub.resourceIds).toContain(t3));
    expect(sortedIds(sub.resourceIds)).toEqual(sortedIds([t1, t2, t3]));
    expect(sub.resourceIds).not.toContain(tn); // other session excluded

    // reparent-out: edit t1.session away from S → leaves membership.
    await b.resources.transaction({
      [t1]: { op: 'put', typeName: 'Message', ifValidFromMatches: (versions as unknown as Record<string, string>)[t1], value: { chat: Other, content: 't1' } },
    });
    await vi.waitFor(() => expect(sub.resourceIds).not.toContain(t1));
    expect(sortedIds(sub.resourceIds)).toEqual(sortedIds([t2, t3]));

    // delete t2 → leaves membership.
    const t2snap = await a.resources.read('Message', t2) as Snapshot;
    await b.resources.transaction({ [t2]: { op: 'delete', typeName: 'Message', ifValidFromMatches: t2snap.meta.validFrom } });
    await vi.waitFor(() => expect(sub.resourceIds).toEqual([t3]));

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  // MUTATION: send a patch's resource whole to no one, or skip applying a patch, and the held
  // content stays at its first version.
  it('holds each result\'s content with no subscription of its own, and a change reaches it as a patch', async () => {
    const scope = uniqueChatScope();
    const { client: a } = await devClient(scope);
    const { client: b } = await devClient(scope);
    const S = crypto.randomUUID();

    using sub = a.resources.subscribeQuery({ typeName: 'Message', nodeId: ROOT_NODE_ID, filter: { 'value.chat': S } });
    await sub.ready;
    const t1 = crypto.randomUUID(), t2 = crypto.randomUUID();
    await b.resources.transaction({
      [t1]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: S, content: 't1-v0' } },
      [t2]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: S, content: 't2-v0' } },
    });
    await vi.waitFor(() => expect(sub.resourceIds.length).toBe(2));
    const content = (id: string) => (a._heldForTest(id)?.value as { content?: string } | undefined)?.content;
    expect([content(t1), content(t2)]).toEqual(['t1-v0', 't2-v0']);

    const t1snap = await b.resources.read('Message', t1) as Snapshot;
    await b.resources.transaction({
      [t1]: { op: 'put', typeName: 'Message', ifValidFromMatches: t1snap.meta.validFrom, value: { chat: S, content: 't1-v1' } },
    });
    await vi.waitFor(() => expect(content(t1)).toBe('t1-v1'));
    expect(content(t2)).toBe('t2-v0');
    // Nothing was subscribed alone: every content arrived on the query's own messages.
    expect(a.resourceUpdateCount).toBe(0);

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  // MUTATION: check each result's node rather than the query's, and the query at nodeB keeps tB
  // after the revoke, or the query at the root answers tA.
  it('a subscriber who loses read at the query\'s node is told at the next write beneath it, and a sibling grant reaches nothing', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devClient(scope);
    const S = crypto.randomUUID();

    // Two SIBLING nodes under ROOT (no inheritance between them), a Message of S on each.
    const nodeA = crypto.randomUUID();
    await admin.orgTree.ensureNode(nodeA, ROOT_NODE_ID, 'a', 'A');
    const nodeB = crypto.randomUUID();
    await admin.orgTree.ensureNode(nodeB, ROOT_NODE_ID, 'b', 'B');
    const tA = crypto.randomUUID(), tB = crypto.randomUUID();
    await admin.resources.transaction({
      [tA]: { op: 'create', typeName: 'Message', nodeId: nodeA, value: { chat: S, content: 'a' } },
      [tB]: { op: 'create', typeName: 'Message', nodeId: nodeB, value: { chat: S, content: 'b' } },
    });

    // A non-admin user granted read on BOTH sibling nodes, which reaches neither their parent nor
    // each other.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'coach@example.com');
    const { client: user, payload } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'coach@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION, { resourceHostBinding: 'GALAXY' });
    await admin.orgTree.setPermission(nodeA, payload.sub, 'read');
    await admin.orgTree.setPermission(nodeB, payload.sub, 'read');

    using atRoot = user.resources.subscribeQuery({ typeName: 'Message', nodeId: ROOT_NODE_ID, filter: { 'value.chat': S } });
    expect(await atRoot.ready.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId])).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect(atRoot.resourceIds).toEqual([]);
    using sub = user.resources.subscribeQuery({ typeName: 'Message', nodeId: nodeB, filter: { 'value.chat': S } });
    await sub.ready;
    await vi.waitFor(() => expect(sub.resourceIds).toEqual([tB]));
    expect(sub.error).toBeUndefined();

    // Revoke read on nodeB, then write beneath it. The list ends with an Error naming nodeB, and
    // the grant at the sibling nodeA reaches none of it.
    await admin.orgTree.revokePermission(nodeB, payload.sub);
    const tC = crypto.randomUUID();
    await admin.resources.transaction({
      [tC]: { op: 'create', typeName: 'Message', nodeId: nodeB, value: { chat: S, content: 'c' } },
    });
    await vi.waitFor(() => expect((sub.error as { nodeId?: string } | undefined)?.nodeId).toEqual(nodeB));
    expect(sub.resourceIds).toEqual([]);

    admin[Symbol.dispose](); user[Symbol.dispose]();
  });
});
