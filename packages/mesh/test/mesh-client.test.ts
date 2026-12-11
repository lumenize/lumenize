/**
 * Unit tests for MeshClient
 *
 * These tests verify client-only behavior without mesh integration.
 * For mesh integration tests, see the end-to-end tests in test/for-docs/.
 *
 * NOTE: These tests use a minimal WebSocket stub, NOT full integration.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
// Note: MeshClient uses JSON.parse for incoming messages
// Tests use JSON.stringify to simulate gateway messages
import {
  MeshClient,
  LoginRequiredError,
  type MeshClientConfig,
  type ConnectionState,
  mesh,
} from '../src/index.js';
import { WS_HEARTBEAT_PING, WS_HEARTBEAT_PONG } from '../src/ws-heartbeat.js';
import { fillHandler } from '../src/lmz-api.js';
import { postprocess } from '@lumenize/structured-clone';

// ============================================
// Minimal WebSocket Stub for Unit Testing
// ============================================

type WebSocketEventHandler = ((event: any) => void) | null;

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState: number = MockWebSocket.CONNECTING;
  url: string;
  protocol: string = '';
  protocols: string[];

  onopen: WebSocketEventHandler = null;
  onclose: WebSocketEventHandler = null;
  onerror: WebSocketEventHandler = null;
  onmessage: WebSocketEventHandler = null;

  #sentMessages: string[] = [];
  #closeCode?: number;
  #closeReason?: string;

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = Array.isArray(protocols) ? protocols : protocols ? [protocols] : [];
  }

  // Test helpers
  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.protocol = 'lmz.2';
    this.onopen?.({});
  }

  simulateClose(code: number, reason: string): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code, reason });
  }

  simulateError(): void {
    this.onerror?.({});
  }

  simulateMessage(data: string): void {
    this.onmessage?.({ data });
  }

  getSentMessages(): string[] {
    return this.#sentMessages;
  }

  getCloseInfo(): { code?: number; reason?: string } {
    return { code: this.#closeCode, reason: this.#closeReason };
  }

  // WebSocket API
  send(data: string): void {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new Error('WebSocket is not open');
    }
    this.#sentMessages.push(data);
  }

  close(code?: number, reason?: string): void {
    this.#closeCode = code;
    this.#closeReason = reason;
    this.readyState = MockWebSocket.CLOSING;
    // In real WebSocket, close event fires asynchronously
    // For testing, we don't auto-fire it - tests call simulateClose
  }
}

// Global to track created WebSocket instances
let createdWebSockets: MockWebSocket[] = [];

function createMockWebSocketClass(): typeof WebSocket {
  return class extends (MockWebSocket as any) {
    constructor(url: string, protocols?: string | string[]) {
      super(url, protocols);
      createdWebSockets.push(this as any);
    }
  } as typeof WebSocket;
}

// ============================================
// JWT fixture helper
// ============================================

/**
 * Build a structurally valid JWT with the given payload claims.
 * Signature is fake — used for unit tests that parse the payload
 * (`parseJwtUnsafe`) without verification.
 */
function createFakeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${header}.${body}.fakesig`;
}

// ============================================
// Test Client Implementation
// ============================================

class TestClient extends MeshClient {
  // Track calls to onBeforeCall
  onBeforeCallCalled = false;
  onBeforeCallContext: any = null;

  // Override to track calls
  onBeforeCall(): void {
    this.onBeforeCallCalled = true;
    try {
      this.onBeforeCallContext = this.lmz.callContext;
    } catch {
      // callContext not available
    }
    super.onBeforeCall();
  }

  // Expose a mesh method for testing
  @mesh()
  handleMessage(text: string): string {
    return `Received: ${text}`;
  }

  // Capture a call's delivered outcome (value OR Error) for assertions. It is the call's result
  // handler continuation, which travels and comes back filled, so it needs no @mesh().
  #lastCallOutcome: any = undefined;
  #callOutcomeCount = 0;
  captureOutcome(resultOrError: any): void {
    this.#lastCallOutcome = resultOrError;
    this.#callOutcomeCount += 1;
  }
  getLastCallOutcome(): any {
    return this.#lastCallOutcome;
  }
  getCallOutcomeCount(): number {
    return this.#callOutcomeCount;
  }
  // Expose the protected test-only count for callAsync no-leak/cleanup assertions.
  getPendingAsyncCallCount(): number {
    return this.pendingAsyncCallCount();
  }
  // Expose the protected authed HTTP path, which a subclass's HTTP methods are built on.
  doAuthedFetch(url: string): Promise<Response> {
    return this.authedFetch(url);
  }

  // Non-mesh method for testing access control
  privateMethod(): string {
    return 'This should not be callable from mesh';
  }

  // ============================================
  // @mesh(guard) test helpers for Client
  // ============================================

  // Method with guard that checks for an 'admin' role in the caller's verified claims
  @mesh((instance: TestClient) => {
    const role = instance.lmz.callContext?.originAuth?.claims?.['role'];
    if (role !== 'admin') {
      throw new Error('Client Guard: admin role required');
    }
  })
  guardedClientAdminMethod(): string {
    return 'client-admin-only-result';
  }

  // Method with guard that checks for any authenticated user
  @mesh((instance: TestClient) => {
    const userId = instance.lmz.callContext?.originAuth?.sub;
    if (!userId) {
      throw new Error('Client Guard: authentication required');
    }
  })
  guardedClientAuthMethod(): string {
    return 'client-authenticated-result';
  }

  // Method with synchronous guard
  @mesh((instance: TestClient) => {
    const token = instance.lmz.callContext?.originAuth?.claims?.['token'];
    if (token !== 'valid-token') {
      throw new Error('Client Guard: valid token required');
    }
  })
  guardedClientMethod(): string {
    return 'client-guard-passed';
  }
}

// ============================================
// Tests
// ============================================


/**
 * The `response` frame a Gateway sends a Client for `sent`, the Client's own `call` frame: the
 * continuation it sent, filled with `value`, answered by the node it called.
 */
function responseFor(
  sent: { callId: string; loadId: string; handler: unknown },
  value: unknown,
  overrides: { loadId?: string; callId?: string } = {},
): string {
  return JSON.stringify({
    type: 'response',
    callId: overrides.callId ?? sent.callId,
    loadId: overrides.loadId ?? sent.loadId,
    chain: fillHandler(sent.handler, value, 'SOME_DO'),
    callContext: { callChain: [
      { type: 'LumenizeClient', bindingName: 'LUMENIZE_CLIENT_GATEWAY', instanceName: 'user.tab1' },
      { type: 'LumenizeDO', bindingName: 'SOME_DO', instanceName: 'instance1' },
    ] },
  });
}

describe('MeshClient', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  afterEach(() => {
    // Clean up any created clients
    createdWebSockets.forEach(ws => {
      if (ws.readyState === MockWebSocket.OPEN || ws.readyState === MockWebSocket.CONNECTING) {
        ws.readyState = MockWebSocket.CLOSED;
      }
    });
  });

  describe('Configuration', () => {
    // Omitting instanceName is covered by 'refreshes token via function / URL endpoint before
    // connecting', which also assert the name generated from the refreshed token's `sub`.

    it('throws when accessing lmz.instanceName before connected (auto-generate mode)', () => {
      const client = new TestClient({
        baseUrl: 'wss://example.com',
        WebSocket: createMockWebSocketClass(),
        refresh: '/auth/refresh-token',
      });

      expect(() => client.lmz.instanceName).toThrow(
        'instanceName is only available after connected state'
      );
      client.disconnect();
    });

    // MUTATION: leave the address out of `#handleConnectionStatus`, and the binding never arrives.
    it('names its host\'s binding once the host\'s connection_status reports its address, and not before', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(() => client.lmz.bindingName).toThrow('bindingName is only available once the host has accepted a connection');
      const ws = createdWebSockets[0];
      ws.simulateOpen();
      ws.simulateMessage(JSON.stringify({
        type: 'connection_status', subscriptionRequired: false, address: 'STAR/acme.crm.tenant1/user.tab1',
      }));
      expect(client.lmz.bindingName).toBe('STAR');
      expect(client.lmz.instanceName).toBe('user.tab1');
      client.disconnect();
    });

    it('exposes instanceName via lmz api', () => {
      const client = new TestClient({
        instanceName: 'alice.tab123',
        baseUrl: 'wss://example.com',
        WebSocket: createMockWebSocketClass(),
      });

      expect(client.lmz.instanceName).toBe('alice.tab123');
      client.disconnect();
    });

    it('exposes type as LumenizeClient', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        WebSocket: createMockWebSocketClass(),
      });

      expect(client.lmz.type).toBe('LumenizeClient');
      client.disconnect();
    });
  });

  describe('client.claims', () => {
    it('is null before any token is available', () => {
      const client = new TestClient({
        baseUrl: 'wss://example.com',
        WebSocket: createMockWebSocketClass(),
        refresh: '/auth/refresh-token',
      });

      expect(client.claims).toBeNull();
      client.disconnect();
    });

    it('is populated from initial accessToken in config', () => {
      const token = createFakeJwt({ sub: 'alice', aud: 'tenant-x', iat: 1700000000 });
      const client = new TestClient({
        instanceName: 'alice.tab1',
        baseUrl: 'wss://example.com',
        accessToken: token,
        WebSocket: createMockWebSocketClass(),
      });

      expect(client.claims).not.toBeNull();
      expect(client.claims?.sub).toBe('alice');
      expect(client.claims?.aud).toBe('tenant-x');
      expect(client.claims?.iat).toBe(1700000000);
      client.disconnect();
    });

    it('is populated after refresh via function', async () => {
      const token = createFakeJwt({ sub: 'bob', aud: 'tenant-y' });
      const client = new TestClient({
        baseUrl: 'wss://example.com',
        WebSocket: createMockWebSocketClass(),
        refresh: async () => ({ access_token: token }),
      });

      await new Promise(r => setTimeout(r, 10));

      expect(client.claims?.sub).toBe('bob');
      expect(client.claims?.aud).toBe('tenant-y');
      client.disconnect();
    });

    it('is frozen — payload cannot be mutated', () => {
      const token = createFakeJwt({ sub: 'carol' });
      const client = new TestClient({
        instanceName: 'carol.tab1',
        baseUrl: 'wss://example.com',
        accessToken: token,
        WebSocket: createMockWebSocketClass(),
      });

      expect(Object.isFrozen(client.claims)).toBe(true);
      client.disconnect();
    });
  });

  describe('URL Building', () => {
    it('converts https to wss', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'https://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(createdWebSockets[0].url).toContain('wss://example.com');
      client.disconnect();
    });

    it('converts http to ws', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'http://localhost:8787',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(createdWebSockets[0].url).toContain('ws://localhost:8787');
      client.disconnect();
    });

    it('builds the path from the instance alone, since the page\'s host names the node', () => {
      const client = new TestClient({
        instanceName: 'alice.tab123',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(createdWebSockets[0].url).toBe('wss://example.com/gateway/alice.tab123');
      client.disconnect();
    });

    it('includes lmz protocol', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(createdWebSockets[0].protocols).toContain('lmz.2');
      client.disconnect();
    });

    it('includes access token in protocol if provided', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'test-jwt-token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(createdWebSockets[0].protocols).toContain('lmz.access-token.test-jwt-token');
      client.disconnect();
    });
  });

  describe('Connection State', () => {
    it('starts in connecting state after construction', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(client.connectionState).toBe('connecting');
      client.disconnect();
    });

    it('transitions to connected on connection_status message', () => {
      const states: ConnectionState[] = [];
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
        onConnectionStateChange: (state) => states.push(state),
      });

      const ws = createdWebSockets[0];
      ws.simulateOpen();

      // Send connection_status message
      ws.simulateMessage(JSON.stringify({
        type: 'connection_status',
        subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
      }));

      expect(client.connectionState).toBe('connected');
      expect(states).toContain('connected');
      client.disconnect();
    });

    it('calls onSubscriptionRequired when subscriptionRequired is true', () => {
      let subscriptionRequiredCalled = false;
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
        onSubscriptionRequired: () => { subscriptionRequiredCalled = true; },
      });

      const ws = createdWebSockets[0];
      ws.simulateOpen();

      ws.simulateMessage(JSON.stringify({
        type: 'connection_status',
        subscriptionRequired: true, address: 'HOST_DO/host/user.tab1',
      }));

      expect(subscriptionRequiredCalled).toBe(true);
      client.disconnect();
    });

    it('a load\'s first connection establishes its subscriptions whatever the host reports, and a reconnect goes by the report', async () => {
      // A reloaded page keeps its tab's id, so inside the grace period its host reports nothing
      // lost, while the new load holds nothing. Mutation: go by the report on the first connection
      // too → the first count is 0 → red. Mutation: establish on every connection → the last is 2.
      let required = 0;
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
        onSubscriptionRequired: () => { required += 1; },
      });
      const status = JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' });
      const ws1 = createdWebSockets[0];
      ws1.simulateOpen();
      ws1.simulateMessage(status);
      expect(required).toBe(1);

      ws1.simulateClose(1006, 'Connection lost');
      client.connect();
      await new Promise((r) => setTimeout(r, 20));
      const ws2 = createdWebSockets[1];
      ws2.simulateOpen();
      ws2.simulateMessage(status);
      expect(client.connectionState).toBe('connected');
      expect(required).toBe(1);
      client.disconnect();
    });

    it('transitions to disconnected on disconnect()', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      client.disconnect();
      expect(client.connectionState).toBe('disconnected');
    });

    it('transitions to reconnecting after close', async () => {
      const states: ConnectionState[] = [];
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
        onConnectionStateChange: (state) => states.push(state),
      });

      const ws = createdWebSockets[0];
      ws.simulateClose(1006, 'Connection lost');

      expect(client.connectionState).toBe('reconnecting');
      expect(states).toContain('reconnecting');
      client.disconnect();
    });
  });

  describe('LoginRequiredError', () => {
    it('is thrown with correct properties', () => {
      const error = new LoginRequiredError('Test error', 4401, 'Token expired');

      expect(error.name).toBe('LoginRequiredError');
      expect(error.message).toBe('Test error');
      expect(error.code).toBe(4401);
      expect(error.reason).toBe('Token expired');
    });

    it('calls onLoginRequired on 4400 close code', () => {
      let loginRequiredError: LoginRequiredError | null = null;
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
        onLoginRequired: (error) => { loginRequiredError = error; },
      });

      const ws = createdWebSockets[0];
      ws.simulateClose(4400, 'No token provided');

      expect(loginRequiredError).not.toBeNull();
      expect(loginRequiredError!.code).toBe(4400);
      expect(client.connectionState).toBe('disconnected');
      client.disconnect();
    });

    it('calls onLoginRequired on 4403 close code', () => {
      let loginRequiredError: LoginRequiredError | null = null;
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
        onLoginRequired: (error) => { loginRequiredError = error; },
      });

      const ws = createdWebSockets[0];
      ws.simulateClose(4403, 'Invalid token signature');

      expect(loginRequiredError).not.toBeNull();
      expect(loginRequiredError!.code).toBe(4403);
      client.disconnect();
    });
  });

  describe('Continuations', () => {
    it('ctn() returns a continuation proxy', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      const ctn = client.ctn<TestClient>();

      // Should be able to chain methods and get type-safe continuations
      const chain = ctn.handleMessage('test');
      expect(chain).toBeDefined();

      client.disconnect();
    });
  });

  describe('callContext access', () => {
    it('throws when accessing callContext outside of handler', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      expect(() => client.lmz.callContext).toThrow(
        'Cannot access callContext outside of a mesh call'
      );
      client.disconnect();
    });

  });

  describe('Symbol.dispose', () => {
    it('disconnects when using "using" keyword simulation', () => {
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: 'token',
        WebSocket: createMockWebSocketClass(),
      });

      // Simulate what 'using' does
      client[Symbol.dispose]();

      expect(client.connectionState).toBe('disconnected');
    });
  });

  describe('clearAccessToken', () => {
    it('drops the in-memory token and claims so the next connect re-refreshes', async () => {
      // The mesh half of logout. disconnect() keeps the token (reconnect
      // works); clearAccessToken() forgets it — claims go null AND the next
      // connect() must call refresh again.
      let refreshCount = 0;
      const client = new TestClient({
        instanceName: 'user.tab1',
        baseUrl: 'wss://example.com',
        accessToken: createFakeJwt({ sub: 'user' }),
        WebSocket: createMockWebSocketClass(),
        refresh: async () => {
          refreshCount++;
          return { access_token: createFakeJwt({ sub: 'user', n: refreshCount }) };
        },
      });

      // accessToken supplied → claims populated, no refresh on initial connect.
      expect(client.claims).not.toBeNull();
      expect(refreshCount).toBe(0);

      client.disconnect();          // tear down; token + claims still held
      client.clearAccessToken();    // now forget them
      // Asserts the #claims = null line (without it, claims stays populated).
      expect(client.claims).toBeNull();

      // Asserts the #accessToken = null line: with the token gone, connect()
      // must re-refresh; if the token weren't cleared, #connectInternal skips
      // refresh and refreshCount stays 0.
      client.connect();
      await vi.waitFor(() => expect(refreshCount).toBe(1));

      client.disconnect();
    });
  });

  // The default onBeforeCall (client peer-guard) is covered by capable-of-failing INTEGRATION tests
  // in test/for-docs/calls/peer-guard.test.ts — the guard needs a real callChain, which #currentCallContext
  // (private) can't be faked into here. A prior placeholder unit test lived here but asserted nothing.
});

describe('Message Queue', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('queues messages when not connected', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    // WebSocket is connecting, not open yet
    expect(createdWebSockets[0].readyState).toBe(MockWebSocket.CONNECTING);

    // Make a call — it should be queued, not sent (not connected yet).
    client.lmz.call('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), client.ctn<TestClient>().handleMessage('outcome'));

    // Check no messages were sent yet
    expect(createdWebSockets[0].getSentMessages().length).toBe(0);

    client.disconnect();
  });

  it('flushes queue when connection_status is received', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    // Make a call while connecting
    client.lmz.call('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), client.ctn<TestClient>().handleMessage('outcome'));

    // Simulate connection
    const ws = createdWebSockets[0];
    ws.simulateOpen();

    // Send connection_status
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Now the queued message should have been sent
    expect(ws.getSentMessages().length).toBe(1);

    client.disconnect();
  });
});

describe('A call after the token lapsed', () => {
  beforeEach(() => { createdWebSockets = []; });
  afterEach(() => { vi.useRealTimers(); });

  it('is never sent on the stale socket — it is queued, the socket rotates, and the new socket delivers it', async () => {
    // Real timers keep flowing (the client's own awaits and the 10 ms waits below need them); only the
    // wall clock is jumped, which is what a lapse IS from the client's point of view.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const nowSec = () => Math.floor(Date.now() / 1000);
    let mints = 0;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      // First mint: 100 s of life, well outside the 30 s refresh-ahead window, so the connect does
      // not refresh. Every later mint is fresh again.
      refresh: async () => { mints++; return { access_token: createFakeJwt({ sub: 'user', exp: nowSec() + 100 }) }; },
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(mints).toBe(1);
    const stale = createdWebSockets[0];
    stale.simulateOpen();
    stale.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    expect(client.connectionState).toBe('connected');

    // The lapse: the token is 100 s past its exp, and the socket is still OPEN — exactly the state
    // an idle tab is in when the person comes back.
    vi.setSystemTime(Date.now() + 200_000);
    client.lmz.call('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), client.ctn<TestClient>().handleMessage('outcome'));

    // ⚠️ Never on the stale socket: the Gateway would 4401 it and drop the message at the door.
    expect(stale.getSentMessages().length).toBe(0);
    await new Promise((r) => setTimeout(r, 10));
    expect(mints).toBe(2);                                   // refreshed exactly once
    expect(createdWebSockets.length).toBe(2);                // a new socket, authenticated afresh
    expect(stale.readyState).toBe(MockWebSocket.CLOSING);    // the old one is being retired
    const fresh = createdWebSockets[1];
    expect(fresh.getSentMessages().length).toBe(0);          // nothing until the Gateway says ready

    fresh.simulateOpen();
    fresh.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    expect(fresh.getSentMessages().length).toBe(1);          // the lapsed call, delivered
    expect(stale.getSentMessages().length).toBe(0);          // and still never on the stale one
    client.disconnect();
  });
});

describe('Stale close from superseded socket', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('does not clobber new connection when old socket closes with 4409', () => {
    const states: ConnectionState[] = [];
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
      onConnectionStateChange: (state) => states.push(state),
    });

    // First WebSocket connects
    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));
    expect(client.connectionState).toBe('connected');

    // Simulate network drop — close fires, triggers reconnect
    ws1.simulateClose(1006, 'Connection lost');
    expect(client.connectionState).toBe('reconnecting');

    // Client reconnects — new WebSocket is created
    // (reconnect timer fires, creating ws2)
    // For unit test, manually trigger connect since timers are mocked
    client.connect();
    const ws2 = createdWebSockets[1];
    expect(ws2).toBeDefined();

    ws2.simulateOpen();
    ws2.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));
    expect(client.connectionState).toBe('connected');

    // Now the old socket's stale close event arrives (e.g., server sent 4409).
    // Before the fix, this would set this.#ws = null, clobbering ws2.
    ws1.simulateClose(4409, 'Superseded by new connection');

    // Connection should still be 'connected' — stale close must be ignored
    expect(client.connectionState).toBe('connected');

    client.disconnect();
  });

  it('still handles close normally when socket is current', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));
    expect(client.connectionState).toBe('connected');

    // Normal close on the current socket should still work
    ws1.simulateClose(1006, 'Connection lost');
    expect(client.connectionState).toBe('reconnecting');

    client.disconnect();
  });
});

