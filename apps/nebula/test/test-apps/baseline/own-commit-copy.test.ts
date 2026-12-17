/**
 * The copy a tab keeps of its own commit is built from what it sent, and the host stored that
 * value with its `@default` fields filled. The first catch-up replaces the copy with the host's,
 * and a later one finds it unchanged.
 *
 * In the lane rather than on a running stack because the shared app's ontology has no `@default`
 * field, and the lane's Star installs one from a string, as `recognition.test.ts` does.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Snapshot, WireOperationDescriptor } from '@lumenize/resources';
import { adminClientAt, uniqueStar } from '../../test-helpers';
import { NebulaClientTest } from './index';

const VERSION = 'v1';
const TYPES = 'interface Task {\n  title: string;\n  /** @default "medium" */\n  priority?: string;\n}';

/** Write `ops` on the wire as `client`, which must commit, and answer its moment. */
async function write(client: NebulaClientTest, ops: Record<string, WireOperationDescriptor>): Promise<string> {
  client.callStarTransaction(client.activeScope!, VERSION, ops);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  const result = client.lastResult as { ok: boolean; validFrom: string };
  expect(result?.ok, JSON.stringify(client.lastResult ?? client.lastError)).toBe(true);
  return result.validFrom;
}

describe('the copy of a tab\'s own commit', () => {
  // Mutation: name the own commit's copy with its version in a catch-up → the host answers it
  // unchanged, and the first catch-up brings nothing for it.
  // Mutation: let an update at the copy's own version leave it in place → the second catch-up names
  // it with no version again, and brings it whole a second time.
  it('is replaced by the host\'s at the first catch-up, @default field filled, and a later catch-up finds it unchanged', async () => {
    const star = uniqueStar();
    const email = `admin-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const { client: admin } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email);
    admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    // Its random source answers 0, so each catch-up goes at once.
    const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email, VERSION, { random: () => 0 });
    const [task, other] = [crypto.randomUUID(), crypto.randomUUID()];
    const v0 = await write(admin, {
      [task]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title: 'first' } },
      [other]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title: 'other' } },
    });
    // Every version of the task the tab applies, in order.
    const applied: Snapshot[] = [];
    const apply = tab.applyResourceUpdate.bind(tab);
    tab.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (resourceId === task && result && typeof result === 'object' && 'meta' in result) applied.push(result as Snapshot);
      apply(resourceType, resourceId, result, from);
    };
    using byId = tab.resources.subscribe('Task', task);
    expect((await byId.snapshot)?.value, 'fixture guard: the host fills the @default field').toEqual({ title: 'first', priority: 'medium' });
    const mine = await tab.resources.transaction({ [task]: { op: 'update', typeName: 'Task', ifUnchangedSince: v0, value: { title: 'mine' } } });
    const v1 = (mine.resources[task] as { validFrom: string }).validFrom;
    // A write refused as stale starts a catch-up of the whole tab, which the conflict path waits for.
    await write(admin, { [other]: { op: 'update', ifUnchangedSince: v0, value: { title: 'admin' } } });
    const staleWrite = () => tab.resources.transaction({ [other]: { op: 'update', typeName: 'Task', ifUnchangedSince: v0, value: { title: 'tab' } } })
      .then(() => undefined, (e: unknown) => e as Error);

    const beforeFirst = applied.length;
    expect((await staleWrite())?.name, 'fixture guard: the first stale write is refused').toBe('TransactionRefusedError');
    const brought = applied.slice(beforeFirst);
    expect(brought.map((s) => s.meta.validFrom), 'the first catch-up must bring the host\'s copy of the tab\'s own commit').toEqual([v1]);
    expect(brought[0]!.value, 'the host\'s copy carries the field its validator filled').toEqual({ title: 'mine', priority: 'medium' });

    const beforeSecond = applied.length;
    expect((await staleWrite())?.name, 'fixture guard: the second stale write is refused').toBe('TransactionRefusedError');
    expect(applied.slice(beforeSecond).length, 'the second catch-up must find the task unchanged, since the tab now holds the host\'s copy').toBe(0);
  });

  // No catch-up runs here, so each copy read is the one the tab built: the host's would carry the
  // `@default` field its validator fills.
  // Mutation: build the copy of a delete with `latest` false → the delete's copy is not latest.
  // Mutation: have an undelete's copy hold the tombstone's value when the op carries one → the
  // undelete's copy holds 'first'.
  // Mutation: record no sent value for an undelete → its resolution answers the tombstone's value.
  it('of a delete is latest, and of an undelete holds the value it sent, not deleted and latest', async () => {
    const star = uniqueStar();
    const email = `admin-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const { client: admin } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email);
    admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email, VERSION);
    const task = crypto.randomUUID();
    await write(admin, { [task]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title: 'first' } } });
    using byId = tab.resources.subscribe('Task', task);
    await byId.snapshot;

    // Each op's `ifUnchangedSince` comes from the copy the tab holds: the delete's from the create,
    // and the undelete's from the tab's own tombstone.
    const gone = await tab.resources.transaction({ [task]: { op: 'delete', typeName: 'Task' } });
    const deletedAt = (gone.resources[task] as { validFrom: string }).validFrom;
    expect(tab._heldForTest(task)?.meta, 'the tab\'s copy of its own delete').toMatchObject({ validFrom: deletedAt, validTo: deletedAt, deleted: true, latest: true });

    const back = await tab.resources.transaction({ [task]: { op: 'undelete', typeName: 'Task', value: { title: 'back' } } });
    const backAt = (back.resources[task] as { validFrom: string }).validFrom;
    expect((back.resources[task] as { value: unknown }).value, 'the undelete\'s resolution must answer the value it sent')
      .toEqual({ title: 'back' });
    const copy = tab._heldForTest(task);
    expect([copy?.value, copy?.meta.validFrom, copy?.meta.deleted, copy?.meta.latest], 'the tab\'s copy of its own undelete')
      .toEqual([{ title: 'back' }, backAt, false, true]);
  });
});
