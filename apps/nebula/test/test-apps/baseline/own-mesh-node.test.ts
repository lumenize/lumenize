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
/** How many of the Galaxy plane's batches for `address` read `resourceId` whole, counted from the
 *  line it logs for each page it answers. */
const wholeReadsFrom = (address: string, resourceId: string) => sink.filter((e) =>
  e.namespace === 'nebula.Resources.sync' && e.message === 'sync answered' && e.data?.clientAddress === address
  && (e.data?.subscriptions as Record<string, string> | undefined)?.[resourceId] === 'readWhole').length;

/** One Galaxy for the file: many apps claimed under one owner fail the later claims. */
let shared: Promise<{ scope: string; accessToken: string; sub: string; owner: StudioClientTest }> | undefined;
const galaxy = () => (shared ??= (async () => {
  const scope = `own-${uuid().slice(0, 8)}.app`;
  const { client: owner, accessToken, payload } = await universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
  return { scope, accessToken, sub: payload.sub, owner };
})());

/** A socket that never opens and never closes: a page still trying to connect, as one offline is. */
class NeverOpens extends EventTarget {
  static readonly CONNECTING = 0; static readonly OPEN = 1; static readonly CLOSING = 2; static readonly CLOSED = 3;
  readonly readyState = 0;
  onopen = null; onmessage = null; onclose = null; onerror = null;
  send(): void { throw new Error('a socket that never opened was sent a frame'); }
  close(): void {}
}

/** A second tab of the owner's, not yet connected, and every frame its socket sends. */
async function earlyTab(session: 'held' | 'none' = 'held', socket: 'real' | 'never-opens' = 'real') {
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
    fetch: ctx.fetch, WebSocket: socket === 'real' ? RecordingWebSocket : NeverOpens as unknown as typeof WebSocket,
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
      // The first connection's restore writes the subscription's row too, so give it time to land.
      await vi.waitFor(async () => expect(await count(scope,
        `SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`, ROOT_NODE_ID, address)).toBe(1));
      expect(client.connectionState).toBe('connected');
      // One whole read, by the batch sent once the address was known. The wait sends nothing of its
      // own, and the first connection's batch names the subscription once.
      expect(wholeReadsFrom(address, ROOT_NODE_ID)).toBe(1);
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

// A call that waits for the Client's address has the bound a `callAsync` has. `callOwnMeshNode` is
// `protected`, the way a subclass such as `StudioClient` reaches it, so these call it through a cast.
describe('a call that waits for a connection that never comes', () => {
  type Opts = { timeoutMs?: number; signal?: AbortSignal };
  const castOf = (client: StudioClientTest, opts: Opts) =>
    (client as unknown as { callOwnMeshNode(remote: unknown, opts: Opts): Promise<unknown> })
      .callOwnMeshNode((client as any).ctn().readCast(), opts);

  // MUTATION: wait for the address with no bound, and this test times out with the call pending.
  it('rejects with TimeoutError after its own timeoutMs', async () => {
    const { client } = await earlyTab('held', 'never-opens');
    try {
      await expect(castOf(client, { timeoutMs: 150 })).rejects.toMatchObject({ name: 'TimeoutError', message: 'No answer within 150 ms' });
      expect(client.connectionState).not.toBe('connected');
    } finally {
      client[Symbol.dispose]();
    }
  });

  // MUTATIONS: leave the signal out of the wait, and the call stays pending past the abort. Leave
  // the abandoned wait with no handler, and the dispose's rejection of it goes unhandled.
  it('rejects with the signal\'s reason on an abort, and at once for a signal already aborted', async () => {
    const { client } = await earlyTab('held', 'never-opens');
    try {
      const abort = new AbortController();
      const call = castOf(client, { timeoutMs: 0, signal: abort.signal });
      const reason = new Error('the pane closed');
      abort.abort(reason);
      await expect(call).rejects.toBe(reason);
      await expect(castOf(client, { timeoutMs: 0, signal: abort.signal })).rejects.toBe(reason);
      // The second call never listened to the wait for the address, which the dispose rejects.
      // This project's config lets a run pass with an unhandled rejection, so it is asserted here.
      const unhandled: unknown[] = [];
      const onUnhandled = (event: Event) => { unhandled.push((event as PromiseRejectionEvent).reason); };
      addEventListener('unhandledrejection', onUnhandled);
      try {
        client[Symbol.dispose]();
        await new Promise((r) => setTimeout(r, 50));
        expect(unhandled).toEqual([]);
      } finally {
        removeEventListener('unhandledrejection', onUnhandled);
      }
    } finally {
      client[Symbol.dispose]();
    }
  });

  // A surface from `at` cannot read a call's own options, so its wait has Mesh's default bound.
  // Fake timers stand in for the 30 s: nothing here does I/O, since the socket never opens.
  // MUTATION: have the surface wait with no bound, and the read is still pending after 30 s.
  it('a read and a tree call through `at` reject with TimeoutError after Mesh\'s default', async () => {
    const { client } = await earlyTab('held', 'never-opens');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let outcome: unknown = 'pending';
      let treeOutcome: unknown = 'pending';
      client.at('galaxy').resources.read('_OrgNode', ROOT_NODE_ID).then(() => { outcome = 'resolved'; }, (e) => { outcome = e; });
      client.at('galaxy').orgTree.getState().then(() => { treeOutcome = 'resolved'; }, (e) => { treeOutcome = e; });
      await vi.advanceTimersByTimeAsync(29_000);
      expect([outcome, treeOutcome]).toEqual(['pending', 'pending']);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(outcome).toMatchObject({ name: 'TimeoutError' });
      expect(treeOutcome).toMatchObject({ name: 'TimeoutError' });
    } finally {
      vi.useRealTimers();
      client[Symbol.dispose]();
    }
  });

  // The wait and the call share one bound. The clock is moved by hand so the time the wait took
  // is known: the real accept takes a few milliseconds, which would leave the assertion to chance.
  // MUTATION: send the call with its options as given, and it is sent with the whole 5000 ms.
  it('a call sent after the wait is given the time left', async () => {
    const { client } = await earlyTab();
    const realNow = Date.now.bind(Date);
    let skew = 0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew);
    try {
      const sentWith = vi.spyOn(client.lmz, 'callAsync');
      const call = castOf(client, { timeoutMs: 5_000 });
      skew = 1_234;
      await call;
      const options = sentWith.mock.calls[0][3] as Opts;
      expect(options.timeoutMs).toBeGreaterThan(0);
      expect(options.timeoutMs).toBeLessThanOrEqual(5_000 - 1_234);
    } finally {
      now.mockRestore();
      client[Symbol.dispose]();
    }
  });
});