describe('@mesh(guard) on MeshClient', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('guard is defined on decorated methods', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    // The guard methods should exist and be mesh-callable
    expect(typeof client.guardedClientAdminMethod).toBe('function');
    expect(typeof client.guardedClientAuthMethod).toBe('function');
    expect(typeof client.guardedClientMethod).toBe('function');

    client.disconnect();
  });

  // Note: Full guard execution tests require mesh integration which is tested
  // via the for-docs integration tests. The guard mechanism is shared across
  // all node types via ocan/execute.ts, and is thoroughly tested for LumenizeDO
  // in call-context.test.ts. The TestWorker guards are also tested there.
});

describe('Token refresh', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('refreshes token via function before connecting', async () => {
    let refreshCalled = false;
    const client = new TestClient({
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh: async () => {
        refreshCalled = true;
        return { access_token: createFakeJwt({ sub: 'user-from-refresh' }) };
      },
    });

    // Wait for async connect to complete (refresh + WebSocket creation)
    await new Promise(r => setTimeout(r, 10));

    expect(refreshCalled).toBe(true);
    // instanceName should be auto-generated from the JWT's sub claim
    expect(client.lmz.instanceName).toContain('user-from-refresh');
    expect(client.claims?.sub).toBe('user-from-refresh');
    client.disconnect();
  });

  it('refreshes token via URL endpoint before connecting', async () => {
    let fetchCalled = false;
    const client = new TestClient({
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh: '/auth/refresh-token',
      fetch: async (url, init) => {
        fetchCalled = true;
        expect(url).toBe('/auth/refresh-token');
        expect(init?.method).toBe('POST');
        return new Response(JSON.stringify({
          access_token: createFakeJwt({ sub: 'url-user' }),
        }));
      },
    });

    await new Promise(r => setTimeout(r, 10));

    expect(fetchCalled).toBe(true);
    expect(client.lmz.instanceName).toContain('url-user');
    expect(client.claims?.sub).toBe('url-user');
    client.disconnect();
  });

  it('handles token expiry close code (4401) by refreshing', async () => {
    let refreshCount = 0;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: createFakeJwt({ sub: 'user' }),
      WebSocket: createMockWebSocketClass(),
      refresh: async () => {
        refreshCount++;
        return { access_token: createFakeJwt({ sub: 'user', counter: refreshCount }) };
      },
    });

    // With accessToken provided, WS is created synchronously
    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));
    expect(client.connectionState).toBe('connected');

    // Simulate token expiry close — should trigger refresh + reconnect
    ws1.simulateClose(4401, 'Token expired');

    // Wait for refresh + reconnect
    await new Promise(r => setTimeout(r, 50));

    expect(refreshCount).toBeGreaterThanOrEqual(1);
    client.disconnect();
  });

  it('refreshes a token that EXPIRED while idle on reconnect (not only a missing one)', async () => {
    let refreshCount = 0;
    const past = Math.floor(Date.now() / 1000) - 60;
    const future = Math.floor(Date.now() / 1000) + 3600;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh: async () => {
        refreshCount++;
        // 1st mint is already-expired (simulates the access token aging out over a long idle);
        // the reconnect's refresh returns a fresh one so the retry can succeed.
        return { access_token: createFakeJwt({ sub: 'user', exp: refreshCount === 1 ? past : future }) };
      },
    });

    // First connect refreshes the missing token → `#claims.exp` is now in the PAST.
    await new Promise(r => setTimeout(r, 20));
    expect(refreshCount).toBe(1);
    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    expect(client.connectionState).toBe('connected');

    // Network drop → reconnect with a PRESENT-but-EXPIRED token. The client MUST refresh before the
    // WS upgrade — else the gateway rejects it ("bad response from the server") and #scheduleReconnect
    // loops forever with the same dead token (the chat-down-after-hours bug).
    ws1.simulateClose(1006, 'Connection lost');
    expect(client.connectionState).toBe('reconnecting');
    client.connect(); // trigger the reconnect now (timers mocked — mirrors the 4409 stale-close test)
    await new Promise(r => setTimeout(r, 20));

    // Capable-of-failing: the old `if (!#accessToken)` guard skipped the refresh because a token was
    // present, so refreshCount would stay 1 and the new socket would carry the expired token.
    expect(refreshCount).toBe(2);
    expect(createdWebSockets[1]).toBeDefined();
    client.disconnect();
  });

  it('force-refreshes ONCE on a reconnect failure even when the token looks fresh by exp (auth reject unreadable off the WS)', async () => {
    let refreshCount = 0;
    const future = Math.floor(Date.now() / 1000) + 3600;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh: async () => {
        refreshCount++;
        return { access_token: createFakeJwt({ sub: 'user', exp: future }) };
      },
    });

    // First connect refreshes the missing token → `#claims.exp` is FUTURE, so the token looks fresh.
    await new Promise(r => setTimeout(r, 20));
    expect(refreshCount).toBe(1);
    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    expect(client.connectionState).toBe('connected');

    // 1st drop (generic 1006 — the unreadable upgrade-reject the browser gives us): a single drop is
    // likely a transient blip, so the fresh-looking token is REUSED with no refresh.
    ws1.simulateClose(1006, 'bad response from the server');
    client.connect(); // trigger the scheduled reconnect now (mirrors the 4409 stale-close test)
    const ws2 = createdWebSockets[1];
    expect(ws2).toBeDefined();
    expect(refreshCount).toBe(1); // one drop isn't enough — token reused

    // 2nd consecutive failure: now the reconnect itself failed, so the token is the suspect (a
    // key-rotation / clock-skew / revocation reject that looks fresh by `exp`). Force-reauth once →
    // refresh before retrying.
    ws2.simulateClose(1006, 'bad response from the server');
    client.connect();
    await new Promise(r => setTimeout(r, 20));

    // Capable-of-failing: without the threshold-gated force-reauth, the fresh-looking token is reused
    // with no refresh, so refreshCount stays 1 (and the gateway keeps rejecting it — the loop).
    expect(refreshCount).toBe(2);
    client.disconnect();
  });

  // Only a 401 or 403 from the refresh says the session ended; a throw that is not a
  // LoginRequiredError is transient, as it is on a first connect.
  // Mutation: let any refresh failure after a 4401 stop the Client → onLoginRequired runs → red.
  it('a refresh that throws a plain Error after a 4401 close reconnects, with no onLoginRequired', async () => {
    let loginRequiredCalled = false;
    let refreshCallCount = 0;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'initial-token',
      WebSocket: createMockWebSocketClass(),
      refresh: async () => {
        refreshCallCount++;
        throw new Error('Refresh failed');
      },
      onLoginRequired: () => {
        loginRequiredCalled = true;
      },
    });

    // With accessToken provided, WS is created synchronously
    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Token expiry close triggers refresh, which fails
    ws1.simulateClose(4401, 'Token expired');

    await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'));
    expect(refreshCallCount).toBe(1);
    expect(loginRequiredCalled).toBe(false);
    client.disconnect();
  });
});

describe('Reconnection', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('schedules reconnect with exponential backoff', async () => {
    const states: ConnectionState[] = [];
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
      onConnectionStateChange: (state) => states.push(state),
    });

    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Close triggers reconnect scheduling
    ws1.simulateClose(1006, 'Connection lost');
    expect(client.connectionState).toBe('reconnecting');

    // After timeout fires, a new WS should be created
    // Wait for initial backoff (1s) + buffer
    await new Promise(r => setTimeout(r, 1200));

    expect(createdWebSockets.length).toBeGreaterThanOrEqual(2);
    client.disconnect();
  });

  // MUTATION: lengthen the delay with the jitter, or drop it, and the two Clients' reconnects move.
  it('spreads two Clients\' reconnects by the random source, shortening the backoff and never lengthening it', async () => {
    vi.useFakeTimers();
    try {
      const open = (instanceName: string, random: () => number) => {
        const client = new TestClient({
          instanceName, baseUrl: 'wss://example.com', accessToken: 'token', WebSocket: createMockWebSocketClass(), random,
        });
        const ws = createdWebSockets.at(-1)!;
        ws.simulateOpen();
        ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: `HOST_DO/host/${instanceName}` }));
        return { client, ws };
      };
      const a = open('user.a', () => 0);
      const b = open('user.b', () => 0.99);
      const sockets = () => ['user.a', 'user.b'].map((name) => createdWebSockets.filter((ws) => ws.url.includes(name)).length);
      a.ws.simulateClose(1006, 'Connection lost');
      b.ws.simulateClose(1006, 'Connection lost');
      await vi.advanceTimersByTimeAsync(499);
      expect(sockets()).toEqual([1, 1]);
      // A comes back at half the 1 s backoff, B just short of it, and neither later.
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets()).toEqual([2, 1]);
      await vi.advanceTimersByTimeAsync(494);
      expect(sockets()).toEqual([2, 1]);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets()).toEqual([2, 2]);
      a.client.disconnect();
      b.client.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it('calls onConnectionError on WebSocket error', () => {
    let errorCalled = false;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
      onConnectionError: () => { errorCalled = true; },
    });

    const ws = createdWebSockets[0];
    ws.simulateError();

    expect(errorCalled).toBe(true);
    client.disconnect();
  });

  it('connect() is no-op when already connected', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Should not create a new WebSocket
    client.connect();
    expect(createdWebSockets.length).toBe(1);

    client.disconnect();
  });
});

