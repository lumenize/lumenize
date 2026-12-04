/**
 * The key the Client keeps a resource under, and the address of the mesh node that holds it.
 * A file of its own, so the conflict engine and the debounce queue under `frontend/` spell the
 * key through the one function `ClientResources` and the store use.
 */

/** A mesh node a Client's calls reach, such as `{ bindingName: 'GALAXY', instanceName: 'acme.crm' }`. */
export interface MeshNodeAddress {
  bindingName: string;
  instanceName: string;
}

/** A tier above or at a page's own scope, which `client.at` resolves from that scope. */
export type MeshNodeTier = 'universe' | 'galaxy' | 'star';

/** What `client.at` takes: a mesh node's address, or a tier resolved from the page's own scope. */
export type MeshNodeTarget = MeshNodeAddress | MeshNodeTier;

/**
 * A resource as the Client files it: the key, and the key's parts, so nothing parses the key.
 * `node` is absent for the Client's own mesh node.
 */
export interface ResourceKey {
  key: string;
  node?: MeshNodeAddress;
  resourceId: string;
}

/**
 * The one spelling of a resource's key: the mesh node's address, then the resource's id, such as
 * `GALAXY/acme.crm/00000000-0000-4000-8000-000000000000`. The type is no part of it, because within
 * one mesh node an id names one resource whatever its type.
 *
 * With no `node` it names the slot the Client keeps its own mesh node's resources in, `//<id>`.
 * That slot is the Client's own for its whole life: its binding arrives with the first accepted
 * connection and its scope with the first token, and an entry filed before either is never moved.
 * No address spells that slot, since a binding's name is never empty.
 */
export function resourceKey(node: MeshNodeAddress | undefined, resourceId: string): string {
  return node ? `${node.bindingName}/${node.instanceName}/${resourceId}` : `//${resourceId}`;
}

/** {@link resourceKey} with its parts beside it. */
export function resourceKeyOf(node: MeshNodeAddress | undefined, resourceId: string): ResourceKey {
  return node ? { key: resourceKey(node, resourceId), node, resourceId } : { key: resourceKey(undefined, resourceId), resourceId };
}
