/**
 * The platform's own Resource types: what the platform writes on every host's data plane, whatever
 * the app defines. A leaf module with no imports, so the Worker may take it: the Galaxy writes
 * {@link PLATFORM_TYPES_DTS} into each Workspace as `src/_platform.d.ts`, and the build compiles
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
 *   its grants, a tier for each `sub`. An edge is a member of its child's `parents`, and a grant
 *   an entry of its node's `grants`, so a node has each parent once and a person one tier at a
 *   node, by construction.
 * - `_InviteStatus` — one row per (email, node) a node invite has targeted (`Star.resources.invite`), the
 *   live submission state the members panel query-subscribes (`pending` → `sent` /
 *   `submission-failed`). Org-visible like everything else at its node (ADR-008); rows get random
 *   opaque ids (ADR-010) with (email, node) as the uniqueness/query dimension, converged by the
 *   writer, never keyed on. `state`/`tier` stay `string` in the schema — the enum lives in the
 *   writing code, not a second schema language (the `Message.status` precedent).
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
];

// Every platform type must live in the reserved `_` namespace — the prefix guard in the compile
// protects nothing outside it, so an entry without the prefix would silently reopen the
// app-collision hazard the guard exists to close. Each is exported, so a page's types can name it.
for (const decl of PLATFORM_RESOURCE_TYPES) {
  const name = /^export interface\s+([A-Za-z0-9_]+)/.exec(decl)?.[1];
  if (!name) throw new Error(`PLATFORM_RESOURCE_TYPES entry is not an exported interface declaration: ${decl}`);
  if (!name.startsWith('_')) {
    throw new Error(`PLATFORM_RESOURCE_TYPES entry is outside the reserved "_" namespace: ${decl}`);
  }
}

/** Where the platform's declarations sit in a Workspace, beside the app's `src/ontology.d.ts`. */
export const PLATFORM_TYPES_PATH = 'src/_platform.d.ts';

/**
 * The text of {@link PLATFORM_TYPES_PATH}: the declarations this deploy carries. The Galaxy writes
 * it before it hashes an app's version, so a build hashes the declarations it compiles with.
 */
export const PLATFORM_TYPES_DTS: string = [
  '// Written by Lumenize before each build, from the platform\'s own types. Edits here are overwritten.',
  ...PLATFORM_RESOURCE_TYPES,
  '',
].join('\n');

/** The names an ontology version's files carry in its row, and in the folder its version hashes. */
export const ONTOLOGY_FILE = 'ontology.d.ts';
export const PLATFORM_FILE = '_platform.d.ts';
