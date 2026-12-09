/**
 * The factory writes the Error a Client stopped with to `store.lmz.connection.stoppedWith`, whatever
 * the reason, and clears it when the Client connects again.
 *
 * Each case goes through `createNebulaClient` as a page does, with a real `NebulaClient` whose
 * socket and refresh are scripted. jsdom has no host to close a socket with 4410 or to answer a
 * refresh with 401, and catch-ups that keep failing are the `catch-up-keeps-failing` scenario's,
 * so the third stop here is the subclass's own call of the stop that scenario ends in.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createNebulaClient } from '../../../../packages/resources/src/frontend/create-nebula-client';
import { NebulaClient, OutOfSyncError } from '../../../../packages/resources/src/client-index';

const PLATFORM = 'https://platform.lumenize.dev';
const PAGE = 'https://dev.crm.acme.lumenize.dev';

/** A structurally valid token for the page's own scope, unexpired. */
function token(): string {
  const enc = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  return `${enc({ alg: 'EdDSA', typ: 'JWT' })}.${enc({ sub: 'user-123', aud: 'acme.crm.dev', authScope: 'acme.crm.dev', iat: now, exp: now + 900 })}.sig`;
}

/** Sockets the test opens and closes itself. */
function scriptedSockets() {
  const made: ScriptedSocket[] = [];
  class ScriptedSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = ScriptedSocket.CONNECTING;
    protocol = '';
    onopen: ((e: unknown) => void) | null = null;
    onclose: ((e: { code: number; reason: string }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    constructor(public url: string, public protocols?: string | string[]) {
      made.push(this);
    }
    /** Open, and say the host accepted the Client, as a host's first frame does. */
    open(): void {
      this.readyState = ScriptedSocket.OPEN;
      this.protocol = 'lmz.2';
      this.onopen?.({});
      this.onmessage?.({ data: JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'STAR/acme.crm.dev/user-123.tab' }) });
    }
    drop(code: number, reason = ''): void {
      this.readyState = ScriptedSocket.CLOSED;
      this.onclose?.({ code, reason });
    }
    send(): void {}
    close(): void {
      this.readyState = ScriptedSocket.CLOSED;
    }
  }
  return { made, WebSocket: ScriptedSocket as unknown as typeof WebSocket };
}

/** A NebulaClient whose own reason to stop a test can call, as a failing catch-up does. */
class StoppableClient extends NebulaClient {
  stopFor(error: Error): void {
    this.stop(error);
  }
}

type Stopped = { state: string; stoppedWith?: Error };

/** A page whose refresh answers `status`, its Client a {@link StoppableClient}. */
function page(status = 200) {
  const sockets = scriptedSockets();
  const factory = createNebulaClient({
    Client: StoppableClient,
    platformOrigin: PLATFORM,
    baseUrl: PAGE,
    ontologyVersion: 'v1',
    WebSocket: sockets.WebSocket,
    fetch: async () => status === 200
      ? new Response(JSON.stringify({ access_token: token() }), { status: 200 })
      : new Response('{"error":"no_session"}', { status }),
    sessionStorage: undefined,
    // jsdom cannot follow the defaults' navigations.
    onLoginRequired: () => {},
    onHostDeleted: () => {},
  });
  const connection = () => factory.store.lmz.connection as Stopped;
  const opened = async () => {
    await vi.waitFor(() => expect(sockets.made.length).toBeGreaterThan(0));
    (sockets.made.at(-1) as unknown as { open(): void }).open();
    await vi.waitFor(() => expect(connection().state).toBe('connected'));
  };
  return { factory, sockets, connection, opened };
}

describe('store.lmz.connection.stoppedWith', () => {
  const pages: Array<{ dispose(): Promise<void> }> = [];
  afterEach(async () => {
    for (const p of pages.splice(0)) await p.dispose();
  });

  // Mutation: write it from `onLoginRequired` and `onHostDeleted` alone → the subclass's stop
  // writes nothing → red on this case.
  it('holds the Error a subclass stopped the Client with, and is absent while it runs', async () => {
    const { factory, connection, opened } = page();
    pages.push(factory);
    await opened();
    expect('stoppedWith' in connection(), 'a running Client has no stop to report').toBe(false);
    const reason = new OutOfSyncError('out of step');
    (factory.client as StoppableClient).stopFor(reason);
    expect(connection().stoppedWith, 'the store must hold the Error the Client stopped with').toBe(reason);
    expect(connection().state).toBe('disconnected');
  });

  it('holds the HostDeletedError when the host closes the socket as gone', async () => {
    const { factory, sockets, connection, opened } = page();
    pages.push(factory);
    await opened();
    (sockets.made.at(-1) as unknown as { drop(code: number, reason?: string): void }).drop(4410, 'gone');
    expect(connection().stoppedWith?.name, 'the store must hold a deleted host\'s Error').toBe('HostDeletedError');
  });

  it('holds the LoginRequiredError when the refresh says the session ended', async () => {
    const { factory, connection } = page(401);
    pages.push(factory);
    await factory.ready.catch(() => { /* the session ended, by construction */ });
    expect(connection().stoppedWith?.name, 'the store must hold an ended session\'s Error').toBe('LoginRequiredError');
  });

  // Mutation: leave it in place on a reconnect → red.
  it('is cleared when the Client connects again after the stop', async () => {
    const { factory, connection, opened } = page();
    pages.push(factory);
    await opened();
    (factory.client as StoppableClient).stopFor(new OutOfSyncError('out of step'));
    expect(connection().stoppedWith).toBeDefined();
    factory.client.connect();
    await opened();
    expect('stoppedWith' in connection(), 'a Client connected again must report no stop').toBe(false);
  });
});
