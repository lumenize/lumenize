/**
 * Galaxy resource data-plane — real-NebulaClient e2e (Child 1; host re-homed by the collapse).
 *
 * A `NebulaClient` on a Galaxy's page reaches the resources of a chat on the
 * **Galaxy** DO — exercised through the **public**
 * API (`client.resources.*` / `client.orgTree.*`) over the full integration path
 * (real JWTs minted locally + verified normally — NOT a test-mode bypass):
 *   - creates + an ADR-006 reference, a post's `answers`, in one atomic transaction (client UUIDs);
 *   - single-resource subscribe + fanout PUSH to a *second* subscriber client;
 *   - DAG permission: a non-granted subject is denied, a granted one allowed (SC2);
 *   - the UNIFORMITY GATE: the Galaxy ENFORCES its INSTALLED chat-ontology version —
 *     a client sending the old arbitrary string ("studio-ui"-style) gets
 *     `OntologyStaleError`, and the snapshot's version is server-stamped.
 *
 * The chat ontology self-seeds as an INSTALLED version on first touch; no apply step.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID } from '@lumenize/nebula';
import type { Snapshot } from '@lumenize/resources';
import { universeAdminClient, createInvitedClient, createSubject } from '../../test-helpers';
import { NebulaClientTest } from './index';

// Chat lives on the Galaxy at the `{u}.{g}` tier (the collapse).
const uniqueChatScope = () => `acme-${crypto.randomUUID().slice(0, 8)}.app`;

// Admin (scope-admin) client bound to GALAXY, sending the REAL installed chat-ontology
// version (the uniformity gate: the host enforces it).
// ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
// post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
// a galaxy is administered.
function devAdmin(scope: string, ontologyVersion = CHAT_MESSAGE_ONTOLOGY_VERSION) {
  return universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, 'admin@example.com', ontologyVersion,
  );
}

/** An orgTree node where a post starts no turn. */
async function aside(client: NebulaClientTest): Promise<string> {
  const nodeId = crypto.randomUUID();
  await client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'aside', 'Aside');
  return nodeId;
}

describe('Galaxy resources e2e (real NebulaClient on the page of a Galaxy)', () => {
  it('UNIFORMITY GATE: an arbitrary "studio-ui"-style version gets OntologyStaleError; the REAL version works and is server-stamped', async () => {
    const scope = uniqueChatScope();
    // The OLD arbitrary-string behavior ("studio-ui" / "harness-v0") must now be REFUSED —
    // the Galaxy enforces its installed version. Capable-of-failing: restore `void
    // ontologyVersion` on the host → this read succeeds → red.
    const { client: wrong } = await devAdmin(scope, 'studio-ui');
    await expect(wrong.resources.read('Chat', crypto.randomUUID())).rejects.toThrow(/Ontology version mismatch/);
    wrong[Symbol.dispose]();

    const { client } = await devAdmin(scope);
    // Not the `messages` node: a post there would start a turn.
    const nodeId = await aside(client);
    const [chatId, asked, answered] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];

    const out = await client.resources.transaction({
      [chatId]: { op: 'create', typeName: 'Chat', nodeId, value: { title: 'chat 1' } },
      [asked]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content: 'hello?' } },
      [answered]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content: 'hello', answers: [asked] } },
    });
    expect(out.kind).toBe('committed');

    const message = await client.resources.read('_ChatMessage', answered) as Snapshot;
    expect(message.value).toEqual({ content: 'hello', answers: [asked] }); // ADR-006 by-id FK
    // Stamped with the SERVER's installed version.
    expect(message.meta.ontologyVersion).toBe(CHAT_MESSAGE_ONTOLOGY_VERSION);

    const chat = await client.resources.read('Chat', chatId) as Snapshot;
    expect((chat.value as { title: string }).title).toBe('chat 1');

    client[Symbol.dispose]();
  });

  it('fans a mutation out to a SECOND subscriber client (push to other subscribers)', async () => {
    const scope = uniqueChatScope();
    const { client: a } = await devAdmin(scope);
    // Distinct Browser ⇒ distinct tabId ⇒ distinct client address (the fanout is keyed
    // on it, so b's update fans out to a, the non-originator subscriber).
    const { client: b } = await devAdmin(scope);
    const chatId = crypto.randomUUID();

    // A `Chat`, since a page may only create a `_ChatMessage`.
    using sub = a.resources.createAndSubscribe('Chat', chatId, MESSAGES_NODE_ID, { title: 'v1' });
    const created = await sub.snapshot;
    expect(created).not.toBeNull();
    const version = created!.meta.validFrom;

    const baseline = a.resourceUpdateCount;
    const out = await b.resources.transaction({
      [chatId]: { op: 'update', typeName: 'Chat', ifUnchangedSince: version, value: { title: 'v2-from-b' } },
    });
    expect(out.kind).toBe('committed');

    // a (the OTHER subscriber) receives b's mutation via fanout.
    await vi.waitFor(() => {
      expect(a.resourceUpdateCount).toBeGreaterThan(baseline);
      expect((a.lastResourceUpdate?.snapshot?.value as { title?: string } | undefined)?.title).toBe('v2-from-b');
    });

    a[Symbol.dispose]();
    b[Symbol.dispose]();
  });

  it('DAG permission: a non-granted subject is denied; granting write lets them in (SC2)', async () => {
    const scope = uniqueChatScope();
    const { client: admin, accessToken } = await devAdmin(scope);

    // Admin (scope-admin bypass) makes a private node and a post on it.
    const nodeId = crypto.randomUUID();
    await admin.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'private', 'Private');
    const existing = crypto.randomUUID();
    const seed = await admin.resources.transaction({
      [existing]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content: 'secret' } },
    });
    expect(seed.kind).toBe('committed');

    // A non-admin subject at the same {u}.{g}.dev scope (real signup; no grant yet).
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'coach@example.com');
    const { client: user, payload } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'coach@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
    );

    // DENIED: read the existing post (exists but no grant) → rejects with permission.
    await expect(user.resources.read('_ChatMessage', existing)).rejects.toThrow(/permission/i);
    // DENIED: write a new post on the node → per-resource permission-denied.
    const denied = await user.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content: 'nope' } },
    }).catch((e: Error & { resources: Record<string, { kind: string }> }) => e);
    expect((denied as Error).name).toBe('TransactionRefusedError');
    const fates = (denied as unknown as { resources: Record<string, { kind: string }> }).resources;
    expect(fates[Object.keys(fates)[0]!]?.kind).toBe('permission-denied');

    // GRANT write to the user, then they CAN create + read on the node.
    await admin.orgTree.setPermission(nodeId, payload.sub, 'write');
    const mine = crypto.randomUUID();
    const allowed = await user.resources.transaction({
      [mine]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content: 'mine' } },
    });
    expect(allowed.kind).toBe('committed');
    const back = await user.resources.read('_ChatMessage', mine) as Snapshot;
    expect((back.value as { content: string }).content).toBe('mine');

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });
});
