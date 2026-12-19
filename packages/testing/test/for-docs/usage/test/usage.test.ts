// The examples in website/docs/testing/usage.md, each block checked against this
// file by @check-example. The page carries the prose, so a change here that
// alters a shown block must change the page too. The mini-app is laid out as a
// user's project would be: src/index.ts, test/test-harness.ts,
// test/wrangler.jsonc and vitest.config.js are each shown whole on the page.

import { it, expect, vi } from 'vitest';
import { createTestingClient, Browser } from '@lumenize/testing';
import { MyDO } from '../src';

it('shows basic 5-step test', async () => {
  // 1. Create RPC testing client and Browser instance
  using client = createTestingClient<typeof MyDO>('MY_DO', '5-step');
  const browser = new Browser();

  // 2. Pre-populate storage via RPC to call async KV API
  await client.ctx.storage.put('count', 10);

  // 3. Make a fetch and RPC call to increment
  const resp = await browser.fetch('https://test.com/my-do/5-step/increment');
  const rpcResult = await client.increment();

  // 4. Confirm that results are as expected
  expect(await resp.text()).toBe('11');
  expect(rpcResult).toBe(12);  // Notice this is a number not a string

  // 5. Verify that storage is correct via RPC
  expect(await client.ctx.storage.kv.get('count')).toBe(12);
});

it('shows testing WebSocket functionality', async () => {
  // Create RPC client to inspect server-side WebSocket state
  using client = createTestingClient<typeof MyDO>('MY_DO', 'test-ws');

  // Create WebSocket client
  const WebSocket = new Browser().WebSocket;
  
  // Create a WebSocket and wait for it to open
  const ws = new WebSocket('wss://test.com/my-do/test-ws', ['a', 'b']) as any;
  let wsOpened = false
  ws.onopen = () => wsOpened = true;
  await vi.waitFor(() => expect(wsOpened).toBe(true));

  // Verify the selected protocol matches what server chose
  expect(ws.protocol).toBe('b');

  // Send 'increment' message and verify response
  let incrementResponse: string | null = null;
  ws.onmessage = (event: any) => {
    incrementResponse = event.data;
  };
  ws.send('increment');
  await vi.waitFor(() => expect(incrementResponse).toBe('1'));
  
  // Access getWebSockets using tag that matches DO instance name. Inspect a
  // socket while it is open: once a close completes it is no longer listed.
  const webSocketsOnServer = await client.ctx.getWebSockets('test-ws');
  expect(webSocketsOnServer.length).toBe(1);

  // Assert on ws attachment
  const { deserializeAttachment } = webSocketsOnServer[0];
  const attachment = await deserializeAttachment();
  expect(attachment).toMatchObject({
    name: 'test-ws',  // From URL path: /my-do/test-ws
    headers: expect.objectContaining({
      'upgrade': 'websocket',
      'sec-websocket-protocol': 'a, b'
    })
  });

  // Trigger server-initiated close and verify close event
  let closeCode: number | null = null;
  ws.onclose = (event: any) => {
    closeCode = event.code;
  };
  ws.send('test-server-close');
  await vi.waitFor(() => expect(expect(closeCode).toBe(4001)));

  // Tests ctx.setWebSocketAutoResponse w/ new connection to the same DO
  const ws2 = new WebSocket('wss://test.com/my-do/test-ws') as any;
  let autoResponseReceived = false;
  let ws2Opened = false;
  ws2.onopen = () => ws2Opened = true;
  await vi.waitFor(() => expect(ws2Opened).toBe(true));
  
  ws2.send('ar-ping');
  ws2.onmessage = async (event: any) => {
    expect(event.data).toBe('ar-pong');
    autoResponseReceived = true;
  };
  await vi.waitFor(() => expect(autoResponseReceived).toBe(true));

  ws.close();
});

