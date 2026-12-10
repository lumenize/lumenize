/**
 * When a page asks for its scope's name (`apps/nebula-studio-ui/src/about-form.ts`): a pure
 * decision over the store's entry, the viewer's permission and whether the load already asked, so
 * this is one place `/live` is not the default tier (`live.md`). The live half is
 * `pages-ask-for-names`, which drives each row's viewer through a real page.
 */
import { describe, it, expect } from 'vitest';
import { nextTick, ref, shallowRef } from 'vue';
import {
  aboutFormOpens, askForNameWhenMissing, asksForName, conflictingVersion, mayWriteAbout, versionOf,
} from '../../../nebula-studio-ui/src/about-form';
import { ABOUT_ID } from '@lumenize/resources/frontend';
import type { OrgTreePermissionTier, TransactionResourceResolution } from '@lumenize/resources/frontend';
import { TransactionRefusedError } from '@lumenize/resources/client';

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
    expect(asksForName({ entry: EMPTY, permission: 'read', asked: false }), 'a reader').toBe(false);
    expect(asksForName({ entry: EMPTY, permission: null, asked: false }), 'one who holds nothing').toBe(false);
    expect(asksForName({ entry: EMPTY, permission: undefined, asked: false }), 'a tree not arrived').toBe(false);
  });

  // Mutations: drop the check for an entry still loading, and the loading row asks; drop the
  // check for a refused read, and the refused row asks.
  it('never asks while the entry loads, for a named scope, or when the read was refused', () => {
    expect(asksForName({ entry: undefined, permission: 'admin', asked: false })).toBe(false);
    expect(asksForName({ entry: NAMED, permission: 'admin', asked: false })).toBe(false);
    expect(asksForName({ entry: { readError: new Error('refused') }, permission: 'admin', asked: false })).toBe(false);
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

// Which of the entry and the tree reaches a real page first is the network's choice.
// `pages-ask-for-names` steers each order on a real page (limbs 8 and 9), and this feeds each by hand.
describe('askForNameWhenMissing', () => {
  // Mutation: work out the permission once, when the entry first arrives, and the late tree never asks.
  it('asks an admin whose tree arrives after the entry, once', async () => {
    const entry = shallowRef<unknown>(undefined);
    // `permissionAt` answers `undefined` until the tree arrives.
    const permission = ref<OrgTreePermissionTier | null | undefined>(undefined);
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

describe('conflictingVersion', () => {
  // Only `validFrom` is read from the snapshot a refusal carries.
  const theirs: Extract<TransactionResourceResolution, { kind: 'use-server' }>['snapshot'] = { value: { name: 'Theirs' }, meta: { validFrom: '2026-12-06T00:00:02.000Z' } };

  // Mutation: answer undefined for every refusal, and Save never learns the newer version.
  it('names the version someone else saved, whichever way the conflict was settled', () => {
    const settled = new TransactionRefusedError({ [ABOUT_ID]: { kind: 'use-server', snapshot: theirs } });
    expect(conflictingVersion(settled, ABOUT_ID), 'settled for the server').toBe('2026-12-06T00:00:02.000Z');
    const held = new TransactionRefusedError({ [ABOUT_ID]: { kind: 'human-in-the-loop', snapshot: theirs } });
    expect(conflictingVersion(held, ABOUT_ID), 'left for a person').toBe('2026-12-06T00:00:02.000Z');
  });

  it('names nothing for a refusal that was no conflict', () => {
    const denied = new TransactionRefusedError({ [ABOUT_ID]: { kind: 'permission-denied', nodeId: 'about', permission: 'write' } });
    expect(conflictingVersion(denied, ABOUT_ID), 'a permission refusal').toBeUndefined();
  });

  // Mutation: read the first fate rather than this resource's, and the other resource's conflict
  // names a version.
  it('names nothing when another resource conflicted', () => {
    const other = new TransactionRefusedError({ 'another-id': { kind: 'use-server', snapshot: theirs } });
    expect(conflictingVersion(other, ABOUT_ID), 'another resource conflicted').toBeUndefined();
  });

  // Mutation: drop the check that the Error is a refused transaction, and an Error of another name
  // that happens to carry a `resources` map names a version.
  it('names nothing for an Error that is not a refused transaction', () => {
    const lookalike = Object.assign(new Error('offline'), { resources: { [ABOUT_ID]: { kind: 'use-server', snapshot: theirs } } });
    expect(conflictingVersion(lookalike, ABOUT_ID), 'another kind of Error').toBeUndefined();
    expect(conflictingVersion(undefined, ABOUT_ID), 'no Error at all').toBeUndefined();
  });
});