describe('Incoming calls from mesh', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('executes @mesh handler on incoming call and sends response', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Simulate incoming call from gateway
    const { preprocess: pp } = await import('@lumenize/structured-clone');
    ws.simulateMessage(JSON.stringify({
      type: 'incoming_call',
      callId: 'incoming-1',
      chain: pp([
        { type: 'get', key: 'handleMessage' },
        { type: 'apply', args: ['hello from mesh'] },
      ]),
      callContext: {
        callChain: [
          { type: 'LumenizeDO', bindingName: 'SOME_DO', instanceName: 'inst-1' },
        ],
      },
    }));

    // Wait for async handler
    await new Promise(r => setTimeout(r, 50));

    // Client should have sent an incoming_call_response
    const sentMessages = ws.getSentMessages();
    const responseMsg = sentMessages.find(m => {
      const parsed = JSON.parse(m);
      return parsed.type === 'incoming_call_response';
    });

    expect(responseMsg).toBeDefined();
    const parsed = JSON.parse(responseMsg!);
    expect(parsed.callId).toBe('incoming-1');
    expect(parsed.success).toBe(true);

    client.disconnect();
  });

  it('refuses a call from another client before decoding its chain', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    // A chain the decoder cannot read. Decoded first, the answer would be the decoder's TypeError
    // rather than the caller check's refusal.
    ws.simulateMessage(JSON.stringify({
      type: 'incoming_call',
      callId: 'peer-undecodable-1',
      chain: null,
      callContext: {
        callChain: [{ type: 'LumenizeClient', bindingName: 'LUMENIZE_CLIENT_GATEWAY', instanceName: 'peer.tab9' }],
      },
    }));

    const response = await vi.waitFor(() => {
      const raw = ws.getSentMessages().find((m) => JSON.parse(m).callId === 'peer-undecodable-1');
      expect(raw).toBeDefined();
      return JSON.parse(raw!);
    });
    expect(response.success).toBe(false);
    const { postprocess: pp } = await import('@lumenize/structured-clone');
    expect(pp(response.error).message).toMatch(/^Direct client-to-client calls are disabled by default/);
    client.disconnect();
  });

  it('sends error response when incoming call handler throws', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    const { preprocess: pp } = await import('@lumenize/structured-clone');
    // Call a method that doesn't exist — should fail
    ws.simulateMessage(JSON.stringify({
      type: 'incoming_call',
      callId: 'incoming-err-1',
      chain: pp([
        { type: 'get', key: 'nonExistentMethod' },
        { type: 'apply', args: [] },
      ]),
      callContext: {
        callChain: [
          { type: 'LumenizeDO', bindingName: 'SOME_DO', instanceName: 'inst-1' },
        ],
      },
    }));

    await new Promise(r => setTimeout(r, 50));

    const sentMessages = ws.getSentMessages();
    const responseMsg = sentMessages.find(m => {
      const parsed = JSON.parse(m);
      return parsed.type === 'incoming_call_response';
    });

    expect(responseMsg).toBeDefined();
    const parsed = JSON.parse(responseMsg!);
    expect(parsed.success).toBe(false);
    expect(parsed.error).toBeDefined();

    client.disconnect();
  });
});

// A refused or withdrawn call never leaves the client, so no Gateway or DO takes part: a mock socket
// held in CONNECTING is the whole fixture, and a running system would add nothing to observe
// (`.claude/rules/live.md` — the tier's pure-behaviour exception).
describe('Message queue overflow', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  const QUEUE_LIMIT = 1000;

  function disconnectedClient(): TestClient {
    return new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });
  }

  function fillQueue(client: TestClient): void {
    for (let i = 0; i < QUEUE_LIMIT; i++) {
      client.lmz.call('SOME_DO', 'instance1', (client.ctn() as any).someMethod(i), client.ctn<TestClient>().handleMessage('outcome'));
    }
  }

  function connect(): MockWebSocket {
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    return ws;
  }

  it('holds exactly 1000 calls while disconnected, and flushes them on connect', () => {
    const client = disconnectedClient();
    fillQueue(client);
    for (let i = 0; i < 50; i++) {
      client.lmz.call('SOME_DO', 'instance1', (client.ctn() as any).someMethod(i), client.ctn<TestClient>().handleMessage('outcome'));
    }

    const ws = connect();
    expect(ws.getSentMessages().length).toBe(QUEUE_LIMIT);

    client.disconnect();
  });

  it('a call past the limit runs its handler with a QuotaExceededError, before any socket opens', async () => {
    const client = disconnectedClient();
    fillQueue(client);

    const remote = (client.ctn() as any).someMethod('refused');
    let refusedId: string | undefined;
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote), {
      onSent: (id) => { refusedId = id; },
    });

    // Delivered on a later task, like a RESULT: a handler that retries on failure yields between
    // attempts instead of looping inside the call that was refused.
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(client.getCallOutcomeCount()).toBe(0);

    await vi.waitFor(() => {
      expect(client.getLastCallOutcome()).toBeInstanceOf(Error);
      expect(client.getLastCallOutcome().name).toBe('QuotaExceededError');
    });
    // A retry can help once the socket is back.
    expect(client.getLastCallOutcome().retryable).toBe(true);
    expect(client.getCallOutcomeCount()).toBe(1);

    // Refused, not queued: the flush carries the first 1000 calls and never this one.
    expect(refusedId).toBeDefined();
    const ws = connect();
    const sentIds = ws.getSentMessages().map((m) => JSON.parse(m).callId);
    expect(sentIds).toHaveLength(QUEUE_LIMIT);
    expect(sentIds).not.toContain(refusedId);

    client.disconnect();
  });

  it('a callAsync past the limit rejects with a QuotaExceededError, with no timeout to wait for', async () => {
    const client = disconnectedClient();
    fillQueue(client);

    // timeoutMs: 0 switches the timeout off, so the refusal is the only thing that can settle it.
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      timeoutMs: 0,
    });
    let outcome: unknown;
    p.then(() => { outcome = 'resolved'; }, (e) => { outcome = e; });

    // On a later task, not in the microtasks after the call: a caller that awaits and retries on
    // failure would otherwise never yield to the socket event that empties the queue.
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(outcome).toBeUndefined();

    await vi.waitFor(() => {
      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as Error).name).toBe('QuotaExceededError');
    });
    // Mutation: drop `retryable` from the queue's refusal → red.
    expect((outcome as { retryable?: boolean }).retryable).toBe(true);
    expect(client.getPendingAsyncCallCount()).toBe(0);

    client.disconnect();
  });

  it('a queued callAsync that times out leaves the queue, so it is never sent', async () => {
    const client = disconnectedClient();

    let timedOutId: string | undefined;
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      timeoutMs: 50,
      onSent: (id) => { timedOutId = id; },
    });
    // Positive control: a call queued beside it still goes out.
    client.lmz.call('SOME_DO', 'instance1', (client.ctn() as any).someMethod('kept'), client.ctn<TestClient>().handleMessage('outcome'));

    const reason = await p.catch((e) => e);
    expect(reason).toBeInstanceOf(Error);
    expect(reason.name).toBe('TimeoutError');

    expect(timedOutId).toBeDefined();
    const ws = connect();
    const sentIds = ws.getSentMessages().map((m) => JSON.parse(m).callId);
    expect(sentIds).toHaveLength(1);
    expect(sentIds).not.toContain(timedOutId);

    client.disconnect();
  });
});

describe('call() is one-way', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('sends call message without blocking', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // call() should not throw and should return void
    const remote = client.ctn<TestClient>().handleMessage('one-way');
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn<TestClient>().handleMessage('outcome'));

    // Message should have been sent
    expect(ws.getSentMessages().length).toBe(1);

    client.disconnect();
  });

  it('sends no call context in the frame — the Gateway builds all of it from the socket', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    client.lmz.call('SOME_DO', 'instance1', client.ctn<TestClient>().handleMessage('x'), client.ctn<TestClient>().handleMessage('outcome'));

    const frame = JSON.parse(ws.getSentMessages()[0]);
    expect(frame).not.toHaveProperty('callContext');

    client.disconnect();
  });

  it('offers no newChain on a client\'s call, callAsync or broadcast', () => {
    // The assertions here are the three directives, which `npm run type-check` enforces: each
    // reports itself unused, failing the check, if the option comes back. Every call a client
    // makes starts at the client, so there is nothing to start afresh.
    const typeChecksOnly = (client: TestClient) => {
      // @ts-expect-error a client's call takes no newChain
      client.lmz.call('SOME_DO', 'i', client.ctn<TestClient>().handleMessage('x'), client.ctn<TestClient>().handleMessage('y'), { newChain: true });
      // @ts-expect-error a client's callAsync takes no newChain
      void client.lmz.callAsync('SOME_DO', 'i', client.ctn<TestClient>().handleMessage('x'), { newChain: true });
      // @ts-expect-error a client's broadcast takes no newChain
      client.lmz.broadcast([], client.ctn<TestClient>().handleMessage('x'), { onResult: client.ctn<TestClient>().handleMessage('y'), newChain: true });
    };
    expect(typeof typeChecksOnly).toBe('function');
  });

  it('sends call with handler continuation', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    const remote = client.ctn<TestClient>().handleMessage('call-with-handler');
    const handler = client.ctn().handleMessage(remote);
    client.lmz.call('SOME_DO', 'instance1', remote, handler);

    // Message should have been sent
    expect(ws.getSentMessages().length).toBe(1);

    client.disconnect();
  });
});

