/**
 * Resources — the composable resources plane.
 *
 * Composed by every Nebula node that hosts Resources — `Star`, and the Galaxy's chat
 * `Chat`/`Message` Resources (ADR-007: composition, never reimplemented). It owns the data-plane
 * trio — `OrgTree` + `Snapshots` + `Subscriptions`, the one registry holding every kind of
 * subscription — the op itself, and every subscription update that follows from it.
 *
 * **It owns the ontology a host serves, and one version rule for every host.** A host injects
 * only where the ontology comes from ({@link OntologySource}); the check, the install, the drains
 * and each op's answer to a mismatch live here (`#gateClientOp` for a Client's op, `#gateServer`
 * for the host's own work). So does the `.dev` sandbox's wipe, which
 * erases what the plane owns and rebuilds it.
 *
 * **It hands the wire one surface, {@link Resources.requests}, and never itself.** A host's one
 * `@mesh() get resources` returns `requests`, whose members derive what a caller may not state —
 * the client's own address, where its updates go — apply the version rule, and call an op below.
 * The ops keep their `clientAddress` parameters harmlessly, because nothing on the wire can name
 * them.
 *
 * **It sends through the host's `lmz`, handed in as a thunk.** Every subscription update leaves
 * through `lmz.broadcast` — to one tab or to many — and the node invite's facade call through
 * `lmz.call`. Continuations come from {@link Resources.#ctn}, typed over {@link ResourcesHost} for
 * the reapers, so a host missing one, or a misnamed one, fails to compile rather than failing a
 * reap into a log line.
 */

import { env } from 'cloudflare:workers';
import { debug } from '@lumenize/debug';
import { addressOf, newContinuation, requireDominionHere, splitAddress } from '@lumenize/mesh';
import type { AnyContinuation, BroadcastTarget, Continuation, LmzApi } from '@lumenize/mesh';
// Type-only: the facade continuation and the client pushes are typed without pulling a second
// mesh entry, or the client, into this module's value graph.
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import type { NebulaClient } from './nebula-client';
import { getParserValidatorFacet } from '@lumenize/ts-runtime-parser-validator/runtime';
import type { ParserValidator } from '@lumenize/ts-runtime-parser-validator/runtime';
import type { InviteSummary, InviteeError, AuthClaims } from '@lumenize/mesh/auth';
import { toRecordedClaims, InvalidArgumentError, createQuotaExceededError, createTimeoutError } from '@lumenize/mesh/client';
import type { OrgNodes, OrgNodeValue, OrgTreeView, PermissionTier } from './org-ops';
import { ABOUT_ID, ABOUT_NODE_ID, ABOUT_TYPE, ANYONE, buildOrgTreeView, checkSlugUniqueness, getNodeAncestors, getNodeDescendants, isPermissionTier, nodeOf, resolveOwnPermission, ROOT_NODE_ID } from './org-ops';
import { OrgTree } from './org-tree';
import type { TreeChange } from './org-tree';
import { AS_LATEST_COLUMNS, END_OF_TIME, LATEST_ROW_SQL, metaOfRow, MOMENT_SHAPE, OLDEST_MOMENT_KEY, ORG_NODE_TYPE, SNAPSHOT_COLUMNS, Snapshots, snapshotOfRow } from './snapshots';
import { Subscriptions } from './subscriptions';
import type { QuerySubscriberRow } from './subscriptions';
import { compileIndex, compileQuery, compileWhere, QUERY_INDEX_PREFIX, resolveField } from './query';
import type { CompiledQuery, CompiledWhere, Filter } from './query';
import { canonicalQueryHash, LARGE_QUERY_BYTES, PUSH_BYTES, QUERY_PAGE_BYTES, storedFormOf, storedHashOf, SYNC_PAGE_BYTES, SYNC_PAGE_ROWS, SYNC_SUBSCRIPTIONS_MAX } from './query-hash';
import type { ReadCall } from './query-hash';
import type { CatchUpEntry, CatchUpPage, CatchUpRequest, CatchUpResourceEntry, PushMessage, QueryDescriptor, QueryPage, QueryPush, QueryReadResult, ResourceDeniedPush, SubscribeAnswer, SubscriberEntry, SyncPage, SyncPageFigures, SyncQueryEntry, SyncRequest, SyncResourceEntry } from './query-hash';
import { hasDominionOverHost } from './host-dominion';
import { diff, parse, stringify } from '@lumenize/structured-clone';
import type { JsonValue, MergePatch } from '@lumenize/structured-clone';
import type { OperationDescriptor, TransactionResult, Snapshot } from './snapshots';
import type { OntologyVersionRow } from './ontology-version';
import {
  InstallerRequiredError, NodeNotFoundError, NoOntologyInstalledError, OntologyHookError, OntologyStaleError,
  PermissionDeniedError, ResourceMovedOnError, SlugTakenError, StaleMidTransactionError, isOntologyStaleError,
} from './errors';
import { NewOntologyVersionContextTarget } from './new-ontology-version-context';
import type { NewOntologyVersionOutcome } from './new-ontology-version-context';
import { HOOK_BOUND_MS, HOOK_CPU_MS, HOOK_FACET_NAME, HOOK_HOST_SOURCE } from './ontology-hook';
import type { OntologyHookHost } from './ontology-hook';
import { QueryError } from './query/errors';
import { PLATFORM_FIELDS } from './platform-fields';
import { platformTypeEntry } from './platform-types';
import type { ClientTransactionOp } from './platform-types';

/**
 * Where a host's ontology comes from — the one ontology decision a host keeps (ADR-007's
 * composition, with acquisition outside the plane). The plane asks only when an op's pinned
 * version differs from what is installed, or nothing is installed.
 */
export interface OntologySource {
  /**
   * The source's current row, or `null` when it has asked and the row will arrive at
   * {@link Resources.onOntologyPulled}. The Galaxy's chat seed answers at once; a Star's source
   * asks its Galaxy, whose answer comes back by fire-back.
   */
  current(): OntologyVersionRow | null;
  /** The Worker Loader bundle id for a version — scoped by something globally unique, since the
   *  loader caches by id across the whole Worker (durable-objects.md § Dynamic Worker Loader). */
  bundleId(version: string): string;
  /**
   * The one principal {@link ResourcesRequests.installOntologyVersion} admits, as the `sub` of its
   * claims, or `undefined` when no caller may hand this host a row. A Star's is its Galaxy's system
   * principal. A function rather than a value, since the host's name is not stamped yet when
   * `onStart` builds the source on a first construction.
   */
  installer(): string | undefined;
}

/**
 * What `installOntologyVersion` resolves once the version installed: `'installed'` with the lists
 * of the run that installed it, or `'already-installed'` with the lists stored with the row.
 */
export interface InstallOntologyVersionAnswer extends NewOntologyVersionOutcome {
  outcome: 'installed' | 'already-installed';
  version: string;
}

/** The installed ontology an op validates against. `version` is stamped into snapshot metadata,
 *  so it is server-sourced, never client-supplied. */
export interface InstalledOntology {
  version: string;
  facet: ParserValidator;
  relationships: OntologyVersionRow['relationships'];
  /** Each field's kind, which a write's value check and a query's filter read. Absent on a row
   *  compiled before queries took a filter. */
  fields?: OntologyVersionRow['fields'];
}

/**
 * The most distinct live queries one type may have at one node. A write is tested against the live
 * queries at its node and at each node above it, so the bound keeps a write's cost to the cap at
 * each of those nodes, however many queries the type has elsewhere. Only a caller who reads the
 * node registers a query, so every query counted has a reader.
 */
export const MAX_LIVE_QUERIES_PER_TYPE = 200;

/**
 * A catch-up's find for one type: the ids and moments written after a moment, in write order, from
 * `idx_Snapshots_written` alone. A catch-up runs one per type and merges them by moment, since a
 * read of several types through `typeName IN` sorts every row since the moment before it returns
 * its first, and so cannot stop at a page's budget.
 */
export const WRITTEN_SINCE = `SELECT resourceId, validFrom FROM Snapshots INDEXED BY idx_Snapshots_written
  WHERE typeName = ? AND validFrom > ? ORDER BY validFrom`;

/**
 * A batch's read of what one type wrote in its span, after `since` and at or before `endMoment`,
 * in write order, from `idx_Snapshots_written` alone. A later page names `at`, the last write the
 * page before it read, and the read seeks past it: one bound below and one above, so a page
 * starts where the last one stopped rather than passing over every write the earlier pages read.
 * The batch merges the types by moment, then type, then resource, so a type before `at`'s has read
 * `at`'s moment, and a type after it has not.
 */
export function writtenInSpan(
  typeName: string, since: string, endMoment: string, at?: { moment: string; typeName: string; resourceId: string },
): { sql: string; params: string[] } {
  const [lower, bound]: [string, string[]] = !at ? ['validFrom > ?', [since]]
    : typeName < at.typeName ? ['validFrom > ?', [at.moment]]
    : typeName === at.typeName ? ['(validFrom, resourceId) > (?, ?)', [at.moment, at.resourceId]]
    : ['validFrom >= ?', [at.moment]];
  return {
    sql: `SELECT resourceId, validFrom FROM Snapshots INDEXED BY idx_Snapshots_written
      WHERE typeName = ? AND ${lower} AND validFrom <= ? ORDER BY validFrom, resourceId`,
    params: [typeName, ...bound, endMoment],
  };
}

/** A query's subtree clause: the row's node is one of the JSON array bound to it, one bound value
 *  however many nodes the subtree holds. */
const IN_SUBTREE = 'nodeId IN (SELECT value FROM json_each(?))';

/**
 * The name `INDEXED BY` takes for the table's own key, `(resourceId, validFrom)`. SQLite names a
 * `WITHOUT ROWID` table's key so, though `sqlite_master` lists no row by it.
 */
const PRIMARY_KEY = 'sqlite_autoindex_Snapshots_1';

/**
 * Whether a stored row is the row as it stood at a moment, its three `?` each that moment: written
 * by then, and still its resource's latest, or a version closed by then, or a tombstone whose next
 * snapshot was written by then. A row that fails it read differently then, as `latest` 1 or with
 * `validTo` at the end of time, so a later page of a read leaves it to the second pass.
 */
const STORED_AS_IT_STOOD = `(validFrom <= ? AND (latest = 1 OR (deleted = 0 AND validTo <= ?)
  OR (deleted = 1 AND EXISTS (SELECT 1 FROM Snapshots AS n
    WHERE n.resourceId = Snapshots.resourceId AND n.validFrom > Snapshots.validFrom AND n.validFrom <= ?))))`;

/** One value of a position in a read's order, as `json_extract` or a column gives it back. */
type PositionValue = string | number | null;

/** Where a read's page stopped: the values of its order's keys, then the resource id. */
interface Position { keys: PositionValue[]; id: string }

/** What a read's cursor holds. The host makes it, and checks all of it before using any. */
interface CursorState {
  /** The moment the read began. */
  moment: string;
  /** The index the read's pages go through, so a cursor made for another order is refused. */
  index: string;
  /** Where the last page stopped. */
  at: Position;
  /** The bytes of value the read has sent so far, for the large-read warning. */
  bytes: number;
}

/** How a query's pages are ordered. */
interface ReadPlan {
  /** The index the pages read through, named in `INDEXED BY`. */
  index: string;
  /** The SQL of each value ahead of the resource id in the read's order: the index's columns the
   *  filter does not hold to one value. Empty when it holds every one, so a write never moves a
   *  resource's place. */
  keys: string[];
  /** Whether the read orders by node, binding only the nodes from the cursor's on. */
  byNode: boolean;
}

/** Who a read is for, so a later page can ask whether they read a node that left the query's
 *  subtree: their `sub`, and their verdict over the host. */
interface Reader { sub: string; dominion: boolean }

/** A query as one call reads it: with the call's clause written into its filter, and compiled. */
interface Read { query: QueryDescriptor; compiled: CompiledQuery }

/** One page as the plane reads it: rows of {@link SNAPSHOT_COLUMNS}, each as it stood when the read began. */
interface PageRead {
  moment?: string;
  rows: Array<Record<string, SqlStorageValue>>;
  cursor?: string;
  /** The rows the page read, the second pass's included, carried or not. */
  scanned: number;
  /** The stored size of the rows it carries. */
  bytes: number;
  /** Present when the page stopped before its first row, so the read goes on from where it was. */
  stoppedBeforeStart?: true;
}

/** How a read's page is bounded, where a batch reads a query whole ({@link Resources.doSync}). */
interface ReadPageOptions {
  /** A first page begun at this moment rather than the host's latest: a batch's end moment. */
  began?: string;
  /** What the page may still carry, in stored bytes, and the rows it may still read. */
  bytes?: number;
  rows?: number;
  /** Whether the page takes its first row whatever it costs, as a read once does. */
  mustTake?: boolean;
  /** The tree at a moment, where a batch has already built it. */
  treeAt?: (moment: string) => OrgTreeView | undefined;
}

/**
 * SQL true for a row whose place in a read's order, `(keys…, resourceId)`, comes after `at`, as an
 * index orders it: NULL before every value. It is never NULL itself, so it can be negated.
 */
function placeAfter(keys: string[], at: Position): { sql: string; params: PositionValue[] } {
  const terms: string[] = [];
  const params: PositionValue[] = [];
  const equal: string[] = [];
  const equalParams: PositionValue[] = [];
  keys.forEach((key, i) => {
    const value = at.keys[i]!;
    const greater = value === null ? `(${key}) IS NOT NULL` : `IFNULL((${key}) > ?, 0)`;
    terms.push(`(${[...equal, greater].join(' AND ')})`);
    params.push(...equalParams, ...(value === null ? [] : [value]));
    equal.push(`(${key}) IS ?`);
    equalParams.push(value);
  });
  terms.push(`(${[...equal, 'resourceId > ?'].join(' AND ')})`);
  params.push(...equalParams, at.id);
  return { sql: `(${terms.join(' OR ')})`, params };
}

/**
 * Where a batch's next page starts, as its last page handed it back (`ResourcesRequests.sync`):
 * the part, then the place in that part's order, absent at the part's start. `page` is the next
 * page's index, for the log line. A whole read names its query by hash, since a later page names
 * only what the first one admitted, and the read's own cursor.
 */
type SyncCursor =
  | { page: number; part: 'byId'; after?: string }
  | { page: number; part: 'written'; at?: WrittenAt }
  | { page: number; part: 'moved'; after?: string }
  | { page: number; part: 'whole'; queryHash: string; read?: string };

/** A write's place in the written part's order: its moment, then its type, then its resource. */
interface WrittenAt { moment: string; typeName: string; resourceId: string }

/** The parts of a batch, in the order its pages read them. */
const SYNC_PARTS: ReadonlyArray<SyncCursor['part']> = ['byId', 'written', 'moved', 'whole'];

/** A query a batch names, once, and whether this batch reads it whole. */
interface SyncQuery { queryHash: string; query: QueryDescriptor; whole: boolean }

/** A query a page admitted: compiled, and read by the caller under today's grants. */
interface SyncLive extends SyncQuery { compiled: CompiledQuery; clause: CompiledWhere }

/**
 * What one page of a batch has read and carried. A page stops before its next unit once it has
 * read its rows, or where the next value would carry it past its bytes. The first stop waits for
 * the page's first unit, and the second for its first value, so each page goes on from where the
 * last one stopped.
 */
class SyncBudget {
  rowsRead = 0;
  bytes = 0;
  carried = 0;
  units = 0;
  part: SyncCursor['part'] | 'rows' = 'rows';
  readonly rowsByPart: Partial<Record<SyncCursor['part'] | 'rows', number>> = {};
  constructor(readonly limits: { bytes: number; rows: number }) {}
  read(n = 1): void {
    this.rowsRead += n;
    this.rowsByPart[this.part] = (this.rowsByPart[this.part] ?? 0) + n;
  }
  full(): boolean { return this.units > 0 && this.rowsRead >= this.limits.rows; }
  fits(size: number): boolean { return this.carried === 0 || this.bytes + size <= this.limits.bytes; }
  carry(size: number, values = 1): void { this.bytes += size; this.carried += values; }
}

/** A batch's cursor as this host made it, or the refusal of one it did not make. */
function parseSyncCursor(text: unknown): SyncCursor {
  const refuse = (): never => {
    throw new InvalidArgumentError('A batch\'s later call hands back the cursor its last page answered, unchanged');
  };
  let c: Record<string, unknown> | undefined;
  try { c = typeof text === 'string' ? JSON.parse(text) : undefined; } catch { c = undefined; }
  if (typeof c !== 'object' || c === null || !Number.isInteger(c.page) || (c.page as number) < 1) return refuse();
  const page = c.page as number;
  const id = (v: unknown): v is string => typeof v === 'string' && v !== '';
  if (c.part === 'byId' || c.part === 'moved') {
    if (c.after !== undefined && !id(c.after)) refuse();
    return { page, part: c.part, after: c.after as string | undefined };
  }
  if (c.part === 'written') {
    const at = c.at as Record<string, unknown> | undefined;
    if (at !== undefined && !(typeof at === 'object' && at !== null && typeof at.moment === 'string'
      && MOMENT_SHAPE.test(at.moment) && id(at.typeName) && id(at.resourceId))) refuse();
    return { page, part: 'written', at: at as unknown as WrittenAt | undefined };
  }
  if (c.part === 'whole' && id(c.queryHash) && (c.read === undefined || typeof c.read === 'string')) {
    return { page, part: 'whole', queryHash: c.queryHash, read: c.read as string | undefined };
  }
  return refuse();
}

/**
 * The bytes a page carries for one resource's value: a patch's text, or the stored value of `row`,
 * the row a snapshot was read from, as a whole read counts it.
 */
function sizeOfEntry(entry: SyncResourceEntry, row: Record<string, SqlStorageValue> | undefined): number {
  if ('patch' in entry) return stringify(entry.patch).length;
  if ('snapshot' in entry) return row ? String(row.value ?? '').length : 4;
  return 0;
}

/** What a batch's log line calls one subscription's answer. */
function syncAnswerOf(entry: object | undefined, whole: boolean): 'patched' | 'readWhole' | 'denied' | 'refused' {
  if (entry && 'deniedNodes' in entry) return 'denied';
  if (entry && 'refused' in entry) return 'refused';
  return whole ? 'readWhole' : 'patched';
}

/** One grant an invite gives: the node, and the permission there. */
export interface NodeInviteGrant { nodeId: string; permission: PermissionTier }

/** One requested node invitee: the address, and every grant the invite gives them. */
export interface NodeInvitee { email: string; grants: NodeInviteGrant[] }

/** {@link Resources.invite}'s synchronous ack — SUBMISSION outcomes only (a true delivery
 *  failure is out-of-band and arrives hours later, when no tab is listening); everything downstream
 *  lands in `_InviteStatus` rows the members panel query-subscribes. */
export interface NodeInviteAck { accepted: number; errors: InviteeError[] }

/** How one node invite ended, once the facade answered: the addresses whose membership and every
 *  grant now exist, and those something failed for, each with why. An invite can span nodes, so
 *  the outcome names none. */
export interface NodeInviteOutcome { sent: string[]; failed: InviteeError[] }

/**
 * The request-leg surface — the whole of what a host's `@mesh() get resources` hands the wire.
 * Each member derives what its caller may not state and applies the version rule before the op.
 * Built from closures over the plane, so no member and no property leads back to it: a
 * TypeScript `private` field would be walked like any other property.
 *
 * Every member that names a type or a stored id takes an ontology version, the org tree's gate
 * included, and one rule decides whether it runs (ADR-024). A call that carries a version runs
 * only if it equals this host's own, whatever types it names, and is answered
 * `OntologyStaleError` otherwise. A call that carries none runs only if everything it names is a
 * platform type, one whose name starts with `_`, and is refused with `InvalidArgumentError`
 * otherwise: a page sends none to a mesh node other than its own, where it holds no version that
 * node could compare. A `create` and a query are judged by the type they name, and anything else
 * by the type stored under its id, so naming `_OrgNode` for another type's id passes nothing.
 *
 * Each member reports that refusal where it reports a stale version, except `transaction`,
 * which returns a stale version as a value and throws this refusal, as it throws its refusal
 * of a platform type's op: both are a bad argument. Every `unsubscribe` takes
 * no version and names nothing to judge, so a stale page can still let go of its rows.
 */
export interface ResourcesRequests {
  /** Returns a stale version's `OntologyStaleError` as a VALUE, as it always has. */
  transaction(ontologyVersion: string | undefined, ops: Record<string, OperationDescriptor>): Promise<TransactionResult | OntologyStaleError> | OntologyStaleError;
  /** Throws a stale version's `OntologyStaleError`. */
  read(ontologyVersion: string | undefined, resourceId: string): Snapshot | null;
  /**
   * A page of the current resources a query names, read once: no subscriber row and no live
   * query. Pass the cursor the last page carried, unchanged, for the next. Throws a stale
   * version's `OntologyStaleError`, the refusal a subscription would push for the query, and a
   * refusal of a cursor this host did not make or can no longer continue. A caller who cannot
   * read the query's node is answered the node in `deniedNodes`.
   */
  queryCurrent(ontologyVersion: string | undefined, query: QueryDescriptor, cursor?: string): QueryPage;
  /** {@link queryCurrent}'s page of each resource's latest snapshot, a tombstone or not. */
  queryLatest(ontologyVersion: string | undefined, query: QueryDescriptor, cursor?: string): QueryPage;
  /** {@link queryCurrent}'s page of the deleted resources, each as its tombstone. */
  queryDeleted(ontologyVersion: string | undefined, query: QueryDescriptor, cursor?: string): QueryPage;
  /**
   * {@link queryCurrent}'s page of every snapshot the query's filter matches: the history of the
   * type's resources under the node, as the filter adds no clause.
   */
  querySnapshots(ontologyVersion: string | undefined, query: QueryDescriptor, cursor?: string): QueryPage;
  /**
   * Subscribe to one resource, answered with its snapshot, or `null` for an id nothing holds yet,
   * whose create is then pushed, beside the host's latest moment. A caller who cannot read it is
   * answered the node in `deniedNodes`, and no subscription is kept. Throws a stale version's
   * `OntologyStaleError`, and the refusal of a resource of another type.
   */
  subscribe(ontologyVersion: string | undefined, resourceType: string, resourceId: string): SubscribeAnswer;
  unsubscribe(resourceType: string, resourceId: string): void;
  /**
   * Subscribe to the current resources a query names, answered with the first page of its result,
   * as {@link queryCurrent} answers, written in the same turn as the subscription row, so every
   * commit after the page's moment is pushed. A caller who cannot read the query's node is
   * answered the node in `deniedNodes` and holds no row. Throws a stale version's
   * `OntologyStaleError` and a refused query's error. `unsubscribeQuery` ends it.
   */
  subscribeCurrent(ontologyVersion: string | undefined, query: QueryDescriptor): QueryPage;
  /** {@link subscribeCurrent} of each resource's latest snapshot, a tombstone or not. */
  subscribeLatest(ontologyVersion: string | undefined, query: QueryDescriptor): QueryPage;
  /** {@link subscribeCurrent} of the deleted resources, each as its tombstone. */
  subscribeDeleted(ontologyVersion: string | undefined, query: QueryDescriptor): QueryPage;
  /**
   * Catch up the caller's queries from the moments it holds, a page at a time: each query's patch
   * to the page's moment, its node in `deniedNodes` for a caller who no longer reads it, `readWhole`
   * for a moment the host cannot answer from, or the error a subscribe would throw for it. Each
   * request writes a query's subscription row where it is absent, or where the caller's claims
   * differ from the row's, under the checks a subscribe makes, so a row reaped between two pages
   * comes back. The last page also answers each resource named by id, as of its moment, and
   * writes its row the same way unless the request marks it to be read once. With no version, a
   * request naming an app's type, by its query or by the resource's current type, is refused in
   * its own answer. Throws a stale version's `OntologyStaleError`.
   */
  catchUp(ontologyVersion: string | undefined, requests: CatchUpRequest[]): CatchUpPage;
  /**
   * One page of a batch: what the tab needs to hold every subscription it names at this host as of
   * one end moment, the host's latest when the first page was read. The first call names the tab's
   * moment, if it holds one, and its whole list, and writes and removes the tab's rows to match.
   * A later call names the end moment, the subscriptions the first page admitted, and the cursor
   * the last page answered. With no version, a subscription naming an app's type is refused in its
   * own entry. Throws a stale version's `OntologyStaleError`, and `InvalidArgumentError` for a call
   * the host cannot answer.
   */
  sync(ontologyVersion: string | undefined, request: SyncRequest): SyncPage;
  unsubscribeQuery(queryHash: string): void;
  /**
   * Who holds {@link subscribeCurrent} of `query`. Pushes a stale version's `OntologyStaleError`
   * on the roster channel.
   */
  subscribeCurrentSubscribers(ontologyVersion: string | undefined, query: QueryDescriptor): void;
  unsubscribeCurrentSubscribers(queryHash: string): void;
  /** Throws a stale version's `OntologyStaleError`. */
  invite(ontologyVersion: string | undefined, invitees: NodeInvitee[]): Promise<NodeInviteAck>;
  /**
   * The org tree, whose own methods check each op, so the chain reads
   * `resources.orgTree(version).setPermission(…)`. A tree method names only `_OrgNode`, so a call
   * with no version runs. Throws a stale version's `OntologyStaleError`.
   */
  orgTree(ontologyVersion?: string): OrgTree;
  /**
   * Erase a `.dev` Star's test data, for a caller holding dominion over it: every Resource, node,
   * grant and subscription, and the installed ontology. It throws on any other host, and before
   * it changes anything. Memberships live in the Registry and survive it. The app's source is the
   * Galaxy's, so a wipe
   * destroys throwaway test data and never code; a breaking ontology edit is what it is for,
   * since stored snapshots are not migrated on `.dev`.
   */
  resetDevData(): void;
  /**
   * Install `row` now, for the one caller the source's `installer()` names, and answer what the
   * install did. A row for the version a run is already going for waits for that run. A row with
   * an `indexBundle` runs the app's `onNewOntologyVersion` first. Rejects with
   * `InstallerRequiredError` for any other caller, a call carrying no claims included, before the
   * row is read. Rejects with `OntologyHookError` when the hook threw or outlasted its bound, and
   * with `OntologyStaleError` naming the version that replaced the run.
   */
  installOntologyVersion(row: OntologyVersionRow): Promise<InstallOntologyVersionAnswer>;
}

