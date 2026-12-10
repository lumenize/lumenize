/**
 * The names of the apps the deployed test target keeps from run to run, and which of them a run
 * retires. Pure, so the unit lane checks them without a target; `kept-apps.ts` claims, finds and
 * resets the apps these name.
 *
 * Every Galaxy created on `lumenize-test.dev` orders a certificate pack, and the authority limits
 * how many a registered domain may order a week. So a deployed run keeps a shared app and a pool of
 * apps to lease, claimed once through the real signup and found again by name on every later run.
 * Their names derive from the generation and the app's index:
 *
 *   universe `kept-v1-2`, app `kept-v1-2.app`, owner `kept-v1-2@lumenize-test.dev`
 *
 * so the app's host is `app.kept-v1-2.lumenize-test.dev`. None carries a `test-` label, so neither
 * stale sweep in `test-scopes.ts` takes a kept app or its pack.
 */

/**
 * The kept apps' generation. Bump it after a wipe of the test target, or when a stored shape
 * changes that the kept apps can no longer read: a run then deletes every earlier generation's
 * apps through the real deletion, which deletes their packs, and claims the new ones.
 */
export const KEPT_GENERATION = 2;

/** The mail domain whose catch-all routes a kept owner's mail to the test inbox. */
const KEPT_MAIL_DOMAIN = 'lumenize-test.dev';

const KEPT_LABEL = /^kept-v(\d+)-/;

/** Which kept app: the run's shared one, or the pool's app at an index from 0. */
export type KeptIndex = 'shared' | number;

/** A kept app's names, derived from its index and the generation. */
export interface KeptAppNames {
  /** The account, `kept-v1-2`. */
  universe: string;
  /** Its app, `kept-v1-2.app`. */
  galaxy: string;
  /** The owner's address, `kept-v1-2@lumenize-test.dev`. */
  ownerEmail: string;
}

/** The names of the kept app at `index` in `generation`. */
export function keptAppNames(index: KeptIndex, generation = KEPT_GENERATION): KeptAppNames {
  if (index !== 'shared' && (!Number.isInteger(index) || index < 0)) {
    throw new Error(`keptAppNames: a pool index is a whole number from 0, not ${index}`);
  }
  return keptNamesOf(`kept-v${generation}-${index}`);
}

/** Whether `universe` is a kept account of a generation before `generation`, which a run deletes. */
export function isRetiredKeptAccount(universe: string, generation = KEPT_GENERATION): boolean {
  const m = KEPT_LABEL.exec(universe);
  return m !== null && Number(m[1]) < generation;
}

/** How many apps the pool holds: one per scenario that may run at once, and one more. */
export function poolSize(concurrency: number): number {
  return concurrency + 1;
}

/**
 * The tenant Stars beneath a kept app to delete: those whose own label `isStale` selects, such as a
 * run's `test-` label older than the sweep's window. `scopes` are the full names Home lists directly
 * beneath the app. The app's `.dev` Star carries no test label, so a sweep keeps it.
 */
export function staleTenantStars(
  galaxy: string, scopes: readonly string[], isStale: (label: string) => boolean,
): string[] {
  return scopes.filter((scope) => scope.startsWith(`${galaxy}.`) && isStale(scope.slice(galaxy.length + 1)));
}

/** Whether `universe` is a kept account of `generation`, the current one by default. */
export function isKeptAccount(universe: string, generation = KEPT_GENERATION): boolean {
  const m = KEPT_LABEL.exec(universe);
  return m !== null && Number(m[1]) === generation;
}

/** A kept account's names, read back from the account's own name. */
export function keptNamesOf(universe: string): KeptAppNames {
  return { universe, galaxy: `${universe}.app`, ownerEmail: `${universe}@${KEPT_MAIL_DOMAIN}` };
}

/**
 * Whether a pack on the zone `zoneHost` is a current kept app's, which a run keeps rather than
 * counting it left behind. Its hosts name the app's host, `app.kept-v1-2.lumenize-test.dev`.
 */
export function isKeptPack(hosts: readonly string[], zoneHost: string, generation = KEPT_GENERATION): boolean {
  return hosts.some((raw) => {
    const host = raw.startsWith('*.') ? raw.slice(2) : raw;
    if (!host.endsWith(`.${zoneHost}`)) return false;
    // The label just above the zone is the account's: `kept-v1-2` in `app.kept-v1-2.lumenize-test.dev`.
    return isKeptAccount(host.slice(0, -(zoneHost.length + 1)).split('.').at(-1)!, generation);
  });
}