describe('Message handling edge cases', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('handles invalid JSON in incoming message gracefully', () => {
    // @lumenize/debug routes all levels (including error) through console.debug,
    // and error() always outputs regardless of the DEBUG filter.
    const consoleSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Send invalid JSON — should not throw, just log the parse error
    expect(() => ws.simulateMessage('not valid json {{{')).not.toThrow();

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to parse Gateway message'),
    );

    consoleSpy.mockRestore();
    client.disconnect();
  });

  it('dispatches unknown Gateway message types to onUnknownMessage', () => {
    // The default onUnknownMessage warns via @lumenize/debug (filterable), but
    // the observable contract is that the frame is routed to onUnknownMessage,
    // which subclasses override to handle application-specific frames.
    const unknownMessages: any[] = [];
    class UnknownCapturingClient extends TestClient {
      onUnknownMessage(message: any): void {
        unknownMessages.push(message);
      }
    }

    const client = new UnknownCapturingClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Send a message with an unknown type
    ws.simulateMessage(JSON.stringify({ type: 'unknown_message_type' }));

    expect(unknownMessages).toEqual([{ type: 'unknown_message_type' }]);

    client.disconnect();
  });

  it('drops a response carrying another load\'s loadId, and runs one carrying its own', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));
    const sent = JSON.parse(ws.getSentMessages()[0]);

    // An answer meant for an earlier page load. Capable-of-failing: drop the loadId check and the
    // handler runs with 'stale'.
    ws.simulateMessage(responseFor(sent, 'stale', { loadId: 'another-load' }));
    // Its own answer, under a callId it never sent: it still runs, since this Client keeps nothing
    // per call. Capable-of-failing: drop answers whose callId it does not hold, and this stays unset.
    ws.simulateMessage(responseFor(sent, 'own-load', { callId: 'never-sent' }));

    await vi.waitFor(() => expect(client.getLastCallOutcome()).toBe('own-load'));
    expect(client.getCallOutcomeCount()).toBe(1);

    client.disconnect();
  });

  it('runs its handler from a response carrying the filled continuation', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    // The handler travels in the call frame and comes back filled; nothing is kept here per call.
    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));

    const sent = JSON.parse(ws.getSentMessages()[0]);
    expect(sent.loadId).toEqual(expect.any(String));
    expect(postprocess(sent.handler)).toEqual([
      { type: 'get', key: 'captureOutcome' },
      { type: 'apply', args: [expect.anything()] },
    ]);

    ws.simulateMessage(responseFor(sent, 'hello-result'));
    await vi.waitFor(() => { expect(client.getLastCallOutcome()).toBe('hello-result'); });
    expect(client.getCallOutcomeCount()).toBe(1);

    client.disconnect();
  });

  it('runs its handler with the Error from a response filled with one', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));

    const sent = JSON.parse(ws.getSentMessages()[0]);

    ws.simulateMessage(responseFor(sent, new Error('Something went wrong')));

    await vi.waitFor(() => {
      const outcome = client.getLastCallOutcome();
      expect(outcome).toBeInstanceOf(Error);
      expect(outcome.message).toBe('Something went wrong');
    });

    client.disconnect();
  });

  it('onErrorOnly travels in the call frame, for the node to honour', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    // The node skips the success fire-back, so the Client only has to say so. Capable-of-failing:
    // drop `onErrorOnly` from the frame and the node would fire every success back.
    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote), { onErrorOnly: true });
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));
    const [withFlag, without] = ws.getSentMessages().map((m) => JSON.parse(m));
    expect(withFlag.onErrorOnly).toBe(true);
    expect(without).not.toHaveProperty('onErrorOnly');

    client.disconnect();
  });

  it('offers no call without a result handler, and no broadcast without onResult', () => {
    // The assertions are the two directives, which `npm run type-check` enforces: each reports
    // itself unused, failing the check, if the handler becomes optional again.
    const typeChecksOnly = (client: TestClient) => {
      // @ts-expect-error every call names a result handler
      client.lmz.call('SOME_DO', 'i', client.ctn<TestClient>().handleMessage('x'));
      // @ts-expect-error every broadcast names onResult
      client.lmz.broadcast([], client.ctn<TestClient>().handleMessage('x'), {});
    };
    expect(typeof typeChecksOnly).toBe('function');
  });
});

