/**
 * Star subscribe machinery — Phase 5.3.1
 *
 * Tests `@mesh() subscribe()` on Star, the Subscriptions class's idempotent
 * row insertion, and error-as-data delivery through `handleResourceUpdate`.
 * Fanout on mutation (Phase 5.3.2) is NOT covered here.
 *
 * A subscriber who cannot read the resource is answered `{ deniedNodes: [nodeId] }`, the node and
 * nothing more (ADR-008), which the Client turns into `PermissionDeniedError` (ADR-026). A
 * wrong type and an unauthenticated caller are refused as Errors. Neither answer writes a row. A subscribe to an id nothing holds yet
 * answers `null` and keeps its row, so the create that makes it is pushed (`star-fanout.test.ts`). The denied tests read the RAW frame the baseline
 * override captures (`lastResourceResult`), because the client drops keys it does not read.
 */
import { describe, it, expect, vi } from 'vitest';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot, TransactionResult, SubscriberRow } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, foundAndLogin, createSubject, ownerOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

async function adminClient(star: string) {
  const browser = new Browser();
  const result = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com');

  const galaxyName = star.split('.').slice(0, 2).join('.');
  result.client.callStarInstallOntology(star, {
    version: ONTOLOGY_VERSION,
    types: TEST_TYPES,
  });
  await waitForResult(result.client);

  return result;
}

async function userClient(star: string, adminToken: string, email = 'user@example.com') {
  const adminBrowser = new Browser();
  const { accessToken } = await foundAndLogin(adminBrowser, star, ownerOf('admin@example.com'));
  const userBrowser = new Browser();
  await createSubject(adminBrowser, star, accessToken, email);
  return createInvitedClient(NebulaClientTest, userBrowser, star, star, email);
}

async function waitForResult(client: NebulaClientTest) {
  await vi.waitFor(() => {
    expect(client.callCompleted).toBe(true);
  });
}

async function waitForSuccess(client: NebulaClientTest) {
  await waitForResult(client);
  expect(client.lastError).toBeUndefined();
  return client.lastResult;
}

async function waitForError(client: NebulaClientTest) {
  await waitForResult(client);
  expect(client.lastError).toBeDefined();
  return client.lastError!;
}

// Helper: create a resource at the root node and return its version.
async function createResource(
  client: NebulaClientTest,
  star: string,
  resourceId: string,
  title = 'Test Task',
  nodeId = ROOT_NODE_ID,
) {
  client.callStarTransaction(star, ONTOLOGY_VERSION, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: { title } },
  });
  const result = await waitForSuccess(client) as TransactionResult;
  if (!result.ok) throw new Error('Expected create ok');
  return result.validFrom;
}

