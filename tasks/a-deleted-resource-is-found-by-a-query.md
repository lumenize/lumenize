# A deleted resource is found by a query

**Status:** Pass 1, with no phases yet. It is row RM338 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), gated `deploy`, decided by Larry on 2026-12-15. It builds before [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md).

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q2 is the second question asked, wherever it sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code.
- `Q` is an open question, and `D` a decision.

A **tab** is one `NebulaClient`. A **host** is the mesh node a tab subscribes at, such as the Star `acme.crm.tenant1`. A **node**, with no other word, is a node of a host's orgTree, such as `sales`.

A **tombstone** is the snapshot a delete writes. Its `validFrom` and `validTo` are both the delete's moment, so it covers no time. It carries the value it deleted, and its `meta.recordedClaims` names who deleted it.

A **query for the deleted** is a query whose filter names `'meta.deleted': true`, such as the deleted deals under `sales`. A **query for the current** is every other query. The **listing** is what today's code calls the thing `subscribeSnapshots` holds, and this file uses the word only for that.

A moment is always a full ISO string (ADR-011). The examples write only its milliseconds, so `120` stands for `2026-12-15T15:04:50.120Z`.

## Objective

**A page asks for a type's deleted resources with the call it uses for any list: a query whose filter names `'meta.deleted': true`. The host answers it on the query's path, as of one moment. `subscribeSnapshots` and `querySnapshots` go.**

Today a page holds the open deals and the deleted deals under `sales` through two calls:

```ts
const open = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: 'sales', filter: { 'value.stage': 'open' } });
const gone = client.resources.subscribeSnapshots({ typeName: 'Deal', nodeId: 'sales', deleted: true });
```

After this task it holds both through one:

```ts
const open = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: 'sales', filter: { 'value.stage': 'open' } });
const gone = client.resources.subscribeQuery({ typeName: 'Deal', nodeId: 'sales', filter: { 'meta.deleted': true } });
// The deleted deals over 1000, which the old call could not ask for
const bigGone = client.resources.subscribeQuery({
  typeName: 'Deal', nodeId: 'sales', filter: { 'meta.deleted': true, 'value.amount': { $gt: 1000 } },
});
```

Say alice creates the deal `d1` at `sales` at moment `100`, with `{ stage: 'open', amount: 5000 }`, and bob deletes it at `120`. The host then holds two snapshots of `d1`: a version from `100` to `120`, and a tombstone at `120`. The host asks what `d1` was at a moment by taking its latest snapshot written at or before that moment:

| Moment | Latest snapshot of `d1` at or before it | `open` holds | `gone` holds |
|---|---|---|---|
| `110` | the version written at `100` | `d1` | nothing |
| `120` | the tombstone | nothing | `d1`, as its tombstone |
| `130` | the tombstone | nothing | `d1`, as its tombstone |

The tombstone in `gone` has `value.amount` 5000, `meta.validFrom` `120`, and bob's `sub` in `meta.recordedClaims`.

## Context

**Larry decided on 2026-12-15 that a type's deleted resources are an ordinary query.** The listing was built on 2026-11-29 with the org tree's history, as a call of its own, because a query held each resource at its current snapshot and a deleted resource has none. It is in pre-alpha because an invited builder's app would start to call `subscribeSnapshots`. A call is harder to remove once an app depends on it.

**The listing's path differs from a query's in ways a page can see.** A query's first read is as of the moment it began. A listing's page takes each resource's latest tombstone when the page is read, so a later page can carry a resource deleted after the read began. A query that was behind works out what entered and what left. A listing that was behind is read whole whenever any node was written in the gap.

A few things in today's code stand in the way:

