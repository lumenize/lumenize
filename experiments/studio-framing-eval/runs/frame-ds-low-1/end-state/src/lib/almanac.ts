/**
 * Each almanac is one person's own. It is a node of its own under the app's `almanacs`
 * node, with a grant of `admin` to that one person, and the `Almanac` resource attached
 * to it. Every recipe they write hangs under that same node, so nobody else reads it,
 * and one almanac can later be handed on alone.
 *
 * The node is made for a person by whoever builds the cast (see docs/personas.md). A
 * person who has none — the app's owner, who holds no grant and may act anywhere — gets
 * one made here the first time they open the app.
 */
import { client, store } from '../nebula';
import { ALMANACS_NODE_ID } from '../ontology';

/** The person on this page. The bootstrap awaits `ready`, so claims are always set. */
export const mySub = client.claims.sub;

/** This person's almanac entry in the store — `undefined` until it arrives, `null` if never made. */
export function myAlmanacEntry() {
  return store.resources.Almanac[mySub];
}

/**
 * The node that is this person's own space: the one under `almanacs` whose grant names
 * them. Read only to find where their almanac lives, never to decide what to offer —
 * that is `client.resources.permissionAt`'s job.
 */
function myNodeId(): string | undefined {
  return Object.entries(store.resources._OrgNode ?? {}).find(
    ([, node]) =>
      node?.value?.parents?.includes(ALMANACS_NODE_ID) &&
      node.value.grants?.[mySub] === 'admin',
  )?.[0];
}

/** Make this person's almanac if it is not there yet. Safe to call again. */
export async function ensureAlmanac(): Promise<void> {
  const existing = await client.resources.read('Almanac', mySub);
  if (existing && !existing.meta.deleted) return;

  let nodeId = myNodeId();
  if (!nodeId) {
    nodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(nodeId, ALMANACS_NODE_ID, `almanac-${mySub.slice(0, 8)}`, 'An almanac', [
      { sub: mySub, permission: 'admin' },
    ]);
  }

  try {
    await client.resources.transaction({
      [mySub]: { op: 'create', typeName: 'Almanac', nodeId, value: { hemisphere: 'northern', recipes: [] } },
    });
  } catch (err) {
    // Another tab of this person may have made it first; theirs stands.
    if (await client.resources.read('Almanac', mySub) === null) throw err;
  }
}
