/**
 * @lumenize/resources/client — the vue-free client surface: `NebulaClient` and the resource and
 * org-tree types an app reads. Node.js- and browser-safe: nothing here reaches
 * `cloudflare:workers`. `/frontend` re-exports all of it, beside the Vue-reactive factory.
 */

// Client class + config
export { NebulaClient } from './nebula-client';
export type { NebulaClientConfig, NebulaStoreAdapter, OntologyStaleInfo, BuildStaleInfo, NewOntologyVersionContext } from './nebula-client';
// What `client.at(target)` takes and answers: a mesh node by tier or by address, and its surface.
export type { MeshNodeAddress, MeshNodeSurface, MeshNodeTarget, MeshNodeTier, ResourceKey } from './nebula-client';
// The Client's half of the Resources plane, which NebulaClient composes.
export { ClientResources } from './client-resources';
export type { ClientResourcesOptions } from './client-resources';
// A file a resource holds, how big it may be, and the picture helper Studio's profile picture shares.
export type { _File } from './file-wire';
export { MAX_FILE_BYTES, FILE_TICKET_SCHEME, FILE_TICKET_TTL_SECONDS, fileTicketAuthorization } from './file-wire';
export { DISPLAY_COPY_MAX_PIXELS, drawSmallerPicture, isPictureType } from './client-files';
export type { UploadableFile, FileUrlOptions } from './client-files';
// What `impersonate()` throws, for a caller that tells its refusals apart.
export { ImpersonationChainError, ImpersonationAlreadyOpenError, ImpersonationMintError } from '@lumenize/mesh/client';
// What a transaction the host refused rejects with, each op's fate on it (ADR-026). Detected by
// `name` across the wire; the guard reads it.
export { TransactionRefusedError, isTransactionRefusedError } from './errors';
// What a read or a tree change refuses with. A page reads `nodeId` through the guard, which is how
// the type check learns the field is there.
export { isPermissionDeniedError, isNodeNotFoundError } from './errors';
// What a Client stops with when it cannot catch up with a host; a page reads it from
// `store.lmz.connection.stoppedWith`.
export { OutOfSyncError } from './errors';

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
  ABOUT_NODE_ID,
  APP_CHATS_NODE_ID,
  ANYONE,
  ABOUT_ID,
  validateSlug,
  checkSlugUniqueness,
  detectCycle,
  resolvePermission,
  getEffectivePermission,
  getNodeAncestors,
  getNodeDescendants,
  buildOrgTreeView,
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
export type { QueryDescriptor, QueryPage, QueryReadResult, SyncPage, SyncQueryEntry, SyncRequest, SyncResourceEntry, SyncSubscription } from './query-hash';
export { canonicalQueryHash, LARGE_QUERY_BYTES, QUERY_PAGE_BYTES, storedFormOf, storedHashOf, SYNC_PAGE_BYTES, SYNC_PAGE_ROWS, SYNC_SUBSCRIPTIONS_MAX } from './query-hash';
export {
  AGENT_SETTINGS_ID, agentOfStar, answeredPosts, byMoment, CHAT_LABEL, chatKeyOf, deriveKind, deriveParticipants, everyoneIn,
  isAgentPrincipal, NEW_AGENT_NAME, openingLineOf, peopleOf, postsOf, waitingPosts, writtenByAgent,
} from './app-chats';
export type { GrantedPerson, ParticipantKind, ParticipantRef, ThreadMessage } from './app-chats';
export { picturePath } from './picture-path';

// Ontology config types — the shape contract for a test lane's Star install initiators.
export type { OntologyVersionConfig, OntologyVersionRow } from './ontology-version';

// A query's filter, whose keys are the paths a reader holds: `value.<field>` and `meta.<field>`.
export type { Filter } from './query/where';