- **B1. A filter cannot name `meta.deleted`.** `resolveFilterPath` in `query/fields.ts` refuses it together with `meta.validTo`, and the `Filter` type in `query/where.ts` has no key for it. `refuseListing` refuses a query whose descriptor carries `deleted`.
- **B2. The query path finds a resource's version at a moment by the span that covers it.** `#versionAt` and the `at` read inside `doCatchUp` both test `validFrom <= ? AND validTo > ?`. A tombstone covers no time, so neither ever finds one. `#changes` finds the row a commit replaced by `validTo = moment`. After an undelete that finds nothing, since the tombstone closed at its own moment.
- **B3. Every read a query makes starts from current rows.** `compileQuery` opens each WHERE with `currentRowsSql`, which is `validTo` at the end of time. Each index a filter can use is partial on the same text, so none holds a tombstone. `#readPage` scans current rows, and `#rowsAt` reads what a tree change moved through `idx_Snapshots_node`, which is partial too.
- **B4. The listing runs beside each of those.** The first read branches on `query.deleted` in `#readPage` and `#compile`, to `#readDeletedPage`. A commit branches in `#changes`, to `#deletedChanges`. A tree change branches in `#movedQueries`, to `#deletedRows`. A catch-up branches in `doCatchUp`, to `#catchUpListing`. `#listingHolds` tests a tombstone's node against today's tree.
- **B5. An app's own resource cannot be undeleted.** A transaction has `create`, `put`, `move` and `delete`. Only a tree node comes back, through `orgTree.undeleteNode`. Row RM218 of [roadmap-backlog.md](roadmap-backlog.md) holds the missing op. RM338's check names a deal that is deleted and undeleted, which Q1 takes up.

The sections that follow give what the change is for, what it sits beside, what exists today with the fate of each part, and then the design. The open questions come last, ahead of the decisions already made.

## Goals

- **One path answers every list.** Today the host carries a second path for the listing through its first read, its commit, its catch-up and its tree change (B4). Each fix to the query path has to be made twice or the two drift.
- **A list of the deleted is as of one moment.** Today its first read is as of whenever each page is read. [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md) brings everything a tab holds to one moment, and a listing could not be brought there.
- **A tree change costs a list of the deleted what it costs any list.** Today `#catchUpListing` answers `readWhole` when any node was written since the tab's moment, and the tab reads every tombstone again.
- **A list of the deleted takes other conditions.** Today the one selector is `{ typeName, nodeId, deleted: true }`. A page that wants the deals bob deleted reads them all and filters in the page.
- **No app ever calls `subscribeSnapshots`.** The first invite has not been sent, so no page but ours calls it.

## Relationships

- **[a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md) comes after this,** as row RM329 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md). Its § *Relationships* already assumes a batch names only queries and resources by id.
- **Row RM334 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md) comes before this in the table.** It names `subscribeSnapshots` among the raw subscribe calls, and it edits the same "Deleted" branch example in `coding-your-ui.md` that this task rewrites.
- **Row RM218 of [roadmap-backlog.md](roadmap-backlog.md) is the undelete of an app's resource.** This task's check wants one (Q1), and RM218's own text names `subscribeSnapshots`.

## Current state

**Built already, and what becomes of each part:**

- **Carried over unchanged.** The `Snapshots` table and each of its indexes, `idx_Snapshots_deleted` among them. `_SnapshotMeta`, which already declares `deleted: boolean`. `compileWhere`, which tests one row by its `value` and its own columns. A query's row in `Subscriptions`, with its roster and its cap of 200 at a node. `#whoReads`, `patchOf` and `PushMessage`. The store, where `store.query(descriptor)` takes any descriptor and a tombstone sits at `store.resources[typeName][id]`.
- **Adapted.** `resolveFilterPath` and the `Filter` type admit `meta.deleted`. `#versionAt`, the `at` read inside `doCatchUp` and the replaced-row read in `#changes` ask DI1's question. `#latestBefore` already asks it for the listing. `#deletedRows` is bounded by a moment, and feeds the first read of a query for the deleted and its tree change. `#readPage`, `#compile`, `#movedQueries` and `doCatchUp` lose their `query.deleted` branches. `canonicalQueryHash` loses its `deleted` element, since the filter it already hashes now says it.
- **Left behind on the host.** `listingOf`, `refuseListing`, `isListing`, `SnapshotsSelector` and `QueryDescriptor.deleted` in `query-hash.ts`. `#catchUpListing`, `#readDeletedPage`, `#listingHolds` and `#deletedChanges` in `resources.ts`. The `querySnapshots` and `subscribeSnapshots` members of the plane's `requests` surface.
- **Left behind in the Client.** `subscribeSnapshots` and `querySnapshots` in `client-resources.ts`, the branches on `query.deleted` in `#queryOnce` and `#readQueryPages`, and the two names in the method-kind table at the file's end.

