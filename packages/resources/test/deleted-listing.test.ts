/**
 * The deleted pair, `queryDeleted` and `subscribeDeleted`, finds the deleted resources of a type
 * under a node, each as its tombstone.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not
 * show on demand: three thousand tombstones written straight to storage, the exact entry of one
 * push and the absence of the next, a catch-up asked from a moment chosen by hand, and a host's
 * version changed under a subscription. The `/live` scenario `tree-change-moves-lists` drives the
 * deleted pair through a page's "Deleted" branch, with the tab that never opened it as its control.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { mesh } from '@lumenize/mesh/client';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { isOntologyStaleError, ORG_TREE_QUERY, storedFormOf, storedHashOf } from '@lumenize/resources';
import type { CatchUpPage, PushMessage, QueryDescriptor, QueryPage } from '@lumenize/resources';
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
const deletedAt = (nodeId: string, typeName = 'Deal'): QueryDescriptor => ({ typeName, nodeId });
/** The hash a deleted list's entry in a message is keyed by: its descriptor with the clause written in. */
const hashOf = (query: QueryDescriptor) => storedHashOf('deleted', query);
const sorted = (ids: readonly string[]) => [...ids].sort();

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

/** The first message `client` was sent after `from` of them that carries an entry for `query`'s deleted list. */
async function messageFor(client: RecordingClient, from: number, query: QueryDescriptor): Promise<PushMessage> {
  await vi.waitFor(() => expect(client.pushes.slice(from).some((m) => m.pushes[hashOf(query)] !== undefined), 'no message after the change carried the deleted list').toBe(true));
  return client.pushes.slice(from).find((m) => m.pushes[hashOf(query)] !== undefined)!;
}

/** The deleted list's entry in that message. */
async function listEntry(client: RecordingClient, from: number, query: QueryDescriptor): Promise<Record<string, unknown>> {
  return (await messageFor(client, from, query)).pushes[hashOf(query)] as Record<string, unknown>;
}

