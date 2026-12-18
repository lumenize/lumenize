/**
 * What a reconnect restores. Every new connection sends a batch naming what the tab holds, so a
 * row the host dropped comes back, and a row the host kept stays as it was. Two angles:
 *
 *   - **The batch itself**: a test-only `_batchForTest()` hook sends one batch as a new connection
 *     does, so the test can assert what it restores — registry → Star → a fresh row — without
 *     first dropping the socket.
 *
 *   - **A supersede**: a second client with the same `instanceName` and `accessToken` makes the
 *     host node close the first one's socket with 4409. The first reconnects while the second is
 *     still connected, so it supersedes in turn — this project's grace period is 100 ms, so a
 *     supersede is how a reconnect here keeps its record. Its batch leaves the one row as it was,
 *     and the row keeps delivering.
 *
 * The 4408 and grace-expiry paths are driven live by `resubscribe-when-lost`.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { TransactionResult, SubscriberRow } from '@lumenize/resources';
import { adminClientAt, ORIGIN, pageOf } from '../../test-helpers';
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
  title = 'Initial',
): Promise<string> {
  client.callStarTransaction(star, ONTOLOGY_VERSION, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title } },
  });
  const result = await waitForSuccess(client) as TransactionResult;
  if (!result.ok) throw new Error('Expected create ok');
  return result.validFrom;
}

async function setupSubscribedClient(star: string) {
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');

  const galaxyName = star.split('.').slice(0, 2).join('.');
  a.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
  await waitForResult(a.client);

  const resourceId = crypto.randomUUID();
  await createResource(a.client, star, resourceId);

  // Subscribe via the public API so the tab's list holds the resource —
  // that's what a batch names. (The test-initiator `callStarSubscribe`
  // bypasses the list by calling lmz directly.)
  await a.client.resources.subscribe('TestResource', resourceId).snapshot;
  // resourceUpdateCount is incremented inside the NebulaClientTest override
  // of handleResourceUpdate, which fires once on the initial-snapshot push.
  expect(a.client.resourceUpdateCount).toBeGreaterThanOrEqual(1);

  return { a, resourceId };
}

describe('nebula-client reconnect re-subscribe', () => {

  it('_batchForTest writes again the row the host dropped, by its batch', async () => {
    const star = uniqueStar();
    const { a, resourceId } = await setupSubscribedClient(star);

    // Capture the row's pre-resubscribe state.
    a.client.callStarInspectSubscribers(star);
    const rowsBefore = await waitForSuccess(a.client) as SubscriberRow[];
    expect(rowsBefore).toHaveLength(1);
    expect(rowsBefore[0].resourceId).toBe(resourceId);

    // Delete the resource rows — without a batch, the row
    // stays gone and no fanouts would reach a.client.
    a.client.callStarClearSubscribersForTest(star);
    await waitForResult(a.client);

    a.client.callStarInspectSubscribers(star);
    const rowsAfterClear = await waitForSuccess(a.client) as SubscriberRow[];
    expect(rowsAfterClear).toHaveLength(0);

    // Send a batch, as a new connection does. It names the resource with the version the tab
    // holds, and the Star writes the row it no longer has. The resource did not change, so no
    // snapshot comes back: the row is the signal.
    a.client._batchForTest();

    let rowsAfter: SubscriberRow[] = [];
    await vi.waitFor(async () => {
      a.client.callStarInspectSubscribers(star);
      rowsAfter = await waitForSuccess(a.client) as SubscriberRow[];
      expect(rowsAfter).toHaveLength(1);
    });
    expect(rowsAfter[0].resourceId).toBe(resourceId);
  });

  it('a reconnect that supersedes an open socket leaves the one row as it was, and the row keeps delivering', async () => {
    const star = uniqueStar();
    const { a, resourceId } = await setupSubscribedClient(star);
    a.client.callStarInspectSubscribers(star);
    const [rowBefore] = await waitForSuccess(a.client) as SubscriberRow[];

    // Construct a second client with the same instanceName + accessToken.
    // The host node sees an existing socket for this instanceName, closes it with
    // WS_CLOSE_SUPERSEDED (4409). a.client's #handleClose routes that to
    // #scheduleReconnect → state → 'reconnecting' → 1s backoff → reconnect.
    const aInstanceName = a.client.lmz.instanceName;
    const browserB = new Browser();
    const b = new NebulaClientTest({
      baseUrl: pageOf(star), platformOrigin: ORIGIN,
      ontologyVersion: ONTOLOGY_VERSION,
      instanceName: aInstanceName,
      accessToken: a.accessToken,
      fetch: browserB.fetch,
      WebSocket: browserB.WebSocket,
    });

    // a.client should observe the supersede close and enter 'reconnecting'.
    await vi.waitFor(() => { expect(a.client.connectionState).toBe('reconnecting'); });

    // a.client's reconnect timer (1s backoff) fires while b is still connected, so a supersedes b.
    // Then b is disposed, before its own reconnect timer can ping-pong: disconnect() clears it and
    // nulls b's handlers.
    await vi.waitFor(() => { expect(a.client.connectionState).toBe('connected'); });
    b.disconnect();

    // The reconnect's batch names the row the host kept, and leaves it as it was, with no second row.
    a.client.callStarInspectSubscribers(star);
    const rowsAfter = await waitForSuccess(a.client) as SubscriberRow[];
    expect(rowsAfter).toEqual([rowBefore]);

    // The row still delivers: another tab's write reaches this one as a push. (A writer's own tab
    // is excluded from its write's fan-out, so the write comes from a second client.)
    const writer = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const snapshot = await writer.client.resources.read('TestResource', resourceId);
    writer.client.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: snapshot!.meta.validFrom, value: { title: 'After the supersede' } },
    });
    await waitForSuccess(writer.client);
    await vi.waitFor(() => {
      expect(a.client.lastResourceUpdate?.snapshot?.value).toEqual({ title: 'After the supersede' });
    });
    writer.client[Symbol.dispose]();
  });
});
