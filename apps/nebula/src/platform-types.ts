import { PLATFORM_RESOURCE_TYPES, PLATFORM_TYPE_DECLARATIONS } from '@lumenize/resources/platform-types';
import { ONTOLOGY_PATH, PLATFORM_TYPES_FILE } from './build-report';

/**
 * The platform's own Resource types: what the platform keeps on every host's data plane, whatever
 * the app defines. A page writes one only as its entry's list of ops allows, and
 * `website/docs/nebula/api-reference.md` § *The platform's types* gives that list to a page's author.
 * The declarations themselves live in `@lumenize/resources/platform-types`, beside
 * the plane that writes them. Both are leaf modules, so the Worker may take them: the Galaxy writes
 * {@link PLATFORM_TYPES_DTS} into each Workspace as `src/ontology/_platform.d.ts`, and the build compiles
 * an app's ontology from that file beside the app's own types. The compile module itself stays out
 * of the Worker's graph (`scripts/check-worker-graph.mjs`), which is why these live here.
 *
 * They ride the ordinary Resources machinery (snapshots, `recordedClaims`, subscriptions,
 * queries) rather than a second store.
 *
 * ⚠️ Why not a second store (a sibling per-scope DO carrying platform out-of-band state)?
 * Considered and rejected for invite state (2026-08-20): the rows are keyed by Star DAG nodes and
 * flip beside `setPermission` writes, so co-location keeps that state machine inside one
 * single-threaded instance, and ADR-008 org-visibility + `requirePermission` already gate reads
 * and issuance correctly — a sibling DO would re-derive both and turn every flip into a cross-DO
 * message with a partial-failure window. A second store earns its keep only when the state is
 * decoupled from Star state, high-volume enough that per-row snapshot history is a cost rather
 * than a feature, or needs visibility other than org-visible; the out-of-band-events design
 * starts from that boundary.
 *
 * - `_OrgNode` — one node of a host's org tree: its slug and label, the ids of its parents, and
 *   its grants: for each `sub` and for `anyone`, a permission and, where the host knows it, the
 *   `profileId` of who holds it. An edge is a member of its child's `parents`, and a
 *   grant an entry of its node's `grants`, so a node has each parent once and a person one
 *   permission at a node, by construction.
 * - `_InviteStatus` — one row per (email, node) a node invite has targeted (`Star.resources.invite`), the
 *   live submission state the members panel query-subscribes (`pending` → `sent` /
 *   `submission-failed`). Org-visible like everything else at its node (ADR-008); rows get random
 *   opaque ids (ADR-010) with (email, node) as the uniqueness/query dimension, converged by the
 *   writer, never keyed on. `state`/`tier` stay `string` in the schema — the enum lives in the
 *   writing code, not a second schema language (the `Message.status` precedent).
 * - `_About` — an account's or app's name, picture and description, one Resource at a fixed id
 *   (`ABOUT_ID`). A person's own `update` writes it, so the record names whoever typed the name.
 * - `_AgentsFile` — one file of what a user-developer tells the agent in their app, `AGENTS.md`
 *   among them, on the app's Galaxy at `AGENTS_FILES_NODE_ID` (`chat-constants.ts`).
 * - `_AgentSettings` — what a Star acts on before it calls the model, one Resource at a fixed id
 *   (`AGENT_SETTINGS_ID`) beside those files. The Galaxy writes it empty and a person updates it.
 *
 * - `_File` — a file a resource holds in a field: its id, name, type and size, and a smaller
 *   display copy for a picture. No resource has this type; a field declared as `_File` or `_File[]`
 *   is what lets the plane sign a ticket for the file's bytes.
 *
 * - `_SnapshotMeta` — the meta every snapshot carries: its node, type, version and moments, and the
 *   claims it was written under. No resource has this type. It is declared so a filter on a
 *   `meta.` path reads its kinds from the ontology, and so a change to meta is a new ontology
 *   version.
 *
 * ⚠️ Type names beginning with `_` are RESERVED for the platform (the GraphQL-`__` / `sqlite_`
 * convention), and the compile's guard is EXPLICIT because TypeScript would not refuse a collision
 * for us: duplicate interfaces MERGE (declaration merging — an error only on member conflicts,
 * and even those don't block emit under the validator compiler's settings), so without the check
 * an app redeclaring a platform type would silently widen it. Reserving the PREFIX rather than
 * the current names means a future platform type can never collide with a conforming app and the
 * guard needs no edit when one is added — but every entry here MUST start with `_`, or it falls
 * outside the protected namespace (checked at module load below).
 *
 * These declarations are part of every app's ontology version ([ADR-024]), so a change here
 * reaches an app at its next build, which hashes to a new version. A field is added only as
 * optional, which every older version's validator accepts; the ADR has the rule for the rest.
 */
export { PLATFORM_RESOURCE_TYPES };

// Every platform type must live in the reserved `_` namespace — the prefix guard in the compile
// protects nothing outside it, so an entry without the prefix would silently reopen the
// app-collision hazard the guard exists to close. Each declaration exports the interface or type its
// entry names, so a page's types can name it and the door's lookup by name finds the type it compiles.
for (const { name, dts } of PLATFORM_RESOURCE_TYPES) {
  if (!name.startsWith('_')) {
    throw new Error(`PLATFORM_RESOURCE_TYPES entry is outside the reserved "_" namespace: ${name}`);
  }
  if (!new RegExp(`^export (interface|type) ${name}\\b`).test(dts)) {
    throw new Error(`PLATFORM_RESOURCE_TYPES entry ${name} does not declare an exported interface or type of that name`);
  }
}

/** Where the platform's declarations sit in a Workspace: in the app's ontology folder, beside its
 *  `types.d.ts`, so they are among the files the app's version is the tree id of. */
export const PLATFORM_TYPES_PATH = `${ONTOLOGY_PATH}/${PLATFORM_TYPES_FILE}`;

/**
 * The text of {@link PLATFORM_TYPES_PATH}: the declarations this deploy carries. The Galaxy writes
 * it before it hashes an app's version, so a build hashes the declarations it compiles with.
 */
export const PLATFORM_TYPES_DTS: string = [
  '// Written by Lumenize before each build, from the platform\'s own types. Edits here are overwritten.',
  PLATFORM_TYPE_DECLARATIONS,
  '',
].join('\n');
