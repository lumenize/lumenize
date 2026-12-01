/**
 * Factory connection-lifecycle — ONE narrative real-chromium / real-WS test.
 *
 * Per the magic-link e2e convention (one slow email bootstrap amortized over
 * many sequential steps, destructive step last), this single test strings
 * together what would otherwise be four separate real-Star tests:
 *
 *   1. CONNECTIVITY + bundle regression — `@lumenize/resources/frontend` bundles
 *      for real chromium (Vite would fail on any transitive cloudflare:workers /
 *      node:async_hooks import), the factory connects through Studio's vite to a real
 *      Star, and `ready` resolves with claims populated + `lmz.connection` connected.
 *   2. PATH 4 — mid-session drop → reconnect: `connected`→`reconnecting`→`connected`;
 *      `lastConnectedAt` never cleared while reconnecting; banner state is
 *      `reconnecting`, NOT a fresh `connecting` flash (the four states stay distinct).
 *   3. The org tree survives the reconnect: after reconnecting, a `client.orgTree`
 *      mutation still reaches `store.resources._OrgNode`, which the page holds as the
 *      tree's query. End-to-end resilience, not an isolation of the catch-up: the
 *      query's row persists across a bare disconnect, and isolating it needs a second
 *      actor mutating while this client is down, which one page cannot be. The
 *      baseline `tree-in-the-store` and `resubscribe-on-signal` cover those.
 *   4. PATH 5 — mid-session terminal (finale, destructive): the token is cleared
 *      (real "expired" precursor) and the refresh is revoked, so the reconnect's
 *      refresh 401s → terminal `LoginRequiredError` → `onLoginRequired` + state
 *      `disconnected` (NOT stuck `reconnecting`). `ready` (resolved in step 1)
 *      must NOT re-settle (the factory's `readySettled` guard).
 *
 * The drop is the synthetic-close `drop()` (drives the client's `#handleClose`
 * → reconnect). CDP network-offline was rejected: it severs the
 * browser↔vitest-server channel and hangs the run (see ws-disconnect.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import { ROOT_NODE_ID } from '@lumenize/resources/frontend';
import { bootstrapFactory, pageEndpoints, PAGE_STAR } from './factory-harness';
import { OntologyAdminClient } from './ontology-admin';
import { recordingWebSocket, refresh401AfterFlag } from './ws-disconnect';

/** The labels of the tree's nodes a store holds, as its `_OrgNode` resources. */
function nodeLabels(store: { resources: Record<string, unknown> }): string[] {
  const nodes = (store.resources._OrgNode ?? {}) as Record<string, { value?: { label: string } }>;
  return Object.values(nodes).filter((n) => n.value).map((n) => n.value!.label);
}

describe('factory connection lifecycle (real chromium, real WS)', () => {
  it('connect → reconnect → orgTree-after-reconnect → terminal, in one session', async () => {
    const rec = recordingWebSocket();
    let revoked = false;
    const transitions: string[] = [];
    let loginRequiredCount = 0;

    // The page holds the tree as a query, which names the page's version, so the Star runs one,
    // as every Star a page reaches does.
    const { baseUrl, platformOrigin } = pageEndpoints();
    const admin = new OntologyAdminClient({ baseUrl, platformOrigin, ontologyVersion: 'v1' });
    await vi.waitFor(() => expect(admin.connectionState).toBe('connected'), { timeout: 15000 });
    admin.callStarInstallOntology(PAGE_STAR, { version: 'v1', types: 'interface todo { title: string }' });
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true), { timeout: 10000 });
    admin[Symbol.dispose]();

    const { client, store, ready, dispose } = bootstrapFactory({
      WebSocket: rec.WebSocket,
      fetch: refresh401AfterFlag(() => revoked),
      onConnectionStateChange: (s) => transitions.push(s),
      onLoginRequired: () => { loginRequiredCount++; },
    });

    try {
      // ── Step 1: connectivity + bundle regression ──────────────────────────
      await ready;
      let readyRejected = false;
      ready.catch(() => { readyRejected = true; }); // already settled → must never reject
      expect(client.claims?.sub).toBeTruthy();
      await vi.waitFor(() => expect(store.lmz.connection.state).toBe('connected'), { timeout: 10000 });
      expect(store.lmz.connection.connected).toBe(true);
      expect(store.lmz.connection.lastConnectedAt).toBeTypeOf('number');
      // The factory opened the tree's query, so the root is in the store.
      await vi.waitFor(() => expect(nodeLabels(store)).toContain('Root'), { timeout: 10000 });

      // ── Step 2: mid-session drop → reconnect (path 4) ─────────────────────
      const lastConnectedBefore = store.lmz.connection.lastConnectedAt as number;
      const socketsBefore = rec.count();
      transitions.length = 0; // only post-drop transitions matter for the conflation guard
      rec.drop();
      // 'reconnecting' (not cleared): lastConnectedAt holds its pre-drop value
      // while reconnecting. Both asserted in one tick to avoid a TOCTOU.
      await vi.waitFor(() => {
        expect(store.lmz.connection.state).toBe('reconnecting');
        expect(store.lmz.connection.lastConnectedAt).toBe(lastConnectedBefore);
      }, { timeout: 10000 });
      // Reconnects on a NEW socket.
      await vi.waitFor(() => expect(store.lmz.connection.state).toBe('connected'), { timeout: 15000 });
      expect(rec.count()).toBeGreaterThan(socketsBefore);
      expect(store.lmz.connection.connected).toBe(true);
      // Conflation guard: a reconnect uses 'reconnecting', never a 'connecting' flash.
      expect(transitions).toContain('reconnecting');
      expect(transitions).not.toContain('connecting');
      expect(transitions.at(-1)).toBe('connected');

      // ── Step 3: orgTree still delivers after the reconnect ────────────────
      const slug = `team-${crypto.randomUUID().slice(0, 8)}`;
      await client.orgTree.ensureNode(crypto.randomUUID(), ROOT_NODE_ID, slug, 'AfterReconnect');
      await vi.waitFor(() => {
        expect(nodeLabels(store)).toContain('AfterReconnect');
      }, { timeout: 10000 });

      // ── Step 4: mid-session terminal (finale, destructive) ────────────────
      // Clear the token (so the reconnect re-refreshes) + revoke the session (so
      // that refresh 401s). The reconnect then surfaces a terminal LoginRequired.
      revoked = true;
      client.clearAccessToken();
      rec.drop();
      await vi.waitFor(() => expect(store.lmz.connection.state).toBe('disconnected'), { timeout: 15000 });
      expect(loginRequiredCount).toBeGreaterThanOrEqual(1);
      expect(store.lmz.connection.state).toBe('disconnected'); // NOT stuck 'reconnecting'
      // no-double-settle: ready resolved in step 1 and must still be resolved.
      await expect(ready).resolves.toBeUndefined();
      expect(readyRejected).toBe(false);
    } finally {
      await dispose();
    }
  });
});
