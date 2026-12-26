/**
 * A node's `lmz.closeClient`, which reaches the tab's host at its `__closeClient` entry. The host's
 * `ClientGateway` closes the Client's open socket with 4408, and the Client reconnects.
 *
 * vitest-plugin, and here rather than beside Nebula's reaper tests: a node of the test Worker can
 * send the close on demand, and this project keeps the 60 s test-mode grace period. Nebula's
 * baseline lane sets that period to 100 ms, while a Client's first reconnect waits 500 to 1000 ms,
 * so there every reconnect after a close lands past the grace period. Production's 5 s period
 * covers the reconnect, as this project's does, which is what the limbs on calls in flight and on
 * a close finding no socket need. Each Client logs in through Mesh's Registry (ADR-009 rung 2) and
 * connects through the test Worker, as `hosted-clients.test.ts` describes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { preprocess } from '@lumenize/structured-clone';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { MeshClient } from '../src/mesh-client';
import { mesh } from '../src/mesh-decorator';
import { CLOSED_BY_HOST } from '../src/gateway-messages';
import { WS_CLOSE_TIMED_OUT } from '../src/gateway-messages';
import type { CallEnvelope } from '../src/lmz-api';
import { rawRpcStub } from '../src/raw-rpc';
import type { ClientHostDO } from './test-worker-and-dos';
import { loginAt, uniqueScope, type Login } from './support/login';
import { answerAt, closeFromHost } from './support/client-host';

/** A Client whose push handler counts its runs and answers once its gate opens, open by default. */
class TabClient extends MeshClient {
  runs = 0;
  gate: Promise<void> = Promise.resolve();

  @mesh()
  async receive(value: string): Promise<string> {
    this.runs++;
    await this.gate;
    return `${value}!`;
  }
}

/** A Client, and the closes its sockets heard. */
interface Tab {
  client: TabClient;
  closes: Array<{ code: number; reason: string }>;
}

