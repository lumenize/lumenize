/**
 * @lumenize/resources/frontend — the Vue-reactive client entry point.
 *
 * The vue-dependent half of the client: `createNebulaClient` (the reactive factory wrapping
 * NebulaClient), `textMerge`, and the conflict-outcome types. Pulls in `vue` — bundle this into the
 * browser app (Studio's build, a generated app's), NOT the Worker, which imports only the server
 * entry and so never reaches `vue`.
 *
 * For the vue-FREE client surface (headless NebulaClient + resource and org-tree types), use
 * `@lumenize/resources/client`. This entry re-exports all of it, so `/frontend` is a superset. A
 * page's deployment and host grammar are Mesh's, at `@lumenize/mesh/client`.
 */

// vue-free client surface: NebulaClient, the canonical Snapshot/SnapshotMeta + resource wire
// types, org-ops, ontology config.
export * from './client-index';

// Whether a grantee's key is a person's, or an agent's. Mesh owns both, and they are re-exported
// here because this is the one Lumenize entry a generated app imports.
export { isAgentSub, isPersonSub } from '@lumenize/mesh/client';

// Vue-reactive factory + helpers (this entry pulls in `vue`).
export { createNebulaClient, clientOf } from './frontend/create-nebula-client';
export type { CreateNebulaClientConfig, FactoryResult, NebulaClientClass, RunAnswer } from './frontend/create-nebula-client';
export type { Middleware, WriteContext, NebulaStore, StoreEntry, StoreResources, Stored } from './frontend/types';
export { textMerge, makeLongformResolver } from './frontend/text-merge';
export { displayNameOf } from './frontend/display-name';
export { addPlatformToast } from './frontend/toasts';
export type { Toast } from './frontend/toasts';
export { notePageError } from './frontend/page-log';
export type { PageLogEntry } from './frontend/page-log';
export type { ConflictResolverVerdict } from './frontend/text-merge';
export type { TransactionOutcome, TransactionResourceResolution, ResourceHandler, WriteRefusedEnd } from './frontend/conflict-outcome';
