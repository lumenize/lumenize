/**
 * @lumenize/mesh/auth — multi-tenant authentication for a Mesh app
 *
 * Magic link login, JWT access tokens, and admin roles scoped to
 * a three-tier hierarchy: Universe > Galaxy > Star. The scope grammar, the passage and dominion
 * predicates and the host grammar are also on Mesh's root and `/client`, where a Client reads them.
 *
 * The per-scope `NebulaAuth` DO was dissolved (tasks/archive/nebula-auth-surrogate-sub.md): the singleton
 * `AuthRegistry` owns all durable state, token/login flows run in the Worker (`router.ts` +
 * `worker-token.ts`) over Workers KV, and identity is keyed by a registry-minted surrogate `sub`.
 *
 * @see tasks/archive/nebula-auth-surrogate-sub.md for architecture details
 */

// The singleton registry DO (needed for wrangler bindings in consuming projects).
export { AuthRegistry } from './auth-registry';

// NOTE: the `Profile` DO is deliberately NOT re-exported here — it composes `@lumenize/mesh`, and
// pulling that whole chain through this (widely-imported) index breaks the transform of pure-unit
// consumers that import only light utilities (e.g. parse-id). Import it from the dedicated subpath
// instead: `import { Profile } from '@lumenize/mesh/auth/profile'` (tasks/archive/nebula-profile-store.md).
// The same rule keeps `AuthFacade` (a mesh-composing MeshWorker) out of this barrel —
// import it from `@lumenize/mesh/auth/facade`.

// Scope-hierarchy shapes — the client (MeshClient.scopes) returns these to the UI.
export type {
  AffectedScope, ScopeDeletionBlocker, ScopeDeletionAffectedUsers, ScopeDeletionPlan,
} from './auth-registry';
// The Home screen's tree shapes live in `types` with the rest of the wire vocabulary.
export type { ScopeNode, EmailScopes, ScopeSummary } from './types';
// The seam a consumer's `AuthFacade` subclass fills, to wipe Durable Objects only it can name.
export type { HeldName, ScopeLifecycleHooks, ScopeTarget } from './types';
// The impersonation mint's typed refusal, detected by name across a mesh hop.
export { ImpersonationRefusedError, isImpersonationRefused } from './types';

// Email sender (WorkerEntrypoint for service binding), and the header its links ride
export { AuthEmailSender, AUTH_LINK_HEADER } from './auth-email-sender';

// A persona's invite, accepted from the mail it arrived in: what a Worker's `email()` handler calls.
export { acceptPersonaInvite } from './worker-token';
export type { PersonaMailOutcome } from './worker-token';

// Router entry point — the primary export for composing into a parent Worker
export { routeAuthRequest } from './router';

// JWT verification — primary export for consuming packages
export { verifyAccessToken } from './router';

// A Client's upgrade on a scope's host, checked and forwarded to the node the host spells.
export { hostedUpgrade } from './hosted-upgrade';

// universeGalaxyStarId parsing, plus the two structural containment predicates the
// coarse-grained verdicts are built from (ADR-015 § *Predicate pair*).
export {
  parseId,
  isValidSlug,
  isPlatformScope,
  isAtOrAbove,
  isAtOrBelow,
  hasDominionOver,
  hasPassageInto,
  noPassageMessage,
} from './parse-id';
export type { VerdictClaims } from './parse-id';

// ADR-016's acting-principal projection — the ONE shared shape every record site uses.
// ⚠️ Exported deliberately: `@lumenize/resources` records the identical shape (the `Snapshots` engine's
// `recordedClaims` column), and a second hand-rolled projection there is the divergence ADR-016 calls
// unrecoverable history. (`Snapshots` itself imports it from Mesh's Node-safe `/client` subpath, not
// this barrel — that module is in its client value graph and this barrel exports the Registry DO.)
export { toRecordedClaims } from './access-claims';
export type { RecordedClaims } from './access-claims';

// Types needed by consuming packages
export type {
  Tier,
  ParsedId,
  AccessEntry,
  AuthClaims,
  InviteeRequest,
  InviteOutcome,
  InviteeSummary,
  InviteeError,
  InviteSummary,
  InviteeMintResult,
  InviteMintResult,
  AcceptanceOutcome,
  AcceptanceCredential,
  RefreshPut,
} from './types';

export { AUTH_PREFIX } from './platform-pages';

// Constants needed externally
export {
  PLATFORM_SCOPE,
  RESERVED_STAR_SLUGS,
  REGISTRY_INSTANCE_NAME,
  ACCESS_TOKEN_TTL,
  NEBULA_SUB,
  NEVER_WRITTEN_ETAG,
  MAX_GALAXIES_PER_OWNER,
  GALAXY_CAP_MESSAGE,
} from './types';
