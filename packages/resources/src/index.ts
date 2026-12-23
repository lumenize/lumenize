/**
 * @lumenize/resources — the Resources plane, server side: what a node composes to hold an app's
 * resources, their history, their subscribers and the org tree that permits them (ADR-004,
 * ADR-007). A node exposes it through one `@mesh()`-decorated `get resources()`.
 *
 * Private and UNLICENSED: Nebula's, built on `@lumenize/mesh`, which never imports it.
 * `/client` is the vue-free client surface and `/frontend` the Vue-reactive one.
 */

// The plane a node composes, and the two surfaces it hands the wire
export { Resources, MAX_LIVE_QUERIES_PER_TYPE } from './resources';
export type {
  OntologySource, InstalledOntology, ResourcesHost, ResourcesRequests, ResourcesResults, NodeInvitee, NodeInviteGrant, NodeInviteAck,
  InstallOntologyVersionAnswer, FileRequests, FileReadRequest, FileStoreRequest, FileTicketAnswer, FileTicketsRequest, FileTicketsAnswer,
} from './resources';

// File tickets: what a mesh node signs and the Worker checks before it moves a file's bytes
export { signFileTicket, verifyFileTicket, FILE_TICKET_TYP } from './file-tickets';
export { isFileId, FILE_TICKET_TTL_SECONDS, FILE_TICKET_SCHEME, fileTicketAuthorization, MAX_FILE_BYTES } from './file-wire';
export type { _File } from './file-wire';
export type { FileTicketClaims, FileTicketOp } from './file-tickets';

// The ontology a plane installs — TYPES only; the compiler stays out of every Worker's graph
export type { OntologyVersionConfig, OntologyVersionRow } from './ontology-version';

// Snapshots — the temporal storage engine
export { Snapshots, END_OF_TIME } from './snapshots';
export type { SnapshotMeta, Snapshot, TransactionResult, TransactionError } from './snapshots';
// The server-internal wire op shape (`ifUnchangedSince` required on every op but a create, no
// typeName on those — the server reads it from the current snapshot). Distinct from the public client
// `OperationDescriptor` (typeName on every op, `ifUnchangedSince` auto-derived). Exposed for harnesses and tests
// that drive a host's `resources.transaction` directly.
export type { OperationDescriptor as WireOperationDescriptor } from './snapshots';

// Subscriptions — every kind a host holds, in one registry
export { Subscriptions } from './subscriptions';
export type {
  SubscriptionKind, SubscriberRow, QuerySubscriberRow, AddressRow,
} from './subscriptions';
export { canonicalQueryHash, CLAUSES, LARGE_QUERY_BYTES, QUERY_PAGE_BYTES, storedFormOf, storedHashOf, SYNC_PAGE_BYTES, SYNC_PAGE_ROWS, SYNC_SUBSCRIPTIONS_MAX } from './query-hash';
export {
  AGENT_SETTINGS_ID, agentOfStar, appOfStar, byMoment, CHAT_LABEL, chatKeyOf, everyoneIn, isAgentPrincipal, NEW_AGENT_NAME,
  openingLineOf, peopleOf, postsOf, waitingPosts, writtenByAgent,
} from './app-chats';
export type { GrantedPerson } from './app-chats';
export { isPictureKey, picturePath, PICTURES_PREFIX } from './picture-path';
export type { PushMessage, QueryDescriptor, QueryPage, QueryReadResult, ReadCall, SubscriberEntry, SubscriberRosterPayload, SyncPage, SyncPageFigures, SyncQueryEntry, SyncRequest, SyncResourceEntry, SyncSubscription } from './query-hash';

// Errors
export {
  OntologyStaleError, isOntologyStaleError,
  TransactionRefusedError, isTransactionRefusedError,
  OutOfSyncError,
  StaleMidTransactionError,
  PermissionDeniedError, isPermissionDeniedError, InstallerRequiredError,
  OntologyHookError, isOntologyHookError,
  NodeNotFoundError, isNodeNotFoundError,
  SlugTakenError,
  NoOntologyInstalledError, isNoOntologyInstalledError,
  ResourceMovedOnError,
} from './errors';

// The org tree
export { OrgTree } from './org-tree';
export type { PermissionTier, OrgTreeView, OrgNodeValue, OrgNodeEntry, OrgNodes, NodeGrant, EnsureNodeResult } from './org-ops';
export type { NodeInviteOutcome } from './resources';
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

// The client, for a node's continuation types and a test's construction
export { NebulaClient } from './nebula-client';
export type {
  NebulaClientConfig,
  OntologyStaleInfo,
  BuildStaleInfo,
  TransactionOptions,
  ReadOptions,
  OperationDescriptor,
  NebulaStoreAdapter,
  TransactionOutcome,
  TransactionResourceResolution,
  ResourceHandler,
  ConflictResolverVerdict,
  ResourceSubscription,
  ResourceDenied,
  ResourceStoreEntry,
  QuerySubscription,
  NewOntologyVersionContext,
} from './nebula-client';

// A query's filter, whose keys are the paths a reader holds: `value.<field>` and `meta.<field>`.
export type { Filter } from './query/where';
