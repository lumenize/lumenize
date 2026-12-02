/**
 * What a permission change does to a subscriber, now that the server re-runs nothing on one.
 *
 * A subscribe the caller cannot read rejects, and a subscription that loses `read` ends (ADR-026).
 * A revoke ends a live query at once, since the host re-checks its rows at a grant change. A grant
 * brings nothing back: the page subscribes again, and the new subscription reads. The
 * demote-self-heal case at the end stays on the query row's stored dominion verdict: it is derived
 * per subscribe-time token, so a non-admin token stores 0 and is denied.
 *
 * The grant and revoke limbs drive the public API (`client.resources.*`), never a `callStar*`
 * initiator, because what the client holds after each is part of what they test.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID, canonicalQueryHash, ORG_TREE_QUERY } from '@lumenize/resources';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, DEFAULT_CHAT_ID } from '@lumenize/nebula';
import type { TransactionResult, QuerySubscriberRow, QueryDescriptor, Snapshot } from '@lumenize/resources';
import { createNebulaClient } from '@lumenize/resources/frontend';
import {
  adminClientAt, universeAdminClient, createInvitedClient, createPlatformAdminClient, browserLogin, createSubject, ORIGIN, pageOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';

const VERSION = 'v1';
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');
const CHAT_QUERY: QueryDescriptor = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
const uniqueUniverse = () => `c2p-${crypto.randomUUID().slice(0, 8)}`;

async function waitForResult(c: NebulaClientTest) { await vi.waitFor(() => expect(c.callCompleted).toBe(true)); }
async function waitForSuccess(c: NebulaClientTest) { await waitForResult(c); expect(c.lastError).toBeUndefined(); return c.lastResult; }
async function admin(star: string) {
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  a.client.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await waitForResult(a.client);
  return a;
}
async function commit(c: NebulaClientTest, star: string, ops: Record<string, any>) {
  c.callStarTransaction(star, VERSION, ops);
  const r = await waitForSuccess(c) as TransactionResult;
  if (!r.ok) throw new Error('expected commit ok: ' + JSON.stringify(r));
  return r.validFrom;
}
async function nextPush(c: NebulaClientTest, prev: number) {
  await vi.waitFor(() => expect(c.queryUpdateCount).toBeGreaterThan(prev));
}

/** A Star whose `priv` node holds one Child of `P` the member cannot read, and the member invited. */
async function privateChild() {
  const star = `${uniqueUniverse()}.app.tenant-a`;
  const { client: a, accessToken } = await admin(star);
  const P = crypto.randomUUID();
  const priv = crypto.randomUUID();
  await a.orgTree.ensureNode(priv, ROOT_NODE_ID, 'priv', 'Priv');
  const c1 = crypto.randomUUID();
  await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: priv, value: { parent: P, label: 'c1' } } });
  const adminBrowser = new Browser();
  await createSubject(adminBrowser, star, accessToken, 'coach@example.com');
  // The query reads under `priv`, the node the member is denied and is later granted.
  const query: QueryDescriptor = { typeName: 'Child', nodeId: priv, filter: { 'value.parent': P } };
  return { star, a, P, priv, c1, query };
}

