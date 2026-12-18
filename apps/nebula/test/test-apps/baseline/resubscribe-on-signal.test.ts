/**
 * Every new connection a `NebulaClient` opens sends a batch naming what the tab holds, and the
 * batch carries that connection's claims to each row.
 *
 * In-lane rather than `/live` for the reasons each case gives: no product path demotes an admin
 * yet, and the rotation half needs a token to lapse, which `vi.setSystemTime` does for the Worker
 * and every Durable Object at once. The live limbs that need no such step are in
 * `resubscribe-when-lost`.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { REGISTRY_INSTANCE_NAME } from '@lumenize/mesh/auth';
import { ORG_TREE_QUERY, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import type { TransactionResult } from '@lumenize/resources';
import { adminClientAt, pageOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

/** Close a client's socket from inside its host node, as the network would. */
async function closeFromHost(client: NebulaClientTest, code: number): Promise<void> {
  const [binding, scope] = addressOfClient(client).split('/');
  const host = (env as any)[binding].getByName(scope);
  await (runInDurableObject as any)(host, (_instance: unknown, ctx: DurableObjectState) => {
    for (const ws of ctx.getWebSockets(`${scope}/${client.lmz.instanceName}`)) ws.close(code, 'closed by the test');
  });
}

/** The Star's resource subscriber rows: the server-internal state a batch writes again. */
async function resourceRows(star: string): Promise<Array<{ clientAddress: string; dominion: number }>> {
  return (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec(`SELECT clientAddress, dominionOverHostAtSubscribe AS dominion
      FROM Subscriptions WHERE kind = 'resource'`).toArray());
}