it('shows RPC working with StructuredClone types', async () => {
  using client = createTestingClient<typeof MyDO>('MY_DO', 'sc');

  // Map (and all StructuredClone types) works with storage
  const testMap = new Map<string, any>([['key1', 'value1'], ['key2', 42]]);
  await client.ctx.storage.kv.put('testMap', testMap);
  const retrievedMap = await client.ctx.storage.kv.get('testMap');
  expect(retrievedMap).toEqual(testMap);
  
  // Map (and all StructuredClone types) also works with custom method echo()
  const echoedMap = await client.echo(testMap);
  expect(echoedMap).toEqual(testMap);

  // Set
  const testSet = new Set<any>([1, 2, 3, 'four']);
  expect(await client.echo(testSet)).toEqual(testSet);

  // Date
  const testDate = new Date('2025-10-12T12:00:00Z');
  expect(await client.echo(testDate)).toEqual(testDate);

  // Circular reference
  const circular: any = { name: 'circular' };
  circular.self = circular;
  expect(await client.echo(circular)).toEqual(circular);
});

it('shows cookie sharing between fetch and WebSocket', async () => {
  // Create client and browser instances
  using client = createTestingClient<typeof MyDO>('MY_DO', 'cookies');
  const browser = new Browser();
  
  // Login via fetch - sets session cookie
  await browser.fetch('https://test.com/login?user=test');
  
  // Verify cookie was stored in the browser
  expect(browser.getCookie('token')).toBe('abc123');
  
  // Manually add additional cookies - domain is inferred from first fetch
  browser.setCookie('extra', 'manual-value');
  
  // Make another fetch request - gets BOTH cookies automatically
  const res = await browser.fetch('https://test.com/protected-cookie-echo');
  const text = await res.text();
  expect(text).toContain('token=abc123');       // From login
  expect(text).toContain('extra=manual-value'); // Manually added
  
  // WebSocket connection also gets BOTH cookies automatically!
  const ws = new browser.WebSocket('wss://test.com/my-do/cookies') as any;
  
  let wsOpened = false;
  ws.onopen = () => { wsOpened = true; };
  
  await vi.waitFor(() => expect(wsOpened).toBe(true));
  
  // Verify server received the cookies in the WebSocket upgrade request
  const wsList = await client.ctx.getWebSockets('cookies');
  const attachment = await wsList[0].deserializeAttachment();
  expect(attachment.headers.cookie).toContain('token=abc123');
  expect(attachment.headers.cookie).toContain('extra=manual-value');
  
  ws.close();
});

it('shows testing Origin validation using browser.context()', async () => {
  const browser = new Browser();
  
  // Create a context with Origin header
  const context = browser.context('https://safe.com');
  
  // WebSocket upgrade includes Origin header
  const ws = new context.WebSocket('wss://safe.com/cors/my-do/ws-test') as any;
  let wsOpened = false;
  ws.onopen = () => { wsOpened = true; };
  await vi.waitFor(() => expect(wsOpened).toBe(true));
  // Note: browser standard WebSocket doesn't have request/response properties, 
  // but they're useful for debugging and asserting.
  expect(ws.request.headers.get('Origin')).toBe('https://safe.com');
  const acaoHeader = ws.response.headers.get('Access-Control-Allow-Origin');
  expect(acaoHeader).toBe('https://safe.com');
  ws.close();
  
  // HTTP request also includes Origin header - allowed
  let res = await context.fetch('https://safe.com/cors/my-do/test/increment');
  const acaoHeaderFromFetch = res.headers.get('Access-Control-Allow-Origin');
  expect(acaoHeaderFromFetch).toBe('https://safe.com');
  
  // Now let's test a blocked Origin evil.com

  // Set up: Pre-populate count to verify DO is never called
  using client = createTestingClient<typeof MyDO>('MY_DO', 'blocked');
  await client.ctx.storage.put('count', 42);

  // Blocked origin - server rejects with 403 without CORS headers
  // Browser.context().fetch validates CORS headers and throws TypeError
  // when CORS validation fails, just like a real browser would
  const pg = browser.context('https://evil.com');
  
  // Expect TypeError due to CORS error
  await expect(async () => {
    await pg.fetch('https://safe.com/cors/my-do/blocked/increment');
  }).rejects.toThrow(TypeError);
  await expect(async () => {
    await pg.fetch('https://safe.com/cors/my-do/blocked/increment');
  }).rejects.toThrow('CORS error');
  
  // Verify DO was never called - count is still 42 (not 43)
  const count = await client.ctx.storage.get('count');
  expect(count).toBe(42);
});