/** A Client on `login`'s page as `{sub}.{tabId}`, connected, with every socket it opens watched. */
async function tabFor(login: Login, tabId = 'tab1'): Promise<Tab> {
  const browser = new Browser();
  const closes: Tab['closes'] = [];
  class Watched extends (browser.WebSocket as unknown as typeof WebSocket) {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('close', (e: CloseEvent) => closes.push({ code: e.code, reason: e.reason }));
    }
  }
  const client = new TabClient({
    instanceName: `${login.sub}.${tabId}`, baseUrl: login.baseUrl, refresh: login.refresh,
    fetch: browser.fetch, WebSocket: Watched,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return { client, closes };
}

/** A hosted Client's name on its host: `h-1a2b3c4d/{sub}.tab1`. */
const nameOn = (host: string, tab: Tab) => `${host}/${tab.client.lmz.instanceName}`;

/** Close the Client's socket from inside its host, as the network would drop it. */
const dropFromHost = (host: string, tab: Tab) => closeFromHost(host, nameOn(host, tab), 4000, 'the network dropped');

/** A host node of the test Worker, reached as our own code reaches one. */
const hostNode = (host: string) => rawRpcStub('CLIENT_HOST_DO', host);

let entries: DebugLogOutput[] = [];
beforeEach(() => {
  entries = [];
  setDebugSink((e) => entries.push(e));
});
afterEach(() => clearDebugSink());

/** Wait for the Gateway's line about a close of `clientName`, whichever way the close went. */
const closeHandled = (clientName: string) => vi.waitFor(() => expect(entries.some((e) =>
  e.namespace === 'lmz.mesh.ClientGateway.closeClient' && e.data?.instanceName === clientName)).toBe(true), { timeout: 5000 });

describe('a node closes a Client\'s connection', { timeout: 30000 }, () => {
  // MUTATION: skip the close in `ClientGateway.closeClient`, and the socket stays open.
  it('closes the open socket with 4408, and the Client reconnects; the handler hears nothing', async () => {
    const h = uniqueScope('h');
    const alice = await tabFor(await loginAt(h));
    using _client = alice.client;

    await hostNode(h).closeFromHere(nameOn(h, alice), 'close');
    await vi.waitFor(() => expect(alice.closes).toEqual([{ code: WS_CLOSE_TIMED_OUT, reason: CLOSED_BY_HOST }]));
    await vi.waitFor(() => expect(alice.client.connectionState).toBe('connected'), { timeout: 10000 });
    // The close succeeded, so its handler was never filled.
    expect(await (env.CLIENT_HOST_DO.getByName(h) as any).answerFor('close')).toBeUndefined();
  });

  // Each call is in flight at the close: the host holds its two calls' answers, and the Client's
  // push handler holds its answer. The write's answer leaves between sockets, so the Gateway holds
  // it for the reconnect; the rest leave after it. MUTATION: reject each of the Client's calls in
  // flight on a 4408, and both of its calls reject.
  it('rejects no call in flight, and each settles once after the reconnect', async () => {
    const h = uniqueScope('h');
    const alice = await tabFor(await loginAt(h));
    using _client = alice.client;
    const host = alice.client.ctn<ClientHostDO>();
    let openGate!: () => void;
    alice.client.gate = new Promise((resolve) => { openGate = resolve; });

    const write = alice.client.lmz.callAsync('CLIENT_HOST_DO', h, host.held('write'));
    const read = alice.client.lmz.callAsync('CLIENT_HOST_DO', h, host.held('read'), { idempotent: true });
    await hostNode(h).pushFromHere(nameOn(h, alice), 'x', 'push');
    await vi.waitFor(async () => {
      expect(await hostNode(h).runs('write')).toBe(1);
      expect(await hostNode(h).runs('read')).toBe(1);
      expect(alice.client.runs).toBe(1);
    });

    await hostNode(h).closeFromHere(nameOn(h, alice), 'close');
    await vi.waitFor(() => expect(alice.client.connectionState).toBe('reconnecting'));
    await hostNode(h).release('write');
    await vi.waitFor(() => expect(alice.client.connectionState).toBe('connected'), { timeout: 10000 });
    await hostNode(h).release('read');
    openGate();

    expect(await write).toBe('held:write');
    expect(await read).toBe('held:read');
    expect(await answerAt(h, 'push')).toBe('x!');
    // The write is not sent again, so it ran once; the read is, on the new socket, and ran twice.
    expect(await hostNode(h).runs('write')).toBe(1);
    expect(await hostNode(h).runs('read')).toBe(2);
    // The Gateway sent the push again on the new socket, and the Client answered it from its record.
    expect(alice.client.runs).toBe(1);
    expect(alice.closes.map((c) => c.code)).toEqual([WS_CLOSE_TIMED_OUT]);
  });

  // MUTATION: wait for the Client's socket as `#socketToSendOn` does, and the close lands on the
  // socket the reconnect opened.
  it('finds no open socket inside the grace period, and leaves the reconnect\'s socket open', async () => {
    const h = uniqueScope('h');
    const alice = await tabFor(await loginAt(h));
    using _client = alice.client;

    await dropFromHost(h, alice);
    await vi.waitFor(() => expect(alice.client.connectionState).toBe('reconnecting'));
    await vi.waitFor(() => expect(entries.some((e) => e.message === 'grace period started'
      && e.data?.instanceName === nameOn(h, alice))).toBe(true));
    await hostNode(h).closeFromHere(nameOn(h, alice), 'close');
    await vi.waitFor(() => expect(alice.client.connectionState).toBe('connected'), { timeout: 10000 });
    await closeHandled(nameOn(h, alice));

    // Only the drop: the close found no socket, and the reconnect's socket is still open.
    expect(alice.closes).toEqual([{ code: 4000, reason: 'the network dropped' }]);
    expect(alice.client.connectionState).toBe('connected');
    expect(entries.some((e) => e.message === 'no open socket to close' && e.data?.instanceName === nameOn(h, alice))).toBe(true);
  });
});

describe('a Client cannot close another Client', { timeout: 30000 }, () => {
  /** The close envelope a node's `lmz.closeClient` would send, forged as the host `host` sending it. */
  function closeOf(host: string, clientName: string): CallEnvelope {
    const node = { type: 'LumenizeDO' as const, bindingName: 'CLIENT_HOST_DO', instanceName: host };
    return {
      version: 1,
      chain: preprocess([]),
      callContext: { callChain: [node] },
      metadata: { caller: node, callee: { type: 'LumenizeDO', bindingName: 'CLIENT_HOST_DO', instanceName: clientName } },
    };
  }

  // A Client's frame reaches its host's request door only, where the close's entry has no `@mesh()`.
  // The second host is the universe's app, which the universe's admin has passage into, so the
  // frame meets the same refusal there. MUTATION: recognize the close by what the envelope names at
  // the request door, and Dana's socket closes.
  it('naming the close\'s entry on a peer\'s host, on the same host and on a second one', async () => {
    const h = uniqueScope('h');
    const app = `${h}.first`;
    const admin = await loginAt(h);
    const alice = await tabFor(admin);
    const dana = await tabFor(await loginAt(h));
    // The admin again, on the app's page: a member's token names its own scope's page alone.
    const carol = await tabFor(await admin.atPage(app), 'tab2');
    using _a = alice.client; using _d = dana.client; using _c = carol.client;

    const host = alice.client.ctn<ClientHostDO>() as any;
    await expect(alice.client.lmz.callAsync('CLIENT_HOST_DO', h, host.__closeClient(closeOf(h, nameOn(h, dana)))))
      .rejects.toThrow('Member \'__closeClient\' is not mesh-callable');
    await expect(alice.client.lmz.callAsync('CLIENT_HOST_DO', app, host.__closeClient(closeOf(app, nameOn(app, carol)))))
      .rejects.toThrow('Member \'__closeClient\' is not mesh-callable');

    // A barrier: a call each peer answers comes after anything the refused frames could have sent.
    await hostNode(h).pushFromHere(nameOn(h, dana), 'still', 'dana');
    await hostNode(app).pushFromHere(nameOn(app, carol), 'still', 'carol');
    expect(await answerAt(h, 'dana')).toBe('still!');
    expect(await answerAt(app, 'carol')).toBe('still!');
    expect([...dana.closes, ...carol.closes]).toEqual([]);
  });

  // Addressed to the peer itself, the frame goes to the peer, which refuses a Client's call.
  it('naming the close\'s entry on the peer itself', async () => {
    const h = uniqueScope('h');
    const alice = await tabFor(await loginAt(h));
    const dana = await tabFor(await loginAt(h));
    using _a = alice.client; using _d = dana.client;

    await expect(alice.client.lmz.callAsync('CLIENT_HOST_DO', nameOn(h, dana),
      (alice.client.ctn() as any).__closeClient(closeOf(h, nameOn(h, dana)))))
      .rejects.toThrow('Direct client-to-client calls are disabled by default');
    expect(dana.closes).toEqual([]);
    expect(dana.client.connectionState).toBe('connected');
  });

  // Only a node's `lmz.closeClient` sends to the entry, and only our own code holds the binding, so
  // the entry's own refusals are reached here over Workers RPC. MUTATIONS: drop the refusal of a
  // Client sender, and Dana's socket closes; drop the refusal of a callee that is no Client, and
  // the entry throws.
  it('refuses at the entry an envelope a Client sent, or one that names no Client', async () => {
    const h = uniqueScope('h');
    const alice = await tabFor(await loginAt(h));
    const dana = await tabFor(await loginAt(h));
    using _a = alice.client; using _d = dana.client;
    const entry = (envelope: CallEnvelope) => (env.CLIENT_HOST_DO.getByName(h) as any).__closeClient(envelope);

    /** The refusal's message, an ack, or what the entry threw. */
    const answerTo = (envelope: CallEnvelope) => Promise.resolve(entry(envelope)).then(
      (answer) => answer.$error?.message ?? answer, (error: Error) => `threw: ${error.message}`);
    const fromAlice = closeOf(h, nameOn(h, dana));
    fromAlice.callContext.callChain = [{ type: 'LumenizeClient', bindingName: 'CLIENT_HOST_DO', instanceName: nameOn(h, alice) }];
    expect(await answerTo(fromAlice)).toBe('Only a node closes a Client\'s connection, and this close names no node as its sender');
    expect(await answerTo(closeOf(h, h))).toBe('closeClient names no Client: its envelope\'s callee is not a Client\'s address');

    await hostNode(h).pushFromHere(nameOn(h, dana), 'still', 'dana');
    expect(await answerAt(h, 'dana')).toBe('still!');
    expect(dana.closes).toEqual([]);
  });

  // MUTATION: drop the check that the target names a Client, and the call reaches the entry.
  it('throws at the call site for a target that names no Client', async () => {
    const h = uniqueScope('h');
    await expect(Promise.resolve(hostNode(h).closeFromHere(h, 'close')))
      .rejects.toThrow(`closeClient names a Client by its host's binding and its address there`);
  });
});
