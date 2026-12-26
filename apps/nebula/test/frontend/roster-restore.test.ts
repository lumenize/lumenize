/**
 * A roster a page watches is sent only while the Client is connected, and every connection sends
 * each roster the page holds, the first connection included. An unsubscribe made while away is
 * queued, and leaves ahead of that restore.
 *
 * Each case goes through `createNebulaClient` as a page does, with a real `NebulaClient` whose
 * socket and refresh are scripted. What these cases assert is which frames the Client sent, on
 * which socket and in what order, and whether a handle settled: states of the Client alone, which
 * the scripted socket records exactly. A running host answers a repeated subscribe by replacing its
 * row, so it cannot show a frame sent twice. `client-resources.test.ts` checks against a real host
 * that a reconnect restores the roster's row.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createNebulaClient } from '../../../../packages/resources/src/frontend/create-nebula-client';
import { NebulaClient, OutOfSyncError, ROOT_NODE_ID, type QueryDescriptor } from '../../../../packages/resources/src/client-index';

const PLATFORM = 'https://platform.lumenize.dev';
const PAGE = 'https://dev.crm.acme.lumenize.dev';
const QUERY: QueryDescriptor = { typeName: 'Note', nodeId: ROOT_NODE_ID, filter: {} };

/** A structurally valid token for the page's own scope, unexpired. */
function token(): string {
  const enc = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  return `${enc({ alg: 'EdDSA', typ: 'JWT' })}.${enc({ sub: 'user-123', aud: 'acme.crm.dev', authScope: 'acme.crm.dev', iat: now, exp: now + 900 })}.sig`;
}

/** A socket the test opens and drops itself, keeping every frame the Client sends on it. */
class ScriptedSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static made: ScriptedSocket[] = [];
  readyState = ScriptedSocket.CONNECTING;
  protocol = '';
  sent: string[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(public url: string, public protocols?: string | string[]) {
    ScriptedSocket.made.push(this);
  }
  /** Open, and say the host accepted the Client, as a host's first frame does. */
  open(): void {
    this.readyState = ScriptedSocket.OPEN;
    this.protocol = 'lmz.2';
    this.onopen?.({});
    this.onmessage?.({ data: JSON.stringify({ type: 'connection_status', address: 'STAR/acme.crm.dev/user-123.tab' }) });
  }
  drop(): void {
    this.readyState = ScriptedSocket.CLOSED;
    this.onclose?.({ code: 1006, reason: 'the network dropped' });
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = ScriptedSocket.CLOSED;
  }
}

/** A NebulaClient whose own reason to stop a test can call, as a failing batch does. */
class StoppableClient extends NebulaClient {
  stopFor(error: Error): void {
    this.stop(error);
  }
}

/** The roster calls among `frames`, in the order sent: `sub` for a subscribe, `unsub` for an unsubscribe. */
function rosterCalls(frames: string[]): string[] {
  return frames.flatMap((f) => {
    if (f.includes('"unsubscribeCurrentSubscribers"')) return ['unsub'];
    if (f.includes('"subscribeCurrentSubscribers"')) return ['sub'];
    return [];
  });
}

/** A page whose Client is a {@link StoppableClient} on scripted sockets. */
function page() {
  ScriptedSocket.made = [];
  const factory = createNebulaClient({
    Client: StoppableClient,
    platformOrigin: PLATFORM,
    baseUrl: PAGE,
    ontologyVersion: 'v1',
    WebSocket: ScriptedSocket as unknown as typeof WebSocket,
    fetch: async () => new Response(JSON.stringify({ access_token: token() }), { status: 200 }),
    sessionStorage: undefined,
    // jsdom cannot follow the defaults' navigations.
    onLoginRequired: () => {},
    onHostDeleted: () => {},
  });
  const client = factory.client as StoppableClient;
  /** Open the socket the Client made last, after `count` sockets in all. */
  const opened = async (count: number) => {
    await vi.waitFor(() => expect(ScriptedSocket.made.length).toBe(count), { timeout: 5000 });
    ScriptedSocket.made.at(-1)!.open();
    await vi.waitFor(() => expect(client.connectionState).toBe('connected'));
  };
  const dropped = async () => {
    ScriptedSocket.made.at(-1)!.drop();
    await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'));
  };
  return { factory, client, opened, dropped };
}

/** What a handle's `ready` settled with, as the test reads it: absent until it settles. */
function settlement(ready: Promise<void>): { value?: 'resolved' | unknown } {
  const seen: { value?: 'resolved' | unknown } = {};
  ready.then(() => { seen.value = 'resolved'; }, (err) => { seen.value = err; });
  return seen;
}

