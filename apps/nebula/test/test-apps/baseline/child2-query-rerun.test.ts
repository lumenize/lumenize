/**
 * Child 2 Phase 4 — query rerun on commit (Flow 3 trigger A): `#rerunQueriesForCommit`.
 *
 * The query channel re-delivers by RERUNNING live queries whose `typeName` was
 * touched, re-pushing the full membership (client replaces). Covered: create /
 * reparent-in / reparent-out / delete membership transitions (ordered); the
 * delivery split (readers of the query's node share one payload, and the rest are told they
 * cannot read it); an
 * unrelated typeName triggers NO push; a content-only edit reruns with unchanged
 * ids (idempotent); a read-denied resource stays absent.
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
/** Expected (validFrom, resourceId) order for a set of resource ids. */
async function ordered(c: NebulaClientTest, star: string, ids: string[]): Promise<string[]> {
  const m: Record<string, string> = {};
  for (const id of ids) m[id] = await vf(c, star, id);
  return [...ids].sort((x, y) => m[x] < m[y] ? -1 : m[x] > m[y] ? 1 : (x < y ? -1 : x > y ? 1 : 0));
}
async function nextPush(c: NebulaClientTest, prev: number) {
  await vi.waitFor(() => expect(c.queryUpdateCount).toBeGreaterThan(prev));
}

describe('child2 query rerun on commit (Phase 4)', () => {
  it('create / reparent-in / reparent-out / delete each re-push the correct ordered membership', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const P = crypto.randomUUID(), Q = crypto.randomUUID();
    const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { parent: P } };

    b.callStarSubscribeQuery(star, query);
    await nextPush(b, 0);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual([]); // empty initially

    // create: c1 joins
    const c1 = crypto.randomUUID();
    let n = b.queryUpdateCount;
    const e1 = await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } } });
    await nextPush(b, n);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual([c1]);

    // create: c2 joins
    const c2 = crypto.randomUUID();
    n = b.queryUpdateCount;
    await commit(a, star, { [c2]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c2' } } });
    await nextPush(b, n);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual(await ordered(a, star, [c1, c2]));

    // reparent-in: c3 starts under Q, then its parent field is edited to P
    const c3 = crypto.randomUUID();
    const e3 = await commit(a, star, { [c3]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: Q, label: 'c3' } } });
    n = b.queryUpdateCount;
    await commit(a, star, { [c3]: { op: 'put', ifValidFromMatches: e3, value: { parent: P, label: 'c3' } } });
    await nextPush(b, n);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual(await ordered(a, star, [c1, c2, c3]));

    // reparent-out: c1's parent edited away to Q → leaves membership
    n = b.queryUpdateCount;
    await commit(a, star, { [c1]: { op: 'put', ifValidFromMatches: e1, value: { parent: Q, label: 'c1' } } });
    await nextPush(b, n);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual(await ordered(a, star, [c2, c3]));

    // delete: c2 removed → leaves membership
    n = b.queryUpdateCount;
    await commit(a, star, { [c2]: { op: 'delete', ifValidFromMatches: (await committedVersion(a, star, c2)) } });
    await nextPush(b, n);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual([c3]);

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('a mutation to an UNRELATED typeName triggers no query push', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const P = crypto.randomUUID();
    b.callStarSubscribeQuery(star, { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { parent: P } });
    await nextPush(b, 0);

    const baseline = b.queryUpdateCount;
    // Unrelated: a Parent-typed resource. typeName 'Parent' ∉ {Child} → no rerun.
    await commit(a, star, { [P]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
    // Related anchor: a Child create DOES push. When it lands, count must be
    // baseline+1 (only the related one). Mutation: drop the touched-type filter →
    // the unrelated Parent create also pushed → count baseline+2 → red.
    const c1 = crypto.randomUUID();
    await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } } });
    await nextPush(b, baseline);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual([c1]);
    expect(b.queryUpdateCount).toBe(baseline + 1);

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('content-only edit reruns with unchanged ids (idempotent client replace)', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const P = crypto.randomUUID();
    const c1 = crypto.randomUUID();
    const e = await commit(a, star, { [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } } });
    b.callStarSubscribeQuery(star, { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { parent: P } });
    await nextPush(b, 0);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual([c1]);

    // Content-only edit (label changes, parent unchanged) → rerun, same membership.
    const n = b.queryUpdateCount;
    await commit(a, star, { [c1]: { op: 'put', ifValidFromMatches: e, value: { parent: P, label: 'renamed' } } });
    await nextPush(b, n);
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual([c1]); // unchanged set

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('delivery split: a reader of the root gets every id, and a reader of one node below it is told it cannot read the root', async () => {
    const star = uniqueStar();
    const { client: a, accessToken } = await admin(star);
    const P = crypto.randomUUID();
    a.callStarCreateNode(star, ROOT_NODE_ID, 'pub', 'Pub');
    await vi.waitFor(() => expect(a.lastResult).toBeDefined());
    const pub = a.lastResult as string;
    a.callStarCreateNode(star, ROOT_NODE_ID, 'priv', 'Priv');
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
    const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { parent: P } };
    b.callStarSubscribeQuery(star, query); await nextPush(b, 0);
    user.callStarSubscribeQuery(star, query); await nextPush(user, 0);
    // The user is told at subscribe that it cannot read the root, and holds no row after it.
    expect(user.lastQueryUpdate?.result).toEqual({ resourceIds: [], deniedNodes: [ROOT_NODE_ID] });

    // create c1 (pub, user-readable) + c2 (priv, denied) in one txn.
    const c1 = crypto.randomUUID(), c2 = crypto.randomUUID();
    const nb = b.queryUpdateCount, nu = user.queryUpdateCount;
    await commit(a, star, {
      [c1]: { op: 'create', typeName: 'Child', nodeId: pub, value: { parent: P, label: 'c1' } },
      [c2]: { op: 'create', typeName: 'Child', nodeId: priv, value: { parent: P, label: 'c2' } },
    });
    await nextPush(b, nb);

    // The admin, who holds dominion: both ids.
    expect(b.lastQueryUpdate?.result.resourceIds).toEqual(await ordered(a, star, [c1, c2]));
    expect(b.lastQueryUpdate?.result.deniedNodes).toBeUndefined();
    // The user holds no row, so the commit sent it nothing. Mutation: register a denied caller and
    // treat every subscriber as a reader → the user is sent both ids → red.
    expect(user.queryUpdateCount).toBe(nu);

    a[Symbol.dispose](); b[Symbol.dispose](); user[Symbol.dispose]();
  });
});

/** Read a child's current version (for delete in the transitions test). */
async function committedVersion(c: NebulaClientTest, star: string, id: string): Promise<string> {
  c.callStarRead(star, VERSION, id);
  return (await waitForSuccess(c) as Snapshot).meta.validFrom;
}