/** The DAG permission vocabulary, as a runtime gate — mesh args are compile-time typed but
 *  runtime-unchecked, and `invite`'s eventual caller is Studio-GENERATED app code (ADR-001: the
 *  mesh method is the validation boundary). */

/** Structural email gate — non-empty local part, `@`, non-empty domain (the same hand-rolled shape
 *  the Registry re-checks; a failure here is a per-invitee error, never a whole-batch one). */
function isValidInviteEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const at = email.indexOf('@');
  return at > 0 && at < email.length - 1;
}

/** Whether `typeName` names a platform type, which every ontology compiles in. A call that carries no
 *  version may name any of them, and `#refusePlatformTypes` decides which a Client may write. */
function isPlatformType(typeName: string): boolean {
  return typeName.startsWith('_');
}

/** Whether a Client's op carries an ontology version: a non-empty string, and nothing else. */
function hasVersion(pinned: unknown): pinned is string {
  return typeof pinned === 'string' && pinned !== '';
}

/** The install history, with the installed version LAST, and one row per installed version. */
const INDEX_KEY = 'ontology:_index';

/** What the run that installed the current version came to, recorded in the same write as its row:
 *  an {@link InstallRecord}. */
const INSTALL_KEY = 'ontology:_install';

/** What an install's run came to, kept with the row it recorded. A row with no hook records empty
 *  lists. */
interface InstallRecord extends NewOntologyVersionOutcome {
  version: string;
}

/**
 * A new version's hook run, held only in memory: an eviction drops it unrecorded, and the next op
 * at that version runs the hook again from the beginning.
 */
interface HookRun {
  row: OntologyVersionRow;
  /** Drawn when the run starts, so its Worker Loader bundle id is its own. */
  runId: string;
  context: NewOntologyVersionContextTarget;
  /** Each Client the plane answered `checking` at this version during the run, told once it records. */
  checking: Set<string>;
  /** The version that replaced the run, `''` for a wipe, once one has. */
  replacedBy?: string;
  /** Resolves with the run's lists once its row records. Rejects with the hook's error, or with
   *  `OntologyStaleError` naming what replaced it. */
  done: Promise<NewOntologyVersionOutcome>;
}

/**
 * How long a host waits on an ask whose answer has not arrived before it asks again. A Star's
 * Galaxy answers in tens of milliseconds, more when it starts cold, and a Client's retries span
 * under two seconds, so an answer this late is taken as lost.
 */
const ASK_BOUND_MS = 10_000;

/** How many live rows a version change on the `.dev` Star checks against the new validator. The
 *  count is a diagnostic, so past this it reports the cap rather than walking everything. */
const FAILING_ROW_CAP = 1_000;
const rowKey = (version: string) => `ontology:${version}`;

/**
 * Every table and storage key the plane's parts own, which a wipe drops before rebuilding them:
 * `Snapshots`, which holds the org tree's nodes with every other resource, and `Subscriptions`
 * with each live query's last push moment. The ontology keys go by their `ontology:` prefix. Anything a host keeps outside the
 * plane — the Star's `config` — survives, and so does mesh's identity, which is why the same call
 * can send straight after a wipe. One plane key survives too, `resources:latestMoment`, and must:
 * moments can run ahead of the clock, so only the stored key keeps a moment minted after a wipe
 * later than every moment a client saw before it. `resources:oldestMoment` goes, so a read that
 * began before the wipe is refused rather than finishing on what came after. A list and
 * not a derivation, so `plane-wipe.test.ts` reads every table from `sqlite_master` after a wipe and
 * matches the set exactly: a table a part adds reds it until someone decides whether it goes here.
 */
const PLANE_TABLES = ['Subscriptions', 'QueryMoments', 'Snapshots'] as const;
const PLANE_KEYS = [OLDEST_MOMENT_KEY] as const;

/** What one tab is sent for one commit or grant change, before its message is built. */
interface TabMessage {
  pushes: Record<string, QueryPush>;
  resources: Record<string, Snapshot | ResourceDeniedPush>;
}

/** How one written resource changed a query's result. */
export type Change =
  | { resourceId: string; kind: 'entered'; after: Record<string, SqlStorageValue> }
  | { resourceId: string; kind: 'changed'; before: Record<string, SqlStorageValue>; after: Record<string, SqlStorageValue> }
  | { resourceId: string; kind: 'left' };

/** A live query a commit touched: its subscribers, and how its result changed. */
interface TouchedQuery {
  queryHash: string;
  query: QueryDescriptor;
  rows: QuerySubscriberRow[];
  changes: Change[] | null;
}

/** What an index covers, as its `CREATE INDEX` says it: the text from its table on, which `sqlite_master` keeps as written. */
function indexBody(createSql: string): string {
  return createSql.slice(createSql.indexOf(' ON Snapshots('));
}

function tabOf(tabs: Map<string, TabMessage>, address: string): TabMessage {
  let tab = tabs.get(address);
  if (!tab) tabs.set(address, tab = { pushes: {}, resources: {} });
  return tab;
}

/** A stored row's snapshot in the encoding `diff` compares: the value as stored, and its meta. */
function encodingOf(row: Record<string, SqlStorageValue>): JsonValue {
  return { value: JSON.parse(row.value as string), meta: metaOfRow(row) } as unknown as JsonValue;
}

/** A resource's change from `before` to `after` as merge patches over `before`'s encoding, or `undefined` where `diff` cannot express it as patches. */
function patchesBetween(before: Record<string, SqlStorageValue>, after: Record<string, SqlStorageValue>): MergePatch[] | undefined {
  const step = diff(encodingOf(before), encodingOf(after));
  return step.kind === 'patches' ? step.patches : undefined;
}

/** {@link storedHashOf}, or `''` for a query it refuses: for a log line, or a refusal's key. */
function hashOrEmpty(call: ReadCall, query: QueryDescriptor): string {
  try { return storedHashOf(call, query); } catch { return ''; }
}

/** Whether a catch-up's request names a resource by id, rather than a query. */
function isResourceRequest(request: CatchUpRequest): request is Extract<CatchUpRequest, { resourceId: string }> {
  return typeof request === 'object' && request !== null && 'resourceId' in request;
}

/** A message's query entries with each patch dropped to its moment, which tells a tab to catch up. */
function momentsOnly(pushes: Record<string, QueryPush>): Record<string, QueryPush> {
  return Object.fromEntries(Object.entries(pushes).map(([hash, entry]) =>
    [hash, 'patch' in entry ? { previousMoment: entry.previousMoment } : entry]));
}

/**
 * The response-leg surface — the whole of what a host's `get resourcesResults` hands the answers
 * the plane asked for: the reapers a failed update names, the node invite's facade answer, and a
 * Star's ontology pull. Each arrives at the host's fire-back door, where the member-level check is
 * off, or runs locally when a target refuses at admission. Neither path checks for `@mesh()`, so
 * the gate has none. `@mesh()` would open every member to any caller
 * with passage, and `onOntologyPulled` is the one that matters: it checks no permission and installs
 * whatever row it is handed, so a caller could load a validator of their own on any Star it has
 * passage into, and an `onNewOntologyVersion` hook the Star runs as its system principal. (`onInviteResult` is not the reason: a forged call runs under the
 * forger's own claims, and `setPermission` re-checks `admin` at the node.) Built from closures over
 * the plane, like {@link ResourcesRequests}.
 */
export interface ResourcesResults {
  /** The node invite's facade answer: writes the grants, keyed here by address, then flips each
   *  `_InviteStatus` row. */
  onInviteResult(grants: Record<string, NodeInviteGrant[]>, result?: unknown): Promise<void>;
  /** A source's answer — a Star's `getCurrentOntology()` fire-back. Installs a row it has not. */
  onOntologyPulled(result?: unknown): void;
  /** The one reaper, for a push, the tree's and a roster's: when the tab's host node reports it
   *  gone, every row of its address is removed, of every kind, and the tab's connection is closed
   *  where any was. The tab is `callContext.callee`, the fire-back's last hop, which that host node
   *  writes. It restores everything it holds on its next connection, which writes each removed row
   *  again (`Resources.removeAddress`). */
  onPushResult(result?: unknown): void;
  /** A send no subscriber row stands behind — a close of a tab's connection, a stream chunk, a
   *  refused subscribe's Error. Nothing is reaped, so a failed delivery is logged. */
  onPushUndelivered(what: string, result?: unknown): void;
}

/**
 * What every host composing the plane implements: the one getter the plane's continuations are
 * addressed through, so the plane builds them over this type and a misnamed result does not
 * compile. The getter carries no `@mesh()` — see {@link ResourcesResults} for why.
 */
export interface ResourcesHost {
  readonly resourcesResults: ResourcesResults;
}

export class Resources {
  #ctx: DurableObjectState;
  #lmz: () => LmzApi;
  #source: OntologySource;
  #onCommitted?: (mutations: Map<string, Snapshot>) => void;
  #onInviteOutcome: ((outcome: NodeInviteOutcome) => void | Promise<void>) | undefined;
  /** Smaller figures for a batch's pages, which only a test's host passes ({@link doSync}). */
  #syncPage: (() => SyncPageFigures | undefined) | undefined;
  #orgTree!: OrgTree;
  #snapshots!: Snapshots;
  #subscriptions!: Subscriptions;
  // Caches over the installed row (loss acceptable — rebuilt from storage on the next read).
  #row: OntologyVersionRow | null = null;
  #facet: ParserValidator | null = null;
  // Bumped by every wipe and every install. A transaction takes it when it starts and refuses to
  // commit if it changed, so one paused at validation's `await` across either writes nothing into
  // the rebuilt tables or under the new version. In memory by design: a paused transaction and the
  // wipe or install share one isolate.
  #generation = 0;
  // The run of a new version's hook, while one is in flight. In memory by design: an eviction drops
  // the version unrecorded, which the next op at it asks for again.
  #newOntologyVersion: HookRun | undefined;
  // When this host last asked its source what is current and was told the answer would come
  // later (ISO 8601). While it is set and younger than ASK_BOUND_MS, an op that mismatches waits on
  // that ask instead of asking again. Every answer clears it. In memory by design: an eviction
  // mid-ask costs one extra ask.
  #askedAt: string | undefined;

  /** The request-leg surface — see {@link ResourcesRequests}. A host's `@mesh() get resources`
   *  returns it; the host never returns the plane. */
  readonly requests: ResourcesRequests;

  /** The response-leg surface — see {@link ResourcesResults}. A host's undecorated
   *  `get resourcesResults` returns it. */
  readonly results: ResourcesResults;

  /**
   * @param lmz - The host's `lmz`, as a **thunk**. The plane sends every subscription update
   *   through it and derives its call context and host name from it.
   * @param source - Where this host's ontology comes from; the plane asks it only on a mismatch.
   * @param onCommitted - The host's post-commit hook, fired once per successful transaction, and
   *   once per write of an org tree node, AFTER the updates it causes, with the committed snapshots. It runs the other way from
   *   everything else here — the plane telling the host — and fires on every commit path
   *   (client transactions and server-internal ensures alike); the host's own predicate decides
   *   what reacts. The Galaxy's codegen trigger hangs here.
   * @param options - `onInviteOutcome`: told how each node invite ended, once the facade has
   *   answered, so a host with somewhere to say so can tell the people it concerns. It runs under
   *   the inviter's claims, on the response leg, and its throw is logged and goes no further.
   *   `syncPage`: smaller figures for a batch's pages than {@link SYNC_PAGE_BYTES} and
   *   {@link SYNC_PAGE_ROWS}, read at each page, so a test can end a page without writing 4 MB.
   *   No running system passes it.
   */
  constructor(
    ctx: DurableObjectState,
    lmz: () => LmzApi,
    source: OntologySource,
    onCommitted?: (mutations: Map<string, Snapshot>) => void,
    options: {
      onInviteOutcome?: (outcome: NodeInviteOutcome) => void | Promise<void>;
      syncPage?: () => SyncPageFigures | undefined;
    } = {},
  ) {
    this.#ctx = ctx;
    this.#lmz = lmz;
    this.#source = source;
    this.#onCommitted = onCommitted;
    this.#onInviteOutcome = options.onInviteOutcome;
    this.#syncPage = options.syncPage;
    this.#build();
    this.requests = this.#buildRequests();
    this.results = this.#buildResults();
  }

