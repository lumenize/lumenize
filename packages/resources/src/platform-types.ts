/**
 * The platform's own type declarations, as text: what the Resources plane writes on every host's
 * data plane, and the shape of the meta every snapshot carries. A host compiles them beside its
 * app's types into one ontology (ADR-024), so the plane's engine reads them from the same field
 * map as an app's types. This module imports nothing, so a Worker, a build container and a script
 * all take it. `apps/nebula/src/platform-types.ts` says where a Workspace keeps the text and why
 * every name here starts with `_`.
 */
export const PLATFORM_RESOURCE_TYPES: readonly string[] = [
  `export interface _OrgNode {
  slug: string;
  label: string;
  parents: _OrgNode[];
  grants: Record<string, 'admin' | 'write' | 'read'>;
}`,
  // The members panel subscribes to a node's invites, so `node` declares its index.
  `export interface _InviteStatus {
  /** @index */
  node: _OrgNode;
  email: string; tier: string; state: string; error?: string }`,
  // A snapshot's meta, which every resource carries and no app declares. It is no Resource type: no
  // snapshot is ever written under this name. It is declared here so a filter on `meta.…` resolves
  // against the ontology as a filter on `value.…` does, and so a change to meta changes every
  // app's ontology version. `_ActLink` is an alias because an interface named in a field is read
  // as a reference by id, and the `act` chain is nested, not referenced.
  `export interface _SnapshotMeta {
  nodeId: _OrgNode;
  typeName: string;
  ontologyVersion: string;
  validFrom: string;
  validTo: string;
  deleted: boolean;
  recordedClaims: {
    sub: string;
    profileId: string;
    aud?: string;
    access?: { authScope: string; scopeAdmin?: boolean };
    act?: _ActLink;
  };
}
export type _ActLink = { sub: string; profileId: string; act?: _ActLink };`,
];

/** The name of the declaration above that describes a snapshot's meta. */
export const SNAPSHOT_META_TYPE = '_SnapshotMeta';