describe('a permission change and a query subscriber', () => {
  /** The Error's name and node, or `'resolved'` when the Promise resolved. */
  const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);

  // MUTATIONS: ask again when the tree shows the grant → the refused handles fill → red. Leave
  // the store entry's `error` when a readable answer arrives → the entry keeps it → red.
  it('watching the tree: a grant brings back nothing refused, and subscribing again reads the query\'s ids and the resource', async () => {
    const { star, a, priv, c1, query } = await privateChild();
    const browser = new Browser();
    const { payload } = await browserLogin(browser, star, 'coach@example.com', star);
    const ctx = browser.context(pageOf(star));
    const member = createNebulaClient({
      baseUrl: pageOf(star), platformOrigin: ORIGIN, ontologyVersion: VERSION,
      fetch: ctx.fetch, WebSocket: ctx.WebSocket,
      sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    await member.ready;
    await member.client.orgTree.open(); // the tree's query, which the factory opened, has read

    using q = member.client.resources.subscribeQuery(query);
    expect(await deniedAt(q.ready)).toEqual(['PermissionDeniedError', priv]);
    expect(q.resourceIds).toEqual([]);
    using r = member.client.resources.subscribe('Child', c1);
    expect(await deniedAt(r.snapshot)).toEqual(['PermissionDeniedError', priv]);
    expect((member.store.resources.Child[c1].error as { nodeId?: string } | undefined)?.nodeId).toBe(priv);

    // GRANT read on priv — no resource write, so the tree change is the only thing that happens.
    await a.orgTree.setPermission(priv, payload.sub, 'read');
    await vi.waitFor(() => expect(member.store.resources._OrgNode?.[priv]?.value?.grants?.[payload.sub]).toBe('read'));
    await member.client.resources.read('Child', c1); // a round trip, so anything the grant caused has landed
    expect([q.resourceIds, q.error?.name, r.error?.name]).toEqual([[], 'PermissionDeniedError', 'PermissionDeniedError']);
    expect(member.store.resources.Child[c1].value).toBeUndefined();

    // The page subscribes again, and the new subscriptions read.
    using q2 = member.client.resources.subscribeQuery(query);
    await q2.ready;
    expect([q2.resourceIds, q2.error]).toEqual([[c1], undefined]);
    using r2 = member.client.resources.subscribe('Child', c1);
    expect(((await r2.snapshot) as Snapshot).value).toEqual({ parent: query.filter['value.parent'], label: 'c1' });
    const entry = member.store.resources.Child[c1];
    expect([entry.error, entry.value]).toEqual([undefined, { parent: query.filter['value.parent'], label: 'c1' }]);

    a[Symbol.dispose]();
  });

  it('on the Galaxy too: a collaborator refused the chat is granted with no post, and subscribing again shows the messages', async () => {
    // Where Studio grants a collaborator: the Galaxy hosts a tree like any plane, and the refusal
    // and the second subscribe go as they do on a Star.
    const scope = `${uniqueUniverse()}.app`;
    const pair = { resourceHostBinding: 'GALAXY' };
    const { client: owner, accessToken } = await universeAdminClient(
      StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
      { ...pair, chatHostBinding: 'GALAXY', chatScope: scope },
    );
    const posted = await owner.postUserMessage('before the grant');
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'collaborator@example.com');
    const browser = new Browser();
    const { payload } = await browserLogin(browser, scope, 'collaborator@example.com', scope);
    const ctx = browser.context(pageOf(scope));
    const member = createNebulaClient({
      baseUrl: pageOf(scope), platformOrigin: ORIGIN, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION, ...pair,
      fetch: ctx.fetch, WebSocket: ctx.WebSocket,
      sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    await member.ready;
    await member.client.orgTree.open(); // the tree's query, which the factory opened, has read

    using chat = member.client.resources.subscribeQuery(CHAT_QUERY);
    expect(await deniedAt(chat.ready)).toEqual(['PermissionDeniedError', MESSAGES_NODE_ID]);

    await owner.orgTree.setPermission(MESSAGES_NODE_ID, payload.sub, 'read');
    await vi.waitFor(() => expect(member.store.resources._OrgNode?.[MESSAGES_NODE_ID]?.value?.grants?.[payload.sub]).toBe('read'));
    using again = member.client.resources.subscribeQuery(CHAT_QUERY);
    await again.ready;
    expect(again.resourceIds).toContain(posted);
    expect(chat.resourceIds).toEqual([]);
    owner[Symbol.dispose]();
  });

  // MUTATIONS: register a denied caller's query → the Star holds a row for it → red. Open the
  // tree when a query is refused → the tab holds the tree's query → red. Ask again when the tree
  // shows the grant → the host records the subscribe → red.
  it('a refused query holds no row and no tree, and asks nothing again, a grant included', async () => {
    const { star, a, priv, query } = await privateChild();
    const { client: user, payload } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'coach@example.com');
    const arrivals: string[] = [];
    setDebugSink((e) => {
      const d = e.data as { kind?: string; topic?: string; instanceName?: string } | undefined;
      if (e.namespace === 'nebula.Resources.subscribe' && e.message === 'arrived' && d?.kind === 'query' && d.topic === canonicalQueryHash(query)) arrivals.push(String(d.instanceName));
    });
    const rowsOf = (topic: string) => (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: unknown, c: DurableObjectState) =>
      c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'query' AND topic = ? AND clientAddress = ?`,
        topic, addressOfClient(user)).toArray()[0].n);
    try {
      using q = user.resources.subscribeQuery(query);
      expect(await deniedAt(q.ready)).toEqual(['PermissionDeniedError', priv]);
      expect(await rowsOf(canonicalQueryHash(query))).toBe(0);
      expect(await rowsOf(canonicalQueryHash(ORG_TREE_QUERY))).toBe(0);

      // The tab holds the tree from here, as a page's factory has it, so it hears the grant.
      await user.orgTree.open();
      arrivals.length = 0;
      const before = user.treeUpdateCount;
      for (const slug of ['one', 'two']) await a.orgTree.ensureNode(crypto.randomUUID(), ROOT_NODE_ID, slug, slug);
      await a.orgTree.setPermission(priv, payload.sub, 'read');
      await vi.waitFor(() => expect(user.treeUpdateCount).toBe(before + 3));
      await user.resources.read('Parent', crypto.randomUUID()).catch(() => {}); // a round trip on the same socket
      expect(arrivals).toEqual([]);
      expect([q.resourceIds, q.error?.name]).toEqual([[], 'PermissionDeniedError']);
    } finally {
      clearDebugSink();
    }
    a[Symbol.dispose](); user[Symbol.dispose]();
  });

  // MUTATION: re-check no row at a grant change, and the list keeps its id until the next write.
  it('a revoke ends the list at once: the id is gone and its Error names the node', async () => {
    const { star, a, priv, c1, query } = await privateChild();
    const { client: user, payload } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'coach@example.com');
    await a.orgTree.setPermission(priv, payload.sub, 'read');

    using q = user.resources.subscribeQuery(query);
    await q.ready;
    expect(q.resourceIds).toEqual([c1]);
    let changes = 0;
    q.onChange(() => { changes++; });

    await a.orgTree.revokePermission(priv, payload.sub);
    await vi.waitFor(() => expect((q.error as { nodeId?: string } | undefined)?.nodeId).toBe(priv));
    expect([q.resourceIds, changes]).toEqual([[], 1]);

    a[Symbol.dispose](); user[Symbol.dispose]();
  });

  it('demote self-heal (D16): dominionOverHostAtSubscribe is derived per subscribe-time token', async () => {
    const universe = uniqueUniverse();
    const star = `${universe}.app.tenant-a`;
    // The Star's admin creates a private child.
    const { client: a, accessToken } = await admin(star);
    const P = crypto.randomUUID();
    a.callStarEnsureNode(star, ROOT_NODE_ID, 'priv', 'Priv');
    await vi.waitFor(() => expect(a.lastResult).toBeDefined());
    const priv = a.lastResult as string;
    const c1 = crypto.randomUUID();
    await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: priv, value: { parent: P, label: 'c1' } } });
    const query = { typeName: 'Child', nodeId: priv, filter: { 'value.parent': P } };

    // A second admin (access.scopeAdmin, NO DAG grant) subscribes → sees the private child via the
    // stored dominionOverHostAtSubscribe bypass; its row carries dominionOverHostAtSubscribe = 1.
    // ⚠️ PLATFORM bootstrap admin (`*`), not a second universe admin: one admin per universe
    // (`claim-universe` is the sole admin-minting path, slug unique), so the old
    // `universe-admin@example.com` identity is unmintable. `*` covers this Star.
    const { client: uni } = await createPlatformAdminClient(NebulaClientTest, new Browser(), star);
    uni.callStarSubscribeQuery(star, query);
    await nextPush(uni, 0);
    expect(uni.lastQueryUpdate?.result.resourceIds).toEqual([c1]); // bypass → sees it
    // Re-subscribe (same admin token, same client) → INSERT OR REPLACE → still ONE row.
    uni.callStarSubscribeQuery(star, query);
    await nextPush(uni, 0);

    // A NON-admin user (a demoted admin's token looks exactly like this: access.scopeAdmin
    // false, no DAG grant) subscribes the SAME query → its row stores dominionOverHostAtSubscribe = 0
    // → DENIED. Mutation: registerQuerySubscriber hardcodes dominionOverHostAtSubscribe = 1 (keeps the
    // stale bypass) → this non-admin would WRONGLY see c1 → red.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, star, accessToken, 'demoted@example.com');
    const { client: ex } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'demoted@example.com');
    ex.callStarSubscribeQuery(star, query);
    await nextPush(ex, 0);
    expect(ex.lastQueryUpdate?.result.resourceIds ?? []).toEqual([]);
    expect(ex.lastQueryUpdate?.result.deniedNodes).toEqual([priv]);

    // Inspect the stored dominionOverHostAtSubscribe flags: admin row = 1 (one row), ex row = 0.
    a.callStarInspectQuerySubscribers(star);
    const rows = await waitForSuccess(a) as QuerySubscriberRow[];
    const uniRows = rows.filter((r) => r.clientAddress === addressOfClient(uni));
    expect(uniRows).toHaveLength(1);
    expect(uniRows[0].dominionOverHostAtSubscribe).toBe(1);
    // Denied, the demoted caller holds no row at all.
    expect(rows.find((r) => r.clientAddress === addressOfClient(ex))).toBeUndefined();

    // Granted `read` at the node, it subscribes again and its row stores the verdict 0: it reads
    // by the grant, never by a stored bypass.
    a.callStarSetPermission(star, priv, (ex.claims as { sub: string }).sub, 'read');
    await waitForSuccess(a);
    ex.callStarSubscribeQuery(star, query);
    await nextPush(ex, 0);
    expect(ex.lastQueryUpdate?.result.resourceIds).toEqual([c1]);
    a.callStarInspectQuerySubscribers(star);
    const after = await waitForSuccess(a) as QuerySubscriberRow[];
    expect(after.find((r) => r.clientAddress === addressOfClient(ex))?.dominionOverHostAtSubscribe).toBe(0);

    a[Symbol.dispose](); uni[Symbol.dispose](); ex[Symbol.dispose]();
  });
});
