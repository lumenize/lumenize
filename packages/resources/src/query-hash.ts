/**
 * The query-subscription descriptor and its canonical `queryHash`.
 *
 * This module is **isomorphic**: the browser's `NebulaClient` and the host both import it, so the
 * client computes the `queryHash` itself and keys its handle before it sends anything, and every
 * entry of a push names its query by the hash.
 *
 * The hash is **canonical**: two queries that mean the same collapse to one `queryHash`, which is
 * one set of subscribers and one rerun. A filter's keys are sorted before hashing, at every depth,
 * since `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` select the same resources. A list keeps its order.
 */

import { stringify } from '@lumenize/structured-clone';
import type { MergePatch } from '@lumenize/structured-clone';
import type { Filter } from './query/where';
import { QueryError } from './query/errors';
import { pathsIn } from './query/writer-note';
// Type-only, so this isomorphic module pulls nothing of the server's storage engine into a page.
import type { Snapshot, SnapshotMeta } from './snapshots';

/**
 * A query: the snapshots of one type, at one node of the org tree or beneath it, that match a
 * filter. An absent filter is `{}`, which matches every snapshot the call reads.
 *
 * `{ typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': chatId } }` read by
 * `query` is a chat's current Messages: the call writes its clause into the filter
 * ({@link storedFormOf}). "Beneath" follows every path of the tree, so a resource under a node
 * with two parents is under both. A caller is checked once, for `read` at `nodeId`, and reads
 * every result or none. `src/query/where.ts` says what a filter may hold and what each operator
 * means. A query must give one of the type's indexes something to look up, name `resourceId`, or
 * set `allowScan`, which reads every resource of the type under the node and is right only where
 * that is a few.
 */
export interface QueryDescriptor {
  typeName: string;
  nodeId: string;
  filter?: Filter;
  allowScan?: boolean;
  /**
   * Set only by a snapshots read ({@link SnapshotsSelector}): the query then holds the deleted
   * resources of the type under the node, each as its tombstone, where a query holds current ones.
   */
  deleted?: true;
}

/**
 * What a snapshots read asks for, where a query asks for resources at their current snapshot.
 * Its one form is the deleted resources of a type under a node: each resource whose latest
 * snapshot is a tombstone, as that tombstone, with the value it deleted and who deleted it.
 */
export interface SnapshotsSelector {
  typeName: string;
  nodeId: string;
  deleted: true;
}

/**
 * The query a snapshots read runs as, or a refusal by message for anything but the one selector:
 * a type, a node, and `deleted: true`.
 */
export function listingOf(selector: SnapshotsSelector): QueryDescriptor {
  const given = selector as unknown as Record<string, unknown> | null;
  const keys = typeof given === 'object' && given !== null ? Object.keys(given).sort().join() : '';
  if (keys !== 'deleted,nodeId,typeName' || typeof given!.typeName !== 'string' || typeof given!.nodeId !== 'string' || given!.deleted !== true) {
    throw new QueryError('A snapshots read takes { typeName, nodeId, deleted: true }: the deleted resources of a type under a node. '
      + 'For the resources that are not deleted, use query or subscribeQuery');
  }
  return { typeName: selector.typeName, nodeId: selector.nodeId, filter: {}, deleted: true };
}

/**
 * Refuse a query that names `deleted`, whatever its value: `query` and `subscribeQuery` hold
 * resources at their current snapshot, and only a snapshots read builds a listing, through
 * {@link listingOf}.
 */
export function refuseListing(query: QueryDescriptor): void {
  if ((query as { deleted?: unknown } | null)?.deleted !== undefined) {
    throw new QueryError('A query holds resources at their current snapshot. Read the deleted ones with querySnapshots or subscribeSnapshots', 'deleted');
  }
}

/**
 * Whether a descriptor is a listing as {@link listingOf} builds one: `deleted: true` and no
 * filter. A catch-up names its queries itself, so the host checks the shape there.
 */
