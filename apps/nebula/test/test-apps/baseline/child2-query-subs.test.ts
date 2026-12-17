/**
 * A query's evaluation, the registry's query rows, the `subscribeCurrent` surface and the first
 * push, on a Star with a Parent/Child ontology.
 *
 * Covered: query evaluation (type/deleted/other-parent exclusion + (validFrom,
 * resourceId) ordering), one check at the query's node, one row for two filters that
 * differ only in key order, a refused query registering nothing, a subscriber who can read
 * no result still registering, and an ontology install closing the connection of a client that holds only a query.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID, storedHashOf } from '@lumenize/resources';
import type { Snapshot, TransactionResult, QuerySubscriberRow } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, createSubject, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import { HOST_CLOSE, watching } from './reaper-support';

const VERSION = 'v1';
// Child.parent is the to-one relationship (write shape: by-id string).
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');

const uniqueStar = () => `c2-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;

async function waitForResult(c: NebulaClientTest) {
  await vi.waitFor(() => expect(c.callCompleted).toBe(true));
}
async function waitForSuccess(c: NebulaClientTest) {
  await waitForResult(c);
  expect(c.lastError).toBeUndefined();
  return c.lastResult;
}
async function admin(star: string) {
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  a.client.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await waitForResult(a.client);
  return a;
}
/** Commit a batch; returns the versions map. */
async function commit(c: NebulaClientTest, star: string, ops: Record<string, any>) {
  c.callStarTransaction(star, VERSION, ops);
  const r = await waitForSuccess(c) as TransactionResult;
  if (!r.ok) throw new Error('expected commit ok: ' + JSON.stringify(r));
  return r.validFrom;
}
async function readValidFrom(c: NebulaClientTest, star: string, rid: string): Promise<string> {
  c.callStarRead(star, VERSION, rid);
  const snap = await waitForSuccess(c) as Snapshot;
  return snap.meta.validFrom;
}
async function awaitQueryPush(c: NebulaClientTest) {
  await vi.waitFor(() => expect(c.queryUpdateCount).toBeGreaterThanOrEqual(1));
}

