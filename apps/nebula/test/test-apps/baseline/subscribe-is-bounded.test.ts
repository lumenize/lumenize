/**
 * A push refused at the client's own door must be visible on the client that refused it.
 *
 * `handlePush` is what applies every update after a subscribe's first answer, which arrives as
 * the subscribe call's own result. The failure that produced this file was an override without
 * `@mesh()`: the decorator records itself on the function VALUE, so a subclass method shadowing a
 * decorated one carries none of it, the entry rule refuses the push, and the refusal goes onto the
 * wire and nowhere else. The subscription then silently stops updating. The log that names the
 * cause rather than the symptom is asserted here.
 *
 * ⚠️ The undecorated override below is the defect, written deliberately. `NebulaClientTest`'s own
 * `@mesh() override handlePush` is the positive control and is what every other subscribe test
 * rides, so the two differ by the decorator and nothing else.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { PushMessage, TransactionResult } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

/** Comfortably past a healthy local push, short enough to wait for in-lane. */
const SHORT_TIMEOUT_MS = 1500;

/**
 * The defect, on purpose: an override with NO `@mesh()`. Its parent's override IS decorated, so
 * the entry rule finds a `@mesh()` method one level up and refuses this one by name.
 */
class UndecoratedOverrideClient extends NebulaClientTest {
  override handlePush(message: PushMessage): void {
    super.handlePush(message);
  }
}

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

async function waitForResult(client: NebulaClientTest) {
  await vi.waitFor(() => {
    expect(client.callCompleted).toBe(true);
  });
}

/** Found a star, install the ontology, create one resource — so a healthy subscribe HAS a push to get. */
async function starWithOneResource<T extends NebulaClientTest>(
  ClientClass: new (config: any) => T,
  extraConfig?: Record<string, unknown>,
): Promise<{ client: T; star: string; resourceId: string }> {
  const star = uniqueStar();
  const { client } = await adminClientAt(
    ClientClass, new Browser(), star, star, 'admin@example.com', ONTOLOGY_VERSION, extraConfig as any,
  );

  client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
  await waitForResult(client);

  const resourceId = crypto.randomUUID();
  client.resetResults();
  client.callStarTransaction(star, ONTOLOGY_VERSION, {
    [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Bounded' } },
  });
  await waitForResult(client);
  const result = client.lastResult as TransactionResult;
  if (!result?.ok) throw new Error(`setup: create failed — ${client.lastError ?? 'no error reported'}`);

  return { client, star, resourceId };
}

describe('a subscribe is bounded, and a refused push says so', () => {
  let entries: DebugLogOutput[];

  beforeEach(() => {
    entries = [];
    setDebugSink((e) => entries.push(e));
  });

  afterEach(() => {
    clearDebugSink();
  });

  /** A second tab of the same admin on `star`, which writes what the first is pushed. */
  async function writer(star: string): Promise<NebulaClientTest> {
    return (await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com', ONTOLOGY_VERSION)).client;
  }

  it('POSITIVE CONTROL: a `@mesh()` override applies a later update', async () => {
    // Same drive as the test below, differing only by the decorator on the override. Without this,
    // the refusal below would pass just as well if the setup itself were broken.
    const { client, star, resourceId } = await starWithOneResource(NebulaClientTest);
    const snap = await client.resources.subscribe('TestResource', resourceId).snapshot;
    expect(snap!.value.title).toBe('Bounded');
    const other = await writer(star);
    await other.resources.transaction({ [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: snap!.meta.validFrom, value: { title: 'Updated' } } });
    await vi.waitFor(() => expect((client.lastResourceUpdate?.snapshot?.value as { title?: string })?.title).toBe('Updated'));
    client[Symbol.dispose](); other[Symbol.dispose]();
  });

  it('an override WITHOUT `@mesh()`: a later update is refused at the client\'s door, and the client logs why', async () => {
    const { client, star, resourceId } = await starWithOneResource(UndecoratedOverrideClient, { subscribeTimeoutMs: SHORT_TIMEOUT_MS });
    // The first answer is the subscribe call's own result, so it arrives.
    const snap = await client.resources.subscribe('TestResource', resourceId).snapshot;
    expect(snap!.value.title).toBe('Bounded');
    const other = await writer(star);
    await other.resources.transaction({ [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: snap!.meta.validFrom, value: { title: 'Updated' } } });

    // THE LOG — the only place the CAUSE appears on this node.
    await vi.waitFor(() => expect(entries.filter((e) => e.namespace === 'lmz.mesh.LumenizeClient.#handleIncomingCall')).toHaveLength(1));
    const refusal = entries.find((e) => e.namespace === 'lmz.mesh.LumenizeClient.#handleIncomingCall')!;
    expect(refusal.data?.member).toBe('handlePush');
    expect(refusal.data?.error?.message).toMatch(/overrides a mesh-callable member but is not itself decorated with @mesh\(\)/);
    expect(client.pushes).toEqual([]);
    client[Symbol.dispose](); other[Symbol.dispose]();
  }, 20_000);
});
