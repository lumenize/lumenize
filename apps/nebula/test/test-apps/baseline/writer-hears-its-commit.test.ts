/**
 * A tab hears its own commit as any tab does: its host sends it the commit's message, and the batch
 * that follows brings the host's version, with its `@default` fields filled. The tab builds no copy
 * of its own commit to stand in for the host's.
 *
 * In the lane rather than on a running stack because the shared app's ontology has no `@default`
 * field, and the lane's Star installs one from a string, as `recognition.test.ts` does. The
 * `tab-at-one-moment` scenario drives the writer's tab on a running stack.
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

describe('a tab\'s own commit', () => {
  // Mutation: skip the writer in the host's fan-out → the tab never applies its own commit.
  // Mutation: keep naming a resource whole after the batch that read it → the later batch brings
  // the task whole again.
  it('reaches the writer\'s tab through its batch with the @default field filled, and a later batch brings nothing for it', async () => {
    const star = uniqueStar();
    const email = `admin-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const { client: admin } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email);
    admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email, VERSION);
    const [task, other] = [crypto.randomUUID(), crypto.randomUUID()];
    const v0 = await write(admin, {
      [task]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title: 'first' } },
      [other]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title: 'other' } },
    });
    // Every version of each task the tab applies, in order.
    const applied = new Map<string, Snapshot[]>();
    const apply = tab.applyResourceUpdate.bind(tab);
    tab.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (result && typeof result === 'object' && 'meta' in result) applied.set(resourceId, [...(applied.get(resourceId) ?? []), result as Snapshot]);
      apply(resourceType, resourceId, result, from);
    };
    using byId = tab.resources.subscribe('Task', task);
    using otherById = tab.resources.subscribe('Task', other);
    expect((await byId.snapshot)?.value, 'fixture guard: the host fills the @default field').toEqual({ title: 'first', priority: 'medium' });
    await otherById.snapshot;

    const before = applied.get(task)!.length;
    const mine = await tab.resources.transaction({ [task]: { op: 'update', typeName: 'Task', ifUnchangedSince: v0, value: { title: 'mine' } } });
    const v1 = (mine.resources[task] as { validFrom: string }).validFrom;
    await vi.waitFor(() => expect(applied.get(task)!.length, 'the writer\'s tab must apply its own commit').toBeGreaterThan(before));
    const brought = applied.get(task)!.slice(before);
    expect(brought.map((s) => s.meta.validFrom), 'the batch must bring the host\'s version of the tab\'s own commit, once').toEqual([v1]);
    expect(brought[0]!.value, 'the host\'s version carries the field its validator filled').toEqual({ title: 'mine', priority: 'medium' });

    // A change to the other task starts one more batch, which finds this task unchanged.
    const afterOwn = applied.get(task)!.length;
    const otherBefore = applied.get(other)!.length;
    const v2 = await write(admin, { [other]: { op: 'update', ifUnchangedSince: v0, value: { title: 'admin' } } });
    await vi.waitFor(() => expect(applied.get(other)!.at(-1)?.meta.validFrom, 'fixture guard: the later batch lands').toBe(v2));
    expect(applied.get(other)!.length, 'fixture guard: the later batch brings the other task once').toBe(otherBefore + 1);
    expect(applied.get(task)!.length, 'the later batch must bring nothing for the task the tab already holds').toBe(afterOwn);
  });

  // A tab's own commit starts a batch at its host, and a write made while it runs is held. The
  // host recognizes a repeat of a transaction that committed and answers the moment it committed
  // at (ADR-005), so a held repeat must reach it: the tab's copy is newer than the version the
  // repeat names, and only because of the repeat's own first attempt.
  // Mutation: decide a held transaction in the tab whenever its copy is newer than the version an
  // op names → the repeat is refused as a conflict.
  it('a repeat of its commit, made while a batch runs, is told it committed at the first attempt\'s moment', async () => {
    const star = uniqueStar();
    const email = `admin-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const { client: admin } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email);
    admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    const { client: tab } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email, VERSION);
    const task = crypto.randomUUID();
    const v0 = await write(admin, { [task]: { op: 'create', typeName: 'Task', nodeId: ROOT_NODE_ID, value: { title: 'first' } } });
    let held: string | undefined;
    const apply = tab.applyResourceUpdate.bind(tab);
    tab.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (resourceId === task && result && typeof result === 'object' && 'meta' in result) held = (result as Snapshot).meta.validFrom;
      apply(resourceType, resourceId, result, from);
    };
    using byId = tab.resources.subscribe('Task', task);
    await byId.snapshot;
    const update = { [task]: { op: 'update' as const, typeName: 'Task', ifUnchangedSince: v0, value: { title: 'mine' } } };
    const first = await tab.resources.transaction(update);
    const v1 = (first.resources[task] as { validFrom: string }).validFrom;
    await vi.waitFor(() => expect(held, 'fixture guard: the tab holds its own commit').toBe(v1));

    tab._batchForTest();
    await Promise.resolve(); // the batch starts in a microtask, and holds writes from there
    const repeat = await tab.resources.transaction(update).then((out) => out, (e: Error) => e);
    expect(repeat instanceof Error ? `${repeat.name}: ${repeat.message}` : repeat.resources[task],
      'the repeat must be told what its first attempt was').toMatchObject({ kind: 'committed', validFrom: v1 });
    tab[Symbol.dispose](); admin[Symbol.dispose]();
  });

  // Mutation: skip the writer in the host's fan-out → the tab keeps the version from before the delete.
  it('of a delete and of an undelete: the tab holds the host\'s version once its batch lands, and the undelete answers the value it sent', async () => {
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

    const gone = await tab.resources.transaction({ [task]: { op: 'delete', typeName: 'Task' } });
    const deletedAt = (gone.resources[task] as { validFrom: string }).validFrom;
    await vi.waitFor(() => expect(tab._heldForTest(task)?.meta, 'the tab must hold the host\'s tombstone')
      .toMatchObject({ validFrom: deletedAt, deleted: true, latest: true }));

    const back = await tab.resources.transaction({ [task]: { op: 'undelete', typeName: 'Task', value: { title: 'back' } } });
    const backAt = (back.resources[task] as { validFrom: string }).validFrom;
    expect((back.resources[task] as { value: unknown }).value, 'the undelete\'s resolution must answer the value it sent')
      .toEqual({ title: 'back' });
    await vi.waitFor(() => {
      const copy = tab._heldForTest(task);
      expect([copy?.value, copy?.meta.validFrom, copy?.meta.deleted, copy?.meta.latest], 'the tab must hold the host\'s version of its undelete')
        .toEqual([{ title: 'back', priority: 'medium' }, backAt, false, true]);
    });
  });
});