export function isListing(query: QueryDescriptor): boolean {
  return query.deleted === true && Object.keys(query.filter ?? {}).length === 0;
}

/**
 * The clause each call writes into the top level of the filter it is given, before the engine
 * reads it. `query` given `{ 'value.stage': 'won' }` reads `{ 'meta.latest': true,
 * 'meta.deleted': false, 'value.stage': 'won' }`, and every hash of a subscription is of that
 * stored form, in the tab and on the host alike.
 *
 * A change to a clause changes the wire for every built page. A page's code changes only at its
 * app's next build (ADR-024), so until then it hashes and catches up in the form its build wrote.
 */
export const CLAUSES = {
  current: { 'meta.latest': true, 'meta.deleted': false },
  latest: { 'meta.latest': true },
  deleted: { 'meta.latest': true, 'meta.deleted': true },
  snapshots: {},
} as const satisfies Record<string, Filter>;

/** Which set of rows a call reads: the key of its clause in {@link CLAUSES}. */
export type ReadCall = keyof typeof CLAUSES;

/**
 * Refuse a filter, given to a call that writes a clause, that names a path the clause fixes, at
 * any depth: the call says it. `queryLatest` fixes only `meta.latest`, so its filter may name
 * `meta.deleted`, and `querySnapshots` fixes nothing. The refusal names the call that reads what
 * the filter asked for.
 */
function refuseClauseKeys(call: ReadCall, filter: unknown): void {
  const fixed: string[] = Object.keys(CLAUSES[call]);
  const named = [...pathsIn(filter)].filter((path) => fixed.includes(path));
  if (named.length === 0) return;
  const clause = Object.entries(CLAUSES[call]).map(([key, value]) => `'${key}': ${value}`).join(', ');
  throw new QueryError(
    `This call writes { ${clause} } into its filter itself, so the filter it is given names none of ${fixed.join(' and ')}, ` +
    `and this one names ${named.join(' and ')}. Read current resources with queryCurrent, deleted ones with queryDeleted, ` +
    "each resource's latest snapshot with queryLatest, and any snapshot with querySnapshots, or with each one's subscribe",
    named[0]);
}

/**
 * The query a call reads: `query` with the call's clause written into its filter's top level,
 * after refusing a filter that names a path the clause fixes. A filter that is no object is left
 * as it is, for the compiler's own refusal.
 */
export function storedFormOf(call: ReadCall, query: QueryDescriptor): QueryDescriptor {
  const filter = (query as { filter?: unknown } | null)?.filter;
  refuseClauseKeys(call, filter);
  const isObject = filter === undefined || (typeof filter === 'object' && filter !== null && !Array.isArray(filter));
  return { ...query, filter: isObject ? { ...CLAUSES[call], ...(filter as Filter | undefined) } : filter as Filter };
}

/**
 * The hash of `query` as `call` stores it ({@link storedFormOf}): what a subscription's row, every
 * push and every catch-up name. Throws `QueryError` where {@link storedFormOf} does.
 */
export function storedHashOf(call: ReadCall, query: QueryDescriptor): string {
  return canonicalQueryHash(storedFormOf(call, query));
}

/**
 * One of a tab's live queries in a push. In step, the patch from the query's last push to this
 * one: each result that entered whole, each that changed as the merge patches over its
 * snapshot's encoding `{ value, meta }` that `diff` answered, and `null` for each that left, with
 * `previousValidFrom` naming the version each patched result's patches were cut from. A message
 * past {@link PUSH_BYTES} carries moments alone, which tells the tab to catch the query up. A
 * subscriber that no longer reads the query's node is sent the node in `deniedNodes`, and holds no
 * row afterwards.
 */
export type QueryPush =
  | { previousMoment: string; patch: Record<string, Snapshot | MergePatch[] | null>; previousValidFrom?: Record<string, string> }
  | { previousMoment: string }
  | { deniedNodes: string[] };