describe('callAsync (client resilient awaitable)', () => {
  beforeEach(() => { createdWebSockets = []; });

  // Connect a TestClient over a mock socket and return both. Mirrors the connect boilerplate used
  // across this file (open → connection_status).
  function connectClient(): [TestClient, MockWebSocket] {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    return [client, ws];
  }

  it('resolves with the value on a success RESULT (settled by callId), then cleans up the entry', async () => {
    const [client, ws] = connectClient();

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod());
    const sent = JSON.parse(ws.getSentMessages()[0]);
    expect(client.getPendingAsyncCallCount()).toBe(1); // in-flight
    const callId = sent.callId;

    ws.simulateMessage(responseFor(sent, 'hello'));

    await expect(p).resolves.toBe('hello');
    // delete-on-delivery (no leak) — capable-of-failing: gut the delete and the count stays 1.
    expect(client.getPendingAsyncCallCount()).toBe(0);

    client.disconnect();
  });

  it('rejects with the reconstructed Error on an error RESULT ($error → Error)', async () => {
    const [client, ws] = connectClient();

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod());
    const sent = JSON.parse(ws.getSentMessages()[0]);

    ws.simulateMessage(responseFor(sent, new Error('boom')));

    await expect(p).rejects.toThrow('boom');
    expect(client.getPendingAsyncCallCount()).toBe(0);

    client.disconnect();
  });

  it('drops a duplicate RESULT for the same callId (dedup / no double-settle)', async () => {
    const [client, ws] = connectClient();

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod());
    const sent = JSON.parse(ws.getSentMessages()[0]);

    ws.simulateMessage(responseFor(sent, 'first'));
    await expect(p).resolves.toBe('first');
    // The entry was deleted on delivery → a duplicate RESULT finds nothing. Capable-of-failing on
    // the transient surface: without delete-on-delivery the count would still be 1 here.
    expect(client.getPendingAsyncCallCount()).toBe(0);

    expect(() => ws.simulateMessage(
      responseFor(sent, 'second'),
    )).not.toThrow();
    await expect(p).resolves.toBe('first'); // the settled value is immutable — 'second' cannot overwrite

    client.disconnect();
  });

  it('aborts the WAIT: rejects with signal.reason (AbortError), drops the entry, ignores a late RESULT', async () => {
    const [client, ws] = connectClient();

    const controller = new AbortController();
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      signal: controller.signal,
    });
    const sent = JSON.parse(ws.getSentMessages()[0]);
    expect(client.getPendingAsyncCallCount()).toBe(1);

    controller.abort();

    await expect(p).rejects.toThrow();
    const reason = await p.catch((e) => e);
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason.name).toBe('AbortError');
    // delete-on-abort — capable-of-failing on the transient surface: without the delete a late RESULT
    // would find the stale entry; with it the count is already 0 and the RESULT is dropped.
    expect(client.getPendingAsyncCallCount()).toBe(0);
    expect(() => ws.simulateMessage(
      responseFor(sent, 'too-late'),
    )).not.toThrow();

    client.disconnect();
  });

  it('a pre-aborted signal rejects immediately WITHOUT dispatching a CALL (matches fetch)', async () => {
    const [client, ws] = connectClient();

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      signal: AbortSignal.abort(),
    });

    await expect(p).rejects.toThrow();
    // Capable-of-failing: without the pre-aborted early-return a CALL would be dispatched.
    expect(ws.getSentMessages().length).toBe(0);
    expect(client.getPendingAsyncCallCount()).toBe(0);

    client.disconnect();
  });

  it('rejects with a TimeoutError when the built-in default timeout elapses', async () => {
    // Small REAL timeout — the mesh suite has no fake timers, and AbortSignal.timeout is a native
    // workerd primitive fake timers do not reliably patch (m1). Drive the pure-timeout path directly
    // through callAsync (no engine timer to confound it); never answer the RESULT.
    const [client] = connectClient();

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      timeoutMs: 40,
    });

    const reason = await p.catch((e) => e);
    expect(reason).toBeInstanceOf(Error);
    expect(reason.name).toBe('TimeoutError');
    // The call may have run, and a page decides whether to try again by this alone (ADR-026).
    // Mutation: `createTimeoutError` without `retryable` → red.
    expect(reason.retryable).toBe(true);
    // The Client's own Error, not the timeout signal's reason. workerd's reason carries
    // `retryable: true` too (measured 2026-12-01), a browser's does not, so only the message tells
    // them apart in this lane. Mutation: reject with `signal.reason` → red.
    expect(reason.message).toBe('No answer within 40 ms');
    expect(client.getPendingAsyncCallCount()).toBe(0);

    client.disconnect();
  });

  it('timeoutMs:0 disables the default timeout (no TimeoutError; still settles on a RESULT)', async () => {
    const [client, ws] = connectClient();

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      timeoutMs: 0,
    });
    const sent = JSON.parse(ws.getSentMessages()[0]);

    // Wait past a would-be short timeout to prove none was armed, then settle normally.
    await new Promise((r) => setTimeout(r, 60));
    expect(client.getPendingAsyncCallCount()).toBe(1); // still in-flight — no timeout fired
    ws.simulateMessage(responseFor(sent, 'ok'));
    await expect(p).resolves.toBe('ok');

    client.disconnect();
  });

  it('composes the caller signal WITH the default timeout (additive, AbortSignal.any) — either can reject', async () => {
    // Abort the caller signal while the timeout is far from elapsing: it must still reject, proving the
    // two are composed (not one replacing the other).
    const [client] = connectClient();
    const controller = new AbortController();
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      signal: controller.signal,
      timeoutMs: 30_000, // far from elapsing
    });
    controller.abort();
    const reason = await p.catch((e) => e);
    expect(reason.name).toBe('AbortError');

    client.disconnect();
  });

  it('removes the abort listener on a NORMAL (success) settle — no leak', async () => {
    const [client, ws] = connectClient();

    const controller = new AbortController();
    const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');
    // timeoutMs:0 so the signal is NOT wrapped by AbortSignal.any — the abort listener sits on
    // controller.signal directly, making the cleanup call observable here.
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      signal: controller.signal, timeoutMs: 0,
    });
    const sent = JSON.parse(ws.getSentMessages()[0]);

    ws.simulateMessage(responseFor(sent, 'ok'));
    await expect(p).resolves.toBe('ok');

    // "no leak" has no other observable end-state (a settled Promise no-ops a 2nd settle). Capable-of-
    // failing: gut the removeEventListener on the normal-settle branch of #handleCallResponse → red.
    expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));

    client.disconnect();
  });

  it('survives a WS reconnect — the RESULT re-resolves to the new socket and settles (client-heap)', async () => {
    // Test the CLIENT-heap re-settle: the #pendingAsyncCalls Promise survives the client's OWN socket
    // dropping + reconnecting. The parent Flow-C harness proves the Gateway re-resolution with no
    // client in the loop; this proves the client-heap half — the two are complementary.
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });
    const ws1 = createdWebSockets[0];
    ws1.simulateOpen();
    ws1.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod());
    const sent = JSON.parse(ws1.getSentMessages()[0]);

    // Socket drops → reconnect creates ws2 (the heap, and the pending Promise, survive).
    ws1.simulateClose(1006, 'Connection lost');
    expect(client.connectionState).toBe('reconnecting');
    client.connect(); // timers mocked in unit context — trigger the reconnect manually (as elsewhere)
    const ws2 = createdWebSockets[1];
    ws2.simulateOpen();
    ws2.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    expect(client.connectionState).toBe('connected');
    expect(client.getPendingAsyncCallCount()).toBe(1); // survived the reconnect

    // The Gateway re-resolves delivery to ws2 (the current socket). The Promise settles.
    ws2.simulateMessage(responseFor(sent, 'after-reconnect'));
    await expect(p).resolves.toBe('after-reconnect');

    client.disconnect();
  });

  // In this lane, as every test below to the disconnect one: each refusal is the Client's own, made
  // before anything is sent, so no running system has anything to add.
  // ADR-026: an awaitable never throws at the call. Mutation: drop the try around
  // `extractRemoteChain` → the call throws and this test reds on its first line.
  it('rejects, never throws, for a value that is no continuation', async () => {
    const [client, ws] = connectClient();
    let p!: Promise<unknown>;
    expect(() => { p = client.lmz.callAsync('SOME_DO', 'instance1', {} as any); }).not.toThrow();
    const reason = await p.catch((e: Error) => e) as Error;
    expect(reason.name).toBe('InvalidArgumentError');
    expect(reason.message).toMatch(/Invalid remoteContinuation/);
    // A bad argument fails the same way every time, so nothing says to retry it.
    expect('retryable' in reason).toBe(false);
    expect(ws.getSentMessages()).toHaveLength(0);
    expect(client.getPendingAsyncCallCount()).toBe(0);
    client.disconnect();
  });

  // Mutation: move `assertCrossable` out of the try → the call throws and this test reds.
  it('rejects, never throws, for a continuation whose argument cannot cross the mesh', async () => {
    const [client, ws] = connectClient();
    let p!: Promise<unknown>;
    expect(() => {
      p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(() => 1));
    }).not.toThrow();
    const reason = await p.catch((e: Error) => e) as Error;
    expect(reason.name).toBe('InvalidArgumentError');
    expect(reason.message).toMatch(/A function cannot cross the mesh/);
    expect('retryable' in reason).toBe(false);
    expect(ws.getSentMessages()).toHaveLength(0);
    expect(client.getPendingAsyncCallCount()).toBe(0);
    client.disconnect();
  });

  // Mutation: drop the try around `#sendCall` in `callAsync` → this rejects with `TypeError`, and its
  // entry waits for an answer that cannot come.
  it('rejects, never throws, for an argument no message can carry, and keeps no entry', async () => {
    const [client, ws] = connectClient();
    let p!: Promise<unknown>;
    expect(() => {
      p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(Symbol('x')), { timeoutMs: 0 });
    }).not.toThrow();
    const reason = await p.catch((e: Error) => e) as Error;
    expect([reason.name, 'retryable' in reason]).toEqual(['InvalidArgumentError', false]);
    expect(ws.getSentMessages()).toHaveLength(0);
    expect(client.getPendingAsyncCallCount()).toBe(0);
    client.disconnect();
  });

  // Options typed for `call` pass the type, which refuses only a literal `onErrorOnly`.
  // Mutation: forward `options.onErrorOnly` from `callAsync` again → the sent message carries it.
  it('never sends onErrorOnly, even from options typed for call', () => {
    const [client, ws] = connectClient();
    const forCall: { onErrorOnly?: boolean; timeoutMs?: number } = { onErrorOnly: true, timeoutMs: 0 };
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), forCall);
    p.catch(() => { /* settled by the disconnect below */ });
    const sent = ws.getSentMessages().map((m) => JSON.parse(m) as { onErrorOnly?: boolean });
    expect(sent.map((m) => m.onErrorOnly)).toEqual([undefined]);
    client.disconnect();
  });

  it('offers no onErrorOnly, which would leave the Promise to its timeout', () => {
    const [client] = connectClient();
    // A call that sends no answer on success could only settle by timing out: the type refuses it.
    // Mutation: type `callAsync`'s options as `ClientCallOptions` again → this directive is unused,
    // which fails `npm run type-check`.
    // @ts-expect-error onErrorOnly is not a callAsync option
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), { onErrorOnly: true, timeoutMs: 0 });
    p.catch(() => { /* settled by the disconnect below */ });
    client.disconnect();
    expect(p).toBeInstanceOf(Promise);
  });

  describe('an idempotent call is sent again on a new socket', () => {
    // Lose the socket, and let the reconnect come back under fake timers: open, then the host's
    // report. The 1 s backoff is the longest a first reconnect waits.
    async function reconnect(ws: MockWebSocket, subscriptionRequired = true): Promise<MockWebSocket> {
      ws.simulateClose(1006, 'Connection lost');
      await vi.advanceTimersByTimeAsync(1_000);
      const next = createdWebSockets.at(-1)!;
      expect(next).not.toBe(ws);
      next.simulateOpen();
      next.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired, address: 'HOST_DO/host/user.tab1' }));
      return next;
    }
    const callsOn = (ws: MockWebSocket) => ws.getSentMessages()
      .filter((m) => m.startsWith('{'))
      .map((m) => JSON.parse(m) as { type: string; callId: string; loadId: string; handler: unknown })
      .filter((m) => m.type === 'call');

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    // Mutation: drop `#resendIdempotentCalls` from the connection status → nothing goes again → red.
    // Mutation: keep `resend` for every call, not only an idempotent one → the plain call goes again → red.
    it('under the same callId, and its first answer settles it; a call not marked waits on', async () => {
      const [client, ws1] = connectClient();
      const read = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).read(), { idempotent: true, timeoutMs: 0 });
      const write = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).write(), { timeoutMs: 0 });
      write.catch(() => { /* settled by the disconnect below */ });
      const [readSent, writeSent] = callsOn(ws1);

      const ws2 = await reconnect(ws1);
      expect(callsOn(ws2).map((m) => m.callId)).toEqual([readSent.callId]);
      expect(callsOn(ws2)[0].handler).toEqual(readSent.handler);

      ws2.simulateMessage(responseFor(callsOn(ws2)[0], 'read again'));
      await expect(read).resolves.toBe('read again');
      // The answer to the first send, delivered late, finds nothing waiting.
      expect(() => ws2.simulateMessage(responseFor(readSent, 'first send'))).not.toThrow();
      expect(client.getPendingAsyncCallCount()).toBe(1);
      expect(writeSent.callId).not.toBe(readSent.callId);
      client.disconnect();
    });

    // A reconnect told nothing was lost goes too: a frame sent as the socket closed may never have
    // reached the host. Mutation: run the resend only on `subscriptionRequired` → red.
    it('on a reconnect told nothing was lost', async () => {
      const [client, ws1] = connectClient();
      const read = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).read(), { idempotent: true, timeoutMs: 0 });
      read.catch(() => { /* settled by the disconnect below */ });
      const ws2 = await reconnect(ws1, false);
      expect(callsOn(ws2).map((m) => m.callId)).toEqual([callsOn(ws1)[0].callId]);
      client.disconnect();
    });

    // A call made after the socket opened and before the host's report left on this socket already.
    // Mutation: drop the `sentOn === ws` skip → it goes twice on one socket → red.
    it('only when it left on an earlier socket', async () => {
      const [client, ws1] = connectClient();
      ws1.simulateClose(1006, 'Connection lost');
      await vi.advanceTimersByTimeAsync(1_000);
      const ws2 = createdWebSockets.at(-1)!;
      ws2.simulateOpen();
      const read = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).read(), { idempotent: true, timeoutMs: 0 });
      read.catch(() => { /* settled by the disconnect below */ });
      ws2.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: true, address: 'HOST_DO/host/user.tab1' }));
      expect(callsOn(ws2)).toHaveLength(1);
      client.disconnect();
    });

    // A call queued while the socket was down leaves once, in the flush, which records the socket.
    // Mutation: drop the flush's `sentOn` → the next reconnect does not send it again → red.
    it('when it waited in the queue, once per socket it outlives', async () => {
      const [client, ws1] = connectClient();
      ws1.simulateClose(1006, 'Connection lost');
      const read = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).read(), { idempotent: true, timeoutMs: 0 });
      read.catch(() => { /* settled by the disconnect below */ });
      await vi.advanceTimersByTimeAsync(1_000);
      const ws2 = createdWebSockets.at(-1)!;
      ws2.simulateOpen();
      ws2.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: true, address: 'HOST_DO/host/user.tab1' }));
      expect(callsOn(ws2)).toHaveLength(1);
      const ws3 = await reconnect(ws2);
      expect(callsOn(ws3).map((m) => m.callId)).toEqual([callsOn(ws2)[0].callId]);
      client.disconnect();
    });
  });

  it('rejects in-flight callAsync Promises on explicit disconnect (no hang)', async () => {
    const [client] = connectClient();
    const p = client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), {
      timeoutMs: 0, // disable the timeout so ONLY disconnect can settle it (capable-of-failing)
    });
    expect(client.getPendingAsyncCallCount()).toBe(1);
    client.disconnect();
    const reason = await p.catch((e) => e);
    // Mutation: hand `#stop` a plain `Error` again → the name is `Error` → red.
    expect(reason.name).toBe('AbortError');
    expect(reason.message).toMatch(/disconnected/);
    // A disconnect is the page's own doing, so nothing says to retry.
    expect('retryable' in reason).toBe(false);
    expect(client.getPendingAsyncCallCount()).toBe(0);
  });
});