describe('the deleted pair finds what is deleted', { timeout: 120000 }, () => {
  // MUTATIONS: find every tombstone of the type, whatever node it sits at, and the Deal deleted
  // elsewhere is found; ask passage alone for every type, and the member with no grant finds the Deal.
  it('a deleted Deal is found by a member who reads its node, as its tombstone, and refused to one who does not', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    const [here, elsewhere, kept] = [await deal(admin, team, 'Here'), await deal(admin, ROOT_NODE_ID, 'Elsewhere'), await deal(admin, team, 'Kept')];
    await remove(admin, here);
    await remove(admin, elsewhere);

    // A one-time read the member may not make rejects naming the node (ADR-026).
    const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect(await deniedAt(member.resources.queryDeleted(deletedAt(team)))).toEqual(['PermissionDeniedError', team]);
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    const found = await member.resources.queryDeleted(deletedAt(team));
    expect(found.snapshots.map((s) => s.resourceId)).toEqual([here]);
    const tombstone = found.snapshots[0]!;
    expect(tombstone.value).toEqual({ title: 'Here', stage: 'open' });
    expect([tombstone.meta.deleted, tombstone.meta.validTo, tombstone.meta.recordedClaims.sub])
      .toEqual([true, tombstone.meta.validFrom, admin.claims.sub]);
    // The live Deal at the same node is in the current list and not the deleted one, and the reverse.
    const live = await member.resources.queryCurrent({ typeName: 'Deal', nodeId: team });
    expect(live.snapshots.map((s) => s.resourceId)).toEqual([kept]);
    // At the root, which the member does not read, the deleted list is refused them.
    expect(await deniedAt(member.resources.queryDeleted(deletedAt(ROOT_NODE_ID)))).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect(sorted((await admin.resources.queryDeleted(deletedAt(ROOT_NODE_ID))).snapshots.map((s) => s.resourceId))).toEqual(sorted([here, elsewhere]));

    // A member with no grant is refused the deleted invite statuses, by a read and by a subscribe.
    const stranger = await pageClient(await loginAt(universe));
    const invites = deletedAt(ROOT_NODE_ID, '_InviteStatus');
    expect(await deniedAt(stranger.resources.queryDeleted(invites))).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    using list = stranger.resources.subscribeDeleted(invites);
    expect(await deniedAt(list.ready)).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect([list.resourceIds, list.readError?.name]).toEqual([undefined, 'PermissionDeniedError']);
    for (const c of [admin, member, stranger]) c[Symbol.dispose]();
  });

  // MUTATIONS: push a delete to no deleted list, and the open one never gains it; push a delete to
  // every tab, and the tab holding only the current list is sent the deleted list's entry.
  it('a delete enters an open deleted list in the commit\'s message, with its deleter, and reaches no tab that holds only the current list', async () => {
    const { admin, member, team } = await hostWithMember();
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    const id = await deal(admin, team, 'Going');
    using deleted = member.resources.subscribeDeleted(deletedAt(team));
    await deleted.ready;
    expect(deleted.resourceIds).toEqual([]);
    const watcher = await pageClient(await loginAt(admin.claims.aud as string, { email: undefined }), 'tab2');
    await admin.orgTree.setPermission(team, watcher.claims.sub, 'read');
    using live = watcher.resources.subscribeCurrent({ typeName: 'Deal', nodeId: team });
    await live.ready;

    const [seen, seenWatcher] = [member.pushes.length, watcher.pushes.length];
    await remove(admin, id);
    const entry = await listEntry(member, seen, deletedAt(team)) as { patch: Record<string, { meta: { deleted: boolean; recordedClaims: { sub: string } } }> };
    expect(Object.keys(entry.patch)).toEqual([id]);
    expect([entry.patch[id]!.meta.deleted, entry.patch[id]!.meta.recordedClaims.sub]).toEqual([true, admin.claims.sub]);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([id]));
    // The watcher's current list loses the Deal in that commit's message, which carries no deleted list.
    await vi.waitFor(() => expect(live.resourceIds).toEqual([]));
    expect(watcher.pushes.slice(seenWatcher).filter((m) => m.pushes[hashOf(deletedAt(team))] !== undefined)).toEqual([]);
    for (const c of [admin, member, watcher]) c[Symbol.dispose]();
  });

  // MUTATION: skip the check of who reads a deleted list at a push, and the revoked member is sent the next delete.
  it('a member whose read is revoked while the deleted list is open is sent the denial, and nothing at the next delete', async () => {
    const { admin, member, team } = await hostWithMember();
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    using deleted = member.resources.subscribeDeleted(deletedAt(team));
    await deleted.ready;
    const seen = member.pushes.length;
    await admin.orgTree.revokePermission(team, member.claims.sub);
    expect(await listEntry(member, seen, deletedAt(team))).toEqual({ deniedNodes: [team] });
    // The list ends, naming the node.
    await vi.waitFor(() => expect([deleted.readError?.name, (deleted.readError as { nodeId?: string } | undefined)?.nodeId])
      .toEqual(['PermissionDeniedError', team]));

    const after = member.pushes.length;
    await remove(admin, await deal(admin, team, 'After the revoke'));
    // The barrier: the admin's own deleted list holds that delete.
    using own = admin.resources.subscribeDeleted(deletedAt(team));
    await own.ready;
    expect(own.resourceIds).toHaveLength(1);
    expect(member.pushes.slice(after).filter((m) => m.pushes[hashOf(deletedAt(team))] !== undefined)).toEqual([]);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // The tree's own nodes are the resources a page can undelete.
  // MUTATIONS: find every tombstone, and the undeleted node is found; find a tombstone for each
  // delete, and the node deleted twice is found twice; leave an undelete out of the push, and the
  // open deleted list keeps the node.
  it('a node deleted and undeleted is in no deleted list, one deleted twice is in it once, and an open deleted list follows each', async () => {
    const { admin, member, team } = await hostWithMember();
    const [back, twice] = [uuid(), uuid()];
    await admin.orgTree.ensureNode(back, team, 'back', 'Back');
    await admin.orgTree.ensureNode(twice, team, 'twice', 'Twice');
    const nodes = deletedAt(ROOT_NODE_ID, '_OrgNode');
    // A member with no grant holds the deleted list: the tree's deleted nodes are read as the tree is.
    using deleted = member.resources.subscribeDeleted(nodes);
    await deleted.ready;
    expect([deleted.resourceIds, deleted.readError]).toEqual([[], undefined]);

    await admin.orgTree.deleteNode(back);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([back]));
    await admin.orgTree.undeleteNode(back);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([]));
    await admin.orgTree.deleteNode(twice);
    await admin.orgTree.undeleteNode(twice);
    await admin.orgTree.deleteNode(twice);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([twice]));
    const read = await member.resources.queryDeleted(nodes);
    expect(read.snapshots.map((s) => s.resourceId)).toEqual([twice]);
    expect((read.snapshots[0]!.value as { slug: string }).slug).toBe('twice');
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: answer a catch-up from the tombstones written in the gap, whatever followed them, and
  // the tab that slept across a delete and its undelete wakes to a deleted list that holds the node.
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
      [{ query: storedFormOf('deleted', nodes), moment: from }])) as CatchUpPage;
    const entry = page.queries[hashOf(nodes)] as { patch: Record<string, { meta: { deleted: boolean } }> };
    expect(Object.keys(entry.patch)).toEqual([gone]);
    expect(entry.patch[gone]!.meta.deleted).toBe(true);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATIONS: keep `deleted = 0` in `#rowsAt`, which reads what sits at each node a tree change
  // moved, and the undelete's message carries no Deal; read nothing at the nodes that left, and the
  // deleted list keeps a Deal whose node's edge was removed. The undelete comes first, so the first
  // mutation reds at its own assertion and not at the edge's removal, which reads `#rowsAt` too.
  it('a deleted Deal at a deleted node is in no deleted list above, comes back in its node\'s undelete message, and leaves when an edge above is removed', async () => {
    const { admin, member, team } = await hostWithMember();
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, team, 'kid', 'Kid');
    const id = await deal(admin, kid, 'Deleted at kid');
    await remove(admin, id);
    await admin.orgTree.open();
    await admin.orgTree.deleteNode(kid);
    using deleted = admin.resources.subscribeDeleted(deletedAt(team));
    await deleted.ready;
    expect(deleted.resourceIds).toEqual([]);
    expect((await admin.resources.queryDeleted(deletedAt(team))).snapshots).toEqual([]);

    const seen = admin.pushes.length;
    await admin.orgTree.undeleteNode(kid);
    // The one message that carries the node's undelete to the tree also brings the Deal's tombstone back.
    const message = await messageFor(admin, seen, deletedAt(team));
    const entry = message.pushes[hashOf(deletedAt(team))] as { patch?: Record<string, { meta: { deleted: boolean } }> };
    const tree = message.pushes[storedHashOf('current', ORG_TREE_QUERY)] as { patch?: Record<string, unknown> } | undefined;
    expect([Object.keys(entry.patch ?? {}), entry.patch?.[id]?.meta.deleted, Object.keys(tree?.patch ?? {})]).toEqual([[id], true, [kid]]);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([id]));

    await admin.orgTree.removeEdge(team, kid);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([]));
    await admin.orgTree.addEdge(team, kid);
    await vi.waitFor(() => expect(deleted.resourceIds).toEqual([id]));
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: answer `readWhole` in `doCatchUp` for a query when a node was written, and the tab
  // that slept across the tree change reads its deleted list again whole.
  it('a catch-up across a tree change answers a deleted list with a patch', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    const kid = uuid();
    await admin.orgTree.ensureNode(kid, ROOT_NODE_ID, 'kid', 'Kid');
    const id = await deal(admin, kid, 'Deleted at kid');
    await remove(admin, id);
    // The tab's moment is the delete's.
    const from = (await admin.resources.queryDeleted(deletedAt(kid))).snapshots[0]!.meta.validFrom;
    // The tab slept while the node holding the tombstone came under `team`.
    await admin.orgTree.addEdge(team, kid);
    const page = await admin.lmz.callAsync('STAR', universe, (admin.ctn() as any).resources.catchUp(ONTOLOGY_VERSION,
      [{ query: storedFormOf('deleted', deletedAt(team)), moment: from }])) as CatchUpPage;
    const entry = page.queries[hashOf(deletedAt(team))] as { patch?: Record<string, { meta: { deleted: boolean } }>; readWhole?: true };
    expect([entry.readWhole, Object.keys(entry.patch ?? {}), entry.patch?.[id]?.meta.deleted]).toEqual([undefined, [id], true]);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // Three thousand tombstones of about 1 KB each are past one page's 2 MB.
  // MUTATION: answer a deleted list's later pages from its first resource again, and the read never ends.
  it('a deleted list of 3,000 tombstones arrives in pages, and the tab ends holding all of them', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    await deal(admin, team, 'installs the version'); // the first op naming the version installs it
    await host(universe).seedDeletedDealsForTest(3000, team, 1000);
    const first = await admin.lmz.callAsync('STAR', universe, (admin.ctn() as any).resources.queryDeleted(ONTOLOGY_VERSION, deletedAt(team))) as QueryPage;
    expect(first.cursor).toBeDefined();
    expect(first.snapshots.length).toBeLessThan(3000);
    using deleted = admin.resources.subscribeDeleted(deletedAt(team));
    await deleted.ready;
    expect(deleted.resourceIds).toHaveLength(3000);
    expect(new Set(deleted.resourceIds).size).toBe(3000);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATIONS: answer a deleted list whatever version it names, and the stale page reads it; leave a
  // deleted list's rows out of a version change's drain, and its row outlives the change.
  it('a page on a stale version is answered OntologyStaleError, and a version change ends the subscription as it ends a current list\'s', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    await deal(admin, team, 'installs the version');
    using deleted = admin.resources.subscribeDeleted(deletedAt(team));
    using live = admin.resources.subscribeCurrent({ typeName: 'Deal', nodeId: team });
    await Promise.all([deleted.ready, live.ready]);
    const rows = () => (runInDurableObject as any)(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) =>
      ctx.storage.sql.exec(`SELECT topic FROM Subscriptions WHERE kind = 'query' ORDER BY topic`).toArray().map((r) => r.topic as string));
    expect(await rows()).toEqual(sorted([hashOf(deletedAt(team)), storedHashOf('current', { typeName: 'Deal', nodeId: team })]));

    await host(universe).installTypesForTest('v2', TYPES);
    expect(await rows()).toEqual([]);
    // A page built against a version this host does not run.
    const old = await pageClient(await loginAt(universe), 'tab1', 'a-version-this-host-does-not-run');
    const stale = await old.resources.queryDeleted(deletedAt(team)).then(() => undefined, (e: unknown) => e);
    expect(isOntologyStaleError(stale), `expected OntologyStaleError, got ${stale}`).toBe(true);
    using again = old.resources.subscribeDeleted(deletedAt(team));
    expect(isOntologyStaleError(await again.ready.then(() => undefined, (e: unknown) => e))).toBe(true);
    for (const c of [admin, member, old]) c[Symbol.dispose]();
  });
});
