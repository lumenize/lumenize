/**
 * The in-memory view and the two walks the plane runs on every op, copied from
 * packages/resources/src/org-ops.ts (`buildOrgTreeView`, `getEffectivePermission`,
 * `getNodeDescendants`) so the bundle carries nothing else of the package.
 */
import type { Tier } from './model';

export interface State {
  nodes: Map<string, { slug: string; label: string; deleted: boolean }>;
  edges: Set<string>;
  permissions: Map<string, Map<string, Tier>>;
}
export interface View { state: State; parentsByChild: Map<string, Set<string>>; childrenByParent: Map<string, Set<string>> }

const RANK: Record<Tier, number> = { read: 1, write: 2, admin: 3 };
const EMPTY = new Set<string>();

export function buildView(state: State): View {
  const parentsByChild = new Map<string, Set<string>>();
  const childrenByParent = new Map<string, Set<string>>();
  for (const edge of state.edges) {
    const colon = edge.indexOf(':');
    const parent = edge.slice(0, colon);
    const child = edge.slice(colon + 1);
    let kids = childrenByParent.get(parent);
    if (!kids) childrenByParent.set(parent, kids = new Set());
    kids.add(child);
    let pars = parentsByChild.get(child);
    if (!pars) parentsByChild.set(child, pars = new Set());
    pars.add(parent);
  }
  return { state, parentsByChild, childrenByParent };
}

export function effective(view: View, sub: string, nodeId: string): Tier | null {
  let best: Tier | null = null;
  const visited = new Set<string>();
  const queue = [nodeId];
  while (queue.length > 0) {
    const current = queue.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const grant = view.state.permissions.get(current)?.get(sub);
    if (grant && (!best || RANK[grant] > RANK[best])) best = grant;
    if (best === 'admin') return best;
    for (const p of view.parentsByChild.get(current) ?? EMPTY) if (!visited.has(p)) queue.push(p);
  }
  return best;
}

export function descendants(view: View, nodeId: string): Set<string> {
  const out = new Set<string>();
  const queue = [...(view.childrenByParent.get(nodeId) ?? EMPTY)];
  while (queue.length > 0) {
    const current = queue.pop()!;
    if (out.has(current)) continue;
    out.add(current);
    for (const c of view.childrenByParent.get(current) ?? EMPTY) if (!out.has(c)) queue.push(c);
  }
  return out;
}

export function emptyState(): State {
  return { nodes: new Map(), edges: new Set(), permissions: new Map() };
}

export function addGrant(state: State, node: string, sub: string, tier: Tier): void {
  let at = state.permissions.get(node);
  if (!at) state.permissions.set(node, at = new Map());
  at.set(sub, tier);
}

/** Sizes and a cheap fingerprint, so arms that should agree can be checked to. */
export function fingerprint(state: State): string {
  let grants = 0; let h = 0;
  for (const [node, at] of state.permissions) for (const [sub, tier] of at) { grants++; h = (h + hash(`${node}${sub}${tier}`)) | 0; }
  for (const e of state.edges) h = (h + hash(e)) | 0;
  for (const [id, n] of state.nodes) h = (h + hash(`${id}${n.slug}${n.label}${n.deleted}`)) | 0;
  return `${state.nodes.size}/${state.edges.size}/${grants}/${h}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}
