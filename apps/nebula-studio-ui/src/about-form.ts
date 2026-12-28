/**
 * When a page asks for its scope's name. The account's page and Studio each hold the `_About` of
 * their own mesh node, and the form that fills it is the overlay `?about` (ADR-017): the URL is its
 * only opener, and the page puts the flag there itself when the name is missing. These decisions
 * sit here, in functions a test can reach, rather than in the order of a template's branches.
 */
import { watchEffect } from 'vue';
import type { OrgTreePermissionTier } from '@lumenize/resources/frontend';
import { nameOfAbout } from '@lumenize/resources/client';
import type { HeldNamePhase } from './held-name';
import type { PartValues } from './setup-part';

/** The mesh node of the app `scope`, named by binding and instance name since `at` takes no tier
 *  beneath the page's own. */
export const appNode = (scope: string) => ({ bindingName: 'GALAXY', instanceName: scope });

/** What a page holds of one scope's `_About`. */
export interface AboutSource {
  /**
   * The `_About` as the store holds it: `undefined` until the mesh node answers; `null` when nothing
   * holds the id, which the plane rules out by writing it first; and an entry carrying `readError`
   * when the viewer cannot read it.
   */
  entry: unknown;
  /**
   * The viewer's permission at the scope's `about` node. `permissionAt` answers `undefined` until the
   * tree has arrived, which reads as wait: the answer can turn true later in the same load. `null` is
   * a viewer who holds nothing there.
   */
  permission: OrgTreePermissionTier | null | undefined;
}

/** Whether this viewer may fill the form. */
export function mayWriteAbout(permission: AboutSource['permission']): boolean {
  return permission === 'write' || permission === 'admin';
}

/**
 * Whether the scope is known to have no name, and this viewer may give it one. A scope whose entry
 * has not arrived is never taken for one without, and an entry of `null` leaves a save no version to
 * update from.
 */
export function nameIsMissing({ entry, permission }: AboutSource): boolean {
  if (entry === undefined || entry === null || !mayWriteAbout(permission)) return false;
  const { value, readError } = entry as { value?: unknown; readError?: unknown };
  return readError === undefined && nameOfAbout(value) === undefined;
}

/**
 * Whether the page should put `?about` in its URL now. It asks once in each load, for a name that is
 * missing, and only once no name typed at signup can fill it: nothing is held for this viewer, or
 * saving what is held failed. The page calls this again whenever any of them changes, since the tree
 * can arrive after the entry.
 */
export function asksForName(input: AboutSource & { held: HeldNamePhase; asked: boolean }): boolean {
  const { held, asked } = input;
  return !asked && (held === 'none' || held === 'failed') && nameIsMissing(input);
}

/**
 * Call `ask` once in this load, the first time {@link asksForName} says so of what `source` reads.
 * Re-runs whenever that changes. Returns the stop handle.
 */
export function askForNameWhenMissing(
  source: () => AboutSource & { held: HeldNamePhase },
  ask: () => void,
): () => void {
  let asked = false;
  return watchEffect(() => {
    if (!asksForName({ ...source(), asked })) return;
    asked = true;
    ask();
  });
}

/**
 * Whether the `?about` form is open: the URL asks for it, the page is connected, the viewer may
 * write, and the entry has arrived. The form fills its fields once, as it opens, so it waits for
 * the entry: opened sooner, it would show blank fields over a stored name, and Save would write the
 * blanks over it. A refused read keeps the form shut, since its fields would be blank too.
 */
export function aboutFormOpens(input: AboutSource & { overlay: boolean; connected: boolean }): boolean {
  const { overlay, connected, entry, permission } = input;
  if (!overlay || !connected || !mayWriteAbout(permission)) return false;
  return entry !== undefined && entry !== null && (entry as { readError?: unknown }).readError === undefined;
}

/** The version an entry the store holds was read at, which an update from that entry names. */
export function versionOf(entry: unknown): string | undefined {
  const validFrom = (entry as { meta?: { validFrom?: unknown } } | null | undefined)?.meta?.validFrom;
  return typeof validFrom === 'string' ? validFrom : undefined;
}

/**
 * A stored `_About` with some of its parts changed, for an update, which writes the value whole: a
 * part `change` leaves out keeps what is stored, and a blank one is removed.
 */
export function withParts(stored: PartValues | undefined, change: PartValues): PartValues {
  return Object.fromEntries(Object.entries({ ...stored, ...change }).filter(([, part]) => part !== ''));
}
