/**
 * NebulaClient.resources.read + .transaction — v3 (engine-wired).
 *
 * Covers:
 *   - `client.resources.read(rt, rid)` Promise correlation via requestId
 *   - `client.resources.transaction(ops, options?)`: resolves `committed` only when
 *     every op landed, and otherwise rejects (ADR-026) with `TransactionRefusedError`
 *     carrying each op's fate (`validation-failed` / `permission-denied` /
 *     `use-server`), or `InvalidArgumentError` for an op that names no version
 *   - Sequential transactions chain versions in order
 *
 * Drives a REAL Star (the no-mock backing for the engine's unit suite).
 *
 * NOTE: no test here sends a repeat by hand. A Client sends a write again only after a reconnect
 * whose host could not keep its answer, which the `client-outcome` scenario drives; the server's
 * recognition of a repeat is covered by `recognition.test.ts` and the
 * `each-transaction-gets-one-moment` scenario.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot, TransactionOutcome, TransactionResourceResolution } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, foundAndLogin, createSubject, ownerOf } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = `interface TestResource { title: string; }`;

function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

/** Pull the committed version for `rid` out of a committed outcome. */
function committedMoment(outcome: TransactionOutcome, rid: string): string {
  if (outcome.kind !== 'committed') throw new Error(`Expected committed, got ${outcome.kind}`);
  const r = outcome.resources[rid];
  if (r?.kind !== 'committed') throw new Error(`Expected committed resource, got ${r?.kind}`);
  return r.validFrom;
}

type Refusal = { name: string; retryable?: true; resources: Record<string, TransactionResourceResolution> };

/** The `TransactionRefusedError` a transaction rejects with; a commit fails the test. */
async function refusalOf(p: Promise<TransactionOutcome>): Promise<Refusal> {
  try {
    const outcome = await p;
    throw new Error(`Expected a refusal, got ${JSON.stringify(outcome)}`);
  } catch (err) {
    if ((err as Error).name !== 'TransactionRefusedError') throw err;
    return err as Refusal;
  }
}

/** Server snapshot from a per-resource `use-server` resolution. */
function useServerSnapshot(refusal: Refusal, rid: string): Snapshot {
  const r = refusal.resources[rid];
  if (r?.kind !== 'use-server') throw new Error(`Expected use-server, got ${r?.kind}`);
  return r.snapshot as unknown as Snapshot;
}

async function setupAdminClient(star: string) {
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  const galaxyName = star.split('.').slice(0, 2).join('.');
  a.client.callStarInstallOntology(star, {
    version: ONTOLOGY_VERSION,
    types: TEST_TYPES,
  });
  await vi.waitFor(() => {
    expect(a.client.callCompleted).toBe(true);
  }, { timeout: 5000 });
  return a;
}

async function setupUserClient(star: string, adminAccessToken: string, email = 'user@example.com') {
  const adminBrowser = new Browser();
  await foundAndLogin(adminBrowser, star, ownerOf('admin@example.com'));
  const userBrowser = new Browser();
  await createSubject(adminBrowser, star, adminAccessToken, email);
  return createInvitedClient(NebulaClientTest, userBrowser, star, star, email);
}

describe('nebula-client.resources.read (v3)', () => {

  it('read() resolves with the snapshot for an existing resource', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    const created = await client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Read me' } },
    });
    const version = committedMoment(created, resourceId);

    const snap = await client.resources.read('TestResource', resourceId);
    expect(snap).not.toBeNull();
    expect((snap!.value as { title: string }).title).toBe('Read me');
    expect(snap!.meta.validFrom).toBe(version);

    client[Symbol.dispose]();
  });

  it('read() resolves with null for a non-existent resource', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);

    const snap = await client.resources.read('TestResource', crypto.randomUUID());
    expect(snap).toBeNull();

    client[Symbol.dispose]();
  });

  it('concurrent read() calls to the same resource are independently correlated', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    await client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Concurrent' } },
    });

    const [a, b, c] = await Promise.all([
      client.resources.read('TestResource', resourceId),
      client.resources.read('TestResource', resourceId),
      client.resources.read('TestResource', resourceId),
    ]);
    expect((a!.value as { title: string }).title).toBe('Concurrent');
    expect((b!.value as { title: string }).title).toBe('Concurrent');
    expect((c!.value as { title: string }).title).toBe('Concurrent');

    client[Symbol.dispose]();
  });
});

