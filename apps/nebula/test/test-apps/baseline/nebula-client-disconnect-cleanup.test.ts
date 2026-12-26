/**
 * Drop-on-failed-fanout subscriber cleanup
 *
 * When a client closes its WebSocket and doesn't reconnect within the
 * host node's grace period, that client's resource rows leak. The
 * cleanup mechanism is **reactive**, not proactive: the next time the plane's broadcast
 * (`this.lmz.broadcast`) tries to push to that client, its host node fires back
 * `ClientDisconnectedError`, and the Star's `resourcesResults.onPushResult` — the `onResult`
 * partial `lmz.broadcast` completes per target — deletes every row of that client's address at the
 * Star's fire-back door.
 *
 * For "quiet" resources that nobody mutates after the disconnect, the row
 * stays until the next install of a new ontology version or wipe removes every
 * tab's rows. Acceptable cost — storage is trivial and the leak is bounded.
 *
 * Test config: `LUMENIZE_MESH_GRACE_PERIOD_MS=100` in the baseline miniflare
 * bindings (see vitest.config.js) so the grace period elapses fast enough
 * to keep tests under a second.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { TransactionResult, SubscriberRow } from '@lumenize/resources';
import { adminClientAt, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

async function waitForResult(client: NebulaClientTest) {
  await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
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
): Promise<string> {
  client.callStarTransaction(star, ONTOLOGY_VERSION, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Initial' } },
  });
  const result = await waitForSuccess(client) as TransactionResult;
  if (!result.ok) throw new Error('Expected create ok');
  return result.validFrom;
}

describe('drop-on-failed-fanout subscriber cleanup (5.3.5)', () => {

  it('disconnected subscriber row is dropped on next fanout attempt', async () => {
    const star = uniqueStar();

    // Client A and client B both connected, both subscribed to the same resource.
    const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const galaxyName = star.split('.').slice(0, 2).join('.');
    a.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await waitForResult(a.client);

    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId);

    const b = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');

    // Both subscribe via the public API so registries are populated and Star
    // has both resource rows in Subscriptions.
    await a.client.resources.subscribe('TestResource', resourceId).snapshot;
    await b.client.resources.subscribe('TestResource', resourceId).snapshot;

    // Sanity: 2 resource rows in Subscriptions (one per client address, same resourceId).
    a.client.callStarInspectSubscribers(star);
    const rowsBefore = await waitForSuccess(a.client) as SubscriberRow[];
    expect(rowsBefore).toHaveLength(2);
    const aAddress = addressOfClient(a.client);

    // Disconnect b. b's WebSocket closes; b's host node starts its grace period,
    // 100 ms here (per vitest.config.js LUMENIZE_MESH_GRACE_PERIOD_MS).
    b.client.disconnect();

    // Wait past the grace period so b's host node holds it fully "disconnected"
    // (no active WS, no pending alarm). Generous margin to absorb any
    // miniflare-induced latency.
    await new Promise((r) => setTimeout(r, 500));

    // a triggers a mutation. The plane's broadcast fans out via lmz.broadcast; one of
    // its targets is b (disconnected). b's host node fires back
    // ClientDisconnectedError → resourcesResults.onPushResult deletes b's rows.
    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: version, value: { title: 'Updated by a' } },
    });
    await waitForSuccess(a.client);

    // Wait for the fanout-delivery handler to settle the cleanup.
    await vi.waitFor(async () => {
      a.client.callStarInspectSubscribers(star);
      const rows = await waitForSuccess(a.client) as SubscriberRow[];
      expect(rows).toHaveLength(1);
      // Exactly A's row survives: the reaper deleted the address the failed push went to.
      expect(rows[0].clientAddress).toBe(aAddress);
    });
  });

  it('successful fanout does NOT trigger cleanup (success path is a no-op)', async () => {
    const star = uniqueStar();

    const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const galaxyName = star.split('.').slice(0, 2).join('.');
    a.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await waitForResult(a.client);

    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId);

    const b = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    await a.client.resources.subscribe('TestResource', resourceId).snapshot;
    await b.client.resources.subscribe('TestResource', resourceId).snapshot;

    // b stays connected. a mutates. Star fans out to b successfully.
    a.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: version, value: { title: 'Updated' } },
    });
    await waitForSuccess(a.client);

    // Wait for b's resourceUpdateCount to bump (proof the fanout landed).
    await vi.waitFor(() => {
      expect(b.client.resourceUpdateCount).toBeGreaterThanOrEqual(2);
    });

    // Both rows should still be present — the success path of
    // onPushResult must not delete rows.
    a.client.callStarInspectSubscribers(star);
    const rowsAfter = await waitForSuccess(a.client) as SubscriberRow[];
    expect(rowsAfter).toHaveLength(2);
  });

});
