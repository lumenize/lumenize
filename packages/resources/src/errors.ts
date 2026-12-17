/**
 * Shared error types crossing the Star → NebulaClient boundary. The module imports only types,
 * so it is also `@lumenize/resources/errors`, for server code that loads in Node and cannot take
 * the root barrel: Studio's agent loop, which a `/live` scenario imports.
 *
 * Errors are serialized via `@lumenize/structured-clone`'s preprocess/
 * postprocess pipeline. The pipeline preserves `name`, `message`, `stack`,
 * `cause`, and **all custom own properties**. On the receiving side
 * `instanceof` does NOT survive — postprocess rebuilds an error with the
 * `globalThis` Error class its `name` names, and these classes are not
 * registered there, so they arrive as plain `Error` with the correct `name`
 * and custom fields intact.
 *
 * Detection contract for cross-side checks: use `err.name === 'OntologyStaleError'`
 * + property access, not `err instanceof OntologyStaleError`.
 */

export class OntologyStaleError extends Error {
  override name = 'OntologyStaleError';
  /**
   * Set when the host has asked its ontology source what is current and the answer will arrive
   * later, by fire-back — a Star asking its Galaxy, on a version mismatch or with nothing
   * installed. The host does not yet know whether it will install anything: when the page is the
   * old one, it installs nothing and the page reloads. Every op is idempotent (a repeated
   * transaction is recognized, reads and subscribes re-run freely), so the client RETRIES it briefly instead of
   * treating the version as stale; only a retry-exhausted or non-`checking` stale surfaces to the
   * refresh-UI path. A cross-node op cannot be awaited (ADR-003), which is why an install arrives
   * as a successful retry rather than as this op's own result.
   */
  public readonly checking?: boolean;
  /**
   * Set on the notice a host pushes when an install or a wipe dropped this client's subscriptions,
   * and unset on the refusal of one of the page's own ops. A refused subscribe arrives on the same
   * push channel as a notice, so the kind rides the error rather than the channel it came on.
   */
  public readonly notice?: boolean;
  constructor(
    public readonly clientVersion: string,
    public readonly currentVersion: string,
    opts: { checking?: boolean; notice?: boolean } = {},
  ) {
    super(
      `Ontology version mismatch: client sent '${clientVersion}' but latest is '${currentVersion}'. Refresh your schema.`,
    );
    if (opts.checking) this.checking = true;
    if (opts.notice) this.notice = true;
  }
}

/**
 * Cross-boundary detection: type guard for "is this Error an
 * OntologyStaleError-shaped signal?" — works on both server-side
 * (`instanceof` works) and client-side (where the class is reconstructed
 * as plain Error with name preserved).
 */
export function isOntologyStaleError(err: unknown): err is OntologyStaleError {
  return (
    err instanceof Error &&
    err.name === 'OntologyStaleError' &&
    typeof (err as { clientVersion?: unknown }).clientVersion === 'string' &&
    typeof (err as { currentVersion?: unknown }).currentVersion === 'string'
  );
}

/**
 * A transaction that awaited validation while its plane was wiped or installed a new ontology
 * version, refused before it could write: what it validated against no longer holds. An expected
 * outcome, not a fault. Server-internal: the plane answers the caller with an
 * {@link OntologyStaleError} instead, so this never crosses the wire.
 */
export class StaleMidTransactionError extends Error {
  override name = 'StaleMidTransactionError';
  constructor() {
    super('The data plane was wiped or moved to a new ontology version while this transaction was validating — nothing was written');
  }
}

/**
 * Thrown by `Resources.actUnderClaimsOf` when the snapshot it was asked to act under is no longer
 * the resource's current one: the resource was written again, or deleted, since the caller read it.
 * Nothing has run when it is thrown. Detect it by `name`, as its neighbours are.
 */
export class ResourceMovedOnError extends Error {
  override name = 'ResourceMovedOnError';
  constructor(
    public readonly resourceId: string,
    /** The `validFrom` the caller named. */
    public readonly named: string,
    /** The resource's current `validFrom`, or absent when it is deleted or was never written. */
    public readonly current?: string,
  ) {
    super(`Resource ${resourceId} has moved on since ${named}: nothing was done under its earlier record`);
  }
}

import type { PermissionTier } from './org-ops';
import type { TransactionResourceResolution } from './frontend/conflict-outcome';

