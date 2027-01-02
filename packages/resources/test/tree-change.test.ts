/**
 * The tree's own nodes, read by a member who holds no grant anywhere: every member of a host sees
 * its whole tree (ADR-008), through the reads any resource takes, with no subtree and no grant.
 *
 * vitest-plugin rather than `/live` for what each case must see that a running system does not
 * show on demand: SQLite's plan for the page read, the exact entries of two pushes in a row, a
 * batch asked from a moment chosen by hand, and an `_InviteStatus`, which only the plane
 * writes. The `/live` scenario `tree-change-moves-lists` drives the tree's changes through members'
 * lists on a running Star.
 */
import { describe, it, expect, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { mesh } from '@lumenize/mesh/client';
import { ABOUT_NODE_ID, NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { storedFormOf, storedHashOf } from '@lumenize/resources';
import type { PushMessage, QueryDescriptor, QueryPage, Snapshot, SyncPage } from '@lumenize/resources';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';
import type { ResourcesHostDO } from './test-worker';

/** A page's client that keeps every message and every resource update it is sent, in order. */
class RecordingClient extends NebulaClient {
  readonly pushes: PushMessage[] = [];
  readonly updates: Array<{ resourceId: string; result: unknown }> = [];
  @mesh()
  override handlePush(message: PushMessage): void {
    this.pushes.push(message);
    super.handlePush(message);
  }
  override applyResourceUpdate(resourceType: string, resourceId: string, result: Parameters<NebulaClient['applyResourceUpdate']>[2], from?: Parameters<NebulaClient['applyResourceUpdate']>[3]): void {
    this.updates.push({ resourceId, result });
    super.applyResourceUpdate(resourceType, resourceId, result, from);
  }
}

async function pageClient(login: Login, tab = 'tab1'): Promise<RecordingClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new RecordingClient({
    instanceName: `${login.sub}.${tab}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

const uuid = () => crypto.randomUUID();
const TREE: QueryDescriptor = { typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: {} };
const host = (universe: string) => env.STAR.getByName(universe) as unknown as DurableObjectStub<ResourcesHostDO>;
const rejection = async (promise: Promise<unknown>): Promise<string> => promise.then(() => 'resolved', (e: Error) => e.message);

/** A host whose admin made `team` under the root, and a member of it holding no grant anywhere. */
async function hostWithMember() {
  const universe = uniqueScope();
  const admin = await pageClient(await loginAt(universe));
  const team = uuid();
  await admin.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
  const member = await pageClient(await loginAt(universe));
  return { universe, admin, member, team };
}

/** The message `client` was sent after `from` of them, once it arrives: the commit's moment alone. */
async function messageAfter(client: RecordingClient, from: number): Promise<PushMessage> {
  await vi.waitFor(() => expect(client.pushes.length).toBeGreaterThan(from));
  const message = client.pushes[from]!;
  expect(Object.keys(message)).toEqual(['moment']);
  return message;
}

describe('a member with no grant anywhere reads the tree', { timeout: 120000 }, () => {
  // MUTATION: ask `read` at the query's node for the tree as for any type, and each read is denied.
  it('by a query, by a read of one node and by a batch, and the page read goes through the index of current nodes', async () => {
    const { universe, admin, member, team } = await hostWithMember();
    const page = await member.resources.queryCurrent(TREE) as QueryPage;
    expect(page.deniedNodes).toBeUndefined();
    expect(page.snapshots.map((x) => x.resourceId).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID, team].sort());

    const node = await member.resources.read('_OrgNode', team) as Snapshot;
    expect((node.value as { slug: string }).slug).toBe('team');

    // A filter over the tree's nodes runs with no index and no `allowScan`.
    const named = await member.resources.queryCurrent({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: { 'value.slug': 'team' } }) as QueryPage;
    expect(named.snapshots.map((x) => x.resourceId)).toEqual([team]);

    // A batch brings a node with no path to the root, which no subtree holds.
    const orphan = uuid();
    await admin.orgTree.ensureNode(orphan, team, 'orphan', 'Orphan');
    await admin.orgTree.removeEdge(team, orphan);
    const caught = await member.lmz.callAsync('STAR', universe, (member.ctn() as any).resources.sync(ONTOLOGY_VERSION,
      { moment: node.meta.validFrom, subscriptions: [{ query: storedFormOf('current', TREE) }] })) as SyncPage;
    const entry = caught.queries[storedHashOf('current', TREE)] as { entered?: string[] };
    expect([entry?.entered, Object.keys(caught.resources)], JSON.stringify(caught)).toEqual([[orphan], [orphan]]);

    // MUTATION: read the tree's page through the node index, as a scan of any type does, and the
    // plan names that index.
    const plan = await host(universe).treePagePlanForTest();
    expect(plan.length).toBeGreaterThan(0);
    for (const detail of plan) expect(detail).toContain('idx_Snapshots_orgNodes');
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // The orphan sits under no node the member could hold a grant above, and the second push is the
  // one a subscriber shut out at the first would miss.
  // MUTATION: check `read` at the query's node in a batch for the tree as for any type, and the
  // member's list ends at the first batch, so the second change never arrives. Test a node's write
  // against the query's subtree, and the orphan's relabel reaches nobody.
  it('holds the tree\'s query across two commits, receiving an orphan\'s relabel and a delete', async () => {
    const { admin, member, team } = await hostWithMember();
    const orphan = uuid();
    await admin.orgTree.ensureNode(orphan, team, 'orphan', 'Orphan');
    await admin.orgTree.removeEdge(team, orphan);
    using tree = member.resources.subscribeCurrent(TREE);
    await tree.ready;
    expect([...tree.resourceIds!].sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID, team, orphan].sort());
    expect(tree.readError).toBeUndefined();

    let seen = member.pushes.length;
    await admin.orgTree.relabelNode(orphan, 'Still here');
    await messageAfter(member, seen);
    await vi.waitFor(() => expect(member._heldForTest(orphan)?.value.label).toBe('Still here'));

    seen = member.pushes.length;
    await admin.orgTree.deleteNode(team);
    await messageAfter(member, seen);
    await vi.waitFor(() => expect([...tree.resourceIds!].sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID, orphan].sort()));
    expect(tree.readError).toBeUndefined();
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: check `read` at a node's own place before sending its snapshot to a subscriber, and
  // the member is sent a denial; check it in a read by id, and the read of a deleted node throws,
  // since the tree no longer holds the node to check at.
  it('receives the tombstone on a subscription to one node, and a read of the deleted node answers it', async () => {
    const { admin, member, team } = await hostWithMember();
    using held = member.resources.subscribe('_OrgNode', team);
    await held.snapshot;
    await admin.orgTree.deleteNode(team);
    await vi.waitFor(() => {
      const last = member.updates.filter((u) => u.resourceId === team).at(-1)?.result as Snapshot | undefined;
      expect(last?.meta?.deleted).toBe(true);
    });
    const tombstone = await member.resources.read('_OrgNode', team) as Snapshot;
    expect(tombstone.meta.deleted).toBe(true);
    expect(tombstone.meta.validTo).toBe(tombstone.meta.validFrom);
    expect((tombstone.value as { slug: string }).slug).toBe('team');
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // A write to a resource leaves its writer's tab out, since that tab holds what it wrote. A tree
  // call writes nothing in the tab, so its node goes to the writer's own subscription too.
  // MUTATION: leave the writer's tab out of a node's push, and the relabel never reaches it.
  it('a node\'s writer receives the node on their own subscription to it', async () => {
    const { admin, member, team } = await hostWithMember();
    using held = admin.resources.subscribe('_OrgNode', team);
    await held.snapshot;
    await admin.orgTree.relabelNode(team, 'Mine to relabel');
    await vi.waitFor(() => {
      const last = admin.updates.filter((u) => u.resourceId === team).at(-1)?.result as Snapshot | undefined;
      expect((last?.value as { label?: string } | undefined)?.label).toBe('Mine to relabel');
    });
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: read every type whose name starts with `_` as the tree is read, and the member reads
  // an invite's status row, which names an address.
  it('is refused a Board at the same node, and an invite\'s status by query, by subscribe, by read and by batch', async () => {
    const { universe, admin, member } = await hostWithMember();
    const board = uuid();
    const made = await admin.resources.transaction({ [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'b' } } });
    expect(made.kind, JSON.stringify(made)).toBe('committed');
    // A one-time read the member may not make rejects naming the node (ADR-026).
    const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);
    expect(await deniedAt(member.resources.queryCurrent({ typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {} }))).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);

    const node = await member.resources.read('_OrgNode', ROOT_NODE_ID) as Snapshot;
    const status = uuid();
    expect((await host(universe).seedInviteStatusForTest(status)).ok).toBe(true);
    const INVITES: QueryDescriptor = { typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: {} };
    // The positive control: the admin reads the row each way the member is refused.
    expect(((await admin.resources.queryCurrent(INVITES)) as QueryPage).snapshots.map((x) => x.resourceId)).toEqual([status]);

    expect(await deniedAt(member.resources.queryCurrent(INVITES))).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    using list = member.resources.subscribeCurrent(INVITES);
    expect(await deniedAt(list.ready)).toEqual(['PermissionDeniedError', ROOT_NODE_ID]);
    expect(list.resourceIds).toBeUndefined();
    expect(await rejection(member.resources.read('_InviteStatus', status))).toMatch(/permission/i);
    const caught = await member.lmz.callAsync('STAR', universe, (member.ctn() as any).resources.sync(ONTOLOGY_VERSION,
      { moment: node.meta.validFrom, subscriptions: [{ query: storedFormOf('current', INVITES) }] })) as SyncPage;
    expect(caught.queries[storedHashOf('current', INVITES)]).toEqual({ deniedNodes: [ROOT_NODE_ID] });
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });

  // MUTATION: have a batch check `read` for the tree's query as for any type, and the revoke's batch
  // ends the member's list where it belongs to bring the node the revoke wrote.
  it('whose only grant is revoked keeps the tree\'s query and receives the node that revoke wrote', async () => {
    const { admin, member, team } = await hostWithMember();
    await admin.orgTree.setPermission(team, member.claims.sub, 'read');
    using tree = member.resources.subscribeCurrent(TREE);
    await tree.ready;
    const seen = member.pushes.length;
    await admin.orgTree.revokePermission(team, member.claims.sub);
    const revoked = await messageAfter(member, seen);
    await vi.waitFor(() => expect(member._heldForTest(team)?.meta.validFrom).toBe(revoked.moment));
    // The next change still reaches the member, whose row the revoke's batch left.
    const next = member.pushes.length;
    await admin.orgTree.relabelNode(team, 'Renamed');
    await messageAfter(member, next);
    await vi.waitFor(() => expect(member._heldForTest(team)?.value.label).toBe('Renamed'));
    expect(tree.readError).toBeUndefined();
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });
});

describe('batches that name the same moments share what they read, and each is checked for itself', { timeout: 120000 }, () => {
  // MUTATION: leave the moment out of the key `doSync` shares a resource's version under, and the
  // first batch finds no change, since its two versions are one row.
  // MUTATION: answer a batch's query from what the batch before it was admitted to, and the
  // member's batch carries the Board.
  it('a second batch answers as the first, a member with no grant is denied the same batch, and a later commit is not answered from before it', async () => {
    const { universe, admin, member } = await hostWithMember();
    const board = uuid();
    const made = await admin.resources.transaction({ [board]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'first' } } });
    expect(made.kind, JSON.stringify(made)).toBe('committed');
    const from = (await admin.resources.read('Board', board) as Snapshot).meta.validFrom;
    const retitle = async (title: string) => {
      const current = await admin.resources.read('Board', board) as Snapshot;
      const outcome = await admin.resources.transaction({ [board]: { op: 'update', typeName: 'Board', ifUnchangedSince: current.meta.validFrom, value: { title } } });
      expect(outcome.kind, JSON.stringify(outcome)).toBe('committed');
      return (await admin.resources.read('Board', board) as Snapshot).meta.validFrom;
    };
    const BOARDS: QueryDescriptor = { typeName: 'Board', nodeId: ROOT_NODE_ID, filter: {} };
    const hash = storedHashOf('current', BOARDS);
    const batch = (client: RecordingClient) => client.lmz.callAsync('STAR', universe, (client.ctn() as any).resources.sync(ONTOLOGY_VERSION,
      { moment: from, subscriptions: [{ query: storedFormOf('current', BOARDS) }] })) as Promise<SyncPage>;

    const second = await retitle('second');
    const first = await batch(admin);
    expect(first.endMoment).toBe(second);
    expect((first.resources[board] as { previousValidFrom?: string }).previousValidFrom).toBe(from);
    expect(await batch(admin)).toEqual(first);

    const denied = await batch(member);
    expect(denied.endMoment).toBe(second);
    expect(denied.queries[hash]).toEqual({ deniedNodes: [ROOT_NODE_ID] });
    expect(denied.resources[board]).toBeUndefined();

    const third = await retitle('third');
    const later = await batch(admin);
    expect(later.endMoment).toBe(third);
    expect(later.resources[board]).not.toEqual(first.resources[board]);
    expect((later.resources[board] as { previousValidFrom?: string }).previousValidFrom).toBe(from);

    // The grant is a commit of its own, so the member's batch reads anew and is admitted.
    await admin.orgTree.setPermission(ROOT_NODE_ID, member.claims.sub, 'read');
    const admitted = await batch(member);
    expect(admitted.resources[board]).toEqual(later.resources[board]);
    admin[Symbol.dispose](); member[Symbol.dispose]();
  });
});