**Every caller of what goes.** Found with `grep -rnE 'subscribeSnapshots|querySnapshots|listingOf|refuseListing|isListing|SnapshotsSelector'`, less `tasks/archive/`, which is frozen.

| Where | What it holds | Fate |
|---|---|---|
| `packages/resources/src/index.ts`, `client-index.ts` | the `SnapshotsSelector` export | removed |
| `packages/resources/src/errors.ts` | `PermissionDeniedError`'s JSDoc names `querySnapshots` | reworded |
| `packages/resources/test/deleted-listing.test.ts` | the listing's cases: who reads it, a delete entering it, a revoked read, a node deleted twice, a catch-up, an edge removed above, 3,000 tombstones in pages, a stale version | each rewritten against `subscribeQuery`, except the selector's refusals, which become the filter's |
| `packages/resources/test/query-once.test.ts`, `client-resources.test.ts` | a refused selector, and the two methods in a table of every Client method | the case goes and the rows go |
| `packages/resources/test/filter-keys.types.ts`, `query/where.test.ts` | `'meta.deleted'` fails the type check, and is refused by message | each flips |
| `apps/nebula/test/offline/codegen-gate.test.ts` | a generated app's `'meta.deleted'` fails its type check | flips |
| `apps/nebula/test/test-apps/baseline/version-rule.test.ts`, `resources-door.test.ts`, `scope-isolation.test.ts`, `dev-studio/galaxy-resource-surface.test.ts` | the two door members, in each list of every member | the rows go |
| `apps/nebula/test/test-apps/baseline/no-ontology-still-boots.test.ts`, `plane-wipe.test.ts`, `chromium/refused-handle-browser.test.ts` | a listing used as one more kind of subscription | each uses a query for the deleted |
| `apps/nebula/test/test-apps/baseline/for-docs.test.ts` | the docs' example of the tree's deleted nodes | rewritten with the docs |
| `/live` scenario `client-outcome` | a limb where a bad selector rejects | the limb becomes a filter the host refuses |
| `/live` scenario `tree-change-moves-lists` | limb 9: a deleted node enters an open listing, and an undelete takes it out | the limb holds a query for the deleted |
| `/live` scenario `catch-up-keeps-failing` | the two names in a list that classifies frames | the names go |
| `website/docs/nebula/api-reference.md` | the section on the two calls, the `deleted` line of `QueryDescriptor`, the bullet that says `meta.deleted` is refused, and pointers from the tree's section | rewritten |
| `website/docs/nebula/coding-your-ui.md` | `DeletedBranch.vue`, which holds a hand-made handle | reads `store.query` |
| `apps/nebula/src/platform-embed.ts` | a generated copy of those two docs | regenerated by `scripts/gen-platform.mjs` |
| `.claude/rules/mesh.md` § *Nebula reaches its resources the way an app does* | the two calls, in its list of what a Client calls | the names go |
| ADR-026 | `subscribeSnapshots`, beside `subscribe` and `subscribeQuery` | the name goes |
| [roadmap-backlog.md](roadmap-backlog.md), row RM218 | says a page lists the deleted with `subscribeSnapshots` | reworded |