describe('nebula-client.resources.transaction (v3)', () => {

  it('retired submit-gate (D7/M2): two transactions to DIFFERENT resources are concurrently in-flight', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const ridA = crypto.randomUUID();
    const ridB = crypto.randomUUID();

    // Fire two transactions to DISTINCT resources WITHOUT awaiting. With the submit-gate RETIRED (D7),
    // both submit immediately, so both `callAsync` Promises sit in `#pendingAsyncCalls` at once. This
    // asserts the TRANSIENT surface (M2), not a self-healing "both committed" end-state. Capable-of-
    // failing: re-add a serial client gate (or the old #inFlightSubmit) and the 2nd transaction queues →
    // the count never reaches 2 → this `vi.waitFor` times out.
    const pA = client.resources.transaction({
      [ridA]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'A' } },
    });
    const pB = client.resources.transaction({
      [ridB]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'B' } },
    });

    await vi.waitFor(() => {
      expect(client.getPendingAsyncCallCount()).toBeGreaterThanOrEqual(2);
    }, { timeout: 3000 });

    const [oA, oB] = await Promise.all([pA, pB]);
    expect(oA.kind).toBe('committed');
    expect(oB.kind).toBe('committed');
    expect(client.getPendingAsyncCallCount()).toBe(0); // both settled + cleaned up (no leak)

    client[Symbol.dispose]();
  });

  it('committed: happy-path create resolves top-level committed + per-resource version', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    const outcome = await client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Hi' } },
    });
    expect(outcome.kind).toBe('committed');
    const version = committedMoment(outcome, resourceId);

    const snap = await client.resources.read('TestResource', resourceId);
    expect((snap!.value as { title: string }).title).toBe('Hi');
    expect(snap!.meta.validFrom).toBe(version);

    client[Symbol.dispose]();
  });

  it('an empty transaction settles at once as committed with no resources', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    // Raced, because the failure this guards is a Promise that never settles. Mutation: send the
    // empty batch through the queue → it occupies no key, never concludes, and the race times out.
    const outcome = await Promise.race([
      client.resources.transaction({}),
      new Promise((_, reject) => setTimeout(() => reject(new Error('the empty transaction never settled')), 3000)),
    ]);
    expect(outcome).toEqual({ kind: 'committed', resources: {} });
    client[Symbol.dispose]();
  });

  it('validation-failed: bad value rejects with a per-resource validation-failed', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    // title must be string per TEST_TYPES; pass a number instead
    const refusal = await refusalOf(client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 42 as unknown as string } },
    }));
    expect(refusal.resources[resourceId]?.kind).toBe('validation-failed');
    const r = refusal.resources[resourceId];
    expect(r?.kind === 'validation-failed' && r.errors).toBeDefined();
    expect('retryable' in refusal).toBe(false);

    client[Symbol.dispose]();
  });

  it('validation-failed: bad value on update rejects with validation-failed', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    const created = await client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'Valid' } },
    });
    const version = committedMoment(created, resourceId);

    const refusal = await refusalOf(client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: version, value: { title: 42 as unknown as string } },
    }));
    expect(refusal.resources[resourceId]?.kind).toBe('validation-failed');

    client[Symbol.dispose]();
  });

  it('permission-denied: non-admin user write rejects with permission-denied', async () => {
    const star = uniqueStar();
    const { client: admin, accessToken } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
    await vi.waitFor(() => { expect(admin.callCompleted).toBe(true); }, { timeout: 5000 });
    const nodeId = admin.lastResult as string;

    const createOutcome = await admin.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: { title: 'Secret' } },
    });
    const version = committedMoment(createOutcome, resourceId);

    const { client: user } = await setupUserClient(star, accessToken);
    const refusal = await refusalOf(user.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: version, value: { title: 'Hacked' } },
    }));
    expect(refusal.resources[resourceId]?.kind).toBe('permission-denied');

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });

  it('no-disclosure: unauthorized update naming a stale moment rejects permission-denied — never a snapshot', async () => {
    const star = uniqueStar();
    const { client: admin, accessToken } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
    await vi.waitFor(() => { expect(admin.callCompleted).toBe(true); }, { timeout: 5000 });
    const nodeId = admin.lastResult as string;

    const createOutcome = await admin.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: { title: 'Secret-v1' } },
    });
    committedMoment(createOutcome, resourceId);

    // Unauthorized user probes naming a moment before the resource was created. The permission
    // check runs before the conflict check, so the write's own `write` refusal answers. A conflict
    // decided first would send the client to catch up instead, and its read would end on the
    // node's `read` denial. Neither path carries the value: a refusal names the resource alone.
    const { client: user } = await setupUserClient(star, accessToken);
    const refusal = await refusalOf(user.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: '2000-01-01T00:00:00.000Z', value: { title: 'probe' } },
    }));
    expect(refusal.resources[resourceId]).toEqual({ kind: 'permission-denied', nodeId, permission: 'write' });
    expect(JSON.stringify(refusal.resources)).not.toContain('Secret-v1');

    admin[Symbol.dispose]();
    user[Symbol.dispose]();
  });

  it('a stale update with an invalid value: the conflict wins when another writer moved the resource on', async () => {
    const star = uniqueStar();
    const { client, accessToken } = await setupAdminClient(star);
    const { client: other, payload } = await setupUserClient(star, accessToken, 'other@example.com');
    await client.orgTree.setPermission(ROOT_NODE_ID, payload.sub, 'write');
    const resourceId = crypto.randomUUID();

    const created = await client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'V1' } },
    });
    const v1 = committedMoment(created, resourceId);
    const update = await other.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: v1, value: { title: 'V2' } },
    });
    if (update.kind !== 'committed') throw new Error('Expected committed');

    // A stale version AND an invalid value. Someone else wrote what followed v1, so this cannot be
    // a repeat: the Step-4.5 hint keeps it out of the validator, the conflict surfaces at Step 9,
    // and the default resolver (use-server) decides. Mutation: validate every suspect → this reads
    // validation-failed.
    const refusal = await refusalOf(client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: v1, value: { title: 42 as unknown as string } },
    }));
    expect(refusal.resources[resourceId]?.kind).toBe('use-server');
    expect((useServerSnapshot(refusal, resourceId).value as { title: string }).title).toBe('V2');

    client[Symbol.dispose](); other[Symbol.dispose]();
  });

  it('a stale update with an invalid value from the writer of the newer version is validated, so validation-failed wins', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const resourceId = crypto.randomUUID();

    const created = await client.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'V1' } },
    });
    const v1 = committedMoment(created, resourceId);
    const update = await client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: v1, value: { title: 'V2' } },
    });
    if (update.kind !== 'committed') throw new Error('Expected committed');

    // The same writer wrote what followed v1, so this might be a repeat of that write, whose value
    // recognition compares after the validator fills it: it reaches the validator, and the invalid
    // value answers first. Mutation: let Step 4.5 skip every suspect → this resolves use-server.
    const refusal = await refusalOf(client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: v1, value: { title: 42 as unknown as string } },
    }));
    expect(refusal.resources[resourceId]?.kind).toBe('validation-failed');

    client[Symbol.dispose]();
  });


  it('rejects, never throws, when the version cannot be auto-derived (resource not in local store)', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);

    // An update naming no version, for a resource the client never created/subscribed — a programming
    // error the page refuses, through the Promise like every other (ADR-026).
    let p!: Promise<TransactionOutcome>;
    expect(() => {
      p = client.resources.transaction({
        [crypto.randomUUID()]: { op: 'update', typeName: 'TestResource', value: { title: 'orphan' } },
      });
    }).not.toThrow();
    const refusal = await p.catch((e: Error) => e) as Error;
    expect(refusal.name).toBe('InvalidArgumentError');
    expect(refusal.message).toMatch(/can't auto-derive ifUnchangedSince/);

    client[Symbol.dispose]();
  });

  it('explicit version bypasses auto-derive (works even when the resource is absent from the local store)', async () => {
    const star = uniqueStar();
    const { client: a } = await setupAdminClient(star);
    const b = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
    const resourceId = crypto.randomUUID();

    const created = await a.resources.transaction({
      [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'V1' } },
    });
    const version = committedMoment(created, resourceId);

    // b never created/subscribed this resource, so its local store is empty —
    // an OMITTED version would throw. The EXPLICIT version bypasses the store lookup.
    const outcome = await b.client.resources.transaction({
      [resourceId]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: version, value: { title: 'V2-by-B' } },
    });
    expect(outcome.kind).toBe('committed');

    a[Symbol.dispose]();
    b.client[Symbol.dispose]();
  });

  it('multi-resource batch mixes auto-derived and explicit versions', async () => {
    const star = uniqueStar();
    const { client } = await setupAdminClient(star);
    const ridAuto = crypto.randomUUID();
    const ridExplicit = crypto.randomUUID();

    const created = await client.resources.transaction({
      [ridAuto]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'A1' } },
      [ridExplicit]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'B1' } },
    });
    const explicitVersion = committedMoment(created, ridExplicit);

    const outcome = await client.resources.transaction({
      [ridAuto]: { op: 'update', typeName: 'TestResource', value: { title: 'A2' } },                 // auto-derived
      [ridExplicit]: { op: 'update', typeName: 'TestResource', ifUnchangedSince: explicitVersion, value: { title: 'B2' } }, // explicit
    });
    expect(outcome.kind).toBe('committed');
    expect((await client.resources.read('TestResource', ridAuto))!.value).toMatchObject({ title: 'A2' });
    expect((await client.resources.read('TestResource', ridExplicit))!.value).toMatchObject({ title: 'B2' });

    client[Symbol.dispose]();
  });
});