/**
 * A transaction that ended without committing: an op was refused, by the host or by the tab where
 * it already held a later version of the op's resource, a conflict was settled for the server's value or left for a person to merge, or a conflict's
 * retries ran out (ADR-026). `resources` holds each op's fate by resource id, the same map a
 * committed transaction resolves with, so a page shows why: a `permission-denied` fate names the
 * node and tier to ask for. It carries `retryable: true` only when every op that did not commit
 * ran out of retries or was sunk by one that did, since the same batch may then commit; otherwise
 * it carries none.
 *
 * `latestMoment` is the moment the round that ended the transaction was refused at: the host's
 * latest moment when its conflict check refused it, or the tab's moment when the tab decided it
 * unsent after a catch-up. No resource of an op had changed after it then, so a write sent again
 * naming it for every op commits unless something changed since, and overwrites each change the
 * first was refused for. A refusal for validation or permission carries none.
 */
export class TransactionRefusedError extends Error {
  override name = 'TransactionRefusedError';
  // `declare`, so a refusal a retry cannot help carries no `retryable` key at all.
  declare readonly retryable?: true;
  // `declare`, so a refusal the conflict check did not make carries no `latestMoment` key at all.
  declare readonly latestMoment?: string;

  constructor(
    public readonly resources: Record<string, TransactionResourceResolution>,
    opts: { retryable?: boolean; latestMoment?: string } = {},
  ) {
    super(refusalSentence(resources));
    if (opts.retryable) (this as { retryable?: true }).retryable = true;
    if (opts.latestMoment !== undefined) (this as { latestMoment?: string }).latestMoment = opts.latestMoment;
  }
}

/**
 * The sentence a refusal's `message` holds, which a page shows and a toast repeats. It names the
 * kind of refusal and no id or value, so the platform's toast for it does not repeat (`addPlatformToast`).
 * A refusal holding several kinds is worded by its first op whose kind is not `sibling-refused`,
 * since that op is why the others were refused.
 */
const REFUSAL_SENTENCES: Partial<Record<TransactionResourceResolution['kind'], string>> = {
  'permission-denied': 'You do not have permission to make this change.',
  'validation-failed': 'This change was not saved, since a value in it is not valid.',
  'use-server': 'Someone else changed this first, so your change was not saved.',
  'human-in-the-loop': 'Someone else changed this too, so your change is waiting for you to merge it.',
  'retries-exhausted': 'Someone else kept changing this, so your change was not saved. Try again.',
  deleted: 'This was deleted, so your change was not saved.',
  'sibling-refused': 'This change was not saved, since a change made with it was refused.',
};

function refusalSentence(resources: Record<string, TransactionResourceResolution>): string {
  const fates = Object.values(resources).filter((r) => r.kind !== 'committed');
  const first = fates.find((r) => r.kind !== 'sibling-refused') ?? fates[0];
  return (first && REFUSAL_SENTENCES[first.kind]) ?? 'This change was not saved.';
}

/**
 * What a Client stops with when its catch-ups with one host fail three times in a row. The tab can
 * no longer bring what it holds from that host to one moment, so it stops rather than show a mix
 * of moments: every waiting call and write rejects with this Error, each later call is refused
 * with it, and the Client does not reconnect until the page loads again. It carries no
 * `retryable`, since the same call fails again on this Client. A page reads it from
 * `store.lmz.connection.stoppedWith`.
 */
export class OutOfSyncError extends Error {
  override name = 'OutOfSyncError';
}

/** For code across the wire, where `instanceof` fails: a transaction refused with each op's fate. */
export function isTransactionRefusedError(err: unknown): err is TransactionRefusedError {
  return (
    err instanceof Error &&
    err.name === 'TransactionRefusedError' &&
    typeof (err as { resources?: unknown }).resources === 'object' &&
    (err as { resources?: unknown }).resources !== null
  );
}

/**
 * Thrown by `OrgTree.requirePermission` when the caller lacks the required
 * permission tier on the target node, and by each of the Client's query calls, such as
 * `queryCurrent`, for a caller who cannot read the query's node. Carries `tier`
 * and `nodeId` so callers (like `Snapshots.transaction`'s permission-check loop)
 * can construct a structured `TransactionError` without string-matching the message.
 */
export class PermissionDeniedError extends Error {
  override name = 'PermissionDeniedError';
  constructor(
    public readonly tier: PermissionTier,
    public readonly nodeId: string,
    message = `${tier} permission required on node ${nodeId}`,
  ) {
    super(message);
  }
}

/**
 * Thrown by `installOntologyVersion` for any caller but the installer the host's source names, a
 * call carrying no claims included. No tier at any node admits another caller, dominion over the
 * host included, so the refusal names no permission to ask for. Detect it by `name`, as its
 * neighbours are.
 */