describe('a roster the page watches', () => {
  const pages: Array<{ dispose(): Promise<void> }> = [];
  afterEach(async () => {
    for (const p of pages.splice(0)) await p.dispose();
  });

  // MUTATION: send a roster while away too → it is queued, then flushed beside the restore, and
  // the new socket carries it twice.
  it('made while away is sent once, on the next connection', async () => {
    const { factory, client, opened, dropped } = page();
    pages.push(factory);
    await opened(1);
    await dropped();
    using roster = client.subscribeCurrentSubscribers(QUERY);
    expect(rosterCalls(ScriptedSocket.made[0].sent), 'nothing goes while the Client is away').toEqual([]);
    await opened(2);
    await vi.waitFor(() => expect(rosterCalls(ScriptedSocket.made[1].sent)).not.toEqual([]));
    expect(rosterCalls(ScriptedSocket.made[1].sent), 'the next connection must send the roster exactly once').toEqual(['sub']);
    expect(roster.subscribers).toEqual([]);
  });

  // MUTATION: send no restore on a connection → the roster made before the first one never goes.
  it('made before the first connection is sent by that connection', async () => {
    const { factory, client, opened } = page();
    pages.push(factory);
    using roster = client.subscribeCurrentSubscribers(QUERY);
    await opened(1);
    await vi.waitFor(() => expect(rosterCalls(ScriptedSocket.made[0].sent), 'the first connection must send a roster made before it')
      .toEqual(['sub']));
    expect(roster.subscribers).toEqual([]);
  });

  // MUTATION: send the restore in the connection-state hook itself, ahead of what the Client
  // queued → the new socket carries the subscribe first, and the host drops the row it just made.
  it('dropped and watched again while away reaches the host as an unsubscribe, then a subscribe', async () => {
    const { factory, client, opened, dropped } = page();
    pages.push(factory);
    await opened(1);
    const first = client.subscribeCurrentSubscribers(QUERY);
    expect(rosterCalls(ScriptedSocket.made[0].sent)).toEqual(['sub']);
    await dropped();
    first[Symbol.dispose]();
    using again = client.subscribeCurrentSubscribers(QUERY);
    await opened(2);
    await vi.waitFor(() => expect(rosterCalls(ScriptedSocket.made[1].sent).length).toBe(2));
    expect(rosterCalls(ScriptedSocket.made[1].sent), 'the unsubscribe made first must reach the host first')
      .toEqual(['unsub', 'sub']);
    expect(again.subscribers).toEqual([]);
  });

  // MUTATION: leave rosters out of what a stop rejects → the handle never settles.
  it('made while away rejects when the Client stops', async () => {
    const { factory, client, opened, dropped } = page();
    pages.push(factory);
    await opened(1);
    await dropped();
    using roster = client.subscribeCurrentSubscribers(QUERY);
    const seen = settlement(roster.ready);
    const reason = new OutOfSyncError('out of step');
    client.stopFor(reason);
    await vi.waitFor(() => expect(seen.value, 'a roster made while away must reject with the stop\'s reason').toBe(reason));
  });

  // MUTATION: wrap every Error the roster's call hears as the argument's refusal → the stop's
  // reason arrives wrapped in an InvalidArgumentError.
  it('made after the Client stopped before any connection rejects with the stop\'s reason', async () => {
    const { factory, client } = page();
    pages.push(factory);
    await vi.waitFor(() => expect(ScriptedSocket.made.length).toBe(1));
    const reason = new OutOfSyncError('out of step');
    client.stopFor(reason);
    using roster = client.subscribeCurrentSubscribers(QUERY);
    const seen = settlement(roster.ready);
    await vi.waitFor(() => expect(seen.value, 'a roster made after a stop before any connection must reject with the stop\'s own reason')
      .toBe(reason));
  });

  // MUTATION: send nothing while stopped either → the handle never settles.
  it('made after the Client stopped rejects with the stop\'s reason', async () => {
    const { factory, client, opened } = page();
    pages.push(factory);
    await opened(1);
    const reason = new OutOfSyncError('out of step');
    client.stopFor(reason);
    using roster = client.subscribeCurrentSubscribers(QUERY);
    const seen = settlement(roster.ready);
    await vi.waitFor(() => expect(seen.value, 'a roster made after a stop must reject with the stop\'s reason').toBe(reason));
  });
});
