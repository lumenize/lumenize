import { describe, it, expect, vi, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import { preprocess, parse } from '@lumenize/structured-clone';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import {
  GatewayMessageType,
  type ConnectionStatusMessage,
} from '../src/gateway-messages';
import { MeshClient } from '../src/mesh-client';
import { mesh } from '../src/mesh-decorator';
import { connectClient, loginOf, uniqueScope } from './support/login';

/** A Client whose one push handler never answers, as a tab the browser froze. */
class FrozenClient extends MeshClient {
  @mesh()
  hang(): Promise<never> {
    return new Promise(() => {});
  }
}

/**
 * Tests of a host's `ClientGateway` that need its grace period to RUN OUT. They live in the
 * `gateway-timing` project, whose `LUMENIZE_MESH_GRACE_PERIOD_MS` is short, because every `main`
 * project keeps the 60 s test-mode grace period that its reconnect tests rely on under contention.
 *
 * Each test gets a host of its own, `HOST`, a `ClientHostDO`; a Client `x.tab1` on it is
 * `{HOST}/x.tab1`.
 */

/** The host every Client in the running test is on: a scope only that test names. */
let HOST: string;
beforeEach(() => { HOST = uniqueScope('gw'); });
/** The running test's host. */
const host = () => env.CLIENT_HOST_DO.getByName(HOST) as any;
/** A Client's name on the running test's host: `{HOST}/x.tab1`. */
const clientOn = (id: string) => `${HOST}/${id}`;

/**
 * A structurally valid JWT, ADR-009 rung 3, justified: these limbs upgrade straight into the host,
 * past the Worker, so nothing verifies a signature and the host decodes only the claims; one limb
 * needs a token that lapses two seconds after it is minted.
 */
function createFakeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'EdDSA', typ: 'JWT' })}.${b64(payload)}.fakesig`;
}

/** Upgrade as `instanceName`, and return the socket once its `connection_status` arrives. */
async function connect(
  gateway: DurableObjectStub,
  instanceName: string,
  exp = Math.floor(Date.now() / 1000) + 900,
): Promise<WebSocket> {
  const sub = instanceName.split('.')[0];
  const response = await gateway.fetch(`https://example.com/gateway/CLIENT_HOST_DO/${HOST}/${instanceName}`, {
    headers: {
      'Upgrade': 'websocket',
      'Sec-WebSocket-Protocol': 'lmz.2',
      'Authorization': `Bearer ${createFakeJwt({ sub, exp })}`,
      'X-Lumenize-DO-Instance-Name-Or-Id': HOST,
      'X-Lumenize-DO-Binding-Name': 'CLIENT_HOST_DO',
    },
  });
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  ws.accept();
  await new Promise<void>((resolve) => {
    ws.addEventListener('message', function handler(event: MessageEvent) {
      if (JSON.parse(event.data as string).type === GatewayMessageType.CONNECTION_STATUS) {
        ws.removeEventListener('message', handler);
        resolve();
      }
    });
  });
  return ws;
}

/** Wait for a Gateway marker naming `instanceName`. */
async function waitForMarker(entries: DebugLogOutput[], message: string, instanceName: string): Promise<void> {
  await vi.waitFor(() => {
    expect(entries.some((e) => e.message === message && e.data?.instanceName === instanceName)).toBe(true);
  }, { timeout: 5000 });
}