export class InstallerRequiredError extends Error {
  override name = 'InstallerRequiredError';
  constructor() {
    super('only the installer this host names may hand it an ontology version');
  }
}

/**
 * Thrown by `installOntologyVersion` when the app's `onNewOntologyVersion` threw or outlasted its
 * bound, so the version did not install. `cause` is the hook's own error, and the message carries
 * its text, since a reader that renders an Error's own fields does not render `cause`.
 */
export class OntologyHookError extends Error {
  override name = 'OntologyHookError';
  constructor(public readonly version: string, cause: unknown) {
    const why = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
    super(`onNewOntologyVersion failed for version ${version}: ${why}`, { cause });
  }
}

/** For code across the wire, where `instanceof` fails: the Error a failed hook run rejects with. */
export function isOntologyHookError(err: unknown): err is OntologyHookError {
  return err instanceof Error && err.name === 'OntologyHookError' && typeof (err as { version?: unknown }).version === 'string';
}

/**
 * For code across the wire, where `instanceof` fails: a refused `client.orgTree.*` mutation, a
 * `read` or a `query` of a node the caller cannot read each reject with an `Error` named
 * `PermissionDeniedError`, its `tier` and `nodeId` intact, so a page can say which node to ask for.
 */
export function isPermissionDeniedError(err: unknown): err is PermissionDeniedError {
  return (
    err instanceof Error &&
    err.name === 'PermissionDeniedError' &&
    typeof (err as { nodeId?: unknown }).nodeId === 'string' &&
    typeof (err as { tier?: unknown }).tier === 'string'
  );
}

/**
 * Thrown by `OrgTree.requirePermission` (and other OrgTree mutators) when
 * the target node doesn't exist, by `ensureNode` for an id a deleted node holds,
 * and by a query under a node the tree does not hold. Distinct from `PermissionDeniedError` —
 * this one signals client misuse / stale local DAG, not an authorization
 * failure.
 */
export class NodeNotFoundError extends Error {
  override name = 'NodeNotFoundError';
  constructor(public readonly nodeId: string, message = `Node ${nodeId} not found`) {
    super(message);
  }
}

/**
 * For code across the wire, where `instanceof` fails: a `client.orgTree.*` mutation or a query naming
 * a node the tree lacks reaches the Client as an `Error` named `NodeNotFoundError`. The Galaxy's start
 * uses it to tell its own deleted node from any other refusal of `ensureNode`.
 */
export function isNodeNotFoundError(err: unknown): err is NodeNotFoundError {
  return (
    err instanceof Error &&
    err.name === 'NodeNotFoundError' &&
    typeof (err as { nodeId?: unknown }).nodeId === 'string'
  );
}

/**
 * Thrown when a create, a rename or a move would give a node a slug that another node under the
 * same parent already holds. Detect it by `name` across the wire, as its neighbours are: a page
 * that creates a node at a fixed id reads it to tell "someone else uses this name here" from any
 * other failure.
 */
export class SlugTakenError extends Error {
  override name = 'SlugTakenError';
  constructor(public readonly slug: string, public readonly parentNodeId: string) {
    super(`Slug '${slug}' already exists under parent ${parentNodeId}`);
  }
}


/**
 * Thrown by a resource operation on a client that holds no ontology version, and by a host with no
 * ontology installed, which names itself in `operation`.
 *
 * **An app with no resources is a first-class app, so the client BOOTS without a version** — it
 * connects, authenticates, chats and reads profiles. What it cannot do is touch the resource plane,
 * because every op there pins a version the host enforces, and there is nothing to pin: the serving
 * layer injects the version of the last build that landed an ontology, and until a build compiles
 * `src/ontology/types.d.ts` no version exists. A counter with an increment button never needs one.
 *
 * This is deliberately a refusal at the OPERATION rather than at construction. Refusing to
 * construct would mean a freshly generated app cannot render at all — which it did, blanking the
 * Studio preview on `<div id="app"></div>` with the mount error the only trace.
 */
export class NoOntologyInstalledError extends Error {
  override name = 'NoOntologyInstalledError';
  constructor(public readonly operation: string, message?: string) {
    super(message ??
      `${operation} needs an ontology version and this app has none. Define its data types in ` +
      `src/ontology/types.d.ts and build; an app that uses no resources runs fine without it.`,
    );
  }
}

export function isNoOntologyInstalledError(err: unknown): err is NoOntologyInstalledError {
  return (
    err instanceof Error &&
    err.name === 'NoOntologyInstalledError' &&
    typeof (err as { operation?: unknown }).operation === 'string'
  );
}