describe('A Client\'s own awaitables reject with a named Error (ADR-026)', () => {
  beforeEach(() => { createdWebSockets = []; });

  // In this lane: a session with no profileId, a fetch with no response and a refresh that answers
  // 503 are states the real stack cannot be asked for on demand.
  function openClient(fetchFn?: typeof fetch): TestClient {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      refresh: 'https://platform.example/auth/refresh-token',
      WebSocket: createMockWebSocketClass(),
      ...(fetchFn ? { fetch: fetchFn } : {}),
    });
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    return client;
  }

  // Mutation: a plain `Error` at its profileId check → the name is `Error` → red.
  it('patchMyProfile on a session with no profileId rejects with InvalidArgumentError', async () => {
    const client = openClient();
    const reason = await client.patchMyProfile({ name: 'Pat' }).catch((e) => e);
    expect(reason.name).toBe('InvalidArgumentError');
    expect(reason.message).toMatch(/no profileId/);
    client.disconnect();
  });

  // A host that never pushes is a state the real stack cannot be asked for on demand.
  // Mutation: a plain `Error` in `awaitFirstPush`'s timer → red.
  it('a profile subscribe with no first push rejects its snapshot with a retryable TimeoutError', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
      subscribeTimeoutMs: 30,
    });
    using sub = client.subscribeProfile('profile-nobody-pushes');
    const reason = await sub.snapshot.catch((e: Error) => e) as Error & { retryable?: boolean };
    expect(reason.name).toBe('TimeoutError');
    expect(reason.retryable).toBe(true);
    expect(reason.message).toMatch(/never acknowledged/);
    client.disconnect();
  });

  // A name with no tab id cannot carry a child's. Mutation: a plain `Error` in `parentTabIdFrom` → red.
  it('impersonate from a Client named with no tab id rejects with InvalidArgumentError', async () => {
    const client = new TestClient({
      instanceName: 'user-without-a-tab',
      baseUrl: 'wss://example.com',
      accessToken: createFakeJwt({ sub: 'user', aud: 'acme' }),
      WebSocket: createMockWebSocketClass(),
    });
    const reason = await client.impersonate('someone-else').catch((e: Error) => e) as Error;
    expect(reason.name).toBe('InvalidArgumentError');
    expect(reason.message).toMatch(/Cannot derive a child name/);
    client.disconnect();
  });

  // Mutation: let `send`'s catch rethrow the fetch's own error → a TypeError → red.
  it('an authed fetch that gets no response rejects with a retryable NetworkError', async () => {
    const client = openClient((async () => { throw new TypeError('fetch failed'); }) as typeof fetch);
    const reason = await client.doAuthedFetch('https://platform.example/thing').catch((e) => e);
    expect(reason.name).toBe('NetworkError');
    expect(reason.retryable).toBe(true);
    expect(reason.cause).toBeInstanceOf(TypeError);
    client.disconnect();
  });

  // The 401 on the request makes the Client mint afresh; the refresh's own answer decides.
  // Mutation: throw a plain `Error` for a refresh's 5xx again → red.
  it.each([
    [503, 'NetworkError', true],
    [401, 'LoginRequiredError', undefined],
    [403, 'LoginRequiredError', undefined],
  ])('a refresh that answers %i rejects the authed fetch with %s', async (status, name, retryable) => {
    const refreshUrl = 'https://platform.example/auth/refresh-token';
    const client = openClient((async (url: string | URL | Request) =>
      String(url) === refreshUrl
        ? new Response('', { status })
        : new Response('', { status: 401 })) as typeof fetch);
    const reason = await client.doAuthedFetch('https://platform.example/thing').catch((e) => e);
    expect(reason.name).toBe(name);
    expect(reason.retryable).toBe(retryable);
    client.disconnect();
  });
});

// A session that ends under a running Client is reached on the real stack only by revoking its
// refresh; `client-outcome`'s /live limb drives that. Here each way the Client learns of it runs on
// its own, which the real stack cannot arrange on demand.
describe('A Client whose session ended, or whose host was deleted, stops (ADR-026)', () => {
  beforeEach(() => { createdWebSockets = []; });

  const STATUS = JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' });
  const REFRESH_URL = 'https://platform.example/auth/refresh-token';

  // Records, in order, each callback it hears, and how many calls still waited when onStopped ran.
  class StoppingClient extends TestClient {
    told: string[] = [];
    waitingWhenStopped = -1;
    override onStopped(error: Error): void {
      this.told.push(`stopped:${error.name}`);
      this.waitingWhenStopped = this.getPendingAsyncCallCount();
    }
    /** The subclass's own reason to stop, through the protected stop. */
    stopFor(error: Error): void {
      this.stop(error);
    }
  }

  function makeClient(config: Partial<MeshClientConfig> = {}): StoppingClient {
    const client: StoppingClient = new StoppingClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      onLoginRequired: (e) => client.told.push(`login:${e.code}`),
      onHostDeleted: (e) => client.told.push(`deleted:${e.name}`),
      onStopped: (e) => client.told.push(`config:${e.name}`),
      ...config,
    });
    return client;
  }

  function openClient(config: Partial<MeshClientConfig> = {}): [StoppingClient, MockWebSocket] {
    const client = makeClient({ accessToken: 'token', ...config });
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(STATUS);
    return [client, ws];
  }

  // A bounded wait, so a Client that queued the call instead of refusing it fails by name.
  function callSoon(client: StoppingClient, timeoutMs = 2000): Promise<any> {
    return client.lmz.callAsync('SOME_DO', 'instance1', (client.ctn() as any).someMethod(), { timeoutMs })
      .catch((e: unknown) => e);
  }

  // Mutation: the 4400/4403 branch only marks the Client disconnected → the waiting call times out → red.
  it('a 4403 close rejects a waiting call with its LoginRequiredError, before onLoginRequired runs', async () => {
    const [client, ws] = openClient();
    const waiting = callSoon(client);
    ws.simulateClose(4403, 'Invalid token signature');
    const reason = await waiting;
    expect(reason.name).toBe('LoginRequiredError');
    expect(reason.code).toBe(4403);
    expect('retryable' in reason).toBe(false);
    expect(client.told).toEqual(['stopped:LoginRequiredError', 'config:LoginRequiredError', 'login:4403']);
    expect(client.waitingWhenStopped).toBe(0);
    client.disconnect();
  });

  // Mutation: drop the refusal at the top of #sendOrQueue → the call is queued and times out → red.
  it('a call made after the stop is refused with the same error, and a plain call\'s handler hears it', async () => {
    const [client, ws] = openClient();
    ws.simulateClose(4400, 'No token provided');
    const stoppedWith = await callSoon(client, 200);
    expect(stoppedWith.name).toBe('LoginRequiredError');
    expect(stoppedWith.code).toBe(4400);

    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));
    await vi.waitFor(() => expect(client.getLastCallOutcome()).toBe(stoppedWith));
    expect(createdWebSockets.length).toBe(1);
    client.disconnect();
  });

  // Mutation: #connectInternal leaves #stoppedWith set → the call is refused → red.
  it('connect() clears the stop: a call made after it is sent on the new socket', async () => {
    const [client, ws] = openClient();
    ws.simulateClose(4403, 'Invalid token signature');
    client.connect();
    await vi.waitFor(() => expect(createdWebSockets[1]).toBeDefined());
    const answer = callSoon(client);
    const ws2 = createdWebSockets[1];
    ws2.simulateOpen();
    ws2.simulateMessage(STATUS);
    const sent = JSON.parse(ws2.getSentMessages().find((m) => m.includes('"type":"call"'))!);
    ws2.simulateMessage(responseFor(sent, 'after'));
    expect(await answer).toBe('after');
    client.disconnect();
  });

  // Mutation: #handleTokenExpired's catch only marks the Client disconnected, as it did → the waiting
  // call times out → red. Both statuses, as the refresh treats both as the end of a session.
  it.each([401, 403])('a refresh that answers %i after a 4401 close stops the Client the same way', async (status) => {
    const [client, ws] = openClient({
      refresh: REFRESH_URL,
      fetch: (async () => new Response('', { status })) as typeof fetch,
    });
    const waiting = callSoon(client);
    ws.simulateClose(4401, 'Token expired');
    const reason = await waiting;
    expect(reason.name).toBe('LoginRequiredError');
    expect(reason.code).toBe(status);
    expect(client.told).toEqual(['stopped:LoginRequiredError', 'config:LoginRequiredError', `login:${status}`]);
    expect((await callSoon(client, 200)).name).toBe('LoginRequiredError');
    client.disconnect();
  });

  // Mutation: the first connect's catch only marks the Client disconnected → the queued call times out → red.
  it('a call queued before a first connect whose refresh answers 401 rejects with the LoginRequiredError', async () => {
    const client = makeClient({
      refresh: REFRESH_URL,
      fetch: (async () => new Response('', { status: 401 })) as typeof fetch,
    });
    const reason = await callSoon(client);
    expect(reason.name).toBe('LoginRequiredError');
    expect(reason.code).toBe(401);
    expect(client.told).toEqual(['stopped:LoginRequiredError', 'config:LoginRequiredError', 'login:401']);
    expect(createdWebSockets.length).toBe(0);
    client.disconnect();
  });

  // A call queued before the stop is ended by it, as one made after is refused by it.
  // Mutation: #stopWith hands the queued calls nothing → the plain call's handler never hears → red.
  it('a plain call queued before the stop has its handler hear the error, and a queued callAsync rejects with it too', async () => {
    const client = makeClient({
      refresh: REFRESH_URL,
      fetch: (async () => new Response('', { status: 401 })) as typeof fetch,
    });
    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));
    const waiting = callSoon(client);
    const reason = await waiting;
    expect(reason.name).toBe('LoginRequiredError');
    await vi.waitFor(() => expect(client.getLastCallOutcome()).toBe(reason));
    expect(client.told).toEqual(['stopped:LoginRequiredError', 'config:LoginRequiredError', 'login:401']);
    expect(createdWebSockets.length).toBe(0);
    client.disconnect();
  });

  // A subclass of the published Client may declare a `stop` of its own, which TypeScript allows.
  // Mutation: the 4410 branch calls the overridable `stop` → the subclass's own takes the teardown
  // over, so the Client neither tears down nor stops → red.
  it('a 4410 close stops a Client whose subclass declares a stop of its own', async () => {
    class OwnStopClient extends StoppingClient {
      override stop(): void {
        this.told.push('own-stop');
      }
    }
    const client: OwnStopClient = new OwnStopClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      accessToken: 'token',
      onHostDeleted: (e) => client.told.push(`deleted:${e.name}`),
      onStopped: (e) => client.told.push(`config:${e.name}`),
    });
    const ws = createdWebSockets[0]!;
    ws.simulateOpen();
    ws.simulateMessage(STATUS);
    ws.simulateClose(4410, 'deleted');
    expect(client.told, 'the 4410 close must stop the Client whatever its subclass declares')
      .toEqual(['stopped:HostDeletedError', 'config:HostDeletedError', 'deleted:HostDeletedError']);
    expect((await callSoon(client, 200)).name).toBe('HostDeletedError');
    client.disconnect();
  });

  // Mutation: the 4410 branch calls #stop as it did → a later call is queued and times out → red.
  it('a 4410 close stops the Client: a later call is refused with HostDeletedError', async () => {
    const [client, ws] = openClient();
    ws.simulateClose(4410, 'deleted');
    expect(client.told).toEqual(['stopped:HostDeletedError', 'config:HostDeletedError', 'deleted:HostDeletedError']);
    expect((await callSoon(client, 200)).name).toBe('HostDeletedError');
    client.disconnect();
  });

  // A subclass stops for a reason of its own, as NebulaClient does when its catch-ups keep failing.
  // Mutation: `stop` calls #stopWith alone → the socket stays open, and its close schedules a
  // reconnect → red. Mutation: #stopWith leaves out the config's onStopped → red on `told`.
  it('a subclass\'s stop closes the socket and rejects every call with its Error, and the old socket\'s close brings nothing back', async () => {
    const [client, ws] = openClient();
    const waiting = callSoon(client);
    const reason = new Error('out of step');
    reason.name = 'OwnStop';
    client.stopFor(reason);
    expect(await waiting).toBe(reason);
    expect(client.told).toEqual(['stopped:OwnStop', 'config:OwnStop']);
    expect(ws.getCloseInfo(), 'the stop must close the socket it was connected on').toEqual({ code: 1000, reason: 'OwnStop' });
    ws.simulateClose(1006, 'gone');
    expect(client.connectionState, 'a close of the old socket may not schedule a reconnect').toBe('disconnected');
    expect(await callSoon(client, 200)).toBe(reason);
    expect(createdWebSockets.length).toBe(1);
    client.disconnect();
  });

  // disconnect() is the page choosing to stop, so it ends nothing a subclass holds for later.
  // Mutation: disconnect() calls #stopWith → onStopped runs → red.
  it('disconnect() does not call onStopped', () => {
    const [client] = openClient();
    client.disconnect();
    expect(client.told).toEqual([]);
  });
});

