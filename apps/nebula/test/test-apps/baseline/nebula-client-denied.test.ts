/**
 * A subscriber who cannot read a resource is refused, and one that loses `read` ends (ADR-026) —
 * the client half.
 *
 * `.snapshot` rejects with `PermissionDeniedError` naming the node, and the handle's `error` and
 * the store entry's `error` hold it. A subscription that loses `read` ends: `onChange` fires once,
 * the entry keeps no `value` or `meta`, so a `v-model` write to it submits nothing, and nothing is
 * asked again, a grant included. The page subscribes again.
 *
 * Driven through the public API only — `client.resources.subscribe`, and an auto-subscribed read of
 * the store `createNebulaClient` builds — never a `callStar*` initiator, because the unit under test
 * is the client's own state. The member is a real invited login at the Star. The server's raw
 * denied frame is in `star-subscribe.test.ts` and `child2-recheck.test.ts`.
 *
 * In-lane rather than `/live` because each limb reads something a running stack does not show from
 * outside: the plane's subscribe marker, the store's log, a row count. What a page shows of the
 * same refusals runs live as `client-outcome` and `grant-needs-a-new-subscribe`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { effectScope } from '@vue/reactivity';
import { ROOT_NODE_ID } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import type { Snapshot, TransactionResult } from '@lumenize/resources';
import { createNebulaClient } from '@lumenize/resources/frontend';
import {
  adminClientAt, universeAdminClient, browserLogin, foundAndLogin, createSubject, createInvitedClient, ORIGIN, pageOf, ownerOf, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const VERSION = 'v1';
const TYPES = [
  'interface TestResource { title: string }',
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');
const uuid = () => crypto.randomUUID();
const uniqueStar = () => `den-${uuid().slice(0, 8)}.app.tenant-a`;

let sink: any[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e)); });
afterEach(() => clearDebugSink());

async function commit(admin: NebulaClientTest, star: string, ops: Parameters<NebulaClientTest['callStarTransaction']>[2]) {
  admin.callStarTransaction(star, VERSION, ops);
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  const result = admin.lastResult as TransactionResult;
  expect(result.ok).toBe(true);
  return (result as { ok: true; validFrom: string }).validFrom;
}

/**
 * A Star with two sibling nodes under ROOT — `pub`, which the member can read, and `priv`, which
 * they cannot (siblings, so no grant inherits across) — a resource on each, and a member logged in
 * through a `createNebulaClient` factory, which watches the tree like every client it builds.
 */
async function starWithMember() {
  const star = uniqueStar();
  const { client: admin, accessToken } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  const pub = uuid();
  await admin.orgTree.ensureNode(pub, ROOT_NODE_ID, 'pub', 'Pub');
  const priv = uuid();
  await admin.orgTree.ensureNode(priv, ROOT_NODE_ID, 'priv', 'Priv');
  const open = uuid();
  const closed = uuid();
  const committedAt = await commit(admin, star, {
    [open]: { op: 'create', typeName: 'TestResource', nodeId: pub, value: { title: 'open' } },
    [closed]: { op: 'create', typeName: 'TestResource', nodeId: priv, value: { title: 'secret' } },
  });

  const adminBrowser = new Browser();
  await createSubject(adminBrowser, star, accessToken, 'member@example.com');
  const browser = new Browser();
  const { payload } = await browserLogin(browser, star, 'member@example.com', star);
  await admin.orgTree.setPermission(pub, payload.sub, 'read');
  const ctx = browser.context(pageOf(star));
  const member = createNebulaClient({
    baseUrl: pageOf(star), platformOrigin: ORIGIN, ontologyVersion: VERSION,
    fetch: ctx.fetch, WebSocket: ctx.WebSocket,
    sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    onShouldRefreshUI: () => {},
  });
  await member.ready;
  // The tree's query, which the factory opened, has read, so a later tree update is a real change.
  await member.client.orgTree.open();
  return { star, admin, member, memberSub: payload.sub, pub, priv, open, closed, committedAt };
}