describe('a host\'s grace period running out', () => {
  // The call timeout is short in this project. A Client that never answers is answered
  // ClientDisconnectedError, which a reaper drops its row on, so its socket is closed with 4408 to
  // make it reconnect, and the reconnect restores what it holds.
  it('a push the Client never answers times out: the node hears ClientDisconnectedError and the socket closes with 4408', async () => {
    const name = 'timeout-4408.tab1';
    const gateway = host() as any;
    const ws = await connect(gateway, name);
    const closed = new Promise<number>((resolve) => ws.addEventListener('close', (e) => resolve(e.code)));
    // Deliberately never answers the INCOMING_CALL.

    const recorder = { type: 'LumenizeDO' as const, bindingName: 'TEST_DO', instanceName: 'timeout_4408_recorder' };
    expect(await gateway.__executeOperation({
      version: 1,
      chain: preprocess([{ type: 'get', key: 'noSuchClientMethod' }, { type: 'apply', args: [] }]),
      callContext: { callChain: [recorder] },
      metadata: { caller: recorder, callee: { type: 'LumenizeDO', bindingName: 'CLIENT_HOST_DO', instanceName: clientOn(name) } },
      response: { kind: 'mesh', returnAddr: recorder, handler: preprocess([{ type: 'get', key: 'recordOutcome' }, { type: 'apply', args: ['timeout'] }]) },
    })).toEqual({ $ack: true });

    const error = await vi.waitFor(async () => {
      const kept = await env.TEST_DO.getByName(recorder.instanceName).getOutcomes('timeout');
      expect(kept).toHaveLength(1);
      return parse(kept[0]).result;
    }, { timeout: 5000 });
    // `unanswered` tells a caller the call was delivered and may still run, where a Client with no
    // socket was sent nothing. MUTATION: drop it at the timeout, and a caller that tries the call
    // on another Client cannot tell the two apart.
    expect({ name: error.name, message: error.message, unanswered: error.unanswered })
      .toEqual({ name: 'ClientDisconnectedError', message: 'Client call timed out', unanswered: true });
    const code = await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve('no close'), 2000))]);
    expect(code).toBe(4408);
  }, 10_000);

  // The push goes down a socket that then closes before the Client answers, so the Gateway's
  // timeout finds no socket to close with 4408, and only answers the node.
  it('a push that times out after its socket closed answers the node ClientDisconnectedError', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      const name = 'timeout-after-close.tab1';
      const gateway = host() as any;
      const ws = await connect(gateway, name);
      const incoming = new Promise<void>((resolve) => ws.addEventListener('message', (e) => {
        if (JSON.parse(e.data as string).type === GatewayMessageType.INCOMING_CALL) resolve();
      }));

      const recorder = { type: 'LumenizeDO' as const, bindingName: 'TEST_DO', instanceName: 'timeout_after_close_recorder' };
      expect(await gateway.__executeOperation({
        version: 1,
        chain: preprocess([{ type: 'get', key: 'someMethod' }, { type: 'apply', args: [] }]),
        callContext: { callChain: [recorder] },
        metadata: { caller: recorder, callee: { type: 'LumenizeDO', bindingName: 'CLIENT_HOST_DO', instanceName: clientOn(name) } },
        response: { kind: 'mesh', returnAddr: recorder, handler: preprocess([{ type: 'get', key: 'recordOutcome' }, { type: 'apply', args: ['gone'] }]) },
      })).toEqual({ $ack: true });
      await incoming;
      ws.close(1000, 'the network went away');
      await waitForMarker(entries, 'grace period started', clientOn(name));

      // The timeout answers the node, which would drop this Client's subscriber row on it.
      await vi.waitFor(async () => {
        const kept = await env.TEST_DO.getByName(recorder.instanceName).getOutcomes('gone');
        expect(kept).toHaveLength(1);
        expect(parse(kept[0]).result.name).toBe('ClientDisconnectedError');
      }, { timeout: 5000 });
    } finally {
      clearDebugSink();
    }
  }, 10_000);

  // A real Client misses a real answer. The Gateway closes its socket with 4408, and the Client
  // reconnects, where its restore brings back what a reaper dropped.
  it('a Client that misses an answer is closed, and connects again', async () => {
    using client = await connectClient(FrozenClient, HOST);
    const { sub } = loginOf(client);

    const name = `frozen_${sub}`;
    const node = env.TEST_DO.getByName(name);
    await node.testLmzApiInit({ bindingName: 'TEST_DO', instanceName: name });
    await node.callClient('CLIENT_HOST_DO', clientOn(client.lmz.instanceName!), 'hang', [], 'frozen');
    // MUTATION: answer the timeout without closing the open socket → the Client never reconnects → red.
    await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'), { timeout: 5_000 });
    await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10_000 });
    const [kept] = await node.getOutcomes('frozen');
    expect(parse(kept).result.name).toBe('ClientDisconnectedError');
  }, 20_000);

  it('a call waiting in the grace period answers ClientDisconnectedError when it ends', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      const name = 'grace-exec-expiry.tab1';
      const gateway = host() as any;

      const ws = await connect(gateway, name);
      ws.close(1000, 'Normal close');
      await waitForMarker(entries, 'grace period started', clientOn(name));

      // Acked at once; the delivery parks in the grace period's wait, and nothing reconnects, so the
      // deadline fails it and the node's handler hears so.
      const recorder = { type: 'LumenizeDO' as const, bindingName: 'TEST_DO', instanceName: 'grace_exec_expiry_recorder' };
      const ack = await gateway.__executeOperation({
        version: 1,
        chain: preprocess([
          { type: 'get', key: 'someMethod' },
          { type: 'apply', args: [] },
        ]),
        callContext: { callChain: [recorder] },
        metadata: { caller: recorder, callee: { type: 'LumenizeDO', bindingName: 'CLIENT_HOST_DO', instanceName: clientOn(name) } },
        response: { kind: 'mesh', returnAddr: recorder, handler: preprocess([{ type: 'get', key: 'recordOutcome' }, { type: 'apply', args: ['expiry'] }]) },
      });
      expect(ack).toEqual({ $ack: true });

      // Filled through structured-clone, so the class's name survives the fire-back.
      const error = await vi.waitFor(async () => {
        const kept = await env.TEST_DO.getByName(recorder.instanceName).getOutcomes('expiry');
        expect(kept).toHaveLength(1);
        return parse(kept[0]).result;
      }, { timeout: 8000 });
      expect({ name: error.name, message: error.message })
        .toEqual({ name: 'ClientDisconnectedError', message: 'Client did not reconnect within grace period' });
    } finally {
      clearDebugSink();
    }
  }, 10_000);

  // A Client whose session was revoked cannot refresh, so it never comes back after the 4401 close,
  // and the push held for it is answered as any missed reconnect is. A real lapse, as in
  // `client-gateway.test.ts`, where the Client does come back.
  it('a push held at a lapsed token answers ClientDisconnectedError when the Client never comes back', async () => {
    const name = 'lapsed-gone.tab1';
    const gateway = host() as any;
    const ws = await connect(gateway, name, Math.floor(Date.now() / 1000) + 2);
    const closed = new Promise<number>((resolve) => ws.addEventListener('close', (e) => resolve(e.code)));
    await new Promise((r) => setTimeout(r, 2500));

    const recorder = { type: 'LumenizeDO' as const, bindingName: 'TEST_DO', instanceName: 'lapsed_gone_recorder' };
    expect(await gateway.__executeOperation({
      version: 1,
      chain: preprocess([{ type: 'get', key: 'someMethod' }, { type: 'apply', args: [] }]),
      callContext: { callChain: [recorder] },
      metadata: { caller: recorder, callee: { type: 'LumenizeDO', bindingName: 'CLIENT_HOST_DO', instanceName: clientOn(name) } },
      response: { kind: 'mesh', returnAddr: recorder, handler: preprocess([{ type: 'get', key: 'recordOutcome' }, { type: 'apply', args: ['lapsed'] }]) },
    })).toEqual({ $ack: true });
    expect(await closed).toBe(4401);

    // MUTATION: answer at once at the lapse, and the node hears it before any grace period.
    const error = await vi.waitFor(async () => {
      const kept = await env.TEST_DO.getByName(recorder.instanceName).getOutcomes('lapsed');
      expect(kept).toHaveLength(1);
      return parse(kept[0]).result;
    }, { timeout: 8000 });
    expect({ name: error.name, message: error.message })
      .toEqual({ name: 'ClientDisconnectedError', message: 'Client did not reconnect within grace period' });
  }, 15_000);
});