describe('Token refresh edge cases', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('falls back to the default refresh endpoint when none is configured', async () => {
    // No accessToken and no `refresh`: the constructor defaults `refresh` to the endpoint below,
    // so connect asks it for a token before opening any socket.
    const fetchFn = vi.fn(async () => new Response('Server error', { status: 500 }));
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      fetch: fetchFn,
    });

    await vi.waitFor(() => {
      expect(fetchFn).toHaveBeenCalled();
    });
    expect(fetchFn).toHaveBeenCalledWith('/auth/refresh-token', expect.objectContaining({ method: 'POST' }));
    expect(createdWebSockets.length).toBe(0);
    client.disconnect();
  });

  // Both terminal statuses, mirroring the mid-session 4400/4403 pair: the
  // first-connect path is now symmetric with the mid-session close path — a
  // 401 OR 403 from the refresh endpoint is a terminal auth failure, so
  // onLoginRequired fires and state goes 'disconnected'. The OLD behavior
  // swallowed the refresh throw into #scheduleReconnect (state 'reconnecting',
  // onLoginRequired never fired, factory `ready` hung forever). Parameterizing
  // over both statuses keeps the `|| response.status === 403` disjunct guarded:
  // dropping it would otherwise leave every probe green.
  it.each([401, 403])('first-connect refresh %d surfaces as terminal (onLoginRequired + disconnected), not reconnect', async (status) => {
    let loginErr: LoginRequiredError | null = null;
    const states: ConnectionState[] = [];
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      // No accessToken → first-connect calls #refreshToken before any WS exists.
      WebSocket: createMockWebSocketClass(),
      refresh: '/auth/refresh-token',
      fetch: async () => new Response('Auth failed', { status }),
      onLoginRequired: (e) => { loginErr = e; },
      onConnectionStateChange: (s) => states.push(s),
    });

    await vi.waitFor(() => {
      expect(loginErr).not.toBeNull();
    });
    expect(loginErr!.name).toBe('LoginRequiredError');
    expect(loginErr!.code).toBe(status);
    expect(client.connectionState).toBe('disconnected');
    // Capable-of-failing: the swallow-into-reconnect regression would push
    // 'reconnecting' and never reach a WS.
    expect(states).not.toContain('reconnecting');
    expect(createdWebSockets.length).toBe(0);

    client.disconnect();
  });

  it('first-connect refresh 500 is transient → reconnect, not login-required', async () => {
    // Companion to the 401 probe: only 401/403 are terminal. A 5xx is transient,
    // so we keep retrying with backoff and never fire onLoginRequired. This
    // catches a too-broad classification that would treat every non-ok as terminal.
    let loginCalled = false;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh: '/auth/refresh-token',
      fetch: async () => new Response('Server error', { status: 500 }),
      onLoginRequired: () => { loginCalled = true; },
    });

    await vi.waitFor(() => {
      expect(client.connectionState).toBe('reconnecting');
    });
    expect(loginCalled).toBe(false);

    client.disconnect();
  });

  it('retries without opening a socket when refresh returns no access_token', async () => {
    const refresh = vi.fn(async () => ({ access_token: '', sub: 'user' } as any));
    const client = new TestClient({
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh,
    });

    // An empty token is a transient failure, like a 5xx: retry with backoff, never connect.
    await vi.waitFor(() => {
      expect(client.connectionState).toBe('reconnecting');
    });
    expect(refresh).toHaveBeenCalled();
    expect(createdWebSockets.length).toBe(0);
    client.disconnect();
  });
});

describe('Disconnect cleanup', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  it('runs nothing that arrives after an explicit disconnect', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));

    const remote = (client.ctn() as any).someMethod();
    client.lmz.call('SOME_DO', 'instance1', remote, client.ctn().captureOutcome(remote));
    const sent = JSON.parse(ws.getSentMessages()[0]);

    // Explicit disconnect detaches the socket's handlers, so a late answer reaches nothing.
    client.disconnect();
    ws.simulateMessage(responseFor(sent, 'late'));
    await new Promise((r) => setTimeout(r, 50));
    expect(client.getLastCallOutcome()).toBeUndefined();
  });

  it('clears reconnect timer on disconnect', () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
    });

    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({
      type: 'connection_status',
      subscriptionRequired: false, address: 'HOST_DO/host/user.tab1',
    }));

    // Trigger reconnect scheduling
    ws.simulateClose(1006, 'Connection lost');
    expect(client.connectionState).toBe('reconnecting');

    // Disconnect should clear the reconnect timer
    client.disconnect();
    expect(client.connectionState).toBe('disconnected');
  });
});

describe('WebSocket heartbeat (keepalive)', () => {
  beforeEach(() => { createdWebSockets = []; });

  it('sends a keepalive ping on the interval while connected; pong does not disrupt', async () => {
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      accessToken: 'token',
      WebSocket: createMockWebSocketClass(),
      heartbeatIntervalMs: 20, // tiny so it fires within the test (prod default is 30s)
    });
    const ws = createdWebSockets[0];
    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ type: 'connection_status', subscriptionRequired: false, address: 'HOST_DO/host/user.tab1' }));
    expect(client.connectionState).toBe('connected');

    await new Promise(r => setTimeout(r, 75)); // a few intervals
    const pings = ws.getSentMessages().filter((m: string) => m === WS_HEARTBEAT_PING);
    // Capable-of-failing: without the heartbeat there are ZERO pings → a long quiet turn idle-drops
    // the WS and the completed turn's reply can't be delivered.
    expect(pings.length).toBeGreaterThanOrEqual(2);

    // The gateway's auto-pong is keepalive, not a mesh message — it must not disrupt the connection.
    ws.simulateMessage(WS_HEARTBEAT_PONG);
    expect(client.connectionState).toBe('connected');

    client.disconnect(); // stops the interval (no leaked timer)
  });
});

describe('A Client stopped while its first token is fetched', () => {
  beforeEach(() => {
    createdWebSockets = [];
  });

  // `disconnect()` lands while the connect awaits its refresh; the refresh then resolves. Mutation:
  // drop the `#stoppedOnPurpose` check after the awaits in `#connectInternal` → a socket opens for a
  // Client its app stopped.
  it('opens no socket once the refresh resolves', async () => {
    let resolveRefresh!: (t: { access_token: string }) => void;
    const client = new TestClient({
      instanceName: 'user.tab1',
      baseUrl: 'wss://example.com',
      WebSocket: createMockWebSocketClass(),
      refresh: () => new Promise((resolve) => { resolveRefresh = resolve; }),
    });
    await vi.waitFor(() => expect(resolveRefresh).toBeDefined());
    client.disconnect();
    resolveRefresh({ access_token: createFakeJwt({ sub: 'user', exp: Math.floor(Date.now() / 1000) + 900 }) });
    await new Promise((r) => setTimeout(r, 0));
    expect(createdWebSockets).toHaveLength(0);
    expect(client.connectionState).toBe('disconnected');
  });
});
