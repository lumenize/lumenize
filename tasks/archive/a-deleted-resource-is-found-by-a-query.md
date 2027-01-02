# A deleted resource is found by a query

**Status:** Built and archived 2026-12-17. Its line is in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md) § *Shipped*. It was row RM338 there, gated `deploy`, decided by Larry on 2026-12-15. His replies since are D6 to D31, and he finished his hand review of Pass 1 on 2026-12-16. Stage 1 and Stage 2 of the review closed the same day, and the phases followed Stage 1. [a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md) builds after it.

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q11 is the eleventh question asked, wherever it sits. A gap is an item removed or answered. A claim adds no design: it is a test or a grep of what the item above it already says.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code.
- `Q` is an open question, and `D` a decision.

A **tab** is one `NebulaClient`. A **host** is the mesh node a tab subscribes at, such as the Star `acme.crm.tenant1`. A **node**, with no other word, is a node of a host's orgTree, such as `sales`.

The **engine** is the one read on the host that every query and subscribe call goes through (DI13). The Client has a conflict-outcome engine, which this file does not mean.

A **page** is a screen of an app, such as a list of deals. One part of a read's answer is a **page of the read**.

A **tombstone** is the snapshot a delete writes. Its `validFrom` and `validTo` are both the delete's moment, so it covers no time. It carries the value it deleted, and its `meta.recordedClaims` names who deleted it.

The **listing** is what today's code calls the thing `subscribeSnapshots` holds, and this file uses the word only for that.

A moment is always a full ISO string (ADR-011). The examples write only its milliseconds, so `120` stands for `2026-12-15T15:04:50.120Z`.

## Objective

**A page lists a type's deleted resources with `queryDeleted` and `subscribeDeleted`, which is the call for any list with one clause changed, and a transaction can undelete a resource. Underneath, one query and subscribe engine covers every snapshot, and a filter names any path of a snapshot's value or meta, `meta.deleted` among them. `querySnapshots` is rebuilt as that engine's one-time read. Its subscription becomes a private primitive, and the other calls become sugar wrappers on top of the two. `query` and `subscribeQuery` become `queryCurrent` and `subscribeCurrent`, and a transaction's `put` becomes `update`.**

Today a page holds the open deals and the deleted deals under `sales` through two calls, and has no call that brings a deal back:

```ts
const openDeals = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: 'sales', filter: { 'value.stage': 'open' } });
const deletedDeals = client.resources.subscribeSnapshots({ typeName: 'Deal', nodeId: 'sales', deleted: true });
```

After this task, we'll have:

```ts
// The Client's raw calls. A page reads the same lists from the store, as `store.queryCurrent`
// Each resource's latest snapshot, where it is not deleted
const openDeals = client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: 'sales', filter: { 'value.stage': 'open' } });

// Each resource's latest snapshot, where it is deleted
const deletedDeals = client.resources.subscribeDeleted({ typeName: 'Deal', nodeId: 'sales' });
// The deleted deals over 1000, which the old call could not ask for
const bigDeletedDeals = client.resources.subscribeDeleted({
  typeName: 'Deal', nodeId: 'sales', filter: { 'value.amount': { $gt: 1000 } }, allowScan: true,
});

// Each resource's latest snapshot, deleted or not: both lists in one call
const everyDeal = client.resources.subscribeLatest({ typeName: 'Deal', nodeId: 'sales' });

// Every snapshot of d1: the engine itself, read in code and never held by the store
const history = await client.resources.querySnapshots({ typeName: 'Deal', nodeId: 'sales', filter: { resourceId: 'd1' } });

// Bring d1 back as it was. The Client names the tombstone the store holds
await client.resources.transaction({ d1: { op: 'undelete' } });
// Or bring it back at a new amount in the same write, naming the tombstone by hand. An update's value replaces the whole
// value, and this is an update's value, so it names `stage` too
await client.resources.transaction({
  d1: { op: 'undelete', ifUnchangedSince: '…50.120Z', value: { stage: 'open', amount: 4000 } },
});
```

Say alice creates the deal `d1` at `sales` at moment `100`, with `{ stage: 'open', amount: 5000 }`. Bob deletes it at `120`. A delete carries no value, so the tombstone holds the deal as it was, still `stage: 'open'`. Alice undeletes it at `150` with the second of the two calls above, so it comes back at 4000. The host then holds three snapshots of `d1`: a version from `100` to `120`, a tombstone at `120`, and a version from `150`. The host asks what `d1` was at a moment by taking its latest snapshot written at or before that moment:

| Moment | Latest snapshot of `d1` | `openDeals` holds | `deletedDeals` holds |
|---|---|---|---|
| `110` | the version written at `100` | `d1` | nothing |
| `120` | the tombstone | nothing | `d1`, as its tombstone |
| `130` | the tombstone | nothing | `d1`, as its tombstone |
| `160` | the version written at `150` | `d1`, at 4000 | nothing |

The tombstone in `deletedDeals` has `value.stage` `'open'`, `value.amount` 5000, `meta.validFrom` `120`, and bob's `sub` in `meta.recordedClaims`. `everyDeal` holds `d1` at every one of those moments, as whichever snapshot the second column names.

## Context

**This task exists because the query engine treated a snapshot's meta differently from its value** (Larry, 2026-12-15). A filter could name a value's field under one rule. For meta it could name some paths and was refused others, and `meta.deleted` was one of the refused. So when the org tree's history needed a list of deleted nodes, on 2026-11-29, it got a call of its own. The fix is to treat `meta.deleted` as a path like `meta.nodeId`, in the filter and in the engine. What is specific to deleted resources then sits in two places: the clause a call adds, and the keys of the indexes that hold latest rows. More generally, the low-level engine treats every property of a snapshot as queryable, and the public calls are pure sugar on top. That keeps one-off calls and drift between them from coming back.

**It is in pre-alpha because an invited builder's app would start to call `subscribeSnapshots`.** A call is harder to remove once an app depends on it.

**Today's listing's path differs from a query's in ways a page can see.** A query's first read is as of the moment it began. A listing's page takes each resource's latest tombstone when the page is read, so a later page can carry a resource deleted after the read began. A query that was behind works out what entered and what left. A listing that was behind is read whole whenever any node was written in the gap.

A few things in today's code stand in the way:

- **B1. A filter cannot name `meta.deleted`.** `resolveFilterPath` in `query/fields.ts` refuses it together with `meta.validTo`, and the `Filter` type in `query/where.ts` has no key for it. `refuseListing` refuses a query whose descriptor carries `deleted`.
- **B2. The query path finds a resource's version at a moment by the span that covers it.** `#versionAt` and the `at` read inside `doCatchUp` both test `validFrom <= ? AND validTo > ?`. A tombstone covers no time, so neither ever finds one. `#changes` finds the row a commit replaced by `validTo = moment`. After an undelete that finds nothing, since the tombstone closed at its own moment.
- **B3. Every read a query makes starts from current rows.** `compileQuery` opens each WHERE with `currentRowsSql`, which is `validTo` at the end of time. Each index an app declares is partial on the same text, so none holds a tombstone. `#readPage` scans current rows, and `#rowsAt` reads what a tree change moved through `idx_Snapshots_node`, which is partial too.
- **B4. The listing runs beside each of those.** The first read branches on `query.deleted` in `#readPage` and `#compile`, to `#readDeletedPage`. A commit branches in `#changes`, to `#deletedChanges`. A tree change branches in `#movedQueries`, to `#deletedRows`. A catch-up branches in `doCatchUp`, to `#catchUpListing`. `#listingHolds` tests a tombstone's node against today's tree.
- **B5. An app's own resource cannot be undeleted.** A transaction has `create`, `put`, `move` and `delete`, and each answers `deleted` for a deleted resource. Only a tree node comes back, through `orgTree.undeleteNode`. Row RM218 of [roadmap-backlog.md](../roadmap-backlog.md) holds the missing op, and this task builds it (D6).
- **B6. A later page of a read can carry a row as it was closed.** `#versionAt` finds the version a read began with, and the page sends it as stored, with the `validTo` a later write closed it at. A subscriber then holds a current resource whose `validTo` is a moment, until that write's own message arrives (DI13).

The sections that follow give what the change is for, what it sits beside, what exists today with the fate of each part, and then the design. The open questions follow it, then the decisions already made, the phases and the non-goals.

## Goals

- **`meta.deleted` is a path like any other.** Today it is refused, and the deleted have a call, a selector and a host path of their own (B1, B4). Each fix to the query path has to be made twice or the two drift.
- **A list that holds deleted resources is as of one moment.** Today the listing's first read is as of whenever each page is read. [a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md) brings everything a tab holds to one moment, and a listing could not be brought there.
- **A tree change costs such a list what it costs any list.** Today `#catchUpListing` answers `readWhole` when any node was written since the tab's moment, and the tab reads every tombstone again.
- **Such a list takes other conditions.** Today the one selector is `{ typeName, nodeId, deleted: true }`. A page that wants the deals bob deleted reads them all and filters in the page.
- **A deleted resource can be brought back.** Today a page can list a type's deleted resources and has nothing to restore one with (B5).
- **The calls form one set over one engine.** Today a query reads only current rows, and nothing reads a type's history. After this task the engine reads every snapshot, and each other call is that with a clause added, so later work on speed changes no call (D14).

## Relationships

- **[a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md) comes after this,** as row RM329 of [roadmap-pre-alpha-fast-follow.md](../roadmap-pre-alpha-fast-follow.md). Its § *Relationships* already assumes a batch names only queries and resources by id.
  - **Why this one is first.** This task renames calls an invited builder's app would make, `query`, `subscribeQuery` and `put`, and removes `subscribeSnapshots`. Those are cheapest before pre-alpha opens. The batches file changes no name an app calls, and it would otherwise carry today's listing through its own design.
  - **What that file rewrites of this one.** It replaces the host's `subscribe`, `subscribeQuery` and `catchUp` calls with one `sync`. So the subscribe entries DI9 adds, and the catch-up this task widens to every snapshot, are rewritten there. Its later pages also check the tree as it stands when each is read (its D26), where every page here reads the tree as it stood when the read began (D31).
  - **What that file must re-read.** It was written against this task as it stood on 2026-12-15. Its line on what this task removes names `querySnapshots`, which now stays. Its Pass 2 opens by checking its § *Current state* against the code this task leaves.
- **Row RM334 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md) comes before this in the table.** It names `subscribeSnapshots` among the raw subscribe calls, and it edits the same "Deleted" branch example in `coding-your-ui.md` that this task rewrites. This task owns that example. RM334 drops `subscribeSnapshots` from its list and leaves the example alone.
- **This task takes over row RM218 of [roadmap-backlog.md](../roadmap-backlog.md),** the undelete of an app's resource (D6). The row lists what was left to design, which DI11 and D10 settle.
- **What this task changes in other files' rows.** Phase 3 edits RM334's section of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md). Phase 4 moves row RM218 out of [roadmap-backlog.md](../roadmap-backlog.md) and rewords its row RM234. Phase 5 marks RM338's row built.
- **It owns no skipped test.** No `it.skip` in `packages/resources/test` or `apps/nebula/test` names a deleted resource, a listing or an undelete (grep, 2026-12-16).

## Current state

**Built already, and what becomes of each part:**

- **Carried over unchanged.** Every column the `Snapshots` table has, and its primary key. How `compileWhere` tests one row by its `value` and its own columns. The rule that a query gives an index something to look up or sets `allowScan`. A query's row in `Subscriptions`, with its roster and its cap of 200 at a node. `#whoReads`, `patchOf` and `PushMessage`. The store's slots, where a tombstone already sits at `store.resources[typeName][id]`. `orgTree.undeleteNode`, which stays the one way a tree node comes back. `idx_Snapshots_written`, on `(typeName, validFrom)`, which already holds every snapshot of a type in the order written. Each read that finds one resource's latest snapshot by its key, newest first, such as `latestRow` and `#getCurrentSnapshot`. `currentRecord`, `currentTypeName` and `#deletedNode` read that way too.
- **Left behind.** `idx_Snapshots_deleted` (D26).
- **Adapted.** The indexes that hold current rows come to hold each resource's latest row. Each key ends in `deleted` (DI15, DI6, D28). The `Snapshots` table gains a `latest` column, and `_SnapshotMeta` and `SnapshotMeta` gain `latest` (DI18). `resolveFilterPath` and the `Filter` type admit `meta.deleted`, `meta.validTo`, `meta.latest` and `resourceId`. `QueryDescriptor.filter` becomes optional. `#versionAt`, the `at` read inside `doCatchUp` and the replaced-row read in `#changes` ask DI1's question. `#readPage`'s second pass reads every resource written since the read began (DI13). `#latestBefore` already asks it for the listing. `store.query` is renamed and gains two siblings (DI14). `#readPage`, `#compile`, `#movedQueries` and `doCatchUp` lose their `query.deleted` branches. `canonicalQueryHash` loses its `deleted` element, since the filter it already hashes now says it. The transaction's ops gain `undelete` and rename `put` to `update` (DI20), on the host in `snapshots.ts`, and in the Client, where the switch that fills `ifUnchangedSince` gains `undelete`.
- **Left behind on the host.** `listingOf`, `refuseListing`, `isListing`, `SnapshotsSelector` and `QueryDescriptor.deleted` in `query-hash.ts`. `#catchUpListing`, `#readDeletedPage`, `#deletedRows`, `#listingHolds` and `#deletedChanges` in `resources.ts`. The `querySnapshots` and `subscribeSnapshots` members of the plane's `requests` surface as they are, which hold only tombstones. DI13 builds a `querySnapshots` over the engine, and no public `subscribeSnapshots`.
- **Left behind in the Client.** `subscribeSnapshots` and `querySnapshots` in `client-resources.ts` as they are, the branches on `query.deleted` in `#queryOnce` and `#readQueryPages`, and the two names in the method-kind table at the file's end.

**Every caller of what goes.** Found with `grep -rnE 'subscribeSnapshots|querySnapshots|listingOf|refuseListing|isListing|SnapshotsSelector'`, less `tasks/archive/`, which is frozen.

| Where | What it holds | Fate |
|---|---|---|
| `packages/resources/src/index.ts`, `client-index.ts` | the `SnapshotsSelector` export | removed |
| `packages/resources/src/errors.ts` | `PermissionDeniedError`'s JSDoc names `querySnapshots` | reworded |
| `packages/resources/test/deleted-listing.test.ts` | the listing's cases: who reads it, a delete entering it, a revoked read, a node deleted twice, a catch-up, an edge removed above, 3,000 tombstones in pages, a stale version | each rewritten against `subscribeDeleted`, except the selector's refusals, which go |
| `packages/resources/test/query-once.test.ts`, `client-resources.test.ts` | a refused selector, and the two methods in a table of every Client method | the case goes and the rows go |
| `packages/resources/test/filter-keys.types.ts`, `query/where.test.ts` | `'meta.deleted'` fails the type check, and is refused by message | each flips |
| `apps/nebula/test/offline/codegen-gate.test.ts` | a generated app's `'meta.deleted'` fails its type check | flips |
| `apps/nebula/test/test-apps/baseline/version-rule.test.ts`, `resources-door.test.ts`, `scope-isolation.test.ts`, `dev-studio/galaxy-resource-surface.test.ts` | the two door members, in each list of every member | the rows go, and `version-rule.test.ts`' `GATED` and `scope-isolation.test.ts`' `REQUESTS_REASONS` each gain a row for each new member |
| `apps/nebula/test/test-apps/baseline/no-ontology-still-boots.test.ts`, `plane-wipe.test.ts`, `chromium/refused-handle-browser.test.ts` | a listing used as one more kind of subscription | each uses `subscribeDeleted` |
| `apps/nebula/test/test-apps/baseline/for-docs.test.ts` | the docs' example of the tree's deleted nodes | rewritten with the docs |
| `/live` scenario `client-outcome` | a limb where a bad selector rejects | the limb goes, since a bad filter already has one |
| `/live` scenario `tree-change-moves-lists` | limb 9: a deleted node enters an open listing, and an undelete takes it out | the limb holds a query instead |
| `/live` scenario `catch-up-keeps-failing` | the two names in a list that classifies frames | the names go |
| `website/docs/nebula/api-reference.md` | the section on the two calls, the `deleted` line of `QueryDescriptor`, the bullet that says `meta.deleted` is refused, and pointers from the tree's section | rewritten |
| `website/docs/nebula/coding-your-ui.md` | `DeletedBranch.vue`, which holds a hand-made handle | reads `store.queryDeleted` |
| `website/docs/nebula/coding-your-ui.md`, `api-reference.md` | the lines that say a deleted resource is gone, and that the next Save writes over a deletion | reworded: it can be undeleted, and a Save of a deleted resource answers `deleted` |
| `.claude/rules/durable-objects.md` § *SQL naming and write costs* | the WHERE it gives `idx_Snapshots_node` | reworded |
| ADR-004's Consequences, and its line in `workflow.md` | a current query filters on the `validTo` sentinel | Larry's to reword |
| `docs/vision/auth.md`, its note on today's code | a listing names what was deleted, and no query reads earlier versions | Larry's to reword |
| [roadmap-backlog.md](../roadmap-backlog.md), row RM234 | that this task adds an `undelete` op and `querySnapshots` | reworded to say both exist |
| `apps/nebula/src/platform-embed.ts` | a generated copy of those two docs | regenerated by `apps/nebula/scripts/gen-platform.mjs` |
| `.claude/rules/mesh.md` § *Nebula reaches its resources the way an app does* | the two calls, in its list of what a Client calls | `subscribeSnapshots` goes, and the list takes the new names |
| ADR-026 | `subscribeSnapshots`, beside `subscribe` and `subscribeQuery`, and examples that call `client.resources.query` | the first name goes, and the others are renamed |
| every caller of `query`, `subscribeQuery` and `store.query`, in `packages/resources`, `apps/nebula`, the harness, Studio's UI and the docs | today's names for the current pair | renamed, and checked with a grep of the bare names |
| [roadmap-backlog.md](../roadmap-backlog.md), row RM218 | the undelete this task builds | the row leaves |

**How a generated app learns to show deleted resources today.** `apps/nebula/platform/AGENTS.md` and its skills say nothing about them. Its only line on deleting is that a delete goes through `client.resources.transaction`. The model learns the listing from the two docs above, which the bundle carries as `.platform/docs/`. Those docs show one use, the tree's deleted nodes under a "Deleted" branch, held by a raw handle. The store has no reader for a listing: `DeletedBranch.vue` calls `client.resources.subscribeSnapshots` itself and disposes it in `onBeforeUnmount`. Studio's own UI holds no listing.

## Design intent

A read is one engine, and each public call is that engine with a clause added to the caller's filter:

| Call | The clause the call adds | What it answers |
|---|---|---|
| `querySnapshots` | none | every snapshot |
| `queryLatest`, `subscribeLatest` | `{ 'meta.latest': true }` | each resource's latest snapshot, a tombstone or not |
| `queryCurrent`, `subscribeCurrent` | `{ 'meta.latest': true, 'meta.deleted': false }` | each resource that is not deleted |
| `queryDeleted`, `subscribeDeleted` | `{ 'meta.latest': true, 'meta.deleted': true }` | each deleted resource, as its tombstone |

Each call is on the Client, and the store is built on the Client:

| Where | What it offers | Who uses it |
|---|---|---|
| the Client, as `client.resources.queryCurrent` | every call in the table above, the subscribe calls as raw handles the caller disposes | any JavaScript that holds a Client, in a browser or not |
| the store, as `store.queryCurrent` | `queryCurrent`, `queryLatest` and `queryDeleted`, each a live list the store subscribes for and disposes | a page, and any other code that calls `createNebulaClient` |

The store needs Vue's reactivity and no browser: the harness builds one in Node. It has no `querySnapshots`, since history never enters it (DI14).

### What a filter names

- **DI16. A query's row is `{ resourceId, value, meta }`** (D20). A page of results already carries the three side by side on the wire, so every call's rows have this shape with no change. The `Snapshot` type the host and the Client hold stays `{ value, meta }` wherever it sits in a map keyed by the id, the store among them. That is the least to change, and the key already says whose it is. A snapshot has no id of its own: its `resourceId` and its `meta.validFrom` name it (D22).
- **DI2. A filter names any path of a row under one rule** (D7, D17, D18, D20). A value's field, a meta path and `resourceId` each stand wherever a path may stand, inside `$or` and `$not` too. Each takes the operators its type takes. This task opens the paths the compiler refuses or lacks today:

  | Path | Type | What it says of the snapshot |
  |---|---|---|
  | `meta.deleted` | boolean | it is a tombstone |
  | `meta.validTo` | moment | when it closed: the end of time while it is open, and its own `validFrom` on a tombstone |
  | `meta.latest` | boolean | it is its resource's latest snapshot (DI1) |
  | `resourceId` | id | whose snapshot it is. It has no prefix, and takes equality and `$in` |

  - **Every condition of a filter tests the same row.** So on a tombstone, `'value.amount'` is the amount the deal had when it was deleted, `'meta.validFrom'` is when it was deleted, and `'meta.recordedClaims.sub'` is who deleted it.
  - **A filter reads and answers booleans as `true` and `false`.** The compiler writes a filter's boolean as the literal 1 or 0, which is how SQLite stores one (C35). `metaOfRow` turns a stored flag back into a boolean on the way out. So `meta.latest` reads back as `true` or `false`, as `meta.deleted` does today, and no caller sees a 1 or a 0.
  - **C3.** `_SnapshotMeta` already declares `deleted: boolean` and `validTo`, so both resolve against the ontology as `meta.validFrom` does. DI18 adds `latest` to it.
  - **C14.** `subscribeLatest` with `{ $or: [{ 'meta.deleted': true }, { 'value.stage': 'open' }] }` holds each deleted deal and each open one. A result arrives once across the pages of its first read.
  - **C26.** `querySnapshots({ typeName: 'Deal', nodeId: 'sales', filter: { resourceId: 'd1' } })` answers `d1`'s snapshots and no other deal's. It reads them by the table's primary key, so it sets no `allowScan`.
- **DI17. A call may leave its filter out** (D19). An absent filter and `{}` are the same query, and match every row the call tests. On the latest, the current and the deleted pair it needs no `allowScan` (DI10). On `querySnapshots` it needs one, since it reads every snapshot of the type. So `subscribeCurrent({ typeName: 'Deal', nodeId: 'sales' })` holds every deal under `sales`. Today the same list is written with `filter: {}`, which the host already accepts with no `allowScan`.

### The engine

After the timeline in § *Objective*, the host holds three snapshots of `d1`. A row is `{ resourceId, value, meta }`, and these are the rows `querySnapshots` answers with `filter: { resourceId: 'd1' }`, and no other (C26):

| `resourceId` | `value` | `meta.validFrom` | `meta.validTo` | `meta.deleted` | `meta.latest` | `meta.recordedClaims.sub` |
|---|---|---|---|---|---|---|
| `d1` | `{ stage: 'open', amount: 5000 }` | `100` | `120` | `false` | `false` | alice |
| `d1` | `{ stage: 'open', amount: 5000 }` | `120` | `120` | `true` | `false` | bob |
| `d1` | `{ stage: 'open', amount: 4000 }` | `150` | the end of time | `false` | `true` | alice |

Every other call picks from these rows by its clause. `queryLatest` and `queryCurrent` answer the third row, and `queryDeleted` answers none. Had alice not undeleted `d1`, the tombstone would have `meta.latest` `true`: `queryLatest` and `queryDeleted` would answer it, and `queryCurrent` would answer none.

- **DI13. One engine tests every snapshot of a type against a filter** (D14). A row is in a result when it is of the query's type, sits under the query's node and matches the filter. It was also written by the moment the read began, which the first bullet explains. The engine adds no condition of its own about `deleted` or `latest`: a filter says both. It answers both, and `validTo`, as they stood when the read began (DI1).
  - **The moment is the engine's own, and no caller picks it.** It is the moment a read began. Every page of that read answers the rows as they stood then, so a write that lands between two pages changes nothing in the later page. A subscriber hears of that write by its own message. A catch-up uses two such moments, the tab's and the page's. A caller who wants the past says so with a filter and no new call. `querySnapshots` with `{ 'meta.validFrom': { $lte: m }, 'meta.validTo': { $gt: m } }` answers each resource that was current at the moment `m`. With `m` at `110`, it answers `d1`'s version from `100`.
  - **What "as it stood then" changes in a row.** A row written after the moment is not answered. A row closed after the moment is answered as open, with `validTo` at the end of time, since at that moment it was. Its `latest` is answered as it was then too (DI1).
  - **A later page of a read finds every resource written since the read began, and answers each as it stood then** (D29). The page's own read skips every row written after that moment. A second pass then reads `idx_Snapshots_written` for each snapshot of the type written since. For each resource it finds, it reads the version the read began with, by key. It carries that version if it then matched the filter, sat under the query's node, and falls in this page's part of the order. So a resource deleted, undeleted or changed out of the result between two pages still arrives as it stood. This pass replaces today's second pass, which looked only at current rows that still matched. It costs one read per later page, of the type's writes since the read began. A first page needs no pass.
  - **So a page of the read changes those two fields in a row's `meta` before it sends the row.** The stored row is untouched. Today `#versionAt` finds such a row and the page sends it as stored, with the `validTo` it was closed at. A subscriber then holds a current resource whose `validTo` is a moment, until the closing write's own message arrives.
  - **C36.** A resource is updated between the first and second page of a read, and its place is in the second page. That page carries the version the read began with, its `meta.validTo` at the end of time and its `meta.latest` `true`. The update reaches a subscriber by its own message.
  - **`querySnapshots` is the engine called directly.** It reads once and holds no subscription, and it adds no clause to the caller's filter.
  - **Its subscription with nothing added has no public call** (D16). A host hands a caller one object to call the plane through, `Resources.requests`, and every call a Client or another node can make is a member of it. The bare subscription is no member of it, no method of the Client, and nothing in the docs. A written snapshot keeps its value, so such a subscriber would hear only each new one, which a latest subscription already gives it.
- **DI1. `'meta.latest': true` is answered from the stored column, except for a resource written since the read began.** A resource's latest snapshot is its newest one written by the moment the read began. DI18 stores which one that is now.
  - **For a resource not written since the read began, the stored column answers it,** and the engine reads no other row.
  - **For a resource written since, the engine works out what `latest` was when the read began,** as it does for `validTo`. A row whose column is 1 was latest then if it was written by then. A closed version was latest then if it closed after the read began. Only a tombstone whose column is 0 needs a look at the snapshot after it.
  - **C1.** `Snapshots` has the primary key `(resourceId, validFrom)`, so that look is one row, read by key.
  - **C2.** Every closed snapshot but a tombstone is followed by one whose `validFrom` is its `validTo`. So "latest and not deleted" and today's span test pick the same row, whenever the read began. So `subscribeCurrent` holds the resources `subscribeQuery` holds today.
  - **C23.** After the timeline in § *Objective*, `d1`'s latest snapshot is the version from `150`. So `querySnapshots` with `{ 'meta.latest': false }` answers the version from `100` and the tombstone at `120`.
- **DI5. Every row is seen through today's tree: the past through the window of now.** A query names a node. A row is under it when the node the row was written at is under the query's node in today's tree. The row's age does not matter, and neither does where its node sat in the tree when the row was written. [time-series-cube.md](../time-series-cube.md) § *Objective* makes the same choice for a chart.
  - **An example.** The Payments unit moved from the Retail division to the Platform division in October. `querySnapshots` under Platform answers the snapshots of Payments' deals from every month, the months before the move among them. Under Retail it answers none of them.
  - **Why today's tree: it is what the caller's grant covers.** A query asks `read` once, at its node, and a grant reaches everything beneath that node today. A read through the tree of the past would answer rows at nodes the caller holds no grant over now.
  - **Why today's tree: it is what a person asks about.** Someone who runs Platform today asks about what Platform is today, and its history comes with it.
  - **How.** The host collects the ids of the query's node and every node under it, once for a read, from `nodesAtOrBelow`. It hands them to SQLite as one bound JSON array, in `nodeId IN (SELECT value FROM json_each(?))`. So the statement has no list of `OR`s and the count of nodes meets no cap on bound values. `#readPage` does this today for current rows, and the engine does it for every row.
  - **"Today" is the moment the read began, for every page of it** (D31). Say Payments moves from Retail to Platform between two pages of a read under Retail. The later page still answers Payments' deals, as they stood when the read began. A node moved in between two pages adds nothing to the later page.
    - **A tab that holds the list still ends right.** The Client holds every message that arrives while a read runs, and applies them after its last page. So the tree change's own message takes Payments' deals out after the later page brought them.
    - **A later page rebuilds the set from the tree at its cursor's moment,** and the caller can name any moment there. So at a node no longer under the query's node, the page keeps rows only where the caller holds `read` now (D31). In nearly every read no node has left, and the check asks nothing.
    - **A catch-up tests a row against the tree at each of its two moments,** as `doCatchUp` does today.
  - **A row's node is the one its resource was at when that snapshot was written.** A tombstone sits at the node its resource was deleted from.
  - **A deleted node is not in today's tree,** so a row at it is in no result until the node is undeleted.
  - **C8.** A tombstone at a deleted node is in no result above it. Once the node is undeleted, the tombstone enters each query above it that its filter matches, by the tree change's own message.
  - **C37.** A deal is created at a node under Retail and later moved to a node under Platform. `querySnapshots` under Platform answers its snapshots from the move on. Under Retail it answers the ones from before.
  - **Only `querySnapshots` can split a resource that way.** The latest, the current and the deleted calls answer one row for a resource, its latest, so each lists it under the node it was last at. A deal moved to Platform and then deleted is in Platform's deleted list and not in Retail's, and an undelete brings it back at that node.
- **DI19. The tree's own reads of a past tree keep the test they have, and it is the current pair's clause.** The tree asks which nodes it held at a moment, and a node deleted then is not one of them. `nodeValueAt` and `#treeAt` ask it by the span that covers the moment, which is "open as of the moment" in DI13's words. A node's tombstone covers no time, so the span never finds one, which is the answer the tree wants. So nothing here changes how a past tree is rebuilt.
  - **C30.** Each read that finds one resource's latest snapshot by its key answers the same row with or without the `latest` column (§ *Current state*).

### The calls

- **DI9. The latest, the current and the deleted pair are each the engine with one clause added** (D11, D12, D13). A pair is a query call and its subscribe call, such as `queryLatest` and `subscribeLatest`. The table that opens § *Design intent* gives each pair's clause. The entry writes the clause's keys into the top level of the caller's filter. D25 refuses a filter that names one of them, so no key is written twice.
  - **Where the clause is added.** The plane has an in-process entry for each read today, `doQuery` and `doSubscribeQuery`, and a member of `Resources.requests` calls it when a Client's call arrives. After this task there is an entry for each call: `doQueryCurrent`, `doQueryLatest`, `doQueryDeleted` and `doQuerySnapshots`, and one for each subscribe. An entry adds its clause and calls the engine, which is private to the plane.
  - **Our own code calls the entries.** The Galaxy's agent loop reads its chat's messages and rounds through `doQuery`, in-process and with no socket (`mesh.md` § *Nebula reaches its resources the way an app does*). Those calls become `doQueryCurrent`. So no caller, ours or an app's, gets every snapshot except by asking for `querySnapshots`.
  - **A call refuses a filter that names a path its own clause fixes** (D25). The current and the deleted pair fix `meta.latest` and `meta.deleted`, and the latest pair fixes `meta.latest`. The refusal is a `QueryError` that names the call to use: the deleted pair for `'meta.deleted': true`, the current pair for `false`, and the latest pair or `querySnapshots` for anything else. It applies wherever the filter names the path, inside `$or` too. The entry makes the check, so the engine has no such rule: `querySnapshots` takes every path.
  - **C38.** `queryCurrent` with `{ 'meta.deleted': true }` is refused, and the error names `queryDeleted`. `queryLatest` with the same filter answers each deleted deal.
  - **C22.** `queryLatest` with a filter `f` answers what `querySnapshots` answers for `{ ...f, 'meta.latest': true }`. The same holds for the current and the deleted read with their clauses.
- **DI3. The engine stores and hashes a filter with the call's clause already in it, so it has one kind of subscription.** It keeps no record of which call opened one. So `subscribeDeleted` with `{}` and `subscribeLatest` with `{ 'meta.deleted': true }` are the same live query: each stores `{ 'meta.deleted': true, 'meta.latest': true }`, and `canonicalQueryHash` sorts a filter's keys. `QueryDescriptor.deleted` goes, since the clause says what it said.
  - **C4.** `canonicalQueryHash` hashes the filter. So the deleted list and the current list under `sales`, whose filters differ by the added clause, have different hashes with no element of their own.
- **DI14. The store holds each resource's latest snapshot and nothing older** (Larry, 2026-12-16). `store.query` becomes `store.queryCurrent`, beside a new `store.queryLatest` and `store.queryDeleted`. A deleted resource's slot holds its tombstone, which a "Deleted" list renders. A snapshot in the store carries `meta.latest` `true`, the copy the Client holds of its own commit included. History never enters the store and is never edited. `querySnapshots` answers rows to the code that called it, each keyed by its resource id and `validFrom`.
- **DI4. A subscription takes the same paths, in the same order, whichever call opened it.** Its first read comes in pages, each as of the moment the read began. A commit's message patches it. A catch-up patches it from the tab's moment to the page's. A tree change moves what sits at the nodes that came under its node or left it. A subscriber who loses `read` is sent the denial. A version change ends it. It counts toward the 200 live queries a type may have at a node.
  - **A write that moves a resource from one list to another reaches a tab as one message, and the store applies it in one step.** No render shows the resource in both lists or in neither.
  - **A tree change moves a tombstone as it moves any row.** `#rowsAt` reads the rows at the nodes that came under a query's node or left it, through `idx_Snapshots_node`. Today it reads open rows. After this task it reads each resource's latest row there, and the subscription's stored filter says whether a tombstone matches, as it says every other condition. `#deletedRows` did this for the listing, and goes.
  - **C5.** A delete of `d1` reaches a tab that holds both `openDeals` and `deletedDeals` in one message. `d1` leaves `openDeals` and enters `deletedDeals` in one step. An undelete does the reverse.
  - **C6.** A catch-up across a tree change answers `deletedDeals` with a patch, where `#catchUpListing` answers `readWhole` today.
  - **C7.** A deal current when a read began and deleted before its second page is in that page of `openDeals`, as it stood, and in no page of `deletedDeals`. The tab hears of the delete by its own message.

### What a read costs

The indexes on `Snapshots`, today and after this task (D26, D28). An index's column written as `stage` is the field's SQL expression, which `compileIndex` writes. A resource's latest row is the one with `latest = 1`, a tombstone or not:

| Index | Keyed on today | Its WHERE today | After this task | What reads it after |
|---|---|---|---|---|
| the primary key | `(resourceId, validFrom)` | none | unchanged | a read by id, and a filter that names `resourceId` |
| `idx_Snapshots_node` | `(nodeId, typeName)` | `validTo` at the end of time | `(nodeId, typeName, deleted) WHERE latest = 1` | the current, the deleted and the latest pair, by node |
| each index an app declares with `@index`, such as `Deal`'s on `stage` | the app's fields | its type, and `validTo` at the end of time | the app's fields, then `deleted`: `(stage, deleted) WHERE typeName = 'Deal' AND latest = 1` | the same pairs, by the indexed fields |
| `idx_Snapshots_orgNodes` | `(resourceId)` | `_OrgNode`, and `validTo` at the end of time | `(resourceId, deleted) WHERE typeName = '_OrgNode' AND latest = 1` | the tree's rebuild, and the list of its deleted nodes |
| `idx_Snapshots_deleted` | `(typeName, resourceId)` | `deleted = 1` | dropped | nothing |
| `idx_Snapshots_written` | `(typeName, validFrom)` | none | unchanged | `querySnapshots`, every pair's catch-up, and every later page of a read (DI13) |

So the current, the deleted and the latest pair each read what they answer. `querySnapshots` stays slow on a type with a long history, and that work comes later (D15).

- **DI10. The index rule is the one every query meets, and it reads the filter, not the call** (D9). A query gives an index something to look up, or sets `allowScan`. The call's clause is in the filter by then (DI3), so the engine judges the filter it receives:
  - **An app's index serves a filter that says `'meta.latest': true` at its top level and gives the index's first field something to look up.** Each such index is partial on `latest = 1`, so a query that does not say it cannot use one. Each pair's clause says it. A `querySnapshots` filter says it only when its caller writes it.
  - **`idx_Snapshots_node` serves a filter that names only its own columns,** `'meta.latest': true` and `meta.deleted`. So a pair called with no filter reads by node and sets no `allowScan`, as `query` with `{}` does today.
  - **The primary key serves a filter that names `resourceId`** (C26).
  - **Any other filter sets `allowScan`.** That covers a filter on a field no index starts with, and `querySnapshots` with neither `resourceId` nor `'meta.latest': true`. A meta path other than those two gives no index anything to look up.
  - **C41.** `querySnapshots` with `{ 'value.stage': 'won' }` and no `allowScan` is refused. With `{ 'meta.latest': true, 'value.stage': 'won' }` it is answered through `Deal`'s index on `stage`, as `queryLatest` with `{ 'value.stage': 'won' }` is.
  - **C15.** `subscribeDeleted` with `{ 'value.stage': 'won' }` and no `allowScan` is answered through `Deal`'s index on `stage`. On a type with no such index it is refused with the `QueryError` any unindexed filter gets.
  - **The tree's deleted nodes are a query like any other,** `store.queryDeleted` of `_OrgNode` at the root. A query of `_OrgNode` always may scan, applies no subtree and asks passage alone, as it does today (ADR-008). So everyone the host admits sees which nodes were deleted.
  - **C9.** `store.queryDeleted({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID })` holds the tree's deleted nodes, with no `allowScan`.
  - **The tree's history is readable by everyone the host admits.** `querySnapshots` of `_OrgNode` answers every past version of every node, with the grants each held and who wrote it. That is ADR-008's rule for the tree, applied to its history.
  - **C31.** A member with no grant at `sales` reads `sales`' past versions through `querySnapshots` of `_OrgNode`.