/** A resource subscribed alone that its subscriber may not read: the node, and nothing of it. */
export interface ResourceDeniedPush {
  typeName: string;
  deniedNodes: string[];
}

/**
 * Everything one commit, or one grant change, sends one tab: an entry for each of its live
 * queries the change touched, and each resource it subscribes to alone that was written. The tab
 * applies it as one step, so two lists that hold one resource never disagree.
 */
export interface PushMessage {
  /** The commit's moment, or the host's latest for a grant change. */
  moment: string;
  pushes: Record<string, QueryPush>;
  resources: Record<string, Snapshot | ResourceDeniedPush>;
}

/**
 * A subscribe by id's answer. A reader gets the resource's snapshot, or `null` when the host holds
 * none, read at `moment`, the host's latest moment then, absent on a host nothing has written. The
 * tab applies it in a step with the messages put off meanwhile. A caller who cannot read the
 * resource gets its node in `deniedNodes`, and holds no row.
 */
export type SubscribeAnswer = { snapshot: Snapshot | null; moment?: string } | { deniedNodes: string[] };

/** Past this many bytes, a message's queries carry moments alone and its resources stay whole. */
export const PUSH_BYTES = 256 * 1024;

/**
 * One member a tab catches up. A query, with the moment of the result it holds, absent when it
 * holds none. Or a resource it holds by id, with the `validFrom` of the version it holds, absent
 * when its subscribe was answered null; `readOnce` marks one it holds by no subscription, which
 * is answered whole and leaves no row.
 */
export type CatchUpRequest =
  | { query: QueryDescriptor; moment?: string }
  | { resourceId: string; validFrom?: string; readOnce?: true };

/**
 * One resource's part of a catch-up's last page, as of the page's moment. Its current snapshot,
 * its tombstone, or `null` when the host holds neither; a merge patch from the version the tab
 * named; its node in `deniedNodes` for a caller who no longer reads it, who holds no row
 * afterwards; or the error a subscribe would have thrown for it, in `refused`.
 */
export type CatchUpResourceEntry =
  | { snapshot: Snapshot | null }
  | { patch: MergePatch[]; previousValidFrom: string }
  | { deniedNodes: string[] }
  | { refused: Error };

/**
 * One query's part of a catch-up page. The patch from its result as of the moment the tab named to
 * its result as of the page's moment, in a push's form; the node in `deniedNodes` for a caller who
 * no longer reads it, who holds no row afterwards; `readWhole` when the host cannot answer from
 * the tab's moment, so the tab reads the query from its start; or the error a subscribe would have
 * thrown for it, in `refused`.
 */
export type CatchUpEntry =
  | { patch: Record<string, Snapshot | MergePatch[] | null>; previousValidFrom?: Record<string, string> }
  | { deniedNodes: string[] }
  | { readWhole: true }
  | { refused: Error };

/**
 * One page of a catch-up: every query it names brought to `moment`, a moment that existed. A page
 * ends at the end of a moment, never inside one, at about {@link QUERY_PAGE_BYTES} of what it read,
 * and `hasMore` says it stopped short, so the tab asks again from `moment`. Only the page with no
 * `hasMore` answers `resources`, the members named by id, and a member it leaves out is unchanged.
 */
export interface CatchUpPage {
  moment: string;
  queries: Record<string, CatchUpEntry>;
  resources?: Record<string, CatchUpResourceEntry>;
  hasMore?: true;
}

/**
 * What a one-time read of a query resolves with: the snapshot of every result, as it stood when the
 * read began, by latest write, oldest first. `resourceId` sits beside the snapshot's `value` and
 * `meta`. A caller who cannot read the query's node is refused with `PermissionDeniedError` naming it.
 */
export interface QueryReadResult {
  snapshots: Array<{ resourceId: string; value: any; meta: SnapshotMeta }>;
}

/**
 * One page of a query read once, as the host answers it. A long result arrives in pages of about
 * {@link QUERY_PAGE_BYTES}; the client asks again with each `cursor` until an answer carries none.
 */
