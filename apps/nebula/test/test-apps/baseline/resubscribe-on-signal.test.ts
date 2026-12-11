/**
 * `NebulaClient` re-subscribes on the two signals that something was lost, and on nothing else.
 *
 * In-lane rather than `/live` for the reasons each limb gives: no product path demotes an admin
 * yet, and the rotation half needs a token to lapse, which `vi.setSystemTime` does for the Worker
 * and every Durable Object at once. The live limbs that need no such step are in
 * `resubscribe-when-lost`.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { REGISTRY_INSTANCE_NAME } from '@lumenize/mesh/auth';
import { ROOT_NODE_ID, canonicalQueryHash, ORG_TREE_QUERY } from '@lumenize/resources';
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

/** The Star's resource subscriber rows: the server-internal state a re-subscribe rewrites. */
async function resourceRows(star: string): Promise<Array<{ clientAddress: string; dominion: number; subscribedAt: string }>> {
  return (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec(`SELECT clientAddress, dominionOverHostAtSubscribe AS dominion, subscribedAt
      FROM Subscriptions WHERE kind = 'resource'`).toArray());
}

describe('NebulaClient re-subscribes when something was lost', () => {
  // In-lane because no product path demotes an admin yet.
  it('a new token whose scopeAdmin drops under the same sub re-subscribes, on the socket that token opens', async () => {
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
    expect((await resourceRows(star)).map((r) => r.dominion)).toEqual([1]);

    const claims = a.claims!;
    await (env as any).AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME).setIdentityAdmin(claims.sub, false, claims);

    // The token lapses, so the next call rotates the socket on a freshly minted one.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(Date.now() + 20 * 60_000);
      // The org tree, which every member may read (ADR-008): a read of the resource now needs a
      // grant, and the demoted admin holds none. So the re-subscribe is refused: the host removes
      // the row, and the handle ends with the Error naming the node (ADR-026).
      await a.lmz.callAsync('STAR', star, (a.ctn() as any).resources.orgTree().getState());
      // MUTATION: skip the scopeAdmin comparison, and nothing is sent again: the row keeps the
      // admin verdict and the handle stays alive.
      await vi.waitFor(async () => {
        expect((await resourceRows(star)).map((r) => r.dominion)).toEqual([]);
        expect([sub.readError?.name, (sub.readError as { nodeId?: string } | undefined)?.nodeId]).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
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
  // a connect this quick lands inside the grace period, so the host node reports nothing lost.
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
    const told: boolean[] = [];
    class Dropping extends Base {
      override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        if (dropNextCall && typeof data === 'string' && JSON.parse(data).type === 'call') { dropNextCall = false; return; }
        super.send(data);
      }
      override dispatchEvent(event: Event): boolean {
        if (event.type === 'message') {
          try {
            const frame = JSON.parse(String((event as MessageEvent).data));
            if (frame.type === 'connection_status') told.push(frame.subscriptionRequired);
          } catch { /* a heartbeat pong is not JSON */ }
        }
        return super.dispatchEvent(event);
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
    // Fixture guard: the host node reported nothing lost, so no full restore sent the snapshot.
    expect(told.at(-1)).toBe(false);
    a[Symbol.dispose]();
    b[Symbol.dispose]();
  }, 60_000);

  // The tree is one of a tab's queries, so it comes back as they do: a catch-up from its moment.
  it('the tree a tab holds is caught up when the host node reports a loss, and not on a token rotation', async () => {
    const star = uniqueStar();
    const { client } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
    await vi.waitFor(() => expect(client.callCompleted).toBe(true));
    await client.holdTree();
    const answered: Array<Record<string, unknown>> = [];
    setDebugSink((e) => {
      if (e.message === 'catch-up answered' && String(e.data?.clientAddress).endsWith(`/${client.lmz.instanceName}`)) answered.push(e.data!.queries as Record<string, unknown>);
    });
    try {
      const forTree = () => answered.filter((queries) => Object.hasOwn(queries, canonicalQueryHash(ORG_TREE_QUERY))).length;

      // This project's grace period is 100 ms, so a reconnect after the 1 s backoff is told
      // `subscriptionRequired: true`. MUTATION: leave the queries out of the walk, and no catch-up goes.
      await closeFromHost(client, 4000);
      await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'));
      await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10_000 });
      await vi.waitFor(() => expect(forTree()).toBe(1));

      // A rotation opens a new socket that supersedes the old one, and is told `false`.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.setSystemTime(Date.now() + 20 * 60_000);
        await client.lmz.callAsync('STAR', star, (client.ctn() as any).resources.orgTree().getState());
        // A second round trip on the new socket, so a catch-up the rotation sent has answered.
        await client.lmz.callAsync('STAR', star, (client.ctn() as any).resources.orgTree().getState());
      } finally {
        vi.useRealTimers();
      }
      // MUTATION: restore the blanket re-subscribe on reconnect, and the rotation brings a second.
      expect(forTree()).toBe(1);
    } finally {
      clearDebugSink();
    }
    client[Symbol.dispose]();
  }, 60_000);
});