- **DI15. "Current" is `latest = 1 AND deleted = 0` in every read, and no read tests the end-of-time constant** (D17, D24). The indexes that hold latest rows come to hold tombstones, and a tombstone's `validTo` is its own `validFrom`. So an index's WHERE says `latest = 1`, and a query has to say the same to use it.
  - **The current pair's clause compiles to that text,** as any filter's conditions compile. DI1 says how the engine answers `latest` for a resource written since the read began.
  - **An index's WHERE and a query's WHERE must say the same thing, or SQLite does not use the index.** `currentRowsSql` is the function that writes that shared text today. For `Deal` it is `typeName = 'Deal' AND validTo = '9999-01-01T00:00:00.000Z'`, which `compileIndex` puts in each index and `compileQuery` at the start of each query. After this task an index says `typeName = 'Deal' AND latest = 1`. A query gets the type from the function and `latest = 1` from its call's clause, compiled as any condition is (C35). The function takes a name that fits what it writes.
  - **A few reads outside the query compiler change the same way.** Each has `validTo` compared to the end of time written into its own SQL, to mean "the row that is current". Each says `latest = 1 AND deleted = 0` instead:
    - each read of the tree's current nodes in `snapshots.ts`, `CURRENT_NODES_SQL` among them
    - `liveValues`, which reads current values to check them against a new ontology
  - **`meta.validTo` stays a stored column** that a filter names (D18). The engine tests it to answer a row as it stood when a read began.
  - **C20.** "Latest and not deleted" is the same set of rows as `validTo` at the end of time. So `queryCurrent` answers the rows `query` answers today, through the same indexes. Where the filter fixes the index's other columns, its `deleted = 0` seeks past the tombstones those indexes now hold (DI6).
  - **C35.** The compiler writes `'meta.latest': true` as the literal `latest = 1`, as it writes every boolean, and never binds it. A page of a read names its index with `INDEXED BY`, and SQLite refuses such a statement with `no query solution` when the index's condition is bound (`durable-objects.md` § *A partial index and a bound parameter*, measured 2026-12-16). A bound JavaScript boolean would also match no row.
  - **C24.** Today each read that tests the constant means "latest and not deleted", and is right: the tombstones are read by paths of their own. So the change moves text and fixes no wrong answer.
  - **C25.** After it, `grep -rn 'END_OF_TIME' packages/resources/src apps/nebula/src` prints only these, and no other read:
    - the constant's definition and its exports
    - the table's column default
    - the writes of an open row
    - the default of a moment or a bound
    - the `validTo` a page of a read answers for a row that was open when the read began (DI13)
- **DI6. `deleted` is the last column of each index that holds latest rows, and each stays partial on `latest = 1`** (D26, D28). No experiment decides it: an index can change later and break no caller.
  - **Why last.** The index's own columns come first, so each pair seeks on them as `query` does today. A filter that fixes each of them by equality then seeks to exactly its rows in every pair, `deleted` included. `(stage, deleted)` takes `stage = 'won' AND deleted = 0` as one seek. The latest pair fixes no `deleted`, so it reads both values under the same seek, and the compiler's test of which index serves a filter is unchanged.
  - **What it costs.** A range on the index's field, such as `'value.amount': { $gt: 1000 }` on an index on `amount`, steps over the other kind of row in that range. The current pair steps over the tombstones' entries, and the deleted pair over the current rows' entries. It tests `deleted` in each entry, and reads no row for an entry it skips. On a type that is mostly deleted, such as finished jobs, the current pair's range read steps over many.
  - **The order of a read.** A page of the read is ordered by the index's columns the filter does not fix by equality, then `resourceId`, as today. So the latest pair's order and its cursor gain `deleted`, and the current and the deleted pair's do not.
  - **Why partial, and not `latest` as a key column.** A partial index holds one entry for a resource. With `latest` in the key it would hold one for every snapshot ever written, so it would grow with history, and every update would move the old row's entry as well as add the new one.
  - **C10.** A deleted pair's first read opens index entries only for the latest tombstones of its type at the nodes under its node. `experiments/experiment-tombstone-listing/RESULTS.md` measured today's listing at 250 rows read for 100 results out of 125 tombstones.
  - **C11.** Nothing has measured a read or a write through the indexes that hold latest rows.
  - **C12.** The count follows the deleted resources under the query's node, and counts a resource once however often it was deleted. A query at a node with 3 deleted deals, on a host with 10,000, reads about 3 entries. Today's listing reads 10,000.
  - **C39.** A tombstone undeleted after a read began is in no index by the time a later page is read. The page still answers it, as it stood, through the pass over resources written since the read began (DI13).
  - **C40.** A delete writes one more row for each index that holds its type's latest rows, and one less for the dropped index. A create, an update and a move write the rows they write today.
  - **C21.** `querySnapshots` reads every snapshot of the type the host holds, through `idx_Snapshots_written`. Every pair's catch-up reads that index too, as the current pair's does today.

### The writes

- **DI18. `latest` is a stored column, 1 on each resource's newest snapshot and 0 on every other** (D21). It is `latest INTEGER NOT NULL CHECK (latest IN (0, 1))`. `_SnapshotMeta` gains `latest?: boolean`, so a snapshot read back carries it.
  - **Who writes it.** A create and an undelete write 1 on the row they open. An update, a move and a delete already rewrite the row they close, and set it to 0 in that write. An undelete also sets the tombstone it follows to 0. That is one more row written at each undelete, and the one time a tombstone changes after it is written.
  - **One function writes every snapshot row.** Two do today, each with its own `UPDATE` and `INSERT`. `#writeSnapshot` writes a transaction's ops. `#writeAsPlane` writes every tree node and each platform resource the plane makes. Both come to call one function that closes the row before, clears `latest` on it or on the tombstone before, and inserts the new row.
  - **A tree write stays out of `transaction` itself.** A transaction awaits the validator, checks the tree's permission and takes `ifUnchangedSince`. A tree write is synchronous, makes the tree's own checks, and runs before any ontology is installed. The host already keeps a transaction's ops off the tree: `_OrgNode` lists no op a Client's transaction may send, and `transaction` checks that list before it runs anything. It is a check on the host, not one the types make. The list's ops are `ClientTransactionOp` in `platform-types.ts`, which gains `undelete` and whose `put` becomes `update`. The tree's past stays readable for attribution and for undoing a change, through `querySnapshots` of `_OrgNode` (DI19).
  - **`orgTree.undeleteNode` writes through that function,** so a node's tombstone is cleared where a deal's is.
  - **C32.** `grep -n 'INSERT INTO Snapshots' packages/resources/src` prints one statement, and `grep -n 'UPDATE Snapshots'` one.
  - **C27.** For every resource, a tree node among them, exactly one snapshot has `latest` 1, after every transaction and after every write of the plane's own.
  - **C29.** A node deleted, undeleted and deleted again has two tombstones, and only the second has `latest` 1. Missed, `store.queryDeleted` of `_OrgNode` would list a node that is back in the tree.
  - **C28.** An update, a move and a delete write the rows of `Snapshots` they write today, and an undelete writes one more than a create. C40 counts the rows written to indexes.
- **DI20. A transaction's `put` op is named `update`** (D23). It is the same op under a new name: `{ op: 'update', ifUnchangedSince, value }`, where `value` is the whole value. The ops are then `create`, `update`, `move`, `delete` and `undelete`. `put` is not kept as a second name.
  - **What the rename covers.** `OperationDescriptor`, the Client's own op type in `frontend/conflict-outcome.ts`, every caller in `apps/nebula/src`, the tests and the harness. It also covers the words a reader is taught: `website/docs` and the guidance under `apps/nebula/platform`, where "put" in prose is read line by line.
  - **C33.** `grep -rnE "op: ?'put'|op === 'put'|case 'put'" packages apps website/docs` prints nothing.
  - **C34.** A transaction that sends `{ op: 'put', … }` is refused as an op the host does not know, and writes nothing.
- **DI11. A transaction undeletes a resource with `{ op: 'undelete', ifUnchangedSince, value? }`** (D6, D10). The op writes one snapshot after the gap, at the node the tombstone sits at. That snapshot is the resource's latest from then on. The tombstone keeps its value and its moments, and its `latest` goes to 0 (DI18). So the resource leaves each query whose filter asks for `'meta.deleted': true` and enters each other query it matches, through `#changes`, as any write does.
  - **The version it names.** `ifUnchangedSince` is the tombstone's `validFrom`, which a page reads from the tombstone its query holds. It must match with or without a value. When the op leaves it out, the Client fills it from the tombstone the store holds, as it does for an `update`, a `move` and a `delete`. An op that names an older tombstone, or a version from before the delete, fails as a conflict.
  - **Its value.** With no `value`, the new snapshot carries the value the tombstone carries. With one, it carries that value, so one write restores and edits.
  - **It runs through `update`'s code.** Past the test of whether the resource is deleted, an `undelete` is an `update` whose value defaults to the tombstone's. Validation, the permission check, the recorded claims and the recognition of a repeat are `update`'s.
  - **Permission.** It asks `write` at the tombstone's node, as an `update` does, and is refused with `NodeNotFoundError` at a deleted node, as a create there is.
  - **The installed ontology checks the value an undelete writes, whichever value it is.** A tombstone can hold a value the ontology has since stopped accepting. An undelete with no `value` then fails as `validation-failed`, and the page sends it again with a value the ontology accepts.
  - **C18.** An undelete with no `value`, of a tombstone whose value the installed ontology refuses, fails as `validation-failed` and writes nothing. The same op with an accepted `value` commits.
  - **What each op answers.** An `update`, a `move` and a `delete` of a deleted resource still answer `deleted`. An `undelete` of a resource that is not deleted is refused. An `undelete` sent twice is recognized as a repeat (ADR-005).
  - **A tree node is not undeleted this way.** An `undelete` op that names one is refused by `#refusePlatformTypes` on the host, as a `delete` of one is, and the refusal names `orgTree.undeleteNode`. A node comes back through `orgTree.undeleteNode`, which checks the tree's shape.
  - **C16.** An `update` of a deleted resource answers `deleted`. An `undelete` of a current one is refused, and so is one that names a tree node. The same `undelete` sent twice commits once.

### The docs and the check

- **DI8. The docs teach the calls as one set, and one way to list the deleted, which reads the store.** `api-reference.md` drops its section on today's two calls. It gains the table that opens § *Design intent*, with what each scan costs. Its table of a filter's paths gains `meta.deleted`, `meta.validTo`, `meta.latest` and `resourceId`, and it says a filter may be left out. Its transaction section gains `undelete` and names `update`. `DeletedBranch.vue` reads `store.queryDeleted` and holds no handle. `coding-your-ui.md` gains a second example, a list of an app's own deleted resources with a Restore button: it reads `store.queryDeleted({ typeName: 'Todo', nodeId })` and sends `{ op: 'undelete' }`. Without it a generated app copies the tree's example and calls `orgTree.undeleteNode` for a deal. `for-docs.test.ts` checks both. `apps/nebula/platform/AGENTS.md` gains nothing about deleted resources, since the docs already carry it. DI20 covers its `put`.
- **DI12. The check is a `/live` scenario with two people's tabs.** Each tab holds `openDeals` and `deletedDeals`. One person deletes `d1` and then undeletes it. In both tabs `d1` leaves `openDeals` and enters `deletedDeals`, then goes back.

## Constraints

- **ADR-004.** A delete is a tombstone that covers no time, and an undelete opens a snapshot after the gap. Its Decision says a write never changes a past snapshot. Every write already changes the row it closes, the newest one, by its `validTo`, and from this task by its `latest`. An undelete changes the tombstone's `latest` and nothing else, as a write closing the newest row does. Its Consequences say a query across resources filters on the `validTo` sentinel. After this task such a query says latest and not deleted, which picks the same rows (C20).
- **ADR-005.** An `undelete` names the moment it was working from, and its repeat is recognized. `#successorOf` in `snapshots.ts` already reads a successor across a gap for that.
- **ADR-016.** An undelete records the full claims it ran under, through the projection every snapshot's `recordedClaims` comes from.
- **ADR-026.** Every refusal here rejects, and nothing throws at the call. Its text names `subscribeSnapshots`.
- **ADR-008.** A read of `_OrgNode` asks passage alone, deleted or not (C9).
- **ADR-024.** A platform type changes only by gaining an optional field. `_SnapshotMeta` gains `latest?: boolean`, which changes every app's ontology version once.
- **`security.md` § *Permission checks before resource mutation*.** `#refusePlatformTypes` judges an `undelete` on a `_` type by that type's entry in `PLATFORM_RESOURCE_TYPES`, as it judges every op from a Client.
- **`mesh.md` § *Nebula reaches its resources the way an app does*.** Its list of what a Client calls loses `subscribeSnapshots` and takes the new names. The Galaxy's own code calls neither of today's two listing calls.
- **`live.md`.** The `/live` scenario is written first. The change alters what a Client hears back, so the build ends with a deployed pass of the scenarios it wrote or touched.
- **`studio-guidance.md` and `documentation.md`.** The two docs are part of the guidance a model reads each turn. Their examples are checked against `for-docs.test.ts`, and `platform-embed.ts` is regenerated from them.
- **The gate is `deploy`.** `Snapshots` gains a column and its current indexes a new WHERE, each edited into its one `CREATE`, and one index goes, as `durable-objects.md` § *Initialization* allows until the wipe. A row in `Subscriptions` stores its query's descriptor, and one stored for a listing carries `deleted: true`. The build raises `KEPT_GENERATION`, so the test target's deployed pass claims new kept apps (C13).
  - **C13.** Nothing built before the change is read after it where it matters. Production's next deploy is a wipe (§ *RM50: The wipe* of the roadmap), and a local host is built fresh by each run. A kept app's reset leaves its Universe's `Snapshots` table as it was, so only new kept apps hold the new column and indexes (`durable-objects.md` § *Initialization*).

## Beyond this task

