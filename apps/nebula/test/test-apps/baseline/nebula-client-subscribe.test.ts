/**
 * NebulaClient.resources.subscribe — server-side subscribe + fanout write-through.
 *
 * Tests the foundational client-side surface:
 *   - `client.resources.subscribe(rt, rid)` returns a `using`-compatible
 *     {@link ResourceSubscription} handle whose `.snapshot` resolves on the first
 *     `handleResourceUpdate` for `(rt, rid)` (v3 reshape — was a bare Promise)
 *   - per-`(rt, rid)` handle refcount: `[Symbol.dispose]()` / standalone
 *     `unsubscribe()` release the server subscription only on the LAST handle
 *   - Coalescing: concurrent subscribe(rt, rid) calls share a single first-snapshot settlement
 *
 * Fanout is exercised here too — that's how we observe the write-through after
 * a non-self mutation.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { TransactionResult } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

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
): Promise<string> {
  client.callStarTransaction(star, ONTOLOGY_VERSION, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title } },
  });
  const result = await waitForSuccess(client) as TransactionResult;
  if (!result.ok) throw new Error('Expected create ok');
  return result.validFrom;
}

describe('nebula-client.resources.subscribe (5.3.3a)', () => {

  it('subscribe() resolves with the initial snapshot', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    const version = await createResource(a.client, star, resourceId, 'Initial value');

    const snap = await a.client.resources.subscribe('TestResource', resourceId).snapshot;
    expect(snap).not.toBeNull();
    expect(snap!.value.title).toBe('Initial value');
    expect(snap!.meta.validFrom).toBe(version);
    expect(snap!.meta.typeName).toBe('TestResource');

    a.client[Symbol.dispose]();
  });

  // A subscribe to an id nothing holds yet resolves `null`, as `read` does, and stays alive, so the
  // create that makes the id sends the tab its moment, and the batch that starts brings it.
  // MUTATION: refuse an absent id at the host again → the snapshot rejects.
  it('subscribe() to an id nothing holds resolves null, and hears the create', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();

    const sub = a.client.resources.subscribe('TestResource', resourceId);
    await expect(sub.snapshot).resolves.toBeNull();

    const seen = a.client.pushes.length;
    const version = await createResource(b.client, star, resourceId, 'Made after');
    await vi.waitFor(() => expect(a.client._heldForTest(resourceId)?.meta.validFrom).toBe(version));
    expect(a.client.pushes.slice(seen)).toEqual([{ moment: version }]);

    sub[Symbol.dispose]();
    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  it('coalesces concurrent subscribe() calls to the same (rt, rid)', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    await createResource(a.client, star, resourceId, 'Coalesced');

    const p1 = a.client.resources.subscribe('TestResource', resourceId);
    const p2 = a.client.resources.subscribe('TestResource', resourceId);
    const p3 = a.client.resources.subscribe('TestResource', resourceId);

    const [s1, s2, s3] = await Promise.all([p1.snapshot, p2.snapshot, p3.snapshot]);
    expect(s1!.value.title).toBe('Coalesced');
    expect(s2!.value.title).toBe('Coalesced');
    expect(s3!.value.title).toBe('Coalesced');
    // All three resolved with the same snapshot (deep-equal check)
    expect(s1!.meta.validFrom).toBe(s2!.meta.validFrom);
    expect(s2!.meta.validFrom).toBe(s3!.meta.validFrom);

    a.client[Symbol.dispose]();
  });

  it('subscribe() Promise rejects when ontology version is stale at construction', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    await createResource(a.client, star, resourceId, 'Stale-test');

    // Register v2 on Galaxy
    const galaxyName = star.split('.').slice(0, 2).join('.');
    a.client.callStarInstallOntology(star, {
      version: 'v2',
      types: TEST_TYPES,
    });
    await waitForResult(a.client);

    // Make Star learn v2 by issuing a v2 read
    a.client.callStarRead(star, 'v2', resourceId);
    await waitForResult(a.client);

    // Subscribe with the v1-pinned client — Star will detect mismatch
    await expect(
      a.client.resources.subscribe('TestResource', resourceId).snapshot,
    ).rejects.toThrow(/Ontology version mismatch/);

    a.client[Symbol.dispose]();
  });

  // ── v3: Disposable subscription handle + per-(rt, rid) handle refcount ──────

  it('disposing the handle unsubscribes (server row dropped)', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    await createResource(a.client, star, resourceId, 'dispose-test');

    const sub = a.client.resources.subscribe('TestResource', resourceId);
    expect((await sub.snapshot)!.value.title).toBe('dispose-test');

    a.client.callStarInspectSubscribers(star);
    expect(await waitForSuccess(a.client)).toHaveLength(1);

    sub[Symbol.dispose](); // equivalent to leaving a `using` scope
    await vi.waitFor(async () => {
      a.client.callStarInspectSubscribers(star);
      expect(await waitForSuccess(a.client)).toHaveLength(0);
    });

    a.client[Symbol.dispose]();
  });

  it('standalone unsubscribe() is equivalent to disposing the handle', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    await createResource(a.client, star, resourceId, 'standalone');

    await a.client.resources.subscribe('TestResource', resourceId).snapshot;
    a.client.callStarInspectSubscribers(star);
    expect(await waitForSuccess(a.client)).toHaveLength(1);

    a.client.resources.unsubscribe('TestResource', resourceId);
    await vi.waitFor(async () => {
      a.client.callStarInspectSubscribers(star);
      expect(await waitForSuccess(a.client)).toHaveLength(0);
    });

    a.client[Symbol.dispose]();
  });

  it('two handles for the same (rt, rid): first dispose keeps the subscription; second releases it', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);
    const resourceId = crypto.randomUUID();
    await createResource(a.client, star, resourceId, 'shared');

    const sub1 = a.client.resources.subscribe('TestResource', resourceId);
    const sub2 = a.client.resources.subscribe('TestResource', resourceId);
    await Promise.all([sub1.snapshot, sub2.snapshot]);

    a.client.callStarInspectSubscribers(star);
    expect(await waitForSuccess(a.client)).toHaveLength(1); // one row per (resourceId, clientAddress)

    // First dispose: refcount 2→1, NO Star.resources.unsubscribe. The unsubscribe (if a
    // buggy impl issued one) would precede this inspect on the same ordered
    // client→Star channel, so a per-call refcount regression shows 0 here.
    sub1[Symbol.dispose]();
    a.client.callStarInspectSubscribers(star);
    expect(await waitForSuccess(a.client)).toHaveLength(1); // still subscribed

    // Second dispose: refcount 1→0 → Star.resources.unsubscribe.
    sub2[Symbol.dispose]();
    await vi.waitFor(async () => {
      a.client.callStarInspectSubscribers(star);
      expect(await waitForSuccess(a.client)).toHaveLength(0);
    });

    a.client[Symbol.dispose]();
  });
});
