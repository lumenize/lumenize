/**
 * A Client's subscribe to one resource on a Star, which its batch carries: the first answer, the
 * Star's resource row, and each refusal.
 *
 * A subscriber who cannot read the resource is answered `{ deniedNodes: [nodeId] }`, the node and
 * nothing more (ADR-008), which the Client turns into `PermissionDeniedError` (ADR-026). A batch
 * names no type, so a wrong type is refused by the Client once it holds the snapshot, and the
 * batch it then sends drops the row. A denial writes no row. A subscribe to an id nothing holds
 * yet answers `null` and keeps its row, so the create that makes it reaches this tab
 * (`star-fanout.test.ts`). The denial's exact answer is read from a raw batch call, since the
 * Client keeps only the node.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot, TransactionResult, SubscriberRow, SyncPage } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, foundAndLogin, createSubject, ownerOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { StarTest } from './index';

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

/** The client's resource rows at the Star, as `[resourceId, clientAddress]`. */
async function rowsOf(client: NebulaClientTest, star: string, inspector = client) {
  inspector.callStarInspectSubscribers(star);
  const rows = await waitForSuccess(inspector) as SubscriberRow[];
  return rows.filter((r) => r.clientAddress === addressOfClient(client)).map((r) => [r.resourceId, r.clientAddress]);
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
  it('a subscribe to an existing resource resolves with its snapshot', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    const version = await createResource(client, star, resourceId, 'Hello');

    using sub = client.resources.subscribe('TestResource', resourceId);
    const snap = await sub.snapshot as Snapshot;
    expect(snap.value.title).toBe('Hello');
    expect(snap.meta.validFrom).toBe(version);
    expect(snap.meta.typeName).toBe('TestResource');
    expect(snap.meta.deleted).toBe(false);
    expect(await rowsOf(client, star)).toEqual([[resourceId, addressOfClient(client)]]);

    client[Symbol.dispose]();
  });

  // MUTATION: write no row for an id the batch finds nothing for → no row.
  it('a subscribe to an id nothing holds answers null and keeps the row', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const missingId = crypto.randomUUID();

    using sub = client.resources.subscribe('TestResource', missingId);
    expect(await sub.snapshot).toBeNull();

    // The row stays, so the create that makes the id reaches this client.
    expect(await rowsOf(client, star)).toEqual([[missingId, addressOfClient(client)]]);

    client[Symbol.dispose]();
  });

  it('a subscribe on a stale ontology version is refused as stale', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    await createResource(client, star, resourceId);

    // Install v2, then have the Star learn it with a v2 read, so the client's v1 is stale there.
    client.callStarInstallOntology(star, { version: 'v2', types: TEST_TYPES });
    await waitForResult(client);
    client.callStarRead(star, 'v2', resourceId);
    await waitForResult(client);

    using sub = client.resources.subscribe('TestResource', resourceId);
    await expect(sub.snapshot).rejects.toThrow('Ontology version mismatch');
    expect(await rowsOf(client, star)).toEqual([]);

    client[Symbol.dispose]();
  });

  it('a subscriber without read is answered exactly the node it cannot read, and writes no row', async () => {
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

    // The page's whole entry, exactly: the node and nothing from the snapshot. Mutations: answer
    // the denial as a refusal, or attach the snapshot to it → red.
    const page = await user.lmz.callAsync('STAR', star,
      user.ctn<StarTest>().resources.sync(ONTOLOGY_VERSION, { subscriptions: [{ resourceId }] })) as SyncPage;
    expect(page.resources[resourceId]).toEqual({ deniedNodes: [nodeId] });

    using sub = user.resources.subscribe('TestResource', resourceId);
    await expect(sub.snapshot).rejects.toMatchObject({ name: 'PermissionDeniedError', nodeId });

    // …and holds no row. Mutation: write the row before the permission verdict → red.
    expect(await rowsOf(user, star, admin)).toEqual([]);

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });

  it('a no-read subscriber that names the wrong type learns only the node, and writes no row', async () => {
    const star = uniqueStar();
    const { client: admin, accessToken } = await adminClient(star);
    admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
    await waitForResult(admin);
    const nodeId = admin.lastResult as string;
    const resourceId = crypto.randomUUID();
    await createResource(admin, star, resourceId, 'Secret', nodeId);
    const { client: user } = await userClient(star, accessToken);

    using sub = user.resources.subscribe('WrongType', resourceId);
    // A batch names no type, and the Client checks the type only on a snapshot it was sent, so
    // the denial names the node and nothing of the real type. Mutation: refuse a denied caller's
    // wrong type naming the stored one → the message names TestResource → red.
    const err = await sub.snapshot.then(() => undefined, (e: Error & { nodeId?: string }) => e);
    expect([err?.name, err?.nodeId]).toEqual(['PermissionDeniedError', nodeId]);
    expect(err?.message).not.toContain('TestResource');
    expect(await rowsOf(user, star, admin)).toEqual([]);

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });

  // MUTATION: owe no batch after the Client refuses the type → the row stays → red.
  it('a subscribe naming the wrong type is refused naming both types, and the next batch drops its row', async () => {
    const star = uniqueStar();
    const { client } = await adminClient(star);
    const resourceId = crypto.randomUUID();
    await createResource(client, star, resourceId);

    using sub = client.resources.subscribe('WrongType', resourceId);
    await expect(sub.snapshot).rejects.toThrow(`Resource type mismatch: '${resourceId}' is type 'TestResource', requested 'WrongType'`);

    // The batch that answered wrote the row, since it names no type; the batch the refusal owes
    // names the resource no more.
    await vi.waitFor(async () => expect(await rowsOf(client, star)).toEqual([]));

    client[Symbol.dispose]();
  });
});