- **A batch names only queries and resources by id,** which [a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md) builds on.
- ⚠️ Design consideration: the work on speed comes after this task (D15), as row RM341 of [roadmap-backlog.md](../roadmap-backlog.md). It covers which indexes hold history, what a catch-up reads, and how a query names the indexes it uses. `experiments/experiment-tombstone-listing` is the fixture to grow for it. The candidates on record:
  - an index on a meta path
  - indexes over every snapshot with `validTo` last in their keys, which make a read as of a past moment a seek. Each then grows with history, and an update writes one more row for each (Larry's question, 2026-12-16).
- ⚠️ Design consideration: the time-series work reads history through `querySnapshots` and keeps it in a form of its own, one prototype chain for each resource with a level for each change (Larry, 2026-12-16). Nothing here may put history in the store.
- **A write that sends a patch** is `tasks/roadmap-backlog.md`, row RM339. An `update` and an `undelete` here take a whole value, and RM339 adds a `patch` field to both, so nothing in this task waits on it.

## Open questions

None.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | A type's deleted resources are an ordinary query, whose filter names `'meta.deleted': true`, and today's listing calls, `subscribeSnapshots` and `querySnapshots`, go (Larry, 2026-12-15). D12 adds calls that say it for the caller, and D14 gives the name `querySnapshots` to a new call. | Keeping the listing as a call of its own. Its path differs from a query's: its read is not as of one moment, it is read whole whenever any node was written, and it takes no other condition. |
| D2 | The query path asks for a resource's latest version at or before a moment. A tombstone means deleted then, and anything else is current then (Larry, 2026-12-15). D21 stores which version is latest now, and DI1 says when the engine still looks. | Finding the version whose span covers the moment. A tombstone has zero length, so no span covers one. |
| D3 | `deleted` is one more thing a filter matches, false unless the filter says true (Larry, 2026-12-15). D11 replaces the default: the engine has none, and each call adds its clause. | A filter that may not name it, as since 2026-11-28. A page then needs a second call for the deleted. |
| D4 | `meta.validTo` stays refused (Larry, 2026-12-15). Replaced by D18. | Opening it with `meta.deleted`. A result's `validTo` is the end of time, or for a tombstone its own `validFrom`, so it says nothing the other two paths do not. |
| D5 | It builds in pre-alpha, before the first invite and before [a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md) (Larry, 2026-12-15). | After the invites. An invited builder's app would start to call `subscribeSnapshots`, and a call is harder to remove once an app depends on it. |
| D6 | This task adds the undelete of an app's resource, and its check uses it (was Q1, Larry, 2026-12-15). | Checking an undelete only on a tree node, and leaving a deal's to RM218. The check would then name a resource no page can bring back. |
| D7 | `meta.deleted` stands anywhere in a filter a path may stand, and the docs teach what it costs (was Q2, Larry, 2026-12-15). | Allowing it only at a filter's top level. Where a cost is the reason, the choice is the user-developer's. |
| D8 | `'meta.deleted': false` is a condition like any other, and the engine hashes each filter as it receives it (was Q3, Larry, 2026-12-15). The call adds its clause before the engine sees the filter (DI3), so the engine hashes one filter whichever call sent it. | A rule in the engine that drops the clause before hashing. That tunes the engine for `deleted` before any need has shown. |
| D9 | A filter that names `meta.deleted` meets the index rule every query meets (was Q4, Larry, 2026-12-15). | Excusing it from `allowScan`. That treats one meta path differently from a value's field, which is the mistake this task exists to undo. |
| D10 | An `undelete` takes an optional `value`, its `ifUnchangedSince` must match either way, and it reuses the code of `put`, which D23 renames `update` (was Q5, Larry, 2026-12-15). | Restoring only the tombstone's value. A page would need a second write to edit, and a value the ontology no longer accepts could never come back. |
| D11 | The engine has no default for `deleted`: each call that wants one adds the clause, in its entry on the plane (DI9) (was Q7, Larry, 2026-12-15 and 2026-12-16). D14 says what the engine tests. | A default inside the engine. It is the one rule that treats `deleted` unlike any other path. |
| D12 | There are four sets of rows, each with a one-time read and a subscription, named by one suffix. `querySnapshots` tests every snapshot, and D16 keeps its subscription private. `queryLatest` and `subscribeLatest` test each resource's latest snapshot. The current pair adds `'meta.deleted': false` to that, and `queryDeleted` and `subscribeDeleted` add `true`. Today's `query` and `subscribeQuery` are renamed to the current pair (Larry, 2026-12-16). | The latest pair with only the current pair over it. A page's list of deleted deals is a real screen, and should have a call that says so. One pair with a descriptor field that names the rows: Larry preferred the names. |
| D13 | The not-deleted pair is `queryCurrent` and `subscribeCurrent` (was Q8, Larry, 2026-12-16). | `Active`. ADR-004 and the code already call a version that is not closed the current one, and an app's own types use the word, as in an active deal. |
| D14 | The engine tests every snapshot, history and deleted included, and this task builds every call over it. The store holds only each resource's latest snapshot, and history takes a path of its own. `querySnapshots` is public now: the aggregation work reads through it, and Larry's experiments toward that work start before it does (Larry, 2026-12-16). | The engine over latest snapshots now, and history later. The set of calls would be finished twice, and the wrappers rebuilt under the second engine. |
| D15 | This task adds no index and no way to name one, and leaves history and catch-ups as slow as they are (was Q6, Larry, 2026-12-16). D24 and D26 change the indexes that hold current rows. | Deciding every index here by an experiment. The calls are worth finishing first, and speed changes none of them. |
| D16 | `querySnapshots` is public, and the engine's bare subscription has no public call, for now and perhaps for good (Larry, 2026-12-16). | A public `subscribeSnapshots`. Studio's agent would write it into a generated app before it is fast. A one-time read costs once, where a subscription costs at every write. |
| D17 | A filter names `'meta.latest': true` for a resource's latest snapshot, and every read that tests the end-of-time constant switches to it (was Q9, Larry, 2026-12-16). D21 replaces the half of this row that turned storing down. | A clause only the door adds: `querySnapshots` could not ask what `queryLatest` asks. Marking a tombstone when an undelete follows it: that changes the table, and a read as of an earlier moment still looks at later rows. |
| D18 | A filter names `meta.validTo`, on every call (was Q10, Larry, 2026-12-16). It replaces D4. | Keeping it refused. It is a stored column like `meta.validFrom`, and `querySnapshots` reads rows where it differs. |
| D19 | A filter may be left out on every call. An absent one is `{}`, which matches every row the call tests. On a pair it needs no `allowScan`, as `{}` on `query` does today (was Q12, Larry, 2026-12-16). | Requiring the caller to write `filter: {}`, as today. It is noise on the plainest list a page asks for. |
| D20 | A snapshot is `{ resourceId, value, meta }`, and a filter names `resourceId` (was Q13, Larry, 2026-12-16). | `meta.resourceId`. The id says which resource a snapshot is of, and is no fact about one version. Adding the id to every held `Snapshot`: the maps and the store are keyed by it already, and leaving them is the least to change. |
| D21 | `latest` is a stored column of every snapshot (was Q11, Larry, 2026-12-16). It replaces the half of D17's row that turned storing down. | Working it out at each read. The later work on speed needs a column to index, and after the wipe a new column needs a migration that fills it for every snapshot. |
| D22 | A snapshot has no id of its own: its resource's id and its `validFrom` name it (Larry, 2026-12-16). | A separate id. The pair is already the table's primary key and unique, since a transaction has one moment. A second key is a column and an index written at every write. |
| D23 | A transaction's `put` op is renamed `update`, in this task (Larry, 2026-12-16). | Keeping `put`: row RM339 gives the op a `patch` field, and a put with a patch contradicts its name. `write`: it is a permission's name, and a create, a move and a delete are writes too. Renaming with RM339: generated apps and their guidance would teach `put` for longer. |
| D24 | The indexes that hold current rows say so by the stored `latest`, and no read tests the end-of-time constant (Larry, 2026-12-16). It narrows D15, and D26 widens the same indexes. | Keeping the `validTo` text until the work on speed. The column is stored now, and a second way to say "current" is one more thing to keep agreeing. |
| D25 | A call refuses a filter that names a path its own clause fixes, with an error that names the call to use (was Q14, Larry, 2026-12-16). | Joining the two as any conditions are joined. `queryCurrent` with `'meta.deleted': true` then answers an empty list and no error, to someone who wanted the deleted deals. |
| D26 | The indexes that hold current rows widen to each resource's latest row, with `deleted` in their keys, and `idx_Snapshots_deleted` is dropped (Larry, 2026-12-16). The deleted and the latest pair are then as fast as the current pair. | Leaving them for the work on speed. The deleted pair would read every tombstone of the type on the host, and the fix costs one row for each index at a delete. |
| D27 | `deleted` leads each widened index's key, chosen with no experiment (Larry, 2026-12-16: this is early for tuning, and an index changes later with nothing broken). Replaced by D28. | Measuring leading against trailing first. Trailing, or filtering after the index: both lean on few resources being deleted. `latest` as a key column in place of the partial WHERE: the index then holds every snapshot. |
| D28 | `deleted` is the last column of each index that holds latest rows, with no experiment (was Stage 1's first finding, Larry, 2026-12-16). It replaces D27's order. | `deleted` first, as D27 had it. The latest pair then fixes nothing in the first column, so it cannot seek on a node or a field. It would need `deleted IN (0, 1)` compiled for it and a change to how the compiler picks an index, or it would scan. |
| D29 | A later page of a read finds every resource written since the read began, through `idx_Snapshots_written`, and answers each as it stood then (was Stage 1's second finding, Larry, 2026-12-16). Larry prefers reads as of a moment over every snapshot, and will press for them if another edge case of this kind turns up. | Today's allowance, which may miss a result that left while the read ran. A one-time read is then not as of one moment. Reads as of a moment over every snapshot, with no `latest` column. A tombstone covers no time, so a test of the span that covers a moment never finds one. The deleted pair would need a check on each row that nothing newer was written by the moment, or a tombstone that spans until its undelete, which reverses the zero-length tombstone. Every index would also hold every snapshot. |
| D30 | The roster of a list's subscribers lists a current pair's subscribers, and is renamed for it: `subscribeCurrentSubscribers` and `unsubscribeCurrentSubscribers` (was Q15, Larry, 2026-12-16). A roster of the latest or the deleted pair comes with the first page that needs one, named by the same suffix. | Keeping `subscribeQuerySubscribers`. The name then points at a call that no longer exists. A roster for each pair now. That is three names where one was, and two of them have no caller. One roster that takes the call's name as an argument. That is one name for every pair, in a shape no other call has. |
| D31 | Every page of a read reads one set of nodes: the query's node and every node under it, as the tree stood when the read began (Larry, 2026-12-16). A node moved in between two pages adds nothing to the later page, and one moved out still answers its rows as they stood. A later page rebuilds the set from the tree at its cursor's moment, which the caller can name. So at a node no longer under the query's node, the page keeps rows only where the caller holds `read` now. | Today's set, the nodes under the query's node both when the read began and now. A one-time read then answers part of a node moved out between its pages, the rows that sort before the cursor. Reading the set of each page's own moment. A node moved in between two pages then answers only its rows past the cursor. Trusting the cursor's moment with no check. A member granted `read` after a node moved out could then name an earlier moment and read that node's rows, which `query-holds-its-result.test.ts` refuses today. Signing the cursor, which `a-tab-subscribes-in-batches.md`'s D26 turned down. |

## Phases

Each phase ends with `npm run type-check` clean, `npm run test:doc` passing, and the suites of each package it changed passing. It also runs the scenarios it names, as `/build-task` § *2d* sets out. Every scenario named here is a `/live` scenario under `apps/nebula/harness/scenarios/`. Each of its limbs names a mutation that reds it, and runs whether or not an earlier limb failed, so a red is the limb's own (`live-scenarios.md`). A mutation may red other limbs too. Where a criterion sits in the vitest-plugin lane, it says why. A mark of (Claude) names a mechanism chosen while writing the phases, which Pass 1 did not decide. Each grep below was run against the tree on 2026-12-16, and what it printed then is given beside it.

1. **Each snapshot says whether it is its resource's latest, and every read of a current row asks that column (DI18, DI15, DI6, D21, D24, D26, D28).** Nothing a caller sees changes.
   - **The column.** The `Snapshots` table's one `CREATE` gains `latest INTEGER NOT NULL CHECK (latest IN (0, 1))`, edited in place as `durable-objects.md` § *Initialization* allows. It has no `DEFAULT`, since a default of 1 would mark a closed row latest and no check would see it. `SNAPSHOT_COLUMNS` and `metaOfRow` carry it. `SnapshotMeta` gains `latest: boolean`, so the snapshot the Client builds of its own commit sets it to `true`.
   - **The tests that write `Snapshots` rows by hand** set `latest` on each row: 0 on a closed version, and 1 on a current row or a latest tombstone. They are the seeds in `packages/resources/test/test-worker.ts`, and the inserts in `query/query-sqlite.test.ts`, `tombstone.test.ts` and `apps/nebula/test/test-apps/baseline/galaxy-builds-its-tree.test.ts`. `grep -rln 'INSERT INTO Snapshots' packages apps --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=.wrangler --exclude-dir=dist` lists them with `snapshots.ts`. Each seed ends with C27's query and throws on any row it answers.
   - **The platform type.** `_SnapshotMeta`'s declaration in `platform-types.ts` gains `latest?: boolean`. That changes every app's ontology version once (ADR-024), so a test that pins a digest takes the new one. Two generators read the declaration, and each package's `test` script runs its `--check`. They are `npx tsx scripts/gen-platform-fields.ts` in `packages/resources`, and `npx tsx scripts/gen-validator-seeds.ts` in `apps/nebula`. The second moves `CHAT_MESSAGE_ONTOLOGY_VERSION`. After the deploy a Galaxy installs its chat row again the first time a tab on the new version asks, and each tab on the old version reloads once.
   - **One function writes every snapshot row.** `#writeSnapshot` and `#writeAsPlane` both call it, and `orgTree.undeleteNode` writes through `#writeAsPlane`. Its one `UPDATE` sets `latest` to 0 on the row before: the version it closes, or the tombstone the new row follows. Its one `INSERT` writes the new row with `latest` 1.
   - **The indexes** take the shapes the table in § *What a read costs* gives, each edited in its one `CREATE`. `compileIndex` writes `deleted` after an app's fields, and a WHERE such as `typeName = 'Deal' AND latest = 1`. `idx_Snapshots_deleted` stays until Phase 3 removes the listing that reads it.
   - **The text of a current row.** `currentRowsSql` is renamed for what it then writes, `typeName = 'Deal'` (Claude: `typeRowsSql`). Until Phase 2 adds the current pair's clause, `compileQuery` follows it with `latest = 1 AND deleted = 0`.
   - **The reads outside the compiler** say `latest = 1 AND deleted = 0` where they compared `validTo` to the end of time. They are `CURRENT_NODES_SQL`, `currentNodeSnapshots`, `currentNodeSnapshot`, `liveValues` and `#rowsAt`.
   - **The test target's kept apps are claimed afresh** (C13). `KEPT_GENERATION` in `apps/nebula/harness/lib/kept-app-names.ts` goes up by one, as `durable-objects.md` § *Initialization* requires of a change to a table a kept app holds.
   - **Success criteria (capable of failing):**
     - **C32.** `grep -rn 'INSERT INTO Snapshots' packages/resources/src` prints one statement, and `grep -rn 'UPDATE Snapshots' packages/resources/src` prints one. On 2026-12-16 each printed two, in `#writeSnapshot` and `#writeAsPlane`.
     - **C27 and C29, in the vitest-plugin lane** (Claude: `packages/resources/test/latest-column.test.ts`). A Client creates, updates, moves and deletes resources of the test worker's types. It also deletes a node, undeletes it and deletes it again. After each write, `SELECT resourceId FROM Snapshots GROUP BY resourceId HAVING SUM(latest) <> 1` answers no row. After the node's second delete it has two tombstones, and only the second has `latest` 1. The test reads the table because no call answers `latest` until Phase 3. Phase 3's limb in `tree-change-moves-lists` then asks the same of `store.queryDeleted`. *Mutation: the function leaves `latest` at 1 on the version it closes, which reds the first. Second mutation: it writes `latest` 1 on the row it closes and 0 on the row it opens, which keeps one row at 1 for each resource and reds only the second.*
     - **C20, C24 and C30.** The suites of both packages pass. No test changes but those that pin a digest or an index's text, and the hand-written rows above. *Mutation: `compileQuery` drops `deleted = 0`, and each tombstone joins its query's result.*
     - **The index text.** Two tests in `tombstone.test.ts` assert that an index's statement does not contain `deleted`. Each asserts the exact statement instead. *Mutation: `compileIndex` writes `deleted` into the WHERE and not the key.*
   - Runs `drive.ts all --fast`, since every read of a current row changes.

2. **One engine answers a read as of the moment it began, and a filter names any path of a row (DI13, DI1, DI2, DI5, DI10, DI15, DI16, DI17, D25, D29).** Until Phase 3 the current pair is its only caller, through today's `query` and `subscribeQuery`.
   - **The filter.** The `Filter` type and `resolveFilterPath` admit `meta.deleted`, `meta.validTo`, `meta.latest` and `resourceId`. `resourceId` resolves to its column as an id, which takes equality and `$in`. `QueryDescriptor.filter` becomes optional, and the compiler and `canonicalQueryHash` read an absent filter as `{}` (DI17).
   - **A boolean compiles to the literal 1 or 0** (C35). So `'meta.latest': true` compiles to `latest = 1`, the text each index's WHERE holds.
   - **The index rule reads the filter** (DI10). `compileQuery` stops writing `latest = 1 AND deleted = 0` itself. `topLevelFields` sees only `value.` keys today, and comes to report equality on `meta.latest` and `meta.deleted` too. The rule then picks one plan:
     - an app's index, for a filter that says `'meta.latest': true` at its top level and gives the index's first field something to look up
     - `idx_Snapshots_node`, for a filter that names only `'meta.latest': true` and `meta.deleted`
     - the primary key, for a filter that names `resourceId`
     - for `_OrgNode`, `idx_Snapshots_orgNodes` only where the filter says `'meta.latest': true` at its top level. A query of `_OrgNode` always may scan (DI10), so any other one reads the primary key or `idx_Snapshots_written` with no `allowScan`.
     - for any other filter, a scan, which needs `allowScan`. A scan whose filter says `'meta.latest': true` at its top level reads `idx_Snapshots_node` by node, as a scan of current rows does today (C20). Any other scan reads `idx_Snapshots_written`.
   - **The order of a page** (DI6). `#readPlan` orders by the index's columns the filter does not fix by equality, then `resourceId`. Each index's key list ends in `deleted`, so the latest pair orders by it and the current and the deleted pair do not. The primary key and `idx_Snapshots_written` can answer several rows of one resource, so `validFrom` joins `plan.keys` for them, and a cursor names one row (Claude). `#parseCursor`'s check of the cursor's key count then holds as it does today.
   - **The primary-key plan names the table's key, `sqlite_autoindex_Snapshots_1`** (Claude). So a cursor names an index, as `#parseCursor` asks. `INDEXED BY` takes that name for a `WITHOUT ROWID` table's key, though `sqlite_master` lists no row by it. Measured with SQLite 3.53.3 on 2026-12-16, its plan read `SEARCH Snapshots USING PRIMARY KEY (resourceId=?)`. No Durable Object has been asked yet, so limb 7 of `one-engine-answers-every-call` fails in the deployed pass if one refuses the name.
   - **A row as it stood.** One function reads a snapshot as it stood at a moment (Claude). It answers `validTo` at the end of time for a row open then, and `latest` as DI1 works it out. It answers each column under its stored name, so a compiled clause runs on it unchanged.
   - **A page of a read** (DI13, D29). `#readPage` carries a first page's rows as stored. A later page carries a row from its index only where the stored row is the row as it stood at the read's moment. That is a row written by the moment that has `latest` 1, or is a version closed by the moment, or is a tombstone whose next snapshot was written by it.
     - **Every page of a read reads one set of nodes, the query's subtree as it stood when the read began** (DI5, D31). The first page takes it from `nodesAtOrBelow`. A later page takes it from the tree at its cursor's moment, through `#treeAt`. `#readPage` stops intersecting that set with today's subtree. A node in the set that is no longer under the query's node stays only where the caller holds `read` at it now, asked as `#readsNode` asks at the query's node. The index pass and the second pass both test a row against the set, and the as-stood function takes it as `#versionAt` takes `inSubtree` today.
     - **The second pass** reads `idx_Snapshots_written` for the type's writes since the moment. For each resource it finds, it reads the version the read began with through `#latestBefore` with `through`, since that version's `validFrom` can be the read's moment. `#versionAt` comes to call it the same way. It carries that version as it stood if it then matched the filter, sat under the query's node and falls in this page's stretch of the order. The scan skips each such version, so no resource is carried twice.
     - **What it replaces.** Today's second pass and the reading of `#versionAt` inside the scan, for a plan with no keys, both fold into this pass. The early return to `#readDeletedPage` stays until Phase 3.
   - **The other reads as of a moment ask DI1's question** (B2). Each tests its version as it stood.
     - The `at` read inside `doCatchUp` finds its version through `#latestBefore` with `through`.
     - `#changes` finds the row a commit replaced through `#latestBefore` in its strict mode, and reads it as it stood just before the commit. That row is `patchOf`'s `before`, so a delete's patch to a latest list carries the tombstone's `validTo`.
     - `#changes` stops testing `deleted` itself, since the filter says it.
   - **A tree change** reads each resource's latest row at the nodes it moved. `#rowsAt` says `latest = 1` alone, and the stored filter decides a tombstone (DI4).
   - **The current pair's entries.** `doQuery` and `doSubscribeQuery` become `doQueryCurrent` and `doSubscribeCurrent`. Each refuses a filter that names `meta.latest` or `meta.deleted` anywhere (D25). It then writes `{ 'meta.latest': true, 'meta.deleted': false }` into the filter's top level and calls the engine. `findCurrent` reads through the same clause, and the Galaxy's two calls become `doQueryCurrent`.
   - **The clauses** (Claude). Each call's clause sits in one table in `query-hash.ts`, which the Client reads too. One function beside it writes a call's clause into a descriptor (Claude: `storedFormOf`). The table's JSDoc says a change to a clause changes the wire for every built page, since a page's code moves only at its app's next build (ADR-024). A test pins the table's text.
   - **Every hash of a pair's subscription hashes its stored form** (DI3). `client.resources.query` and `subscribeQuery` hash the filter with the clause written in, so a push names a hash the tab holds. `TREE_HASH` in `client-resources.ts` does too. A catch-up names each query in that stored form and passes no entry.
     - **On the host,** `streamProgress` and `subscriberAddresses` take the stored form, and the Galaxy passes it. Studio's stream chunks and `run_in_tab` reach no tab otherwise.
     - **The roster takes the stored form** (Claude). `subscribeQuerySubscribers` names a subscription, and the engine keeps no record of which call opened one.
     - **Each call of `canonicalQueryHash` outside `query-hash.ts`, in the tests and the harness too, hashes a stored form.** A test that asserts no push under a raw hash would otherwise pass while testing nothing. `grep -rn 'canonicalQueryHash(' packages apps --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=.wrangler --exclude-dir=dist` lists them with the function's own line, 119 lines on 2026-12-16, and each is read.
   - **A catch-up refuses a query whose filter does not hold `'meta.latest': true` at its top level** (Claude). The value must be the boolean `true` and nothing else. Only a pair's subscription exists to catch up (D16), and `doCatchUp` registers a query row where it finds none. Until Phase 3, `doCatchUp` also takes a listing's descriptor.
   - **Success criteria (capable of failing):**
     - **A new scenario, `one-engine-answers-every-call`** (Claude), on the owner's own app, with `needsContainer = false`. It writes the app's `Chat`s at one node, as `tab-at-one-moment` does. Each title is longer than half of `QUERY_PAGE_BYTES`, so each page of a read carries one Chat. A push about such a Chat passes `PUSH_BYTES` and carries moments alone, so a tab hears of it by catching up. The scenario reads a list one page at a time through the member a Client calls, `ctn<Galaxy>().resources.query(version, query, cursor)`, and limbs 1 to 4 pass `filter: {}`. A second tab subscribes to the list. Each limb runs whether or not an earlier one failed.
       1. **A Chat updated between two pages arrives as the read began** (C36). The Chat updated is the one written last before the first page, so its `validFrom` is the read's moment. The later page carries its earlier title, with `meta.validTo` at the end of time and `meta.latest` `true`. *Mutation: the function that reads a row as it stood keeps the stored `validTo` of a version an update closed. Second mutation: the second pass calls `#latestBefore` without `through`.*
       2. **The second tab holds the updated title, by catching up.** *Mutation: the Client's catch-up names the query as the page gave it, without its clause, which the host refuses.*
       3. **A Chat deleted between two pages is in the later page, as it stood** (C7). *Mutation: the second pass skips a resource whose latest row is a tombstone.*
       4. **A Chat created between two pages is in no page of the read.** *Mutation: a page carries a first snapshot written after the read began.*
       5. **A node moved out from under the query's node between two pages still answers its Chats in the later page** (DI5, D31). The list is read at a node with a child node holding Chats, and the owner moves the child out after the first page. The owner also moves a third node in under the query's node, and the later page answers none of its Chats. *Mutation: a later page drops a node that has left the query's subtree. Second mutation: a later page reads the query's subtree as it stands now.*
       6. **A list with no filter holds every current Chat at the node** (DI17). *Mutation: the entry reads an absent filter as one that matches nothing.*
       7. **A filter on `resourceId` answers one Chat with no `allowScan`** (DI10). *Mutation: the primary key serves no filter.*
       8. **A filter that names `meta.deleted` inside `$or` is refused by a `QueryError` that names `queryDeleted`** (D25). *Mutation: the entry checks only the filter's top level.*
       9. **A catch-up whose filter does not hold `'meta.latest': true` is refused, and opens no subscription.** The second tab sends `catchUp` through the raw member, naming a Chat query with no clause and `allowScan: true`, so the index rule does not refuse it first. The error says the filter must hold the clause. The next commit to a Chat sends that tab nothing under that query's hash. *Mutation: `doCatchUp` drops the refusal.*
       10. **A catch-up whose filter holds `'meta.latest': false` is refused the same way.** *Mutation: the refusal tests only that the key is present.*
       11. **A roster opened on the list's descriptor lists the second tab.** *Mutation: the roster hashes the descriptor as the page gave it.*
     - **In the vitest-plugin lane, where the check compiles a filter, hashes one or checks a type, and runs no host.**
       - `query/where.test.ts`: `'meta.latest': true` compiles to `latest = 1` with no bound value, and `meta.deleted` and `meta.validTo` compile where they were refused. *Mutation: the compiler binds the boolean. This reds every query test too, since `INDEXED BY` then refuses each page.*
       - `query/query-hash.test.ts` (Claude) takes `describe('canonicalQueryHash')` from `query/query-subscriptions.test.ts`, so every case of the hash sits in one file. It adds that an absent filter and `{}` hash alike. *Mutation: the hash reads an absent filter as no filter.* It also pins the text of the clause table. *Mutation: the current pair's clause drops `'meta.deleted': false`.*
       - `filter-keys.types.ts` and `codegen-gate.test.ts` flip `'meta.deleted'` to a key that type-checks. *Mutation: the `Filter` type drops the key.*
     - **`query-holds-its-result.test.ts`' case of a member granted `read` after a node moved out passes unchanged** (D31). Its cursor names a moment when the node sat under the query's node, and the page sends the member nothing at it. *Mutation: a later page asks no `read` at a node that left the query's subtree.* `query-once.test.ts`' case of a page that ends at a node that then moved out passes too, and its comment comes to say the read goes on through the tree as it stood.
     - **C25.** `grep -rn 'END_OF_TIME' packages/resources/src apps/nebula/src`, read by eye, prints comments and the kinds of line C25 lists, and no other read. On 2026-12-16 it also printed the reads Phase 1 changes, and the `CREATE`s of the indexes.
   - Runs `drive.ts all --fast`. `query-catches-up`, `query-holds-its-result` and `catch-up-keeps-failing` run the reads this phase changed, and `closing-step` streams a turn to a tab through `streamProgress`. It also runs `cast-from-a-tab` and `persona-tabs` by name, which need Docker, since `run_in_tab` finds its tab through `subscriberAddresses`.

3. **The calls form one set over the engine, and the listing goes (DI9, DI3, DI4, DI8, DI14, D12, D13, D16, D25, D26).**
   - **The plane.** It adds `doQueryLatest`, `doQueryDeleted` and `doQuerySnapshots`, and a subscribe entry for the latest and the deleted pair. `doQuerySnapshots` adds no clause and makes no check of D25's.
   - **Every query and subscribe entry makes the `read` check before it calls the engine** (Claude). Today `doQuery` and `doSubscribeQuery` each call `#readsQuery`, and `#readPage` makes no check. One function makes the check, and each entry calls it first, so a caller with no `read` at an app type's node gets `deniedNodes` and opens no subscription. A query of `_OrgNode` asks passage alone (`security.md`). `findCurrent`, which no Client calls, is the one caller of the engine that skips the check.
   - **`Resources.requests`** answers these, and `query`, `subscribeQuery` and `subscribeSnapshots` go:
     - `queryCurrent` and `subscribeCurrent`
     - `queryLatest` and `subscribeLatest`
     - `queryDeleted` and `subscribeDeleted`
     - `querySnapshots`, over `doQuerySnapshots`
   - **The roster of a list's subscribers is renamed for the current pair** (D30). `subscribeQuerySubscribers` becomes `subscribeCurrentSubscribers` on the Client and on the host, `doSubscribeQuerySubscribers` becomes `doSubscribeCurrentSubscribers`, and `unsubscribeQuerySubscribers` becomes `unsubscribeCurrentSubscribers`. The roster lists a current pair's subscribers, through the stored form. `api-reference.md`'s section on it takes the new name.
   - **`unsubscribeQuery` keeps its name** (Claude). It ends a subscription of any pair by its hash, and every pair opens one of the engine's queries.
   - **The engine's subscription is private, and holds one row for each resource** (Claude). Only the subscribe entries call it, and each filter they send says `'meta.latest': true` (D16). Its JSDoc says so.
   - **The Client and the store.** `client.resources` offers the same calls, and its method-kind table names them. `querySnapshots` answers `QueryReadResult`, whose rows already carry `resourceId` beside `value` and `meta`. `store.query` becomes `store.queryCurrent`, beside `store.queryLatest` and `store.queryDeleted` (DI14). The store keys each list by the hash of its descriptor with its call's clause written in, so one descriptor read through two calls makes two lists.
   - **The listing goes,** every part § *Current state* leaves behind, with `idx_Snapshots_deleted`'s `CREATE` (D26). `canonicalQueryHash` loses its `deleted` element, and `QueryDescriptor.deleted` goes. `doCatchUp` stops taking a listing's descriptor.
   - **Every caller takes the new names,** as the table in § *Current state* lists them. That covers the tests and the harness, Studio's `App.vue`, the docs, and the guidance under `apps/nebula/platform`. `deleted-listing.test.ts`'s cases are rewritten against `subscribeDeleted`, and the selector's refusals go.
   - **The words that describe the calls change here, since no later phase changes a call** (DI8):
     - `api-reference.md` drops its section on the listing's two calls. It gains the table that opens § *Design intent*, with what each scan costs. Its table of a filter's paths gains the paths DI2 opens, and it says a filter may be left out.
     - `api-reference.md`'s section on `querySnapshots` says that an update or a delete removes no value, so anyone with `read` at a node reads every value its resources ever held. A secret therefore belongs in no resource.
     - `DeletedBranch.vue` in `coding-your-ui.md` reads `store.queryDeleted` and holds no handle, and `for-docs.test.ts` checks it.
     - `mesh.md` § *Nebula reaches its resources the way an app does* lists the new names. ADR-026 drops `subscribeSnapshots`, renames `subscribeQuery`, and renames the `client.resources.query` in its examples.
     - `durable-objects.md` § *SQL naming and write costs* gives `idx_Snapshots_node` its new key and WHERE.
     - RM334's section in `roadmap-pre-alpha.md` names the subscribe calls this task leaves, and drops its clause on the listing's example.
     - `node apps/nebula/scripts/gen-platform.mjs` regenerates `platform-embed.ts`.
   - **Success criteria (capable of failing):**
     - **`query-by-filter`'s new limbs each run whether or not an earlier one failed.** Its limbs today are asserts in sequence, so the first red hides every later one.
     - **`query-by-filter` gains a limb for DI12, written first** (C5). Sally's tab is a page with a store, built by `createNebulaClient` as `tab-at-one-moment`'s are through `owner.browser`. Today she is a Driver with no store. Sally's and Gerry's tabs each hold `store.queryCurrent` and `store.queryDeleted` of one descriptor, the Deals at Gerry's node with `{ 'value.stage': 'open' }`. In each tab an `effect`, scheduled as a render is, records the two lists after each change. Sally deletes an open Deal. In both tabs it leaves the first list and enters the second, and no recorded state holds it in both lists or in neither. At the phase's starting code the limb reds only because `store.queryDeleted` does not exist, since a commit already reaches a tab as one message. So its mutations are what show it can fail. *Mutation: the host sends each query's patch for a commit in a message of its own. Second mutation: the store keys a list by its descriptor alone.* Phase 4 adds the undelete to this limb.
     - **`query-by-filter` gains a limb for each new call's `read` check.** Sally adds a third node, where Gerry holds no grant. Gerry calls `queryLatest`, `queryDeleted`, `querySnapshots`, `subscribeLatest` and `subscribeDeleted` of the Deals there. Each call is its own limb. Each answers `deniedNodes` with the third node, and a commit there sends Gerry nothing. *Mutation, one for each limb: its entry calls the engine without the check.*
     - **`query-by-filter` gains limbs for the filters an index serves,** since its `Deal` declares an index on `stage`. Each sentence below is its own limb:
       - `subscribeDeleted` with `{ 'value.stage': 'won' }` and no `allowScan` is answered through that index (C15). *Mutation: the rule takes no app index for a filter that names `meta.deleted`.*
       - `querySnapshots` with that filter and no `allowScan` is refused. With `'meta.latest': true` added, it answers what `queryLatest` answers (C41). *Mutation: the rule takes an app's index for a filter with no `'meta.latest': true`.*
       - `subscribeLatest` with `{ $or: [{ 'meta.deleted': true }, { 'value.stage': 'open' }] }` and `allowScan` holds each deleted Deal and each open one, each once (C14). *Mutation: the engine adds `deleted = 0` of its own.*
       - Gerry reads the third node's past versions through `querySnapshots` of `_OrgNode` with `{ resourceId }` (C31). *Mutation: a query of `_OrgNode` asks `read` at its node.*
       - Gerry's `querySnapshots` of `_OrgNode` with no filter and no `allowScan` answers the third node's past versions too. *Mutation: `#readPlan` takes `idx_Snapshots_orgNodes` for every query of `_OrgNode`.*
     - **`one-engine-answers-every-call` gains limbs.** Its page member becomes `queryCurrent`.
       12. **The current and the deleted pair refuse what the other answers** (C38). `queryCurrent` with `{ 'meta.deleted': true }` is refused, and its error names `queryDeleted`. `queryLatest` with that filter answers the deleted Chats. *Mutation: the latest pair's entry refuses `meta.deleted` too.*
       13. **The latest pair answers what `querySnapshots` answers with its clause written in** (C22). *Mutation: the latest pair's entry adds `'meta.deleted': false`.*
       14. **A Chat deleted between two pages of `queryDeleted` is in no page of it** (C7). *Mutation: a later page carries a tombstone written after its read began.*
       15. **A Chat moved between two nodes answers its snapshots under each node from its own side of the move** (C37). `{ resourceId }` with no `allowScan` answers every snapshot of it (C26). The Chat has more snapshots than one page holds, and the read answers each of them once. *Mutation: the engine tests a row against its resource's latest node. Second mutation: the cursor leaves out `validFrom`.*
       16. **A tab that holds `subscribeLatest` hears a delete with the tombstone's `validTo`.** A Chat with a short title is deleted, so the push carries its patch. The tab's copy has `meta.deleted` `true` and `meta.validTo` at the delete's moment. *Mutation: `patchOf` diffs from the replaced row as stored, whose `validTo` is already the delete's moment.*
     - **`tree-change-moves-lists`' limb 9 reads `store.queryDeleted` of `_OrgNode` at the root, in place of the listing** (C9, C29). Alice's delete of a list enters it with no `allowScan`, and Bob's undelete takes it out in one message. A second delete by Alice puts the list back in it once. *Mutation: `#changes` tests the row a commit replaced as stored, whose `latest` is then 0, so the undelete never takes the node out.*
     - **C8 and C6, in the vitest-plugin lane,** in `deleted-listing.test.ts`'s rewrite. The file's header already says why it is in the lane: its cases need the exact entry of one push, or a catch-up from a moment chosen by hand.
       - A tombstone at a deleted node enters `deletedDeals` above it once the node is undeleted, by the tree change's own message (C8). *Mutation: `#rowsAt` keeps `deleted = 0`.*
       - A catch-up across a tree change answers `deletedDeals` with a patch (C6). *Mutation: `doCatchUp` answers `readWhole` for a query when a node was written.*
     - **C4, in `query/query-hash.test.ts`, since it hashes and runs no host.** The deleted list and the current list under `sales` hash apart. `subscribeDeleted` with `{}` hashes as `subscribeLatest` with `{ 'meta.deleted': true }` does. *Mutation: the hash drops the filter's `meta.` keys.*
     - **The old names are gone.** `grep -rnE '\b(subscribeSnapshots|subscribeQuery|subscribeQuerySubscribers|unsubscribeQuerySubscribers|doSubscribeQuerySubscribers|SnapshotsSelector|listingOf|refuseListing|isListing|idx_Snapshots_deleted|doQuery|doSubscribeQuery)\b|\bstore\.query\b|resources\.query\(' packages apps website/docs docs .claude --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=.wrangler --exclude-dir=dist` prints nothing. On 2026-12-16 it printed 697 lines. `npm run type-check` finds any caller of a removed member the grep cannot tell from a variable, such as a member named `query`.
   - Runs `drive.ts all`, Docker included, since Studio's `App.vue` changes (`/build-task` § *2d*).

4. **A transaction undeletes a resource, and `put` is named `update` (DI11, DI20, DI18, D6, D10, D23).**
   - **`update`.** `put` becomes `update` in each of these, and every caller in `apps/nebula/src`, the tests and the harness follows (DI20):
     - `OperationDescriptor`, `assertOpFields` and `#writeSnapshot` in `snapshots.ts`
     - `ClientTransactionOp`, and `_About`'s entry in `PLATFORM_RESOURCE_TYPES`
     - the Client's op type in `frontend/conflict-outcome.ts`, and the Client's switch that fills `ifUnchangedSince`
   - **`undelete`.** `{ op: 'undelete', ifUnchangedSince, value? }` joins the same types.
     - On the host it runs `update`'s code past the test of whether the resource is deleted (DI11). Its `ifUnchangedSince` must name the tombstone's `validFrom`.
     - **`transaction` in `snapshots.ts` gains the op at each step that names one.**
       - Step 5's `if` chain builds a validation request for an undelete as for an `update`, with the tombstone's value where the op carries none. The write-back after it, `op.value = result.data` and the `findUnqueryable` check, takes an undelete as it takes an `update`.
       - Step 8's `switch`, the transaction's one DAG check, asks `write` at the tombstone's node. It gains a `default` that throws on an op typed `never`, so a later op cannot pass the check unasked.
     - It writes its snapshot at the tombstone's node through Phase 1's one function. With no `value` it writes the tombstone's.
     - `#successorOf` recognizes its repeat across the gap. `#refusePlatformTypes` refuses it on `_OrgNode`, with an error that names `orgTree.undeleteNode`.
     - The Client fills a missing `ifUnchangedSince` from the tombstone the store holds. `#holdOwnCommit`, which today takes the op's own value only for a `create` and a `put`, takes an undelete's value too, and the tombstone's when the op carries none.
   - **The words that describe a transaction change here** (DI8, DI20):
     - `api-reference.md`'s transaction section names `update` and gains `undelete`.
     - `coding-your-ui.md` gains the Todo list with a Restore button. It reads `store.queryDeleted({ typeName: 'Todo', nodeId })` and sends `{ op: 'undelete' }`, and `for-docs.test.ts` checks it.
     - The lines in either doc that say a deleted resource is gone, or that the next Save writes over a deletion, say it can be undeleted and that a Save of it answers `deleted`.
     - "put" in the prose of `website/docs` and `apps/nebula/platform` becomes "update", and `gen-platform.mjs` regenerates `platform-embed.ts`.
     - `security.md`'s bullet on the client door's `transaction` names `update` where it names `put`.
   - **The backlog.** Row RM218 leaves `roadmap-backlog.md`. Row RM234 says that `undelete` brings back a deleted resource and that `querySnapshots` reads past snapshots.
   - **Success criteria (capable of failing):**
     - **`query-by-filter` gains a limb for an undelete's DAG check.** Sally deletes a Deal at the third node, where Gerry holds no grant. Gerry sends an `undelete` that names the tombstone's moment. It is refused with a `permission` entry, and writes nothing. *Mutation: Step 8 has no `undelete` case.*
     - **`query-by-filter`'s DI12 limb gains the undelete** (C5). Sally sends `{ op: 'undelete' }` with no version. In both tabs the Deal leaves the deleted list and enters the open one, and no recorded state holds it in both lists or in neither. *Mutation: `#changes` finds the replaced row by its `validTo` at the commit's moment, as today, so the tombstone stays in the deleted list.*
     - **`one-engine-answers-every-call` gains limbs.**
       17. **A Chat undeleted between two pages of `queryDeleted` is in the later page, as its tombstone** (C39). The carried row has `meta.validTo` equal to its `meta.validFrom`, `meta.deleted` `true` and `meta.latest` `true`. *Mutation: the second pass skips a resource whose latest row an undelete wrote.*
       18. **An undeleted Chat answers the rows § *The engine*'s table gives** (C23, C26). `querySnapshots` with `{ resourceId }` answers three rows, each with the `meta.latest` and `meta.validTo` the table gives. With `'meta.latest': false` added, it answers the first two. *Mutation: the undelete leaves the tombstone's `latest` at 1.*
       19. **Each op answers as DI11 says** (C16, C34). Each sentence is its own part, with its own mutation:
           - An `update` of a deleted Chat answers `deleted`. *Mutation: `update` skips the test of a deleted resource.*
           - An `undelete` of a current one is refused. *Mutation: `undelete` skips the test of a current one.*
           - An `undelete` that names a tree node is refused, and its error names `orgTree.undeleteNode`. *Mutation: `#refusePlatformTypes` lets `undelete` through.*
           - The same `undelete` sent twice commits once. *Mutation: `#successorOf` stops at the gap.*
           - A transaction sent through the raw member with `{ op: 'put' }` is refused as an op the host does not know, and writes nothing. *Mutation: `assertOpFields` keeps `put` as a second name.*
     - **C18, in the vitest-plugin lane** (`packages/resources/test/tombstone.test.ts`). The installed ontology changes between a delete and its undelete, to one that refuses the tombstone's value. An undelete with no `value` fails as `validation-failed` and writes nothing. The same op with an accepted `value` commits. It is in the lane because a running app changes its ontology only by a build, and a build that narrows a type is one nothing makes on purpose, so the lane installs the narrower version directly. *Mutation: an undelete with no `value` skips validation.*
     - **C27's sequence gains an undelete of a resource,** and the invariant still holds after it. The tombstone's value, `validFrom`, `validTo`, `deleted` and `recordedClaims` read the same before the undelete and after it. *Mutation: the undelete's `UPDATE` also writes the tombstone's value.*
     - **C18 gains an undelete whose `value` the ontology refuses,** which fails as `validation-failed` and writes nothing. *Mutation: Step 5 builds no request for an undelete that carries a value.*
     - **`own-commit-copy.test.ts` gains an undelete with a value** (Claude). It is in the lane for the reason its header gives, and it reads the tab's copy of its own commit before a catch-up replaces it. The tab's by-id copy holds the op's value, with `meta.deleted` `false` and `meta.latest` `true`. The tab's copy of its own delete has `meta.latest` `true`. *Mutation: `#holdOwnCommit` takes the tombstone's value for an undelete that carries one.*
     - **C33.** `grep -rnE "['\"]put['\"]" packages apps website/docs --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=.wrangler --exclude-dir=dist --exclude-dir=forks` prints nothing. On 2026-12-16 it printed 263 lines, and each was the op. Most are the op in quotes of either kind. The rest are `ClientTransactionOp`, `_About`'s entry and the two calls of `clientMayTransact` in `create-nebula-client.ts`. `` grep -rnF '`put`' docs .claude `` prints nothing too, and printed the line in `security.md` then.
     - **C32 again,** since the undelete writes through the one function: each grep still prints one statement.
   - Runs `drive.ts all --fast`, and `query-by-filter` by name, since it builds with Docker.

5. **The whole change passes the full local sweep and a deployed pass (`live.md`, the gate).**
   - Before the deploy, each branch on `HARNESS_TARGET_URL` (`grep -rln 'HARNESS_TARGET_URL' apps/nebula/harness`) is read against the calls' new names and what a page of a read now answers.
   - The new `KEPT_GENERATION` claims new kept apps, and each orders a certificate. So the orders line of the last deployed run is read first (`live.md`).
   - **Success criteria (capable of failing):**
     - `drive.ts all` passes locally, the container scenarios included. A scenario that failed and then passed with nothing changed is named as a flake.
     - `bash apps/nebula/scripts/deploy-test.sh` ends with `Test worker live and matches HEAD`. Only then does each scenario this build wrote or touched run with `HARNESS_TARGET_URL` set, and each passes (`live.md`). They run as one `drive.ts a b c …`, so `--rerun` resumes the pass. They are the scenarios `git diff --name-only <the build's base> -- apps/nebula/harness/scenarios` lists, and these, whose behavior this build changes:
       - `one-engine-answers-every-call`, `query-by-filter` and `tree-change-moves-lists`
       - the scenarios that catch up:
         - `query-catches-up`
         - `query-holds-its-result`
         - `catch-up-keeps-failing`
         - `stale-write-catches-up`
         - `resubscribe-when-lost`
         - `push-survives-token-lapse`
       - the scenarios that subscribe or read pages:
         - `client-outcome`
         - `tab-at-one-moment`
         - `store-answers-in-values`
         - `broadcast-120-subscribers`
         - `galaxy-tree-from-a-star`
         - `scope-hosts-its-clients`
         - `anyone-reads`
       - `closing-step`, `cast-from-a-tab`, `persona-tabs` and `shared-lists-turn`, which find a Studio tab by the hash of its chat's subscription
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` lists no new issue.
     - **C25 again,** since Phases 3 and 4 edit the files it reads: the grep prints no read but the kinds C25 lists.
     - RM338's row in `roadmap-pre-alpha.md` says the task is built, and `npm run audit:roadmap-ids` passes.
   - **Recorded, and not gated** (C10, C11, C12, C28, C40). `node scripts/do-queries.mjs --worker test-nebula --deploy <version>` gives the rows each statement read and wrote in the pass. The build notes record a deleted pair's first read, a `{ resourceId }` read on the primary key, and what a delete and an undelete wrote, which nothing measured before.
   - **Mutation note.** Each limb's mutation was checked locally in the phase that wrote it. The deployed pass adds what only a deploy has: the startup limit on the Worker, a real index on a real Durable Object, and an abort that ends a socket's frames.

## Non-goals

- **New indexes, a way to name one, and faster history and catch-ups.** Row RM341 of [roadmap-backlog.md](../roadmap-backlog.md) holds them (D15).
- **A public subscription of every snapshot** (D16).
- **A write that sends a patch.** Row RM339 of [roadmap-backlog.md](../roadmap-backlog.md) holds it.
- **A read through the tree of the past** (DI5).
- **History in the store,** and the form the time-series work keeps it in (DI14, [time-series-cube.md](../time-series-cube.md)).
- **The batched subscribe and its `sync` call,** which [a-tab-subscribes-in-batches.md](../a-tab-subscribes-in-batches.md) builds.
- **The wording of ADR-004's Consequences, its line in `workflow.md`, and `auth.md`'s note on today's code.** Larry rewords them.
- **An undelete of a tree node through a transaction** (DI11).
- **A page built before this deploys (Claude).** A generated app's page bundles `@lumenize/resources/frontend`, and under ADR-024 its code moves only at its app's next build. Until then such a page breaks:
  - From Phase 2, a push names the hash of the stored form, which the page does not hold, so its lists stop updating with no error.
  - After Phase 3 the host answers none of its `query`, `subscribeQuery`, `subscribeSnapshots` and `subscribeQuerySubscribers`. Its `querySnapshots` answers another shape. After Phase 4 the host refuses its `{ op: 'put' }`.
  - A subscription row stored before the deploy holds no clause, and `#changes` leaves the test of `deleted` to the filter, so the row can take in a tombstone, with no error.
  - That is accepted because nobody is invited yet. Locally each run builds a fresh app. Deployed, the `KEPT_GENERATION` bump claims fresh kept apps, since `shared-app.ts` otherwise reuses one, and every other app a run uses is claimed by that run.

## Build notes

### Phase 1

- **For the human:**
  - **A range on a current list's first indexed field now sorts within each value, where today it reads in order** (found while building, for RM341). Each index's key now ends in `deleted`, and the current pair fixes `deleted = 0`. Measured in Node SQLite 3.53.3: with today's index on `amount`, a read of `amount > ?` ordered by `amount, resourceId` reads the index in order. With the index on `(amount, deleted)`, the same read's plan adds `USE TEMP B-TREE FOR LAST TERM OF ORDER BY`. Adding `deleted` to the order does not remove the sort, since SQLite reads no column after a range in order. The answers are right. A page of a range over many rows that share one value now sorts them, which RM341 should weigh. An equality on every field, and the latest pair, need no sort.
  - **Three tests pinned a current read's text, which C20 counts as an index's text.** `query/indexes.test.ts` and `query/where.test.ts` assert the compiler's exact SQL, and now read `latest = 1` in an index's WHERE and `latest = 1 AND deleted = 0` in a query's. `indexes.test.ts` asked that an index's WHERE end each query's WHERE; it now asks that a query's WHERE open with it, since the query adds `deleted = 0`. `moments.test.ts` finds the statement it measures by its text, so it found none and failed on its own check that it saw the query.
  - **Two tests changed that C20 does not list.** `platform-types.test.ts` types its table from `SnapshotMeta`, whose `latest` is required, while the declaration says `latest?` (ADR-024). The table now makes `latest` optional through `Pick`, so it still fails to compile if `SnapshotMeta` loses the field. `org-tree.test.ts` counts the rows each tree call writes. A node's delete went from 4 to 6, since its tombstone now enters `idx_Snapshots_node` and `idx_Snapshots_orgNodes`, as C40 says. Its undelete went from 4 to 5, one more than a create, as C28 says.
  - **`/simplify` changed what the task file had worded, and nothing it decided.** The one `UPDATE` sets `validTo = MIN(validTo, ?)`, so a closed row's `validTo` never moves later, a tombstone's included, with no branch on `deleted`. `validTo` and `deleted` lost their defaults, as `latest` has none, so a writer that leaves one out fails. `LATEST_ROW_SQL` holds `latest = 1`, and every partial index's WHERE and `CURRENT_ROW_SQL` are built from it, since SQLite matches a query to an index by their text. `typeRowsSql`'s two callers that used it only to refuse an unknown type now call `fieldsOfType`. The test seeds share one `requireOneLatest`, exported from `test-worker.ts`. `galaxy-builds-its-tree.test.ts` keeps a copy, since `apps/nebula`'s tests do not import `packages/resources/test`.
- **Retro notes:**
  - The second mutation of C27 and C29, as worded, leaves a created resource with no latest row, since a create closes nothing. The root node is then never current, and the test reds at its first write with `NodeNotFoundError`, before its check runs. The mutation that keeps one row at 1 for each resource writes 0 only on a row that follows another. It reds only the test's check that the latest row is the newest, which the test asks beside C27's query.
  - The narrow runs left out `org-tree.test.ts`, which pins the rows a tree call writes, so its red waited for `/simplify`'s rerun. A phase that changes a write SHOULD run each test that pins `rowsWritten`.
  - The narrow runs also left out the tests that pin a compiled statement's text, so three reds waited for the whole suites. Before the change, `grep -rln "validTo = '9999" packages apps '--include=*.test.ts'` listed them. It also lists `galaxy-builds-its-tree.test.ts` and `plane-wipe.test.ts`, whose reads of the current nodes still pass, since C20's two tests pick the same rows.
  - The new counts fit Durable Object SQLite counting each row a statement inserts into the table or an index, and not a row an `UPDATE` removes from a partial index. No probe told those apart.
- **Close-out notes:**
  - `/simplify` saw these, and they were not edited:
    - **Candidate row:** the Client builds the meta of its own commit's snapshot, now `latest: true` beside `validTo` and `deleted`, and each is true only as of the commit. The host could answer the committed meta in the commit's outcome instead.
    - **Candidate row:** `pageClient` and `inHost` are written again in many files under `packages/resources/test`, each a little different.
    - A tombstone now enters each partial index of its type's latest rows, and an undelete closes the tombstone. C40 and C28 price both.
  - The second `/simplify`, on `packages/resources/src/query/errors.ts`, found nothing to change, and made no edit.
- **Suites and sweep.** `packages/resources`: 22 files, 419 passed and 1 skipped, after the three tests above took the new text. `apps/nebula`: 166 files passed and 1 skipped, 1777 tests passed and 2 skipped, on a rerun after `moments.test.ts` took its fix. The first run's one counted error was an `EnvironmentTeardownError` from `nebula-client-ontology-stale.test.ts`, a `testing.md` (C) artifact. `npm run type-check` and `npm run test:doc` passed. The phase changed the store and every index, so it ran `drive.ts all --fast`: 77 of 77 passed in 34 minutes, with `redeploy-strands-no-client` parked as always, and no flake.
- **Mutations run** (`scripts/mutate.mjs`, from `packages/resources`, each against the assertion's own message):
  - The one write leaves `latest` at 1 on the row it closes → CAUGHT, `latest-column.test.ts` at "the update".
  - It writes 1 on the row it closes and 0 on every row it opens → reds `latest-column.test.ts` with `NodeNotFoundError` for the root at the first create, before the check. Refused as a verdict, since the failure is not the check's.
  - It writes 1 on the row it closes and 0 on a row that follows another → CAUGHT, `latest-column.test.ts`' `notNewest`.
  - It sets a closed row's `validTo` to the moment, a tombstone's included → CAUGHT, `latest-column.test.ts`' check of the node's two tombstones.
  - `#writeAsPlane` passes no row before → CAUGHT, `latest-column.test.ts` at the node steps.
  - `compileQuery` drops `deleted = 0` → CAUGHT, `query-sqlite.test.ts`' "no conditions: every current Deal, and no superseded, deleted or Task row".
  - `compileIndex` writes `AND deleted = 0` into its WHERE → CAUGHT, both index tests in `tombstone.test.ts`.
  - `idx_Snapshots_orgNodes` drops `AND latest = 1` → CAUGHT, `org-tree.test.ts`' statement check.
  - `query-sqlite.test.ts`' seed marks every row latest → CAUGHT, the seed throws.
  - The test worker's deleted-Deal seed marks the closed row latest → CAUGHT, the seed throws in `deleted-listing.test.ts`.

### Phase 2

- **For the human:**
  - **The clause refusal follows D25 now, where the first build refused both clause keys for every call.** `storedFormOf('latest', …)` therefore takes `'meta.deleted': true` and stores `{ 'meta.latest': true, 'meta.deleted': true }`, and refuses only `meta.latest`. `snapshots` refuses nothing. `query-hash.test.ts` pins both.
  - **A filter the current clause refuses keys the frontend store by `refused:` and its raw hash** (`storeQueryKeyOf` in `create-nebula-client.ts`). Keyed by the raw hash alone, a refused `{ 'meta.latest': true }` would share a key with the stored form of `queryLatest({})` once Phase 3 adds it.
- **Retro notes:**
  - The scenario passed every limb on its first write, which `/build-task` reads as a warning. Each limb then got its own mutation, below, and the mutations found a few limbs to fix:
    - Limb 6 awaited `ready`, which rejects for a refused list, so the limb's own message never printed. It now reports the refusal.
    - Limb 11 awaited a roster's `ready`, which never settles for a hash the Client does not hold. It now waits only for the roster's subscriber.
    - Limb 5 checked the node moved out before the node moved in, so the second check's mutation redded on the first. The two checks swapped.
    - Limb 8's mutation still saw the filter refused, for its scan, so the limb's first check held and its check of the message redded. The mutation now expects that check.
  - Limb 9 failed once, in the clean run before the mutations, and passed in each run after. It counted B's frames from a `Date.now()` taken before the commit, and the catch-up's own answer, which names the refused hash, could be recorded in that same millisecond. It now counts by position in B's log. That is a flaw in the scenario, not a flake of the code, and the two clean runs after the fix passed.
  - The hash rewrite in the tests went in two passes. The first wrote `canonicalQueryHash(storedFormOf('current', X))` at 106 sites in 26 files. `/simplify` then exported `storedHashOf`, and a script with balanced-paren matching rewrote 105 of them to `storedHashOf('current', X)` and fixed each file's imports.
  - Two `apps/nebula` tests failed in the first full run and passed alone after their fixes. `moments.test.ts` found the statement it measures by a regex of the old text, and `codegen-gate.test.ts` still expected `'meta.deleted'` to be refused.
- **Close-out notes:**
  - `/simplify` edited these outside the diff, where the new code duplicated old code:
    - `pathsIn` in `query/writer-note.ts` walks a filter's paths through `$and`, `$or`, `$nor` and `$not`. `writerPathIn` and `query-hash.ts`' clause refusal both use it.
    - `Snapshots.resourcesWrittenSince(typeName, moment, fromMoment)` in `snapshots.ts` reads `idx_Snapshots_written`. `nodesWrittenSince` calls it, and so do both of the engine's reads that `RESOURCES_WRITTEN_SINCE` held.
    - `AS_LATEST_COLUMNS` in `snapshots.ts` is `SNAPSHOT_COLUMNS` read as the latest snapshot at a moment had it. The `END_OF_TIME` CASE moved there from `#latestBefore`, so C25's grep now prints `snapshots.ts`' line for it.
  - `/simplify`'s other edits inside the diff:
    - `CompiledQuery` lost `scans`, which was always `access === 'scan'`.
    - Its `fixed`, `deletedFixed` and `resourceIdFixed` became one `held`, the SQL columns the filter holds by equality, which `#readPlan` removes from each plan's key list.
    - `holdsTrue` became `holdsValue(condition, value)`.
    - `#changes` reads the two rows around a commit in one `LIMIT 2` read (`#aroundCommit`), where it made two reads for each resource.
    - The Galaxy's stored chat query is one module constant.
    - `storedHashOf` is exported from both entries, and the client entry no longer exports `CLAUSES`.
  - **Candidate rows** `/simplify` saw and did not edit:
    - A branded `StoredQuery` type would keep a raw descriptor from reaching a hash of a stored one.
    - The second pass reads each resource written since the moment with its own statement. One statement could read them all, and one bounded by `resourceId` when the plan has no keys.
    - `#readSubtree` checks `read` at each node that left the subtree, one check per node.
  - The second `/simplify`, on `apps/nebula/src/studio-client.ts`, merged its two imports of `@lumenize/resources/client` and moved `NO_PREVIEW_ERROR` above the class's JSDoc, which it had split from the class. The import's mutation reds `tsc`.
- **Suites and sweep:**
  - `packages/resources` passed 429 tests in 23 files and skipped 1. `apps/nebula` passed 1777 tests in 166 files, and skipped 2 tests and 1 file. `npm run type-check` passed.
  - The phase ran `drive.ts all --fast`, since it changed the Client and how it hashes a query, which most scenarios lean on. `cast-from-a-tab` and `persona-tabs` ran by name after it, since they need Docker, and both passed.
  - The fast sweep passed 75 scenarios. `resubscribe-when-lost`, `push-survives-token-lapse` and `certificate-wake` each failed waiting for an email that Resend had accepted. Each passed on `--rerun` with nothing changed, so each is a **flake**, of the mail and not of this phase.
  - `npm run test:doc` failed after the phase, on `api-reference.md`'s `QueryDescriptor` block, since the type's `filter` became optional. The block now says `filter?:`, and says that a filter left out reads every resource of the type. `platform-embed.ts` is regenerated with it.
- **Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message). From `packages/resources`:
  - The compiler writes `latest = 1` into every query's WHERE → CAUGHT, `where.test.ts`' compiled text.
  - The filter's paths are read at its top level alone, never inside a logical operator → CAUGHT, `query-hash.test.ts`' refusals of a clause key inside `$or`, `$not` and `$nor`.
  - Every call but `snapshots` refuses both clause keys → CAUGHT, `query-hash.test.ts`' case of `queryLatest` with `'meta.deleted': true`.
  - An absent filter hashes as `undefined`, not `{}` → CAUGHT, `query-hash.test.ts`' check that the two hash alike.
  - The second pass skips a resource whose latest row is a tombstone → CAUGHT, `query-once.test.ts`' page test (C7).
  - A later page answers a row's stored `validTo` → CAUGHT, `query-once.test.ts`' check of `END_OF_TIME`.
  - A later page answers a row's stored `latest` → CAUGHT, `query-once.test.ts`' page test, whose clause then rejects the row (`expected [] to deeply equal [ … ]`).
  - The compiler binds a boolean, `latest = ?` → CAUGHT, `where.test.ts`' compiled text.
  - The current clause drops `'meta.deleted': false` → CAUGHT, `query-hash.test.ts`' stored form.
  - `Filter`'s meta keys drop `deleted` → CAUGHT by `tsc` at `filter-keys.types.ts`. From `apps/nebula`, the same mutation → CAUGHT, `codegen-gate.test.ts`' filter case, `expected { ok: false, … } to deeply equal { ok: true }`.
  - From `apps/nebula`, a later page asks no `read` at a node that left the query's subtree → CAUGHT, `query-holds-its-result.test.ts`' case of a member granted `read` after a node moved out, from a cursor (D31).
- **Scenario mutations** (`one-engine-answers-every-call`, one for each limb, each against its limb's own message). Every one was CAUGHT:
  - limb 1: a later page answers the stored `validTo`; the second pass reads the row strictly before the moment
  - limb 2: a catch-up names the descriptor raw
  - limb 3: the second pass skips a resource deleted since
  - limb 4: the second pass reads past the moment
  - limb 5: a later page drops a node that left; a later page reads the subtree as it stands now
  - limb 6: an absent filter reads as `{ resourceId: 'none' }`
  - limb 7: `resourceId` gets no key access
  - limb 8: a clause key inside `$or` goes unseen
  - limb 9: the catch-up's refusal is gone
  - limb 10: the refusal tests for an absent `'meta.latest'` alone
  - limb 11: the roster hashes the descriptor raw

### Phase 3

- **For the human:**
  - **A catch-up could name each query by its call, `{ call, query, moment }`, where today it names the stored form** (found by `/simplify`, not edited). The Client would then send the descriptor as its call reads it, and the host would write the clause in. That reverses a Phase 2 decision (Claude), under which a catch-up names the stored form and the host refuses one whose filter does not hold `'meta.latest': true`. It would also remove limbs 9 and 10 of `one-engine-answers-every-call`, which drive that refusal. It costs nothing a caller sees today, so it waits for the hand-off.
  - **An object built before this phase keeps `idx_Snapshots_deleted`, which no statement reads.** Each tombstone it writes costs one more row in that index. No local run reads such an object. Phase 1 bumped `KEPT_GENERATION`, and no deployed run has claimed kept apps since, so the next deployed run claims them with this phase's schema.
- **Retro notes:**
  - **The hook context's `query` became `queryCurrent`** (`new-ontology-version-context.ts`), since the hook's calls are the Client's calls of the same name. The task file named the Client and the store, and not the hook context.
  - **`turn-calls.ts` typed its clients with the old member names**, so `npm run type-check` failed there until they took the new ones. The phase's narrow type-checks had not covered the harness.
  - **`codegen-gate.test.ts`' case of a misspelled client method failed** with `TS2339` where it asks for `TS2551`. Its misspelling `subscribeQuerry` is near no member name once `subscribeQuery` is gone, so TypeScript offers no suggestion. It now misspells `subscribeCurent`, which TypeScript answers with `subscribeCurrent`.
  - **The C8 mutation first failed at the wrong assertion.** The test removed an edge before it undeleted the node, and the removal reads `#rowsAt` for the nodes that left. With `#rowsAt` keeping `deleted = 0`, that read found no tombstone, so the test failed at the removal. The test now undeletes first, and a second mutation covers the removal: `#rowsAt` reads nothing at the nodes that left. `messageFor` now names its own failure, since its `expected false to be true` matched any wait.
  - **One `packages/resources` test timed out once under load.** "reads the tree again for a call made after the refusal" waited 500 ms, then passed on its own and in the next full run.
  - **`query-by-filter` limb 6's waits assert nothing by design.** The criterion asks that the one sequence check carry its mutations, so a wait that asserted would catch a mutation before the check did.
  - **Four scenario mutations gave no verdict on their first run, and each taught something:**
    - `oe14`'s first form fell back to a resource's newest row only when no row existed at the read's moment. In limb 14 the Chat was live at that moment, so the mutation could not reach it, and only limb 4 redded. It now carries a resource's newest row whenever that row is a tombstone the clause matches, and only limb 14 reds.
    - Limb 15's fixture guard counted the read's pages. A cursor that skips snapshots also shortens the read, so the guard redded first and hid the limb's own check. The guard now asks that the first page hold one snapshot, which no cursor changes.
    - `tc9` reads every replaced row as stored, so the delete never leaves the tree, and limb 9 reds at the delete before it reaches the undelete. A second mutation reads only a replaced tombstone as stored, which only an undelete replaces, and it reds at the undelete.
    - `qbf8-tree-asks-read`'s `expect` was a guess written before the run. The refusal reads "read permission required on node", and the limb's own line shows it.
  - **`#versionAt`'s JSDoc still named the `through` flag** after `/simplify` removed it. The scenario mutations' reading of `#latestBefore` found it.
- **Close-out notes:**
  - `/simplify` edited these outside the diff, where the new code duplicated old code or a function the phase changed could shrink:
    - `READ_MEMBERS` in `query-hash.ts` maps each call to its Client members. The Client and the store read it, where each kept a table of its own.
    - `recordingSocket` moved into `harness/lib/socket-stand-in.ts`, where three scenarios kept a copy. `push-survives-token-lapse` and `query-catches-up` keep their own, which differ.
    - `Snapshots.nodesWrittenSince` is gone. `#treeAt` calls `resourcesWrittenSince` for `_OrgNode` directly.
    - `#latestBefore` and `#asLatest` lost their `through` flag. Once the listing went, every caller read `validFrom <= ?`.
    - `doCatchUp` calls `#readerOf` for each query it names, as every query entry does.
    - `refuseClauseKeys` returns at once for a call whose clause fixes no path.
  - **Candidate rows** `/simplify` saw and did not edit:
    - The seven query and subscribe entries could share one `#readAs` and one `#subscribeAs`. Not edited, since the criteria and each entry's mutation rest on each entry calling `#readerOf` first.
    - A refused query is logged at two sites, and a subscribe hashes its stored form twice.
    - The Client's catch-up builds each query's stored form again on every page. The catch-up row above would remove it.
    - The store hashes a descriptor on every read of a list. That predates the phase.
  - The second `/simplify` picked `packages/resources/src/query/index.ts`. Its barrel re-exports `resolveFilterPath`, `fieldsOfType`, `writerNote`, `writerPathIn` and some types that no importer takes through it. No test reds when they go, so it made no edit, and the file is recorded here as untested. **Candidate row:** trim the barrel to what its importers take.
- **Suites.** `packages/resources` passed 430 tests in 23 files and skipped 1, and `deleted-listing.test.ts` passed 9 of 9 after its rewrite. `apps/nebula` passed 1780 tests in 166 files, and skipped 2 tests and 1 file. `npm run type-check` passed. The phase's old-names grep printed nothing, and the same grep over the task file printed 48 lines.
- **Sweep.** The phase changed Studio's `App.vue`, so it ran the full registry with Docker, `drive.ts all`. 97 of 97 passed in 68.3 minutes, with `redeploy-strands-no-client` and `deploy-cuts-a-turn` parked as always, and no flake.
- **Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message). From `packages/resources`:
  - The hash drops the filter's `meta.` keys → CAUGHT, `query-hash.test.ts`' check that the deleted list and the current list hash apart (C4).
  - `#rowsAt` keeps `deleted = 0` → CAUGHT, `deleted-listing.test.ts`: no message after the undelete carried the deleted list (C8).
  - `#rowsAt` reads nothing at the nodes that left → CAUGHT, the same test: the deleted list kept the Deal after an edge above was removed.
  - `doCatchUp` answers `readWhole` for a query when a node was written → CAUGHT, the catch-up's entry (C6).
- **Scenario mutations**, each against its limb's own message. Every one was CAUGHT, and each redded its own limb alone unless noted:
  - `query-by-filter` limb 6: the host sends each query's patch in a message of its own; the store keys a list by its descriptor alone.
  - Limb 7, one mutation for each entry: the entry calls the engine without the check. It ran on `queryLatest`, `queryDeleted` and `querySnapshots`, and on `subscribeLatest` and `subscribeDeleted`.
  - Limb 8: the rule takes no app index for a filter naming `meta.deleted`; it takes an app index with no `'meta.latest': true`; the engine adds `deleted = 0` of its own; `#readPlan` takes `idx_Snapshots_orgNodes` for every query of `_OrgNode`. A query of `_OrgNode` asking `read` redded both of limb 8's `_OrgNode` checks.
  - `one-engine-answers-every-call` limbs 12, 13 and 16: the latest pair refuses `meta.deleted`; it adds `'meta.deleted': false`; `patchOf` diffs from the replaced row as stored.
  - Limb 1: a later page reads strictly before the read's moment.
  - Limb 14: a later page carries a tombstone written after the read began, in its second form.
  - Limb 15: the engine tests a row against its resource's latest node; the cursor leaves out `validFrom`, after the guard's fix.
  - `tree-change-moves-lists` limb 9: `#changes` reads every replaced row as stored, which reds at the delete; it reads a replaced tombstone alone as stored, which reds at the undelete.


### Phase 4

- **For the human:**
  - **`docs/vision/auth.md`'s "Today's code differs" note is false since Phase 3**, and is left for Larry, since the file is his reference prose. It says a listing names what was deleted and that earlier versions have no query surface. Since Phase 3, `queryDeleted` and `subscribeDeleted` answer the tombstones, and `querySnapshots` answers every version.
  - **An undelete of a resource that is not deleted throws `InvalidArgumentError` at Step 9, after the conflict test** (Claude). A conflict therefore wins: an undelete naming a moment before someone else's undelete is answered `conflict`, which the Client resolves, and only an undelete naming the current snapshot of a live resource is refused. The tree's `undeleteNode` answers a live node with success, as its idempotent no-ops do; a resource has no such no-op, since a repeat is recognized instead (ADR-005).
  - **A value-less undelete validates the value of the snapshot at its own `ifUnchangedSince`** (Claude). On a first attempt that is the tombstone Step 1 already holds. Only a repeat, whose resource has moved on, reads it again, through `#snapshotAt`. Step 5 writes the value into the op, so the one writer and `#recognize` take it from there as they take an update's, and recognition compares like with like.
  - **An undelete does not paint the tab's copy before the commit** (Claude), and a conflicted undelete goes through the path where the copy decides, as a delete does.
  - **A committed undelete that sent a value answered the tombstone's value as what landed**, found by `/simplify` and fixed in the phase. The engine recorded a sent value only for a create or an update, so the queue read the store, which held the tombstone. One predicate now says what each op sends: `valueSentBy` in `conflict-outcome.ts`. The engine, the queue's record and `#holdOwnCommit` all read it. `own-commit-copy.test.ts` asserts the resolution's value.
  - **`_About` lists only `update`** (Claude). An `undelete` of it is refused at the door, as a `delete` is.
  - **`assertOpFields` now picks its article from the op**: "An update needs `ifUnchangedSince`", where it said "A put needs". `star-resources.test.ts` asserts the new text.
  - **The rename reached beyond the files the phase listed**: ADR-005, `security.md`'s `_OrgNode` bullet and the `/live` skill now say `update`. Test titles and harness limb labels took the new name too.
  - **The docs example types `todo` in lowercase**, as the baseline ontology declares it, where the criterion wrote `Todo`.
  - **C33's instrument prints lines that are not the op.** One is a Workers KV mock's `put` method in `packages/mesh/test/auth/claim-and-acceptance.test.ts`, added 2026-10-08. The others are `one-engine-answers-every-call`'s limb 19, which sends `put` to see it refused. This grep prints nothing, and counts 262 against `3f0b9d8`: `grep -rnE "['\"]put['\"]" packages/resources apps website/docs --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=.wrangler --exclude-dir=dist --exclude-dir=forks --exclude=one-engine-answers-every-call.ts`. Neither grep finds `put` in backticks in `website/docs`, which is how the panel's one major finding hid.
- **Retro notes:**
  - **`tombstone.test.ts`' seeded test of the successor became a real undelete.** It had built the row after a tombstone by hand, since no op wrote one. It now sends the undelete twice and asks that the second be answered as the first was, which is what C34 names.
  - **`query-by-filter` limb 9 calls the door's `transaction` and `read` raw**, so the refusal's entry is asserted whole: `{ type: 'permission', requiredTier: 'write', nodeId }`. The Client's own `transaction` rejects with `TransactionRefusedError`, whose message does not carry the tier. The read goes through the door with the version too, since the scenario's driver Client may carry none.
  - **`one-engine-answers-every-call` limb 19's parts each build a fixture of their own**, so a red part hides none after it.
- **Close-out notes:**
  - RM218 is deleted, since `queryDeleted` and the undelete close it. RM234 and RM339 are updated.
  - `/simplify` edited these outside the diff, where the new code duplicated old code or a function the phase changed could shrink:
    - `apps/nebula/src/platform-types.ts` still said `_About`'s entry lists `put`. It now says `update`.
    - In `one-engine-answers-every-call`, `create`, `keptAndGone`, limbs 14 to 16 and the new limbs share one `validFromOf` and one `deletedChat`.
    - `query-by-filter`'s `ask` takes the answer's type, so limb 9 calls the door through it.
    - `tombstone.test.ts`' `wireTransaction` takes a version, and the C18 test calls it for `v2`.
  - **Candidate rows** `/simplify` saw and did not edit:
    - Three other scenarios keep a word-for-word `validFromOf`: `catch-up-keeps-failing`, `stale-write-catches-up` and `tab-at-one-moment`. One in `harness/lib` would serve all four.
    - The host, `#recognize` and `#holdOwnCommit` each work out the snapshot an op writes from the one before it. One function could serve all three.
    - `#decideHeld` answers `sibling-refused` for an op the host would throw on or answer `deleted`. A shared verdict would keep the tab and the host in step.
    - A transaction stringifies each value twice, once to write it and once to recognize a repeat. That predates the phase.
    - `own-commit-copy.test.ts` and `for-docs.test.ts` each build an admin, a Star and a page the same way.
  - The second `/simplify` picked `packages/resources/src/ontology-version.ts`. Its three mutations below were each caught first, so it made these edits, committed on their own:
    - `sha1` folds into `objectId`, and `concat` says it returns a `Uint8Array<ArrayBuffer>`, so the cast goes.
    - `ontologyVersionOf` checks each path's segments once. `treeOf` checked them again at every folder level, splitting and joining each path as it went.
    - Each tree entry carries the key git orders it by, so the sort no longer builds a subfolder's key on every comparison.
    - `ontologyVersionOf`'s JSDoc keeps what a caller needs, and leaves how git's tree objects are built to the code.
  - **Candidate rows** from that pass, each needing a change outside the file:
    - The chat row's version hashes a `validator.mjs` its `files` leave out, so the Worker Loader cache never serves an old bundle. A `bundleId` from a hash of the bundle itself would let every row's version be its files' tree id, and would retire the hand-kept `TOOL_ARGS_BUNDLE_ID` too.
    - `fields` and `indexes` are optional on a row only for rows compiled before queries existed. Making them required would let the plane's readers drop their `?? {}` and `!`.
    - `compileOntologyVersion` takes a `version` it only passes through. The caller could attach `ontologyVersionOf(files)` instead.
- **Suites.** `packages/resources` passed 431 tests in 23 files and skipped 1. `apps/nebula` passed 1782 tests in 166 files, and skipped 2 tests and 1 file. `npm run type-check` and `npm run test:doc` passed. The retired-name grep printed nothing but limb 19's deliberate `put`.
- **Sweep.** The phase changed Studio's `AboutForm.vue` and `about-form.ts`, and the op name every built app writes with, so it ran the full registry with Docker, `drive.ts all`. 97 of 97 passed in 65.2 minutes, with `redeploy-strands-no-client` and `deploy-cuts-a-turn` parked as always, and no flake.
- **Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message). Every one was CAUGHT. From `packages/resources`:
  - The update that ends the snapshot before an undelete also rewrites its value → `latest-column.test.ts`: the tombstone must stay as the delete wrote it (C27).
  - Step 5 fills no value from the tombstone → `tombstone.test.ts`: the undelete with no value must fail validation (C18).
  - Step 5 skips an undelete that carries a value → the same test: the undelete whose value the version refuses must fail validation (C18).
  - `#successorOf` finds the successor only past the tombstone's `validTo` → the same file: the repeated undelete must be recognized (C34).
  - `ontology-version.ts`, before the second `/simplify` edited it, each caught by `ontology-version.test.ts`' git ids or its refusal of a bad path:
    - SHA-256 for SHA-1.
    - No path check.
    - No trailing `/` on a subfolder's key.
- From `apps/nebula`:
  - The copy of a delete is not latest → `own-commit-copy.test.ts`: the tab's copy of its own delete.
  - The copy of an undelete holds the tombstone's value → the same test: the tab's copy of its own undelete.
  - The engine records no sent value for an undelete → the same test: the undelete's resolution must answer the value it sent.
  - The one writer writes an undelete as a tombstone → `for-docs.test.ts`: the restored todo moved lists.
  - The Client sends an undelete without the baseline it derived → the same test, refused with "An undelete needs `ifUnchangedSince`".
- **Scenario mutations**, each against its limb's own message. Every one was CAUGHT, and each redded its own limb alone unless noted:
  - `one-engine-answers-every-call` limb 17: the second pass skips a resource whose latest row an undelete wrote.
  - Limb 18: the undelete leaves the tombstone's `latest` at 1. Limb 17 redded too: its later pages carried the undeleted Chat twice, since the tombstone stayed a latest row beside the undelete's.
  - Limb 19, one mutation for each part:
    - Step 9 skips the test of a deleted resource, so the update commits.
    - Step 9 skips the test of a current resource, so the undelete commits.
    - `#refusePlatformTypes` lets an undelete of `_OrgNode` through.
    - `#successorOf` finds the successor only past the tombstone's `validTo`, so the repeat is refused as a conflict.
    - `assertOpFields` keeps `put` as a second name for `update`.
  - `query-by-filter` limb 9: Step 8 has no `undelete` case, which limb 6 also redded, since it undeletes; Step 8 asks no permission for an undelete.
  - Limb 6: the host takes no tombstone a later undelete replaced as the row before it.

### Phase 5

- **For the human:**
  - **The verifier panel found a race, and the fix refuses a moment later than the host's latest at Step 1** (Claude).
    - **The race.** Step 5 validates a value-less undelete only when the snapshot Step 1 read is deleted. A delete that commits while the validator runs leaves such an undelete unvalidated. A second write during the same wait can move the latest moment past the moment the undelete named. Step 7 read the latest inside the transaction, so it let that moment through. Step 9 then found no conflict, since the tombstone came before that moment, and Step 10 wrote a live resource with no value.
    - **The fix.** Step 7 now compares the named moment with the latest read at Step 1, with no await between that read and Step 1's reads of the resources. Every write that commits during the wait takes a later moment, so Step 9 answers it as a conflict. The fix also closes an older hole of the same shape: an update naming a future moment, of a resource created during the wait, which Step 5 never validated.
    - **What it refuses.** A Client names only a moment it has seen committed, which is no later than the latest at its transaction's Step 1. So the change refuses no moment a Client could have seen.
  - **Each query entry compiles the query before the `read` check, where Phase 3's bullet says each entry calls the check first** (found by the panel, left as built). A caller with no `read` whose filter cannot run is therefore answered `QueryError`, which can name the type's indexes, and not `deniedNodes`. `query-by-filter` limb 7 relies on that order: it passes `allowScan: true` to `querySnapshots` because the index rule refuses before the read check runs. The panel judged that under ADR-008 this reveals nothing that matters.
  - **`galaxy-reset.test.ts` flakes, from timing races older than this build** (it came with `3592d5c`). Neither touches code this build changed. In the closing `apps/nebula` run, "a reset Galaxy holds what a fresh claim holds" failed on one git object's id. `#seedScaffold` commits with isomorphic-git's default time, in seconds. So a reset Galaxy and a fresh claim that seed in different seconds hash their scaffold commit apart. Run alone four times, the file passed three. The failure in the first of them was "refuses while the pack is pending_validation": the alarm the order arms at 0 ran between the test's two storage reads and re-armed itself 10 s on. Both are now fixed in the test, and no production code changed.
    - **The alarm.** The comparison drops `__lmz_alarms.time`, as it drops the other epoch times.
    - **The scaffold commit.** It failed in 1 of 2 runs of the file alone after the panel's fixes. The second Galaxy is now claimed before the reset, and neither seeds its Workspace until its first read. The test then moves the clock to the start of a second and reads both Workspaces at once, so both commits take that second. A probe showed the Galaxy reads a `Date` the test moves, and stamps its commit with it. A `Date` frozen in the test does not hold the Galaxy's clock still, which is why the first try, a frozen `Date` across both seedings, still failed once in 8 runs. The file then passed 12 runs of 12.
  - **The closing sweep's `first-app-built` failed on a docs example that cannot type-check, and the fix adds two exports to the app's entry** (Claude). The defect is older than this build.
    - **The failure.** The turn's first build had the finding `Property 'nodeId' does not exist on type 'Error'`, which the scenario's check for a query's shape catches. `api-reference.md` § *Show the refusal, and offer to ask* taught `list.readError?.name === 'PermissionDeniedError' ? whoCanGrant(list.readError.nodeId) : []`. `readError` is typed `Error`, so a check of `name` leaves `nodeId` unreadable. Compiled offline through `compileSource`, that line gives the same TS2339. The section's `@check-example` passed, since the `for-docs` test is not type-checked as an app.
    - **The fix.** `@lumenize/resources/client`, and so `/frontend`, now exports `isPermissionDeniedError` and `isNodeNotFoundError` beside `isTransactionRefusedError`. Each already existed, and the first's JSDoc says it is there so a page can name the node. The docs section, its `for-docs` test and `platform/AGENTS.md` use the guard, and `api-reference.md` gains a line saying to read an Error's fields through its guard. `codegen-gate.test.ts` checks that the guarded line type-checks and that a check of `name` alone is a finding.
  - **The `ui-smoke` codegen test timed out once at 180 s and passed on its rerun.** It drives the real model through a turn and a container build, so its time follows the model's.
  - **The closing sweep's `shared-lists-turn` failed once and passed on its rerun, a flake whose cause was a defect older than this build. The fix stops the scaffold mounting an app on a page with no session** (Claude, made in the close-out at Larry's ask).
    - **The failure.** In the persona tab `olivia`, the built app's setup read `client.claims.sub` and threw on null. That frame's refresh was refused at 13:52:27.871, 240 ms before the persona mail relay accepted Olivia's invite. The scaffold's `nebula.ts` caught the rejected `ready`, and `main.ts` then mounted the app with no claims.
    - **Why it was a flake.** Whether a persona frame loads before its invite is accepted depends on timing. Studio expects that order: its tab runner loads such a frame again once a run waits on it. The defect was the mount.
    - **The fix.** `nebula.ts` now waits forever on a rejected `ready`, so a page with no session never mounts its app. `api-reference.md` already promised every component claims at setup, which was false whenever `ready` rejected. It and `coding-your-ui.md` now say a page with no session mounts nothing.
    - **The test.** `dev-tab-frame` limb 5 frames a dev tab whose refresh is refused. Its built app now reads `client.claims.sub` at setup, as the docs teach. The limb asserts that the tokenless frame carries no `data-v-app`, the mark Vue's mount puts on its container. Its positive control asserts the mark on the same tab's frame while it held a session.
- **Retro notes:**
  - **No test had landed a write in Step 5's wait that moves the latest moment.** `org-tree.test.ts`' held validator landed tree calls there, which a value-less undelete never meets. `held()` now takes a seed, so a test can make resources before the validator is held. The new test names a moment a second ahead and deletes the resource during the wait. It then waits for the clock to pass that moment, and lands a tree call to move the latest past it.
  - **The panel failed only Phase 4, for `access-control.md`'s `put`.** Studio's model reads that page in every turn through `platform-embed.ts`, so it would have taught built apps an op the host refuses. Phase 4's rename grep looked for `put` in quotes, and the page wrote it in backticks.
  - **The real model found the null-claims mount, which no test could.** The docs promised claims at every component's setup. No test opened a page with no session whose app read them, so only an app the model wrote, in a tab that raced its own invite, met the case.
  - **The type check of a built app refuses `op: 'put'`.** Run offline against today's client through `compileSource`, an update type-checks clean and a `put` is refused with TS2345. The Phase 3 sweep's `shared-lists-turn` built an app that wrote `put`, which was the op's name then. The Phase 4 sweep's app wrote `update`.
- **Close-out notes:**
  - The panel's fixes to text the phases made false outside their diffs:
    - `access-control.md` says `update`, `delete` and `undelete` need `write` on the resource's node.
    - `api-reference.md` says "a query it cannot run", and drops "a selector" from the `QueryError` row. Its read-once line says a resource that left while the query ran is missing, where it said "may be".
    - ADR-026 names `queryCurrent`.
    - `where.ts`' JSDoc says a query that scans is answered with `access` set to `'scan'`.
    - Roadmap rows RM268, RM326, RM330 and RM339 name the new calls.
    - `roadmap-pre-alpha.md`'s line on the store names `store.queryCurrent`.
    - `coding-your-ui.md` says what a conflicted undelete does. Restored first, the todo is a conflict. Deleted again, its fate is `'deleted'`.
    - `tombstone.test.ts` lost a task-file handle from a comment.
    - `one-engine-answers-every-call` says why limbs 9 and 10 hash the query as sent: a catch-up keys its answer, and any row it would register, by the hash of what it was handed.
  - A later page's rebuild of the past tree is row W12 of [conditions-to-watch.md](../conditions-to-watch.md), to watch rather than build (Larry). It records the cheaper rebuilds he named: build only the query's subtree, or keep the tree's history in memory as prototype-chained diffs. It was backlog row RM346 until the close-out moved it.
  - The candidate rows `/simplify` saw in every phase are rows in `roadmap-backlog.md`: RM342 for the resources engine, RM343 for an ontology version row, and RM344 for the test helpers. The docs example the closing sweep found is RM345. RM341 gains the range sort Phase 1 found, and now follows RM339's bullets, which it had split from RM339.
- **Instruments rerun on the final tree.**
  - C32 prints one `INSERT INTO Snapshots` and one `UPDATE Snapshots`, both in `snapshots.ts`.
  - Phase 3's old-names grep prints nothing. Its known-hit run against `3f0b9d8` counted 438.
  - C33's grep prints only limb 19's deliberate `put` and the KV mock in `packages/mesh/test/auth/claim-and-acceptance.test.ts`.
  - C25 prints no read but the kinds of line it lists. The rest are imports, the constant and comments.
- **Pre-deploy reads.** Each branch on `HARNESS_TARGET_URL` reads nothing whose answer this build changed. `kept-apps.ts` reads `subscribeCurrent(...).resourceIds`, and `harness.ts` subscribes to the tree. The last deployed run that ordered packs was on 2026-12-10, outside Let's Encrypt's 7-day window. `KEPT_GENERATION` is 3, so the next deployed run claims three new kept apps.
- **Closing suites, after the scaffold fix.** `packages/resources` passed 432 tests in 23 files and skipped 1. `apps/nebula` passed 1783 tests in 166 files, and skipped 2 tests and 1 file. Neither total moved, since the fix added a scenario limb and no vitest test.
- **Closing sweep.** Its run before the scaffold fix passed 96 of 97 in 71.3 minutes. `shared-lists-turn` failed there and passed on its rerun, the flake above. The fix changed the tree, so `drive.ts all --rerun` then ran every scenario again. It passed 97 of 97 in 71.6 minutes, with no flake. `redeploy-strands-no-client` and `deploy-cuts-a-turn` were parked both times.
- **Deployed pass.** `deploy-test.sh` matched HEAD `585b9f4` as version `fd9e5a62`, and the pass began at 15:29:34Z. It ran 45 scenarios two at a time: the scenarios the build wrote or touched, and `dev-tab-frame`, which the scaffold fix changed.
  - 42 passed in 76.9 minutes.
  - `shared-lists-turn` timed out at its driver's connect, and passed on a rerun with nothing changed. It is a flake.
  - `tree-change-moves-lists` limb 2 read each todo twice. The deployed capture held the catch-up's line twice, once from the tail and once from Workers Logs, and the limb read both. It now keys each line by when it was logged, as `live-scenarios.md` asks.
  - `stale-write-catches-up` limb 7 failed twice. It subscribed its second list once B's oversized write was answered, and deployed A's message for that write came later. So the list joined before A's catch-up began, and the catch-up rightly named it. The limb now waits for A's message, the `incoming_call` frame carrying the write's moment, and passed deployed and locally.
  - Both fixes are commit `bdbea64`. `live-scenarios.md` § *Timing a limb against the code it drives* now says to wait for the message itself.
  - `deploy-cuts-a-turn` ran alone after, with `HARNESS_REDEPLOY=1`, and passed. Its redeploy matched HEAD `bdbea64` as version `726a8ba2`, which the target now runs.
  - The pass ordered 26 certificate packs and its reruns one more. They are the three kept apps of generation 3, and one for each app a scenario claims for itself.
- **Workers Issues since the pass began.** Three issues are new, and each is `no such column: latest`: `chat ontology install failed`, `tree setup failed` and `call failed`.
  - Workers Logs puts every occurrence in the run's first 30 s, at the `kept-v2` apps and one app of 2026-12-10, which the run retired.
  - Their `Snapshots` tables predate the column, so the teardown's wake failed their `onStart`. Each teardown still finished, and the zone kept only the new kept apps' packs.
  - The other issues are standing, or are `certificate pack delete failed`, which recurs since 2026-10-13.
- **C10, C11, C12, C28 and C40 could not be recorded deployed.** `do-queries.mjs` found no `durable_object_storage_exec` span. Workers Logs holds none from `test-nebula` or `experiment-partial-index-bound-param` in the seven days it keeps, though their `put`, `get`, `delete` and `setAlarm` spans arrive. So traces are on, and the script's hint that they are off is wrong. Row RM175 of [roadmap-backlog.md](../roadmap-backlog.md) records it. For C28 and C40 the in-lane counts stand, which `org-tree.test.ts` holds and Phase 4's notes give.
- **Mutations run.** Each was CAUGHT, against the assertion's own message:
  - Step 7 compares the named moment with the latest read inside the transaction, as before the fix → `org-tree.test.ts`: the undelete must be refused as naming a moment later than the host's latest. Under the mutation the undelete committed, so the race was real.
  - `one-engine-answers-every-call` limb 9: `doCatchUp` registers the query's row before it refuses → "the commit must send B nothing under the refused query's hash". Only the limb's second check could red, since the refusal still arrived.
  - `isPermissionDeniedError` left out of `client-index.ts`' exports → `codegen-gate.test.ts`: the guarded line is refused with TS2305.
  - The store query's `readError` typed `any` → `codegen-gate.test.ts`: a check of `name` alone type-checks, "expected true to be false".
  - A KV write before the reset's certificate refusal, run again after the alarm's `time` left the comparison → `galaxy-reset.test.ts`: "storage after a refused reset", in both pack states.
  - The test mutated to read the second Galaxy's Workspace a second after the first's → "a reset Galaxy holds what a fresh claim holds" names the scaffold commit's git object.
  - The scaffold's `nebula.ts` put back to swallow a rejected `ready` and mount anyway → `dev-tab-frame` limb 5: "a page with no session must mount no app". Limbs 1 to 4 passed under it.
  - The client's catch-up asks a list whose first read is joining, run locally after limb 7's fix → `stale-write-catches-up` limb 7: "A's catch-up must not name the second list, whose first read is joining".

## Phase Retro

Written at the close-out from each phase's notes, the hand-off, and a retro of the whole task by the session that wrote Pass 1 and Pass 2 and ran Stage 1.

1. **What did we learn?**
   - **Reading every page as of the moment the read began came out simpler than the per-call code it replaced.** The listing, `idx_Snapshots_deleted` and the special cases for a deleted resource are gone. One function writes every snapshot, so C32 prints one `INSERT` and one `UPDATE`.
   - **Larry's read of where the design was going was right, and the Pass 1 session's caution was not.** At the Stage 1 gate he accepted a later page reading the tree as it stands now, and said he would push harder if another edge case came up. Stage 2 found one, and D31 has every page read the tree as it stood when the read began. `query-holds-its-result.test.ts`' case of a member granted `read` after a node moved out is the test that catches it (`calibration.md` §8).
   - **A claim about how SQLite plans a query has to be measured the first time.** Larry challenged Pass 1 twice on partial indexes and bound parameters, and `experiments/experiment-partial-index-bound-param` settled it: `INDEXED BY` refuses a condition written as a bound parameter. `durable-objects.md` § *A partial index and a bound parameter* now says so.
   - **A check inside the transaction can pass an op that Step 5 never validated.** Step 5's `await` opens the input gate, so what Step 1 read can be stale by Step 7. Step 7 compared the named moment with the latest read inside the transaction, which writes during the wait had already moved. Comparing it with the latest read at Step 1 closed that hole, and an older one of the same shape. The panel found it by modelling an interleaving the tests did not arrange, and a mutation showed the race was real.
   - **Only the real model tests what the docs teach a built app.** `api-reference.md` taught `list.readError.nodeId` after a check of `err.name`, which the type check refuses, since `readError` is typed `Error`. Its `@check-example` passed, because `for-docs.test.ts` carries `@ts-nocheck`. That file's header says its blocks are loose JS that is only run, a reason that expired when the build box began type-checking built apps on 2026-10-15. The closing sweep's `first-app-built` found it when the model copied the example.
   - **The real model also found a promise in the docs that the scaffold broke.** `api-reference.md` promised every component claims at setup, and the scaffold mounted the app on a page whose `ready` had rejected. No test opened a page with no session whose app read claims.
   - **The build box's type check catches a stale op name.** Run offline against today's Client, `op: 'put'` is refused with TS2345, so a built app that wrote `put` would not land.
   - **A Galaxy reads a `Date` that a test moves, but a frozen `Date` does not hold its clock still.** The reset test had to move the clock to the start of a second and read both Workspaces at once.
2. **What did we struggle with?**
   - **The renames reached files the phases did not list.** The hook context's `query` took the new name too. `turn-calls.ts` failed `npm run type-check`, and `codegen-gate.test.ts`' misspelling case went red. Only a grep found ADR-005, `security.md`'s `_OrgNode` bullet and the `/live` skill. The panel still found `put` in `access-control.md`, and the old call names in `api-reference.md`, ADR-026 and several roadmap rows.
   - **The narrow runs skipped the tests that pin compiled SQL text or `rowsWritten`**, so their reds waited for the whole suites (Phase 1).
   - **Several mutations needed a second form**, because the first never reached its target or redded a different check first: C27 and C29 in Phase 1, and four scenario mutations in Phase 3.
   - **Scenario limbs that passed on first write.** Each needed a mutation of its own. In Phase 2 the mutations found limbs that could not fail as written: 5, 6, 8, 9 and 11. Each was fixed before the build moved on.
   - **Time.** `/build-task` § *2d* runs the full registry with Docker when a phase changes Studio's source. Phases 3 and 4 each did, for a rename in `App.vue` and in `AboutForm.vue`, at 68.3 and 65.2 minutes, and neither found anything.
3. **Did any tests fail unexpectedly?**
   - **The panel failed Phase 4 for `put` in backticks in `access-control.md`.** Studio's model reads that page on every turn through `platform-embed.ts`, so built apps would have learned an op the host refuses. Pass 2 wrote C33 to search for `put` in quotes, and its check for `` `put` `` covered `docs` and `.claude` and not `website/docs`. Design intent's DI20 names `website/docs` and `apps/nebula/platform` as covered by the rename. `workflow.md` § *Symbol renames* already asks for the bare identifier, and the narrower grep was written so the criterion could expect no output.
   - **The undelete race above.** Pass 1 never said what a write committing during the validator's await does to each op in the transaction. `/write-task`'s bullet on interleavings names a push, a page and a reconnect, and not a transaction's await.
   - **`first-app-built` in the closing sweep**, on the docs example above, which predates this build.
   - **Flakes, none from this build's code.** Resend's mail in Phase 2's fast sweep (`resubscribe-when-lost`, `push-survives-token-lapse` and `certificate-wake`), `galaxy-reset.test.ts`' two timing races, and `ui-smoke`'s codegen test at its 180 s timeout. The reset test's races are fixed in the test, and it then passed 12 runs of 12.
   - **`shared-lists-turn` in the closing sweep**, a flake whose cause predates this build. A persona frame loaded before its invite was accepted, and the scaffold mounted the app with no session, so the setup read of `client.claims.sub` in the model's app threw. The close-out fixed the scaffold and the docs, and the closing sweep then passed 97 of 97 with no flake.
   - **The deployed pass's three reds, none from this build's code.** `shared-lists-turn` is a flake. Each of the others was a limb that read deployed timing wrong. `tree-change-moves-lists` limb 2 counted a log line the capture held twice. `stale-write-catches-up` limb 7 subscribed before the message that starts its catch-up had arrived. Both pass deployed now.
4. **Impact on follow-on work?**
   - **Every app built before this change has to be rebuilt.** The host refuses `put` and the old call names. The kept apps move to `KEPT_GENERATION` 3.
   - **Backlog.** RM218 is closed, and RM234 and RM339 are updated. RM341 gains the range sort Phase 1 found. RM342, RM343 and RM344 hold what `/simplify` saw and left, and RM345 is the docs example check. RM175 records that `do-queries.mjs` finds no `sql.exec` span deployed, so this build's write costs went unrecorded there.
   - **`a-tab-subscribes-in-batches.md` builds next.** If a catch-up comes to name each query by its call, that changes what a batch sends.
   - **A page with no session now mounts nothing, in every Workspace seeded from now on.** A Galaxy seeds the scaffold once, at its Workspace's first use, so an app seeded before the fix keeps the old `nebula.ts`. A kept app's reset on the test target clears storage, so it seeds again.
   - **Row W12 of [conditions-to-watch.md](../conditions-to-watch.md) watches a later page's rebuild of the past tree.** A later page of a query rebuilds the tree as it stood when the read began, and nobody has timed that on a large tree. Larry chose to watch it, and to change it only if it costs us.
5. **Process changes?**
   - **Made:** `workflow.md` § *Symbol renames* says a rename of a name a built app writes greps the bare word in `website/docs/nebula` and `apps/nebula/platform`, and reads each hit.
   - **Made:** `/build-task` § *2b*'s retired-name grep covers the prose in `website/docs` and `apps/nebula/platform`.
   - **Made:** `durable-objects.md` § *Avoid opening input gates or account for race condition risk* says a check after an await must be one that every write landing during the await fails. It was drafted for `/write-task`, and Larry gave it this home instead.
   - **Made:** the header of `for-docs.test.ts` says the reason for its `@ts-nocheck` expired on 2026-10-15, and points at RM345.
   - **Made:** `live-scenarios.md` § *Timing a limb against the code it drives* says a limb that needs a message to reach one Client before it acts on another waits for that message, never for the writer's answer.
   - **Made:** a data point at the top of `/build-task`'s `history.md`.
   - **Declined by Larry:** a `/build-task` § *2c* paragraph adding every test that pins `rowsWritten` or a statement's text to a phase's narrow runs. Those reds were loud and caught in the same phase.
