/**
 * The names of the apps the deployed test target keeps, and which a run retires or sweeps
 * (`harness/lib/kept-app-names.ts`).
 *
 * In-lane on purpose (`live.md` § *`/live` is the DEFAULT tier*): each is a pure function of a name,
 * and only a deployed target keeps apps, so no local stack reaches them. A deployed run claims,
 * finds and sweeps the apps these name.
 */
import { describe, it, expect } from 'vitest';
import { isValidSlug } from '@lumenize/mesh/auth';
import {
  KEPT_GENERATION, isKeptAccount, isKeptPack, isRetiredKeptAccount, keptAppNames, poolSize, staleTenantStars,
} from '../harness/lib/kept-app-names';
import { isStaleTestAccount, isStaleTestPack } from '../harness/lib/test-scopes';

const ZONE = 'lumenize-test.dev';
const NOW = new Date('2026-12-10T12:00:00.000Z');
const pack = (galaxyHost: string) => [ZONE, galaxyHost, `*.${galaxyHost}`];

describe('kept app names', () => {
  it('derive from the index and the generation, as legal host labels', () => {
    expect(keptAppNames(2, 1)).toEqual({
      universe: 'kept-v1-2', galaxy: 'kept-v1-2.app', ownerEmail: 'kept-v1-2@lumenize-test.dev',
    });
    expect(keptAppNames('shared', 3).universe).toBe('kept-v3-shared');
    expect(isValidSlug(keptAppNames('shared').universe)).toBe(true);
    expect(isValidSlug(keptAppNames(0).universe)).toBe(true);
    expect(() => keptAppNames(-1)).toThrow(/whole number from 0/);
  });

  it('a pool holds one app per scenario at once, and one more', () => {
    expect(poolSize(1)).toBe(2);
    expect(poolSize(2)).toBe(3);
  });

  it('neither stale sweep takes a kept app or its pack', () => {
    const { universe } = keptAppNames(0);
    expect(isStaleTestAccount(universe, NOW)).toBe(false);
    expect(isStaleTestPack(pack(`app.${universe}.${ZONE}`), ZONE, NOW)).toBe(false);
  });

  it('a run retires an earlier generation, and keeps the current one', () => {
    expect(isRetiredKeptAccount('kept-v1-0', 2)).toBe(true);
    expect(isRetiredKeptAccount('kept-v2-0', 2)).toBe(false);
    expect(isRetiredKeptAccount('test-1003-runab12cd', 2)).toBe(false);
    expect(isKeptAccount('kept-v2-shared', 2)).toBe(true);
    expect(isKeptAccount('kept-v1-shared', 2)).toBe(false);
    expect(isKeptAccount(`kept-v${KEPT_GENERATION}-0`)).toBe(true);
  });

  it("a current kept app's pack is kept, and no other", () => {
    expect(isKeptPack(pack(`app.kept-v2-1.${ZONE}`), ZONE, 2)).toBe(true);
    expect(isKeptPack(pack(`app.kept-v1-1.${ZONE}`), ZONE, 2)).toBe(false);
    expect(isKeptPack(pack(`app.test-1003-runab12cd.${ZONE}`), ZONE, 2)).toBe(false);
  });

  it('the tenant-Star sweep takes only stale test Stars directly beneath the app', () => {
    const galaxy = 'kept-v1-0.app';
    const isStale = (label: string) => isStaleTestAccount(label, NOW);
    expect(staleTenantStars(galaxy, [
      `${galaxy}.test-1201-oldab12cd`, // a run's Star, nine days old
      `${galaxy}.test-1210-newab12cd`, // today's
      `${galaxy}.dev`,
      `${galaxy}.acme`, // no test label
      'kept-v1-1.app.test-1201-otherab1', // beneath another app
    ], isStale)).toEqual([`${galaxy}.test-1201-oldab12cd`]);
  });
});
