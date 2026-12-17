/**
 * What a Client does with a stale answer, as a table: one row per pairing of whether the host is
 * still asking, the version it names, the page's own version and what the
 * reload guard last recorded. Pure, which is why it needs no running system;
 * `dev-star-follows-the-build` drives the same decision through real pages.
 */
import { describe, it, expect } from 'vitest';
import { decideStale } from '../src/stale-decision';
import type { StaleInput, StaleAction } from '../src/stale-decision';

const base: StaleInput = { checking: false, retriesLeft: true, named: 'v1', own: 'v1', guard: undefined };

describe('decideStale', () => {
  // Mutations: drop the guard comparison (a set-once or missing guard); compare only the guard's
  // `for` (the page that moved on); retry with no retries left; settle every spent `checking`
  // refusal; reload on a spent one naming the page's own version.
  it.each<[string, Partial<StaleInput>, StaleAction]>([
    ['a refusal while the host asks, with retries left', { checking: true, named: '' }, 'retry'],
    ['a refusal while the host asks, its retries spent, naming none', { checking: true, retriesLeft: false, named: '' }, 'resolve'],
    ['a refusal while the host asks, its retries spent, naming another version', { checking: true, retriesLeft: false, named: 'v2' }, 'reload'],
    // The host is installing the page's own version and closes the tab's connection once it
    // records, so the restore on the next one fills the op.
    ['a refusal while the host installs this page\'s version, its retries spent', { checking: true, retriesLeft: false, named: 'v1' }, 'resolve'],
    ['a refusal naming another version', { named: 'v2' }, 'reload'],
    ['a refusal naming another version the guard already reloaded for', { named: 'v2', guard: { for: 'v2', from: 'v1' } }, 'resolve'],
    ['a refusal naming another version, the guard holding an older one', { named: 'v3', guard: { for: 'v2', from: 'v1' } }, 'reload'],
    ['a refusal naming the version the guard reloaded for, from a page that has since moved', { named: 'v2', own: 'v3', guard: { for: 'v2', from: 'v1' } }, 'reload'],
    ['a refusal naming none, on a Star with nothing installed', { named: '' }, 'resolve'],
    ['a refusal naming the page\'s own version', { named: 'v1' }, 'resolve'],
    ['a page with no version, told of one', { own: undefined, named: 'v1' }, 'reload'],
    ['a page with no version, told of the one the guard reloaded it for', { own: undefined, named: 'v1', guard: { for: 'v1' } }, 'resolve'],
  ])('%s → %s', (_name, over, action) => {
    expect(decideStale({ ...base, ...over })).toBe(action);
  });
});