  /**
   * The host's name, the scope `hasDominionOverHost` confines the admin bypass to. A host's first
   * construction runs `onStart` before any call has stamped a name, so until one is stamped this
   * reads the name the Durable Object was addressed by, which is the name a stamp would write.
   * Without it a host acting as its own system principal in `onStart` would hold no dominion.
   */
  #hostName(): string | undefined {
    return this.#lmz().instanceName ?? this.#ctx.id.name;
  }

  /**
   * Construct the parts — at construction, and again after a wipe drops their tables. The parts
   * get narrow thunks, never the handle: `orgTree` is handed to the wire behind the host's gate,
   * so whatever an `OrgTree` holds is reachable from it. Thunks, never captured values — this runs
   * inside the host's `onStart()`, where `lmz.instanceName` is not yet stamped. The host name is
   * the scope the `access.scopeAdmin` bypass is confined to, at every confinement point
   * (`OrgTree.requirePermission`, the subscribe-time writers and the one-time query read, each
   * through `hasDominionOverHost`), and each fails closed on an absent one.
   */
  #build(): void {
    const getCallContext = () => this.#lmz().callContext;
    const getHostName = () => this.#hostName();
    // Fires only AFTER construction — on a real tree mutation — so the registry, assigned below,
    // exists by then. A node's write goes to the tabs holding the tree's query, and a grant changed
    // sends each subscriber who no longer reads its query's node the denial at once. A grant given
    // re-runs nothing: a client holding the tree subscribes again to what it was denied.
    // The tree's nodes are stored in `Snapshots`, so it is built first and reaches the tree
    // through a thunk; the tree holds its storage as closures, since the wire holds the tree.
    this.#snapshots = new Snapshots(this.#ctx, getCallContext, () => this.#orgTree, () => this.#installedVersion());
    this.#orgTree = new OrgTree(getCallContext, (change) => {
      // A node's write is a commit like any other. Its snapshot goes to whatever subscribes to
      // it, the writer's tab included, which made the change through the tree and holds no copy;
      // and a change to the tree's shape moves results through the lists over it, in that message.
      const written = this.#snapshots.latestSnapshot(change.nodeId);
      const mutations = written ? new Map([[change.nodeId, written]]) : undefined;
      if (mutations) this.#fanOut(mutations, change.moved ? change.nodeId : undefined);
      if (change.grant !== undefined) this.#recheckGrant({ nodeId: change.nodeId, sub: change.grant });
      // The host hears of it too: a Galaxy brings back one of its own nodes that someone deleted.
      if (mutations) this.#onCommitted?.(mutations);
    }, getHostName, {
      current: () => this.#snapshots.currentNodes() as Array<{ nodeId: string; value: OrgNodeValue }>,
      currentSnapshots: () => this.#snapshots.currentNodeSnapshots(),
      snapshotOf: (nodeId) => this.#snapshots.currentNodeSnapshot(nodeId),
      latest: (resourceId) => this.#snapshots.latestRow(resourceId),
      write: (nodeId, value, deleted) => this.#snapshots.writeNode(nodeId, value, deleted),
    });
    this.#subscriptions = new Subscriptions(this.#ctx, getCallContext, this.#snapshots, getHostName);
    this.#ensureRoot();
    this.#ensureAbout();
  }

  /**
   * Write the root's first snapshot, which every tree has and nothing can delete, the first time
   * the plane builds a host's tree and again at the rebuild after a wipe. Creating a tree is
   * bookkeeping no one person asked for (ADR-025), so it is recorded as the host's own system
   * principal: the rebuild after a wipe runs inside the resetter's request, and would otherwise
   * record the resetter. Every other node but `about`, which `#ensureAbout` writes beside it, is
   * created through `ensureNode`, by a caller the tree admits. A later construction finds the root
   * and writes nothing. No tab is told: nothing can subscribe before the plane is built.
   */
  #ensureRoot(): void {
    if (this.#snapshots.latestRow(ROOT_NODE_ID)) return;
    try {
      this.#lmz().asSystemPrincipal(() => {
        this.#snapshots.writeNode(ROOT_NODE_ID, { slug: 'root', label: 'Root', parents: [], grants: {} } satisfies OrgNodeValue, false);
      });
    } catch (error) {
      // A host whose name spells no scope has no system principal, so it holds no tree: every tree
      // call then finds no root. Nothing may escape, since a throw here fails every call to the host.
      debug('nebula.Resources.tree').error('the root could not be written', { instanceName: this.#hostName(), error });
    }
  }

  /**
   * Write the `about` node beneath the root, which grants `anyone` `read`, and the empty `_About`
   * on it, wherever the plane builds a tree: at each construction and at the rebuild after a wipe,
   * as it writes the root. So every tree holds an account's or app's name at fixed ids, which a
   * page reads with no lookup. Both are bookkeeping no one person asked for (ADR-025), so they are
   * recorded as the host's own system principal, and a person's `update` fills the name later.
   *
   * A node of this id that never existed is created. One an admin deleted is written back with
   * the grants and the place its tombstone holds. One that stands is left as it is, an admin's
   * rename and grants included. A child of the node's parent that already holds its slug, an app's
   * own node, keeps it: the plane logs that at `warn`, since the app's owner chose it and it is no
   * fault to raise as a Workers Issue, and goes on without the node. The empty `_About` is written
   * whenever the node stands and no resource has its id. No tab is told. After a wipe none can be
   * subscribed yet. A node brought back from its tombstone at an ordinary construction leaves an
   * open tab holding a tree without it until the tab loads again, which arises only after an admin
   * deleted the node, and no page offers that. Nothing may escape, since a throw here fails every
   * call to the host.
   */
  #ensureAbout(): void {
    try {
      const latest = this.#snapshots.latestRow(ABOUT_NODE_ID);
      if (!latest || latest.deleted) {
        const node: OrgNodeValue = latest
          ? latest.value as OrgNodeValue
          : { slug: 'about', label: 'About', parents: [ROOT_NODE_ID], grants: { [ANYONE]: 'read' } };
        const nodes: OrgNodes = {};
        for (const { nodeId, value } of this.#snapshots.currentNodes()) nodes[nodeId] = { value: value as OrgNodeValue };
        const view = buildOrgTreeView(nodes);
        for (const parentId of node.parents) {
          if (nodeOf(view, parentId)) checkSlugUniqueness(view, parentId, node.slug, ABOUT_NODE_ID);
        }
        this.#lmz().asSystemPrincipal(() => { this.#snapshots.writeNode(ABOUT_NODE_ID, node, false); });
      }
      if (!this.#snapshots.latestRow(ABOUT_ID)) {
        this.#lmz().asSystemPrincipal(() => { this.#snapshots.createPlatformResource(ABOUT_ID, ABOUT_NODE_ID, ABOUT_TYPE, {}); });
      }
    } catch (error) {
      if (error instanceof SlugTakenError) {
        debug('nebula.Resources.tree').warn('the about node was not written: another node holds its slug', { instanceName: this.#hostName(), error });
        return;
      }
      debug('nebula.Resources.tree').error('the about node could not be written', { instanceName: this.#hostName(), error });
    }
  }

  /**
   * A continuation typed over `T` — the shape of `profile.ts`'s `ctn()`, since the plane has no
   * `this.ctn()`. Typed over {@link ResourcesHost}, a misnamed reaper fails to compile; the
   * untyped `newContinuation()` would compile it and fail the reap into a log line.
   */
  #ctn<T>(): Continuation<T> {
    return newContinuation() as Continuation<T>;
  }

  /**
   * Every subscription update leaves here: one `lmz.broadcast`, to one tab or to many. `onResult`
   * hears each failed delivery: a reaper that drops a target its host node reports gone, or, for a
   * push no subscriber row stands behind, `onPushUndelivered`, which logs it.
   */
  #send<T>(targets: BroadcastTarget[], remote: Continuation<T>, onResult: AnyContinuation): void {
    if (targets.length === 0) return;
    this.#lmz().broadcast(targets, remote, { onResult });
  }

  // ─── The request-leg surface ─────────────────────────────────────────

  /**
   * The caller's own address, derived from `callChain[0]`, which the client's server-side half
   * builds from its socket's verified attachment — `STAR/acme.crm.tenant1/alice.9f2c41aa` — so no
   * member takes it as an argument. Refuses a chain that no client originated: the address names a
   * client's rows, and nothing else has any.
   */
  #caller(): string {
    const origin = this.#lmz().callContext.callChain[0];
    if (origin?.type !== 'LumenizeClient' || !origin.instanceName) {
      // Plain: every caller the Gateway admits is a Client, so a chain from elsewhere is a bug.
      throw new Error('Resources requests need a client origin: callChain[0] must be a LumenizeClient');
    }
    return addressOf(origin);
  }

  /**
   * One line per Client subscribe that reaches the host, refused or not, so a reader of the logs can
   * count how often a subscribe was sent and place it against the `installed` line.
   */
  #subscribeArrived(kind: 'resource' | 'query' | 'roster', topic: string, clientAddress: string, stale: Error | null): void {
    debug('nebula.Resources.subscribe').debug('arrived', {
      instanceName: this.#lmz().instanceName, kind, topic, clientAddress, stale: stale !== null,
    });
  }

  /**
   * One line per batch page that reaches the host, refused or not, naming each resource it names
   * by id, as a catch-up's line does, and how many queries it names.
   */
  #syncArrived(request: unknown, clientAddress: string, stale: Error | null): void {
    const named = Array.isArray((request as SyncRequest | null)?.subscriptions) ? (request as SyncRequest).subscriptions : [];
    debug('nebula.Resources.sync').debug('arrived', {
      instanceName: this.#lmz().instanceName,
      resources: named.flatMap((s) => (typeof s === 'object' && s !== null && 'resourceId' in s ? [s.resourceId] : [])),
      queries: named.filter((s) => typeof s === 'object' && s !== null && 'query' in s).length,
      page: typeof (request as SyncRequest | null)?.cursor === 'string' ? 'later' : 'first',
      clientAddress, stale: stale !== null,
    });
  }

  /**
   * One line per Client catch-up that reaches the host, refused or not, naming each resource by id
   * it names. A restore sends a catch-up where it once sent a subscribe for each, so this is how a
   * reader of the logs counts what a restore sent.
   */
  #catchUpArrived(requests: unknown, clientAddress: string, stale: Error | null): void {
    const resources = Array.isArray(requests) ? requests.filter(isResourceRequest).map((request) => request.resourceId) : [];
    debug('nebula.Resources.catchUp').debug('arrived', {
      instanceName: this.#lmz().instanceName, resources, clientAddress, stale: stale !== null,
    });
  }

  /**
   * Build {@link Resources.requests}: one closure per member, each over the plane's private
   * methods, so the object's only properties are its members.
   */
  #buildRequests(): ResourcesRequests {
    const tree = () => this.#orgTree;
    const tab = (address: string) => [splitAddress(address)];
    // A read once and a subscription are each judged by the type their query names.
    const readOnce = (ontologyVersion: string | undefined, query: QueryDescriptor, read: () => QueryPage) => {
      const stale = this.#gateClientOp(ontologyVersion, () => [query?.typeName]);
      if (stale) throw stale;
      return read();
    };
    const subscribeTo = (call: ReadCall, ontologyVersion: string | undefined, query: QueryDescriptor, subscribe: (address: string) => QueryPage) => {
      const address = this.#caller();
      const stale = this.#gateClientOp(ontologyVersion, () => [query?.typeName]);
      this.#subscribeArrived('query', hashOrEmpty(call, query), address, stale);
      if (stale) throw stale;
      return subscribe(address);
    };
    return {
      transaction: (ontologyVersion, ops) => {
        const clientAddress = this.#caller();
        const refusal = this.#gateClientOp(ontologyVersion, () => this.#typesNamedBy(ops));
        // A stale version is answered as a value, as it always has been; a bad argument throws,
        // as the platform-type refusal below does.
        if (isOntologyStaleError(refusal)) return refusal;
        if (refusal) throw refusal;
        this.#refusePlatformTypes(ops);
        return this.#transaction(ontologyVersion ?? '', ops, clientAddress);
      },
      read: (ontologyVersion, resourceId) => {
        const stale = this.#gateClientOp(ontologyVersion, () => [this.#snapshots.currentTypeName(resourceId)]);
        if (stale) throw stale;
        return this.doRead(resourceId);
      },
      queryCurrent: (ontologyVersion, query, cursor) => readOnce(ontologyVersion, query, () => this.doQueryCurrent(query, cursor)),
      queryLatest: (ontologyVersion, query, cursor) => readOnce(ontologyVersion, query, () => this.doQueryLatest(query, cursor)),
      queryDeleted: (ontologyVersion, query, cursor) => readOnce(ontologyVersion, query, () => this.doQueryDeleted(query, cursor)),
      querySnapshots: (ontologyVersion, query, cursor) => readOnce(ontologyVersion, query, () => this.doQuerySnapshots(query, cursor)),
      subscribe: (ontologyVersion, resourceType, resourceId) => {
        const address = this.#caller();
        const stale = this.#gateClientOp(ontologyVersion, () => [this.#snapshots.currentTypeName(resourceId)]);
        this.#subscribeArrived('resource', resourceId, address, stale);
        if (stale) throw stale;
        return this.doSubscribe(resourceType, resourceId, address);
      },
      unsubscribe: (resourceType, resourceId) => {
        void resourceType; // resource rows key on the id; the type lives on the snapshot
        this.removeSubscriber(resourceId, this.#caller());
      },
      subscribeCurrent: (ontologyVersion, query) =>
        subscribeTo('current', ontologyVersion, query, (address) => this.doSubscribeCurrent(query, address)),
      subscribeLatest: (ontologyVersion, query) =>
        subscribeTo('latest', ontologyVersion, query, (address) => this.doSubscribeLatest(query, address)),
      subscribeDeleted: (ontologyVersion, query) =>
        subscribeTo('deleted', ontologyVersion, query, (address) => this.doSubscribeDeleted(query, address)),
      catchUp: (ontologyVersion, requests) => {
        const address = this.#caller();
        // Judged request by request: with no version, a request naming an app's type is refused
        // in its own entry, and the rest are answered.
        const stale = this.#gateClientOp(ontologyVersion, () => []);
        this.#catchUpArrived(requests, address, stale);
        if (stale) throw stale;
        if (!hasVersion(ontologyVersion) && Array.isArray(requests)) {
          const refused: Record<string, CatchUpEntry> = {};
          const refusedById: Record<string, CatchUpResourceEntry> = {};
          const allowed: CatchUpRequest[] = [];
          for (const request of requests) {
            if (isResourceRequest(request)) {
              // A member by id is judged by the resource's current type, as `subscribe` judges it.
              const refusal = this.#gateClientOp(ontologyVersion, () => [this.#snapshots.currentTypeName(request.resourceId)]);
              if (refusal) refusedById[request.resourceId] = { refused: refusal };
              else allowed.push(request);
              continue;
            }
            const refusal = this.#gateClientOp(ontologyVersion, () => [request?.query?.typeName]);
            if (!refusal) { allowed.push(request); continue; }
            try { refused[canonicalQueryHash(request.query)] = { refused: refusal }; } catch { /* a query that does not hash is dropped, as below */ }
          }
          const page = this.doCatchUp(allowed, address);
          const answered = { ...page, queries: { ...page.queries, ...refused } };
          // Members by id are answered on the last page alone, their refusals included.
          return page.hasMore || Object.keys(refusedById).length === 0
            ? answered
            : { ...answered, resources: { ...page.resources, ...refusedById } };
        }
        return this.doCatchUp(requests, address);
      },
      sync: (ontologyVersion, request) => {
        const address = this.#caller();
        // Judged subscription by subscription: with no version, one naming an app's type is
        // refused in its own entry, and the rest are answered.
        const stale = this.#gateClientOp(ontologyVersion, () => []);
        this.#syncArrived(request, address, stale);
        if (stale) throw stale;
        return this.doSync(request, address, hasVersion(ontologyVersion)
          ? undefined
          : (typeName) => this.#gateClientOp(ontologyVersion, () => [typeName]));
      },
      unsubscribeQuery: (queryHash) => { this.removeQuerySubscriber(queryHash, this.#caller()); },
      subscribeCurrentSubscribers: (ontologyVersion, query) => {
        const address = this.#caller();
        const stale = this.#gateClientOp(ontologyVersion, () => [query?.typeName]);
        this.#subscribeArrived('roster', hashOrEmpty('current', query), address, stale);
        if (stale) {
          this.#sendRoster(tab(address), hashOrEmpty('current', query), stale);
          return;
        }
        this.doSubscribeCurrentSubscribers(query, address);
      },
      unsubscribeCurrentSubscribers: (queryHash) =>
        this.removeQuerySubscriberListWatcher(queryHash, this.#caller()),
      invite: async (ontologyVersion, invitees) => {
        // An invite names only platform types, so it runs with a version or with none.
        const stale = this.#gateClientOp(ontologyVersion, () => []);
        if (stale) throw stale;
        return this.invite(invitees);
      },
      orgTree: (ontologyVersion) => {
        // A tree method names only the tree's own nodes.
        const stale = this.#gateClientOp(ontologyVersion, () => [ORG_NODE_TYPE]);
        if (stale) throw stale;
        return tree();
      },
      resetDevData: () => {
        requireDominionHere({ lmz: this.#lmz() });
        this.#closeConnections(this.#wipe());
      },
      installOntologyVersion: (row) => this.#installForInstaller(row),
    };
  }

  /**
   * {@link ResourcesRequests.installOntologyVersion}: admit only the installer, install, and answer
   * what the install did. The installer check reads the subject's `sub` alone, so dominion over
   * the host admits nobody, and a call with no claims never matches, even on a host that names
   * no installer.
   */
  async #installForInstaller(row: OntologyVersionRow): Promise<InstallOntologyVersionAnswer> {
    const installer = this.#source.installer();
    let sub: string | undefined;
    // `callContext` throws outside a mesh call, which is a call with no claims.
    try { sub = (this.#lmz().callContext.originAuth?.claims as AuthClaims | undefined)?.sub; } catch { sub = undefined; }
    if (installer === undefined || sub !== installer) {
      throw new InstallerRequiredError();
    }
    const already = this.#installedVersion() === row.version;
    const run = this.#install(row);
    if (run) {
      try {
        const { differs, refused } = await run.done;
        return { outcome: 'installed', version: row.version, differs, refused };
      } catch (err) {
        if (isOntologyStaleError(err)) throw err;
        throw new OntologyHookError(row.version, err);
      }
    }
    const record = this.#ctx.storage.kv.get<InstallRecord>(INSTALL_KEY);
    const { differs, refused } = record?.version === row.version ? record : { differs: [], refused: [] };
    return { outcome: already ? 'already-installed' : 'installed', version: row.version, differs, refused };
  }

  /**
   * Build {@link Resources.results}, the same way as `requests`. A reaper takes the dead tab's
   * address from `callContext.callee`, the fire-back's last hop, which the tab's server-side half
   * writes, and reaps only on that half's own `ClientDisconnectedError`: it renames a tab's Error
   * of that name.
   */
  #buildResults(): ResourcesResults {
    const gone = (result: unknown): string | undefined => {
      if (!(result instanceof Error)) return undefined;
      const callee = this.#lmz().callContext.callee;
      const clientAddress = callee?.instanceName ? addressOf(callee) : undefined;
      // Every reaper's receipt, so a run can see which tab an update failed to reach, and why.
      debug('nebula.Resources.reap').info('update not delivered', { clientAddress, name: result.name });
      return result.name === 'ClientDisconnectedError' ? clientAddress : undefined;
    };
    return {
      onInviteResult: (grants, result) => this.#onInviteResult(grants, result),
      onOntologyPulled: (result) => this.#onOntologyPulled(result),
      onPushResult: (result) => {
        const clientAddress = gone(result);
        if (clientAddress) this.removeAddress(clientAddress);
      },
      onPushUndelivered: (what, result) => {
        if (!(result instanceof Error)) return;
        debug('nebula.Resources.push').warn(`${what} was not delivered`, {
          callee: this.#lmz().callContext.callee?.instanceName, error: result,
        });
      },
    };
  }

  /**
   * Refuse a Client's op on a platform type, one whose name starts with `_`, unless the type's
   * entry in `PLATFORM_RESOURCE_TYPES` lists the op. The plane writes what no entry opens: the
   * tree its `_OrgNode` nodes, and the invite its `_InviteStatus` rows, neither through this door.
   * Without the refusal a member holding `write` at a node could `update` that node's resource
   * with a grant of their own in it, since an `update` asks only `write` at the resource's node, and
   * so turn `write` into `admin` past every check the tree makes. An op an entry lists, an
   * `_About`'s `update`, goes on to the tree's check as an op on an app's type does. Only a `create`
   * names its type, so every other op is judged by the stored type of the id it names, a deleted
   * one's included: a `delete` of a node's id would otherwise write its tombstone past
   * `deleteNode`'s checks, the root's included, and an `undelete` would bring a node back past
   * `undeleteNode`'s check of the tree's shape. A `create` that names a `_` type the list does not hold is refused as well,
   * since the prefix is reserved for the platform.
   */
  #refusePlatformTypes(ops: Record<string, OperationDescriptor>): void {
    if (typeof ops !== 'object' || ops === null) return;
    for (const [resourceId, op] of Object.entries(ops)) {
      const typeName = this.#typeNamedBy(resourceId, op);
      if (typeof typeName !== 'string' || !isPlatformType(typeName)) continue;
      const entry = platformTypeEntry(typeName);
      if (!entry) {
        throw new InvalidArgumentError(
          `${typeName} is no platform type, and a type name starting with '_' is reserved for the platform's, ` +
          `so no transaction may name '${resourceId}'`);
      }
      const kind = (op as { op?: unknown } | undefined)?.op;
      if (entry.clientTransaction.includes(kind as ClientTransactionOp)) continue;
      if (entry.clientTransaction.length > 0) {
        throw new InvalidArgumentError(
          `${typeName} is a platform type a Client may only ${entry.clientTransaction.join(' or ')}, ` +
          `so no transaction may ${String(kind)} '${resourceId}'`);
      }
      throw new InvalidArgumentError(
        `${typeName} is a platform type, which only the platform writes, so no transaction may name '${resourceId}'. ` +
        'Change the org tree through client.orgTree, bring a deleted node back through client.orgTree.undeleteNode, ' +
        'and invite through client.resources.invite');
    }
  }

  /** The type an op is judged by: the one a `create` names, else the one stored under its id. */
  #typeNamedBy(resourceId: string, op: OperationDescriptor | undefined): string | undefined {
    return op?.op === 'create' ? op.typeName : this.#snapshots.currentTypeName(resourceId);
  }

  /** The type each op of a transaction is judged by, `undefined` for an id nothing is stored under. */
  #typesNamedBy(ops: Record<string, OperationDescriptor>): Array<string | undefined> {
    if (typeof ops !== 'object' || ops === null) return [];
    return Object.entries(ops).map(([resourceId, op]) => this.#typeNamedBy(resourceId, op));
  }

  // ─── The ontology: one version rule for every host ──────────────────

  /** The installed version — the LAST entry of the install history — or `''` before any install. */
  #installedVersion(): string {
    const index = this.#ctx.storage.kv.get<string[]>(INDEX_KEY);
    return index && index.length > 0 ? index[index.length - 1] : '';
  }

  /**
   * The installed ontology, for every op that validates and for the host's own probes. With
   * nothing installed it takes the version rule's path first, so a host whose source answers at
   * once installs on first touch; one whose source answers later throws the `checking` stale,
   * which its ops never reach because the rule answered it first.
   */
  installedOntology(): InstalledOntology {
    if (!this.#installedVersion()) {
      const stale = this.#gateServer();
      if (stale) throw stale;
    }
    const { row, facet } = this.#ensureFacet();
    return { version: row.version, facet, relationships: row.relationships, fields: row.fields };
  }

  /**
   * Populate `#row`/`#facet` from storage — a same-isolate cache lookup once warm. The load from
   * storage also matches the host's indexes to the row, once each time the constructor has run:
   * how an index's statement is compiled changes with a deploy, which installs nothing on a host
   * that keeps its version, and a read naming an index built the old way finds no plan.
   */
  #ensureFacet(): { row: OntologyVersionRow; facet: ParserValidator } {
    if (this.#row && this.#facet) return { row: this.#row, facet: this.#facet };
    const version = this.#installedVersion();
    if (!version) throw new NoOntologyInstalledError('this host', 'No ontology installed on this host');
    const row = this.#ctx.storage.kv.get<OntologyVersionRow>(rowKey(version));
    // Plain: an installed version with no row is drift inside this host, a bug.
    if (!row) throw new Error(`Ontology row missing for version '${version}' — index/row drift`);
    const bundleId = this.#source.bundleId(row.version);
    const facet = getParserValidatorFacet(this.#ctx, env.LOADER, bundleId, () => {
      debug('nebula.Resources.ontology').info('facet cold load', { bundleId, version: row.version });
      return row.validatorBundle;
    });
    this.#matchIndexes(row);
    this.#row = row;
    this.#facet = facet;
    return { row, facet };
  }

  /**
   * The version rule for a Client's op (ADR-024): `null` to proceed, or the error the op answers
   * with. An op that carries a version runs only at that version, the one its page was built
   * against, whatever it names. An op that carries none runs only if every type `named` yields is
   * a platform type, and is refused with `InvalidArgumentError` otherwise; `named` is asked only
   * then, since it may read a stored type. It yields `undefined` for an id nothing is stored
   * under, which the op then answers as it does with a version. A version that is not a
   * non-empty string counts as none: mesh arguments are typed and not checked on the wire.
   */
  #gateClientOp(pinned: unknown, named: () => Iterable<unknown>): OntologyStaleError | InvalidArgumentError | null {
    if (!hasVersion(pinned)) {
      for (const typeName of named()) {
        if (typeName === undefined || (typeof typeName === 'string' && isPlatformType(typeName))) continue;
        return new InvalidArgumentError(
          `A call that carries no ontology version reaches only the platform's types, and '${String(typeName)}' is not one. ` +
          'A page reaches its app\'s types at its own mesh node, where its calls carry its version');
      }
      return null;
    }
    if (pinned === this.#installedVersion()) return null;
    return this.#settle(pinned);
  }

  /** The version rule for the host's own work, which has no page: it runs at whatever is installed,
   *  and asks the source only when nothing is. */
  #gateServer(): OntologyStaleError | null {
    if (this.#installedVersion()) return null;
    return this.#settle(undefined);
  }

  /**
   * A mismatch, or nothing installed: ask the source what is current, unless an ask is already
   * waiting on its answer or a run is going for the version the op pinned. `null` from the source
   * means the row arrives by fire-back, so the op is answered `checking` and the ask is remembered;
   * a row that differs from what is installed is installed, and a refused install answers stale.
   * An install that starts or joins a run answers the op `checking` too. The op then proceeds if it
   * pinned that row or nothing, and is told stale otherwise.
   */
  #settle(pinned: string | undefined): OntologyStaleError | null {
    const installed = this.#installedVersion();
    const running = this.#newOntologyVersion;
    if (running && (pinned === undefined || pinned === running.row.version)) return this.#checkingFor(running, pinned);
    if (this.#askPending()) return new OntologyStaleError(pinned ?? '', installed, { checking: true });
    // One marker per ask, stamped with the host, so a test can count asks.
    debug('nebula.Resources.source').debug('ask', { instanceName: this.#lmz().instanceName, pinned, installed });
    const row = this.#source.current();
    if (row === null) {
      this.#askedAt = new Date().toISOString();
      return new OntologyStaleError(pinned ?? '', installed, { checking: true });
    }
    try {
      this.#install(row);
    } catch (err) {
      debug('nebula.Resources.ontology').warn('install refused', {
        version: row.version, error: err,
      });
      return new OntologyStaleError(pinned ?? '', installed);
    }
    const started = this.#newOntologyVersion;
    if (started?.row.version === row.version && (pinned === undefined || pinned === row.version)) {
      return this.#checkingFor(started, pinned);
    }
    if (pinned === undefined || pinned === row.version) return null;
    return new OntologyStaleError(pinned, row.version);
  }

  /** Answer an op at a version whose hook is running `checking`, naming that version as current, and
   *  keep its Client, if a Client sent it, to close once the version records. */
  #checkingFor(run: HookRun, pinned: string | undefined): OntologyStaleError {
    let origin;
    // Host code calls the gate outside any mesh call too, where `callContext` throws.
    try { origin = this.#lmz().callContext.callChain[0]; } catch { origin = undefined; }
    if (origin?.type === 'LumenizeClient' && origin.instanceName) run.checking.add(addressOf(origin));
    return new OntologyStaleError(pinned ?? '', run.row.version, { checking: true });
  }

  /** Whether an ask is waiting on its answer. An ask older than {@link ASK_BOUND_MS} is forgotten,
   *  so an answer that never arrives costs one wait rather than a Star that never asks again. */
  #askPending(): boolean {
    if (this.#askedAt === undefined) return false;
    if (Date.parse(this.#askedAt) + ASK_BOUND_MS > Date.now()) return true;
    this.#askedAt = undefined;
    return false;
  }

  /**
   * Install `row`, the source's current version. A row carrying an app's `indexBundle` runs the
   * app's `onNewOntologyVersion` first and records once the hook finishes; one without records at
   * once. A row for the version a run is going for joins that run, and a row for any other version
   * replaces it, the installed one included. Returns the run the row started or joined.
   */
  #install(row: OntologyVersionRow): HookRun | undefined {
    const installed = this.#installedVersion();
    const running = this.#newOntologyVersion;
    if (running?.row.version === row.version) return running;
    if (running) this.#replaceRun(running, row.version);
    if (installed === row.version) return undefined;
    if (row.indexBundle === undefined) {
      this.#record(row, { differs: [], refused: [] }, []);
      return undefined;
    }
    const run: HookRun = {
      row, runId: crypto.randomUUID(), context: this.newOntologyVersionContext(row.version), checking: new Set(),
      done: undefined as unknown as Promise<NewOntologyVersionOutcome>,
    };
    this.#newOntologyVersion = run;
    // One marker per run started, stamped with the host, so a test can count runs.
    debug('nebula.Resources.hook').debug('run', { instanceName: this.#lmz().instanceName, version: row.version });
    run.done = this.#runHook(run);
    // Nothing need wait on a run, so its rejection is handled here; a caller that waits sees it too.
    this.#ctx.waitUntil(run.done.catch(() => {}));
    return run;
  }

  /** Stop `run` for `by`, a newer version or `''` for a wipe. Deleting the facet stops the hook's
   *  code, so it calls back no more, and its settle then finds it replaced and records nothing. */
  #replaceRun(run: HookRun, by: string): void {
    run.replacedBy = by;
    this.#newOntologyVersion = undefined;
    this.#ctx.facets.delete(HOOK_FACET_NAME);
  }

  /**
   * Run the app's `onNewOntologyVersion` for `run`'s row in a facet, and record the row once it
   * finishes. The facet is deleted before the run, so its database starts empty, and again when
   * the run settles, which stops any code the hook left running. The bundle id names the host, the
   * version and the run, so no module state outlives a run. Every step after the run settles
   * happens only while `run` is still the one in memory, since a replacement owns the facet and
   * the marker from then on.
   */
  async #runHook(run: HookRun): Promise<NewOntologyVersionOutcome> {
    const log = debug('nebula.Resources.ontology');
    const instanceName = this.#lmz().instanceName ?? '';
    const { version } = run.row;
    let waited: string[] = [];
    let failed = false;
    let failure: unknown;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      this.#ctx.facets.delete(HOOK_FACET_NAME);
      const facet = this.#ctx.facets.get<OntologyHookHost>(HOOK_FACET_NAME, () => ({
        class: env.LOADER.get(`${instanceName}/${version}/hook/${run.runId}`, () => ({
          compatibilityDate: '2026-10-01',
          mainModule: 'host.js',
          modules: { 'host.js': HOOK_HOST_SOURCE, 'app.js': run.row.indexBundle! },
          globalOutbound: null,
          limits: { cpuMs: HOOK_CPU_MS },
        })).getDurableObjectClass<OntologyHookHost>('OntologyHookHost'),
      }));
      const overrun = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(createTimeoutError(`onNewOntologyVersion ran past its ${HOOK_BOUND_MS} ms bound`)), HOOK_BOUND_MS);
      });
      waited = await Promise.race([facet.run(run.context), overrun]);
    } catch (err) {
      failed = true;
      failure = err;
    } finally {
      clearTimeout(timer);
    }
    if (this.#newOntologyVersion !== run) {
      log.warn('hook run replaced', { instanceName, version, replacedBy: run.replacedBy });
      throw new OntologyStaleError(version, run.replacedBy ?? '');
    }
    this.#newOntologyVersion = undefined;
    this.#ctx.facets.delete(HOOK_FACET_NAME);
    if (failed) {
      log.error('onNewOntologyVersion failed', { instanceName, version, error: failure });
      throw failure;
    }
    if (waited.length > 0) log.warn('onNewOntologyVersion left calls in flight', { instanceName, version, calls: waited });
    const outcome = NewOntologyVersionContextTarget.outcomeOf(run.context);
    try {
      this.#record(run.row, outcome, run.checking);
    } catch (err) {
      // A pull's run has no caller waiting on it, so this line is the only trace of the failure.
      log.error('install record failed', { instanceName, version, error: err });
      throw err;
    }
    return outcome;
  }

  /**
   * Make `row` THE installed version, recorded in one write with what its run came to: a row
   * installed while the record named another is the drift that once made every op throw after an
   * eviction. Replacing a version first drains what the change invalidates — the resource, query
   * and roster subscribers — and advances the generation, so a transaction paused at validation
   * commits nothing. It then has the connection of each drained tab, and of each tab answered
   * `checking` during the run, closed, so each restores what it holds against the new version. A
   * first install drains nothing. Installing never wipes: data a new
   * version no longer fits stays until a person resets it.
   */
  #record(row: OntologyVersionRow, outcome: NewOntologyVersionOutcome, checking: Iterable<string>): void {
    const installed = this.#installedVersion();
    const dropped = installed ? this.#subscriptions.clear(['resource', 'query', 'roster']) : [];
    const record: InstallRecord = { version: row.version, differs: outcome.differs, refused: outcome.refused };
    this.#ctx.storage.transactionSync(() => {
      const history = (this.#ctx.storage.kv.get<string[]>(INDEX_KEY) ?? []).filter((v) => v !== row.version);
      const prior = history.at(-1);
      if (prior) this.#ctx.storage.kv.delete(rowKey(prior));
      this.#ctx.storage.kv.put(rowKey(row.version), row);
      this.#ctx.storage.kv.put(INDEX_KEY, [...history, row.version]);
      this.#ctx.storage.kv.put(INSTALL_KEY, record);
    });
    this.#row = null;
    this.#facet = null;
    this.#generation++;
    this.#matchIndexes(row);
    this.#closeConnections(new Set([...dropped, ...checking]));
    debug('nebula.Resources.ontology').debug('installed', {
      instanceName: this.#lmz().instanceName, version: row.version, prior: installed,
    });
    if (installed && this.#isDevStar()) this.#countFailingRows(row.version);
  }

  /**
   * Make this host's query indexes exactly the ones `row` declares: create each it lacks, drop each
   * query index the row does not declare, and build again each whose statement is no longer the
   * one the row compiles to. A wipe needs no drop of its own, since it drops the
   * `Snapshots` table and its indexes go with it. An index the engine refuses is logged and left
   * out, so one bad declaration cannot stop an install; the extractor refuses the same ones at
   * compile, so that is a row built by hand.
   */
  #matchIndexes(row: OntologyVersionRow): void {
    const log = debug('nebula.Resources.indexes');
    const instanceName = this.#lmz().instanceName;
    const wanted = new Map<string, string>();
    for (const spec of row.fields ? row.indexes ?? [] : []) {
      try {
        const index = compileIndex(row.fields!, spec);
        wanted.set(index.name, index.createSql);
      } catch (err) {
        log.error('index declaration refused', { instanceName, version: row.version, spec, error: err });
      }
    }
    const have = this.#ctx.storage.sql.exec<{ name: string; sql: string }>(
      `SELECT name, sql FROM sqlite_master WHERE type = 'index' AND substr(name, 1, ?) = ?`,
      QUERY_INDEX_PREFIX.length, QUERY_INDEX_PREFIX,
    ).toArray();
    // An index is kept only while its statement is the one the row compiles to. One built under a
    // row condition that has since changed is dropped and built again.
    const kept = new Set(have
      .filter((r) => wanted.has(r.name) && indexBody(r.sql) === indexBody(wanted.get(r.name)!))
      .map((r) => r.name));
    const dropped = have.map((r) => r.name).filter((name) => !kept.has(name));
    for (const name of dropped) this.#ctx.storage.sql.exec(`DROP INDEX IF EXISTS "${name}"`);
    const created = [...wanted.keys()].filter((name) => !kept.has(name));
    for (const name of created) this.#ctx.storage.sql.exec(wanted.get(name)!);
    if (created.length > 0 || dropped.length > 0) {
      log.info('indexes matched to the installed version', { instanceName, version: row.version, created, dropped });
    }
  }

  /**
   * On the `.dev` Star, after a replacing install has committed, count the live rows the new
   * validator refuses and log the count, so a turn spent debugging correct code against old test
   * data can be diagnosed (installing never wipes). The validator is an RPC into the facet and the
   * install is synchronous, so the check runs detached, handed to `ctx.waitUntil`; a failure only
   * logs. Checks at most {@link FAILING_ROW_CAP} rows and says when it stopped there.
   */
  #countFailingRows(version: string): void {
    const log = debug('nebula.Resources.ontology');
    const instanceName = this.#lmz().instanceName;
    try {
      const rows = this.#snapshots.liveValues(FAILING_ROW_CAP + 1);
      const capped = rows.length > FAILING_ROW_CAP;
      const items = new Map(rows.slice(0, FAILING_ROW_CAP).map((r) => [r.resourceId, { value: r.value, typeName: r.typeName }]));
      const { facet } = this.#ensureFacet();
      this.#ctx.waitUntil(facet.parseBatch(items).then(
        (results) => {
          const failing = [...results.values()].filter((r) => !r.valid).length;
          log.info('rows failing the new version', { instanceName, version, failing, checked: items.size, cap: FAILING_ROW_CAP, capped });
        },
        (err) => log.warn('counting rows that fail the new version failed', { instanceName, version, error: err }),
      ));
    } catch (err) {
      log.warn('counting rows that fail the new version failed', { instanceName, version, error: err });
    }
  }

  /** Whether this host is a Galaxy's `.dev` Star: three segments, the last `dev`. A Galaxy whose
   *  slug is `dev` has two. */
  #isDevStar(): boolean {
    const segs = (this.#lmz().instanceName ?? '').split('.');
    return segs.length === 3 && segs[2] === 'dev';
  }

  /**
   * Where a source's fire-back lands — a Star's `getCurrentOntology()` answer, through
   * `results.onOntologyPulled`. Installs the row unless it is installed already. `null` (no row for this host) and an
   * Error install nothing, so a client's `checking` retries run out at the stale signal. Never
   * rethrows: a fire-back handler's throw vanishes.
   */
  #onOntologyPulled(result?: unknown): void {
    const log = debug('nebula.Resources.ontology');
    const instanceName = this.#lmz().instanceName;
    // Every answer ends the ask it answers, whatever it says.
    this.#askedAt = undefined;
    try {
      if (result instanceof Error) {
        log.warn('ontology pull failed', { instanceName, error: result });
        return;
      }
      const row = result as OntologyVersionRow | null;
      if (!row) {
        log.warn('ontology pull returned no row', { instanceName });
        return;
      }
      // An answer naming the installed version answers an ask that a later push overtook, so it
      // stops no run. A Galaxy that goes back to the installed version pushes it to `.dev` too.
      if (row.version === this.#installedVersion()) return;
      this.#install(row);
    } catch (err) {
      log.error('ontology pull handling failed', { error: err });
    }
  }

  /**
   * The wipe behind `requests.resetDevData`, which checks dominion over the host first and has the
   * connection of every tab that held a row of any kind closed afterwards. It erases everything the
   * plane owns and rebuilds it, and records no ontology row, so the next op's install is a first
   * install. All synchronous, so no other event runs in between: refuse unless the host is a
   * `.dev` Star; write one ADR-016 record of the claims in context;
   * capture every tab to close; drop every table and key the plane owns and rebuild its
   * parts, so a grant the wipe erased stops authorizing at once; and bump the generation, so a
   * transaction paused across it refuses to commit.
   */
  #wipe(): string[] {
    const host = this.#lmz().instanceName ?? '';
    if (!this.#isDevStar()) {
      throw new InvalidArgumentError('A wipe is only permitted on the .dev sandbox Star');
    }
    const claims = this.#lmz().callContext.originAuth?.claims as AuthClaims | undefined;
    debug('nebula.Resources.wipe').info('wipe', {
      instanceName: host, cause: 'reset', recordedClaims: claims ? toRecordedClaims(claims) : null,
    });
    // A run's nodes are about to go, so its version must not record over the rebuilt tables.
    if (this.#newOntologyVersion) this.#replaceRun(this.#newOntologyVersion, '');
    const dropped = this.#subscriptions.clear(['resource', 'query', 'roster']);
    this.#ctx.storage.transactionSync(() => {
      for (const table of PLANE_TABLES) this.#ctx.storage.sql.exec(`DROP TABLE IF EXISTS ${table}`);
      for (const key of PLANE_KEYS) this.#ctx.storage.kv.delete(key);
      const ontologyKeys = [...this.#ctx.storage.kv.list({ prefix: 'ontology:' })].map(([key]) => key);
      for (const key of ontologyKeys) this.#ctx.storage.kv.delete(key);
    });
    this.#build();
    this.#row = null;
    this.#facet = null;
    this.#generation++;
    return dropped;
  }

  /** Have each tab's host close its connection with 4408. The tab reconnects and restores what it
   *  holds, which writes its rows here again. A close its host refuses or cannot take is logged. */
  #closeConnections(clientAddresses: Iterable<string>): void {
    const handler = this.#ctn<ResourcesHost>().resourcesResults.onPushUndelivered('close');
    for (const clientAddress of clientAddresses) this.#lmz().closeClient(splitAddress(clientAddress), handler);
  }

  // ─── Node invites (two-plane: the DAG grant here, the membership via the facade) ────────

  /**
   * Invite people onto nodes of this host's tree — the two-plane operation, written ONCE for every
   * host (Star + Galaxy) so the security logic cannot fork. Each invitee names every grant the
   * invite gives them:
   * `invite([{ email, grants: [{ nodeId: LIST, permission: 'read' }, { nodeId: ITEMS, permission: 'write' }] }])`.
   * It initiates here, where the inviter's authority lives: `admin` at every node any grant names,
   * the only authz decision on this path, because the facade cannot evaluate a DAG grant by design.
   * It writes a `pending` `_InviteStatus` row for each address and node, fires the membership mint
   * at the facade once for each address, and returns the ack. The result handler
   * (`results.onInviteResult`) writes the grants and flips each row to `sent` or
   * `submission-failed`, so both planes are written at INVITE time and the invitee's first login
   * finds everything in place. The facade call goes out only when at least one invitee survived
   * validation, and its outcome returns through the host's `resourcesResults` ({@link ResourcesHost}).
   *
   * What refuses the WHOLE call, before any side effect, since each is a caller's bug and not a
   * condition of one address: invitees that are no array, an invitee with no grants, a grant whose
   * node is no string or whose permission is outside the vocabulary, an address named twice, and a node
   * named twice for one address. A malformed address joins the per-invitee errors and the rest go on.
   *
   * An invite never lowers a grant, and writes none that changes nothing: a grant is written only
   * where it raises what the invitee already holds at that node, through the node's ancestors.
   *
   * The facade call NEVER requests a `scopeAdmin` bit — the cap rule in its degenerate form: a
   * node inviter's authority is a DAG grant, and a grant's `permission` governs the DAG grant only.
   * On a Galaxy the Registry still co-mints the invitee's `{galaxy}.dev` workspace membership,
   * with the admin bit, so a collaborator can work in the preview; `four-party-chat` asserts it.
   * That is why only dominion invites into a Galaxy: the facade refuses an inviter without it,
   * though this method's own DAG gate admitted them, and the refusal arrives in the result
   * handler. Convergence: one `_InviteStatus` row per (email, node) — a re-invite
   * converges on the existing row (fresh permission, back to `pending`) rather than
   * duplicating, so a second admin sees one coherent state (ADR-008 org-visibility).
   *
   * Precondition: the host must hold a WORKING ontology — the `_InviteStatus` rows ride
   * the ordinary Resources pipeline, so this fails closed (before the facade fires) on a
   * host that has never had one.
   */
  async invite(invitees: NodeInvitee[]): Promise<NodeInviteAck> {
    // ── The ADR-001 boundary: shape-check what the wire cannot. Whole-call refusals carry their
    // own messages, each distinguishable from the DAG refusal (`PermissionDeniedError`'s
    // "admin permission required on node …") and from every facade refusal.
    if (typeof invitees === 'string') {
      // The call took a node id first until an invite could span nodes; code written then sends one.
      throw new InvalidArgumentError('Invalid node invite: the first argument is a node id, and invite now takes only invitees, each naming its grants: invite([{ email, grants: [{ nodeId, permission }] }])');
    }
    if (!Array.isArray(invitees)) {
      throw new InvalidArgumentError('Invalid node invite: invitees must be an array');
    }
    const errors: InviteeError[] = [];
    const valid: NodeInvitee[] = [];
    const nodes = new Set<string>();
    const addresses = new Set<string>();
    for (const entry of invitees) {
      if (entry === null || typeof entry !== 'object') {
        errors.push({ email: '', error: 'Invalid invitee entry' });
        continue;
      }
      const { email, grants } = entry as { email: unknown; grants: unknown };
      if (!Array.isArray(grants) || grants.length === 0) {
        throw new InvalidArgumentError('Invalid node invite: each invitee names its grants, as a non-empty array of { nodeId, permission }');
      }
      const named = new Set<string>();
      for (const grant of grants as Array<{ nodeId?: unknown; permission?: unknown } | null>) {
        if (typeof grant?.nodeId !== 'string' || grant.nodeId.length === 0) {
          throw new InvalidArgumentError('Invalid node invite: each grant names its node, as a node id string');
        }
        if (!isPermissionTier(grant.permission)) {
          throw new InvalidArgumentError(`Invalid node invite: permission "${String(grant.permission)}" is not one of admin | write | read`);
        }
        if (named.has(grant.nodeId)) {
          throw new InvalidArgumentError(`Invalid node invite: one invitee names node ${grant.nodeId} twice`);
        }
        named.add(grant.nodeId);
        nodes.add(grant.nodeId);
      }
      if (!isValidInviteEmail(email)) {
        errors.push({ email: typeof email === 'string' ? email : '', error: 'Invalid email format' });
        continue;
      }
      // Normalize exactly as the Registry does — the handler's lookup keys on the summary's
      // normalized address, so the two sides must agree, and two spellings of one address are one.
      const address = email.toLowerCase().trim();
      if (addresses.has(address)) {
        throw new InvalidArgumentError(`Invalid node invite: ${address} is named twice`);
      }
      addresses.add(address);
      valid.push({ email: address, grants: (grants as NodeInviteGrant[]).map(({ nodeId, permission }) => ({ nodeId, permission })) });
    }

    // The DAG gate at the door: `admin` at every node any invitee's grants name, before any write.
    for (const nodeId of nodes) this.#orgTree.requirePermission(nodeId, 'admin');

    if (valid.length > 0) {
      // `pending` rows, converged on (email, node), all in one transaction — through the ordinary
      // transaction path, so validation, `recordedClaims` attribution (the inviter, `act` chain
      // included) and subscriber fan-out all apply. Server-side write → no originating client ('').
      const ops: Record<string, OperationDescriptor> = {};
      for (const v of valid) {
        for (const { nodeId, permission } of v.grants) {
          const existing = this.#findInviteStatus(nodeId, v.email);
          // `_InviteStatus` keeps the field's old name, `tier`: a platform type never renames one (ADR-024).
          const value = { node: nodeId, email: v.email, tier: permission, state: 'pending' };
          if (existing) {
            ops[existing.resourceId] = { op: 'update', ifUnchangedSince: existing.meta.validFrom, value };
          } else {
            ops[crypto.randomUUID()] = { op: 'create', nodeId, typeName: '_InviteStatus', value };
          }
        }
      }
      let written: TransactionResult;
      try {
        written = await this.doTransaction(ops, '');
      } catch (err) {
        // A wipe or an install landed while the rows validated: nothing was written, and the
        // inviter is told stale, the answer a transaction gets.
        if (err instanceof StaleMidTransactionError) throw new OntologyStaleError('', this.#installedVersion());
        throw err;
      }
      if (!written.ok) {
        // The ops were derived from current rows, but another writer can converge the same row
        // while these validate — surface that loudly rather than half-invite.
        // Plain: the ops were derived from current rows, so a refusal here is a bug, not the caller's.
        throw new Error(`node invite could not record its pending state: ${JSON.stringify(written.errors)}`);
      }

      // Fire the membership mint through the ONE issuing entry, once for each address, receiving
      // the outcome in the host's TRAVELING handler (two one-way calls): the slow email I/O runs
      // on the CPU-billed facade Worker while the host DO's input gates stay closed, and the
      // handler runs on a cold, storage-restored host if this one was evicted. `callContext` (the
      // inviter's verified claims) propagates across the hop, so the facade's eligibility + the
      // Registry's ADR-016 record see the real acting principal. A call to another node keeps
      // the caller's identity; only a subscription update speaks for the node alone.
      const lmz = this.#lmz();
      lmz.call(
        'AUTH_FACADE', undefined,
        this.#ctn<AuthFacade>().invite(lmz.instanceName!, valid.map(({ email }) => ({ email }))),
        this.#ctn<ResourcesHost>().resourcesResults.onInviteResult(Object.fromEntries(valid.map((v) => [v.email, v.grants]))),
      );
    }
    return { accepted: valid.length, errors };
  }

  /**
   * The node invite's result handler — the body behind `results.onInviteResult`, which the facade
   * call above names as its traveling continuation (never awaited), so it survives the host's
   * eviction and the inviter's disconnect. Writes the second plane: for every minted `sub`
   * (already-member outcomes included — that is what heals the one reachable two-plane
   * inconsistency, a membership without its grant), each grant the invite named, where it raises
   * what that `sub` holds there. Then it flips each `_InviteStatus` row to `sent` or
   * `submission-failed`. It runs at the host's fire-back door, `__handleResponse`, where the
   * member-level check is off and the scope check on. The whole body is wrapped: an uncaught
   * throw in a fire-back handler is silently lost, so failures are logged with identifiers only.
   */
  async #onInviteResult(grants: Record<string, NodeInviteGrant[]>, result?: unknown): Promise<void> {
    const log = debug('nebula.Resources.invite');
    type Flip = { nodeId: string; email: string; state: 'sent' | 'submission-failed'; error?: string };
    const every = (email: string, flip: (grant: NodeInviteGrant) => Flip): Flip[] => (grants[email] ?? []).map(flip);
    try {
      if (result instanceof Error) {
        // The whole submission failed, so every pending row flips: the facade refused it, or the
        // infrastructure failed. On a Galaxy the refusal has a producer: an inviter holding DAG
        // `admin` at the node and no dominion over the app, whom only the facade's rule stops,
        // since `requirePermission` at the door admitted them.
        const emails = Object.keys(grants);
        await this.#flipInviteStatuses(emails.flatMap((email) =>
          every(email, ({ nodeId }) => ({ nodeId, email, state: 'submission-failed', error: result.message }))));
        log.warn('node invite submission failed', { error: result });
        await this.#onInviteOutcome?.({ sent: [], failed: emails.map((email) => ({ email, error: result.message })) });
        return;
      }
      const summary = result as InviteSummary;
      // The grants FIRST — they are the operation's point; the flips are reporting. Runs under the
      // response-leg callContext (the inviter's claims), so `setPermission`'s own `admin` gate
      // re-checks the same principal `requirePermission` admitted at the door.
      const flips: Flip[] = [];
      const failed: InviteeError[] = [...summary.errors];
      const sent: string[] = [];
      // The tree as it stands before any grant is written, so a grant on a parent written a moment
      // ago cannot make the one beneath it look redundant or needed.
      const before = this.#currentTree();
      for (const r of summary.results) {
        const named = grants[r.email];
        if (!named) {
          // A summary row for an address this call never sent — an invariant breach, not a grant.
          log.error('node invite summary named an unrequested address — no grant written');
          continue;
        }
        // Every grant is weighed against that tree. `resolveOwnPermission` answers through the
        // node's ancestors: a grant is written only where it raises the permission the invitee's
        // own grants give the node. A grant to `anyone` does not count, or the invitee's read
        // would end when an admin revoked it. A node the tree lacks raises, and `setPermission`
        // refuses it below.
        const raises = named.map((grant) => !resolveOwnPermission(before, r.sub, grant.nodeId, grant.permission));
        let refusal: string | undefined;
        named.forEach((grant, i) => {
          try {
            if (raises[i]) this.#orgTree.setPermission(grant.nodeId, r.sub, grant.permission);
            flips.push({ nodeId: grant.nodeId, email: r.email, state: 'sent' });
          } catch (err) {
            // One grant's refusal is its own: an inviter who lost `admin` at this node since the
            // door, or a node deleted meanwhile. The other grants go on.
            const error = err instanceof Error ? err.message : String(err);
            refusal ??= error;
            flips.push({ nodeId: grant.nodeId, email: r.email, state: 'submission-failed', error });
            log.warn('a node invite grant was refused', { nodeId: grant.nodeId, error: err });
          }
        });
        if (refusal === undefined) sent.push(r.email);
        else failed.push({ email: r.email, error: refusal });
      }
      for (const e of summary.errors) {
        flips.push(...every(e.email, ({ nodeId }) => ({ nodeId, email: e.email, state: 'submission-failed', error: e.error })));
      }
      await this.#flipInviteStatuses(flips);
      await this.#onInviteOutcome?.({ sent, failed });
    } catch (err) {
      // Never rethrow — a fire-back handler's throw vanishes. Identifiers only.
      log.error('node invite result handling failed', { error: err });
    }
  }

  /** The CURRENT `_InviteStatus` row for (email, node), or null — the convergence lookup. */
  #findInviteStatus(nodeId: string, email: string): (Snapshot & { resourceId: string }) | null {
    for (const { resourceId } of this.findCurrent({ typeName: '_InviteStatus', nodeId, filter: { 'value.node': nodeId } })) {
      const snapshot = this.doRead(resourceId);
      if (snapshot && (snapshot.value as { email?: string }).email === email) {
        return { ...snapshot, resourceId };
      }
    }
    return null;
  }

  /** Flip each (email, node) row's `state` (+ optional `error`), subscriber fan-out included.
   *  PER-ROW transactions, deliberately — the rows are independent, and one atomic batch would let
   *  a single stale version (a concurrent re-invite converging that address mid-flight) void the
   *  SIBLING invitees' flips, stranding them at `pending` with only a warn to show for it. A row
   *  that vanished or moved on (converged by a newer writer) is skipped: that writer owns its
   *  state. Each flip is caught by itself for the same reason.
   *
   *  A flip runs under the inviter's claims while they can still write at the node. One who has
   *  lost that since the door cannot, and their row would read `pending` for good, so the node
   *  finishes it as its own system principal. That is within what a system principal may do
   *  (ADR-025) only because the inviter chooses nothing in the write: the row is one they wrote
   *  while they could, and the state and the error come from this code. */
  async #flipInviteStatuses(
    flips: Array<{ nodeId: string; email: string; state: 'sent' | 'submission-failed'; error?: string }>,
  ): Promise<void> {
    const log = debug('nebula.Resources.invite');
    // An install or a wipe that lands while a flip validates leaves it unwritten. The op derives
    // from the current row, so a second attempt validates under the new version, and after a
    // wipe finds no row and writes nothing.
    const flipRow = async (flip: (typeof flips)[number]): Promise<void> => {
      try {
        await flipOnce(flip);
      } catch (err) {
        if (!(err instanceof StaleMidTransactionError)) throw err;
        await flipOnce(flip);
      }
    };
    const flipOnce = async (flip: (typeof flips)[number]): Promise<void> => {
      const existing = this.#findInviteStatus(flip.nodeId, flip.email);
      if (!existing) return;
      const value = {
        ...(existing.value as Record<string, unknown>),
        state: flip.state,
        ...(flip.error !== undefined ? { error: flip.error } : {}),
      };
      if (flip.error === undefined) delete (value as Record<string, unknown>).error;
      const written = await this.doTransaction({
        [existing.resourceId]: { op: 'update', ifUnchangedSince: existing.meta.validFrom, value },
      }, '');
      if (!written.ok) {
        log.warn('an _InviteStatus flip did not apply (a newer writer owns the row)', {
          nodeId: flip.nodeId, resourceId: existing.resourceId,
        });
      }
    };
    for (const flip of flips) {
      const { nodeId } = flip;
      try {
        let inviterMayWrite = true;
        try { this.#orgTree.requirePermission(nodeId, 'write'); } catch { inviterMayWrite = false; }
        if (inviterMayWrite) {
          await flipRow(flip);
        } else {
          await this.#lmz().asSystemPrincipal(() => flipRow(flip));
          log.info('an _InviteStatus row was flipped as the node itself', { nodeId, state: flip.state });
        }
      } catch (err) {
        log.warn('an _InviteStatus row could not be flipped', { nodeId, error: err });
      }
    }
  }

  /**
   * Push ONE transient progress chunk to the subscribers of `query`, given as its subscriptions
   * store it ({@link storedFormOf}), who may read `nodeId` — the
   * node the resource the progress is for will be written under, so delivery honors the same read
   * check the committed resource will. No Resource write and no reaper: a missed chunk drops only
   * the animation, and the committed resource still arrives through the query's own update.
   *
   * `replyTo` ATTRIBUTES the chunk: it goes to every subscriber of the query, so without it a
   * recipient cannot tell whose request the progress answers, and would read every chunk as
   * liveness for its own. `query` and `replyTo` come from the host's own code — this is on no
   * wire surface, since a caller able to name them could stream text attributed to someone
   * else's request.
   */
  streamProgress(
    query: QueryDescriptor, resourceId: string, progress: string, nodeId: string, replyTo: string,
  ): void {
    const targets = this.#targetsForQuery(query, nodeId);
    // Log identifiers/counts only — never the progress body.
    debug('nebula.Resources.stream').debug('chunk', { resourceId, targets: targets.length, len: progress.length });
    this.#send(targets, this.#ctn<NebulaClient>().handleStreamChunk(resourceId, progress, replyTo),
      this.#ctn<ResourcesHost>().resourcesResults.onPushUndelivered('stream chunk'));
  }

  /**
   * The subscriber connections of `query`, given as its subscriptions store it ({@link storedFormOf}),
   * that hold `read` on `nodeId` right now — one entry per
   * subscribed tab, no dedup by `sub`, so every open tab is a delivery target. Honors the stored
   * `access.scopeAdmin` verdict as the per-push recheck does. `[]` when nobody may read `nodeId`.
   */
  #targetsForQuery(query: QueryDescriptor, nodeId: string): BroadcastTarget[] {
    return this.#subscriptions
      .forQuery(canonicalQueryHash(query))
      .filter((r) =>
        this.#orgTree.evaluatePermissions([nodeId], 'read', r.sub, Boolean(r.dominionOverHostAtSubscribe)).allowed.size > 0)
      .map((r) => (splitAddress(r.clientAddress)));
  }

  /**
   * The addresses of the Clients subscribed to `query`, given as its subscriptions store it
   * ({@link storedFormOf}), under `sub`, in address order: one for each
   * tab that person has open on the query. A host reads it to call one of that person's tabs. On
   * no wire surface.
   */
  subscriberAddresses(query: QueryDescriptor, sub: string): string[] {
    return this.#subscriptions
      .forQuery(canonicalQueryHash(query))
      .filter((r) => r.sub === sub)
      .map((r) => r.clientAddress)
      .sort();
  }

  // --- Subscriber-list roster (a query's live subscriber roster, delivered to WATCHERS —
  //     tasks/nebula-subscriber-lists.md) ---

  /**
   * The DISTINCT-by-`sub` roster for a query — a set of PEOPLE, not connections. `forQuery` returns
   * one row per connection (per tab), so dedup by `sub`. Advisory / display-only: carries no
   * dominion or permission data (ADR-008).
   */
  #rosterFor(queryHash: string): SubscriberEntry[] {
    const bySub = new Map<string, SubscriberEntry>();
    for (const r of this.#subscriptions.forQuery(queryHash)) {
      if (!bySub.has(r.sub)) bySub.set(r.sub, { sub: r.sub, profileId: r.profileId });
    }
    return [...bySub.values()];
  }

  /**
   * Roster delivery targets — one per WATCHER connection (a subscriber of the query's subscriber-LIST,
   * NOT a data-subscriber). Built from the roster rows with NO permission filter:
   * the roster is reachability-gated + uniform (ADR-008), so any reachable watcher gets the full roster.
   */
  #watcherTargets(queryHash: string): BroadcastTarget[] {
    return this.#subscriptions
      .watchersOf(queryHash)
      .map((r) => (splitAddress(r.clientAddress)));
  }

  /** Broadcast the current distinct-by-`sub` roster to a query's WATCHERS — fired ONLY on a genuine
   *  data-subscriber join (`isNewSub`) or an actual leave (`rowsWritten > 0`). A read-only projection of
   *  the query rows, sent to the roster rows; a roster row is a different kind, so it never enters the
   *  commit re-run's scan. */
  #broadcastRoster(queryHash: string): void {
    const targets = this.#watcherTargets(queryHash);
    if (targets.length === 0) return;
    this.#sendRoster(targets, queryHash, this.#rosterFor(queryHash));
  }

  /** A roster update — the query's roster, or an Error for a rejected watcher query — with the
   *  one reaper. */
  #sendRoster(targets: BroadcastTarget[], queryHash: string, result: SubscriberEntry[] | Error): void {
    this.#send(targets, this.#ctn<NebulaClient>().handleQuerySubscribersUpdate(queryHash, result),
      this.#ctn<ResourcesHost>().resourcesResults.onPushResult());
  }

  /** Drop one resource subscription: `requests.unsubscribe`, for the caller's own row. */
  removeSubscriber(resourceId: string, clientAddress: string): void {
    this.#subscriptions.removeResource(resourceId, clientAddress);
  }

  /**
   * Drop every row of a tab its host node reports gone, of every kind, as the one reaper does, and
   * have the tab's connection closed where any row went. The tab restores what it holds on its next
   * connection, which writes each row again. A tab that held no row here is not closed. Each query
   * it left loses the tab's person from its roster when no other tab of theirs holds it, and its
   * watchers are told.
   */
  removeAddress(clientAddress: string): void {
    const removed = this.#subscriptions.removeAddress(clientAddress);
    debug('nebula.Resources.reap').info('rows removed', { clientAddress, rows: removed.length });
    if (removed.length === 0) return;
    this.#closeConnections([clientAddress]);
    for (const { kind, topic } of removed) if (kind === 'query') this.#broadcastRoster(topic);
  }

  /**
   * Register a WATCHER of `query`'s live subscriber-list roster (the standalone subscription — the watcher
   * is NOT a data-subscriber). Validates the query fail-closed (parity with `doSubscribeCurrent`); on success
   * registers the watcher + delivers the CURRENT roster single-target to the joining watcher (its initial
   * snapshot). A watcher joining does NOT change roster content → no re-push to other watchers. Identity
   * (`clientAddress`) is derived by the `requests` door from `callChain`, never passed in.
   */
  doSubscribeCurrentSubscribers(query: QueryDescriptor, clientAddress: string): void {
    // The roster names a current subscription, whose row holds its query as the call stored it.
    const queryHash = hashOrEmpty('current', query) || canonicalQueryHash(query);
    try {
      this.#compile(storedFormOf('current', query));
    } catch (err) {
      // Fail-closed: reject the watcher handle (Error keyed by queryHash) so a typo'd/malformed query
      // doesn't register a silent, permanently-empty watcher.
      debug('nebula.Resources.doSubscribeCurrentSubscribers').warn('watcher query rejected', {
        queryHash, clientAddress, error: err,
      });
      this.#sendRoster([splitAddress(clientAddress)], queryHash,
        err instanceof Error ? err : new Error(String(err)));
      return;
    }
    this.#subscriptions.registerRoster(queryHash, clientAddress);
    debug('nebula.Resources.subscribers').debug('watch', { event: 'watch', queryHash, clientAddress });
    this.#sendRoster([splitAddress(clientAddress)], queryHash, this.#rosterFor(queryHash));
  }

  /** Drop one roster watcher: `unsubscribeCurrentSubscribers`. Drops ONLY the roster row (never the
   *  client's query row) and does NOT re-fire `#broadcastRoster`. */
  removeQuerySubscriberListWatcher(queryHash: string, clientAddress: string): void {
    this.#subscriptions.removeRoster(queryHash, clientAddress);
  }

  /** Drop one query-sub row: `unsubscribeQuery`, and a subscriber a push finds shut out. On an
   *  ACTUAL removal (`rowsWritten > 0`) re-push the shrunk roster to the query's WATCHERS; a no-op
   *  remove emits nothing — the mass-disconnect-storm guard. Returns the removal's `rowsWritten`. */
  removeQuerySubscriber(queryHash: string, clientAddress: string): number {
    const removed = this.#subscriptions.removeQuery(queryHash, clientAddress);
    debug('nebula.Resources.subscribers').debug('remove', {
      event: 'remove', queryHash, clientAddress, mode: removed > 0 ? 'broadcast' : 'noop',
    });
    if (removed > 0) this.#broadcastRoster(queryHash);
    return removed;
  }

  /**
   * Server-internal **create-if-absent**: write a resource only host code composes, with NO
   * client-facing result delivery. A live snapshot already present → no-op. A create fans out as
   * {@link doTransaction}'s post-commit hook does, with originator `''`; at a fresh id no tab
   * subscribes to the resource yet, so its subscribers hear it through the query rerun, which
   * takes no originator. Its callers are a Galaxy's agent reply and the `ServedBuild` a landing
   * records.
   *
   * It runs under the `callContext` it is called in, which stamps the subject, and takes the
   * ordinary path, with no special-casing: `Snapshots.transaction` →
   * `OrgTree.requirePermission`. So the Galaxy calls it as its agent principal, whose grant on
   * the `messages` node admits the write. A write the transaction refuses throws, for want of the
   * permission or for a value its type rejects: nothing waits on this call's answer, so a
   * refusal returned as a value would be dropped unseen.
   */
  async ensureResource(
    resourceId: string, typeName: string, nodeId: string, value: Record<string, unknown>,
  ): Promise<void> {
    // Existence alone, with no permission check: a second ensure of the same id does nothing.
    if (this.#snapshots.currentTypeName(resourceId) !== undefined) return;
    debug('nebula.Resources.ensureResource').debug('creating', { resourceId, typeName });
    const { version, facet, fields } = this.installedOntology();
    const generation = this.#generation;
    const result = await this.#snapshots.transaction(
      { [resourceId]: { op: 'create', typeName, nodeId, value } },
      version, facet,
      {
        fields,
        onMutations: (mutations) => {
          this.#fanOut(mutations);
          this.#onCommitted?.(mutations);
        },
        stillCurrent: () => this.#generation === generation,
      },
    );
    if (result.ok) return;
    const refusal = result.errors[resourceId];
    // Plain: only the host's own code calls this, so a refusal is a bug in that code.
    throw new Error(refusal?.type === 'permission'
      ? `ensureResource refused: ${refusal.requiredTier} permission required on node ${refusal.nodeId}`
      : `ensureResource refused: ${refusal?.type ?? 'unknown'} error creating a ${typeName}`);
  }

  // ─── Handler 2 (the actual op + delivery) ──────────────────────────

  /**
   * {@link doTransaction} for `requests.transaction`: a wipe or an install that lands while it
   * validates refuses the commit, and the caller is answered stale.
   */
  async #transaction(
    pinned: string, ops: Record<string, OperationDescriptor>, clientAddress: string,
  ): Promise<TransactionResult | OntologyStaleError> {
    try {
      return await this.doTransaction(ops, clientAddress);
    } catch (err) {
      if (err instanceof StaleMidTransactionError) return new OntologyStaleError(pinned, this.#installedVersion());
      throw err;
    }
  }

  /** Execute a transaction at the host's current ontology version + deliver the
   *  result. Each committed mutation's moment goes out to its subscribers, the writer's tab included.
   *  Takes no option naming a writer: a write records the claims its call carries. `clientAddress`
   *  names the writer's tab in the log lines, and is empty for the host's own writes. Throws
   *  `StaleMidTransactionError`, having written nothing, when a wipe or an install lands while it
   *  validates, which is logged at `warn` since nothing went wrong. */
  async doTransaction(
    ops: Record<string, OperationDescriptor>,
    clientAddress: string,
  ): Promise<TransactionResult> {
    const generation = this.#generation;
    try {
      const { version, facet, fields } = this.installedOntology();
      // RETURN the result — the framework fires it back to the originating client's `callAsync`
      // (the return-value pattern). The committed-mutation broadcasts to every subscriber stay a
      // one-way side effect. An infra throw propagates → `callAsync` rejects.
      return await this.#snapshots.transaction(ops, version, facet, {
        fields,
        onMutations: (mutations) => {
          // The single post-commit hook drives BOTH channels (Flow 2 + Flow 3 A):
          // single-resource content fanout, then the query rerun for touched types —
          // then the host's own post-commit observer (the codegen trigger's seam).
          this.#fanOut(mutations);
          this.#onCommitted?.(mutations);
        },
        stillCurrent: () => this.#generation === generation,
      });
    } catch (err) {
      const log = debug('nebula.Resources.doTransaction');
      if (err instanceof StaleMidTransactionError) log.warn('stale mid-transaction', { clientAddress, error: err });
      else if (isRefusal(err)) log.warn('transaction refused', { clientAddress, error: err });
      else log.error('handler threw', { clientAddress, error: err });
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  /**
   * Run `fn` under the claims recorded on one snapshot, with `principal`, the host's agent
   * principal, as actor (`lmz.actFor`). For a host acting on a person's stored request: the record
   * is the one the server stamped when that person wrote the resource, so the host names a
   * resource and never handles anyone's claims.
   *
   * The snapshot is named by its `validFrom`, and only the current one is accepted. A write names a
   * moment instead, and passes when nothing changed after it (ADR-005). Host code calls this
   * in-process; it is on neither surface a host hands the wire.
   *
   * @throws ResourceMovedOnError before `fn` runs, when `validFrom` is not the resource's current
   *   one or the resource is deleted; and whatever `lmz.actFor` refuses, an agent principal's own
   *   record among them.
   */
  actUnderClaimsOf<T>(resourceId: string, validFrom: string, principal: string, fn: () => T): T {
    const current = this.#snapshots.currentRecord(resourceId);
    if (!current || current.deleted || current.validFrom !== validFrom) {
      throw new ResourceMovedOnError(resourceId, validFrom, current && !current.deleted ? current.validFrom : undefined);
    }
    return this.#lmz().actFor(current.recordedClaims, principal, fn);
  }

  /**
   * What an app's `onNewOntologyVersion` is handed when `version` installs here: a page's tree
   * calls, its `read`, `queryCurrent` and `transaction`, its `at`, and the root's id, each call run as this host's
   * system principal. Host code calls it in-process; it is on neither surface a host hands the
   * wire. A Galaxy builds its own tree through it, so the platform's nodes and an app's come from
   * the same calls.
   */
  newOntologyVersionContext(version: string): NewOntologyVersionContextTarget {
    return new NewOntologyVersionContextTarget({
      tree: () => this.#orgTree,
      gate: (pinned) => this.#gateClientOp(pinned, () => []) as OntologyStaleError | null,
      firstRecordedClaims: (resourceId) => this.#snapshots.firstRecordedClaims(resourceId),
      asSystemPrincipal: (fn) => this.#lmz().asSystemPrincipal(fn),
      hostName: () => this.#hostName() ?? '',
      bindingName: () => this.#lmz().bindingName ?? '',
    }, version);
  }

  /** Read a resource (DAG read-permission enforced in `Snapshots.read`) and RETURN it — the framework
   *  fires the value back to the originating client's `callAsync`; a permission/not-found
   *  throw propagates → `callAsync` rejects. Logged for server-side observability, then re-thrown:
   *  a refusal as a warning, since the caller hears it as its answer, and anything else as an error. */
  doRead(resourceId: string): Snapshot | null {
    try {
      return this.#snapshots.read(resourceId);
    } catch (err) {
      const log = debug('nebula.Resources.doRead');
      if (isRefusal(err)) log.warn('read refused', { resourceId, error: err });
      else log.error('handler threw', { resourceId, error: err });
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  /**
   * A query's current results, for host code that must converge on an existing row before it
   * writes: a node invite keeps one `_InviteStatus` row for each address and node. It is a query's
   * own evaluation, so it names a node and needs an index to look up as a query does, and it reads
   * every page in one synchronous turn, so nothing is written between them. Read-only, with no
   * permission check of its own: the write that follows goes through `doTransaction`'s ordinary
   * checks, and a read of the values through `doRead`. It reads through `queryCurrent`'s clause,
   * and is the one reader of the engine that makes no `read` check ({@link #readerOf}).
   */
  findCurrent(query: QueryDescriptor): Array<{ resourceId: string; nodeId: string }> {
    const { query: stored, compiled } = this.#compileRead('current', query);
    const found: Array<{ resourceId: string; nodeId: string }> = [];
    let cursor: string | undefined;
    do {
      const page = this.#readPage(stored, compiled, cursor);
      for (const row of page.rows) found.push({ resourceId: row.resourceId as string, nodeId: row.nodeId as string });
      cursor = page.cursor;
    } while (cursor);
    return found;
  }

  /**
   * A page of `queryCurrent`'s read: the current resources `query` names. It refuses a filter
   * that names `meta.latest` or `meta.deleted` anywhere, writes `{ 'meta.latest': true,
   * 'meta.deleted': false }` into the filter's top level, and reads that as {@link #queryOnce} does.
   */
  doQueryCurrent(query: QueryDescriptor, cursor?: string): QueryPage {
    const read = this.#compileRead('current', query);
    return this.#queryOnce(read, this.#readerOf(read.query), cursor);
  }

  /** A page of `queryLatest`'s read: each resource's latest snapshot, a tombstone or not. */
  doQueryLatest(query: QueryDescriptor, cursor?: string): QueryPage {
    const read = this.#compileRead('latest', query);
    return this.#queryOnce(read, this.#readerOf(read.query), cursor);
  }

  /** A page of `queryDeleted`'s read: each deleted resource, as its tombstone. */
  doQueryDeleted(query: QueryDescriptor, cursor?: string): QueryPage {
    const read = this.#compileRead('deleted', query);
    return this.#queryOnce(read, this.#readerOf(read.query), cursor);
  }

  /**
   * A page of `querySnapshots`' read: every snapshot the filter matches, past versions and
   * tombstones among them. It writes no clause, so the filter decides everything, and refuses no
   * path.
   */
  doQuerySnapshots(query: QueryDescriptor, cursor?: string): QueryPage {
    const read = this.#compileRead('snapshots', query);
    return this.#queryOnce(read, this.#readerOf(read.query), cursor);
  }

  /**
   * `query` as `call` reads it: the call's clause written into its filter ({@link storedFormOf}),
   * compiled. Throws the refusal of a filter that names a path the clause fixes, and the engine's
   * refusal of the query, before anyone is asked whether they read it.
   */
  #compileRead(call: ReadCall, query: QueryDescriptor): Read {
    const stored = storedFormOf(call, query);
    return { query: stored, compiled: this.#compile(stored) };
  }

  /**
   * The caller, as a reader of `query`'s result, or `undefined` when they do not read it: the one
   * check each query and subscribe entry makes before it reads, and a catch-up makes for each
   * query it names. The caller is
   * `callContext.originAuth`, and its verdict over the host is {@link hasDominionOverHost},
   * computed now. A caller with no claims is refused. A read of the tree's own nodes asks no grant
   * ({@link #readsQuery}).
   */
  #readerOf(query: QueryDescriptor): Reader | undefined {
    const reader = this.#callReader();
    return this.#readsQuery(query, reader.sub, reader.dominion) ? reader : undefined;
  }

  /** The caller of the call in flight, with its verdict over this host, {@link hasDominionOverHost}. */
  #callReader(): Reader {
    const auth = this.#lmz().callContext.originAuth;
    // Plain: the Gateway lets no unauthenticated call in, so this is a bug, never a refusal.
    if (!auth?.sub) throw new Error('Authentication required');
    return { sub: auth.sub, dominion: hasDominionOverHost(auth.claims as unknown as AuthClaims, this.#hostName()) };
  }

  /**
   * A page of a read for `reader`, read once: each result's snapshot as it stood when the read
   * began, about {@link QUERY_PAGE_BYTES} of them, and a cursor when another page follows. It
   * registers nothing, so it counts toward no type's live queries.
   *
   * A caller who is no reader of the query is answered no snapshots and the query's node in
   * `deniedNodes`: a grant reaches everything beneath its node, so the one check decides every
   * result. Each page is its own request, checked again, and reads the subtree as it stood when
   * the read began ({@link #readSubtree}).
   */
  #queryOnce(read: Read, reader: Reader | undefined, cursor?: string): QueryPage {
    const { query, compiled } = read;
    if (compiled.access === 'scan' && cursor == null) this.#logScan(query, canonicalQueryHash(query), { once: true });
    if (!reader) return { snapshots: [], deniedNodes: [query.nodeId] };
    return this.#pageOf(this.#readPage(query, compiled, cursor, reader));
  }

  /** A page as its reader receives it: each stored row as its snapshot, beside its id. */
  #pageOf(page: PageRead): QueryPage {
    return {
      ...(page.moment === undefined ? {} : { moment: page.moment }),
      snapshots: page.rows.map((row) => ({ resourceId: row.resourceId as string, ...snapshotOfRow(row) })),
      ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
    };
  }

  /**
   * One page of a query's result, each row as it stood at the moment the read began, with no
   * permission check: every caller checks first, or is host code reading its own rows.
   *
   * - **The read's order is its plan's** ({@link #readPlan}): an index's columns the filter does
   *   not hold to one value, then the resource id. A read through the node index binds only the
   *   nodes from the cursor's on.
   * - **A first page carries the rows it reads as stored,** which is how they stand at its moment.
   * - **A later page carries a row from its index only where the stored row is the row as it
   *   stood when the read began** ({@link STORED_AS_IT_STOOD}). Every row it reads counts toward
   *   the page, carried or not, so a page whose rows were all written since it began still fills.
   * - **The second pass carries what was written since,** once something was. For each resource
   *   of the type written after the read's moment, it reads the version the read began with
   *   ({@link #versionAt}), and carries it where it then matched the filter, sat under the query's
   *   node and falls in this page's stretch of the order. So a resource moved behind or ahead of
   *   the read arrives once, and one created since arrives in no page.
   * - **Every page reads one set of nodes**, the query's subtree as it stood when the read began
   *   ({@link #readSubtree}). A read of the tree's own nodes applies no subtree.
   * - **A batch bounds the page by `options`** ({@link ReadPageOptions}): a moment to begin at
   *   other than the latest, and what the page may still carry and read. Such a page can stop
   *   before its first row, and then carries nothing.
   *
   * A result that left while the read ran is answered as it stood when the read began.
   */
  #readPage(query: QueryDescriptor, compiled: CompiledQuery, cursorText?: unknown, reader?: Reader, options: ReadPageOptions = {}): PageRead {
    const fields = this.#queryRow(query.typeName).fields!;
    const plan = this.#readPlan(query, compiled, fields);
    const latest = this.#snapshots.latestMoment();
    // A read begun at an earlier moment than the latest reads its first page as a later page
    // does, from no place in the order.
    const from: { moment: string; at?: Position; bytes: number } | undefined = cursorText == null
      ? (options.began !== undefined && options.began !== latest ? { moment: options.began, bytes: 0 } : undefined)
      : this.#parseCursor(cursorText, plan, latest);
    // A host nothing has written holds no rows, so the end of time reads them all as they are.
    const moment = from?.moment ?? latest ?? END_OF_TIME;
    const subtree = query.typeName === ORG_NODE_TYPE ? undefined : this.#readSubtree(query.nodeId, from?.moment, reader, options.treeAt);
    const inSubtree = subtree && new Set(subtree);

    const nodesFrom = plan.byNode && from?.at ? ' WHERE value >= ?' : '';
    const params: unknown[] = [
      ...(from ? [moment, moment, moment] : []), ...compiled.params,
      ...(subtree ? [JSON.stringify(subtree)] : []), ...(nodesFrom ? [from!.at!.keys[0]] : []),
    ];
    let resume = '';
    if (from?.at) {
      if (!plan.byNode && plan.keys.length > 0 && from.at.keys[0] !== null) {
        resume += ` AND ${plan.keys[0]} >= ?`;
        params.push(from.at.keys[0]);
      }
      const after = placeAfter(plan.keys, from.at);
      resume += ` AND ${after.sql}`;
      params.push(...after.params);
    }
    const scan = this.#ctx.storage.sql.exec(
      `SELECT ${SNAPSHOT_COLUMNS}${plan.keys.map((key, i) => `, ${key} AS k${i}`).join('')}, ${from ? STORED_AS_IT_STOOD : '1'} AS carry
         FROM Snapshots INDEXED BY "${plan.index}"
        WHERE ${compiled.where}${subtree ? ` AND nodeId IN (SELECT value FROM json_each(?)${nodesFrom})` : ''}${resume}
        ORDER BY ${[...plan.keys, 'resourceId'].join(', ')}`,
      ...params,
    );
    const rows: PageRead['rows'] = [];
    const budgetBytes = options.bytes ?? QUERY_PAGE_BYTES;
    const budgetRows = options.rows ?? Infinity;
    const mustTake = options.mustTake ?? true;
    let bytes = 0;
    let counted = 0;
    let scanned = 0;
    let last: Position | undefined;
    let full = false;
    for (const row of scan) {
      const size = (row.value as string).length;
      if ((last !== undefined || !mustTake) && (counted + size > budgetBytes || scanned >= budgetRows)) { full = true; break; }
      scanned++;
      counted += size;
      if (row.carry) { rows.push(row); bytes += size; }
      last = { keys: plan.keys.map((_, i) => row[`k${i}`] as PositionValue), id: row.resourceId as string };
    }
    if (full && last === undefined) return { rows: [], scanned, bytes: 0, stoppedBeforeStart: true };

    if (from && latest !== undefined && latest > moment) {
      const clause = { sql: compiled.where, params: compiled.params };
      const stretch = { keys: plan.keys, after: from.at, upTo: full ? last : undefined };
      for (const resourceId of this.#snapshots.resourcesWrittenSince(query.typeName, moment)) {
        scanned++;
        const then = this.#versionAt(resourceId, moment, clause, inSubtree, stretch);
        if (then) { rows.push(then); bytes += (then.value as string).length; }
      }
    }

    const sent = (from?.bytes ?? 0) + bytes;
    if ((from?.bytes ?? 0) <= LARGE_QUERY_BYTES && sent > LARGE_QUERY_BYTES) {
      debug('nebula.Resources.query').warn('large query read', {
        instanceName: this.#lmz().instanceName, typeName: query.typeName, nodeId: query.nodeId, bytes: sent,
      });
    }
    const state: CursorState | undefined = full ? { moment, index: plan.index, at: last!, bytes: sent } : undefined;
    return {
      ...(latest === undefined && !from ? {} : { moment }),
      rows,
      ...(state ? { cursor: JSON.stringify(state) } : {}),
      scanned,
      bytes,
    };
  }

  /**
   * The nodes every page of a read takes rows from: the query's subtree as it stood when the read
   * began. A first page reads today's tree, and a later page the tree at its cursor's moment
   * (`began`), so a change to the tree's shape between two pages moves no node into or out of the
   * read; a subscriber hears of it by its own push. A node that has since left the query's subtree
   * stays only where `reader` holds `read` at it now, asked as it is asked at the query's node.
   * Host code reading its own rows passes no reader, and keeps every node.
   */
  #readSubtree(
    nodeId: string, began: string | undefined, reader: Reader | undefined,
    treeAt: (moment: string) => OrgTreeView | undefined = (moment) => this.#treeAt(moment),
  ): string[] {
    const today = this.#orgTree.nodesAtOrBelow(nodeId) ?? [nodeId];
    if (began === undefined) return today;
    const then = [...this.#subtreeIn(treeAt(began), nodeId)];
    if (!reader) return then;
    const now = new Set(today);
    return then.filter((node) => now.has(node) || this.#readsNode(node, reader.sub, reader.dominion));
  }

  /**
   * A resource's snapshot as it stood at `moment`: the newest written at or before it. That
   * snapshot was the resource's latest then, so it reads as
   * {@link AS_LATEST_COLUMNS}, each column under its stored name, so a compiled clause runs on it
   * unchanged. The row answers whether it held each of `clauses` as `m0`, `m1` and on: one read by
   * key for every query of its type.
   */
  #latestBefore(resourceId: string, moment: string, clauses: readonly CompiledWhere[]): Record<string, SqlStorageValue> | undefined {
    return this.#asLatest(resourceId, moment, clauses, 1)[0];
  }

  /**
   * The snapshots a commit at `moment` moved `resourceId` between, as {@link #latestBefore} reads
   * each, with whether each held `clause` as `m0`: the one written at `moment`, and the one before
   * it. One read by key for both.
   */
  #aroundCommit(resourceId: string, moment: string, clause: CompiledWhere): { before?: Record<string, SqlStorageValue>; after?: Record<string, SqlStorageValue> } {
    const [first, second] = this.#asLatest(resourceId, moment, [clause], 2);
    return first && (first.validFrom as string) < moment ? { before: first, after: first } : { before: second, after: first };
  }

  /**
   * The newest `limit` snapshots of a resource written at or before `moment`, newest first, with
   * whether each held each of `clauses` as `m0`, `m1` and on, 1 for a clause with no SQL.
   */
  #asLatest(resourceId: string, moment: string, clauses: readonly CompiledWhere[], limit: number): Record<string, SqlStorageValue>[] {
    const matches = clauses.map((clause, i) => `, ${clause.sql ? `(${clause.sql})` : '1'} AS m${i}`).join('');
    return this.#ctx.storage.sql.exec(
      `SELECT *${matches} FROM (
         SELECT ${AS_LATEST_COLUMNS}
           FROM Snapshots WHERE resourceId = ? AND validFrom <= ? ORDER BY validFrom DESC LIMIT ${limit})`,
      ...clauses.flatMap((clause) => clause.params), resourceId, moment,
    ).toArray();
  }

  /** Where a resource sat at `moment`: its node, type and version, read with no value. */
  #placeAt(resourceId: string, moment: string): Record<string, SqlStorageValue> | undefined {
    return this.#ctx.storage.sql.exec(
      'SELECT resourceId, nodeId, typeName, validFrom, deleted FROM Snapshots WHERE resourceId = ? AND validFrom <= ? ORDER BY validFrom DESC LIMIT 1',
      resourceId, moment,
    ).toArray()[0];
  }

  /**
   * The index a query's pages read through, and their order: the index's columns the filter does
   * not hold to one value, then the resource id. Every partial index ends in `deleted`, so a read
   * of the latest snapshots orders by it, and a read that holds it to one value does not.
   *
   * - **An app's index** where the query compiled to one.
   * - **The tree's own nodes,** through `idx_Snapshots_orgNodes` by node id, for a read of the
   *   latest ones. That index's key opens with the id, so `deleted` adds nothing to the order.
   * - **The table's key** for a filter that names `resourceId`, and for any other read of the
   *   tree's nodes that does not scan.
   * - **`idx_Snapshots_node`** for a scan of the latest snapshots, by node.
   * - **`idx_Snapshots_written`** for any other scan.
   *
   * The table's key and `idx_Snapshots_written` hold several snapshots of one resource, so
   * `validFrom` joins the order for them, and a cursor names one row.
   */
  #readPlan(query: QueryDescriptor, compiled: CompiledQuery, fields: NonNullable<OntologyVersionRow['fields']>): ReadPlan {
    const loose = (columns: string[]) => columns.filter((column) => !compiled.held.includes(column));
    if (compiled.access === 'index') {
      const index = compiled.index!;
      const keys = index.fields.map((field) => resolveField(fields, query.typeName, field).sql);
      return { index: compileIndex(fields, index).name, keys: loose([...keys, 'deleted']), byNode: false };
    }
    if (query.typeName === ORG_NODE_TYPE && compiled.latest) return { index: 'idx_Snapshots_orgNodes', keys: [], byNode: false };
    if (compiled.access === 'key' || query.typeName === ORG_NODE_TYPE) {
      return { index: PRIMARY_KEY, keys: loose(['resourceId', 'validFrom']), byNode: false };
    }
    if (compiled.latest) return { index: 'idx_Snapshots_node', keys: ['nodeId', ...loose(['deleted'])], byNode: true };
    return { index: 'idx_Snapshots_written', keys: loose(['validFrom']), byNode: false };
  }

  /**
   * The version a read began with, for one resource written since: its snapshot as it stood at
   * `moment` ({@link #latestBefore}, which can be the one written at `moment`), when it then
   * matched `clause` under the query's node, or anywhere when `inSubtree` is absent; and, given
   * `stretch`, only when its place in the read's order then fell after `stretch.after`, where it
   * names one, and no later than `stretch.upTo`.
   */
  #versionAt(
    resourceId: string, moment: string, clause: CompiledWhere, inSubtree: Set<string> | undefined,
    stretch?: { keys: string[]; after?: Position; upTo?: Position },
  ): Record<string, SqlStorageValue> | undefined {
    const terms = [clause.sql || '1'];
    const params: unknown[] = [...clause.params];
    if (stretch) {
      if (stretch.after) {
        const after = placeAfter(stretch.keys, stretch.after);
        terms.push(after.sql);
        params.push(...after.params);
      }
      if (stretch.upTo) {
        const past = placeAfter(stretch.keys, stretch.upTo);
        terms.push(`NOT ${past.sql}`);
        params.push(...past.params);
      }
    }
    const row = this.#latestBefore(resourceId, moment, [{ sql: terms.join(' AND '), params: params as CompiledWhere['params'] }]);
    if (!row?.m0 || (inSubtree && !inSubtree.has(row.nodeId as string))) return undefined;
    return row;
  }

  /**
   * A cursor this host made for this read, or a refusal naming why it cannot be continued: it is
   * not one the host made; the read's index changed; or it names a moment after the host's latest,
   * or one before a wipe. Its node is only where the read goes on from: every page reads the
   * query's subtree as it stood at the cursor's moment ({@link #readSubtree}).
   */
  #parseCursor(text: unknown, plan: ReadPlan, latest: string | undefined): CursorState {
    const refuse = (why: string): never => { throw new QueryError(`${why}. Read the query again from its start`, 'cursor'); };
    let state: Partial<CursorState> | undefined;
    try { state = typeof text === 'string' ? JSON.parse(text) : undefined; } catch { state = undefined; }
    const isValue = (v: unknown): boolean => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
    if (!state || typeof state !== 'object'
      || typeof state.moment !== 'string' || !MOMENT_SHAPE.test(state.moment)
      || typeof state.index !== 'string'
      || typeof state.bytes !== 'number' || !Number.isFinite(state.bytes) || state.bytes < 0
      || !state.at || typeof state.at !== 'object' || typeof state.at.id !== 'string' || state.at.id === ''
      || !Array.isArray(state.at.keys) || state.at.keys.length !== plan.keys.length || !state.at.keys.every(isValue)) {
      refuse('This query\'s cursor is not one this host made');
    }
    const cursor = state as CursorState;
    if (cursor.index !== plan.index) refuse('The index this query reads through changed while it was read');
    if (latest === undefined || cursor.moment > latest) refuse('This query\'s cursor names a moment after this host\'s latest');
    const oldest = this.#snapshots.oldestMoment();
    if (oldest === undefined || cursor.moment < oldest) refuse('This host\'s data was reset while the query was read');
    return cursor;
  }

  /**
   * Whether `sub` holds `read` at a query's node, the one check a query makes: a grant reaches
   * every node beneath its own, so it covers every result. `dominion` is the caller's verdict over
   * the host: computed live for a one-time read, stored on the row for a subscription. Logs the
   * check.
   */
  #readsNode(nodeId: string, sub: string, dominion: boolean): boolean {
    debug('nebula.Resources.query').debug('read checked', { instanceName: this.#lmz().instanceName, sub, nodeId });
    return this.#orgTree.evaluatePermissions([nodeId], 'read', sub, dominion).allowed.size > 0;
  }

  /**
   * Whether `sub` reads a query's result. A query of the tree's own nodes is read by anyone the
   * host admits (ADR-008), with no grant and at whatever node it names: the tree is how a member
   * finds where they hold anything. That is `_OrgNode` alone, never every platform type, so an
   * `_InviteStatus` asks `read` at its node like an app's own types.
   */
  #readsQuery(query: QueryDescriptor, sub: string, dominion: boolean): boolean {
    return query.typeName === ORG_NODE_TYPE || this.#readsNode(query.nodeId, sub, dominion);
  }

  /** The tree as it stands, built from copies of today's nodes, so the tree's own view is untouched
   *  and nothing written after the build changes it. */
  #currentTree(): OrgTreeView {
    const nodes: OrgNodes = {};
    for (const { nodeId, value } of this.#snapshots.currentNodes()) nodes[nodeId] = { value: value as OrgNodeValue };
    return buildOrgTreeView(nodes);
  }

  /**
   * The tree as it stood at `moment`, or, with `justBefore`, ahead of a change made at `moment`:
   * today's nodes with each node written since put back as it was, read by its key, so the cost
   * follows the nodes changed and never the tree's size in history. Built from copies; the tree's
   * own view is untouched. `undefined` when no node was written since, and today's tree serves.
   */
  #treeAt(moment: string, justBefore = false): OrgTreeView | undefined {
    const written = this.#snapshots.resourcesWrittenSince(ORG_NODE_TYPE, moment, justBefore);
    if (written.length === 0) return undefined;
    const nodes: OrgNodes = {};
    for (const { nodeId, value } of this.#snapshots.currentNodes()) nodes[nodeId] = { value: value as OrgNodeValue };
    for (const nodeId of written) {
      const value = this.#snapshots.nodeValueAt(nodeId, moment, justBefore);
      if (value === undefined) delete nodes[nodeId];
      else nodes[nodeId] = { value: value as OrgNodeValue };
    }
    return buildOrgTreeView(nodes);
  }

  /** `nodeId` and every node beneath it in `view`, or in today's tree when `view` is absent;
   *  empty when that tree does not hold `nodeId`. */
  #subtreeIn(view: OrgTreeView | undefined, nodeId: string): Set<string> {
    if (!view) return new Set(this.#orgTree.nodesAtOrBelow(nodeId) ?? []);
    return nodeOf(view, nodeId) ? new Set([nodeId, ...getNodeDescendants(view, nodeId)]) : new Set();
  }

  /** The ids of a type's latest rows at `nodes`, read from `idx_Snapshots_node` alone. */
  #idsAt(typeName: string, nodes: readonly string[]): string[] {
    return this.#ctx.storage.sql.exec<{ resourceId: string }>(
      `SELECT resourceId FROM Snapshots INDEXED BY idx_Snapshots_node WHERE ${IN_SUBTREE} AND typeName = ? AND ${LATEST_ROW_SQL}`,
      JSON.stringify(nodes), typeName,
    ).toArray().map((row) => row.resourceId);
  }

  /**
   * The latest rows of `query`'s type that sit at `nodes`, each with whether it matches the
   * query's filter as `m0`, as {@link #latestBefore} names it, through `idx_Snapshots_node`: what a
   * change to the tree's shape moves. A tombstone is among them, and the query's filter decides
   * whether it matches.
   */
  #rowsAt(query: QueryDescriptor, clause: CompiledWhere, nodes: readonly string[]): Array<Record<string, SqlStorageValue>> {
    if (nodes.length === 0) return [];
    return this.#ctx.storage.sql.exec(
      `SELECT ${SNAPSHOT_COLUMNS}, ${clause.sql ? `(${clause.sql})` : '1'} AS m0
         FROM Snapshots INDEXED BY idx_Snapshots_node
        WHERE ${IN_SUBTREE} AND typeName = ? AND ${LATEST_ROW_SQL}`,
      ...clause.params, JSON.stringify(nodes), query.typeName,
    ).toArray();
  }

  /**
   * Register a resource subscriber and answer what it may see: the current snapshot to a reader, or
   * `null` for an id nothing holds yet, whose row stays so its create is pushed, beside the host's
   * latest moment, which the row and the read share since both happen in one synchronous turn.
   * `{ deniedNodes: [nodeId] }` goes to one who cannot read it, which registers nothing and which their
   * Client turns into a `PermissionDeniedError` naming the node (ADR-008, ADR-026). A refused
   * subscribe ({@link Subscriptions.subscribeResource} says which refuse) throws, logged as a
   * warning, since the caller's request is what it reports.
   *
   * **Its guard is authentication plus the read evaluation this answer and every update run.**
   */
  doSubscribe(resourceType: string, resourceId: string, clientAddress: string): SubscribeAnswer {
    const outcome = this.#subscriptions.subscribeResource(resourceType, resourceId, clientAddress);
    if ('refused' in outcome) {
      // A warning, not an error: the caller asked for a row of another type, which it hears as its
      // call's result, and an error line would raise a Workers Issue for it.
      debug('nebula.Resources.doSubscribe').warn('subscribe refused', {
        clientAddress, resourceType, resourceId, reason: outcome.refused,
      });
      throw new InvalidArgumentError(outcome.refused);
    }
    // Marker: one per resource subscribe this host answers, stamped with the client and whether it
    // was denied, which tests count to see what a Client sent.
    debug('nebula.Resources.subscribers').debug('subscribe-resource', {
      event: 'subscribe-resource', resourceId, clientAddress, denied: 'deniedNodes' in outcome,
    });
    if ('deniedNodes' in outcome) return { deniedNodes: outcome.deniedNodes };
    const moment = this.#snapshots.latestMoment();
    return moment === undefined ? { snapshot: outcome.snapshot } : { snapshot: outcome.snapshot, moment };
  }

  // ─── Query subscriptions ───────────────────────────────────────────

  /**
   * `subscribeCurrent`'s work: register a subscriber of the current resources `query` names, and
   * answer the first page of its result. It refuses a filter that names `meta.latest` or
   * `meta.deleted` anywhere, and writes `{ 'meta.latest': true, 'meta.deleted': false }` into the
   * filter's top level, so the row holds that stored form and every push names its hash.
   * {@link #subscribe} says what a subscription answers and refuses.
   */
  doSubscribeCurrent(query: QueryDescriptor, clientAddress: string): QueryPage {
    const read = this.#compileSubscription('current', query, clientAddress);
    return this.#subscribe(read, this.#readerOf(read.query), clientAddress);
  }

  /** `subscribeLatest`'s work: {@link doSubscribeCurrent} of each resource's latest snapshot. */
  doSubscribeLatest(query: QueryDescriptor, clientAddress: string): QueryPage {
    const read = this.#compileSubscription('latest', query, clientAddress);
    return this.#subscribe(read, this.#readerOf(read.query), clientAddress);
  }

  /** `subscribeDeleted`'s work: {@link doSubscribeCurrent} of each deleted resource, as its tombstone. */
  doSubscribeDeleted(query: QueryDescriptor, clientAddress: string): QueryPage {
    const read = this.#compileSubscription('deleted', query, clientAddress);
    return this.#subscribe(read, this.#readerOf(read.query), clientAddress);
  }

  /** {@link #compileRead} for a subscription, logging the refusal it throws as the caller's. */
  #compileSubscription(call: ReadCall, query: QueryDescriptor, clientAddress: string): Read {
    try {
      return this.#compileRead(call, query);
    } catch (err) {
      debug('nebula.Resources.query').warn('query rejected', {
        clientAddress, typeName: query?.typeName, queryHash: hashOrEmpty(call, query), error: err,
      });
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  /**
   * The engine's subscription, which only the subscribe entries call: register a subscriber of
   * `read`'s query and answer the first page of its result. Every filter an entry sends says
   * `'meta.latest': true`, so the subscription holds one row for each resource. The row it
   * registers, and the hash every push names, are of the query as its call stored it. The row
   * and the page are written and read in one synchronous turn, so the page is as of the moment
   * the row records, and every commit after it is pushed to the tab, which holds those pushes
   * until its read ends. Later pages come through the query call with each page's cursor.
   *
   * **A subscribe never fails for permissions.** A caller who is no reader of the query's node is
   * answered no results and the node in `deniedNodes`, and holds no row: one it held from before
   * goes, since a reconnect after its admin bit was taken away re-subscribes, and the old row
   * still carries that bit. A query is refused for what it is: a filter the engine refuses, one
   * no index can look up, a node the tree does not hold, or one more distinct query than its type
   * may have at that node. A refusal throws and registers nothing.
   */
  #subscribe(read: Read, reader: Reader | undefined, clientAddress: string): QueryPage {
    const { query, compiled } = read;
    const log = debug('nebula.Resources.query');
    const queryHash = canonicalQueryHash(query);
    if (!reader) {
      this.removeQuerySubscriber(queryHash, clientAddress);
      return { snapshots: [], deniedNodes: [query.nodeId] };
    }
    const pastCap = this.#pastCap(query, queryHash);
    if (pastCap) {
      log.warn('query rejected', { clientAddress, typeName: query.typeName, queryHash, error: pastCap });
      throw pastCap;
    }
    if (compiled.access === 'scan') this.#logScan(query, queryHash);
    this.#registerQuery(query, queryHash, clientAddress);
    return this.#pageOf(this.#readPage(query, compiled));
  }

  /**
   * Write the caller's row for a query. The roster goes to the query's watchers only when this
   * `sub` was not among its subscribers before: a reconnect or a second tab changes nothing a
   * watcher sees, so it sends nothing.
   */
  #registerQuery(query: QueryDescriptor, queryHash: string, clientAddress: string): number {
    const { isNewSub, rowsWritten } = this.#subscriptions.registerQuery(query, clientAddress);
    debug('nebula.Resources.subscribers').debug('subscribe', {
      event: 'subscribe', queryHash, clientAddress, mode: isNewSub ? 'broadcast' : 'noop',
    });
    if (isNewSub) this.#broadcastRoster(queryHash);
    return rowsWritten;
  }

  /** Log a query whose first read scans its type at its node: a filter no index serves. */
  #logScan(query: QueryDescriptor, queryHash: string, extra?: { once: true }): void {
    debug('nebula.Resources.query').info('query scans', {
      instanceName: this.#lmz().instanceName, typeName: query.typeName, queryHash, allowScan: query.allowScan === true, ...extra,
    });
  }

  /** The refusal a query meets when no row holds it yet and its type already has the most
   *  different live queries it may at the query's node; `undefined` otherwise. */
  #pastCap(query: QueryDescriptor, queryHash: string): Error | undefined {
    if (this.#subscriptions.hasQuery(queryHash)) return undefined;
    if (this.#subscriptions.distinctQueriesAt(query.typeName, query.nodeId) < MAX_LIVE_QUERIES_PER_TYPE) return undefined;
    // No `retryable`: only the page closing another query at this node helps.
    return createQuotaExceededError(
      `${query.typeName} already has ${MAX_LIVE_QUERIES_PER_TYPE} different live queries at this node, which is the most a type may have at one node. ` +
      'Filter one of them further in the page', false);
  }

  /**
   * One page of a catch-up for the caller's queries, as `ResourcesRequests.catchUp` describes it.
   *
   * - **Each query is checked before anything is read.** It must compile, the caller must hold
   *   `read` at its node unless it asks for the tree's own nodes, which every caller the host
   *   admits reads, and the host must answer from its moment: one absent, earlier than the
   *   host's oldest, or later than its latest is answered `readWhole`. A request whose queries all
   *   fail reads no row of `Snapshots`.
   * - **Each request writes a query's row** where it is absent, under the cap a subscribe meets,
   *   or where the caller's `sub` or dominion verdict differs from the row's, so a row reaped
   *   between two pages comes back.
   * - **The page reads what was written after the earliest moment named,** one read of
   *   `idx_Snapshots_written` per type named ({@link WRITTEN_SINCE}), merged by moment, and ends at
   *   the end of the first moment past about {@link QUERY_PAGE_BYTES} of what it read, each
   *   version's size read by its key. Each query's patch comes from each resource written
   *   in between, read by key at the query's moment and at the page's, and tested against its
   *   filter and its node through the tree as it stood at each.
   * - **A change to the tree's shape in the gap moves results nobody wrote:** what sits at a node
   *   that came under a query's node enters, and what sits at one that left leaves. Past a page's
   *   size of them, the query is answered `readWhole`.
   * - **A resource named by id is answered only on the page with no `hasMore`,** whose moment is
   *   the host's latest, so the version answered is the current one and `read` at its node is the
   *   check, as a subscribe's. An earlier page's version could sit at a node the caller cannot
   *   read today. {@link #catchUpResource} says what each is answered.
   */
  doCatchUp(requests: CatchUpRequest[], clientAddress: string): CatchUpPage {
    const auth = this.#lmz().callContext.originAuth;
    // Plain: the Gateway lets no unauthenticated call in, so this is a bug, never a refusal.
    if (!auth?.sub) throw new Error('Authentication required');
    if (!Array.isArray(requests)) throw new QueryError('A catch-up names its queries in a list');
    const log = debug('nebula.Resources.catchUp');
    const latest = this.#snapshots.latestMoment();
    const oldest = this.#snapshots.oldestMoment();
    const queries: Record<string, CatchUpEntry> = {};
    const behind: Array<{ queryHash: string; query: QueryDescriptor; moment: string; clause: CompiledWhere }> = [];
    const byId: Array<{ resourceId: string; validFrom?: string; readOnce?: true }> = [];
    for (const request of requests) {
      if (isResourceRequest(request)) {
        if (typeof request.resourceId === 'string' && request.resourceId !== '') byId.push(request);
        else log.warn('a catch-up named a resource with no id', { clientAddress });
        continue;
      }
      const query = request?.query;
      let queryHash: string;
      try {
        queryHash = canonicalQueryHash(query);
      } catch (error) {
        log.warn('a catch-up named a query that does not hash', { clientAddress, error });
        continue;
      }
      let clause: CompiledWhere;
      try {
        // A subscription's row holds its query as the call stored it, with `'meta.latest': true`
        // at the filter's top level, and a catch-up names it so. One that does not would be
        // registered as a query no subscribe call makes.
        if ((query.filter as Record<string, unknown> | undefined)?.['meta.latest'] !== true) {
          throw new QueryError("A catch-up names each query as its subscription stored it, so its filter holds 'meta.latest': true at its top level", 'filter');
        }
        this.#compile(query);
        clause = compileWhere(this.#queryRow(query.typeName).fields ?? {}, query.typeName, query.filter);
      } catch (error) {
        // A query at a node deleted while its tab was away is denied, as the delete's own push
        // tells a tab that was there, so the tab asks again once the node is back.
        if (typeof query?.nodeId === 'string' && this.#snapshots.latestRow(query.nodeId)?.deleted) {
          queries[queryHash] = { deniedNodes: [query.nodeId] };
          this.removeQuerySubscriber(queryHash, clientAddress);
          continue;
        }
        queries[queryHash] = { refused: error instanceof Error ? error : new Error(String(error)) };
        continue;
      }
      const reader = this.#readerOf(query);
      if (!reader) {
        queries[queryHash] = { deniedNodes: [query.nodeId] };
        this.removeQuerySubscriber(queryHash, clientAddress);
        continue;
      }
      const moment = request.moment;
      if (typeof moment !== 'string' || latest === undefined || oldest === undefined || moment < oldest || moment > latest) {
        queries[queryHash] = { readWhole: true };
        continue;
      }
      const row = this.#subscriptions.forQuery(queryHash).find((r) => r.clientAddress === clientAddress);
      const pastCap = row ? undefined : this.#pastCap(query, queryHash);
      if (pastCap) {
        queries[queryHash] = { refused: pastCap };
        continue;
      }
      if (!row || row.sub !== reader.sub || Boolean(row.dominionOverHostAtSubscribe) !== reader.dominion) {
        this.#registerQuery(query, queryHash, clientAddress);
      }
      behind.push({ queryHash, query, moment, clause });
    }

    let moment = latest ?? '';
    let hasMore = false;
    const written = new Map<string, Array<{ resourceId: string; validFrom: string }>>();
    const earliest = behind.reduce<string | undefined>((least, q) => (least === undefined || q.moment < least ? q.moment : least), undefined);
    if (latest !== undefined && earliest !== undefined && earliest < latest) {
      // One read of the index per type, each already in write order, merged here by moment: the
      // page stops at its budget having opened no row past it, and sorts nothing.
      const streams = [...new Set(behind.map((q) => q.query.typeName))].map((typeName) => {
        const rows = this.#ctx.storage.sql.exec<{ resourceId: string; validFrom: string }>(WRITTEN_SINCE, typeName, earliest)[Symbol.iterator]();
        return { typeName, rows, head: rows.next() };
      });
      let bytes = 0;
      let current: string | undefined;
      for (;;) {
        let next: (typeof streams)[number] | undefined;
        for (const stream of streams) {
          if (!stream.head.done && (!next || stream.head.value.validFrom < next.head.value!.validFrom)) next = stream;
        }
        if (!next) break;
        const row = next.head.value!;
        if (current !== undefined && row.validFrom !== current && bytes > QUERY_PAGE_BYTES) {
          moment = current;
          hasMore = true;
          break;
        }
        current = row.validFrom;
        bytes += this.#ctx.storage.sql.exec<{ size: number }>(
          'SELECT length(value) AS size FROM Snapshots WHERE resourceId = ? AND validFrom = ?', row.resourceId, row.validFrom,
        ).one().size;
        const list = written.get(next.typeName) ?? [];
        list.push({ resourceId: row.resourceId, validFrom: row.validFrom });
        written.set(next.typeName, list);
        next.head = next.rows.next();
      }
    }

    // The tree as it stood at each moment a query names and at the page's, built once each, and
    // only where a node was written since; where none was, today's tree serves.
    const trees = new Map<string, OrgTreeView | undefined>();
    const treeAt = (when: string) => {
      if (!trees.has(when)) trees.set(when, this.#treeAt(when));
      return trees.get(when);
    };
    for (const q of behind) {
      if (q.moment >= moment) {
        queries[q.queryHash] = { patch: {} };
        continue;
      }
      // A read of the tree's own nodes applies no subtree. For every other type a result was in
      // the query's result where its node sat under the query's node at the query's moment, and is
      // in it where its node sits there at the page's moment and in today's tree as well, so a
      // caller is sent nothing at a node that has since left.
      const ofTree = q.query.typeName === ORG_NODE_TYPE;
      const today = this.#subtreeIn(undefined, q.query.nodeId);
      const then = ofTree ? today : this.#subtreeIn(treeAt(q.moment), q.query.nodeId);
      const now = ofTree ? today : this.#subtreeIn(treeAt(moment), q.query.nodeId);
      const wasUnder = (node: string) => ofTree || then.has(node);
      const isUnder = (node: string) => ofTree || (now.has(node) && today.has(node));
      const ids = new Set<string>();
      for (const w of written.get(q.query.typeName) ?? []) if (w.validFrom > q.moment && w.validFrom <= moment) ids.add(w.resourceId);
      const at = (resourceId: string, when: string) => this.#latestBefore(resourceId, when, [q.clause]);
      const inResult = (row: Record<string, SqlStorageValue> | undefined, under: (node: string) => boolean): row is Record<string, SqlStorageValue> =>
        row !== undefined && row.typeName === q.query.typeName && under(row.nodeId as string) && Boolean(row.m0);
      const changes: Change[] = [];
      for (const resourceId of ids) {
        const before = at(resourceId, q.moment);
        const after = at(resourceId, moment);
        const was = inResult(before, wasUnder);
        const is = inResult(after, isUnder);
        if (is && was) changes.push({ resourceId, kind: 'changed', before, after });
        else if (is) changes.push({ resourceId, kind: 'entered', after });
        else if (was) changes.push({ resourceId, kind: 'left' });
      }
      // What sits at a node that came under the query's node, or left it, moved though nothing
      // wrote it. Each is read as it stood at the page's moment, or at the query's for one that
      // left, by its key where it has been written since.
      let movedBytes = 0;
      if (!ofTree) {
        const entered = [...now].filter((node) => today.has(node) && !then.has(node));
        const left = [...then].filter((node) => !isUnder(node));
        for (const current of this.#rowsAt(q.query, q.clause, entered)) {
          const resourceId = current.resourceId as string;
          // One written in the gap was placed above, as changed where it moved here from a node
          // already under the query's node, which a second entry would send whole.
          if (ids.has(resourceId)) continue;
          const row = (current.validFrom as string) <= moment ? current : at(resourceId, moment);
          if (!inResult(row, isUnder)) continue;
          changes.push({ resourceId, kind: 'entered', after: row });
          movedBytes += (row.value as string).length;
        }
        for (const current of this.#rowsAt(q.query, q.clause, left)) {
          const resourceId = current.resourceId as string;
          const row = (current.validFrom as string) <= q.moment ? current : at(resourceId, q.moment);
          if (inResult(row, wasUnder)) changes.push({ resourceId, kind: 'left' });
        }
        // One that sat at such a node and was deleted or moved away after this page's moment has
        // no current row there, and a later page reads it through a tree the node has already
        // left. So it leaves here, found among what was written since the page's moment.
        if (left.length > 0) {
          const leftNodes = new Set(left);
          const gone = new Set(changes.map((c) => c.resourceId));
          for (const resourceId of this.#snapshots.resourcesWrittenSince(q.query.typeName, moment)) {
            if (gone.has(resourceId)) continue;
            const row = at(resourceId, q.moment);
            if (inResult(row, wasUnder) && leftNodes.has(row.nodeId as string)) changes.push({ resourceId, kind: 'left' });
          }
        }
      }
      // A subtree too large for one page is read from the start, in pages, as a first read is.
      if (movedBytes > QUERY_PAGE_BYTES) {
        queries[q.queryHash] = { readWhole: true };
        continue;
      }
      try {
        queries[q.queryHash] = this.patchOf(changes);
      } catch (error) {
        log.warn('a catch-up patch could not be built, so its query reads again', { clientAddress, queryHash: q.queryHash, error });
        queries[q.queryHash] = { readWhole: true };
      }
    }

    const resources: Record<string, CatchUpResourceEntry> = {};
    if (!hasMore) {
      for (const request of byId) {
        const entry = this.#catchUpResource(request, clientAddress);
        if (entry) resources[request.resourceId] = entry;
      }
    }

    log.info('catch-up answered', {
      instanceName: this.#lmz().instanceName, clientAddress, moment, hasMore,
      queries: Object.fromEntries(Object.entries(queries).map(([queryHash, entry]) => [queryHash,
        'patch' in entry ? Object.keys(entry.patch).slice(0, 100) : 'deniedNodes' in entry ? 'denied' : 'readWhole' in entry ? 'readWhole' : 'refused'])),
      resources: Object.fromEntries(byId.slice(0, 100).map(({ resourceId }) => {
        const entry = resources[resourceId];
        return [resourceId, hasMore ? 'later' : !entry ? 'unchanged' : 'patch' in entry ? 'patch' : 'deniedNodes' in entry ? 'denied'
          : 'refused' in entry ? 'refused' : entry.snapshot === null ? 'null' : 'whole'];
      })),
    });
    if (hasMore) return { moment, queries, hasMore: true };
    return byId.length > 0 ? { moment, queries, resources } : { moment, queries };
  }

  /**
   * One resource a catch-up names by id, answered as of now, which is the last page's moment:
   *
   * - **A caller who no longer reads it** is answered its node in `deniedNodes`, and loses its row.
   *   One whose node the tree no longer holds is answered that node the same way.
   * - **One marked to be read once** is answered whole, and leaves no row: the tab keeps no copy of
   *   it to patch.
   * - **Otherwise** the row is written where it is absent, and the resource is answered nothing
   *   when the version named is current, a merge patch from that version when it is kept and
   *   neither is a tombstone, and the whole snapshot, a tombstone included, or `null` otherwise.
   *
   * A refusal the plane does not foresee is answered in `refused`, so the rest of the page goes on.
   */
  #catchUpResource(request: { resourceId: string; validFrom?: string; readOnce?: true }, clientAddress: string): CatchUpResourceEntry | undefined {
    const { resourceId } = request;
    let current: Snapshot | null;
    try {
      current = this.#snapshots.read(resourceId);
    } catch (error) {
      if (error instanceof PermissionDeniedError || error instanceof NodeNotFoundError) {
        if (!request.readOnce) this.#subscriptions.removeResource(resourceId, clientAddress);
        return { deniedNodes: [error.nodeId] };
      }
      return { refused: error instanceof Error ? error : new Error(String(error)) };
    }
    if (request.readOnce) return { snapshot: current };
    this.#subscriptions.registerResource(resourceId, clientAddress);
    if (current === null) return { snapshot: null };
    const named = request.validFrom;
    if (typeof named !== 'string') return { snapshot: current };
    if (current.meta.validFrom === named) return undefined;
    if (!current.meta.deleted) {
      const rows = this.#ctx.storage.sql.exec(
        `SELECT ${SNAPSHOT_COLUMNS} FROM Snapshots WHERE resourceId = ? AND validFrom IN (?, ?)`,
        resourceId, named, current.meta.validFrom,
      ).toArray();
      const before = rows.find((row) => row.validFrom === named);
      const after = rows.find((row) => row.validFrom === current.meta.validFrom);
      const patches = before && after && !before.deleted ? patchesBetween(before, after) : undefined;
      if (patches) return { patch: patches, previousValidFrom: named };
    }
    return { snapshot: current };
  }

  /**
   * One page of a batch, as `ResourcesRequests.sync` describes it. Every value is as of the end
   * moment, the host's latest when the first page was read.
   *
   * - **Each page checks each subscription** against the call's version, the query's compile and
   *   today's grants, before it reads, and answers one that fails denied or refused and drops its
   *   row. A resource named by id is checked at the node it sat at as of the end moment.
   * - **The first page writes the tab's rows**: one for each named subscription that has none, or
   *   whose `sub` or admin verdict differs from the call's, under the cap a subscribe meets, and it
   *   removes each row the call does not name. A query the tab holds from no moment this host
   *   still has is read whole.
   * - **The pages read four parts, in order:** each resource by id, by key at both moments; what
   *   was written after the tab's moment, one read of `idx_Snapshots_written` per type, merged by
   *   moment, type and resource, a resource sent once at its first write; what a node's move took
   *   into or out of a held query; and each query read whole, as {@link #readPage} reads it from
   *   the end moment.
   * - **A value comes only where an admitted subscription holds the resource at the end moment.**
   *   One that left a held query comes as an id in that query's `left`, and one a move brought in
   *   comes only where it sits under the query's node at the end moment or the caller reads its
   *   node now. A patch's base must sit at a node the caller reads now ({@link #netChange}).
   * - **A page stops before its next unit** once it has read {@link SYNC_PAGE_ROWS} rows, or where
   *   the next value would carry it past {@link SYNC_PAGE_BYTES}, after at least one unit, and
   *   hands back a cursor naming where the next page starts.
   *
   * Throws `InvalidArgumentError` for a call the plane cannot answer: no list, one past
   * {@link SYNC_SUBSCRIPTIONS_MAX}, an end moment past the latest or before the tab's moment, or a
   * cursor it did not make.
   */
  doSync(request: SyncRequest, clientAddress: string, versionGate?: (typeName: string | undefined) => Error | null): SyncPage {
    const reader = this.#callReader();
    const refuse = (why: string): never => { throw new InvalidArgumentError(why); };
    if (typeof request !== 'object' || request === null || !Array.isArray(request.subscriptions)) {
      refuse('A batch names every subscription its tab holds at this host, as the list `subscriptions`, which may be empty');
    }
    if (request.subscriptions.length > SYNC_SUBSCRIPTIONS_MAX) {
      refuse(`A batch names at most ${SYNC_SUBSCRIPTIONS_MAX} subscriptions at one host, and this one names ${request.subscriptions.length}`);
    }
    const isMoment = (value: unknown): value is string => typeof value === 'string' && MOMENT_SHAPE.test(value);
    const tabMoment = request.moment;
    if (tabMoment !== undefined && !isMoment(tabMoment)) refuse('A batch names its tab\'s moment at this host as a moment this host answered, or names none');
    const latest = this.#snapshots.latestMoment();
    const oldest = this.#snapshots.oldestMoment();
    const first = request.cursor === undefined;
    let from: SyncCursor;
    let endMoment: string | undefined;
    if (first) {
      if (request.endMoment !== undefined) refuse('A batch\'s first call names no end moment, since the host takes its own latest');
      from = { page: 0, part: 'byId' };
      endMoment = latest;
    } else {
      if (!isMoment(request.endMoment)) refuse('A batch\'s later call names the end moment its first page answered');
      endMoment = request.endMoment;
      if (latest === undefined || endMoment! > latest) refuse('A batch\'s end moment is later than this host\'s latest');
      if (oldest === undefined || endMoment! < oldest) refuse('This host\'s data was reset while the batch ran, so the batch starts again');
      from = parseSyncCursor(request.cursor);
    }
    if (tabMoment !== undefined && endMoment !== undefined && endMoment < tabMoment) refuse('A batch\'s end moment is earlier than its tab\'s moment');
    // The tab's copy can be patched only from a moment whose rows this host still holds.
    const since = tabMoment !== undefined && oldest !== undefined && tabMoment >= oldest ? tabMoment : undefined;

    // Each subscription once, in the batch's order: a query by its hash, a resource by its id.
    const named = new Map<string, SyncQuery>();
    const byId = new Map<string, { whole: boolean; readOnce: boolean }>();
    for (const entry of request.subscriptions as unknown[]) {
      const e = entry as { query?: QueryDescriptor; resourceId?: unknown; whole?: unknown; readOnce?: unknown } | null;
      if (typeof e === 'object' && e !== null && 'query' in e) {
        let queryHash = '';
        try { queryHash = canonicalQueryHash(e.query as QueryDescriptor); } catch (error) {
          refuse(`A batch names a query that is not one: ${error instanceof Error ? error.message : String(error)}`);
        }
        const held = named.get(queryHash);
        if (held) held.whole ||= e.whole === true;
        else named.set(queryHash, { queryHash, query: e.query as QueryDescriptor, whole: e.whole === true });
      } else if (typeof e === 'object' && e !== null && typeof e.resourceId === 'string' && e.resourceId !== '') {
        const readOnce = e.readOnce === true;
        const held = byId.get(e.resourceId);
        if (held) { held.whole ||= readOnce || e.whole === true; held.readOnce &&= readOnce; }
        else byId.set(e.resourceId, { whole: readOnce || e.whole === true, readOnce });
      } else {
        refuse('Each subscription a batch names is a query, `{ query }`, or a resource, `{ resourceId }`');
      }
    }

    const figures = this.#syncPage?.();
    const budget = new SyncBudget({ bytes: figures?.bytes ?? SYNC_PAGE_BYTES, rows: figures?.rows ?? SYNC_PAGE_ROWS });
    const queries: Record<string, SyncQueryEntry> = {};
    const resources: Record<string, SyncResourceEntry> = {};
    const entered = new Map<string, Set<string>>();
    const left = new Map<string, Set<string>>();
    // The tab's Subscriptions rows this page writes or removes, which `sync answered` logs.
    let rowsWritten = 0;
    const dropQuery = (queryHash: string) => { rowsWritten += this.removeQuerySubscriber(queryHash, clientAddress); };
    const dropResource = (resourceId: string) => { rowsWritten += this.#subscriptions.removeResource(resourceId, clientAddress); };
    // A page runs in one synchronous block, so a node's verdict holds for the whole page.
    const readable = new Map<string, boolean>();
    const reads = (row: Record<string, SqlStorageValue>) => {
      if (row.typeName === ORG_NODE_TYPE) return true;
      const node = row.nodeId as string;
      if (!readable.has(node)) readable.set(node, this.#readsNode(node, reader.sub, reader.dominion));
      return readable.get(node)!;
    };

    // Every page checks each query against the call's version, its compile and today's grants.
    const admitted: SyncLive[] = [];
    for (const q of named.values()) {
      const refusal = versionGate?.(q.query?.typeName) ?? null;
      if (refusal) { queries[q.queryHash] = { refused: refusal }; dropQuery(q.queryHash); continue; }
      let compiled: CompiledQuery;
      let clause: CompiledWhere;
      try {
        // The engine's refusal comes first, so a filter it refuses is answered in its words.
        compiled = this.#compile(q.query);
        // A batch names a query as its subscription stored it. One that does not would be
        // registered as a query no subscribe call makes.
        if ((q.query.filter as Record<string, unknown> | undefined)?.['meta.latest'] !== true) {
          throw new QueryError("A batch names each query as its subscription stored it, so its filter holds 'meta.latest': true at its top level", 'filter');
        }
        clause = { sql: compiled.where, params: compiled.params };
      } catch (error) {
        // A query at a node deleted while its tab was away is denied, as the delete's message
        // leads a tab that was there to be, so the tab asks again once the node is back.
        queries[q.queryHash] = typeof q.query?.nodeId === 'string' && this.#snapshots.latestRow(q.query.nodeId)?.deleted
          ? { deniedNodes: [q.query.nodeId] }
          : { refused: error instanceof Error ? error : new Error(String(error)) };
        dropQuery(q.queryHash);
        continue;
      }
      if (!this.#readsQuery(q.query, reader.sub, reader.dominion)) {
        queries[q.queryHash] = { deniedNodes: [q.query.nodeId] };
        dropQuery(q.queryHash);
        continue;
      }
      admitted.push({ ...q, compiled, clause });
    }

    // Each resource by id: the call's version, and `read` at the node it sat at as of the end
    // moment, read with no value, so a first page that checks every id holds none of their values.
    const placeAtEnd = (resourceId: string) => {
      budget.read();
      return endMoment === undefined ? undefined : this.#placeAt(resourceId, endMoment);
    };
    // A refusal drops the tab's row for the resource, which a resource read once never had.
    const checkById = (resourceId: string, readOnce: boolean): SyncResourceEntry | undefined => {
      const refusal = versionGate?.(this.#snapshots.currentTypeName(resourceId)) ?? null;
      const row = refusal ? undefined : placeAtEnd(resourceId);
      const no: SyncResourceEntry | undefined = refusal ? { refused: refusal } : row && !reads(row) ? { deniedNodes: [row.nodeId as string] } : undefined;
      if (no && !readOnce) dropResource(resourceId);
      return no;
    };
    /** Carry one resource's entry, read from `row`, unless it would take the page past its bytes. */
    const take = (resourceId: string, entry: SyncResourceEntry, row: Record<string, SqlStorageValue> | undefined): boolean => {
      const size = sizeOfEntry(entry, row);
      if (!budget.fits(size)) return false;
      budget.carry(size);
      resources[resourceId] = entry;
      return true;
    };

    // The first page writes and removes the tab's rows.
    if (first) {
      const rows = this.#subscriptions.rowsOf(clientAddress);
      budget.read(rows.length);
      const queryRows = new Map(rows.filter((r) => r.kind === 'query').map((r) => [r.topic, r]));
      const resourceRows = new Map(rows.filter((r) => r.kind === 'resource').map((r) => [r.topic, r]));
      for (let i = 0; i < admitted.length; i++) {
        const q = admitted[i]!;
        const row = queryRows.get(q.queryHash);
        const pastCap = row ? undefined : this.#pastCap(q.query, q.queryHash);
        if (pastCap) { queries[q.queryHash] = { refused: pastCap }; admitted.splice(i--, 1); continue; }
        if (!row && q.compiled.access === 'scan') this.#logScan(q.query, q.queryHash);
        if (!row || !this.#subscriptions.holdsCaller(row)) rowsWritten += this.#registerQuery(q.query, q.queryHash, clientAddress);
        if (!q.whole && since === undefined) { q.whole = true; queries[q.queryHash] = { readWhole: true }; }
      }
      for (const [resourceId, { readOnce }] of byId) {
        const no = checkById(resourceId, readOnce);
        if (no) { resources[resourceId] = no; continue; }
        const row = resourceRows.get(resourceId);
        if (!readOnce && (!row || !this.#subscriptions.holdsCaller(row))) rowsWritten += this.#subscriptions.writeResource(resourceId, clientAddress);
      }
      // A row the batch does not name is one the tab dropped. A resource read once holds none.
      for (const queryHash of queryRows.keys()) if (!named.has(queryHash)) dropQuery(queryHash);
      for (const resourceId of resourceRows.keys()) if (!byId.has(resourceId) || byId.get(resourceId)!.readOnce) dropResource(resourceId);
    }

    let stop: SyncCursor | undefined;
    const next = from.page + 1;
    const reaches = (part: SyncCursor['part']) => SYNC_PARTS.indexOf(part) >= SYNC_PARTS.indexOf(from.part);
    const held = admitted.filter((q) => !q.whole);

    // Part 1: each resource named by id, in order of id.
    if (endMoment !== undefined && reaches('byId')) {
      budget.part = 'byId';
      let last = from.part === 'byId' ? from.after : undefined;
      for (const resourceId of [...byId.keys()].sort()) {
        if (last !== undefined && resourceId <= last) continue;
        if (resources[resourceId]) { last = resourceId; continue; }
        if (budget.full()) { stop = { page: next, part: 'byId', after: last }; break; }
        const { whole, readOnce } = byId.get(resourceId)!;
        let entry = first ? undefined : checkById(resourceId, readOnce);
        let after: Record<string, SqlStorageValue> | undefined;
        if (!entry) {
          after = this.#latestBefore(resourceId, endMoment, []);
          budget.read();
          if (whole || since === undefined) entry = { snapshot: after ? snapshotOfRow(after) : null };
          else if (after) {
            const before = this.#latestBefore(resourceId, since, []);
            budget.read();
            if (before?.validFrom !== after.validFrom) entry = this.#netChange(before, after, reads);
          }
        }
        budget.units++;
        if (entry && !take(resourceId, entry, after)) { stop = { page: next, part: 'byId', after: last }; break; }
        last = resourceId;
      }
    }

    // What the written and the moved parts share: each held query's subtree at both moments.
    const trees = new Map<string, OrgTreeView | undefined>();
    const treeAt = (when: string) => {
      if (!trees.has(when)) trees.set(when, this.#treeAt(when));
      return trees.get(when);
    };
    const wasUnder = new Map<string, Set<string>>();
    const isUnder = new Map<string, Set<string>>();
    const subtrees = () => {
      if (wasUnder.size > 0 || since === undefined || endMoment === undefined) return;
      for (const q of held) {
        if (q.query.typeName === ORG_NODE_TYPE) continue;
        wasUnder.set(q.queryHash, this.#subtreeIn(treeAt(since), q.query.nodeId));
        isUnder.set(q.queryHash, new Set(this.#readSubtree(q.query.nodeId, endMoment, reader, treeAt)));
      }
    };
    // A read of the tree's own nodes applies no subtree: passage alone admits a caller to them.
    const under = (q: SyncLive, sets: Map<string, Set<string>>, node: string) =>
      q.query.typeName === ORG_NODE_TYPE || sets.get(q.queryHash)!.has(node);
    const firstWrites = new Map<string, string | undefined>();
    const firstWrite = (resourceId: string) => {
      if (!firstWrites.has(resourceId)) {
        firstWrites.set(resourceId, this.#ctx.storage.sql.exec<{ validFrom: string }>(
          'SELECT validFrom FROM Snapshots WHERE resourceId = ? AND validFrom > ? ORDER BY validFrom LIMIT 1', resourceId, since!,
        ).toArray()[0]?.validFrom);
        budget.read();
      }
      return firstWrites.get(resourceId);
    };
    // One resource's place in each held query of its type at both moments: the queries it entered
    // and left, and whether any of them holds it at either end.
    const placeOf = (resourceId: string, queriesOfType: SyncLive[], before?: Record<string, SqlStorageValue>, after?: Record<string, SqlStorageValue>) => {
      const enteredHere: string[] = [];
      const leftHere: string[] = [];
      let was = false;
      let is = false;
      queriesOfType.forEach((q, i) => {
        const wasIn = before !== undefined && before.typeName === q.query.typeName && under(q, wasUnder, before.nodeId as string) && Boolean(before[`m${i}`]);
        const isIn = after !== undefined && after.typeName === q.query.typeName && under(q, isUnder, after.nodeId as string) && Boolean(after[`m${i}`]);
        was ||= wasIn;
        is ||= isIn;
        if (isIn && !wasIn) enteredHere.push(q.queryHash);
        if (wasIn && !isIn) leftHere.push(q.queryHash);
      });
      return { enteredHere, leftHere, was, is };
    };
    const addTo = (sets: Map<string, Set<string>>, queryHash: string, resourceId: string) => {
      (sets.get(queryHash) ?? sets.set(queryHash, new Set()).get(queryHash)!).add(resourceId);
    };
    const commitPlace = (resourceId: string, place: ReturnType<typeof placeOf>) => {
      for (const queryHash of place.enteredHere) addTo(entered, queryHash, resourceId);
      for (const queryHash of place.leftHere) addTo(left, queryHash, resourceId);
    };
    const byType = new Map<string, SyncLive[]>();
    for (const q of held) byType.set(q.query.typeName, [...(byType.get(q.query.typeName) ?? []), q]);
    const types = [...byType.keys()].sort();

    // Part 2: what was written after the tab's moment, in the order it was written.
    if (!stop && since !== undefined && endMoment !== undefined && since < endMoment && types.length > 0 && reaches('written')) {
      budget.part = 'written';
      subtrees();
      let last = from.part === 'written' ? from.at : undefined;
      // One read of `idx_Snapshots_written` for each type, in the index's order, merged here by
      // moment, then type, then resource, so a page stops among one moment's writes and the next
      // page seeks past the last write it read.
      const streams = types.map((typeName) => {
        const { sql, params } = writtenInSpan(typeName, since, endMoment, last);
        const rows = this.#ctx.storage.sql.exec<{ resourceId: string; validFrom: string }>(sql, ...params)[Symbol.iterator]();
        return { typeName, rows, head: rows.next() };
      });
      for (;;) {
        let stream: (typeof streams)[number] | undefined;
        for (const s of streams) if (!s.head.done && (!stream || s.head.value.validFrom < stream.head.value!.validFrom)) stream = s;
        if (!stream) break;
        if (budget.full()) { stop = { page: next, part: 'written', at: last }; break; }
        const { resourceId, validFrom } = stream.head.value!;
        budget.read();
        // A resource's later writes in the span are passed over: its first one brought its net change.
        if (firstWrite(resourceId) === validFrom) {
          const queriesOfType = byType.get(stream.typeName)!;
          const clauses = queriesOfType.map((q) => q.clause);
          const before = this.#latestBefore(resourceId, since, clauses);
          const after = this.#latestBefore(resourceId, endMoment, clauses);
          budget.read(2);
          const place = placeOf(resourceId, queriesOfType, before, after);
          let entry: SyncResourceEntry | undefined;
          // A resource the batch names by id comes in the by-id part, and only its place here.
          if (byId.has(resourceId) || !after) entry = undefined;
          else if (place.is) entry = place.was ? this.#netChange(before, after, reads) : { snapshot: snapshotOfRow(after) };
          else if (place.was && after.deleted && reads(after)) entry = { snapshot: snapshotOfRow(after) };
          if (entry && !take(resourceId, entry, after)) { stop = { page: next, part: 'written', at: last }; break; }
          commitPlace(resourceId, place);
        }
        budget.units++;
        last = { moment: validFrom, typeName: stream.typeName, resourceId };
        stream.head = stream.rows.next();
      }
    }

    // Part 3: what a moved node took into or out of a held query, in order of id.
    if (!stop && since !== undefined && endMoment !== undefined && reaches('moved')) {
      budget.part = 'moved';
      subtrees();
      // What sat at each node that came under a held query's node, or left it, read once for each
      // type. The set is the same on every page, since both moments ride every call.
      const movedNodes = new Map<string, Set<string>>();
      for (const q of held) {
        if (q.query.typeName === ORG_NODE_TYPE) continue;
        const was = wasUnder.get(q.queryHash)!;
        const is = isUnder.get(q.queryHash)!;
        for (const node of is) if (!was.has(node)) addTo(movedNodes, q.query.typeName, node);
        for (const node of was) if (!is.has(node)) addTo(movedNodes, q.query.typeName, node);
      }
      const candidates = new Map<string, Set<string>>();
      for (const [typeName, nodes] of movedNodes) {
        const ids = new Set(this.#idsAt(typeName, [...nodes]));
        budget.read(ids.size);
        // One that sat there at the end moment and was written since is not among today's rows.
        if (endMoment < latest!) {
          const writtenSince = this.#snapshots.resourcesWrittenSince(typeName, endMoment);
          budget.read(writtenSince.length);
          for (const resourceId of writtenSince) ids.add(resourceId);
        }
        candidates.set(typeName, ids);
      }
      const ordered = [...candidates].flatMap(([typeName, ids]) => [...ids].map((resourceId) => ({ typeName, resourceId })))
        .sort((a, b) => (a.resourceId < b.resourceId ? -1 : a.resourceId > b.resourceId ? 1 : 0));
      let last = from.part === 'moved' ? from.after : undefined;
      for (const { typeName, resourceId } of ordered) {
        if (last !== undefined && resourceId <= last) continue;
        if (budget.full()) { stop = { page: next, part: 'moved', after: last }; break; }
        budget.units++;
        // One written in the span came with the written part, as changed where it moved here
        // from a node already under the query's node, which an entry here would send whole.
        const written = firstWrite(resourceId);
        if (written !== undefined && written <= endMoment) { last = resourceId; continue; }
        const queriesOfType = byType.get(typeName)!;
        // Unwritten in the span, so it stood the same at both moments, and one read serves both.
        const version = this.#latestBefore(resourceId, endMoment, queriesOfType.map((q) => q.clause));
        budget.read();
        const place = placeOf(resourceId, queriesOfType, version, version);
        if (place.is && !place.was && !byId.has(resourceId) && version && !take(resourceId, { snapshot: snapshotOfRow(version) }, version)) {
          stop = { page: next, part: 'moved', after: last };
          break;
        }
        commitPlace(resourceId, place);
        last = resourceId;
      }
    }

    // Part 4: each query read whole, in the batch's order.
    const wholeReads = admitted.filter((q) => q.whole);
    if (!stop && endMoment !== undefined && wholeReads.length > 0 && reaches('whole')) {
      budget.part = 'whole';
      const position = new Map([...named.keys()].map((queryHash, i) => [queryHash, i]));
      const resumeAt = from.part === 'whole' ? position.get(from.queryHash) ?? -1 : 0;
      if (resumeAt < 0) refuse('A batch\'s later call names the subscriptions its first page admitted, and its cursor names one of them');
      for (const q of wholeReads) {
        if (position.get(q.queryHash)! < resumeAt) continue;
        const readCursor = from.part === 'whole' && q.queryHash === from.queryHash ? from.read : undefined;
        if (budget.full()) { stop = { page: next, part: 'whole', queryHash: q.queryHash, read: readCursor }; break; }
        const page = this.#readPage(q.query, q.compiled, readCursor, reader, {
          began: endMoment, bytes: budget.limits.bytes - budget.bytes, rows: budget.limits.rows - budget.rowsRead, mustTake: budget.carried === 0, treeAt,
        });
        budget.read(page.scanned);
        if (page.stoppedBeforeStart) { stop = { page: next, part: 'whole', queryHash: q.queryHash, read: readCursor }; break; }
        budget.units++;
        budget.carry(page.bytes, page.rows.length);
        if (page.rows.length > 0) {
          const entry = (queries[q.queryHash] ??= {}) as { snapshots?: QueryReadResult['snapshots'] };
          entry.snapshots = [...(entry.snapshots ?? []), ...this.#pageOf(page).snapshots];
        }
        if (page.cursor !== undefined) { stop = { page: next, part: 'whole', queryHash: q.queryHash, read: page.cursor }; break; }
      }
    }

    for (const [queryHash, ids] of entered) ((queries[queryHash] ??= {}) as { entered?: string[] }).entered = [...ids].sort();
    for (const [queryHash, ids] of left) ((queries[queryHash] ??= {}) as { left?: string[] }).left = [...ids].sort();

    const whole = new Set(wholeReads.map((q) => q.queryHash));
    const answers = Object.fromEntries([
      ...[...named.keys()].map((queryHash) => [queryHash, syncAnswerOf(queries[queryHash], whole.has(queryHash))]),
      ...[...byId].map(([resourceId, entry]) => [resourceId, syncAnswerOf(resources[resourceId], entry.whole || since === undefined)]),
    ].slice(0, 100));
    debug('nebula.Resources.sync').info('sync answered', {
      instanceName: this.#lmz().instanceName, clientAddress, endMoment, page: from.page,
      parts: budget.rowsByPart, rowsRead: budget.rowsRead, rowsWritten, hasMore: stop !== undefined, subscriptions: answers,
    });
    return {
      ...(endMoment === undefined ? {} : { endMoment }),
      resources,
      queries,
      ...(stop ? { cursor: JSON.stringify(stop) } : {}),
    };
  }

  /**
   * A resource's net change from `before` to `after`, each as it stood: a patch where neither is a
   * tombstone and `before` sits at a node the caller reads now, and `after` whole otherwise. A
   * patch says which fields changed since its base, so a base at a node the caller cannot read
   * would tell them that much of it.
   */
  #netChange(
    before: Record<string, SqlStorageValue> | undefined, after: Record<string, SqlStorageValue>,
    reads: (row: Record<string, SqlStorageValue>) => boolean,
  ): SyncResourceEntry {
    const patches = before && !before.deleted && !after.deleted && (before.nodeId === after.nodeId || reads(before))
      ? patchesBetween(before, after) : undefined;
    if (patches) return { patch: patches, previousValidFrom: before!.validFrom as string };
    return { snapshot: snapshotOfRow(after) };
  }

  /**
   * Compile a query against the installed ontology and this host's indexes. Throws the engine's
   * refusal, or a plain one for a descriptor that is not a type and a filter, or for a row
   * compiled before queries took a filter.
   */
  #compile(query: QueryDescriptor): CompiledQuery {
    if (typeof query !== 'object' || query === null || typeof query.typeName !== 'string') {
      throw new QueryError('A query names a type, a node and a filter: { typeName, nodeId, filter }');
    }
    if (typeof query.nodeId !== 'string' || query.nodeId === '') {
      throw new QueryError(`A query names the node it reads under as nodeId: { typeName: '${query.typeName}', nodeId, filter }`, 'nodeId');
    }
    if (!this.#orgTree.nodesAtOrBelow(query.nodeId)) {
      throw new NodeNotFoundError(query.nodeId, `The node ${query.nodeId} is not in this tree, so no query can read under it`);
    }
    const row = this.#queryRow(query.typeName);
    if (!row.fields) {
      throw new QueryError('This app was built before queries could filter. Build it again, and its queries will run');
    }
    // A tree is small and read whole through its own index, so a filter over its nodes scans it.
    return compileQuery(row.fields, query.typeName, query.filter, row.indexes ?? [],
      { allowScan: query.allowScan === true || query.typeName === ORG_NODE_TYPE || row.scans === true });
  }

  /**
   * The field map and indexes a query on `typeName` compiles against: the installed row's. A host
   * with nothing installed answers a query on a platform type from the platform's own field map,
   * which every row holds a copy of, so a page built with no version holds its tree on a Star
   * nobody has built for (ADR-024). It has built no index, and holds only what the plane itself
   * wrote, so such a query scans. Any other type goes by the version rule's path.
   */
  #queryRow(typeName: string): { fields?: OntologyVersionRow['fields']; indexes?: OntologyVersionRow['indexes']; scans?: boolean } {
    if (!this.#installedVersion() && typeof typeName === 'string' && Object.hasOwn(PLATFORM_FIELDS, typeName)) {
      return { fields: PLATFORM_FIELDS, indexes: [], scans: true };
    }
    return this.#ensureFacetOrGate().row;
  }

  /** The installed row, by the version rule's path when nothing is installed yet. */
  #ensureFacetOrGate(): { row: OntologyVersionRow } {
    this.installedOntology();
    return this.#ensureFacet();
  }

  // ─── What a commit or a grant change sends ─────────────────────────

  /**
   * After a commit, send each tab one message: an entry for each of its live queries the commit
   * touched, and each resource it subscribes to alone that was written. The writer's own tab is
   * sent one too, since what it sent lacks the fields the host's `@default` filled, and the batch
   * the message starts brings the commit back. Every touched query's moment is written before any
   * patch is built, so a patch that throws leaves its query's tabs told to catch it up, and every
   * other tab patched.
   *
   * `movedNodeId` names the node a change to the tree's shape wrote: an edge added or removed, a
   * delete or an undelete. The message then also patches each live query whose subtree the change
   * altered, and tells each subscriber at or below the node whom the change shut out.
   */
  #fanOut(mutations: Map<string, Snapshot>, movedNodeId?: string): void {
    const moment = mutations.values().next().value?.meta.validFrom;
    if (!moment) return;
    const tabs = new Map<string, TabMessage>();
    for (const [resourceId, snapshot] of mutations) {
      for (const row of this.#subscriptions.forResource(resourceId)) {
        const reads = snapshot.meta.typeName === ORG_NODE_TYPE || this.#orgTree.evaluatePermissions(
          [snapshot.meta.nodeId], 'read', row.sub, Boolean(row.dominionOverHostAtSubscribe),
        ).allowed.size > 0;
        // A subscriber this write shuts out is told the node and loses its row: its subscription ends.
        if (!reads) this.#subscriptions.removeResource(resourceId, row.clientAddress);
        tabOf(tabs, row.clientAddress).resources[resourceId] = reads
          ? snapshot : { typeName: snapshot.meta.typeName, deniedNodes: [snapshot.meta.nodeId] };
      }
    }
    const touched = this.#touchedQueries(mutations, moment);
    const moved = movedNodeId === undefined ? undefined : this.#movedQueries(movedNodeId, moment);
    if (moved) touched.push(...moved.patched);
    const lastPush = new Map<string, string | undefined>();
    for (const { queryHash } of touched) {
      lastPush.set(queryHash, this.#subscriptions.lastPushMoment(queryHash));
      this.#subscriptions.setLastPushMoment(queryHash, moment);
    }
    for (const { queryHash, query, rows, changes } of touched) {
      const { readers, shutOut } = this.#whoReads(query, rows);
      for (const row of shutOut) tabOf(tabs, row.clientAddress).pushes[queryHash] = { deniedNodes: [query.nodeId] };
      if (readers.length === 0) continue;
      let patch: ReturnType<Resources['patchOf']> | undefined;
      try {
        if (changes) patch = this.patchOf(changes);
      } catch (error) {
        debug('nebula.Resources.query').warn('a patch could not be built, so its subscribers catch the query up', {
          instanceName: this.#lmz().instanceName, queryHash, moment, error,
        });
      }
      for (const row of readers) {
        // A query never pushed names `''`, before any moment a tab holds: it missed nothing.
        const previousMoment = lastPush.get(queryHash) ?? '';
        tabOf(tabs, row.clientAddress).pushes[queryHash] = patch ? { previousMoment, ...patch } : { previousMoment };
      }
    }
    // A query the change left as it was sends its readers nothing, and still loses whoever the
    // change shut out. One it patched ran this check above.
    const patched = new Set(touched.map((each) => each.queryHash));
    for (const { queryHash, query, rows } of moved?.rechecked ?? []) {
      if (patched.has(queryHash)) continue;
      for (const row of this.#whoReads(query, rows).shutOut) {
        tabOf(tabs, row.clientAddress).pushes[queryHash] = { deniedNodes: [query.nodeId] };
      }
    }
    this.#sendMessages(moment, tabs);
  }

  /**
   * What a change to the tree's shape at `nodeId`, written at `moment`, does to the live queries
   * of every type but the tree's own.
   *
   * - **`patched`: each query whose subtree the change altered and whose result it moved.** Only a
   *   query at the node or above it, in the tree before or after, can gain or lose a node. What
   *   sits at a node that came under the query's node enters whole, and what sits at one that left
   *   leaves, with no write to any of it. A node still under the query's node by another path
   *   neither enters nor leaves.
   * - **`rechecked`: each query at the node or below it,** whose subscribers the change can shut
   *   out, since a grant reaches down an edge and stops applying at a deleted node.
   */
  #movedQueries(nodeId: string, moment: string): { patched: TouchedQuery[]; rechecked: Array<{ queryHash: string; query: QueryDescriptor; rows: QuerySubscriberRow[] }> } {
    const before = this.#treeAt(moment, true);
    const above = new Set(this.#orgTree.nodesAtOrAbove(nodeId) ?? []);
    const below = this.#subtreeIn(undefined, nodeId);
    if (before && nodeOf(before, nodeId)) {
      for (const node of [nodeId, ...getNodeAncestors(before, nodeId)]) above.add(node);
      for (const node of this.#subtreeIn(before, nodeId)) below.add(node);
    }
    const groups = new Map<string, { query: QueryDescriptor; rows: QuerySubscriberRow[] }>();
    for (const row of this.#subscriptions.queryRowsAtNodes([...new Set([...above, ...below])], ORG_NODE_TYPE)) {
      let group = groups.get(row.queryHash);
      if (!group) groups.set(row.queryHash, group = { query: parse(row.query) as QueryDescriptor, rows: [] });
      group.rows.push(row);
    }
    const patched: TouchedQuery[] = [];
    const rechecked: Array<{ queryHash: string; query: QueryDescriptor; rows: QuerySubscriberRow[] }> = [];
    for (const [queryHash, { query, rows }] of groups) {
      if (below.has(query.nodeId)) rechecked.push({ queryHash, query, rows });
      if (!above.has(query.nodeId)) continue;
      const was = this.#subtreeIn(before, query.nodeId);
      const is = this.#subtreeIn(undefined, query.nodeId);
      const entered = [...is].filter((node) => !was.has(node));
      const left = [...was].filter((node) => !is.has(node));
      if (entered.length === 0 && left.length === 0) continue;
      let changes: Change[] | null = null;
      try {
        const clause = compileWhere(this.#queryRow(query.typeName).fields ?? {}, query.typeName, query.filter);
        changes = [];
        for (const row of this.#rowsAt(query, clause, entered)) {
          if (row.m0) changes.push({ resourceId: row.resourceId as string, kind: 'entered', after: row });
        }
        for (const row of this.#rowsAt(query, clause, left)) {
          if (row.m0) changes.push({ resourceId: row.resourceId as string, kind: 'left' });
        }
      } catch (err) {
        debug('nebula.Resources.query').warn('a live query no longer compiles', { typeName: query.typeName, error: err });
      }
      if (changes === null || changes.length > 0) patched.push({ queryHash, query, rows, changes });
    }
    return { patched, rechecked };
  }

  /**
   * The live queries a commit touched, each with its rows and its changes, or `null` changes for a
   * query the installed version no longer compiles, whose subscribers are told to catch it up and
   * are answered the refusal. A query can hold a resource only at a node at or above where one of its rows
   * sits, the row the commit wrote or the one it replaced, which a move puts at two nodes, so only
   * the queries there are read.
   */
  #touchedQueries(mutations: Map<string, Snapshot>, moment: string): TouchedQuery[] {
    const written = new Map<string, string[]>();
    for (const [resourceId, snapshot] of mutations) {
      const list = written.get(snapshot.meta.typeName) ?? [];
      list.push(resourceId);
      written.set(snapshot.meta.typeName, list);
    }
    const log = debug('nebula.Resources.query');
    const touched: TouchedQuery[] = [];
    for (const [typeName, resourceIds] of written) {
      const nodes = new Set<string>();
      for (const resourceId of resourceIds) {
        for (const { nodeId } of this.#ctx.storage.sql.exec<{ nodeId: string }>(
          'SELECT nodeId FROM Snapshots WHERE resourceId = ? AND (validFrom = ? OR validTo = ?)', resourceId, moment, moment,
        )) {
          for (const node of this.#orgTree.nodesAtOrAbove(nodeId) ?? [nodeId]) nodes.add(node);
        }
      }
      // The tree's nodes are read with no subtree, so a node's write reaches every query of them.
      const { rows, rowsRead } = typeName === ORG_NODE_TYPE
        ? this.#subscriptions.queriesOfType(typeName) : this.#subscriptions.queriesAt(typeName, [...nodes]);
      log.debug('queries selected', { instanceName: this.#lmz().instanceName, typeName, moment, rowsRead });
      const groups = new Map<string, { query: QueryDescriptor; rows: QuerySubscriberRow[] }>();
      for (const row of rows) {
        let group = groups.get(row.queryHash);
        if (!group) groups.set(row.queryHash, group = { query: parse(row.query) as QueryDescriptor, rows: [] });
        group.rows.push(row);
      }
      for (const [queryHash, { query, rows: queryRows }] of groups) {
        const changes = this.#changes(query, resourceIds, moment);
        const isTouched = changes === null || changes.length > 0;
        // One line per live query a commit tests, which counts what a write costs the plane.
        log.debug('query tested', { instanceName: this.#lmz().instanceName, queryHash, moment, touched: isTouched });
        if (isTouched) touched.push({ queryHash, query, rows: queryRows, changes });
      }
    }
    return touched;
  }

  /**
   * How each of `resourceIds`, written at `moment`, changed `query`'s result: a resource whose new
   * row is in the result and whose replaced row was not entered it, one in both changed, and one
   * whose replaced row was in it and whose new row is not, a deletion among them, left it. Each
   * row is read as it stood ({@link #latestBefore}): the replaced one just before the commit, when
   * it was open, so a patch from it carries the change to its `validTo`. A row is in the result
   * when it is of the query's type, under its node, and matches its filter, which for a current
   * subscription leaves out a tombstone. `null` when the installed version no longer compiles the
   * query.
   */
  #changes(query: QueryDescriptor, resourceIds: string[], moment: string): Change[] | null {
    let clause: CompiledWhere;
    try {
      clause = compileWhere(this.#queryRow(query.typeName).fields ?? {}, query.typeName, query.filter);
    } catch (err) {
      debug('nebula.Resources.query').warn('a live query no longer compiles', { typeName: query.typeName, error: err });
      return null;
    }
    const ofTree = query.typeName === ORG_NODE_TYPE;
    const under = ofTree ? undefined : new Set(this.#orgTree.nodesAtOrBelow(query.nodeId) ?? []);
    const changes: Change[] = [];
    const inResult = (row: Record<string, SqlStorageValue> | undefined): row is Record<string, SqlStorageValue> =>
      row !== undefined && row.typeName === query.typeName && (!under || under.has(row.nodeId as string)) && Boolean(row.m0);
    for (const resourceId of resourceIds) {
      const { before, after } = this.#aroundCommit(resourceId, moment, clause);
      const was = inResult(before);
      const is = inResult(after);
      if (is && was) changes.push({ resourceId, kind: 'changed', before: before!, after: after! });
      else if (is) changes.push({ resourceId, kind: 'entered', after: after! });
      else if (was) changes.push({ resourceId, kind: 'left' });
    }
    return changes;
  }

  /**
   * The patch one commit makes to a query's result: each result that entered whole, each that
   * changed as the merge patches over its snapshot's encoding that `diff` answers, cut from the
   * version `previousValidFrom` names, and `null` for each that left. A change `diff` cannot
   * express as patches goes whole. Public so a test can make it throw; on no wire surface.
   */
  patchOf(changes: Change[]): { patch: Record<string, Snapshot | MergePatch[] | null>; previousValidFrom?: Record<string, string> } {
    const patch: Record<string, Snapshot | MergePatch[] | null> = {};
    const previousValidFrom: Record<string, string> = {};
    for (const change of changes) {
      if (change.kind === 'left') { patch[change.resourceId] = null; continue; }
      if (change.kind === 'changed') {
        const patches = patchesBetween(change.before, change.after);
        if (patches) {
          patch[change.resourceId] = patches;
          previousValidFrom[change.resourceId] = change.before.validFrom as string;
          continue;
        }
      }
      patch[change.resourceId] = snapshotOfRow(change.after);
    }
    return Object.keys(previousValidFrom).length > 0 ? { patch, previousValidFrom } : { patch };
  }

  /**
   * Who of a query's subscribers reads its node: the one check, at a grant change, at a change to
   * the tree's shape and at each push. A subscriber it finds shut out loses its row here, so nothing has to remember what it
   * was told, and its caller sends it the node in `deniedNodes`.
   */
  #whoReads(query: QueryDescriptor, rows: QuerySubscriberRow[]): { readers: QuerySubscriberRow[]; shutOut: QuerySubscriberRow[] } {
    const readers: QuerySubscriberRow[] = [];
    const shutOut: QuerySubscriberRow[] = [];
    for (const row of rows) {
      (this.#readsQuery(query, row.sub, Boolean(row.dominionOverHostAtSubscribe)) ? readers : shutOut).push(row);
    }
    for (const row of shutOut) this.removeQuerySubscriber(row.queryHash, row.clientAddress);
    return { readers, shutOut };
  }

  /**
   * A grant set or revoked: re-check the rows whose queries sit at or below its node and that it
   * can change, and tell each one it shut out. Those are the rows of its `sub`, and every row for a
   * grant to `anyone`, which counts for every subscriber. One it let in learns from the tree, where
   * its client sees that it reads the node and subscribes.
   */
  #recheckGrant(grant: { nodeId: string; sub: string }): void {
    const under = this.#orgTree.nodesAtOrBelow(grant.nodeId);
    if (!under) return;
    // A query of the tree's own nodes asks passage alone, so no grant can shut out its rows.
    const rows = grant.sub === ANYONE ? this.#subscriptions.queryRowsAtNodes(under, ORG_NODE_TYPE) : this.#subscriptions.queryRowsOf(grant.sub, under);
    const groups = new Map<string, { query: QueryDescriptor; rows: QuerySubscriberRow[] }>();
    for (const row of rows) {
      let group = groups.get(row.queryHash);
      if (!group) groups.set(row.queryHash, group = { query: parse(row.query) as QueryDescriptor, rows: [] });
      group.rows.push(row);
    }
    const tabs = new Map<string, TabMessage>();
    for (const [queryHash, { query, rows: queryRows }] of groups) {
      for (const row of this.#whoReads(query, queryRows).shutOut) {
        tabOf(tabs, row.clientAddress).pushes[queryHash] = { deniedNodes: [query.nodeId] };
      }
    }
    this.#sendMessages(this.#snapshots.latestMoment() ?? '', tabs);
  }

  /**
   * Send each tab its message, one call per tab, with the one reaper. Tabs whose messages are the
   * same share one message, since every reader of a query is sent the same patch. A message past
   * {@link PUSH_BYTES} keeps its resources and denials, and its queries carry moments alone.
   */
  #sendMessages(moment: string, tabs: Map<string, TabMessage>): void {
    if (tabs.size === 0) return;
    const groups = new Map<string, { message: PushMessage; targets: BroadcastTarget[] }>();
    for (const [address, { pushes, resources }] of tabs) {
      const key = JSON.stringify([
        Object.entries(pushes).map(([hash, entry]) => [hash, 'deniedNodes' in entry ? 'denied' : entry.previousMoment, 'patch' in entry]).sort(),
        Object.entries(resources).map(([id, entry]) => [id, 'deniedNodes' in entry]).sort(),
      ]);
      let group = groups.get(key);
      if (!group) groups.set(key, group = { message: { moment, pushes, resources }, targets: [] });
      group.targets.push(splitAddress(address));
    }
    for (const { message, targets } of groups.values()) {
      const bytes = stringify(message).length;
      const sent = bytes > PUSH_BYTES ? { ...message, pushes: momentsOnly(message.pushes) } : message;
      debug('nebula.Resources.push').debug('push sent', {
        instanceName: this.#lmz().instanceName, moment, to: targets.map((t) => t.instanceName),
        queries: Object.keys(message.pushes).length, resources: Object.keys(message.resources).length, bytes, stripped: sent !== message,
      });
      this.#send(targets, this.#ctn<NebulaClient>().handlePush(sent),
        this.#ctn<ResourcesHost>().resourcesResults.onPushResult());
    }
  }
}

/**
 * Whether `err` refuses what the caller sent or asked for, and is not a bug. A refusal is the
 * caller's answer, so the plane logs it at `warn`, and an error line would raise a Workers Issue
 * for each one. Mesh gives each refusal a typed Error of its own class and leaves a bug a plain
 * `Error` or one of the language's own (`mesh.md` § *Errors across mesh calls*), so a refusal is an
 * Error whose class is not the global its name names.
 */
function isRefusal(err: unknown): boolean {
  return err instanceof Error && (globalThis as Record<string, unknown>)[err.name] !== err.constructor;
}
