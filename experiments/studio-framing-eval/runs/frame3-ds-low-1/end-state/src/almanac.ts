import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';

/**
 * My own almanac: the node beneath `almanacs` that grants me admin.
 * Read inside a `computed` so the tree is subscribed. Answers null while the tree has
 * not arrived, or once it has and I hold no almanac of my own.
 */
export function findMyAlmanacNodeId(): string | null {
  const me = client.claims.sub;
  const nodes = store.resources._OrgNode;
  if (!nodes || Object.keys(nodes).length === 0) return null;
  for (const [id, node] of Object.entries(nodes)) {
    if (node?.value?.parents?.includes(ALMANACS_NODE_ID) && node.value.grants?.[me] === 'admin') return id;
  }
  return null;
}

/** Whether the page holds the tree yet. */
export function treeReady(): boolean {
  const nodes = store.resources._OrgNode;
  return !!nodes && Object.keys(nodes).length > 0;
}

/**
 * Every almanac I may read that is not my own — someone else's almanac shared with me,
 * or (for whoever administers the workspace) any almanac at all.
 */
export function otherAlmanacs(): { id: string; label: string }[] {
  const nodes = store.resources._OrgNode;
  if (!nodes || Object.keys(nodes).length === 0) return [];
  const mine = findMyAlmanacNodeId();
  const out: { id: string; label: string }[] = [];
  for (const [id, node] of Object.entries(nodes)) {
    if (id === mine) continue;
    if (!node?.value?.parents?.includes(ALMANACS_NODE_ID)) continue;
    const permission = client.resources.permissionAt(id);
    if (permission === 'read' || permission === 'write' || permission === 'admin') {
      out.push({ id, label: node.value.label ?? 'An almanac' });
    }
  }
  return out;
}