export interface QueryPage {
  /** The moment the read began, the same on every page of it. Absent on a host nothing has written. */
  moment?: string;
  /** This page's results, each as it stood at `moment`, in the order the read's index returns them. */
  snapshots: QueryReadResult['snapshots'];
  deniedNodes?: string[];
  /** Present when another page follows. The host made it and reads nothing in it it does not
   *  check, so hand it back unchanged. */
  cursor?: string;
}

/** About how much of a result one page carries, counted in its values' stored size. A page's
 *  scan stops before the row that would carry it past this, or after one row, and counts a row
 *  written since the read began though the page carries that row's earlier version only if it
 *  then fell in the page's stretch of the order. A result a write moved into that stretch during
 *  the read can add to it. */
export const QUERY_PAGE_BYTES = 2_000_000;

/** A read once past this many bytes logs at `warn` on the host and in the page's console, which
 *  names the cause of a slow load: 10 MB takes about 4 s at 20 Mbit/s. */
export const LARGE_QUERY_BYTES = 10_000_000;


/** One entry in a query's subscriber-list roster — a distinct PERSON (deduped by `sub`) subscribed to a
 *  query's data, with their public `profileId` display handle, which every token carries. "Presence"
 *  (who's online) is the first use case. */
export interface SubscriberEntry {
  sub: string;
  profileId: string;
}

/** A subscriber-list roster push payload — the DISTINCT-by-`sub` roster of a query's data-subscribers,
 *  delivered on the dedicated `handleQuerySubscribersUpdate` channel to the query's WATCHERS (never folded
 *  into a query-data push). Advisory/display-only; carries no `dominionOverHostAtSubscribe`/permission data (ADR-008). */
export type SubscriberRosterPayload = SubscriberEntry[];

/**
 * FNV-1a, 64-bit variant — the standard algorithm (offset basis
 * `0xcbf29ce484222325`, prime `0x100000001b3`), implemented from its public
 * definition. We implement it rather than use a library because there is **no
 * synchronous hash in the JS standard library or the Workers runtime**:
 * `crypto.subtle.digest` is async (and crypto-grade), which would push the client's
 * local `queryHash` compute off the synchronous register path and break the
 * compute-locally-before-firing design. **Non-crypto by design** — this is a CONTENT
 * KEY, not a secret. 64-bit so an accidental collision (which would wrongly MERGE two
 * distinct queries' subscriber sets) is a non-issue at any realistic per-Star scale.
 * Operates on UTF-16 code units — deterministic and byte-identical client↔server
 * (both JS), which is all a content key requires.
 */
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const FNV64_MASK = 0xffffffffffffffffn;
function fnv1a64(s: string): string {
  let h = FNV64_OFFSET;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * FNV64_PRIME) & FNV64_MASK;
  }
  return h.toString(16).padStart(16, '0');
}

/** `value` with every plain object's keys sorted, at every depth. Lists, Dates and scalars stay. */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (typeof value !== 'object' || value === null || value instanceof Date) return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) out[key] = sortedKeys((value as Record<string, unknown>)[key]);
  return out;
}

/**
 * The canonical `queryHash` for a query: its content key, as `resourceId` is a single resource's.
 * It hashes the type, the node, the filter with its keys sorted and an absent one as `{}`, whether
 * the scan is allowed, and whether it lists the deleted,
 * through the shared `stringify` (so a `Date` in a filter hashes as itself) and the synchronous
 * `fnv1a64`. Stable across clients and across re-subscribes.
 */
export function canonicalQueryHash(query: QueryDescriptor): string {
  return fnv1a64(stringify([
    query.typeName, query.nodeId, sortedKeys(query.filter ?? {}), query.allowScan === true,
    // A listing of the deleted is a query of its own, and a query's hash is what it was.
    ...(query.deleted === true ? ['deleted'] : []),
  ]));
}
