/**
 * A batch checks `read` again on every commit. A commit's message carries only its moment, and the
 * batch it starts reads each resource under the tab's own claims, so a read is checked on every
 * change and not only at subscribe time. It protects Star AND Galaxy (tested here on Star; the
 * plane's code is identical on both hosts).
 *
 * Each tab subscribes through `resources.subscribe`, so each commit's message starts a batch that
 * names its subscription. Two pinned behaviors:
 *   1. A subscriber whose read grant is REVOKED is told so — the batch the next commit starts
 *      answers `{ deniedNodes: [nodeId] }`, never the content (ADR-008) — and its row goes, since
 *      the Client ends the subscription on that answer (ADR-026).
 *   2. A subscriber with dominion over the host and NO DAG grant still receives each change,
 *      since the batch's check reads dominion from the call's claims.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { SubscriberRow } from '@lumenize/resources';
import {
  adminClientAt, createInvitedClient, createPlatformAdminClient, foundAndLogin, createSubject, ownerOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

const uniqueUniverse = () => `u-${crypto.randomUUID().slice(0, 8)}`;

async function waitForResult(client: NebulaClientTest) {
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
}
async function waitForSuccess(client: NebulaClientTest) {
  await waitForResult(client);
  expect(client.lastError).toBeUndefined();
  return client.lastResult;
}
async function waitForUpdateCount(client: NebulaClientTest, n: number) {
  await vi.waitFor(() => expect(client.resourceUpdateCount).toBeGreaterThanOrEqual(n));
}

/** Star-scoped admin: connects, installs the ontology. */
async function starAdmin(star: string) {
  const f = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  f.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
  await waitForResult(f.client);
  return f;
}

