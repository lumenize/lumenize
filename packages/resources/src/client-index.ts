/**
 * @lumenize/resources/client — the vue-free client surface: `NebulaClient` and the resource and
 * org-tree types an app reads. Node.js- and browser-safe: nothing here reaches
 * `cloudflare:workers`. `/frontend` re-exports all of it, beside the Vue-reactive factory.
 */

// Client class + config
export { NebulaClient } from './nebula-client';
export type { NebulaClientConfig, NebulaStoreAdapter, OntologyStaleInfo, BuildStaleInfo, NewOntologyVersionContext } from './nebula-client';
// The Client's half of the Resources plane, which NebulaClient composes.
export { ClientResources } from './client-resources';
export type { ClientResourcesOptions } from './client-resources';
// What `impersonate()` throws, for a caller that tells its refusals apart.
export { ImpersonationChainError, ImpersonationAlreadyOpenError, ImpersonationMintError } from '@lumenize/mesh/client';
// What a transaction the host refused rejects with, each op's fate on it (ADR-026). Detected by
// `name` across the wire; the guard reads it.
export { TransactionRefusedError, isTransactionRefusedError } from './errors';
// What `.dev`'s install answers when an app's `onNewOntologyVersion` throws. Studio's agent loop
// tells it apart, and the loop's module also loads in Node, where a `/live` scenario imports it.
export { OntologyHookError, isOntologyHookError } from './errors';

// Resource types and the END_OF_TIME constant — used when constructing transactions and reading
// snapshots. These types reference @lumenize/mesh and @lumenize/crypto through type-only imports,
// erased at compile time, so they are safe to re-export here.
export { END_OF_TIME } from './snapshots';
export type {
  Snapshot,
  SnapshotMeta,
  OperationDescriptor,
  TransactionResult,
  TransactionError,
} from './snapshots';

// Org/permission-tree types + helpers — the same `OrgTree*` names the server entry exports. The
// underlying structure is a DAG (hence `detectCycle`), but no `dag`-flavored name is exported.
// org-ops.ts is pure logic with no Cloudflare Workers runtime dependency. `PermissionTier`
// takes an `OrgTree` prefix here, since a client imports it beside its own types.
export {
  ROOT_NODE_ID,
  validateSlug,
  checkSlugUniqueness,
  detectCycle,
  resolvePermission,
  getEffectivePermission,
  getNodeAncestors,
  getNodeDescendants,
  buildOrgTreeView,
  tierAt,
  ORG_NODE_TYPE,
  ORG_TREE_QUERY,
} from './org-ops';
export type {
  PermissionTier as OrgTreePermissionTier,
  OrgTreeView,
  OrgNodeValue,
  OrgNodeEntry,
  OrgNodes,
  NodeGrant,
  EnsureNodeResult,
} from './org-ops';

// A query, and what a one-time read of one answers (`client.resources.query`).
export type { CatchUpPage, CatchUpRequest, QueryDescriptor, QueryPage, QueryReadResult, SnapshotsSelector } from './query-hash';
export { canonicalQueryHash, LARGE_QUERY_BYTES } from './query-hash';

// Ontology config types — the shape contract for a test lane's Star install initiators.
export type { OntologyVersionConfig, OntologyVersionRow } from './ontology-version';

// A query's filter, whose keys are the paths a reader holds: `value.<field>` and `meta.<field>`.
export type { Filter } from './query/where';
