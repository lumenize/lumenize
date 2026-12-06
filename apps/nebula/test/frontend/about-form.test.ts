/**
 * When a page asks for its scope's name (`apps/nebula-studio-ui/src/about-form.ts`): a pure
 * decision over the store's entry, the viewer's permission and whether the load already asked, so
 * this is one place `/live` is not the default tier (`live.md`). The live half is
 * `pages-ask-for-names`, which drives each row's viewer through a real page.
 */
import { describe, it, expect } from 'vitest';
import { nextTick, ref, shallowRef } from 'vue';
import { askForNameWhenMissing, asksForName, mayWriteAbout } from '../../../nebula-studio-ui/src/about-form';
import type { OrgTreePermissionTier } from '@lumenize/resources/frontend';

const EMPTY = { value: {}, meta: { validFrom: '2026-12-06T00:00:00.000Z' } };
const NAMED = { value: { name: 'Acme' }, meta: { validFrom: '2026-12-06T00:00:00.000Z' } };

describe('asksForName', () => {
  // Mutation: ask again once the load has asked, and the last row asks.
  it('asks an admin or a writer whose entry arrived with no name, once per load', () => {
    expect(asksForName({ entry: EMPTY, permission: 'admin', asked: false })).toBe(true);
    expect(asksForName({ entry: EMPTY, permission: 'write', asked: false })).toBe(true);
    expect(asksForName({ entry: { value: { name: '  ' }, meta: EMPTY.meta }, permission: 'admin', asked: false })).toBe(true);
    expect(asksForName({ entry: EMPTY, permission: 'admin', asked: true })).toBe(false);
  });

  // Mutation: answer true for any permission, and the reader's row asks.
  it('asks no viewer who may not write, nor one whose tree has not arrived yet', () => {
    expect(asksForName({ entry: EMPTY, permission: 'read', asked: false })).toBe(false);
    expect(asksForName({ entry: EMPTY, permission: null, asked: false })).toBe(false);
    expect(asksForName({ entry: EMPTY, permission: undefined, asked: false })).toBe(false);
  });

  // Mutations: drop the check for an entry still loading, and the loading row asks; drop the
  // check for a refused read, and the refused row asks.
  it('never asks while the entry loads, for a named scope, or when the read was refused', () => {
    expect(asksForName({ entry: undefined, permission: 'admin', asked: false })).toBe(false);
    expect(asksForName({ entry: NAMED, permission: 'admin', asked: false })).toBe(false);
    expect(asksForName({ entry: { error: new Error('refused') }, permission: 'admin', asked: false })).toBe(false);
  });

  // The plane writes the Resource before any Client can name it, so `null` is a scope whose plane
  // has not run, and Save would have no version to put from.
  it('does not ask when nothing holds the id', () => {
    expect(asksForName({ entry: null, permission: 'admin', asked: false })).toBe(false);
  });
});

describe('mayWriteAbout', () => {
  it('lets write and admin fill the form, and nobody else', () => {
    expect([mayWriteAbout('admin'), mayWriteAbout('write'), mayWriteAbout('read'), mayWriteAbout(null)]).toEqual([true, true, false, false]);
  });
});

// Which of the entry and the tree reaches a real page first is a race the page cannot be steered
// into, so the order is fed here by hand; `pages-ask-for-names` drives the page itself.
describe('askForNameWhenMissing', () => {
  // Mutation: work out the permission once, when the entry first arrives, and the late tree never asks.
  it('asks an admin whose tree arrives after the entry, once', async () => {
    const entry = shallowRef<unknown>(undefined);
    const permission = ref<OrgTreePermissionTier | null>(null);
    let asks = 0;
    const stop = askForNameWhenMissing(() => ({ entry: entry.value, permission: permission.value }), () => { asks++; });
    entry.value = EMPTY;
    await nextTick();
    expect(asks).toBe(0);
    permission.value = 'admin';
    await nextTick();
    expect(asks).toBe(1);
    entry.value = { value: {}, meta: { validFrom: '2026-12-06T00:00:01.000Z' } };
    await nextTick();
    expect(asks).toBe(1);
    stop();
  });

  it('asks an admin whose tree arrived first as soon as the entry does', async () => {
    const entry = shallowRef<unknown>(undefined);
    let asks = 0;
    const stop = askForNameWhenMissing(() => ({ entry: entry.value, permission: 'admin' }), () => { asks++; });
    expect(asks).toBe(0);
    entry.value = EMPTY;
    await nextTick();
    expect(asks).toBe(1);
    stop();
  });
});