it('shows testing CORS preflight OPTIONS requests', async () => {
  const browser = new Browser();
  const appContext = browser.context('https://app.example.com');

  // Common requestOptions will trigger preflight if cross-origin
  const requestOptions = { headers: { 'X-Custom-Header': 'test-value' }};
  
  // Same-origin - no preflight needed even with custom header
  await appContext.fetch(
    'https://app.example.com/my-do/preflight/increment', 
    requestOptions
  );
  expect(appContext.lastPreflight).toBeNull(); // No preflight for same-origin
  
  // Cross-origin with custom header - triggers automatic preflight!
  const postResponse = await appContext.fetch(
    'https://safe.com/cors/my-do/preflight/increment',
    requestOptions
  );
  expect(appContext.lastPreflight?.success).toBe(true);  // preflight succeeded
  expect(postResponse.ok).toBe(true);  // request worked
  expect(postResponse.headers.get('Access-Control-Allow-Origin'))
    .toBe('https://app.example.com');  // CORS header reflects the origin
  
  // Cross-origin from disallowed evil.com - preflight fails!
  const evilContext = browser.context('https://evil.com');
  await expect(async () => {
    await evilContext.fetch(
      'https://safe.com/cors/my-do/preflight/increment',
      requestOptions
    );
  }).rejects.toThrow('CORS error');
  expect(evilContext.lastPreflight?.success).toBe(false);  // preflight failed
});

it('shows DO inspection and function discovery using __asObject()', async () => {
  using client = createTestingClient<typeof MyDO>('MY_DO', 'asObject');

  const instanceAsObject = await client.__asObject?.();
  
  expect(instanceAsObject).toMatchObject({
    // DO methods are discoverable
    increment: "increment [Function]",
    
    // DurableObjectState context with complete API
    ctx: {
      storage: {
        get: "get [Function]",
        // ... other storage methods available
        sql: {
          databaseSize: expect.any(Number), // Assert on non-function properties
          // ... other ctx.sql methods
        },
        kv: {
          get: "get [Function]",
          // ... other storage methods available
        },
      },
      getWebSockets: "getWebSockets [Function]",
      // ... other ctx methods available
    },
    
    // Environment object with DO bindings
    env: {
      MY_DO: {
        getByName: "getByName [Function]",
        // ... other binding methods available
      },
      // ... other environment bindings available
    }
  });
});

it('requires await for even non-async function calls', async () => {
  using client = createTestingClient<typeof MyDO>('MY_DO', 'quirks');

  // All calls require await even if the function is not async

  // Using `async ctx.storage.put(...)` requires await in both RPC and the DO
  await client.ctx.storage.put('key', 'value');

  // Using non-async `ctx.storage.kv.get(...)`
  // does not require await in DO but does in RPC
  const asyncResult = await client.ctx.storage.kv.get('key');
  expect(asyncResult).toBe('value');
  
  // Property access can be chained and destructured (returns a new Proxy)
  // We call this object chaining and nesting (OCAN) and it allows you to
  // do multiple operations with one round trip over the network.
  // See: https://lumenize.com/docs/rpc/operation-chaining-and-nesting
  const storage = client.ctx.storage;
  const { sql } = storage;
  
  // Static properties can be accessed directly but still require await
  expect(typeof (await sql.databaseSize)).toBe('number');
  
  // __asObject() is only callable from the root client, not nested proxies
  // and it returns the complete nested structure as plain data
  const fullObject = await client.__asObject?.();
  
  // No `await` needed to access nested static properties from __asObject()
  expect(typeof fullObject.ctx.storage.sql.databaseSize).toBe('number');
  expect(fullObject.ctx.storage.sql.databaseSize).toBe(await sql.databaseSize);
});

