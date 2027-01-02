/**
 * The client's `subscribeCurrent` handle, and a two-client e2e on a Galaxy.
 *
 * Drives the PUBLIC `client.resources.subscribeCurrent` (NOT a callXxx initiator —
 * the unit under test is client-side membership / windowed content subs / grace,
 * m7) over the full integration path (real JWTs, host node). Client A subscribes to a query of
 * `Chat`s, a type of the Galaxy's own ontology that a page may create, update and delete, and client
 * B writes them. A's `resourceIds` tracks the whole membership, each result's content arrives with
 * it, and a list A may no longer read ends with an Error at the next write.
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
  );
}

/** A result's ids carry no order, so both sides of a comparison are sorted. */
const sortedIds = (ids?: readonly string[]): string[] => [...(ids ?? [])].sort();

describe('child2 query subscription e2e (Galaxy, public client.resources.subscribeCurrent)', () => {
  it('membership tracks create / a move out of the subtree / delete', async () => {
    const scope = uniqueChatScope();
    const { client: a } = await devClient(scope);
    const { client: b } = await devClient(scope);
    // Two sibling orgTree nodes: the one the query names, and one outside it.
    const S = crypto.randomUUID();
    const Other = crypto.randomUUID();
    await b.orgTree.ensureNode(S, ROOT_NODE_ID, 'in-the-query', 'In the query');
    await b.orgTree.ensureNode(Other, ROOT_NODE_ID, 'outside', 'Outside');

    using sub = a.resources.subscribeCurrent({ typeName: 'Chat', nodeId: S, filter: {} });
    await sub.ready;
    expect(sub.resourceIds).toEqual([]);

    // B creates t1, t2 in one transaction.
    const t1 = crypto.randomUUID(), t2 = crypto.randomUUID();
    const versions = await b.resources.transaction({
      [t1]: { op: 'create', typeName: 'Chat', nodeId: S, value: { title: 't1' } },
      [t2]: { op: 'create', typeName: 'Chat', nodeId: S, value: { title: 't2' } },
    });
    await vi.waitFor(() => expect(sortedIds(sub.resourceIds)).toEqual(sortedIds([t1, t2])));

    // B creates t3 (later) at S, and a noise Chat at Other.
    const t3 = crypto.randomUUID(), tn = crypto.randomUUID();
    await b.resources.transaction({
      [t3]: { op: 'create', typeName: 'Chat', nodeId: S, value: { title: 't3' } },
      [tn]: { op: 'create', typeName: 'Chat', nodeId: Other, value: { title: 'noise' } },
    });
    await vi.waitFor(() => expect(sub.resourceIds).toContain(t3));
    expect(sortedIds(sub.resourceIds)).toEqual(sortedIds([t1, t2, t3]));
    expect(sub.resourceIds).not.toContain(tn);

    // B moves t1 to Other → it leaves membership.
    await b.resources.transaction({
      [t1]: { op: 'move', typeName: 'Chat', ifUnchangedSince: (versions as unknown as Record<string, string>)[t1], nodeId: Other },
    });
    await vi.waitFor(() => expect(sub.resourceIds).not.toContain(t1));
    expect(sortedIds(sub.resourceIds)).toEqual(sortedIds([t2, t3]));

    // delete t2 → leaves membership.
    const t2snap = await a.resources.read('Chat', t2) as Snapshot;
    await b.resources.transaction({ [t2]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: t2snap.meta.validFrom } });
    await vi.waitFor(() => expect(sub.resourceIds).toEqual([t3]));

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  // MUTATION: send a patch's resource whole to no one, or skip applying a patch, and the held
  // content stays at its first version.
  it('holds each result\'s content with no subscription of its own, and a change reaches it as a patch', async () => {
    const scope = uniqueChatScope();
    const { client: a } = await devClient(scope);
    const { client: b } = await devClient(scope);

    using sub = a.resources.subscribeCurrent({ typeName: 'Chat', nodeId: MESSAGES_NODE_ID, filter: {} });
    await sub.ready;
    const t1 = crypto.randomUUID(), t2 = crypto.randomUUID();
    await b.resources.transaction({
      [t1]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 't1-v0' } },
      [t2]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 't2-v0' } },
    });
    await vi.waitFor(() => expect(sub.resourceIds!.length).toBe(2));
    const content = (id: string) => (a._heldForTest(id)?.value as { title?: string } | undefined)?.title;
    expect([content(t1), content(t2)]).toEqual(['t1-v0', 't2-v0']);

    const t1snap = await b.resources.read('Chat', t1) as Snapshot;
    await b.resources.transaction({
      [t1]: { op: 'update', typeName: 'Chat', ifUnchangedSince: t1snap.meta.validFrom, value: { title: 't1-v1' } },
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

    // Two SIBLING nodes under ROOT (no inheritance between them), a Chat on each.
    const nodeA = crypto.randomUUID();
    await admin.orgTree.ensureNode(nodeA, ROOT_NODE_ID, 'a', 'A');
    const nodeB = crypto.randomUUID();
    await admin.orgTree.ensureNode(nodeB, ROOT_NODE_ID, 'b', 'B');
    const tA = crypto.randomUUID(), tB = crypto.randomUUID();
    await admin.resources.transaction({
      [tA]: { op: 'create', typeName: 'Chat', nodeId: nodeA, value: { title: 'a' } },
      [tB]: { op: 'create', typeName: 'Chat', nodeId: nodeB, value: { title: 'b' } },
    });

    // A non-admin user granted read on BOTH sibling nodes, which reaches neither their parent nor
    // each other.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'coach@example.com');
    const { client: user, payload } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'coach@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    await admin.orgTree.setPermission(nodeA, payload.sub, 'read');
    await admin.orgTree.setPermission(nodeB, payload.sub, 'read');

    using atRoot = user.resources.subscribeCurrent({ typeName: 'Chat', nodeId: ROOT_NODE_ID, filter: {} });
    expect(await atRoot.ready.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId])).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect(atRoot.resourceIds).toBeUndefined();
    using sub = user.resources.subscribeCurrent({ typeName: 'Chat', nodeId: nodeB, filter: {} });
    await sub.ready;
    await vi.waitFor(() => expect(sub.resourceIds).toEqual([tB]));
    expect(sub.readError).toBeUndefined();

    // Revoke read on nodeB, then write beneath it. The list ends with an Error naming nodeB, and
    // the grant at the sibling nodeA reaches none of it.
    await admin.orgTree.revokePermission(nodeB, payload.sub);
    const tC = crypto.randomUUID();
    await admin.resources.transaction({
      [tC]: { op: 'create', typeName: 'Chat', nodeId: nodeB, value: { title: 'c' } },
    });
    await vi.waitFor(() => expect((sub.readError as { nodeId?: string } | undefined)?.nodeId).toEqual(nodeB));
    expect(sub.resourceIds).toBeUndefined();

    admin[Symbol.dispose](); user[Symbol.dispose]();
  });
});
