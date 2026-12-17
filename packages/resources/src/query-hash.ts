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
 * `queryCurrent` is a chat's current Messages: the call writes its clause into the filter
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
}

/**
 * The clause each call writes into the top level of the filter it is given, before the engine
 * reads it. `queryCurrent` given `{ 'value.stage': 'won' }` reads `{ 'meta.latest': true,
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

/** A call that holds a list live: each but `querySnapshots`, whose rows never enter the store. */
export type ListCall = Exclude<ReadCall, 'snapshots'>;

/**
 * The Client's member each call reads through once, and the member each list call subscribes
 * through. The Client sends by it and the store names its lists by it, so neither can pair a call
 * with another call's member.
 */
export const READ_MEMBERS = {
  current: { query: 'queryCurrent', subscribe: 'subscribeCurrent' },
  latest: { query: 'queryLatest', subscribe: 'subscribeLatest' },
  deleted: { query: 'queryDeleted', subscribe: 'subscribeDeleted' },
  snapshots: { query: 'querySnapshots' },
} as const satisfies { [C in ReadCall]: { query: string; subscribe?: string } };

/**
 * Refuse a filter, given to a call that writes a clause, that names a path the clause fixes, at
 * any depth: the call says it. `queryLatest` fixes only `meta.latest`, so its filter may name
 * `meta.deleted`, and `querySnapshots` fixes nothing. The refusal names the call that reads what
 * the filter asked for.
 */
function refuseClauseKeys(call: ReadCall, filter: unknown): void {
  const fixed: string[] = Object.keys(CLAUSES[call]);
  if (fixed.length === 0) return;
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

/**
 * One subscription a batch names (`ResourcesRequests.sync`): a query as its subscribe call stores
 * it ({@link storedFormOf}), or a resource by id. A held one gets the changes after the tab's
 * moment. `whole` marks one the tab holds no copy of, which the host reads whole as of the batch's
 * end moment: one the tab adds, and on a later page a query the first page answered `readWhole`.
 * `readOnce` marks a resource a refused write named, which the tab holds by no subscription: it is
 * answered whole and keeps no row.
 */
export type SyncSubscription =
  | { query: QueryDescriptor; whole?: true }
  | { resourceId: string; whole?: true; readOnce?: true };

/**
 * One call of a batch. The first names the tab's moment at the host, absent when it holds nothing
 * there, and every subscription it holds there. Each later call names the same moment, the end
 * moment the first page named, the subscriptions the first page admitted, and the cursor the last
 * page handed back, unchanged.
 *
 * `{ moment: '2026-12-09T15:04:50.108Z', subscriptions: [{ query: openDeals }, { resourceId: 'd1' }] }`
 */
export interface SyncRequest {
  moment?: string;
  subscriptions: SyncSubscription[];
  endMoment?: string;
  cursor?: string;
}

/**
 * One resource as a batch's page brings it, as of the batch's end moment: its snapshot, its
 * tombstone, or `null` when the host holds neither; a merge patch from the version the host held
 * at the tab's moment, cut from the version `previousValidFrom` names; or, for a resource the
 * batch names by id, its node in `deniedNodes` for a caller who cannot read it, or the error a
 * subscribe would throw for it in `refused`. A resource a page leaves out did not change.
 */
export type SyncResourceEntry =
  | { snapshot: Snapshot | null }
  | { patch: MergePatch[]; previousValidFrom: string }
  | { deniedNodes: string[] }
  | { refused: Error };

/**
 * One query's part of a batch's page. A caller who cannot read its node is answered the node in
 * `deniedNodes`, and a query the host refuses carries the error a subscribe would throw. Otherwise
 * it names the resources that `entered` or `left` its result between the tab's moment and the end
 * moment, each of whose values comes in the page's `resources` where the tab holds no copy; or,
 * for a query read whole, a stretch of its result as of the end moment in `snapshots`.
 * `readWhole`, on the first page only, marks a held query the host cannot patch from the tab's
 * moment, so the tab names it `whole` on every later page. A query's entries ride any page, and
 * the tab collects them.
 */
export type SyncQueryEntry =
  | { deniedNodes: string[] }
  | { refused: Error }
  | { readWhole?: true; entered?: string[]; left?: string[]; snapshots?: QueryReadResult['snapshots'] };

/**
 * One page of a batch. `endMoment` is the host's latest moment when the first page was read, the
 * same on every page, and every value is as of it; it is absent on a host nothing has written.
 * `cursor` is present while more pages follow: hand it back unchanged with the end moment. The
 * tab applies nothing until the last page.
 */
export interface SyncPage {
  endMoment?: string;
  resources: Record<string, SyncResourceEntry>;
  queries: Record<string, SyncQueryEntry>;
  cursor?: string;
}

/** The most subscriptions one batch may name at one host. A call naming more is refused whole. */
export const SYNC_SUBSCRIPTIONS_MAX = 1000;

/**
 * A batch's page ends at about this many bytes of what it carries. At 200 Mbit/s a 4 MB page
 * takes 160 ms to send, beside a round trip of 40 ms to 1 s for the next.
 */
export const SYNC_PAGE_BYTES = 4_000_000;

/**
 * A batch's page also ends once it has read this many rows: of the timeline, by key, or of a
 * whole read. A write a page passes over adds no bytes, so bytes alone would not bound its work.
 */
export const SYNC_PAGE_ROWS = 50_000;

/** Smaller figures for a batch's pages than {@link SYNC_PAGE_BYTES} and {@link SYNC_PAGE_ROWS}, for a host a test runs. */
export interface SyncPageFigures { bytes?: number; rows?: number }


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
 * It hashes the type, the node, the filter with its keys sorted and an absent one as `{}`, and
 * whether the scan is allowed, through the shared `stringify` (so a `Date` in a filter hashes as itself) and the synchronous
 * `fnv1a64`. Stable across clients and across re-subscribes.
 */
export function canonicalQueryHash(query: QueryDescriptor): string {
  return fnv1a64(stringify([
    query.typeName, query.nodeId, sortedKeys(query.filter ?? {}), query.allowScan === true,
  ]));
}
