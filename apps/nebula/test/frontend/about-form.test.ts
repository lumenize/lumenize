/**
 * When a page asks for its scope's name (`apps/nebula-studio-ui/src/about-form.ts`): a pure
 * decision over the store's entry, the viewer's permission, the name held for them and whether the
 * load already asked, so this is one place `/live` is not the default tier (`live.md`). The live half
 * is `pages-ask-for-names`, which drives each row's viewer through a real page.
 */
import { describe, it, expect } from 'vitest';
import { nextTick, ref, shallowRef } from 'vue';
import {
  aboutFormOpens, askForNameWhenMissing, asksForName, mayWriteAbout, versionOf,
} from '../../../nebula-studio-ui/src/about-form';
import type { HeldNamePhase } from '../../../nebula-studio-ui/src/held-name';
import type { OrgTreePermissionTier } from '@lumenize/resources/frontend';

const EMPTY = { value: {}, meta: { validFrom: '2026-12-06T00:00:00.000Z' } };
const NAMED = { value: { name: 'Acme' }, meta: { validFrom: '2026-12-06T00:00:00.000Z' } };

describe('asksForName', () => {
  // Mutation: ask again once the load has asked, and the last row asks.
  it('asks an admin or a writer whose entry arrived with no name, once per load', () => {
    expect(asksForName({ entry: EMPTY, permission: 'admin', held: 'none', asked: false })).toBe(true);
    expect(asksForName({ entry: EMPTY, permission: 'write', held: 'none', asked: false })).toBe(true);
    expect(asksForName({ entry: { value: { name: '  ' }, meta: EMPTY.meta }, permission: 'admin', held: 'none', asked: false })).toBe(true);
    expect(asksForName({ entry: EMPTY, permission: 'admin', held: 'none', asked: true })).toBe(false);
  });

  // Mutation: answer true for any permission, and the reader's row asks.
  it('asks no viewer who may not write, nor one whose tree has not arrived yet', () => {
    expect(asksForName({ entry: EMPTY, permission: 'read', held: 'none', asked: false }), 'a reader').toBe(false);
    expect(asksForName({ entry: EMPTY, permission: null, held: 'none', asked: false }), 'one who holds nothing').toBe(false);
    expect(asksForName({ entry: EMPTY, permission: undefined, held: 'none', asked: false }), 'a tree not arrived').toBe(false);
  });

  // Mutations: drop the check for an entry still loading, and the loading row asks; drop the
  // check for a refused read, and the refused row asks.
  it('never asks while the entry loads, for a named scope, or when the read was refused', () => {
    expect(asksForName({ entry: undefined, permission: 'admin', held: 'none', asked: false })).toBe(false);
    expect(asksForName({ entry: NAMED, permission: 'admin', held: 'none', asked: false })).toBe(false);
    expect(asksForName({ entry: { readError: new Error('refused') }, permission: 'admin', held: 'none', asked: false })).toBe(false);
  });

  // The plane writes the Resource before any Client can name it, so `null` is a scope whose plane
  // has not run, and Save would have no version to update from.
  it('does not ask when nothing holds the id', () => {
    expect(asksForName({ entry: null, permission: 'admin', held: 'none', asked: false })).toBe(false);
  });
});

describe('asksForName, by what is held from signup', () => {
  // Mutation: leave the held name out of the decision, and the first three rows ask.
  it.each<[HeldNamePhase, boolean]>([
    ['asking', false], ['saving', false], ['done', false], ['none', true], ['failed', true],
  ])('while the held name is %s, asks: %s', (held, asks) => {
    expect(asksForName({ entry: EMPTY, permission: 'admin', held, asked: false })).toBe(asks);
  });
});

describe('mayWriteAbout', () => {
  it('lets write and admin fill the form, and nobody else', () => {
    expect([mayWriteAbout('admin'), mayWriteAbout('write'), mayWriteAbout('read'), mayWriteAbout(null)]).toEqual([true, true, false, false]);
  });
});

// A real page holds its tree no later than its entry: the store factory opens the tree first, and
// a batch's answer lands in one step. `pages-ask-for-names` limb 8 steers the entry late on a real
// page, and this feeds each order by hand, the late tree included.
describe('askForNameWhenMissing', () => {
  // Mutation: work out the permission once, when the entry first arrives, and the late tree never asks.
  it('asks an admin whose tree arrives after the entry, once', async () => {
    const entry = shallowRef<unknown>(undefined);
    // `permissionAt` answers `undefined` until the tree arrives.
    const permission = ref<OrgTreePermissionTier | null | undefined>(undefined);
    let asks = 0;
    const stop = askForNameWhenMissing(() => ({ entry: entry.value, permission: permission.value, held: 'none' }), () => { asks++; });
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
    const stop = askForNameWhenMissing(() => ({ entry: entry.value, permission: 'admin', held: 'none' }), () => { asks++; });
    expect(asks).toBe(0);
    entry.value = EMPTY;
    await nextTick();
    expect(asks).toBe(1);
    stop();
  });
});

describe('aboutFormOpens', () => {
  const OPEN = { overlay: true, connected: true, entry: NAMED, permission: 'admin' as OrgTreePermissionTier };

  it('opens for a writer once the URL asks, the page is connected and the entry has arrived', () => {
    expect(aboutFormOpens(OPEN), 'an admin over a named entry').toBe(true);
    expect(aboutFormOpens({ ...OPEN, permission: 'write' }), 'a writer').toBe(true);
    expect(aboutFormOpens({ ...OPEN, entry: EMPTY }), 'an entry with no name').toBe(true);
  });

  // Mutation: drop the entry check, and the loading entry opens the form. The form fills its fields
  // once, as it opens, so a form opened sooner would show blanks over the stored name.
  it('stays shut while the entry loads, when nothing holds the id, and over a refused read', () => {
    expect(aboutFormOpens({ ...OPEN, entry: undefined }), 'the entry is loading').toBe(false);
    expect(aboutFormOpens({ ...OPEN, entry: null }), 'nothing holds the id').toBe(false);
    expect(aboutFormOpens({ ...OPEN, entry: { readError: new Error('refused') } }), 'the read was refused').toBe(false);
  });

  // Mutation, one per operand: drop it, and its row opens the form.
  it('stays shut without the URL flag', () => {
    expect(aboutFormOpens({ ...OPEN, overlay: false }), 'no ?about in the URL').toBe(false);
  });
  it('stays shut while the page is not connected', () => {
    expect(aboutFormOpens({ ...OPEN, connected: false }), 'not connected').toBe(false);
  });
  it('stays shut for a viewer who may not write', () => {
    expect(aboutFormOpens({ ...OPEN, permission: 'read' }), 'a reader').toBe(false);
    expect(aboutFormOpens({ ...OPEN, permission: null }), 'one who holds nothing').toBe(false);
    expect(aboutFormOpens({ ...OPEN, permission: undefined }), 'a tree not arrived').toBe(false);
  });
});

describe('versionOf', () => {
  it('reads the version an entry was read at, and nothing from an entry without one', () => {
    expect(versionOf(NAMED)).toBe('2026-12-06T00:00:00.000Z');
    expect([versionOf(undefined), versionOf(null), versionOf({ readError: new Error('refused') })]).toEqual([undefined, undefined, undefined]);
  });
});
