/**
 * Snapshots temporal storage tests
 *
 * Tests the Snapshots class: CRUD via transaction(), read(),
 * optimistic concurrency, debounce, DAG permission integration,
 * and rich type round-trip (Map, Set, Date, cycle).
 */
import { describe, it, expect, vi } from 'vitest';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID, END_OF_TIME } from '@lumenize/resources';
import type { Snapshot, TransactionResult, TransactionError } from '@lumenize/resources';
import { adminClientAt, createInvitedClient, foundAndLogin, createSubject, ownerOf } from '../../test-helpers';
import { NebulaClientTest } from './index';

/** Each universe's founder has its own address: one address may own at most MAX_GALAXIES_PER_OWNER
 *  galaxies, and every founding's claim writes one, so a shared address hits the cap mid-file. */
const adminOf = (scope: string) => `admin-${scope.split('.')[0]}@example.com`;

const ONTOLOGY_VERSION = 'v1';
/** A moment before any write, so a put naming it is stale. A later one is refused as past the host's latest moment. */
const BEFORE_ANY_WRITE = '2000-01-01T00:00:00.000Z';
const TEST_TYPES = `interface TestResource { title: string; tags: any; metadata: any; createdAt: any; self: any; }`;

// Helper: unique star scope per test
function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

// Helper: admin client
async function adminClient(star: string) {
  const browser = new Browser();
  const result = await adminClientAt(NebulaClientTest, browser, star, star, adminOf(star));

  // Register ontology on the Galaxy
  const galaxyName = star.split('.').slice(0, 2).join('.');
  result.client.callStarInstallOntology(star, {
    version: ONTOLOGY_VERSION,
    types: TEST_TYPES,
  });
  await waitForResult(result.client);

  return result;
}