const entry = (member: { store: Record<string, any> }, rid: string) => member.store.resources.TestResource?.[rid];
/** The Error's name and node, or `'resolved'` when the Promise resolved. */
const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);

describe('a subscriber who cannot read a resource is refused, and one that loses read ends — the client', () => {
  it('a no-read subscribe rejects naming the node, and its handle and store entry hold the Error; a reader\'s hold none', async () => {
    const { member, priv, open, closed } = await starWithMember();

    using denied = member.client.resources.subscribe('TestResource', closed);
    // Mutation: resolve a denied first answer → red.
    expect(await deniedAt(denied.snapshot)).toEqual(['PermissionDeniedError', priv]);
    expect(denied.readError?.name).toBe('PermissionDeniedError');
    // Mutation: don't mirror the Error into the store → the entry never holds it → red.
    expect([entry(member, closed)?.readError?.name, entry(member, closed)?.readError?.nodeId]).toEqual(['PermissionDeniedError', priv]);
    expect(entry(member, closed)?.value).toBeUndefined();

    using readable = member.client.resources.subscribe('TestResource', open);
    expect(((await readable.snapshot) as Snapshot).value).toEqual({ title: 'open' });
    expect(readable.readError).toBeUndefined();
    expect(entry(member, open)?.readError).toBeUndefined();
    expect(entry(member, open)?.value).toEqual({ title: 'open' });
  });

  it('an auto-subscribed store read of a no-read resource leaves the entry holding the Error, logged at error', async () => {
    const { member, priv, closed } = await starWithMember();

    const scope = effectScope();
    scope.run(() => entry(member, closed)?.value); // the read that auto-subscribes
    await vi.waitFor(() => expect(entry(member, closed)?.readError?.nodeId).toBe(priv));
    expect([entry(member, closed)?.value, entry(member, closed)?.meta]).toEqual([undefined, undefined]);
    // A page's own first read is logged where a developer looks. Mutation: log it at debug → red.
    const logged = sink.filter((e) => e.message === 'auto-subscribe failed');
    expect(logged.map((e) => [e.level, e.data?.error?.name])).toEqual([['error', 'PermissionDeniedError']]);
    scope.stop();
  });

  it('an established handle ends after a revoke and a write: onChange fires once, the entry keeps nothing, and a v-model write submits nothing', async () => {
    const { star, admin, member, memberSub, pub, open, committedAt } = await starWithMember();

    using handle = member.client.resources.subscribe('TestResource', open);
    await handle.snapshot;
    let changes = 0;
    handle.onChange(() => { changes++; });
    expect(entry(member, open)?.meta?.validFrom).toBe(committedAt);

    // Revoke, then write. The loss shows at the next update, not at the revoke.
    await admin.orgTree.revokePermission(pub, memberSub);
    await commit(admin, star, { [open]: { op: 'update', ifUnchangedSince: committedAt, value: { title: 'after-revoke' } } });

    // Mutations: leave an established subscription alive on a denial, or skip onChange → red.
    await vi.waitFor(() => expect([handle.readError?.name, (handle.readError as { nodeId?: string } | undefined)?.nodeId]).toEqual(['PermissionDeniedError', pub]));
    expect(changes).toBe(1);
    // Mutations: don't mirror the Error into the store, or keep the version on a loss → red.
    expect(entry(member, open)?.readError?.nodeId).toBe(pub);
    expect(entry(member, open)?.value).toBeUndefined();
    expect(entry(member, open)?.meta?.validFrom).toBeUndefined();

    // A v-model write to the ended entry: dropped at the middleware, since there is no version to
    // submit against, and nothing it could have committed appears.
    entry(member, open).value = { title: 'hijack' };
    member.flush();
    expect(sink.filter((e) => e.message === 'synced-state write dropped: this subscriber cannot read the resource'
      && e.data?.rid === open)).toHaveLength(1);
    expect(entry(member, open)?.meta?.validFrom).toBeUndefined();
    admin.callStarRead(star, VERSION, open);
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    expect((admin.lastResult as Snapshot).value).toEqual({ title: 'after-revoke' });
  });

  // A batch names every resource its tab holds by id, so a re-subscribe would name the refused
  // one in a batch's `arrived` line. Nothing asks again since ADR-026: a refused subscription stays
  // ended until the page subscribes again.
  // Mutation: keep a refused resource among those the Client's batch names → red.
  it('a tree change and a grant ask nothing again: a refused subscription stays ended', async () => {
    const { admin, member, memberSub, priv, open, closed } = await starWithMember();
    const clientAddress = addressOfClient(member.client);

    using readable = member.client.resources.subscribe('TestResource', open);
    await readable.snapshot;
    using denied = member.client.resources.subscribe('TestResource', closed);
    expect(await deniedAt(denied.snapshot)).toEqual(['PermissionDeniedError', priv]);

    const named = (resourceId: string) => sink.filter((e) => e.namespace === 'nebula.Resources.sync' && e.message === 'arrived'
      && e.data?.clientAddress === clientAddress && (e.data?.resources as string[] | undefined)?.includes(resourceId));
    sink.length = 0;
    await admin.orgTree.ensureNode(uuid(), ROOT_NODE_ID, 'unrelated', 'Unrelated');
    await admin.orgTree.setPermission(priv, memberSub, 'read');
    // The tree's own update for the grant has reached the tab, then a round trip on the same
    // socket, so anything the grant would have sent has landed.
    await vi.waitFor(() => expect(member.store.resources._OrgNode?.[priv]?.value?.grants?.[memberSub]?.permission).toBe('read'));
    await member.client.resources.read('TestResource', open);
    expect(named(open).length, 'the tree change must start a batch naming the resource the tab holds').toBeGreaterThan(0);
    expect(named(closed), 'no batch may name the refused resource again').toEqual([]);
    expect([denied.readError?.name, entry(member, closed)?.readError?.nodeId, entry(member, closed)?.value]).toEqual(['PermissionDeniedError', priv, undefined]);
  });

  // MUTATION: write the row before the permission check, as before ADR-026 → a row → red.
  it('a refused resource subscribe leaves no row — on a Star', async () => {
    const { star, closed } = await starWithMember();
    const rows = async (clientAddress: string) => (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: any, c: any) =>
      c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`,
        closed, clientAddress).toArray()[0].n as number);

    const adminBrowser = new Browser();
    const { accessToken } = await foundAndLogin(adminBrowser, star, ownerOf('admin@example.com'), star);
    await createSubject(adminBrowser, star, accessToken, 'doomed@example.com');
    const { client: doomed } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'doomed@example.com');
    expect((await deniedAt(doomed.resources.subscribe('TestResource', closed).snapshot))[0]).toBe('PermissionDeniedError');
    expect(await rows(addressOfClient(doomed))).toBe(0);
  });

  it('a refused resource subscribe leaves no row — on a Galaxy', async () => {
    const scope = `den-${uuid().slice(0, 8)}.app`;
    const { client: admin, accessToken } = await universeAdminClient(
      NebulaClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    const chat = uuid();
    const nodeB = uuid();
    await admin.orgTree.ensureNode(nodeB, ROOT_NODE_ID, 'b', 'B');
    const m = uuid();
    expect((await admin.resources.transaction({
      [m]: { op: 'create', typeName: 'Message', nodeId: nodeB, value: { chat, content: 'm' } },
    })).kind).toBe('committed');
    const rows = async (clientAddress: string) => (runInDurableObject as any)((env as any).GALAXY.getByName(scope), (_i: any, c: any) =>
      c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'resource' AND topic = ? AND clientAddress = ?`,
        m, clientAddress).toArray()[0].n as number);

    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'doomed@example.com');
    const { client: doomed } = await createInvitedClient(
      NebulaClientTest, new Browser(), scope, scope, 'doomed@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
    expect((await deniedAt(doomed.resources.subscribe('Message', m).snapshot))[0]).toBe('PermissionDeniedError');
    expect(await rows(addressOfClient(doomed))).toBe(0);
  });
});