describe('child2 query subscriptions (Phase 3)', () => {
  it('initial push: correct membership (type/deleted/other-parent excluded), (validFrom,resourceId) order', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const P = crypto.randomUUID();
    const Q = crypto.randomUUID();

    // Two children of P co-created in ONE txn (same validFrom → resourceId tiebreaker).
    const c1 = crypto.randomUUID(), c2 = crypto.randomUUID();
    await commit(a, star, {
      [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } },
      [c2]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c2' } },
    });
    // A third child of P in a later txn.
    const c3 = crypto.randomUUID();
    await commit(a, star, {
      [c3]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c3' } },
    });
    // Noise that must NOT appear: a child of a DIFFERENT parent, a deleted child of P,
    // and a Parent-typed resource sharing the P id space.
    const cOther = crypto.randomUUID(), cDel = crypto.randomUUID();
    const committedAt = await commit(a, star, {
      [cOther]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: Q, label: 'other' } },
      [cDel]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'doomed' } },
      [P]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'the parent' } },
    });
    await commit(a, star, { [cDel]: { op: 'delete', ifUnchangedSince: committedAt } });

    // Expected order: the three live P-children sorted by (validFrom, resourceId).
    // Read actual validFroms so the assertion is robust to cross-txn same-ms ties.
    const vf: Record<string, string> = {};
    for (const id of [c1, c2, c3]) vf[id] = await readValidFrom(a, star, id);
    const expected = [c1, c2, c3].sort((x, y) =>
      vf[x] < vf[y] ? -1 : vf[x] > vf[y] ? 1 : (x < y ? -1 : x > y ? 1 : 0));

    // A second admin (no-denial) subscribes the query.
    const { client: b } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const query = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } };
    b.callStarSubscribeQuery(star, query);
    await awaitQueryPush(b);

    expect(b.lastQueryError).toBeUndefined();
    // No-denial subscriber: full resourceIds, no deniedNodes. Mutation: drop the
    // value[field] filter in enumerate → cOther leaks in → red.
    // A result's ids carry no order, so both sides are sorted.
    expect([...(b.lastQueryUpdate?.result.resourceIds ?? [])].sort()).toEqual([...expected].sort());
    expect(b.lastQueryUpdate?.result.deniedNodes).toBeUndefined();
    expect(b.lastQueryUpdate?.result.resourceIds).not.toContain(cOther);
    expect(b.lastQueryUpdate?.result.resourceIds).not.toContain(cDel);
    expect(b.lastQueryUpdate?.result.resourceIds).not.toContain(P);
    // Correlates by the LOCALLY-computable canonical hash (subscribeCurrent is void).
    expect(b.lastQueryUpdate?.queryHash).toBe(storedHashOf('current', query));

    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it('M3: reordered keys / omitted-vs-explicit defaults collapse to ONE queryHash + one row', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const P = crypto.randomUUID();
    const c1 = crypto.randomUUID();
    await commit(a, star, {
      [c1]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } },
    });

    // Two forms that mean the same: the filter's keys in another order, and the scan
    // explicitly not allowed.
    const formA = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P, 'value.label': 'c1' } };
    const formB = { filter: { 'value.label': 'c1', 'value.parent': P }, nodeId: ROOT_NODE_ID, typeName: 'Child', allowScan: false };
    expect(storedHashOf('current', formA)).toBe(storedHashOf('current', formB));

    a.callStarSubscribeQuery(star, formA);
    await awaitQueryPush(a);
    a.callStarSubscribeQuery(star, formB);
    await awaitQueryPush(a);

    a.callStarInspectQuerySubscribers(star);
    const rows = await waitForSuccess(a) as QuerySubscriberRow[];
    // One client, one canonical query → exactly one row (idempotent re-subscribe).
    expect(rows.filter((r) => r.clientAddress === addressOfClient(a))).toHaveLength(1);
    expect(rows[0].queryHash).toBe(storedHashOf('current', formA));

    a[Symbol.dispose]();
  });

  it('a refused query registers nothing: an unknown field, and a field no index can look up', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);

    // A field the type does not declare.
    a.callStarSubscribeQuery(star, { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.nope': 'P' } });
    await vi.waitFor(() => expect(a.lastQueryError?.message).toBe('Child has no field "nope"'));

    // `label` has no index, so a filter on it alone would read every Child.
    a.callStarSubscribeQuery(star, { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.label': 'x' } });
    await vi.waitFor(() => expect(a.lastQueryError?.message).toContain('This filter would read every current Child'));

    // Nothing registered (fail closed).
    a.callStarInspectQuerySubscribers(star);
    const rows = await waitForSuccess(a) as QuerySubscriberRow[];
    expect(rows).toHaveLength(0);

    a[Symbol.dispose]();
  });

  // MUTATION: check each result's node rather than the query's, and the query at the root answers
  // c1 with privNode denied.
  it('a subscriber reads under the node it holds read at, and is told the node when it cannot read it', async () => {
    const star = uniqueStar();
    const { client: adminC, accessToken } = await admin(star);
    const P = crypto.randomUUID();

    // c1 on ROOT (user readable once granted); c2 on a private node (never granted).
    adminC.callStarEnsureNode(star, ROOT_NODE_ID, 'pub', 'Pub');
    await vi.waitFor(() => expect(adminC.lastResult).toBeDefined());
    const pubNode = adminC.lastResult as string;
    adminC.callStarEnsureNode(star, ROOT_NODE_ID, 'priv', 'Priv');
    await vi.waitFor(() => expect(adminC.lastResult).toBeDefined());
    const privNode = adminC.lastResult as string;

    const c1 = crypto.randomUUID(), c2 = crypto.randomUUID();
    await commit(adminC, star, {
      [c1]: { op: 'create', typeName: 'Child', nodeId: pubNode, value: { parent: P, label: 'c1' } },
      [c2]: { op: 'create', typeName: 'Child', nodeId: privNode, value: { parent: P, label: 'c2' } },
    });

    // A non-admin user granted read on pubNode only.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, star, accessToken, 'coach@example.com');
    const { client: user, payload } =
      await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'coach@example.com');
    adminC.callStarSetPermission(star, pubNode, payload.sub, 'read');
    await waitForSuccess(adminC);

    // At the node it reads, every result there; at the root or the other node, none, and the node.
    for (const [nodeId, expected] of [
      [pubNode, { resourceIds: [c1] }],
      [ROOT_NODE_ID, { resourceIds: [], deniedNodes: [ROOT_NODE_ID] }],
      [privNode, { resourceIds: [], deniedNodes: [privNode] }],
    ] as const) {
      user.callStarSubscribeQuery(star, { typeName: 'Child', nodeId, filter: { 'value.parent': P } });
      await awaitQueryPush(user);
      expect(user.lastQueryUpdate?.result).toEqual(expected);
    }

    adminC[Symbol.dispose](); user[Symbol.dispose]();
  });

  // MUTATION: register a denied caller's query, and its row is in the table.
  it('a caller who cannot read the node is told so, not refused, and holds no row', async () => {
    const star = uniqueStar();
    const { client: adminC, accessToken } = await admin(star);
    const P = crypto.randomUUID();
    adminC.callStarEnsureNode(star, ROOT_NODE_ID, 'priv', 'Priv');
    await vi.waitFor(() => expect(adminC.lastResult).toBeDefined());
    const privNode = adminC.lastResult as string;
    const c1 = crypto.randomUUID();
    await commit(adminC, star, {
      [c1]: { op: 'create', typeName: 'Child', nodeId: privNode, value: { parent: P, label: 'c1' } },
    });

    const adminBrowser = new Browser();
    await createSubject(adminBrowser, star, accessToken, 'nope@example.com');
    const { client: user } =
      await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'nope@example.com');

    user.callStarSubscribeQuery(star, { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } });
    await awaitQueryPush(user);
    // Registration succeeded (no error), the push is deniedNodes-only (allow + empty readable).
    expect(user.lastQueryError).toBeUndefined();
    expect(user.lastQueryUpdate?.result.deniedNodes).toEqual([ROOT_NODE_ID]);
    expect(user.lastQueryUpdate?.result.resourceIds ?? []).toEqual([]);

    // No row is written: nothing reaches a caller who cannot read the node, and its client asks
    // again once the tree shows it may.
    adminC.callStarInspectQuerySubscribers(star);
    const rows = await waitForSuccess(adminC) as QuerySubscriberRow[];
    expect(rows.some((r) => r.clientAddress === addressOfClient(user))).toBe(false);

    adminC[Symbol.dispose](); user[Symbol.dispose]();
  });

  it('m1: an ontology install closes the connection of a client that holds only a query', async () => {
    const star = uniqueStar();
    const { client: a } = await admin(star);
    const P = crypto.randomUUID();
    await commit(a, star, {
      [crypto.randomUUID()]: { op: 'create', typeName: 'Child', nodeId: ROOT_NODE_ID, value: { parent: P, label: 'c1' } },
    });

    // A second client with ONLY a query sub (no single-resource sub).
    const browser = new Browser();
    const watched = watching(browser, star);
    const { client: b } = await adminClientAt(NebulaClientTest, browser, star, star, 'admin@example.com', VERSION, watched.config);
    b.callStarSubscribeQuery(star, { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': P } });
    await awaitQueryPush(b);

    // Install v2 → the plane's install drains every kind of row and closes each tab's connection
    // once; the v2 read after it is served. `a` holds no subscription, so its answers arrive.
    a.callStarInstallOntology(star, { version: 'v2', types: TYPES });
    await waitForResult(a);
    a.callStarRead(star, 'v2', P);
    await waitForResult(a);

    // The query-sub-only client's connection closes. Mutation: skip query rows in the install's
    // drain, and b's socket stays open.
    await vi.waitFor(() => expect(watched.closes).toEqual([HOST_CLOSE]));

    a[Symbol.dispose](); b[Symbol.dispose]();
  });
});
