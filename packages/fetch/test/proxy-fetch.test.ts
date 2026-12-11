/**
 * Integration tests for proxyFetch
 * 
 * Tests the two-hop DO-Worker architecture:
 * - Origin DO schedules alarm with continuation
 * - Worker executes fetch and calls back to origin DO
 * - Race condition between result delivery and timeout
 * - Atomic alarm cancellation ensures only one path wins
 */
import { describe, test, expect, beforeEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { parse, RequestSync, ResponseSync } from '@lumenize/structured-clone';
import { createTestEndpoints } from '@lumenize/test-endpoints';
import { FetchTimeoutError } from '@lumenize/fetch';

// Unique per-invocation local-DO instance name. These suites hit the deployed
// test-endpoints worker over the web, so a cold start can flake an attempt;
// CI runs with `vitest --retry`, and a retry re-runs the test body — so without
// a fresh DO each call, a late callback from the prior attempt would leave
// callCount at 2 ("expected 2 to be 1"). uniq() gives every (re)run its own DO.
const uniq = (base: string) => `${base}-${crypto.randomUUID()}`;

/**
 * ⏸️ **PARKED — the proxy round trip stops working by DECISION, not by defect.**
 *
 * `svc.fetch.__handleProxyFetchResult(reqId, result)` is the one chain that opened on `svc` and
 * crossed a hop, and `svc` is no longer a wire entry: the exemption that let it through was the
 * hole a remote caller walked to read `env`, run arbitrary SQL, or reach an undecorated method on
 * the host. `@lumenize/fetch` is all but deprecated and nobody runs it in production, so it does
 * not get new framework surface built to keep it working.
 *
 * ⚠️ **Skipped rather than deleted, because revival is live rather than theoretical.** The package
 * comes back if it ever supports streaming — the one case where proxying a fetch through a Worker
 * genuinely saves money — and a deleted suite would have to be rewritten from nothing to prove the
 * revived path. The break is flagged for the next release in `tasks/roadmap-backlog.md` § *Lumenize Mesh*.
 *
 * ⓘ The package's ALARM/timeout path is untouched and still covered: it reaches the same method
 * through a locally-authored chain, which the entry rule's carve-out permits. And
 * `svc-is-not-an-entry.test.ts` stays ACTIVE — those limbs assert the RULE, not the package.
 */
describe.skip('proxyFetch - Basic Flow', () => {
  test('makes successful fetch and delivers result via worker callback', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('test'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'simple-test');
    const url = testEndpoints.buildUrl('/uuid');
    
    // Default 30s alarm timeout is plenty for this fast request
    const reqId = await stub.fetchDataSimple(url);
    
    // Wait for result to arrive (external network call needs longer timeout)
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    }, { timeout: 15000 });  // headroom for deployed-worker cold starts

    const result = parse(serialized);
    expect(result).toBeInstanceOf(ResponseSync);
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.json()).toHaveProperty('uuid');

    // Should be called exactly once (not double-executed)
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });

  test('fetches with RequestSync including headers and body', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('request-sync-test'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'request-sync-test');
    const url = testEndpoints.buildUrl('/echo');

    const reqId = await stub.fetchDataSimpleWithRequestSync(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Custom-Header': 'test-value'
        },
        body: { message: 'Hello from RequestSync' }
      }
    );

    // External network call needs longer timeout
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    }, { timeout: 15000 });  // headroom for deployed-worker cold starts

    const result = parse(serialized);
    expect(result).toBeInstanceOf(ResponseSync);
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    
    const body = result.json();
    expect(body.json).toEqual({ message: 'Hello from RequestSync' });
    expect(body.headers['x-custom-header']).toBe('test-value');
    expect(body.headers['content-type']).toBe('application/json');
    
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });

  test('handles fetch timeout via alarm when worker delivery is simulated to fail', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('timeout-test'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'timeout-test');
    const url = testEndpoints.buildUrl('/uuid');  // Any endpoint is fine, we're simulating delivery failure
    
    // Use very short timeout and simulate delivery failure
    const reqId = await stub.fetchDataSimpleWithOptions(
      url, 
      { 
        timeout: 100,
        testMode: { 
          simulateDeliveryFailure: true,
          alarmTimeoutOverride: 100  // Short timeout for test
        }
      }
    );
    
    // Trigger timeout alarm and wait for result
    await stub.triggerAlarmsHelper();
    
    // Wait for result to be stored (local alarm trigger, default timeout is fine)
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    });

    const result = parse(serialized!);
    expect(result).toBeInstanceOf(FetchTimeoutError);
    expect((result as FetchTimeoutError).url).toContain('/uuid');
    expect((result as FetchTimeoutError).message).toContain('Fetch timeout');

    // Should be called exactly once via timeout
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });

  test('idempotency: result delivery wins race, timeout becomes noop', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('race-test-1'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'race-test-1');
    const url = testEndpoints.buildUrl('/uuid');
    
    // Default 30s alarm timeout is plenty for this fast request
    const reqId = await stub.fetchDataSimple(url);
    
    // Wait for result to arrive (external network call needs longer timeout)
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    }, { timeout: 15000 });  // headroom for deployed-worker cold starts

    // Check result was delivered by worker
    const result = parse(serialized);
    expect(result).toBeInstanceOf(ResponseSync);
    expect(result.status).toBe(200);
    
    // Now try to trigger alarm (should be noop as alarm was cancelled)
    await stub.triggerAlarmsHelper();
    
    // Should still have only 1 call (worker delivery), not 2
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });

  test('idempotency: timeout wins race, result delivery becomes noop', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('race-test-2'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'race-test-2');
    const url = testEndpoints.buildUrl('/delay/1000');
    
    const reqId = await stub.fetchDataSimpleWithOptions(
      url,
      { 
        timeout: 100,
        testMode: { 
          simulateDeliveryFailure: true,  // Worker won't deliver
          alarmTimeoutOverride: 100
        }
      }
    );
    
    // Trigger alarm immediately (timeout wins)
    await stub.triggerAlarmsHelper();
    
    // Wait for timeout error to be delivered (local alarm trigger, default timeout is fine)
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    });

    const result = parse(serialized);
    expect(result).toBeInstanceOf(FetchTimeoutError);

    // Worker callback would have been attempted (if not for simulateDeliveryFailure)
    // but alarm is already gone, so it would have been a noop
    // Since we simulated delivery failure, we can check the noop flag

    // Should have only 1 call (timeout), not 2
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });
});

