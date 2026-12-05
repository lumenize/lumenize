/**
 * A Client's calls made before its connection is accepted reach the mesh node hosting its page.
 *
 * A Client learns which binding hosts it from its connection, so a call made sooner has to wait for
 * the accept. Each test here builds a client by hand and calls it in the same task, before any
 * connection state arrives, which a page's code does at its start and a scenario's driver, which
 * waits for `connected`, never does. That timing is why these run in this lane.
 *
 * The owner's session is a real test-mode login (ADR-009 rung 2); the early client is a second tab
 * of it, built on the access token that login returned.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot } from '@lumenize/resources';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { env, runInDurableObject } from 'cloudflare:test';
import { universeAdminClient, ORIGIN, pageOf } from '../../test-helpers';
import { StudioClientTest } from './index';

const uuid = () => crypto.randomUUID();

type SinkEntry = { namespace: string; message: string; data?: Record<string, any> };
let sink: SinkEntry[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());
/** The resource subscribes the Galaxy's plane ran for `address`, counted from the marker it stamps. */
const subscribesFrom = (address: string) => sink.filter((e) =>
  e.namespace === 'nebula.Resources.subscribers' && e.message === 'subscribe-resource' && e.data?.clientAddress === address).length;

/** One Galaxy for the file: many apps claimed under one owner fail the later claims. */
let shared: Promise<{ scope: string; accessToken: string; sub: string; owner: StudioClientTest }> | undefined;
const galaxy = () => (shared ??= (async () => {
  const scope = `own-${uuid().slice(0, 8)}.app`;
  const { client: owner, accessToken, payload } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
  return { scope, accessToken, sub: payload.sub, owner };
})());

/** A second tab of the owner's, not yet connected, and every frame its socket sends. */
async function earlyTab(session: 'held' | 'none' = 'held') {
  const { scope, accessToken, sub } = await galaxy();
  const ctx = new Browser().context(pageOf(scope));
  const sent: unknown[] = [];
  class RecordingWebSocket extends (ctx.WebSocket as typeof WebSocket) {
    override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      sent.push(data);
      super.send(data);
    }
  }
  const instanceName = `${sub}.${uuid().slice(0, 8)}`;
  const client = new StudioClientTest({
    baseUrl: pageOf(scope), platformOrigin: ORIGIN, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
    ...(session === 'held' ? { accessToken } : {}), instanceName,
    fetch: ctx.fetch, WebSocket: RecordingWebSocket,
    sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
  });
  expect(client.connectionState).not.toBe('connected');
  return { client, scope, sent, address: `GALAXY/${scope}/${instanceName}` };
}

const count = (scope: string, sql: string, ...args: unknown[]) =>
  (runInDurableObject as any)((env as any).GALAXY.getByName(scope), (_i: any, c: any) =>
    c.storage.sql.exec(sql, ...args).toArray()[0].n) as Promise<number>;

