/**
 * A snapshots read lists the deleted resources of a type under a node, each as its tombstone.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not
 * show on demand: three thousand tombstones written straight to storage, the exact entry of one
 * push and the absence of the next, a catch-up asked from a moment chosen by hand, and a host's
 * version changed under a subscription. The `/live` scenario `tree-change-moves-lists` drives the
 * listing through a page's "Deleted" branch, with the tab that never opened it as its control.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { mesh } from '@lumenize/mesh/client';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { canonicalQueryHash, isOntologyStaleError, storedHashOf } from '@lumenize/resources';
import type { CatchUpPage, PushMessage, QueryDescriptor, QueryPage, SnapshotsSelector } from '@lumenize/resources';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION, TYPES } from './test-worker';
import type { ResourcesHostDO } from './test-worker';

/** A page's client that keeps every message it is sent, in order. */
class RecordingClient extends NebulaClient {
  readonly pushes: PushMessage[] = [];
  @mesh()
  override handlePush(message: PushMessage): void {
    this.pushes.push(message);
    super.handlePush(message);
  }
}

async function pageClient(login: Login, tab = 'tab1', version = ONTOLOGY_VERSION): Promise<RecordingClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new RecordingClient({
    instanceName: `${login.sub}.${tab}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: version, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

const uuid = () => crypto.randomUUID();
const host = (universe: string) => env.STAR.getByName(universe) as unknown as DurableObjectStub<ResourcesHostDO>;
const deletedAt = (nodeId: string, typeName = 'Deal'): SnapshotsSelector => ({ typeName, nodeId, deleted: true });
/** The query a listing runs as, whose hash keys its entry in a message. */
const hashOf = (selector: SnapshotsSelector) => canonicalQueryHash({ typeName: selector.typeName, nodeId: selector.nodeId, filter: {}, deleted: true });
const sorted = (ids: readonly string[]) => [...ids].sort();
const rejection = async (promise: Promise<unknown>): Promise<string> => promise.then(() => 'resolved', (e: Error) => e.message);

/** Create a Deal at `nodeId` and answer its id. */
async function deal(client: NebulaClient, nodeId: string, title: string): Promise<string> {
  const id = uuid();
  const outcome = await client.resources.transaction({ [id]: { op: 'create', typeName: 'Deal', nodeId, value: { title, stage: 'open' } } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
  return id;
}

/** Delete a Deal, from the version the host holds. */
async function remove(client: NebulaClient, id: string): Promise<void> {
  const current = await client.resources.read('Deal', id);
  const outcome = await client.resources.transaction({ [id]: { op: 'delete', typeName: 'Deal', ifUnchangedSince: current!.meta.validFrom } });
  expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
}

/** A host whose admin made `team` under the root, with a member who holds nothing yet. */
async function hostWithMember() {
  const universe = uniqueScope();
  const admin = await pageClient(await loginAt(universe));
  const team = uuid();
  await admin.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
  const member = await pageClient(await loginAt(universe));
  return { universe, admin, member, team };
}

/** The listing's entry in the message `client` was sent after `from` of them, once it arrives. */
async function listingEntry(client: RecordingClient, from: number, selector: SnapshotsSelector): Promise<Record<string, unknown>> {
  await vi.waitFor(() => expect(client.pushes.slice(from).some((m) => m.pushes[hashOf(selector)] !== undefined)).toBe(true));
  return client.pushes.slice(from).find((m) => m.pushes[hashOf(selector)] !== undefined)!.pushes[hashOf(selector)] as Record<string, unknown>;
}

describe('a snapshots read lists what is deleted', { timeout: 120000 }, () => {
  // MUTATIONS: list every tombstone of the type, whatever node it sits at, and the Deal deleted
  // elsewhere is listed; ask passage alone for every type, and the member with no grant lists the Deal.
  it('a deleted Deal is listed to a member who reads its node, as its tombstone, and refused to one who does not', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    const [here, elsewhere, kept] = [await deal(admin, team, 'Here'), await deal(admin, ROOT_NODE_ID, 'Elsewhere'), await deal(admin, team, 'Kept')];
    await remove(admin, here);
    await remove(admin, elsewhere);

    // A one-time read the member may not make rejects naming the node (ADR-026).
    const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect(await deniedAt(member.resources.querySnapshots(deletedAt(team)))).toEqual(['PermissionDeniedError', team]);
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    const listed = await member.resources.querySnapshots(deletedAt(team));
    expect(listed.snapshots.map((s) => s.resourceId)).toEqual([here]);
    const tombstone = listed.snapshots[0]!;
    expect(tombstone.value).toEqual({ title: 'Here', stage: 'open' });
    expect([tombstone.meta.deleted, tombstone.meta.validTo, tombstone.meta.recordedClaims.sub])
      .toEqual([true, tombstone.meta.validFrom, admin.claims.sub]);
    // The live Deal at the same node is in the query and not the listing, and the reverse.
    const live = await member.resources.query({ typeName: 'Deal', nodeId: team, filter: {} });
    expect(live.snapshots.map((s) => s.resourceId)).toEqual([kept]);
    // At the root, which the member does not read, both listings are refused them.
    expect(await deniedAt(member.resources.querySnapshots(deletedAt(ROOT_NODE_ID)))).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect(sorted((await admin.resources.querySnapshots(deletedAt(ROOT_NODE_ID))).snapshots.map((s) => s.resourceId))).toEqual(sorted([here, elsewhere]));

    // A member with no grant is refused a listing of deleted invite statuses, by a read and by a subscribe.
    const stranger = await pageClient(await loginAt(universe));
    const invites = deletedAt(ROOT_NODE_ID, '_InviteStatus');
    expect(await deniedAt(stranger.resources.querySnapshots(invites))).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    using list = stranger.resources.subscribeSnapshots(invites);
    expect(await deniedAt(list.ready)).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect([list.resourceIds, list.readError?.name]).toEqual([undefined, 'PermissionDeniedError']);
    for (const c of [admin, member, stranger]) c[Symbol.dispose]();
  });

  // MUTATIONS: accept a selector without `deleted`, and it lists; let a query carry `deleted`, and
  // `query` answers the listing.
  it('any selector but a type, a node and `deleted: true` is refused by message, and a query refuses to list the deleted', async () => {
    const { admin, member, team } = await hostWithMember();
    for (const selector of [{ typeName: 'Deal', nodeId: team }, { typeName: 'Deal', nodeId: team, deleted: false }, { typeName: 'Deal', nodeId: team, deleted: true, filter: {} }]) {
      // Refused through what each returns, never by a throw at the call (ADR-026).
      expect(await rejection(admin.resources.querySnapshots(selector as never))).toMatch(/A snapshots read takes \{ typeName, nodeId, deleted: true \}/);
      expect(await rejection(admin.resources.subscribeSnapshots(selector as never).ready)).toMatch(/A snapshots read takes \{ typeName, nodeId, deleted: true \}/);
    }
    // Past the client, the host refuses each for itself.
    const door = () => (admin.ctn() as any).resources;
    const universe = admin.claims.aud as string;
    expect(await rejection(admin.lmz.callAsync('STAR', universe, door().querySnapshots(ONTOLOGY_VERSION, { typeName: 'Deal', nodeId: team }))))
      .toMatch(/A snapshots read takes/);
    expect(await rejection(admin.lmz.callAsync('STAR', universe, door().subscribeSnapshots(ONTOLOGY_VERSION, { typeName: 'Deal', nodeId: team, deleted: false }))))
      .toMatch(/A snapshots read takes/);
    const asQuery: QueryDescriptor = { typeName: 'Deal', nodeId: team, filter: {}, deleted: true };
    expect(await rejection(admin.lmz.callAsync('STAR', universe, door().query(ONTOLOGY_VERSION, asQuery)))).toMatch(/querySnapshots or subscribeSnapshots/);
    expect(await rejection(admin.lmz.callAsync('STAR', universe, door().subscribeQuery(ONTOLOGY_VERSION, asQuery)))).toMatch(/querySnapshots or subscribeSnapshots/);
    // The client's own `query` and `subscribeQuery` refuse it before anything is sent.
    expect(await rejection(admin.resources.query(asQuery))).toMatch(/querySnapshots or subscribeSnapshots/);
    expect(await rejection(admin.resources.subscribeQuery(asQuery).ready)).toMatch(/querySnapshots or subscribeSnapshots/);
    // A catch-up names its queries itself. One naming `deleted` as anything but a snapshots read
    // does would hash as the plain query and be stored under its hash, so each is refused there.
    const moment = (await admin.resources.read('_OrgNode', team))!.meta.validFrom;
    for (const forged of [{ typeName: 'Deal', nodeId: team, filter: {}, deleted: 1 }, { typeName: 'Deal', nodeId: team, filter: {}, deleted: false },
      { typeName: 'Deal', nodeId: team, filter: { 'value.stage': 'open' }, deleted: true }]) {
      const page = await admin.lmz.callAsync('STAR', universe, door().catchUp(ONTOLOGY_VERSION, [{ query: forged, moment }])) as CatchUpPage;
      const [entry] = Object.values(page.queries) as Array<{ refused?: Error }>;
      expect(entry?.refused?.message).toMatch(/A catch-up names `deleted` only as a snapshots read does/);
    }
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATIONS: push a delete to no listing, and the open listing never gains it; push a delete to
  // every tab, and the tab holding only the live query is sent the listing's entry.
  it('a delete enters an open listing in the commit\'s message, with its deleter, and reaches no tab that holds only the query', async () => {
    const { admin, member, team } = await hostWithMember();
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    const id = await deal(admin, team, 'Going');
    using listing = member.resources.subscribeSnapshots(deletedAt(team));
    await listing.ready;
    expect(listing.resourceIds).toEqual([]);
    const watcher = await pageClient(await loginAt(admin.claims.aud as string, { email: undefined }), 'tab2');
    await admin.orgTree.setPermission(team, watcher.claims.sub, 'read');
    using live = watcher.resources.subscribeQuery({ typeName: 'Deal', nodeId: team, filter: {} });
    await live.ready;

    const [seen, seenWatcher] = [member.pushes.length, watcher.pushes.length];
    await remove(admin, id);
    const entry = await listingEntry(member, seen, deletedAt(team)) as { patch: Record<string, { meta: { deleted: boolean; recordedClaims: { sub: string } } }> };
    expect(Object.keys(entry.patch)).toEqual([id]);
    expect([entry.patch[id]!.meta.deleted, entry.patch[id]!.meta.recordedClaims.sub]).toEqual([true, admin.claims.sub]);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([id]));
    // The watcher's query loses the Deal in that commit's message, which carries it no listing.
    await vi.waitFor(() => expect(live.resourceIds).toEqual([]));
    expect(watcher.pushes.slice(seenWatcher).filter((m) => m.pushes[hashOf(deletedAt(team))] !== undefined)).toEqual([]);
    for (const c of [admin, member, watcher]) c[Symbol.dispose]();
  });

  // MUTATION: skip the check of who reads a listing at a push, and the revoked member is sent the next delete.
  it('a member whose read is revoked while the listing is open is sent the denial, and nothing at the next delete', async () => {
    const { admin, member, team } = await hostWithMember();
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    using listing = member.resources.subscribeSnapshots(deletedAt(team));
    await listing.ready;
    const seen = member.pushes.length;
    await admin.orgTree.revokePermission(team, member.claims.sub);
    expect(await listingEntry(member, seen, deletedAt(team))).toEqual({ deniedNodes: [team] });
    // The listing ends, naming the node.
    await vi.waitFor(() => expect([listing.readError?.name, (listing.readError as { nodeId?: string } | undefined)?.nodeId])
      .toEqual(['PermissionDeniedError', team]));

    const after = member.pushes.length;
    await remove(admin, await deal(admin, team, 'After the revoke'));
    // The barrier: the admin's own listing hears that delete.
    using own = admin.resources.subscribeSnapshots(deletedAt(team));
    await own.ready;
    expect(own.resourceIds).toHaveLength(1);
    expect(member.pushes.slice(after).filter((m) => m.pushes[hashOf(deletedAt(team))] !== undefined)).toEqual([]);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // The tree's own nodes are the resources a page can undelete.
  // MUTATIONS: list every tombstone, and the undeleted node is listed; list a tombstone for each
  // delete, and the node deleted twice is listed twice; leave an undelete out of the push, and the
  // open listing keeps the node.
  it('a node deleted and undeleted is in no listing, one deleted twice is listed once, and an open listing follows each', async () => {
    const { admin, member, team } = await hostWithMember();
    const [back, twice] = [uuid(), uuid()];
    await admin.orgTree.ensureNode(back, team, 'back', 'Back');
    await admin.orgTree.ensureNode(twice, team, 'twice', 'Twice');
    const nodes = deletedAt(ROOT_NODE_ID, '_OrgNode');
    // A member with no grant holds the listing: the tree's deleted nodes are read as the tree is.
    using listing = member.resources.subscribeSnapshots(nodes);
    await listing.ready;
    expect([listing.resourceIds, listing.readError]).toEqual([[], undefined]);

    await admin.orgTree.deleteNode(back);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([back]));
    await admin.orgTree.undeleteNode(back);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([]));
    await admin.orgTree.deleteNode(twice);
    await admin.orgTree.undeleteNode(twice);
    await admin.orgTree.deleteNode(twice);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([twice]));
    const read = await member.resources.querySnapshots(nodes);
    expect(read.snapshots.map((s) => s.resourceId)).toEqual([twice]);
    expect((read.snapshots[0]!.value as { slug: string }).slug).toBe('twice');
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: answer a catch-up from the tombstones written in the gap, whatever followed them, and
  // the tab that slept across a delete and its undelete wakes to a listing that holds the node.
  it('a catch-up across a delete and its undelete brings nothing, and across a delete brings the tombstone', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    const [back, gone] = [uuid(), uuid()];
    await admin.orgTree.ensureNode(back, team, 'back', 'Back');
    await admin.orgTree.ensureNode(gone, team, 'gone', 'Gone');
    const nodes = deletedAt(ROOT_NODE_ID, '_OrgNode');
    const from = (await member.resources.read('_OrgNode', gone))!.meta.validFrom;
    await admin.orgTree.deleteNode(back);
    await admin.orgTree.undeleteNode(back);
    await admin.orgTree.deleteNode(gone);
    const page = await member.lmz.callAsync('STAR', universe, (member.ctn() as any).resources.catchUp(ONTOLOGY_VERSION,
      [{ query: { typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: {}, deleted: true }, moment: from }])) as CatchUpPage;
    const entry = page.queries[hashOf(nodes)] as { patch: Record<string, { meta: { deleted: boolean } }> };
    expect(Object.keys(entry.patch)).toEqual([gone]);
    expect(entry.patch[gone]!.meta.deleted).toBe(true);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: leave a tree change out of the listings it moves, and the listing at the node above
  // keeps a Deal whose node left, and never regains one whose node came back.
  it('an edge removed above a deleted Deal\'s node takes it out of a listing above, and a deleted node\'s Deal is listed again once the node is back', async () => {
    const { admin, member, team } = await hostWithMember();
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, team, 'kid', 'Kid');
    const id = await deal(admin, kid, 'Deleted at kid');
    await remove(admin, id);
    using listing = admin.resources.subscribeSnapshots(deletedAt(team));
    await listing.ready;
    expect(listing.resourceIds).toEqual([id]);

    await admin.orgTree.removeEdge(team, kid);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([]));
    await admin.orgTree.addEdge(team, kid);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([id]));
    await admin.orgTree.deleteNode(kid);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([]));
    expect((await admin.resources.querySnapshots(deletedAt(team))).snapshots).toEqual([]);
    await admin.orgTree.undeleteNode(kid);
    await vi.waitFor(() => expect(listing.resourceIds).toEqual([id]));
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // Three thousand tombstones of about 1 KB each are past one page's 2 MB.
  // MUTATION: answer a listing's later pages from its first resource again, and the read never ends.
  it('a listing of 3,000 tombstones arrives in pages, and the tab ends holding all of them', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    await deal(admin, team, 'installs the version'); // the first op naming the version installs it
    await host(universe).seedDeletedDealsForTest(3000, team, 1000);
    const first = await admin.lmz.callAsync('STAR', universe, (admin.ctn() as any).resources.querySnapshots(ONTOLOGY_VERSION, deletedAt(team))) as QueryPage;
    expect(first.cursor).toBeDefined();
    expect(first.snapshots.length).toBeLessThan(3000);
    using listing = admin.resources.subscribeSnapshots(deletedAt(team));
    await listing.ready;
    expect(listing.resourceIds).toHaveLength(3000);
    expect(new Set(listing.resourceIds).size).toBe(3000);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATIONS: answer a listing whatever version it names, and the stale page reads it; leave a
  // listing's rows out of a version change's drain, and its row outlives the change.
  it('a page on a stale version is answered OntologyStaleError, and a version change ends the subscription as it ends a query\'s', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    await deal(admin, team, 'installs the version');
    using listing = admin.resources.subscribeSnapshots(deletedAt(team));
    using live = admin.resources.subscribeQuery({ typeName: 'Deal', nodeId: team, filter: {} });
    await Promise.all([listing.ready, live.ready]);
    const rows = () => (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) =>
      ctx.storage.sql.exec(`SELECT topic FROM Subscriptions WHERE kind = 'query' ORDER BY topic`).toArray().map((r) => r.topic as string));
    expect(await rows()).toEqual(sorted([hashOf(deletedAt(team)), storedHashOf('current', { typeName: 'Deal', nodeId: team, filter: {} })]));

    await host(universe).installTypesForTest('v2', TYPES);
    expect(await rows()).toEqual([]);
    // A page built against a version this host does not run.
    const old = await pageClient(await loginAt(universe), 'tab1', 'a-version-this-host-does-not-run');
    const stale = await old.resources.querySnapshots(deletedAt(team)).then(() => undefined, (e: unknown) => e);
    expect(isOntologyStaleError(stale), `expected OntologyStaleError, got ${stale}`).toBe(true);
    using again = old.resources.subscribeSnapshots(deletedAt(team));
    expect(isOntologyStaleError(await again.ready.then(() => undefined, (e: unknown) => e))).toBe(true);
    for (const c of [admin, member, old]) c[Symbol.dispose]();
  });
});