/** The Star's query rows for one client: each query's hash and the admin verdict it holds. */
async function queryVerdicts(star: string, client: NebulaClientTest): Promise<Record<string, number>> {
  return (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, ctx: DurableObjectState) =>
    Object.fromEntries(ctx.storage.sql.exec(`SELECT topic, dominionOverHostAtSubscribe AS dominion
      FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, addressOfClient(client)).toArray()
      .map((r) => [r.topic, r.dominion])));
}

describe('every new connection sends a batch naming what the tab holds', () => {
  // In-lane because no product path demotes an admin yet. The tree is the list, since every
  // member reads it (ADR-008), so its row stays and carries the new verdict, which the agent's
  // reply stream reads.
  it('a new token whose scopeAdmin drops under the same sub reaches each row through the batch its socket sends: the tree\'s row holds the new verdict, and a resource no longer read ends', async () => {
    const star = uniqueStar();
    const { client: a } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    a.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    const resourceId = crypto.randomUUID();
    a.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'x' } },
    });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    expect((a.lastResult as TransactionResult).ok).toBe(true);
    const sub = a.resources.subscribe('TestResource', resourceId);
    await sub.snapshot;
    await a.holdTree();
    const treeHash = storedHashOf('current', ORG_TREE_QUERY);
    expect((await resourceRows(star)).map((r) => r.dominion)).toEqual([1]);
    expect(await queryVerdicts(star, a)).toEqual({ [treeHash]: 1 });

    const claims = a.claims!;
    await (env as any).AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME).setIdentityAdmin(claims.sub, false, claims);

    // The token lapses, so the next call rotates the socket on a freshly minted one.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(Date.now() + 20 * 60_000);
      // The org tree, which every member may read (ADR-008): a read of the resource now needs a
      // grant, and the demoted admin holds none. So the batch the new socket sends denies it: the
      // host removes the row, and the handle ends with the Error naming the node (ADR-026).
      await a.lmz.callAsync('STAR', star, (a.ctn() as any).resources.orgTree().getState());
      // MUTATION: skip the batch's comparison of the verdict, and the tree's row keeps 1.
      await vi.waitFor(async () => {
        expect((await resourceRows(star)).map((r) => r.dominion)).toEqual([]);
        expect([sub.readError?.name, (sub.readError as { nodeId?: string } | undefined)?.nodeId]).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
        expect(await queryVerdicts(star, a)).toEqual({ [treeHash]: 0 });
      }, { timeout: 10_000 });
    } finally {
      vi.useRealTimers();
    }
    a[Symbol.dispose]();
  }, 60_000);

  // The re-send matters on a reconnect told nothing was lost, which in this project's 100 ms grace
  // period only a supersede gets: a token rotation's new socket replaces the old one.
  it('a subscribe whose frame was lost is sent again on a reconnect told nothing was lost', async () => {
    const star = uniqueStar();
    const { client: a } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    a.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    const resourceId = crypto.randomUUID();
    a.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'kept' } },
    });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));

    // A tab whose socket can lose the next call frame it sends.
    const browser = new Browser();
    const Base = browser.context(pageOf(star)).WebSocket;
    let dropNextCall = false;
    class Dropping extends Base {
      override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        if (dropNextCall && typeof data === 'string' && JSON.parse(data).type === 'call') { dropNextCall = false; return; }
        super.send(data);
      }
    }
    const { client: b } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com', ONTOLOGY_VERSION,
      { WebSocket: Dropping as unknown as typeof WebSocket });
    dropNextCall = true;
    const subscription = b.resources.subscribe('TestResource', resourceId);
    await vi.waitFor(() => expect(dropNextCall).toBe(false)); // the subscribe's frame was lost

    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(Date.now() + 20 * 60_000);
      await b.lmz.callAsync('STAR', star, (b.ctn() as any).resources.orgTree().getState());
      // MUTATION: drop the pending re-send, and the snapshot never arrives.
      const snapshot = await Promise.race([
        subscription.snapshot,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
      ]);
      expect(snapshot?.value).toEqual({ title: 'kept' });
    } finally {
      vi.useRealTimers();
    }
    a[Symbol.dispose]();
    b[Symbol.dispose]();
  }, 60_000);

  // An explicit `disconnect()` and `connect()` is not a `reconnecting → connected` transition, and
  // a connect this quick lands inside the grace period, so only the new connection's batch sends it.
  it('a subscribe whose frame was lost is sent again when a disconnected client connects again', async () => {
    const star = uniqueStar();
    const { client: a } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    a.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    const resourceId = crypto.randomUUID();
    a.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'again' } },
    });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));

    const browser = new Browser();
    const Base = browser.context(pageOf(star)).WebSocket;
    let dropNextCall = false;
    class Dropping extends Base {
      override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        if (dropNextCall && typeof data === 'string' && JSON.parse(data).type === 'call') { dropNextCall = false; return; }
        super.send(data);
      }
    }
    const { client: b } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com', ONTOLOGY_VERSION,
      { WebSocket: Dropping as unknown as typeof WebSocket });
    dropNextCall = true;
    const subscription = b.resources.subscribe('TestResource', resourceId);
    await vi.waitFor(() => expect(dropNextCall).toBe(false)); // the subscribe's frame was lost

    b.disconnect();
    b.connect();
    // MUTATION: run the restore only on `reconnecting → connected`, and the snapshot never arrives.
    const snapshot = await Promise.race([
      subscription.snapshot,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
    ]);
    expect(snapshot?.value).toEqual({ title: 'again' });
    a[Symbol.dispose]();
    b[Symbol.dispose]();
  }, 60_000);

  // The list is kept across a `disconnect()` and a `connect()`, so the connect's batch names what
  // the tab held, from the moment it held, and brings the change made meanwhile.
  // MUTATIONS: clear the list on `disconnect()`, or send no batch on a new connection, and the
  // change never arrives.
  it('a connect() after a disconnect() sends a batch that brings what changed while the tab was disconnected', async () => {
    const star = uniqueStar();
    const { client: a } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    a.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    const resourceId = crypto.randomUUID();
    a.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'before' } },
    });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    const created = a.lastResult as TransactionResult & { ok: true };

    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    using held = b.resources.subscribe('TestResource', resourceId);
    expect((await held.snapshot)?.value).toEqual({ title: 'before' });
    b.disconnect();
    a.callStarTransaction(star, ONTOLOGY_VERSION, {
      [resourceId]: { op: 'update', ifUnchangedSince: created.validFrom, value: { title: 'meanwhile' } },
    });
    await vi.waitFor(() => expect(a.callCompleted).toBe(true));
    expect((a.lastResult as TransactionResult).ok).toBe(true);
    // The host gives b up once the Gateway's wait for it passes, and drops b's row. The message the
    // write sent is then gone, so only the batch b's connect() sends can bring the change.
    await vi.waitFor(async () => expect((await resourceRows(star)).filter((r) => r.clientAddress === addressOfClient(b))).toEqual([]));
    b.connect();
    await vi.waitFor(() => expect(b._heldForTest(resourceId)?.value).toEqual({ title: 'meanwhile' }), { timeout: 10_000 });
    a[Symbol.dispose]();
    b[Symbol.dispose]();
  }, 60_000);

  // The tree is one of a tab's queries, so it comes back as they do: in the batch each new
  // connection sends, from the tab's moment.
  it('the tree a tab holds comes back in the batch each new connection sends, and a token rotation\'s batch reads none of it again', async () => {
    const star = uniqueStar();
    const { client } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    await client.holdTree();
    const answered: Array<{ answer: unknown; rowsWritten: unknown }> = [];
    const treeHash = storedHashOf('current', ORG_TREE_QUERY);
    setDebugSink((e) => {
      const queries = e.data?.subscriptions as Record<string, unknown> | undefined;
      if (e.message === 'sync answered' && e.data?.clientAddress === addressOfClient(client) && queries && Object.hasOwn(queries, treeHash)) {
        answered.push({ answer: queries[treeHash], rowsWritten: e.data?.rowsWritten });
      }
    });
    try {
      // A close from the host, and the reconnect's batch names the tree. MUTATION: leave the
      // queries a tab already holds out of the list a batch names, and no batch names it.
      await closeFromHost(client, 4000);
      await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'));
      await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10_000 });
      await vi.waitFor(() => expect(answered).toHaveLength(1));
      expect(answered[0]!.answer).toBe('patched');

      // A rotation opens a new socket that supersedes the old one, and that connection sends a
      // batch too, which patches the tree and writes no row, since the host still holds it.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.setSystemTime(Date.now() + 20 * 60_000);
        await client.lmz.callAsync('STAR', star, (client.ctn() as any).resources.orgTree().getState());
      } finally {
        vi.useRealTimers();
      }
      // A rotation passes through `reconnecting` as a close does, so only MeshClient tells them
      // apart. MUTATION: report no new connection for a rotation's socket, and it sends none.
      await vi.waitFor(() => expect(answered).toHaveLength(2));
      expect(answered[1]).toEqual({ answer: 'patched', rowsWritten: 0 });
    } finally {
      clearDebugSink();
    }
    client[Symbol.dispose]();
  }, 60_000);
});