describe('a batch checks read on every commit', () => {
  it('revoked subscriber is told the node it lost, never the content, and its row goes', async () => {
    const star = `${uniqueUniverse()}.app.tenant-a`;
    const { client: admin, payload: adminPayload } = await starAdmin(star);

    // Private node + a resource on it.
    admin.callStarEnsureNode(star, ROOT_NODE_ID, 'priv', 'Private');
    await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
    const nodeId = admin.lastResult as string;
    const rid = crypto.randomUUID();
    admin.callStarTransaction(star, ONTOLOGY_VERSION, {
      [rid]: { op: 'create', typeName: 'TestResource', nodeId, value: { title: 'v0' } },
    });
    const created = await waitForSuccess(admin) as { ok: true; validFrom: string };
    let version = created.validFrom;

    // A non-admin user, granted read on the node, subscribes.
    const adminBrowser = new Browser();
    const { accessToken } = await foundAndLogin(adminBrowser, star, ownerOf('admin@example.com'), star);
    await createSubject(adminBrowser, star, accessToken, 'coach@example.com');
    const { client: user, payload: userPayload } =
      await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'coach@example.com');
    admin.callStarSetPermission(star, nodeId, userPayload.sub, 'read');
    await waitForSuccess(admin);

    using _user = user.resources.subscribe('TestResource', rid);
    await waitForUpdateCount(user, 1); // the subscribe's batch

    // A second always-granted subscriber (an admin, whose dominion passes the check) acts as the
    // deterministic anchor: once IT receives a push, the broadcast loop for that
    // mutation has run, so the user's (non-)push has been decided — no setTimeout.
    const { client: anchor } = await adminClientAt(
      NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    using _anchor = anchor.resources.subscribe('TestResource', rid);
    await waitForUpdateCount(anchor, 1);

    // Baseline: while granted, the user RECEIVES the fanout.
    admin.callStarTransaction(star, ONTOLOGY_VERSION, {
      [rid]: { op: 'update', ifUnchangedSince: version, value: { title: 'v1' } },
    });
    const r1 = await waitForSuccess(admin) as { ok: true; validFrom: string };
    version = r1.validFrom;
    await waitForUpdateCount(user, 2);
    await waitForUpdateCount(anchor, 2);
    const userCountAfterGrant = user.resourceUpdateCount;

    // Revoke the user's read, then mutate again.
    admin.callStarRevokePermission(star, nodeId, userPayload.sub);
    await waitForSuccess(admin);
    admin.callStarTransaction(star, ONTOLOGY_VERSION, {
      [rid]: { op: 'update', ifUnchangedSince: version, value: { title: 'v2-after-revoke' } },
    });
    await waitForSuccess(admin);
    // Anchor (still granted) receives v2 → the broadcast loop for this mutation ran.
    await waitForUpdateCount(anchor, 3);
    expect((anchor.lastResourceUpdate?.snapshot?.value as { title?: string })?.title).toBe('v2-after-revoke');

    // The revoked user is told it lost read, and gets nothing from the snapshot. Asserted on
    // CONTENT, not a count: a leak and a denial are both one update. Mutations: skip the batch's
    // read of a resource named by id (it gets `v2-after-revoke`), or answer the denial as a
    // refusal → each reds here.
    await vi.waitFor(() => expect(user.resourceUpdateCount).toBeGreaterThan(userCountAfterGrant));
    expect(user.lastResourceResult, 'the revoked user must be answered its node, and nothing of the content').toEqual({ deniedNodes: [nodeId] });

    // …and its row goes with the batch that told it, so no later write reaches it. Mutation: keep
    // a denied resource's row in the batch → red.
    admin.callStarInspectSubscribers(star);
    const rows = await waitForSuccess(admin) as SubscriberRow[];
    expect(rows.some((r) => r.clientAddress === addressOfClient(user) && r.resourceId === rid), 'the revoked user\'s row must go').toBe(false);

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
    anchor[Symbol.dispose]();
  });

  it('a subscriber with dominion over the host and NO DAG grant still receives each change', async () => {
    const universe = uniqueUniverse();
    const star = `${universe}.app.tenant-a`;
    // The Star's admin connects and writes the resource.
    const { client: admin } = await starAdmin(star);
    const rid = crypto.randomUUID();
    admin.callStarTransaction(star, ONTOLOGY_VERSION, {
      [rid]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'v0' } },
    });
    const created = await waitForSuccess(admin) as { ok: true; validFrom: string };
    const version = created.validFrom;

    // A second admin subscribes: access.scopeAdmin true, and no DAG grant, as no scope admin is
    // given one by being an admin. It is the platform bootstrap admin, on this Star's page.
    const { client: uni, payload: uniPayload } = await createPlatformAdminClient(
      NebulaClientTest, new Browser(), star);
    // Fixture guards — BOTH premises this test rests on, neither previously pinned:
    //   (1) it really is a scope-admin whose pattern covers this Star (else it holds no dominion
    //       here, and the change below would be explained by something other than dominion);
    //   (2) it really holds NO DAG grant. If this identity ever acquired a root grant, the test
    //       would stay green while the bypass it exists to prove went untested.
    expect(uniPayload.access?.scopeAdmin).toBe(true);
    expect(uniPayload.access?.authScope).toBe('_platform');
    admin.callStarGetEffectivePermission(star, ROOT_NODE_ID, uniPayload.sub);
    expect(await waitForSuccess(admin)).toBeNull(); // no DAG grant of its own
    using _uni = uni.resources.subscribe('TestResource', rid);
    await waitForUpdateCount(uni, 1);

    // The star-scoped admin mutates → the universe admin's batch RECEIVES the change purely by
    // its dominion over the host (it holds no DAG grant). Mutation: ignore dominion in the batch's
    // read check → the batch answers it denied → red.
    admin.callStarTransaction(star, ONTOLOGY_VERSION, {
      [rid]: { op: 'update', ifUnchangedSince: version, value: { title: 'v1' } },
    });
    await waitForSuccess(admin);
    await waitForUpdateCount(uni, 2);
    expect((uni.lastResourceUpdate?.snapshot?.value as { title?: string })?.title).toBe('v1');

    admin[Symbol.dispose]();
    uni[Symbol.dispose]();
  });
});