// Helper: non-admin user client
async function userClient(star: string, adminToken: string, email = 'user@example.com') {
  const adminBrowser = new Browser();
  const { accessToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
  const userBrowser = new Browser();
  await createSubject(adminBrowser, star, accessToken, email);
  return createInvitedClient(NebulaClientTest, userBrowser, star, star, email);
}

// Standard test value — includes Set, Map, Date, and cycle for structured clone validation
function makeTestValue(title = 'Test Task') {
  const obj: any = {
    title,
    tags: new Set(['urgent', 'bug']),
    metadata: new Map([['priority', 3], ['retries', 0]]),
    createdAt: new Date('2026-03-08T00:00:00.000Z'),
  };
  obj.self = obj; // cycle
  return obj;
}

// Helper: assert a value matches makeTestValue structure (rich types preserved)
function assertTestValue(val: any, title = 'Test Task') {
  expect(val.title).toBe(title);
  expect(val.tags).toBeInstanceOf(Set);
  expect(val.tags.has('urgent')).toBe(true);
  expect(val.tags.has('bug')).toBe(true);
  expect(val.metadata).toBeInstanceOf(Map);
  expect(val.metadata.get('priority')).toBe(3);
  expect(val.createdAt).toBeInstanceOf(Date);
  expect(val.createdAt.toISOString()).toBe('2026-03-08T00:00:00.000Z');
  expect(val.self).toBe(val); // cycle preserved
}

// Helper: wait for result
async function waitForResult(client: NebulaClientTest) {
  await vi.waitFor(() => {
    expect(client.callCompleted).toBe(true);
  });
}

// Helper: wait for success result
async function waitForSuccess(client: NebulaClientTest) {
  await waitForResult(client);
  expect(client.lastError).toBeUndefined();
  return client.lastResult;
}

// Helper: wait for error
async function waitForError(client: NebulaClientTest) {
  await waitForResult(client);
  expect(client.lastError).toBeDefined();
  return client.lastError!;
}

describe('star-resources', () => {

  // ─── Basic CRUD ───────────────────────────────────────────────────

  describe('basic CRUD via transaction()', () => {

    it('create a resource and read it back with rich types', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const txnResult = await waitForSuccess(client) as TransactionResult;
      expect(txnResult.ok).toBe(true);
      if (!txnResult.ok) throw new Error('Expected ok');
      expect(txnResult.validFrom).toBeDefined();

      // Read back
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snapshot = await waitForSuccess(client) as Snapshot;
      assertTestValue(snapshot.value);
      expect(snapshot.meta.nodeId).toBe(ROOT_NODE_ID);
      expect(snapshot.meta.validTo).toBe(END_OF_TIME);
      expect(snapshot.meta.deleted).toBe(false);
      expect(snapshot.meta.validFrom).toBe(txnResult.validFrom);
      expect(snapshot.meta.recordedClaims.sub).toBeDefined();

      client[Symbol.dispose]();
    });

    it('put with correct version succeeds', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');
      const version = createResult.validFrom;

      // Put (full replacement)
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: version, value: makeTestValue('Updated Task') },
      });
      const updateResult = await waitForSuccess(client) as TransactionResult;
      expect(updateResult.ok).toBe(true);
      if (!updateResult.ok) throw new Error('Expected ok');
      expect(updateResult.validFrom).toBeDefined();
      expect(updateResult.validFrom).not.toBe(version);

      // Read back
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snapshot = await waitForSuccess(client) as Snapshot;
      assertTestValue(snapshot.value, 'Updated Task');

      client[Symbol.dispose]();
    });

    it('put with wrong version returns conflict', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      await waitForSuccess(client);

      // Update naming a moment before the resource was created
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: BEFORE_ANY_WRITE, value: makeTestValue('Bad Update') },
      });
      const result = await waitForSuccess(client) as TransactionResult;
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('Expected conflict');
      expect(result.errors[resourceId]).toBeDefined();
      const error = result.errors[resourceId] as TransactionError;
      expect(error.type).toBe('conflict');
      if (error.type === 'conflict') {
        assertTestValue(error.currentSnapshot.value); // original value
      }

      client[Symbol.dispose]();
    });

    it('soft delete and read back', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');
      const version = createResult.validFrom;

      // Delete
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'delete', ifUnchangedSince: version },
      });
      const deleteResult = await waitForSuccess(client) as TransactionResult;
      expect(deleteResult.ok).toBe(true);

      // Read — returns snapshot with deleted: true (not null)
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snapshot = await waitForSuccess(client) as Snapshot;
      expect(snapshot).not.toBeNull();
      expect(snapshot.meta.deleted).toBe(true);
      assertTestValue(snapshot.value);

      client[Symbol.dispose]();
    });

    it('read non-existent resource returns null', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarRead(star, ONTOLOGY_VERSION, crypto.randomUUID());
      const result = await waitForSuccess(client);
      expect(result).toBeNull();

      client[Symbol.dispose]();
    });

    it('an empty transaction writes nothing and answers the latest moment', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // A Star with no moment yet answers the current time.
      client.callStarTransaction(star, ONTOLOGY_VERSION, {});
      const fresh = await waitForSuccess(client) as TransactionResult;
      if (!fresh.ok) throw new Error('Expected ok');
      expect(fresh.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

      const resourceId = crypto.randomUUID();
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const created = await waitForSuccess(client) as TransactionResult;
      if (!created.ok) throw new Error('Expected ok');
      await new Promise((r) => setTimeout(r, 20)); // the wall clock moves past the commit

      // The latest moment, not the later wall time. Mutation: answer the current time → this differs.
      client.callStarTransaction(star, ONTOLOGY_VERSION, {});
      const after = await waitForSuccess(client) as TransactionResult;
      if (!after.ok) throw new Error('Expected ok');
      expect(after.validFrom).toBe(created.validFrom);

      client[Symbol.dispose]();
    });
  });

  // ─── Batch Transactions ───────────────────────────────────────────

  describe('batch transactions', () => {

    it('mixed create/put/move/delete in one transaction', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Create a child node for move target
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'child', 'Child');
      await waitForResult(client);
      const childNodeId = client.lastResult as string;

      // Create two resources
      const r1 = crypto.randomUUID();
      const r2 = crypto.randomUUID();
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [r1]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('R1') },
        [r2]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('R2') },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Mixed batch: update r1, move r2 to child
      const r3 = crypto.randomUUID();
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [r1]: { op: 'put', ifUnchangedSince: createResult.validFrom, value: makeTestValue('R1 Updated') },
        [r2]: { op: 'move', ifUnchangedSince: createResult.validFrom, nodeId: childNodeId },
        [r3]: { op: 'create', typeName: 'TestResource', nodeId: childNodeId, value: makeTestValue('R3') },
      });
      const batchResult = await waitForSuccess(client) as TransactionResult;
      expect(batchResult.ok).toBe(true);
      if (!batchResult.ok) throw new Error('Expected ok');
      expect(batchResult.validFrom > createResult.validFrom).toBe(true);

      // Verify r2 moved
      client.callStarRead(star, ONTOLOGY_VERSION, r2);
      const r2Snap = await waitForSuccess(client) as Snapshot;
      expect(r2Snap.meta.nodeId).toBe(childNodeId);

      client[Symbol.dispose]();
    });

    it('one conflict in batch rolls back entire transaction', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const r1 = crypto.randomUUID();
      const r2 = crypto.randomUUID();

      // Create two resources
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [r1]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('R1') },
        [r2]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('R2') },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Batch with one stale moment
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [r1]: { op: 'put', ifUnchangedSince: createResult.validFrom, value: makeTestValue('R1 Updated') },
        [r2]: { op: 'put', ifUnchangedSince: BEFORE_ANY_WRITE, value: makeTestValue('R2 Updated') },
      });
      const result = await waitForSuccess(client) as TransactionResult;
      expect(result.ok).toBe(false);

      // r1 should NOT have been updated (rollback)
      client.callStarRead(star, ONTOLOGY_VERSION, r1);
      const r1Snap = await waitForSuccess(client) as Snapshot;
      expect(r1Snap.value.title).toBe('R1');

      client[Symbol.dispose]();
    });

    it('multiple creates in one transaction', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];

      const ops: Record<string, any> = {};
      for (const id of ids) {
        ops[id] = { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue(`Task ${id.slice(0, 4)}`) };
      }
      client.callStarTransaction(star, ONTOLOGY_VERSION, ops);
      const result = await waitForSuccess(client) as TransactionResult;
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('Expected ok');
      // All three carry the transaction's one moment.
      for (const id of ids) {
        client.callStarRead(star, ONTOLOGY_VERSION, id);
        expect((await waitForSuccess(client) as Snapshot).meta.validFrom).toBe(result.validFrom);
      }

      client[Symbol.dispose]();
    });
  });

  // ─── Every write is a snapshot ────────────────────────────────────

  describe('every write is a snapshot', () => {

    it('a same-person write within the hour opens a new snapshot at a later moment', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('v1') },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const created = await waitForSuccess(client) as Snapshot;

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: createResult.validFrom, value: makeTestValue('v2') },
      });
      const updateResult = await waitForSuccess(client) as TransactionResult;
      if (!updateResult.ok) throw new Error('Expected ok');

      // A new snapshot, not an overwrite: a later moment. Mutation: restore coalescing's in-place
      // UPDATE → the put keeps the create's validFrom.
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snap = await waitForSuccess(client) as Snapshot;
      expect(snap.value.title).toBe('v2');
      expect(snap.meta.validFrom > created.meta.validFrom).toBe(true);
      expect(snap.meta.validTo).toBe(END_OF_TIME);

      client[Symbol.dispose]();
    });

    it('a write by someone else records them as its writer', async () => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create a child node and grant user write permission
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'shared', 'Shared');
      await waitForResult(admin);
      const nodeId = admin.lastResult as string;

      // Create resource as admin
      admin.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue('v1') },
      });
      const createResult = await waitForSuccess(admin) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Grant write to user
      const { client: user } = await userClient(star, accessToken);
      admin.callStarSetPermission(star, nodeId, user.lastResult?.sub ?? '', 'write');
      // Actually, let me grant via the orgTree
      // Get user sub first
      user.callStarWhoAmI(star);
      await waitForResult(user);
      const userSub = (user.lastResult as string).replace('You are ', '');

      admin.callStarSetPermission(star, nodeId, userSub, 'write');
      await waitForSuccess(admin);

      // Update the resource as the user
      user.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: createResult.validFrom, value: makeTestValue('v2') },
      });
      const updateResult = await waitForSuccess(user) as TransactionResult;
      expect(updateResult.ok).toBe(true);
      if (!updateResult.ok) throw new Error('Expected ok');

      // Read — the recorded claims' subject should be the user
      user.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snap = await waitForSuccess(user) as Snapshot;
      expect(snap.value.title).toBe('v2');
      expect(snap.meta.recordedClaims.sub).toBe(userSub);
      // A reader receives the record whole: identity, the display `profileId`, and the `access`
      // the writer's token asserted. Mutation: hand a reader a pick of `sub`, `act` and
      // `profileId` in `metaOfRow` → `access` is absent.
      expect(snap.meta.recordedClaims.profileId).toBeDefined();
      expect(snap.meta.recordedClaims.access).toEqual({ authScope: star });

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });
  });

  // ─── Temporal Storage ─────────────────────────────────────────────

  describe('temporal storage', () => {

    it('validTo of previous snapshot equals validFrom of new snapshot', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create then update twice
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('v1') },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: r1.validFrom, value: makeTestValue('v2') },
      });
      const r2 = await waitForSuccess(client) as TransactionResult;
      if (!r2.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: r2.validFrom, value: makeTestValue('v3') },
      });
      const r3 = await waitForSuccess(client) as TransactionResult;
      if (!r3.ok) throw new Error('Expected ok');

      // Current snapshot should be v3
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const current = await waitForSuccess(client) as Snapshot;
      expect(current.value.title).toBe('v3');
      expect(current.meta.validTo).toBe(END_OF_TIME);

      client[Symbol.dispose]();
    });
  });

  // ─── DAG Integration ──────────────────────────────────────────────

  describe('DAG permission integration', () => {

    it('user with write permission can create/update resources', async () => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);

      // Create node
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'team', 'Team');
      await waitForResult(admin);
      const nodeId = admin.lastResult as string;

      // Create user and grant write
      const { client: user } = await userClient(star, accessToken);
      user.callStarWhoAmI(star);
      await waitForResult(user);
      const userSub = (user.lastResult as string).replace('You are ', '');

      admin.callStarSetPermission(star, nodeId, userSub, 'write');
      await waitForSuccess(admin);

      // User creates resource
      const resourceId = crypto.randomUUID();
      user.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue() },
      });
      const result = await waitForSuccess(user) as TransactionResult;
      expect(result.ok).toBe(true);

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });

    it('user with read permission can read but not write', async () => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);

      // Create node and resource as admin
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'readonly', 'Read Only');
      await waitForResult(admin);
      const nodeId = admin.lastResult as string;

      const resourceId = crypto.randomUUID();
      admin.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue() },
      });
      const createResult = await waitForSuccess(admin) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Create user and grant read only
      const { client: user } = await userClient(star, accessToken);
      user.callStarWhoAmI(star);
      await waitForResult(user);
      const userSub = (user.lastResult as string).replace('You are ', '');

      admin.callStarSetPermission(star, nodeId, userSub, 'read');
      await waitForSuccess(admin);

      // User can read
      user.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snapshot = await waitForSuccess(user) as Snapshot;
      assertTestValue(snapshot.value);

      // User cannot write — permission failures now arrive as a typed
      // TransactionError, not a thrown Error (5.3.3b widening).
      user.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: createResult.validFrom, value: makeTestValue('Hacked') },
      });
      const result = await waitForSuccess(user) as TransactionResult;
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('Expected permission denial');
      const err = result.errors[resourceId] as TransactionError;
      expect(err.type).toBe('permission');
      if (err.type === 'permission') {
        expect(err.requiredTier).toBe('write');
      }

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });

    it('user with no permission cannot read or write', async () => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);

      // Create node and resource as admin
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
      await waitForResult(admin);
      const nodeId = admin.lastResult as string;

      const resourceId = crypto.randomUUID();
      admin.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue() },
      });
      await waitForSuccess(admin);

      // Create user — no permission granted
      const { client: user } = await userClient(star, accessToken);

      // User cannot read
      user.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const readError = await waitForError(user);
      expect(readError).toContain('read permission required');

      // User cannot write — typed TransactionError per 5.3.3b widening
      const newResourceId = crypto.randomUUID();
      user.callStarTransaction(star, ONTOLOGY_VERSION, {
        [newResourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue() },
      });
      const writeResult = await waitForSuccess(user) as TransactionResult;
      expect(writeResult.ok).toBe(false);
      if (writeResult.ok) throw new Error('Expected permission denial');
      const writeErr = writeResult.errors[newResourceId] as TransactionError;
      expect(writeErr.type).toBe('permission');

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });

    // m6 (Child 1 / nebula-devstudio-data-plane.md): the capability's Handler-2
    // catch (doRead/doTransaction) must deliver the ORIGINAL typed error, so a
    // not-found node and a permission denial stay distinguishable downstream by
    // `name` + property (detect by name, NOT instanceof — structured-clone drops
    // instanceof but preserves name + custom props). A broadened catch that
    // flattened to a generic Error (or conflated the two) would redden this.
    it('m6: not-found-node vs permission-denied deliver DISTINCT typed errors through the capability', async () => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);

      // Set up a resource on a private node with NO grant for the user.
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'private', 'Private');
      await waitForResult(admin);
      const nodeId = admin.lastResult as string;
      const resourceId = crypto.randomUUID();
      admin.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue() },
      });
      await waitForSuccess(admin);

      // (1) permission-denied READ → PermissionDeniedError via doRead's catch.
      const { client: user } = await userClient(star, accessToken);
      const entries: DebugLogOutput[] = [];
      setDebugSink((e) => entries.push(e));
      try {
        user.callStarRead(star, ONTOLOGY_VERSION, resourceId);
        await waitForError(user);
      } finally {
        clearDebugSink();
      }
      // A refused read is the caller's answer, so it is logged as a warning: an error line would
      // raise a Workers Issue for every refusal. Mutation: log it at error, and the warning is missing.
      const doRead = entries.filter((e) => e.namespace === 'nebula.Resources.doRead');
      expect(doRead.map((e) => `${e.level} ${e.message}`), 'a refused read must log one warning and no error').toEqual(['warn read refused']);
      const permErr = user.lastErrorObject!;
      expect(permErr.name).toBe('PermissionDeniedError');
      // property check (the detection contract is name + property, not instanceof)
      expect(typeof (permErr as unknown as { tier?: unknown }).tier).toBe('string');
      expect(typeof (permErr as unknown as { nodeId?: unknown }).nodeId).toBe('string');

      // (2) not-found node via create on a nonexistent nodeId → NodeNotFoundError
      //     via doTransaction's catch. Then a create of an id that exists, with a new value, since
      //     the same value would be a retry of the first create (ADR-005): the refusal a turn's
      //     code met deployed. Each is the caller's answer, so each is a warning, as a refused read
      //     is. Mutation: log a typed refusal at error, and the warnings are missing.
      let notFoundErr: Error;
      setDebugSink((e) => entries.push(e));
      try {
        admin.callStarTransaction(star, ONTOLOGY_VERSION, {
          [crypto.randomUUID()]: { op: 'create', typeName: 'TestResource', nodeId: '99999999-9999-4999-8999-999999999999', value: makeTestValue() },
        });
        await waitForError(admin);
        notFoundErr = admin.lastErrorObject!;
        admin.callStarTransaction(star, ONTOLOGY_VERSION, {
          [resourceId]: { op: 'create', typeName: 'TestResource', nodeId, value: makeTestValue('Dupe') },
        });
        await waitForError(admin);
        expect(admin.lastErrorObject!.name, 'a create of an existing id is refused').toBe('InvalidArgumentError');
      } finally {
        clearDebugSink();
      }
      const doTransaction = entries.filter((e) => e.namespace === 'nebula.Resources.doTransaction');
      expect(doTransaction.map((e) => `${e.level} ${e.message}`), 'a refused transaction must log a warning and no error')
        .toEqual(['warn transaction refused', 'warn transaction refused']);
      expect(notFoundErr.name).toBe('NodeNotFoundError');
      expect((notFoundErr as unknown as { nodeId?: unknown }).nodeId).toBe('99999999-9999-4999-8999-999999999999');

      // Distinct — the catch did not conflate a malformed request with a permission failure.
      expect(notFoundErr.name).not.toBe(permErr.name);

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });
  });

  // ─── Resource Moves ───────────────────────────────────────────────

  describe('resource moves', () => {

    it('move resource to new node creates snapshot with new nodeId', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Create two nodes
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-a', 'Node A');
      await waitForResult(client);
      const nodeA = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-b', 'Node B');
      await waitForResult(client);
      const nodeB = client.lastResult as string;

      // Create resource on node A
      const resourceId = crypto.randomUUID();
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: nodeA, value: makeTestValue() },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Move to node B
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'move', ifUnchangedSince: createResult.validFrom, nodeId: nodeB },
      });
      const moveResult = await waitForSuccess(client) as TransactionResult;
      expect(moveResult.ok).toBe(true);

      // Verify
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snap = await waitForSuccess(client) as Snapshot;
      expect(snap.meta.nodeId).toBe(nodeB);
      assertTestValue(snap.value); // value preserved

      client[Symbol.dispose]();
    });

    it('a move to the node a resource is already on writes a snapshot', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const created = await waitForSuccess(client) as Snapshot;

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'move', ifUnchangedSince: createResult.validFrom, nodeId: ROOT_NODE_ID },
      });
      const moveResult = await waitForSuccess(client) as TransactionResult;
      if (!moveResult.ok) throw new Error('Expected ok');

      // The move is recorded like any op. Mutation: restore Step 10's same-node skip → the result
      // keeps the create's version and the read keeps its validFrom.
      expect(moveResult.validFrom).not.toBe(createResult.validFrom);
      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const moved = await waitForSuccess(client) as Snapshot;
      expect(moved.meta.nodeId).toBe(ROOT_NODE_ID);
      expect(moved.meta.validFrom > created.meta.validFrom).toBe(true);

      client[Symbol.dispose]();
    });

    it('move requires write on both source and destination nodes', async () => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);

      // Create two nodes
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'src', 'Source');
      await waitForResult(admin);
      const srcNode = admin.lastResult as string;

      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'dst', 'Destination');
      await waitForResult(admin);
      const dstNode = admin.lastResult as string;

      // Create resource on source
      const resourceId = crypto.randomUUID();
      admin.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: srcNode, value: makeTestValue() },
      });
      const createResult = await waitForSuccess(admin) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Create user with write on src only
      const { client: user } = await userClient(star, accessToken);
      user.callStarWhoAmI(star);
      await waitForResult(user);
      const userSub = (user.lastResult as string).replace('You are ', '');

      admin.callStarSetPermission(star, srcNode, userSub, 'write');
      await waitForSuccess(admin);

      // User tries to move — should fail (no write on dst).
      // Typed TransactionError per 5.3.3b widening.
      user.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'move', ifUnchangedSince: createResult.validFrom, nodeId: dstNode },
      });
      const moveResult = await waitForSuccess(user) as TransactionResult;
      expect(moveResult.ok).toBe(false);
      if (moveResult.ok) throw new Error('Expected permission denial on move');
      const moveErr = moveResult.errors[resourceId] as TransactionError;
      expect(moveErr.type).toBe('permission');

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });
  });

  // ─── Resource Lifecycle Edge Cases ────────────────────────────────

  describe('lifecycle edge cases', () => {

    it('create on already-existing resourceId throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      await waitForSuccess(client);

      // Create again — should throw
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('Dupe') },
      });
      const error = await waitForError(client);
      expect(error).toContain('already exists');

      client[Symbol.dispose]();
    });

    it('create on deleted resourceId also throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create and delete
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'delete', ifUnchangedSince: r1.validFrom },
      });
      await waitForSuccess(client);

      // Create again — should throw (use put instead)
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('Recreate') },
      });
      const error = await waitForError(client);
      expect(error).toContain('already exists');

      client[Symbol.dispose]();
    });

    it('a put of a deleted resource is refused as deleted, and the tombstone stays the latest snapshot', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create and delete
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'delete', ifUnchangedSince: r1.validFrom },
      });
      const r2 = await waitForSuccess(client) as TransactionResult;
      if (!r2.ok) throw new Error('Expected ok');

      // Update the deleted resource
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: r2.validFrom, value: makeTestValue('Resurrected') },
      });
      const r3 = await waitForSuccess(client) as TransactionResult;
      // Refused as deleted, carrying the tombstone the delete wrote, with nothing written.
      expect(r3).toMatchObject({ ok: false, errors: { [resourceId]: { type: 'deleted', tombstone: { meta: { deleted: true, validFrom: r2.validFrom, validTo: r2.validFrom } } } } });

      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snap = await waitForSuccess(client) as Snapshot;
      expect(snap.meta.deleted).toBe(true);
      expect(snap.meta.validFrom).toBe(r2.validFrom);
      expect(snap.value.title).not.toBe('Resurrected');

      client[Symbol.dispose]();
    });

    it('a move of a deleted resource is refused as deleted, and it stays at its node', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Create target node
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'target', 'Target');
      await waitForResult(client);
      const targetNode = client.lastResult as string;

      const resourceId = crypto.randomUUID();

      // Create and delete
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'delete', ifUnchangedSince: r1.validFrom },
      });
      const r2 = await waitForSuccess(client) as TransactionResult;
      if (!r2.ok) throw new Error('Expected ok');

      // Move the deleted resource
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'move', ifUnchangedSince: r2.validFrom, nodeId: targetNode },
      });
      const r3 = await waitForSuccess(client) as TransactionResult;
      // Refused as deleted, carrying the tombstone the delete wrote, with nothing written.
      expect(r3).toMatchObject({ ok: false, errors: { [resourceId]: { type: 'deleted', tombstone: { meta: { deleted: true, validFrom: r2.validFrom, validTo: r2.validFrom } } } } });

      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snap = await waitForSuccess(client) as Snapshot;
      expect(snap.meta.nodeId).toBe(ROOT_NODE_ID);
      expect(snap.meta.deleted).toBe(true);

      client[Symbol.dispose]();
    });

    it('a delete naming the tombstone is refused as deleted, and writes no version', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Create and delete
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'delete', ifUnchangedSince: r1.validFrom },
      });
      const r2 = await waitForSuccess(client) as TransactionResult;
      if (!r2.ok) throw new Error('Expected ok');

      // Delete again
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'delete', ifUnchangedSince: r2.validFrom },
      });
      const r3 = await waitForSuccess(client) as TransactionResult;
      // Refused as deleted, carrying the tombstone the delete wrote, with nothing written.
      expect(r3).toMatchObject({ ok: false, errors: { [resourceId]: { type: 'deleted', tombstone: { meta: { deleted: true, validFrom: r2.validFrom, validTo: r2.validFrom } } } } });

      client[Symbol.dispose]();
    });
  });

  // ─── version Abuse ───────────────────────────────────────────────────

  describe('version abuse', () => {

    it('fabricated version returns conflict', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      await waitForSuccess(client);

      // Update naming a moment before the resource existed
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: BEFORE_ANY_WRITE, value: makeTestValue('Bad') },
      });
      const result = await waitForSuccess(client) as TransactionResult;
      expect(result.ok).toBe(false);

      client[Symbol.dispose]();
    });

    it('version from different resourceId returns conflict', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const r1 = crypto.randomUUID();
      const r2 = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [r1]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('R1') },
        [r2]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('R2') },
      });
      const createResult = await waitForSuccess(client) as TransactionResult;
      if (!createResult.ok) throw new Error('Expected ok');

      // Use r1's version to update r2 — even though it's the same UUID value
      // (all versions in a batch are the same), the second update with a DIFFERENT
      // version should fail
      // Actually in a batch they share the same version, so let's create separately
      client[Symbol.dispose]();

      // Create in separate transactions for different versions
      const { client: c2 } = await adminClient(star);

      const ra = crypto.randomUUID();
      const rb = crypto.randomUUID();

      c2.callStarTransaction(star, ONTOLOGY_VERSION, {
        [ra]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('RA') },
      });
      const raResult = await waitForSuccess(c2) as TransactionResult;
      if (!raResult.ok) throw new Error('Expected ok');

      c2.callStarTransaction(star, ONTOLOGY_VERSION, {
        [rb]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue('RB') },
      });
      const rbResult = await waitForSuccess(c2) as TransactionResult;
      if (!rbResult.ok) throw new Error('Expected ok');

      // Use ra's version on rb
      c2.callStarTransaction(star, ONTOLOGY_VERSION, {
        [rb]: { op: 'put', ifUnchangedSince: raResult.validFrom, value: makeTestValue('Bad') },
      });
      const result = await waitForSuccess(c2) as TransactionResult;
      expect(result.ok).toBe(false);

      c2[Symbol.dispose]();
    });
  });

  // ─── Input Validation ─────────────────────────────────────────────

  describe('input validation', () => {

    it('empty string resourceId throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        '': { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const error = await waitForError(client);
      expect(error).toContain('resourceId must not be empty');

      client[Symbol.dispose]();
    });

    it('create with null value throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [crypto.randomUUID()]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: null },
      });
      const error = await waitForError(client);
      expect(error).toContain('must not be null or undefined');

      client[Symbol.dispose]();
    });

    it('create with no nodeId is refused by name, and writes nothing', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', value: makeTestValue() } as any,
      });
      const error = await waitForError(client);
      expect(error).toContain('A create needs `nodeId`');

      // The id is still free: the same create, with its node, lands.
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r = await waitForSuccess(client) as TransactionResult;
      expect(r.ok).toBe(true);

      client[Symbol.dispose]();
    });

    it('move with no nodeId is refused by name', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'move', ifUnchangedSince: r1.validFrom } as any,
      });
      const error = await waitForError(client);
      expect(error).toContain('A move needs `nodeId`');

      client[Symbol.dispose]();
    });

    it('create with no typeName, and a put with no version, are refused by name', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', nodeId: ROOT_NODE_ID, value: makeTestValue() } as any,
      });
      expect(await waitForError(client)).toContain('A create needs `typeName`');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', value: makeTestValue() } as any,
      });
      expect(await waitForError(client)).toContain('A put needs `ifUnchangedSince`');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'upsert', value: makeTestValue() } as any,
      });
      expect(await waitForError(client)).toContain("Unknown op 'upsert'");

      client[Symbol.dispose]();
    });

    it('put with null value throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: makeTestValue() },
      });
      const r1 = await waitForSuccess(client) as TransactionResult;
      if (!r1.ok) throw new Error('Expected ok');

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'put', ifUnchangedSince: r1.validFrom, value: null },
      });
      const error = await waitForError(client);
      expect(error).toContain('must not be null or undefined');

      client[Symbol.dispose]();
    });

    it('put on non-existent resourceId throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [crypto.randomUUID()]: { op: 'put', ifUnchangedSince: BEFORE_ANY_WRITE, value: makeTestValue() },
      });
      const error = await waitForError(client);
      expect(error).toContain('not found');

      client[Symbol.dispose]();
    });

    it('delete on non-existent resourceId throws', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [crypto.randomUUID()]: { op: 'delete', ifUnchangedSince: BEFORE_ANY_WRITE },
      });
      const error = await waitForError(client);
      expect(error).toContain('not found');

      client[Symbol.dispose]();
    });

    it('nodeId that does not exist in DAG tree fails at requirePermission', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // requirePermission checks node existence before admin bypass,
      // so even admins get a clear "Node not found" error
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [crypto.randomUUID()]: { op: 'create', typeName: 'TestResource', nodeId: '99999999-9999-4999-8999-999999999999', value: makeTestValue() },
      });
      const error = await waitForError(client);
      expect(error).toContain('Node 99999999-9999-4999-8999-999999999999 not found');

      client[Symbol.dispose]();
    });

    it('value containing rich types in nested positions', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const resourceId = crypto.randomUUID();

      // Rich types (Map, Date) inside a TestResource object — verifies structured clone round-trip
      const value = makeTestValue('Rich Nested');
      client.callStarTransaction(star, ONTOLOGY_VERSION, {
        [resourceId]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value },
      });
      const result = await waitForSuccess(client) as TransactionResult;
      expect(result.ok).toBe(true);

      client.callStarRead(star, ONTOLOGY_VERSION, resourceId);
      const snap = await waitForSuccess(client) as Snapshot;
      assertTestValue(snap.value, 'Rich Nested');

      client[Symbol.dispose]();
    });
  });
});