**How a generated app learns to show deleted resources today.** `apps/nebula/platform/AGENTS.md` and its skills say nothing about them. Its only line on deleting is that a delete goes through `client.resources.transaction`. The model learns the listing from the two docs above, which the bundle carries as `.platform/docs/`. Those docs show one use, the tree's deleted nodes under a "Deleted" branch, held by a raw handle. The store has no reader for a listing: `DeletedBranch.vue` calls `client.resources.subscribeSnapshots` itself and disposes it in `onBeforeUnmount`. Studio's own UI holds no listing.

## Design intent

- **DI1. The query path asks one question of a resource at a moment: which is its latest snapshot written at or before it.** A tombstone means the resource was deleted then. Any other snapshot is its current version then. No snapshot means it did not exist yet. The page read asks it of a row written since the read began. A commit asks it for the row a write replaced. A catch-up asks it at the tab's moment and at the page's.
  - **C1.** `Snapshots` has the primary key `(resourceId, validFrom)`, so the answer is one row, read by key.
  - **C2.** Every closed snapshot is followed by one whose `validFrom` is its `validTo`. So for a query for the current, the new question and the old span test pick the same row at every moment, and nothing a page sees changes.
- **DI2. Every query asks about `deleted`, and asks for false unless its filter names `'meta.deleted': true`.** A snapshot is in a result when it is DI1's answer for its resource and its `deleted` is what the query asks. It must also be of the query's type, sit under the query's node and match the rest of the filter. The rest of a filter tests the tombstone's own row. So `'value.amount'` is the amount the deal had when it was deleted, `'meta.validFrom'` is when it was deleted, and `'meta.recordedClaims.sub'` is who deleted it.
  - **C3.** `_SnapshotMeta` declares `deleted: boolean`, so `meta.deleted` resolves as a boolean against the ontology an app already has, and no ontology version changes.
- **DI3. A descriptor says it only in its filter.** `{ typeName: 'Deal', nodeId: 'sales', filter: { 'meta.deleted': true } }` is the deleted deals under `sales`. The descriptor has no `deleted` field. `client.resources.query` reads the same descriptor once, in place of `querySnapshots`, and `store.query` holds it for a component.
  - **C4.** `canonicalQueryHash` hashes the filter, so the deleted deals and all the deals under `sales` have different hashes with no element of their own.
- **DI4. A query for the deleted takes every path a query for the current takes, in the same order.** Its first read comes in pages, each as of the moment the read began. A commit's message patches it. A catch-up patches it from the tab's moment to the page's. A tree change moves what sits at the nodes that came under its node or left it. A subscriber who loses `read` is sent the denial. A version change ends it. It counts toward the 200 live queries a type may have at a node.
  - **C5.** A delete of `d1` reaches a tab that holds both `open` and `gone` in one message. `d1` leaves `open` and enters `gone` in one step, so no render shows it in both or in neither.
  - **C6.** A catch-up across a tree change answers a query for the deleted with a patch, where `#catchUpListing` answers `readWhole` today.
  - **C7.** A page of a first read carries no resource deleted after the read began. The tab hears of that delete by its own message.
- **DI5. "Under a node" means for the deleted what it means for the current.** A tombstone sits at the node its resource was deleted from. A first read tests that node against the tree as it stood when the read began, and a catch-up against the tree at each of its two moments, as `#readPage` and `doCatchUp` do today for a current row. The listing tests today's tree instead.
  - **C8.** A tombstone at a deleted node is in no result above it. Once the node is undeleted, the tombstone enters each query for the deleted above it, by the tree change's own message.
  - **C9.** A query for the deleted `_OrgNode`s applies no subtree and asks passage alone, as a query for the tree's current nodes does (ADR-008). So `{ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: { 'meta.deleted': true } }` holds the tree's deleted nodes wherever they sat.
