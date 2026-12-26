/**
 * A scope's teardown removes its files, and only its own, through the production lifecycle hook a
 * deletion calls (`scopeLifecycleHooks.teardown`).
 *
 * In-lane because the harness cannot list a bucket, and these cases are about which keys remain:
 * a sibling whose name extends the torn-down Star's, its parent Galaxy, and a listing longer than
 * one page. The end-to-end deletion of an app, with a ticket held from before, is `/live`'s.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { scopeLifecycleHooks } from '../../../src/scope-lifecycle-hooks';
import { failingFileBuckets } from './index';

const bucket = () => (env as unknown as { BLOBS: R2Bucket }).BLOBS;
const tearDown = (instanceName: string, tier: 'star' | 'galaxy') =>
  scopeLifecycleHooks.teardown([{ instanceName, tier }], 'deletion', `op-${crypto.randomUUID()}`);

/** Every key under `files/{scope}/`, read page by page. */
async function keysOf(scope: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const listed = await bucket().list({ prefix: `files/${scope}/`, cursor });
    keys.push(...listed.objects.map((o) => o.key));
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return keys;
}
/** Store `count` small files under `scope`. */
async function seed(scope: string, count: number): Promise<void> {
  for (let i = 0; i < count; i += 100) {
    await Promise.all(Array.from({ length: Math.min(100, count - i) }, () =>
      bucket().put(`files/${scope}/${crypto.randomUUID()}`, 'bytes')));
  }
}

describe("a scope's teardown removes the files stored under its scope", () => {
  let entries: DebugLogOutput[] = [];
  beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e)); });
  afterEach(() => clearDebugSink());

  const scopes = () => {
    const galaxy = `ft${crypto.randomUUID().slice(0, 8)}.g`;
    return { galaxy, s1: `${galaxy}.s1`, s10: `${galaxy}.s10` };
  };

  // Mutation: drop the prefix's trailing slash → `s10`'s keys go too.
  // Mutation: stop after the listing's first page → keys past the first 1000 stay.
  it("follows the listing to its end, and leaves a sibling's and its parent's keys alone", async () => {
    const { galaxy, s1, s10 } = scopes();
    await seed(s1, 1003);
    await seed(s10, 3);
    await seed(galaxy, 2);
    await tearDown(s1, 'star');
    expect(await keysOf(s1), "the torn-down Star's keys").toEqual([]);
    expect((await keysOf(s10)).length, "the sibling s10's keys").toBe(3);
    expect((await keysOf(galaxy)).length, "the parent Galaxy's keys").toBe(2);
  }, 60_000);

  // Mutation: drop the Galaxy's call → its keys stay.
  it("a Galaxy's teardown removes its own files", async () => {
    const { galaxy, s1 } = scopes();
    await seed(galaxy, 2);
    await seed(s1, 1);
    await tearDown(galaxy, 'galaxy');
    expect(await keysOf(galaxy), "the torn-down Galaxy's keys").toEqual([]);
    expect((await keysOf(s1)).length, "its Star's keys").toBe(1);
  });

  // Mutation: let the removal's error escape → the wipe stops, and the probe stays.
  it('a bucket that refuses the delete still lets the wipe finish, and says so', async () => {
    const { s1 } = scopes();
    await seed(s1, 2);
    const star = () => (env as any).STAR.getByName(s1);
    await (runInDurableObject as any)(star(), (_i: unknown, ctx: DurableObjectState) => { ctx.storage.kv.put('probe', 'present'); });
    failingFileBuckets.add(s1);
    try {
      await tearDown(s1, 'star');
    } finally {
      failingFileBuckets.delete(s1);
    }
    // A fresh stub: the abort broke the old one.
    expect(await (runInDurableObject as any)(star(), (_i: unknown, ctx: DurableObjectState) => ctx.storage.kv.get('probe')), "the wiped Star's probe").toBeUndefined();
    expect((await keysOf(s1)).length, 'the keys the refused delete left').toBe(2);
    const failed = entries.filter((e) => e.namespace === 'nebula.files.teardown' && e.level === 'error');
    expect(failed.map((e) => (e.data as { scope?: string }).scope), 'the error lines, by scope').toEqual([s1]);
  });
});
