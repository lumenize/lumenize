/**
 * An install that replaces a version closes the connection of each tab that held a row, and the
 * tab's restore on its next connection is refused stale, naming the new version, so the app's
 * `onShouldRefreshUI` is called. A tab holding N resources is called once, not once per row: its
 * restore names every resource in one catch-up.
 *
 * Also checked: the `OntologyStaleInfo` handed to `onShouldRefreshUI` carries the page's own pinned
 * version and the Star's new one, and the rows the install dropped stay gone, since the restore was
 * refused.
 *
 * In-lane beside `dev-star-follows-the-build`, which drives the same reload through real pages,
 * because this one counts the rows the tab held at the Star, which no page can read.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { BuildStaleInfo, OntologyStaleInfo, TransactionResult, SubscriberRow } from '@lumenize/resources';
import { adminClientAt, createInvitedClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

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
  ontologyVersion: string,
): Promise<string> {
  client.callStarTransaction(star, ontologyVersion, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Initial' } },
  });
  const result = await waitForSuccess(client) as TransactionResult;
  if (!result.ok) throw new Error('Expected create ok');
  return result.validFrom;
}

describe('an install that replaces a version closes the page\'s connection', () => {

  it('client subscribed to N resources receives one onShouldRefreshUI on version install', async () => {
    const star = uniqueStar();
    const galaxyName = star.split('.').slice(0, 2).join('.');
    const refreshHookSpy = vi.fn<(info: OntologyStaleInfo | BuildStaleInfo) => void>();

    // Build a v1-pinned client with the refresh hook registered. The hook is
    // the user-facing signal that the restore was refused stale.
    const browser = new Browser();
    const a = await adminClientAt(
      NebulaClientTest, browser, star, star, 'admin@example.com',
      'v1',
      { onShouldRefreshUI: refreshHookSpy },
    );
    // A second Client installs and inspects. It holds no subscription, so no install closes its
    // connection: the lane's grace period is shorter than a reconnect, so an answer to the page
    // whose connection the install closes would be lost.
    const installer = (await createInvitedClient(NebulaClientTest, browser, star, star, 'admin@example.com', 'v1')).client;

    // Install v1 on the Star. A first install drains nothing and closes no connection (the plane's
    // install drains only when it replaces a version).
    a.client.callStarInstallOntology(star, { version: 'v1', types: TEST_TYPES });
    await waitForResult(a.client);

    // Create 3 resources at v1 (this also lazily installs v1 on Star).
    const resourceIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    for (const rid of resourceIds) {
      await createResource(a.client, star, rid, 'v1');
    }

    // Subscribe via the public API so #subscriptionRegistry is populated and
    // the Star gets a resource row per (rt, rid).
    for (const rid of resourceIds) {
      await a.client.resources.subscribe('TestResource', rid).snapshot;
    }

    // Verify 3 rows exist on Star — proves we have N>1 rows mapping to the
    // same `clientAddress`, the case grouping needs to dedupe.
    a.client.callStarInspectSubscribers(star);
    const rowsBefore = await waitForSuccess(a.client) as SubscriberRow[];
    expect(rowsBefore).toHaveLength(3);

    // Setup may have fired the spy at most zero times (no version bump yet
    // — v1 was the first install). Reset to a known-clean baseline before
    // triggering the v2 install.
    refreshHookSpy.mockReset();

    installer.callStarInstallOntology(star, { version: 'v2', types: TEST_TYPES });
    await waitForResult(installer);

    // The v2 install above replaced v1, so the drain and the close have run; a v2 read
    // (per-call override) is now served.
    await installer.resources.read('TestResource', resourceIds[0], { ontologyVersion: 'v2' });

    // The close reaches the tab, which reconnects and restores. A Star asks its source about a
    // version it does not run, so the restore is answered `checking` until its retries run out,
    // which is the stale signal. Reconnecting waits up to a second, and the restore up to two more.
    // MUTATION: skip the close in the install, and the hook is never called.
    await vi.waitFor(() => { expect(refreshHookSpy).toHaveBeenCalled(); }, { timeout: 10_000 });

    // Exactly one call, not three (one per row).
    expect(refreshHookSpy).toHaveBeenCalledTimes(1);

    // Version substitution invariant: clientVersion is the pinned 'v1',
    // currentVersion is the newly-installed 'v2'.
    expect(refreshHookSpy).toHaveBeenCalledWith({
      reason: 'ontology-stale',
      clientVersion: 'v1',
      currentVersion: 'v2',
    });

    // The resource rows are gone: the restore that would write them again was refused.
    installer.callStarInspectSubscribers(star);
    const rowsAfter = await waitForSuccess(installer) as SubscriberRow[];
    expect(rowsAfter).toHaveLength(0);
  });

});