describe('star-subscribe', () => {

  it('subscribe to existing resource delivers initial snapshot via handleResourceUpdate', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    const version = await createResource(client, star, resourceId, 'Hello');

    client.callStarSubscribe(star, ONTOLOGY_VERSION, 'TestResource', resourceId);
    await waitForResult(client);

    expect(client.lastError).toBeUndefined();
    expect(client.lastResourceUpdate).toBeDefined();
    expect(client.lastResourceUpdate!.resourceType).toBe('TestResource');
    expect(client.lastResourceUpdate!.resourceId).toBe(resourceId);
    const snap = client.lastResourceUpdate!.snapshot as Snapshot;
    expect(snap.value.title).toBe('Hello');
    expect(snap.meta.validFrom).toBe(version);
    expect(snap.meta.typeName).toBe('TestResource');
    expect(snap.meta.deleted).toBe(false);

    client[Symbol.dispose]();
  });

  // MUTATION: refuse the absent subscribe in `Subscriptions.subscribeResource` again → an Error, no row.
  // MUTATION: answer `null` without inserting the row → no row.
  it('a subscribe to an id nothing holds answers null and keeps the row', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const missingId = crypto.randomUUID();

    // An absent id is no refusal, so the Star logs nothing about it.
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      client.callStarSubscribe(star, ONTOLOGY_VERSION, 'TestResource', missingId);
      await waitForResult(client);
    } finally {
      clearDebugSink();
    }
    expect(client.lastError).toBeUndefined();
    expect(client.lastResourceUpdate).toEqual({ resourceType: 'TestResource', resourceId: missingId, snapshot: null });
    expect(entries.filter((e) => e.namespace === 'nebula.Resources.doSubscribe')).toEqual([]);

    // The row stays, so the create that makes the id is pushed to this client.
    client.callStarInspectSubscribers(star);
    const rows = await waitForSuccess(client) as SubscriberRow[];
    expect(rows.map((r) => [r.resourceId, r.clientAddress])).toEqual([[missingId, addressOfClient(client)]]);

    client[Symbol.dispose]();
  });

  it('subscribe with stale ontology version returns mismatch error', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    await createResource(client, star, resourceId);

    // Register a newer ontology version on Galaxy so v1 becomes stale
    const galaxyName = star.split('.').slice(0, 2).join('.');
    client.callStarInstallOntology(star, {
      version: 'v2',
      types: TEST_TYPES,
    });
    await waitForResult(client);

    // Force Star to pick up v2 by issuing any v2 operation first (mutates Star's cache)
    // — then subscribe with the now-stale v1
    client.callStarRead(star, 'v2', resourceId);
    await waitForResult(client); // result irrelevant; we just need Star to learn v2

    client.callStarSubscribe(star, ONTOLOGY_VERSION /* 'v1' */, 'TestResource', resourceId);
    const err = await waitForError(client);
    expect(err).toContain('Ontology version mismatch');

    client[Symbol.dispose]();
  });

  it('subscribe without read permission is told exactly the node it cannot read, and writes no row', async () => {
    const star = uniqueStar();
    const { client: admin, accessToken } = await adminClient(star);

    // Admin creates a private node + resource there
    admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
    await waitForResult(admin);
    const nodeId = admin.lastResult as string;

    const resourceId = crypto.randomUUID();
    await createResource(admin, star, resourceId, 'Secret', nodeId);

    // Non-admin user with no permission
    const { client: user } = await userClient(star, accessToken);

    user.callStarSubscribe(star, ONTOLOGY_VERSION, 'TestResource', resourceId);
    await waitForResult(user);
    // The whole frame, exactly: the node and nothing from the snapshot. Mutations: send the
    // denial as an Error, or attach the snapshot to it → red.
    expect(user.lastResourceResult).toEqual({ deniedNodes: [nodeId] });
    expect(user.lastError).toBeUndefined();

    // …and holds no row, since the Client ends the subscription on that answer and nothing asks
    // again. Mutation: insert the row before the permission verdict → red.
    admin.callStarInspectSubscribers(star);
    const rows = await waitForSuccess(admin) as SubscriberRow[];
    expect(rows.filter((r) => r.clientAddress === addressOfClient(user) && r.resourceId === resourceId)).toHaveLength(0);

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });

  it('a no-read subscriber that names the wrong type is refused naming only the type it asked for, and writes no row', async () => {
    const star = uniqueStar();
    const { client: admin, accessToken } = await adminClient(star);
    admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
    await waitForResult(admin);
    const nodeId = admin.lastResult as string;
    const resourceId = crypto.randomUUID();
    await createResource(admin, star, resourceId, 'Secret', nodeId);
    const { client: user } = await userClient(star, accessToken);

    user.callStarSubscribe(star, ONTOLOGY_VERSION, 'WrongType', resourceId);
    const err = await waitForError(user);
    // The permission verdict runs before the type check, so the refusal names only what the
    // caller asked for. Mutation: check the type before the permission verdict → the message
    // names the real type → red.
    expect(err).toContain('WrongType');
    expect(err).not.toContain('TestResource');
    expect((user.lastResourceResult as Error).message).not.toContain('TestResource');

    admin.callStarInspectSubscribers(star);
    const rows = await waitForSuccess(admin) as SubscriberRow[];
    expect(rows.filter((r) => r.clientAddress === addressOfClient(user))).toHaveLength(0);

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });

  it('re-subscribe is idempotent: single row, fresh initial push each call', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    await createResource(client, star, resourceId);

    // First subscribe
    client.callStarSubscribe(star, ONTOLOGY_VERSION, 'TestResource', resourceId);
    await waitForResult(client);
    expect(client.lastResourceUpdate).toBeDefined();
    expect(client.resourceUpdateCount).toBe(1);

    // Second subscribe (same client, rt, rid)
    client.callStarSubscribe(star, ONTOLOGY_VERSION, 'TestResource', resourceId);
    await waitForResult(client);
    expect(client.lastResourceUpdate).toBeDefined();
    // resetResults() inside callStarSubscribe zeroes the counter, so each subscribe
    // surfaces exactly one initial push — assert on the rebuilt counter
    expect(client.resourceUpdateCount).toBe(1);

    // Inspect the table: single row, not two
    client.callStarInspectSubscribers(star);
    const rows = await waitForSuccess(client) as SubscriberRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0].resourceId).toBe(resourceId);
    expect(rows[0].sub).toBeDefined();
    expect(rows[0].clientAddress).toBe(addressOfClient(client));
    expect(rows[0].subscribedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    client[Symbol.dispose]();
  });

  it('subscribe with mismatched resourceType returns type-mismatch error', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    await createResource(client, star, resourceId);

    client.callStarSubscribe(star, ONTOLOGY_VERSION, 'WrongType', resourceId);
    const err = await waitForError(client);
    expect(err).toContain('type mismatch');
    expect(err).toContain('TestResource');
    expect(err).toContain('WrongType');

    // No subscriber row should have been written
    client.callStarInspectSubscribers(star);
    const rows = await waitForSuccess(client) as SubscriberRow[];
    expect(rows).toHaveLength(0);

    client[Symbol.dispose]();
  });
});
