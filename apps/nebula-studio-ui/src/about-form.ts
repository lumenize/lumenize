/**
 * When a page asks for its scope's name. The account's page and Studio each hold the `_About` of
 * their own mesh node, and the form that fills it is the overlay `?about` (ADR-017): the URL is its
 * only opener, and the page puts the flag there itself when the name is missing. These decisions
 * sit here, in functions a test can reach, rather than in the order of a template's branches.
 */
import { watchEffect } from 'vue';
import type { OrgTreePermissionTier } from '@lumenize/resources/frontend';

/**
 * Whether this viewer may fill the form: their permission at the page's own `about` node is `write`
 * or `admin`. A `null` from `permissionAt` covers both a viewer who holds nothing and a tree that
 * has not arrived yet, so the answer can turn true later in the same load.
 */
export function mayWriteAbout(permission: OrgTreePermissionTier | null | undefined): boolean {
  return permission === 'write' || permission === 'admin';
}

/**
 * Whether the page should put `?about` in its URL now. It asks once in each load, and only when
 * the entry has arrived and holds no name and the viewer may write it. `entry` is the `_About` as
 * the store holds it: `undefined` until the mesh node answers, so a named scope never asks while it
 * loads; `null` when nothing holds the id, which the plane rules out by writing it first and which
 * leaves Save no version to put from; and an entry carrying `error` when the viewer cannot read it.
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
  const e = entry as { value?: unknown; error?: unknown };
  if (e.error !== undefined) return false;
  const name = (e.value as { name?: unknown } | undefined)?.name;
  return typeof name !== 'string' || name.trim() === '';
}

/**
 * Call `ask` once in this load, the first time `source` reads an entry that arrived with no name and
 * a viewer who may write it. Re-runs whenever what `source` reads changes, since the tree can arrive
 * after the entry and an admin's permission reads `null` until it does. Returns the stop handle.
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
