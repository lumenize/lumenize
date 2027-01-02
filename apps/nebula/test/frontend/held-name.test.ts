/**
 * How a page looks for a name typed at signup and saves it (`apps/nebula-studio-ui/src/held-name.ts`).
 *
 * In-lane for the orders no running page can be made to show on demand: a question that fails, a save
 * that fails and is tried again, a change to something else landing first. `signup-to-first-app` drives
 * a real page through the save, the stall and the second tab, and `held-name.test.ts` in the baseline
 * app covers whom the mesh node answers.
 */
import { describe, it, expect } from 'vitest';
import { nextTick, ref, shallowRef } from 'vue';
import { TransactionRefusedError } from '@lumenize/resources/client';
import type { OrgTreePermissionTier } from '@lumenize/resources/frontend';
import { heldName } from '../../../nebula-studio-ui/src/held-name';

const at = (n: number) => `2026-12-28T00:00:0${n}.000Z`;
const about = (n: number, value: object = {}) => ({ value, meta: { validFrom: at(n) } });
/** What a save meets when somebody else's change landed first. */
const conflict = () => new TransactionRefusedError({}, { latestMoment: at(2) });

/** A page showing `entry`, whose mesh node holds `held`, `null` for nothing, and what it asked and saved. */
function page({ entry, held = 'Northwind', permission = 'admin' as OrgTreePermissionTier | null | undefined, save }: {
  entry: unknown; held?: string | Error | null; permission?: OrgTreePermissionTier | null; save?: (n: number) => Promise<void>;
}) {
  const shown = shallowRef(entry);
  const may = ref(permission);
  const log: unknown[] = [];
  let saves = 0;
  const name = heldName({
    source: () => ({ entry: shown.value, permission: may.value }),
    ask: async () => { log.push('asked'); if (held instanceof Error) throw held; return held ?? undefined; },
    save: async (value, validFrom) => { log.push([value, validFrom]); await save?.(++saves); },
  });
  return { shown, may, log, name };
}
const settle = async () => { for (let i = 0; i < 10; i++) await nextTick(); };

describe('heldName', () => {
  it('saves the held name into the entry it saw without one, keeping the rest, and asks once', async () => {
    const p = page({ entry: about(1, { description: 'Orders, and who placed them.' }) });
    expect(p.name.phase, 'before the answer').toBe('asking');
    await settle();
    expect({ phase: p.name.phase, name: p.name.name, unsaved: p.name.unsaved }).toEqual({ phase: 'done', name: 'Northwind', unsaved: false });
    p.shown.value = about(2, { name: 'Northwind' });
    await settle();
    expect(p.log).toEqual(['asked', [{ description: 'Orders, and who placed them.', name: 'Northwind' }, at(1)]]);
  });

  it('asks nothing for a named scope, or for a viewer who may not write', async () => {
    const named = page({ entry: about(1, { name: 'Acme' }) });
    const reader = page({ entry: about(1), permission: 'read' });
    const blind = page({ entry: undefined, permission: null });
    await settle();
    expect([named, reader, blind].map((p) => [p.name.phase, p.log])).toEqual([['none', []], ['none', []], ['none', []]]);
  });

  it('decides nothing until both the entry and the tree have arrived', async () => {
    const p = page({ entry: undefined });
    p.may.value = undefined;
    await settle();
    p.shown.value = about(1);
    await settle();
    expect({ phase: p.name.phase, log: p.log }, 'the tree has not arrived').toEqual({ phase: 'asking', log: [] });
    p.may.value = 'admin';
    await settle();
    expect(p.name.phase).toBe('done');

    const late = page({ entry: undefined });
    await settle();
    expect({ phase: late.name.phase, log: late.log }, 'the entry has not arrived').toEqual({ phase: 'asking', log: [] });
  });

  it('leaves the person to be asked when nothing is held, or the question failed', async () => {
    const nothing = page({ entry: about(1), held: null });
    const failed = page({ entry: about(1), held: new Error('no connection') });
    await settle();
    expect([nothing.name.phase, failed.name.phase]).toEqual(['none', 'none']);
  });

  it('counts a held name as unsaved while its save is on its way, and both callers hear how it went', async () => {
    let land!: () => void;
    const p = page({ entry: about(1), save: () => new Promise((resolve) => { land = resolve; }) });
    await settle();
    expect({ phase: p.name.phase, unsaved: p.name.unsaved }).toEqual({ phase: 'saving', unsaved: true });
    const again = p.name.save();
    land();
    expect(await again).toBe(true);
    expect({ phase: p.name.phase, unsaved: p.name.unsaved, saves: p.log.length - 1 }).toEqual({ phase: 'done', unsaved: false, saves: 1 });
  });

  it('keeps a name whose save failed, says why, and saves it when tried again', async () => {
    const p = page({ entry: about(1), save: async (n) => { if (n === 1) throw new Error('no connection'); } });
    await settle();
    expect({ phase: p.name.phase, name: p.name.name, error: p.name.error, unsaved: p.name.unsaved })
      .toEqual({ phase: 'failed', name: 'Northwind', error: 'no connection', unsaved: true });
    expect(await p.name.save()).toBe(true);
    expect({ phase: p.name.phase, error: p.name.error }).toEqual({ phase: 'done', error: undefined });
  });

  // The store shows the newer version before the refused save rejects (`conflict-outcome.ts`).
  it('leaves the name somebody else saved first', async () => {
    const p = page({ entry: about(1), save: async (n) => {
      if (n > 1) return;
      p.shown.value = about(2, { name: 'Theirs' });
      throw conflict();
    } });
    await settle();
    expect({ phase: p.name.phase, saves: p.log.length - 1 }).toEqual({ phase: 'done', saves: 1 });
  });

  it('saves the name over a change to something else that landed first', async () => {
    const p = page({ entry: about(1), save: async (n) => {
      if (n > 1) return;
      p.shown.value = about(2, { picture: '/pictures/1' });
      throw conflict();
    } });
    await settle();
    expect(p.name.phase).toBe('done');
    expect(p.log.slice(1)).toEqual([[{ name: 'Northwind' }, at(1)], [{ picture: '/pictures/1', name: 'Northwind' }, at(2)]]);
  });
});
