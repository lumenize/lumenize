/**
 * A commit on a Star reaches every tab subscribed to what it changed, the writer's own included: the
 * host sends each a message naming the commit's moment, and the batch that message starts brings the
 * change. An ontology version's install clears the resource rows in the Subscriptions table.
 *
 * Each tab subscribes through `resources.subscribe`, so its subscription is on the list its batches
 * name: a row no batch names is dropped by the tab's next batch.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot, TransactionResult, SubscriberRow } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

// Two distinct admin clients on the same Star — different browsers means
// different tabIds means different client addresses, even though the
// underlying `sub` (user identity) is the same. Sufficient for fanout
// testing: originator exclusion is keyed on the client's address.
async function twoAdminClients(star: string) {
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');

  const galaxyName = star.split('.').slice(0, 2).join('.');
  a.client.callStarInstallOntology(star, {
    version: ONTOLOGY_VERSION,
    types: TEST_TYPES,
  });
  await waitForResult(a.client);

  const b = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  return { a, b };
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

async function createResource(
  client: NebulaClientTest,
  star: string,
  resourceId: string,
  title = 'Test Task',
  nodeId = ROOT_NODE_ID,
): Promise<string> {
  client.callStarTransaction(star, ONTOLOGY_VERSION, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: { title } },
  });
  const result = await waitForSuccess(client) as TransactionResult;
  if (!result.ok) throw new Error('Expected create ok');
  return result.validFrom;
}

// Wait until the count reaches at least `n`. The subscribe's batch applies the first version, and
// each batch a commit's message starts applies one more.
async function waitForUpdateCount(client: NebulaClientTest, n: number) {
  await vi.waitFor(() => {
    expect(client.resourceUpdateCount).toBeGreaterThanOrEqual(n);
  });
}

describe('star-fanout', () => {

  it('subscriber receives fanout on mutation by another client', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId, 'Initial');

    using _b = b.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(b.client, 1);
    expect(b.client.lastResourceUpdate?.snapshot?.value.title).toBe('Initial');

    // a mutates
    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: version, value: { title: 'Updated by A' } },
    });
    await waitForSuccess(a.client);

    // b should now have received the fanout
    await waitForUpdateCount(b.client, 2);
    expect(b.client.lastResourceUpdate!.resourceType).toBe('TestResource');
    expect(b.client.lastResourceUpdate!.resourceId).toBe(resourceId);
    const snap = b.client.lastResourceUpdate!.snapshot as Snapshot;
    expect(snap.value.title).toBe('Updated by A');
    expect(snap.meta.validFrom).not.toBe(version); // new version from the update
    expect(snap.meta.deleted).toBe(false);

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  // MUTATION: answer an absent subscribe `null` without inserting its row → the create is never pushed.
  it('a subscriber answered null for an id is pushed the create that makes it', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();

    using _b = b.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(b.client, 1);
    expect(b.client.lastResourceUpdate).toEqual({ resourceType: 'TestResource', resourceId, snapshot: null });

    const version = await createResource(a.client, star, resourceId, 'Made after the subscribe');

    await waitForUpdateCount(b.client, 2);
    const snap = b.client.lastResourceUpdate!.snapshot as Snapshot;
    expect(snap.value.title).toBe('Made after the subscribe');
    expect(snap.meta.validFrom).toBe(version);

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  // MUTATION: skip the writer in the host's fan-out → a never applies its own commit.
  it('the writer\'s tab hears its own commit through its batch, as every other subscriber does', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId, 'Initial');

    using _a = a.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(a.client, 1);
    using _b = b.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(b.client, 1);

    // callStarTransaction's resetResults() zeroes a's count, so a's own commit takes it to 1.
    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: version, value: { title: 'Self-mutation' } },
    });
    const committed = await waitForSuccess(a.client) as TransactionResult & { ok: true };
    await waitForUpdateCount(b.client, 2);
    expect(b.client.lastResourceUpdate?.snapshot?.value.title).toBe('Self-mutation');
    await waitForUpdateCount(a.client, 1);
    expect(a.client.lastResourceUpdate?.snapshot?.meta.validFrom, 'the writer must apply its own commit').toBe(committed.validFrom);

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  it('multiple subscribers receive same fanout', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    // Spin up a third client (also admin, distinct browser → distinct client address)
    const c = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');

    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId, 'Initial');

    using _b = b.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(b.client, 1);
    using _c = c.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(c.client, 1);

    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: version, value: { title: 'Broadcast' } },
    });
    await waitForSuccess(a.client);

    await waitForUpdateCount(b.client, 2);
    await waitForUpdateCount(c.client, 2);

    expect(b.client.lastResourceUpdate?.snapshot?.value.title).toBe('Broadcast');
    expect(c.client.lastResourceUpdate?.snapshot?.value.title).toBe('Broadcast');

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
    c.client[Symbol.dispose]();
  });

  it('subscribers to other resources unaffected', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const r1 = crypto.randomUUID();
    const r2 = crypto.randomUUID();
    const eTag2 = await createResource(a.client, star, r2, 'R2 initial');
    const eTag1 = await createResource(a.client, star, r1, 'R1 initial');

    // b subscribes to r1 only
    using _b = b.client.resources.subscribe('TestResource', r1);
    await waitForUpdateCount(b.client, 1);
    const countAfterSub = b.client.resourceUpdateCount;

    // a mutates r2 (not r1), then r1, whose change is the barrier.
    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [r2]: { op: 'update', ifUnchangedSince: eTag2, value: { title: 'R2 updated' } },
    });
    await waitForSuccess(a.client);
    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [r1]: { op: 'update', ifUnchangedSince: eTag1, value: { title: 'R1 updated' } },
    });
    await waitForSuccess(a.client);
    await vi.waitFor(() => expect(b.client.lastResourceUpdate?.snapshot?.value.title).toBe('R1 updated'));
    expect(b.client.resourceUpdateCount, 'b must apply r1\'s change alone').toBe(countAfterSub + 1);

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  it('delete fans out snapshot with meta.deleted=true (not null)', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId, 'About to be deleted');

    using _b = b.client.resources.subscribe('TestResource', resourceId);
    await waitForUpdateCount(b.client, 1);

    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'delete', ifUnchangedSince: version },
    });
    await waitForSuccess(a.client);

    await waitForUpdateCount(b.client, 2);
    const snap = b.client.lastResourceUpdate!.snapshot as Snapshot;
    expect(snap).not.toBeNull();
    expect(snap.meta.deleted).toBe(true);
    // Value carries through from the pre-delete snapshot per snapshots.ts
    // semantics (soft delete preserves the last value).
    expect(snap.value.title).toBe('About to be deleted');

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  it('ontology version install clears every resource row', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    await createResource(a.client, star, resourceId, 'v1 resource');

    // b subscribes under v1
    b.client.callStarSubscribe(star, ONTOLOGY_VERSION, 'TestResource', resourceId);
    await waitForUpdateCount(b.client, 1);

    // Inspect: 1 row
    a.client.callStarInspectSubscribers(star);
    const before = await waitForSuccess(a.client) as SubscriberRow[];
    expect(before).toHaveLength(1);

    // Register v2 on Galaxy
    const galaxyName = star.split('.').slice(0, 2).join('.');
    a.client.callStarInstallOntology(star, {
      version: 'v2',
      types: TEST_TYPES,
    });
    await waitForResult(a.client);

    // A v2 read after the v2 install: the install replaced v1, so the plane's drain
    // (`Subscriptions.clear`) has already run.
    a.client.callStarRead(star, 'v2', resourceId);
    await waitForResult(a.client);

    // Inspect: 0 rows after install
    a.client.callStarInspectSubscribers(star);
    const after = await waitForSuccess(a.client) as SubscriberRow[];
    expect(after).toHaveLength(0);

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });
});