- **DI6. A first read of the deleted reads the type's tombstones, and nothing of its history.** The read needs each tombstone of one type, in resource id order, and for each one whether it is its resource's latest snapshot at or before the read's moment. `idx_Snapshots_deleted` serves that today, and this task changes no index.
  - **C10.** The read opens one index entry for each tombstone the host holds of the type, and reads one more row by key for each written at or before the moment. `experiments/experiment-tombstone-listing/RESULTS.md` measured the listing at 250 rows read for 100 results out of 125 tombstones.
  - **C11.** Bounding that read by a moment adds a bound to each read by key and no row. Nothing has measured it. A test reads `rowsRead` for the fixture that experiment used, and holds it at the tombstone count plus one read for each.
  - **C12.** The count follows the type's tombstones on the whole host, whatever node the query names, and counts a resource once for each time it was deleted. A query at a node with 3 deleted deals on a host with 10,000 reads 10,000 entries. § *Beyond this task* says where that goes.
- **DI7. A filter is refused for `meta.deleted` only where Q2 and Q3 say, and `meta.validTo` stays refused.** Each refusal is a `QueryError` that names the path, and rejects as ADR-026 says: a one-time read's Promise, or a handle's `ready`.
- **DI8. The docs teach one way to list the deleted, and it reads the store.** `api-reference.md` drops its section on the two calls and gains a row for `'meta.deleted': true` in the filter table. `DeletedBranch.vue` reads `store.query({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: { 'meta.deleted': true } }).ids` and holds no handle. `apps/nebula/platform/AGENTS.md` gains nothing, since the docs already carry it.

## Constraints

- **ADR-004.** A delete is a tombstone that covers no time, and an undelete opens a snapshot after the gap. This task reads that shape and writes nothing new. Its Consequences say a query across resources filters on the `validTo` sentinel, which stays true of a query for the current. That sentence is Larry's to reword if he wants it to cover a query for the deleted.
- **ADR-026.** Every refusal here rejects, and nothing throws at the call. Its text names `subscribeSnapshots`.
- **ADR-008.** A read of `_OrgNode` asks passage alone, deleted or not (C9).
- **ADR-024.** A platform type changes only by gaining an optional field. `_SnapshotMeta` does not change (C3).
- **`mesh.md` § *Nebula reaches its resources the way an app does*.** Its list of what a Client calls loses the two names. The Galaxy's own code calls neither.
- **`live.md`.** The `/live` scenario is written first. The change alters what a Client hears back, so the build ends with a deployed pass of the scenarios it wrote or touched.
- **`studio-guidance.md` and `documentation.md`.** The two docs are part of the guidance a model reads each turn. Their examples are checked against `for-docs.test.ts`, and `platform-embed.ts` is regenerated from them.
- **The gate is `deploy`.** No table or index changes shape. A row in `Subscriptions` stores its query's descriptor, and one stored for a listing carries `deleted: true`.
  - **C13.** No such row outlives the change where it matters. Production's next deploy is a wipe (§ *RM50: The wipe* of the roadmap), and a local or test host is built fresh by each run.

## Beyond this task

- **An undelete of an app's resource needs no code here.** When RM218 adds the op, the snapshot it opens is DI1's answer from then on. So the resource leaves each query for the deleted and enters each query for the current that it matches.
- ⚠️ Design consideration: C12's read grows with every delete a type has ever had on the host. A later read may need the tombstones of a type at a set of nodes. Stage 2 weighs whether any index should change, once phases exist.
- ⚠️ Design consideration: Q2's recommendation refuses `meta.deleted` inside `$or`. A refusal keeps the way open for a query that holds the current and the deleted together, which giving `$or` a meaning today would not.

## Open questions

