/**
 * The tree reaches a tab as the query of its nodes, on a real Star.
 *
 * A tab holds the tree as one live query of `_OrgNode`, a `query` row like any list's. A node's
 * write goes to every tab holding it, the writer's included, since `client.orgTree.*` writes
 * nothing locally and the push is the only way the writer's own tree changes. The plane's own
 * cases are in `packages/resources/test/tree-change.test.ts`.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ABOUT_NODE_ID, ROOT_NODE_ID } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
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

async function twoAdminClients(star: string) {
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  const galaxyName = star.split('.').slice(0, 2).join('.');
  a.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
  await waitForResult(a.client);
  const b = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  return { a, b, galaxyName };
}

describe('the tree is held as the query of its nodes', () => {
  // MUTATION: leave the writer's tab out of a node's push, as a resource write leaves its writer's
  // out, and the tab that made the node never holds it.
  it('a tab holding the tree has a query row and the root, and a node made by one tab reaches both, the writer\'s included', async () => {
    const star = uniqueStar();
    const { a, b } = await twoAdminClients(star);
    await a.client.holdTree();
    await b.client.holdTree();
    expect(Object.keys(a.client.tree!).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID].sort());
    a.client.callStarInspectTreeSubscribers(star);
    expect(await waitForSuccess(a.client)).toHaveLength(2);

    const [seenA, seenB] = [a.client.treeUpdateCount, b.client.treeUpdateCount];
    const nodeId = crypto.randomUUID();
    await a.client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'team', 'Team');
    await vi.waitFor(() => expect(a.client.tree![nodeId]?.value.slug).toBe('team'));
    await vi.waitFor(() => expect(b.client.tree![nodeId]?.value.slug).toBe('team'));
    expect([a.client.treeUpdateCount, b.client.treeUpdateCount]).toEqual([seenA + 1, seenB + 1]);
    expect(a.client.tree![nodeId]!.value.parents).toEqual([ROOT_NODE_ID]);

    a.client[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  // ── P8b: client.orgTree.* mutators (resilient 4-arg call, reject-on-failure) ──

  it('client.orgTree mutators resolve on success and reject on failure', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);

    const nodeId = crypto.randomUUID();

    await a.client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, 'team', 'Team');
    expect(typeof nodeId).toBe('string'); // client-supplied UUID, echoed back
    expect(nodeId).not.toBe(ROOT_NODE_ID);

    await a.client.orgTree.relabelNode(nodeId, 'Renamed Team'); // resolves (void)
    await a.client.orgTree.setPermission(nodeId, crypto.randomUUID(), 'write'); // resolves

    // Reject-on-failure: deleting a non-existent node → NodeNotFoundError rejects
    // the awaited call (NOT connection-gated, NOT swallowed).
    await expect(a.client.orgTree.deleteNode(crypto.randomUUID())).rejects.toThrow();

    a.client[Symbol.dispose]();
  });

  it('a slow/lost RESULT rejects on callAsync\'s timeout instead of hanging (D4, orgTree path)', async () => {
    const star = uniqueStar();
    const { a } = await twoAdminClients(star);

    // Star.delay(300) responds at ~300ms, but callAsync's 30ms timeout fires first → the Promise
    // REJECTS with a TimeoutError instead of hanging. orgTree.* delegates to this same callAsync
    // default-timeout path, so a lost/slow mutation RESULT rejects rather than spinning to reload.
    // Timer-free client path — no engine-level timer to confound the rejection (m1). Capable-of-failing:
    // gut callAsync's timeout and the call waits for the 300ms RESULT and RESOLVES with 300 (a number),
    // failing both assertions.
    const reason = await a.client.callAsyncStarDelay(star, 300, 30).catch((e) => e);
    expect(reason).toBeInstanceOf(Error);
    expect(reason.name).toBe('TimeoutError');
    // A page decides whether to try again by this alone (ADR-026).
    expect(reason.retryable).toBe(true);

    a.client[Symbol.dispose]();
  });
});