describe('a call made before the connection is accepted', () => {
  it('a Studio client\'s reads reach its Galaxy', async () => {
    const { client, sent } = await earlyTab();
    try {
      const cast = client.readCast();
      const root = client.resources.read('_OrgNode', ROOT_NODE_ID);
      // Only a Galaxy has `readCast`, and only this Galaxy's plane holds a tree for this scope.
      expect(await cast).toEqual([]);
      expect(((await root) as Snapshot).value).toMatchObject({ slug: 'root' });
      // The recorder sees what the socket sends, so the empty list below can fail.
      expect(sent.length).toBeGreaterThan(0);
    } finally {
      client[Symbol.dispose]();
    }
  });

  it('a subscription leaves one row at the host, and a transaction commits once', async () => {
    const { client, scope, address } = await earlyTab();
    try {
      const subscription = client.resources.subscribe('_OrgNode', ROOT_NODE_ID);
      const messageId = uuid();
      const committed = client.resources.transaction({
        [messageId]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'early' } },
      });
      expect(((await subscription.snapshot) as Snapshot).value).toMatchObject({ slug: 'root' });
      expect((await committed).kind).toBe('committed');
      // The first connection's restore sends both again, so give its copies time to land.
      await vi.waitFor(async () => expect(await count(scope,
        `SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`, ROOT_NODE_ID, address)).toBe(1));
      expect(client.connectionState).toBe('connected');
      // One sent once the address was known and one by the first connection's restore, as for a
      // call Mesh queues. The wait adds none.
      expect(subscribesFrom(address)).toBe(2);
      expect(await count(scope, `SELECT COUNT(*) AS n FROM Snapshots WHERE resourceId = ?`, messageId)).toBe(1);
      subscription[Symbol.dispose]();
    } finally {
      client[Symbol.dispose]();
    }
  });

  it('rejects when the Client is disposed first, and sends no frame', async () => {
    const { client, sent } = await earlyTab();
    const read = client.resources.read('_OrgNode', ROOT_NODE_ID);
    const cast = client.readCast();
    client[Symbol.dispose]();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    await expect(cast).rejects.toMatchObject({ name: 'AbortError' });
    expect(sent).toEqual([]);
  });

  it('waits again after a disconnect and a connect', async () => {
    const { client } = await earlyTab();
    try {
      const refused = client.resources.read('_OrgNode', ROOT_NODE_ID);
      client.disconnect();
      await expect(refused).rejects.toMatchObject({ name: 'AbortError' });
      client.connect();
      expect(client.connectionState).not.toBe('connected');
      expect(((await client.resources.read('_OrgNode', ROOT_NODE_ID)) as Snapshot).value).toMatchObject({ slug: 'root' });
    } finally {
      client[Symbol.dispose]();
    }
  });

  // MUTATION: replace the wait in the microtask that rejects it, and this read takes the wait
  // the disconnect is about to reject.
  it('a call made after a disconnect and a connect in one task waits for the new connection', async () => {
    const { client } = await earlyTab();
    try {
      const refused = client.resources.read('_OrgNode', ROOT_NODE_ID);
      client.disconnect();
      client.connect();
      const read = client.resources.read('_OrgNode', ROOT_NODE_ID);
      await expect(refused).rejects.toMatchObject({ name: 'AbortError' });
      expect(((await read) as Snapshot).value).toMatchObject({ slug: 'root' });
    } finally {
      client[Symbol.dispose]();
    }
  });

  // MUTATION: have the surface wait for the address once, when `at` is called, and its second
  // read rejects with the first wait's AbortError.
  it('a surface taken from `at` before a disconnect answers after the next connect', async () => {
    const { client } = await earlyTab();
    try {
      const atGalaxy = client.at('galaxy');
      const refused = atGalaxy.resources.read('_OrgNode', ROOT_NODE_ID);
      client.disconnect();
      await expect(refused).rejects.toMatchObject({ name: 'AbortError' });
      expect(atGalaxy.isSubscribed('_OrgNode', ROOT_NODE_ID)).toBe(false);
      client.connect();
      expect(((await atGalaxy.resources.read('_OrgNode', ROOT_NODE_ID)) as Snapshot).value).toMatchObject({ slug: 'root' });
      const subscription = atGalaxy.resources.subscribe('_OrgNode', ROOT_NODE_ID);
      await subscription.snapshot;
      // The early surface reads the mesh node it now resolves to.
      expect(atGalaxy.isSubscribed('_OrgNode', ROOT_NODE_ID)).toBe(true);
      subscription[Symbol.dispose]();
    } finally {
      client[Symbol.dispose]();
    }
  });

  // A browser holding no session's cookie is refused its first token, which stops the Client.
  it('rejects with the stop\'s own Error, and so does a call made after the stop', async () => {
    const { client, sent } = await earlyTab('none');
    await expect(client.resources.read('_OrgNode', ROOT_NODE_ID)).rejects.toMatchObject({ name: 'LoginRequiredError' });
    await expect(client.readCast()).rejects.toMatchObject({ name: 'LoginRequiredError' });
    expect(sent).toEqual([]);
  });
});