- **Q1. What does the check do for an undelete, when a deal cannot be undeleted (B5)?** RM338 says the scenario deletes and undeletes a deal, and watches it move between the open-deals query and the deleted-deals query in two people's tabs.
  - **(a) The deal is deleted, and a tree node is deleted and undeleted.** Both work today. The node's limb exists already as limb 9 of `tree-change-moves-lists`. The deal's undelete limb is added by RM218 when it builds.
  - **(b) This task builds RM218's op first.** RM218 lists what is undecided: its permission, which version it names, and whether it restores the last value or takes a new one. That is a design of its own inside a pre-alpha row.
  - **(c) The scenario undeletes the deal through a call only a test can make.** Then the limb checks a path no page can take.
  - **Recommendation: (a).** DI1 answers an undelete the same way for a node and for a deal, so the node's limb exercises the code a deal's undelete will.
- **Q2. Where in a filter may `meta.deleted` stand?** A query for the deleted reads tombstones and a query for the current reads current rows, through different indexes (B3).
  - **(a) Only where an index lookup may stand: the filter's top level, or inside a top-level `$and`, as a bare `true` or `$eq`.** Each query is then one or the other. It is refused inside `$or`, `$nor` and `$not`, and with `$ne`, `$in` or `$exists`.
  - **(b) Anywhere a path may stand.** `{ $or: [{ 'meta.deleted': true }, { 'value.stage': 'open' }] }` then holds deleted deals and open ones together. Its first read has to merge two reads that order and page differently.
  - **Recommendation: (a).** It is the rule a page already follows for an indexed field, and no page has asked for a mixed list.
- **Q3. Is `'meta.deleted': false` allowed, or refused as noise?** It asks for what a query with no such key already holds.
  - **(a) Refused,** with a message that says to leave it out. Each list then has one spelling. A page with a "show deleted" switch cannot write `{ 'meta.deleted': showDeleted }`, and spreads the key in only when the switch is on.
  - **(b) Allowed, and dropped before the query is hashed.** The page writes the switch in one line, and both spellings are one live query. `canonicalQueryHash` gains that one rule, on the tab and on the host.
  - **(c) Allowed as written.** Both spellings then hold the same result under two hashes, and count twice toward the 200.
  - **Recommendation: (b).** The switch is the code a model will write first, and a refusal there is a build that fails for a filter that means something.
- **Q4. Does a query for the deleted have to give an index something to look up?** A query for the current is refused unless it does or sets `allowScan`. No index a filter can use holds a tombstone, so a query for the deleted could never satisfy that rule through its other conditions.
  - **(a) No.** `'meta.deleted': true` is itself what the read looks up, through the tombstones. The other conditions test the rows it finds.
  - **(b) It must set `allowScan`.** Every such query then carries the flag, and the flag says nothing.
  - **Recommendation: (a),** with C12's cost stated in the docs: the read follows the type's deletes on the host.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | A type's deleted resources are an ordinary query, `subscribeQuery({ typeName: 'Deal', nodeId: 'sales', filter: { 'meta.deleted': true } })`, and `subscribeSnapshots` and `querySnapshots` go (Larry, 2026-12-15). | Keeping the listing as a call of its own. Its path differs from a query's: its read is not as of one moment, it is read whole whenever any node was written, and it takes no other condition. |
| D2 | The query path asks for a resource's latest version at or before a moment. A tombstone means deleted then, and anything else is current then (Larry, 2026-12-15). | Finding the version whose span covers the moment. A tombstone has zero length, so no span covers one. |
| D3 | `deleted` is one more thing a filter matches, false unless the filter says true (Larry, 2026-12-15). | A filter that may not name it, as since 2026-11-28. A page then needs a second call for the deleted. |
| D4 | `meta.validTo` stays refused (Larry, 2026-12-15). | Opening it with `meta.deleted`. A result's `validTo` is the end of time, or for a tombstone its own `validFrom`, so it says nothing the other two paths do not. |
| D5 | It builds in pre-alpha, before the first invite and before [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md) (Larry, 2026-12-15). | After the invites. An invited builder's app would start to call `subscribeSnapshots`, and a call is harder to remove once an app depends on it. |
