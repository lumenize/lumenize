/**
 * From tasks/archive/nebula-confine-admin-bypass.md — the DAG permission plane is confined to the
 * host it runs on, at three confinement points, each through `hasDominionOverHost`:
 *   1. `OrgTree.requirePermission` — the LIVE claim.
 *   2. `Subscriptions`' writer of a query row — the STORED verdict, which the agent's reply stream
 *      reads, since a chunk holds no token to check (confining only the live claim would leave
 *      that back door open).
 *   3. The one-time query read, `resources.queryCurrent` — the live claim again, since it stores nothing.
 * `evaluatePermissions` is NOT a confinement point — it takes no pattern and no host name; it consumes
 * whatever the store wrote. The loop is closed here by feeding the persisted bit into it.
 *
 * ⚠️ WHY A SYNTHETIC HOST as well as the real one. On a **star-tier leaf** host an admin's
 * `authScope` IS that exact id, so admission already implies the confined predicate and the
 * escalation CANNOT occur — written against a Star alone these assertions would be vacuously green.
 * So the first block constructs `OrgTree` directly on a **non-leaf** host name (`{u}.{g}`), and the
 * block after it runs the same escalation against the real non-leaf host, the Galaxy's plane.
 *
 * ⚠️ HOSTED IN A `Galaxy` DO, under a galaxy-shaped name, and every write and read goes through the
 * FIXTURE's instances, never the host's. The Galaxy's own plane keeps its own `OrgTree` with its
 * own cache, which `#invalidate()`s only on its own mutations, so a grant written through the
 * host's instance is invisible to the fixture's. Worse than a false red: `#requireNodeExists` runs
 * first, so a stale-cache miss throws `NodeNotFoundError` and a `toThrow` deny assertion would pass
 * for the WRONG reason.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { OrgTree, Resources, Subscriptions, Snapshots, ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import { MESSAGES_NODE_ID, DEFAULT_CHAT_ID, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import type { CallContext } from '@lumenize/mesh';
import type { QuerySubscriberRow, SyncPage, TransactionResult } from '@lumenize/resources';
import { Browser } from '@lumenize/testing';
import { universeAdminClient, createSubject, createInvitedClient, addressOfClient, pageOf, ORIGIN } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';

const CHAT_QUERY = {
  typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID },
};

const uniqueGalaxy = () => `cdp-${crypto.randomUUID().slice(0, 8)}.app`;

/** A synthetic CallContext carrying exactly the claim shape under test — plus the `profileId`
 *  every token carries, which a resource or query row cannot be written without. Each principal
 *  is on its own membership's host, so `aud`, the scope the verdicts read, is its `authScope`. */
function ctxFor(sub: string, access?: { admin?: boolean; authScope?: string }): CallContext {
  return { callChain: [], originAuth: { sub, claims: { aud: access?.authScope, access, profileId: `p-${sub}` } } } as any;
}

/**
 * Build an `OrgTree` (+ the registry's subscribe-time writers) on a real `ctx` inside a Galaxy
 * DO, with a NON-LEAF host name. `claims` is mutable so one fixture can re-issue calls as different
 * principals without rebuilding the tree — every write goes through THIS instance, so the cache
 * stays coherent (see the header warning).
 */
async function onNonLeafHost<T>(
  hostName: string,
  body: (h: {
    tree: OrgTree;
    subs: Subscriptions;
    as: (sub: string, access?: { admin?: boolean; authScope?: string }) => void;
  }) => T | Promise<T>,
): Promise<T> {
  const stub = (env as any).GALAXY.getByName(hostName);
  return (runInDurableObject as any)(stub, async (inst: any) => {
    let cc = ctxFor('nobody');
    const getCallContext = () => cc;
    const getHostName = () => hostName;
    // The parts as the plane builds them: `Snapshots` first, holding the tree's nodes.
    const snapshots: Snapshots = new Snapshots(inst.ctx, getCallContext, () => tree, () => '');
    const tree: OrgTree = new OrgTree(getCallContext, () => {}, getHostName, {
      current: () => snapshots.currentNodes() as never,
      currentSnapshots: () => snapshots.currentNodeSnapshots(),
      snapshotOf: (nodeId) => snapshots.currentNodeSnapshot(nodeId),
      latest: (resourceId) => snapshots.latestRow(resourceId),
      write: (nodeId, value, deleted) => snapshots.writeNode(nodeId, value, deleted),
    }, () => undefined);
    const subs = new Subscriptions(inst.ctx, getCallContext, getHostName);
    const as = (sub: string, access?: { admin?: boolean; authScope?: string }) => {
      cc = ctxFor(sub, access);
    };
    return body({ tree, subs, as });
  });
}

