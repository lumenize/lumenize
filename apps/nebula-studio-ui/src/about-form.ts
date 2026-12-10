/**
 * When a page asks for its scope's name. The account's page and Studio each hold the `_About` of
 * their own mesh node, and the form that fills it is the overlay `?about` (ADR-017): the URL is its
 * only opener, and the page puts the flag there itself when the name is missing. These decisions
 * sit here, in functions a test can reach, rather than in the order of a template's branches.
 */
import { watchEffect } from 'vue';
import type { OrgTreePermissionTier } from '@lumenize/resources/frontend';
import { isTransactionRefusedError } from '@lumenize/resources/client';

/**
 * Whether this viewer may fill the form: their permission at the page's own `about` node is `write`
 * or `admin`. `permissionAt` answers `undefined` until the tree has arrived, which reads as wait:
 * the answer can turn true later in the same load. `null` is a viewer who holds nothing there.
 */
export function mayWriteAbout(permission: OrgTreePermissionTier | null | undefined): boolean {
  return permission === 'write' || permission === 'admin';
}

/**
 * Whether the page should put `?about` in its URL now. It asks once in each load, and only when
 * the entry has arrived and holds no name and the viewer may write it. `entry` is the `_About` as
 * the store holds it: `undefined` until the mesh node answers, so a named scope never asks while it
 * loads; `null` when nothing holds the id, which the plane rules out by writing it first and which
 * leaves Save no version to put from; and an entry carrying `readError` when the viewer cannot read it.
 * The page calls this again whenever the entry or the tree changes, since the tree can arrive after
 * the entry.
 */
export function asksForName(input: {
  entry: unknown;
  permission: OrgTreePermissionTier | null | undefined;
  asked: boolean;
}): boolean {
  const { entry, permission, asked } = input;
  if (asked || entry === undefined || entry === null || !mayWriteAbout(permission)) return false;
  const e = entry as { value?: unknown; readError?: unknown };
  if (e.readError !== undefined) return false;
  const name = (e.value as { name?: unknown } | undefined)?.name;
  return typeof name !== 'string' || name.trim() === '';
}

/**
 * Call `ask` once in this load, the first time `source` reads an entry that arrived with no name and
 * a viewer who may write it. Re-runs whenever what `source` reads changes, since the tree can arrive
 * after the entry and an admin's permission reads `undefined` until it does. Returns the stop handle.
 */
export function askForNameWhenMissing(
  source: () => { entry: unknown; permission: OrgTreePermissionTier | null | undefined },
  ask: () => void,
): () => void {
  let asked = false;
  return watchEffect(() => {
    const { entry, permission } = source();
    if (!asksForName({ entry, permission, asked })) return;
    asked = true;
    ask();
  });
}

/**
 * Whether the `?about` form is open: the URL asks for it, the page is connected, the viewer may
 * write, and the entry has arrived. The form fills its fields once, as it opens, so it waits for
 * the entry: opened sooner, it would show blank fields over a stored name, and Save would write the
 * blanks over it. `entry` is read as {@link asksForName} reads it, and a refused read keeps the form
 * shut, since its fields would be blank too.
 */
export function aboutFormOpens(input: {
  overlay: boolean;
  connected: boolean;
  entry: unknown;
  permission: OrgTreePermissionTier | null | undefined;
}): boolean {
  const { overlay, connected, entry, permission } = input;
  if (!overlay || !connected || !mayWriteAbout(permission)) return false;
  return entry !== undefined && entry !== null && (entry as { readError?: unknown }).readError === undefined;
}

/** The version an entry the store holds was read at, which a put from that entry names. */
export function versionOf(entry: unknown): string | undefined {
  const validFrom = (entry as { meta?: { validFrom?: unknown } } | null | undefined)?.meta?.validFrom;
  return typeof validFrom === 'string' ? validFrom : undefined;
}

/**
 * The version someone else saved, when `err` refused the transaction because the resource at
 * `resourceId` had moved on since the version the put named. Every way a conflict is settled
 * carries the server's snapshot, and nothing else does. `undefined` for any other refusal.
 */
export function conflictingVersion(err: unknown, resourceId: string): string | undefined {
  if (!isTransactionRefusedError(err)) return undefined;
  const fate = err.resources[resourceId];
  const validFrom = fate && 'snapshot' in fate ? fate.snapshot?.meta?.validFrom : undefined;
  return typeof validFrom === 'string' ? validFrom : undefined;
}
