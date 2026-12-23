/**
 * `getEffectivePermission` and `getOwnPermission` over a hand-built tree. Pure: a view in, a
 * permission out, so it needs no running system. The running system's half, a member reading
 * through `anyone` on a real Star, is the `anyone-reads` scenario.
 */
import { describe, it, expect } from 'vitest';
import { ANYONE, ROOT_NODE_ID, buildOrgTreeView, getEffectivePermission, getOwnPermission } from '../src/org-ops';
import type { PermissionTier } from '../src/org-ops';

const SUB = '3f2a9c1e-8b7d-4c6a-9e1f-2a3b4c5d6e7f';
const OPEN = '11111111-1111-4111-8111-111111111111';
const INNER = '22222222-2222-4222-8222-222222222222';

function treeOf(grants: { open?: Record<string, PermissionTier>; inner?: Record<string, PermissionTier> }) {
  const node = (slug: string, parents: string[], g: Record<string, PermissionTier> = {}) =>
    ({ value: { slug, label: slug, parents, grants: Object.fromEntries(Object.entries(g).map(([who, permission]) => [who, { permission }])) } });
  return buildOrgTreeView({
    [ROOT_NODE_ID]: node('root', []),
    [OPEN]: node('open', [ROOT_NODE_ID], grants.open),
    [INNER]: node('inner', [OPEN], grants.inner),
  });
}

describe('a grant to anyone, counted beside the caller\'s own', () => {
  // MUTATION: drop `ANYONE` from the grantees `getEffectivePermission` counts, and the first reads null.
  it('gives read to a sub with no grant where an ancestor grants anyone, and none where nothing does', () => {
    const view = treeOf({ open: { [ANYONE]: 'read' } });
    expect(getEffectivePermission(view, SUB, INNER)).toBe('read');
    expect(getEffectivePermission(view, SUB, ROOT_NODE_ID)).toBeNull();
  });

  // MUTATION: return the first grant found in place of the highest, and the caller's write reads as read.
  it('lets the caller\'s own higher grant win, whichever node holds it', () => {
    expect(getEffectivePermission(treeOf({ open: { [ANYONE]: 'read', [SUB]: 'write' } }), SUB, INNER)).toBe('write');
    expect(getEffectivePermission(treeOf({ open: { [ANYONE]: 'read' }, inner: { [SUB]: 'write' } }), SUB, INNER)).toBe('write');
    // The dangerous shape: `anyone`'s grant is the nearer one, so a walk that keeps the first
    // grant it meets stops at `read`.
    expect(getEffectivePermission(treeOf({ open: { [SUB]: 'write' }, inner: { [ANYONE]: 'read' } }), SUB, INNER)).toBe('write');
  });

  // MUTATION: count `ANYONE` in `getOwnPermission`, and the first reads read.
  it('is not counted by getOwnPermission, which reads the caller\'s own grants alone', () => {
    expect(getOwnPermission(treeOf({ open: { [ANYONE]: 'read' } }), SUB, INNER)).toBeNull();
    expect(getOwnPermission(treeOf({ open: { [ANYONE]: 'read' }, inner: { [SUB]: 'read' } }), SUB, INNER)).toBe('read');
  });
});