describe.skip('proxyFetch - Error Handling', () => {
  test('receives ResponseSync (not Error) for HTTP 404', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('http-404-test'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'http-404-test');
    const url = testEndpoints.buildUrl('/status/404');
    
    const reqId = await stub.fetchDataSimple(url);
    
    // External network call needs longer timeout
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    }, { timeout: 15000 });  // headroom for deployed-worker cold starts

    const result = parse(serialized);
    expect(result).toBeInstanceOf(ResponseSync);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(404);
    expect(result.statusText).toBe('Not Found');
    
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });

  test('handles fetch errors gracefully', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('error-test'));
    await stub.clearResults();
    const url = 'https://definitely-does-not-exist-12345.invalid';
    
    // Default 30s alarm timeout is plenty (error happens immediately)
    const reqId = await stub.fetchDataSimple(url);
    
    // Wait for error to be stored (DNS failure is fast, default timeout is fine)
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    });

    const result = parse(serialized);
    expect(result).toBeInstanceOf(Error);

    // Should be called exactly once
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });

  test('handles fetch timeout via AbortController', async () => {
    const stub = env.TEST_SIMPLE_DO.getByName(uniq('abort-test'));
    await stub.clearResults();
    const testEndpoints = createTestEndpoints(env.TEST_TOKEN, env.TEST_ENDPOINTS_URL, 'abort-test');
    const url = testEndpoints.buildUrl('/delay/10000');  // 10 second delay

    // 500ms fetch timeout triggers AbortController
    // Alarm set much higher so AbortController definitely fires first
    const reqId = await stub.fetchDataSimpleWithOptions(url, {
      timeout: 500,
      testMode: { alarmTimeoutOverride: 30000 }
    });

    // Wait for abort error to be stored (500ms abort timeout, default waitFor timeout is fine)
    const serialized = await vi.waitFor(async () => {
      const r = await stub.getResult(url);
      expect(r).toBeDefined();
      return r;
    });

    const result = parse(serialized);
    expect(result).toBeInstanceOf(Error);
    expect(result).not.toBeInstanceOf(FetchTimeoutError);  // AbortController error, not alarm timeout
    expect((result as Error).message.toLowerCase()).toContain('abort');

    // Should be called exactly once
    const callCount = await stub.getCallCount(url);
    expect(callCount).toBe(1);
  });
});

