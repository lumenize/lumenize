/**
 * What a commit brings the live queries it touched: a message naming its moment, and the batch
 * that message starts. Covered: create / reparent-in / reparent-out / delete membership
 * transitions (ordered); the delivery split (a reader of the query's node holds every result, and
 * a tab that cannot read it holds no row and is sent nothing); an unrelated typeName sends no
 * message; a content-only edit leaves the ids unchanged and brings the new value.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot, TransactionResult } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, createSubject } from '../../test-helpers';
import { NebulaClientTest } from './index';

const VERSION = 'v1';
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');
const uniqueStar = () => `c2r-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;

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
async function vf(c: NebulaClientTest, star: string, id: string): Promise<string> {
  c.callStarRead(star, VERSION, id);
  return (await waitForSuccess(c) as Snapshot).meta.validFrom;
}
/** A result's ids carry no order, so both sides of a comparison are sorted. */
const sortedIds = (ids?: readonly string[]): string[] => [...(ids ?? [])].sort();

describe('a commit tells the live queries it touched', () => {
  // A list the tab holds through `subscribeCurrent`, so each commit's message starts a batch that
  // names it: a raw subscribe's row would be dropped by the tab's first batch.
  it('create / reparent-in / reparent-out / delete each bring the list its new membership', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const P = crypto.randomUUID(), Q = crypto.randomUUID();
    const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } };
    using list = b.resources.subscribeCurrent(query);
    await list.ready;
    expect(list.resourceIds).toEqual([]); // empty initially
    const holds = async (ids: string[]) => vi.waitFor(() => expect(sortedIds(list.resourceIds)).toEqual(sortedIds(ids)));

    // create: c1 joins
    const c1 = crypto.randomUUID();
    const e1 = await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } } });
    await holds([c1]);

    // create: c2 joins
    const c2 = crypto.randomUUID();
    await commit(a, star, { [c2]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c2' } } });
    await holds([c1, c2]);

    // reparent-in: c3 starts under Q, then its parent field is edited to P
    const c3 = crypto.randomUUID();
    const e3 = await commit(a, star, { [c3]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: Q, label: 'c3' } } });
    await commit(a, star, { [c3]: { op: 'update', ifUnchangedSince: e3, value: { parent: P, label: 'c3' } } });
    await holds([c1, c2, c3]);

    // reparent-out: c1's parent edited away to Q → leaves membership
    await commit(a, star, { [c1]: { op: 'update', ifUnchangedSince: e1, value: { parent: Q, label: 'c1' } } });
    await holds([c2, c3]);

    // delete: c2 removed → leaves membership
    await commit(a, star, { [c2]: { op: 'delete', ifUnchangedSince: (await committedVersion(a, star, c2)) } });
    await holds([c3]);

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('a mutation to an UNRELATED typeName sends no message', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const P = crypto.randomUUID();
    using list = b.resources.subscribeCurrent({ typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } });
    await list.ready;

    const baseline = b.pushes.length;
    // Unrelated: a Parent-typed resource. typeName 'Parent' ∉ {Child} → no message.
    await commit(a, star, { [P]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    // Related anchor: a Child create DOES send one. When its batch lands, the count must be
    // baseline+1 (only the related one). Mutation: drop the touched-type filter → the unrelated
    // Parent create also sent one → count baseline+2 → red.
    const c1 = crypto.randomUUID();
    await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } } });
    await vi.waitFor(() => expect(list.resourceIds).toEqual([c1]));
    expect(b.pushes.length).toBe(baseline + 1);

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('content-only edit reruns with unchanged ids (idempotent client replace)', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const P = crypto.randomUUID();
    const c1 = crypto.randomUUID();
    const e = await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } } });
    using list = b.resources.subscribeCurrent({ typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } });
    await list.ready;
    expect(list.resourceIds).toEqual([c1]);

    // Content-only edit (label changes, parent unchanged) → the batch brings the new value, and
    // the list holds the same ids.
    await commit(a, star, { [c1]: { op: 'update', ifUnchangedSince: e, value: { parent: P, label: 'renamed' } } });
    await vi.waitFor(() => expect((b._heldForTest(c1)?.value as { label?: string } | undefined)?.label).toBe('renamed'));
    expect(list.resourceIds).toEqual([c1]); // unchanged set

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('delivery split: a reader of the root gets every id, and a reader of one node below it is told it cannot read the root', async () => {
    const star = uniqueStar();
    const { client: a, accessToken } = await admin(star);
    const P = crypto.randomUUID();
    a.callStarEnsureNode(star, ROOT_NODE_ID, 'pub', 'Pub');
    await vi.waitFor(() => expect(a.lastResult).toBeDefined());
    const pub = a.lastResult as string;
    a.callStarEnsureNode(star, ROOT_NODE_ID, 'priv', 'Priv');
    await vi.waitFor(() => expect(a.lastResult).toBeDefined());
    const priv = a.lastResult as string;

    // user granted read on pub only.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, star, accessToken, 'coach@example.com');
    const { client: user, payload } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'coach@example.com');
    a.callStarSetPermission(star, pub, payload.sub, 'read');
    await waitForSuccess(a);

    // The admin, who reads the root, and the user, who reads `pub` alone, on one query.
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } };
    using adminList = b.resources.subscribeCurrent(query);
    await adminList.ready;
    using userList = user.resources.subscribeCurrent(query);
    // The user's batch answers it cannot read the root, and it holds no row after it.
    await expect(userList.ready).rejects.toMatchObject({ name: 'PermissionDeniedError', nodeId: ROOT_NODE_ID });

    // create c1 (pub, user-readable) + c2 (priv, denied) in one txn.
    const c1 = crypto.randomUUID(), c2 = crypto.randomUUID();
    const nu = user.pushes.length;
    await commit(a, star, {
      [c1]: { op: 'create', typeName: 'Child', nodeId: pub, value: { parent: P, label: 'c1' } },
      [c2]: { op: 'create', typeName: 'Child', nodeId: priv, value: { parent: P, label: 'c2' } },
    });

    // The admin, who holds dominion: both ids.
    await vi.waitFor(() => expect(sortedIds(adminList.resourceIds)).toEqual(sortedIds([c1, c2])));
    // The user holds no row, so the commit sent it nothing. Mutation: register a denied caller's
    // row → the user is sent the commit's moment → red.
    expect(user.pushes.length).toBe(nu);

    a[Symbol.dispose](); b[Symbol.dispose](); user[Symbol.dispose]();
  });
});

/** Read a child's current version (for delete in the transitions test). */
async function committedVersion(c: NebulaClientTest, star: string, id: string): Promise<string> {
  c.callStarRead(star, VERSION, id);
  return (await waitForSuccess(c) as Snapshot).meta.validFrom;
}