// The two principals the whole task turns on. Both are `admin: true`.
const COVERING = (g: string) => ({ scopeAdmin: true, authScope: `${g}` });   // reaches this host
const DESCENDANT = (g: string) => ({ scopeAdmin: true, authScope: `${g}.dev` }); // exact-star, does NOT

describe('the DAG permission plane is confined to its host', () => {
  describe('confinement point 1: requirePermission (live claim)', () => {
    it('a descendant-scope admin with NO DAG grant is DENIED on a non-leaf host', async () => {
      const g = uniqueGalaxy();
      await onNonLeafHost(g, ({ tree, as }) => {
        as('descendant-admin', DESCENDANT(g));
        // Pre-fix the bare `access.scopeAdmin` bit short-circuited before any DAG lookup and this
        // returned the sub. `{g}.dev` does not cover `{g}`, so the bypass must not apply.
        expect(() => tree.requirePermission(ROOT_NODE_ID, 'admin')).toThrow();
      });
    });

    it('a COVERING admin with no DAG grant still passes (the confinement is not over-tight)', async () => {
      const g = uniqueGalaxy();
      await onNonLeafHost(g, ({ tree, as }) => {
        as('covering-admin', COVERING(g));
        expect(tree.requirePermission(ROOT_NODE_ID, 'admin')).toBe('covering-admin');
      });
    });

    it('a NON-admin is byte-identical to before — denied without a grant, allowed with one', async () => {
      const g = uniqueGalaxy();
      await onNonLeafHost(g, ({ tree, as }) => {
        as('plain-user'); // no access claim at all — never entered the admin branch, pre or post
        expect(() => tree.requirePermission(ROOT_NODE_ID, 'read')).toThrow();
        as('covering-admin', COVERING(g));
        tree.setPermission(ROOT_NODE_ID, 'plain-user', 'read');
        as('plain-user');
        expect(tree.requirePermission(ROOT_NODE_ID, 'read')).toBe('plain-user');
      });
    });
  });

  describe('confinement point 2: the stored verdict (split by table — different admission paths)', () => {
    // `registerQuery` runs NO permission check at registration (it authorizes at
    // delivery), so the row is written for any caller and the stored bit is directly observable.
    it('a query row stores 0 for a descendant-scope admin and 1 for a covering one', async () => {
      const g = uniqueGalaxy();
      const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': 'p1' } };
      const { descendant, covering } = await onNonLeafHost(g, ({ subs, as }) => {
        as('descendant-admin', DESCENDANT(g));
        const d = subs.registerQuery(query, 'BINDING/client-d');
        as('covering-admin', COVERING(g));
        const c = subs.registerQuery(query, 'BINDING/client-c');
        return { descendant: d.row.dominionOverHost, covering: c.row.dominionOverHost };
      });
      // Pre-fix BOTH were 1 (the raw bit). The stored value is a verdict, not a claim.
      expect(descendant).toBe(0);
      expect(covering).toBe(1);
    });

    // The `Subscriptions` half — the deferred store-side assertion — now runs for REAL in
    // the integration block at the bottom of this file: the Galaxy chat plane is the
    // non-leaf host with an ontology this fixture could not stand up, so the granted
    // `.dev` admin's stored bit is asserted on the actual query row there.
  });

  describe('closing the loop on the consumer (evaluatePermissions)', () => {
    // `evaluatePermissions` consumes the STORED bit. Feeding the persisted value in is what makes
    // the store-side confinement observable end-to-end; asserting on this method standalone would
    // be vacuous, since it never sees a pattern.
    it('the persisted verdict drives evaluatePermissions: descendant denied, covering allowed', async () => {
      const g = uniqueGalaxy();
      const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': 'p1' } };
      const { dAllowed, cAllowed } = await onNonLeafHost(g, ({ tree, subs, as }) => {
        as('descendant-admin', DESCENDANT(g));
        const d = subs.registerQuery(query, 'BINDING/client-d');
        as('covering-admin', COVERING(g));
        const c = subs.registerQuery(query, 'BINDING/client-c');
        // Neither holds a DAG grant, so ONLY the stored verdict can allow them.
        const dEval = tree.evaluatePermissions([ROOT_NODE_ID], 'read', 'descendant-admin', Boolean(d.row.dominionOverHost));
        const cEval = tree.evaluatePermissions([ROOT_NODE_ID], 'read', 'covering-admin', Boolean(c.row.dominionOverHost));
        return { dAllowed: dEval.allowed.has(ROOT_NODE_ID), cAllowed: cEval.allowed.has(ROOT_NODE_ID) };
      });
      // Reverting the store-side confinement makes dAllowed true → this reds.
      expect(dAllowed).toBe(false);
      expect(cAllowed).toBe(true);
    });
  });

  // ─── The REAL non-leaf host — the Galaxy chat plane (integration) ─────────────
  //
  // The synthetic fixture above proves the predicates in isolation; these two run the
  // same escalation against the SHIPPED host: the collapsed Galaxy's chat data plane at
  // `{u}.{g}`, with its platform ontology installed and real invited identities. The
  // dangerous principal is the invite's own co-mint — a galaxy-tier invite mints the
  // `.dev` membership WITH `scopeAdmin` — so the fixture's admin bit comes from the
  // production mint path, not a hand-built claim.
  describe('the real non-leaf host — the Galaxy chat plane', () => {
    it('a {u}.{g}.dev-scoped ADMIN with no DAG grant is DENIED on the `messages` node; a grant opens exactly that door', async () => {
      const scope = `cab-${crypto.randomUUID().slice(0, 8)}.app`;
      const { client: admin, accessToken } = await universeAdminClient(
        StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
      );
      // Seed real content at the `messages` node (two model rounds: the seed turn + the
      // granted post's turn below), so the denial withholds something that exists.
      admin.callGalaxySeedChatScript(scope, [
        { choices: [{ message: { content: 'seeded', reasoning_content: '', tool_calls: [] } }] },
        { choices: [{ message: { content: 'granted reply', reasoning_content: '', tool_calls: [] } }] },
      ]);
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      using adminSub = admin.resources.subscribeCurrent(CHAT_QUERY); await adminSub.ready;
      await admin.postUserMessage('seed the thread');
      await vi.waitFor(() => expect(adminSub.resourceIds!.length).toBeGreaterThanOrEqual(2), { timeout: 15000 });

      // The escalation principal, via the REAL mint: invite at the galaxy → the co-minted
      // `{scope}.dev` membership carries scopeAdmin — then log in AT that `.dev` scope.
      const adminBrowser = new Browser();
      await createSubject(adminBrowser, scope, accessToken, 'devadmin@example.com');
      const { client: devAdmin, payload } = await createInvitedClient(
        StudioClientTest, new Browser(), `${scope}.dev`, `${scope}.dev`, 'devadmin@example.com',
        CHAT_MESSAGE_ONTOLOGY_VERSION,
      );
      // The fixture guard: the claim must BE the dangerous shape — the bare bit set, the
      // scope strictly below the host — or the denial below cannot fail for the right reason.
      expect(payload.access.scopeAdmin).toBe(true);
      expect(payload.access.authScope).toBe(`${scope}.dev`);

      // THE DOOR: pre-confinement the bare `scopeAdmin` bit short-circuited the DAG and
      // this post would have LANDED (`{scope}.dev` does not cover `{scope}`). Match the
      // MESSAGE — a boundary refusal and a DAG refusal are indistinguishable as booleans,
      // and the /permission/i match is itself proof the call passed the boundary (passage
      // admits the `.dev` caller upward as a tenant; disclosure is T4's, in chat-trigger).
      // Each post is a direct mesh call on the chat host: a Client's own `postUserMessage` goes to
      // the mesh node hosting its page, the `.dev` Star here, so only a raw caller has this shape.
      const postAtGalaxy = (content: string) => devAdmin.lmz.callAsync('GALAXY', scope,
        devAdmin.ctn<Galaxy>().resources.transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
          [crypto.randomUUID()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content } },
        })) as Promise<TransactionResult>;
      const refused = await postAtGalaxy('as the dev admin');
      expect(refused.ok).toBe(false);
      expect(Object.values((refused as { ok: false; errors: Record<string, { type: string }> }).errors)[0]!.type).toBe('permission');

      // POSITIVE CONTROL: a covering admin grants write at the `messages` node → the SAME
      // caller's SAME op lands — the refusal above was the DAG's and nothing else's.
      await admin.lmz.callAsync('GALAXY', scope,
        admin.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, payload.sub, 'write'));
      expect((await postAtGalaxy('now granted')).ok).toBe(true);

      admin[Symbol.dispose](); devAdmin[Symbol.dispose]();
    });

    it('Subscriptions stores 0 for a granted `.dev` admin on the real host — and 1 for the covering admin (the un-skipped store-side half)', async () => {
      const scope = `cab-${crypto.randomUUID().slice(0, 8)}.app`;
      const { client: admin, accessToken } = await universeAdminClient(
        StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
      );
      admin.callGalaxySeedChatScript(scope, [
        { choices: [{ message: { content: 'seeded', reasoning_content: '', tool_calls: [] } }] },
      ]);
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      using adminSub = admin.resources.subscribeCurrent(CHAT_QUERY); await adminSub.ready;
      const seeded = await admin.postUserMessage('seed the thread');
      await vi.waitFor(() => expect(adminSub.resourceIds!.length).toBeGreaterThanOrEqual(2), { timeout: 15000 });

      const adminBrowser = new Browser();
      await createSubject(adminBrowser, scope, accessToken, 'devadmin@example.com');
      const { client: devAdmin, payload } = await createInvitedClient(
        NebulaClientTest, new Browser(), `${scope}.dev`, `${scope}.dev`, 'devadmin@example.com',
        CHAT_MESSAGE_ONTOLOGY_VERSION,
      );
      await admin.lmz.callAsync('GALAXY', scope,
        admin.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, payload.sub, 'read'));

      // Both principals hold the chat's list, which holds the seeded Message: the covering admin
      // through `adminSub` above. The `.dev` admin is admitted by the grant; the covering admin by
      // dominion — so the stored verdicts must differ, which is what makes the 0 an assertion
      // rather than the column's default. The `.dev` leg is a DIRECT batch on the chat host: the
      // public `resources.*` API sends its batch to the session's own scope (aud-confinement), so
      // the convenience path cannot construct this caller — the escalation is a raw-caller shape
      // by nature, and the assertion below is server-side rows either way.
      const page = await devAdmin.lmz.callAsync('GALAXY', scope, devAdmin.ctn<Galaxy>().resources.sync(
        CHAT_MESSAGE_ONTOLOGY_VERSION, { subscriptions: [{ query: storedFormOf('current', CHAT_QUERY) }] })) as SyncPage;
      // Fixture guard: the grant admits it, so its row is written.
      expect(page.queries[storedHashOf('current', CHAT_QUERY)]).toBeDefined();
      expect(page.queries[storedHashOf('current', CHAT_QUERY)]).not.toHaveProperty('deniedNodes');
      expect(adminSub.resourceIds).toContain(seeded);

      type QueryRow = Pick<QuerySubscriberRow, 'clientAddress' | 'dominionOverHost'>;
      const rows: QueryRow[] = await (runInDurableObject as any)(
        (env as any).GALAXY.getByName(scope),
        (_i: any, c: any) => c.storage.sql.exec(
          `SELECT clientAddress, dominionOverHost FROM Subscriptions WHERE kind = 'query' AND topic = ?`, storedHashOf('current', CHAT_QUERY),
        ).toArray() as QueryRow[]);
      const devRow = rows.find((r) => r.clientAddress === addressOfClient(devAdmin));
      const adminRow = rows.find((r) => r.clientAddress === addressOfClient(admin));
      expect(devRow?.dominionOverHost).toBe(0); // admitted by the grant, NOT as admin
      expect(adminRow?.dominionOverHost).toBe(1); // the covering admin, as admin

      admin[Symbol.dispose](); devAdmin[Symbol.dispose]();
    });
  });

  // ─── The one-time query read: the verdict computed live, as a subscription stores it ───────
  //
  // `resources.queryCurrent` holds no row to store a verdict on, so it computes `hasDominionOverHost`
  // when it runs. These run against the Galaxy's chat plane for the reason the block above does:
  // the non-leaf host is where a descendant admin's bare bit and dominion come apart.
  describe('a one-time query read on the Galaxy chat plane', () => {
    // MUTATION: pass the bare `access.scopeAdmin` bit, and the descendant admin and the admin on
    // the `.dev` page read every Message.
    it('answers the host\'s admin every result, and a descendant admin, or the same admin from another host, only denied nodes', async () => {
      const scope = `cab-${crypto.randomUUID().slice(0, 8)}.app`;
      const adminBrowser = new Browser();
      const { client: admin, accessToken } = await universeAdminClient(
        StudioClientTest, adminBrowser, scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
      );
      admin.callGalaxySeedChatScript(scope, [
        { choices: [{ message: { content: 'seeded', reasoning_content: '', tool_calls: [] } }] },
      ]);
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      using adminSub = admin.resources.subscribeCurrent(CHAT_QUERY); await adminSub.ready;
      await admin.postUserMessage('seed the thread');
      await vi.waitFor(() => expect(adminSub.resourceIds!.length).toBeGreaterThanOrEqual(2), { timeout: 15000 });
      const query = (client: NebulaClientTest | StudioClientTest) => client.lmz.callAsync('GALAXY', scope,
        client.ctn<Galaxy>().resources.queryCurrent(CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_QUERY));

      // The host's admin: `aud` is the host, and no grant is held at the `messages` node.
      const own = await query(admin);
      // A subscription's ids carry no order, so both sides are sorted.
      expect(own.snapshots.map((s) => s.resourceId).sort()).toEqual([...adminSub.resourceIds!].sort());
      expect(own.deniedNodes).toBeUndefined();

      // An admin of `{scope}.dev`, the co-minted membership, holding no grant.
      await createSubject(new Browser(), scope, accessToken, 'devadmin@example.com');
      const { client: devAdmin, payload } = await createInvitedClient(
        NebulaClientTest, new Browser(), `${scope}.dev`, `${scope}.dev`, 'devadmin@example.com',
        CHAT_MESSAGE_ONTOLOGY_VERSION,
      );
      expect([payload.access.scopeAdmin, payload.access.authScope]).toEqual([true, `${scope}.dev`]);
      expect(await query(devAdmin)).toEqual({ snapshots: [], deniedNodes: [MESSAGES_NODE_ID] });

      // The host's own admin on the `.dev` page: the token's `aud` is `.dev`, so by the host rule
      // it holds no dominion over the Galaxy, and is answered as the descendant admin is.
      const ctx = adminBrowser.context(pageOf(`${scope}.dev`));
      const adminOnDev = new NebulaClientTest({
        baseUrl: pageOf(`${scope}.dev`), platformOrigin: ORIGIN, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
        fetch: ctx.fetch, WebSocket: ctx.WebSocket, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      });
      await vi.waitFor(() => expect(adminOnDev.connectionState).toBe('connected'));
      expect([adminOnDev.claims?.sub, adminOnDev.claims?.aud, adminOnDev.claims?.access.scopeAdmin])
        .toEqual([admin.claims?.sub, `${scope}.dev`, true]);
      expect(await query(adminOnDev)).toEqual({ snapshots: [], deniedNodes: [MESSAGES_NODE_ID] });

      admin[Symbol.dispose](); devAdmin[Symbol.dispose](); adminOnDev[Symbol.dispose]();
    });

    // No Client can send a chain without claims, and a node's own chain cannot name a query read
    // it would refuse for another reason first, so this builds the plane over a Galaxy's storage
    // with a call context that carries none. MUTATION: drop the claims check, and the read goes on
    // to the query, which this bare plane refuses for another reason.
    it('refuses a chain that carries no claims', async () => {
      const g = uniqueGalaxy();
      const refused = await (runInDurableObject as any)((env as any).GALAXY.getByName(g), (inst: any) => {
        const lmz = { callContext: { callChain: [] } as unknown as CallContext, instanceName: g };
        const plane = new Resources(inst.ctx, () => lmz as never, { current: () => null, bundleId: (v: string) => v, installer: () => undefined });
        try {
          plane.doQueryCurrent(CHAT_QUERY);
          return 'answered';
        } catch (e) {
          return (e as Error).message;
        }
      });
      expect(refused).toBe('Authentication required');
    });
  });
});
