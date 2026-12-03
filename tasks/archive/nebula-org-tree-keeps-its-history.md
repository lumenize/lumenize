# The org tree keeps its history as resources, every app's version covers the platform's types, and a query can name a snapshot's meta

> **Archived 2026-12-01, built.** The deployed pass for every commit is recorded in § *Build notes*. Known since, and not corrected in the body:
> - `studio-codegen-rest` passed deployed in its one-line form on 2026-12-01, so § *Phase 9 (2026-11-30): the deployed half*'s line that it cannot pass the wipe gate in its present form is out of date.
> - [nebula-client-resolves-its-outcome-or-rejects.md](../nebula-client-resolves-its-outcome-or-rejects.md) and [ADR-026](../../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md) change what this file built for a page's calls: `createNode` becomes `ensureNode` and resolves with the node, with no `'differs'`; a one-time read rejects for a caller who cannot read the node; and a transaction rejects unless it committed.

**Status:** Pass 1, the design intent. `/review-task` Stage 1 has run three times, and every finding is applied, those Larry decided as D11 to D19 on 2026-11-28 and 2026-11-29. Larry read Pass 1 on 2026-11-29, which added D20. No question is open. Pass 2's phases were written that day, and `/review-task` Stage 2 ran on them and is applied. Stage 2 added to Pass 1, and Larry accepted the additions that day (D21): a past tree never decides what a caller is sent (DI14), the Galaxy undeletes its own nodes (DI28), a deleted node is not held for an admin either (DI28), the `deleted` refusal's shape (DI27), a rule for `meta.` paths (DI20), the door reading an op's stored type (DI10), `_OrgNode`'s read rule on every path (DI18), a client with no version (DI19), the snapshots read as a query's row (DI29), and ADR-024's paragraph (DI26). Larry placed this first on the pre-alpha plan on 2026-11-24, and [nebula-app-creates-its-nodes.md](../nebula-app-creates-its-nodes.md) and the wipe both wait on it (§ *Relationships*).

## Conventions

Items carry IDs, numbered in the order they were raised and never reused: `B` is something in today's code that stands in the way, `DI` an item of design intent, `C` a claim the design rests on that someone can check, `Q` an open question, and `D` a decision Larry made. C5 is the fifth claim raised, wherever it sits. A gap is an item removed or answered, and an answered question's decision says `(was Q1)`.

## Objective

**Each node of a host's orgTree is one resource in `Snapshots`, whose value holds the node's parents and its grants, so the tree keeps its history as everything under it does. A change to the tree writes the node's next snapshot at the moment `Snapshots.#nextMoment()` mints past `resources:latestMoment`, as every write does, carrying the claims of the call that made it. A tab holds the tree as one live query of those resources, kept current by the patches, catch-ups and messages every list already gets, at the version its page was built against, which now covers the platform's types beside the app's own. A delete, of a node or any resource, closes its last version with a tombstone that covers no time, so a deleted resource has no current snapshot, none whose `validTo` is the end of time. And any query can name a snapshot's `meta` as it names its value, while every reader receives a snapshot's recorded claims whole.**

Bob accepting Alice's offer to co-own her shopping list shows what that buys (`access-control.md` § *Approach 2: Add a second parent — for co-ownership*). Adding an edge asks for `write` at the parent and `admin` at the child, and neither of them holds both: Alice has no `write` on `user-bob`, and Bob has nothing on the list. So Alice's offer is a grant, `admin` on the list for Bob, which lets Bob add the edge himself. He then revokes that grant, since the edge now carries his own `admin` down from `user-bob`, and a grant left behind would bring the list back as an offer if he ever removed his edge:

Bob's page sees the offer in the tree it already holds, with no subscription of its own: a `computed` over the tree finds each node that grants him `admin` and is not yet under his own node, and Vue runs it again when the grant's patch lands (`access-control.md`'s `sharedWithMe`). A `watch` on that `computed` is the hook for code that should run when an offer arrives.

```ts
// Bob's page holds his todos: one live query at his own node
using mine = client.resources.subscribeQuery({
  typeName: 'todo', nodeId: userBobNodeId, filter: {} });
await client.orgTree.addEdge(userBobNodeId, listShoppingId);   // commits at 15:04:05.123Z
// NEW: one message brings the node's new parent to the tab's tree and the
// list's todos to `mine`, applied as one step. Today the todos wait for a reload.
await client.orgTree.revokePermission(listShoppingId, bobSub);  // the offer's grant goes
```

The `list-shopping` node's resource in the host's `Snapshots` afterwards, one snapshot per change, on 2026-12-02. `user-alice` and `user-bob` stand for those nodes' ids.


| Snapshot | `validFrom` | `validTo` | Written by | `parents` | `grants` |
|---|---|---|---|---|---|
| Alice creates the list | `09:00:00.000Z` | `14:58:00.000Z` | Alice | `user-alice` | none |
| Alice's offer | `14:58:00.000Z` | `15:04:05.123Z` | Alice | `user-alice` | Bob: `admin` |
| Bob's edge | `15:04:05.123Z` | `15:04:06.010Z` | Bob | `user-alice`, `user-bob` | Bob: `admin` |
| Bob's revoke | `15:04:06.010Z` | end of time | Bob | `user-alice`, `user-bob` | none |

Bob's other tab, asleep since 14:30, wakes and catches up from its moment. The plane finds a snapshot of the node written since then with a new parent and sends the shopping list's todos in the catch-up, where today a catch-up, which looks only at what was written since, misses them. Alice's offer stays in the host's history after Bob revoked it, as a todo's earlier version does; a person reading it is § *Beyond this task*.

## Context

**The orgTree decides who reads every resource in a host, and unlike those resources it keeps no history.** Every resource is a sequence of snapshots ([ADR-004](../../docs/adr/004-snodgrass-temporal-resources.md)), while the tree lives in `OrgTree`'s tables `Nodes`, `Edges` and `Permissions`, whose rows a change overwrites or deletes. Larry set the direction on 2026-11-23, reviewing the query upgrade: the tree's nodes, edges and grants keep snapshots too. On 2026-11-24 he placed this work first on the pre-alpha plan, ahead of the wipe, since it changes a stored shape.

**The query upgrade left a gap that only this closes.** [nebula-query-upgrade.md](nebula-query-upgrade.md)'s D19 has an edge change send a live query nothing, because the change has no moment for a push to name or a catch-up to find. A second parent can bring a whole list into a query with no resource written, and Bob sees it only when his page loads again. Its `it.skip` in `query-holds-its-result.test.ts` names this file's work.

**A node's delete has to be decided as the tree moves into `Snapshots`, and deciding it changes every delete.** Today a deleted resource's last snapshot stays current with `deleted` set, so every query and index skips it by a `deleted = 0` nobody wrote (B7), and a deleted node stays in the tree with its grants in force (C6). D4 decides it for every resource.

**A filter names a value's fields by bare keys, which leaves no room for a snapshot's meta.** Were meta paths added beside bare keys, an app whose type declares a field named `meta` would make `{ 'meta.validFrom': … }` mean that field's `validFrom` or the moment the snapshot was written, and nothing could tell which. So a filter names the paths a reader holds, `value.` and `meta.` (D8), and since a reader receives `access` and `aud` (D6), a filter on them hides nothing (B8).

**What a tab and a host each pay was measured on 2026-11-27,** with reuse of the query machinery weighted above the cost of rare tree changes (Larry). [experiments/org-tree-client-shape/RESULTS.md](../../experiments/org-tree-client-shape/RESULTS.md) measured what a tab is sent and spends, and [experiments/org-tree-server-view/RESULTS.md](../../experiments/org-tree-server-view/RESULTS.md), deployed, what a host spends; D1, D2, D3 and D7 rest on them (C10, C15, C16, C23). The research behind the direction is [on-hold/wire-merge-patch-sync.md](../on-hold/wire-merge-patch-sync.md) § *Option B with the tree's rows as resources*, whose premises this file checks against today's code (C2, C3).

**A node written as a resource carries an ontology version, and the version an app runs today leaves out the platform's types.** The tree's query names its page's version, as every query does ([ADR-024](../../docs/adr/024-two-versions-keep-an-app-in-step.md)), so that version has to declare `_OrgNode`. `_OrgNode` and `_InviteStatus` are compiled into every app's row, but the version hashes only the app's text (B9), so one app's types built under two sets of the platform's declarations share a version and differ in validator (C26). So the platform's types become part of each app's version, and a host is always written a shape its version accepts (D9, DI26). A host that has installed no version yet, as a tenant Star has not before its first publish, stamps its nodes with none (D16).

What stands in the way today:

- **B1. A tree change overwrites or deletes the row it changes.** `setPermission` upserts, `revokePermission`, `removeEdge` and `reparentNode` delete, and `renameNode`, `relabelNode` and `deleteNode` update in place. Nothing of the tree's past is left to read. DI1 and DI3 remove it.
- **B2. A tree change takes no moment.** Only `Snapshots.transaction` mints one (C1), so an edge change has no place in the order a catch-up reads, and no push can name it. DI6 removes it.
- **B3. A tree change records no claims.** The tree's tables have no column for them, so who granted Bob `admin`, or who created a node, is gone once the call returns. nebula-galaxy-builds-its-tree.md's D14 left this to the tree's history. DI8 removes it.
- **B4. An edge change sends a live query nothing, and a catch-up finds only what was written since the client's moment,** so it misses what an edge moved (query-upgrade's D19). DI12 and DI14 remove it.
- **B5. `Snapshots.nodeId` holds a foreign key to `Nodes`,** a table this file removes, and no foreign key can point into a stored value. C3 shows the key adds nothing to the check every write already makes.
- **B6. The tree reaches a tab whole, on a channel of its own, at every change.** `#broadcastTree` sends `getState()` to every tree subscriber, the whole tree for a relabel, and the tab rebuilds its view from it (C16). It carries no moment, so a tab applies it apart from the list patches the same change causes. DI15 and DI17 remove it.
- **B7. A deleted resource stays current, and a filter reaches only a value's declared fields.** A delete opens a current snapshot carrying `deleted` (C30), so `currentRowsSql` puts `deleted = 0` in every query's and every index's row condition, and `resolveField` builds `json_extract(value, …)` from the ontology's fields alone (`packages/resources/src/query/fields.ts`). So every reader of current rows has to skip deleted ones, and no list can filter by who last changed a resource or when. DI27 and DI20 remove it.
- **B8. A reader never receives a record's `access` and `aud`.** `metaOfRow` passes every snapshot's record through `toWireRecordedClaims`, which keeps `sub`, the `act` chain and `profileId`, so a filter on `access` or `aud` would tell a reader what the wire hides. DI21 removes it.
- **B9. An app's version leaves the platform's types out.** The version is `git.hashBlob` of the app's text alone, while its validator holds `PLATFORM_RESOURCE_TYPES` too (C26). DI23 removes it.

The sections that follow say what a node's resource is, what a delete writes, which version a host runs, when a node is written and by whom, what a query can name and what a reader receives, how a tab holds the tree, what a reader hears of a change, and the file closes with the decisions Larry has made.

## Goals

1. **A tab holds the tree as it holds a list, and every change to the tree reaches it with the patches the change causes.** A change costs a few hundred bytes and microseconds to apply, and one message carries the tree's patch and each list's: an edge brings in or takes out what sits beneath it, and a grant changes who reads. A tab that slept through the change gets the same in its catch-up (B4, B6).
2. **The plane can read the tree as it stood at any moment the host keeps.** This file reads it only where a catch-up or a first read needs it. A person reading the past through that tree is § *Beyond this task* (B1).
3. **Every change to the tree records who made it, in the full claims ADR-016 asks of a change to authority.** A grant changes who can do what, and so does an edge, which hands a subtree to everyone above its new parent (B3).
4. **A deleted resource has no current snapshot, none whose `validTo` is the end of time, so its timeline has a gap until an undelete. A query can name what a current snapshot carries with no hidden condition, and every reader receives it whole.** 
5. **A filter names a snapshot's fields by the paths a reader holds, `'value.stage'` as `'meta.validFrom'`, and holds every current resource it matches.** So a list of what changed since a moment is one beside an indexed field (B7, B8).
6. **Every app's version covers the platform's types it was built against, so a page reads the tree at its own version, and no Worker Loader serves a validator compiled from other declarations.** Alice's `.dev` page names `acme.lists.dev`'s version when it reads the tree, as its lists do, and a fix to the tree's checks still reaches every Star at our deploy, since the code that writes the tree stays in the Worker (DI26). That changes every app's ontology version once, at its next build (B9).

## Relationships

- **After [nebula-query-upgrade.md](nebula-query-upgrade.md)**, built and archived. This file closes its D19, un-skips its `it.skip` for a second parent added beneath a live query's node, and rides what it built: a push per commit keyed by resource id (its DI14), a catch-up from a moment in pages (its DI16), one message per commit applied as one step (its DI15 and DI19), and its index on `Snapshots(typeName, validFrom)` (its D14).
- **Before [nebula-app-creates-its-nodes.md](../nebula-app-creates-its-nodes.md)**, which builds right after this file and is gated on it. Its § *Before the first phase* rereads its phases against whatever this build changes in `createNode`'s answer or `OrgTree`'s methods, and both change: `createNode` answers `'differs'` for an id another resource holds (DI2), and `getState()` answers the `_OrgNode` resources (DI22). This file hands it:
  - **every tree write recorded with the claims that made it** (DI8), which its ADR-016 constraint and its Goal 3 wait on, so each node its `onNewOntologyVersion` hook creates is recorded as `system:acme.crm.tenant1`;
  - **a node's creator, named by the node's first snapshot while history keeps it** (DI8; § *Beyond this task* on retention). The `warn` line its object writes for a `createNode` that answers `'differs'` can name who created the node, and its squat consideration can tell a member who took an app's fixed id first from an admin's move. That file adds the read it needs, since nothing in this file uses one;
  - **the tree's mutation methods and their answers as they are, a deleted node's aside** (DI16, DI28), so its idempotent `reparentNode` builds on the surface it was designed against;
  - **one shape for the tree, the `_OrgNode` resources, from the server's `getState()` and a page's alike** (DI22). A page walks it with the exported walks over a view it builds from them (D10), and its D39's `getState()` on a page answers with the store's own object. The hook's calls run in the Star and name no version;
  - **a tree call that changes nothing writes nothing** (DI9), so the `setPermission`, `renameNode` and `relabelNode` its hook runs again at every version (its D39) add no snapshot when nothing changed;
  - **what in it this build makes false**, for that reread:
    - its DI4, where templates keep reading `store.lmz.orgTree`, which goes (DI22);
    - its Phase 2, which reads `ClientResources`' `#tree` and subscribes through the tree listener's registration, both of which go (DI17);
    - its Phase 5 scenario, which looks `lists` up in `store.lmz.orgTree`;
    - its Phase 6, which reads `.dev`'s tree after `buildNow` and expects to name no version, where the tree's query names `.dev`'s version (DI19);
    - its DI10, its Goal 1's sentence that a tree call names no version, and its Phase 7 criterion, which hold for the tree's writes and not for its reads (DI19);
    - its D5, its DI7 and its Phase 3, whose tree id of `src/ontology/` also covers the platform's declarations, as a file the Galaxy writes into the folder before it hashes and the model cannot edit (DI23);
    - its first install, whose hook writes nodes carrying the version the Star ran before it, `''` at a first install (DI4, C13);
    - every filter it spells, which spells `value.` keys (D8), and its hook's `createNode` for a node an admin deleted, which meets the tombstone and answers `'differs'` (DI28);
    - its DI4 and D39, whose calls run again meet a node an admin deleted: each answers `NodeNotFoundError` but `deleteNode`, and an `undeleteNode` can be refused for a clash, both of them admin changes its D40's list lacks (DI28);
    - its Status and Relationships lines saying the org tree has no task file yet, and its description of the tree as a resource per node, edge and grant;
    - its DI4's reason that tree calls work during an install, "the tree holds no version", where each node now carries one (DI4) and the conclusion stands, since a tree write still names none;
    - its Phase 2 criterion that a page's `getState()` resolves a copy, where it answers the store's own object, which the store holds read-only (DI22);
    - its Phase 3, which builds the tree-id function and the row's `files`, both of which this build lands for the two files it hashes, so Phase 3 extends them to the folder (DI23);
    - its Phase 3's hand bump of `CHAT_MESSAGE_ONTOLOGY_VERSION`, where the label is generated with the row (DI25);
    - `NewOntologyVersionContext`'s `getState`, which answers the `_OrgNode` resources (DI22).
- **Beside [nebula-pre-alpha-fast-follow.md](../nebula-pre-alpha-fast-follow.md) § *Item 14: A change travels as a merge patch, not a full value*.** Its tree half ends here: the tree's push becomes a query's patch (D2), so its whole-tree `diff` and the order column it weighed go. Its consideration that a page opens the tree when it first reads it carries on there, as opening the tree query on the first read of `store.resources._OrgNode`, with the costs in `experiments/org-tree-server-view/RESULTS.md` § *Serving the tree to a tab*, and its patch for a resource read alone stays its own.
- **Beside [nebula-pre-alpha-fast-follow.md](../nebula-pre-alpha-fast-follow.md) § *Item 4: The prod ontology install path*.** Its migration sketch gains our own migrations of platform types (DI26), and a tenant Star's tree holds only its root, stamped with no version, until a publish installs the app's version (DI24).
- **Beside fast-follow § *Item 27: Retiring the code that writes an old platform shape*,** which says what must be true before the plane stops writing a platform type's old shape. It cites this file's D9 for the rule, and the phase that writes DI26 into ADR-024 repoints it to the ADR.
- **Before the wipe in [nebula-pre-alpha.md](../nebula-pre-alpha.md)**, gated `data`: it removes the tree's tables and changes `Snapshots`.
- **This build owns one un-skip in another file's lane:** the query upgrade's `it.skip` in `query-holds-its-result.test.ts` (Phase 5).
- **It edits these files outside its own code:** ADR-004, ADR-016 and ADR-024, `docs/vision/auth.md` and `_ai-security.md`, `security.md`, `mesh.md`, `durable-objects.md` and `workflow.md`'s ADR-024 line, the `tasks/backlog.md` rows § *Constraints* names, and fast-follow's Items 4, 14 and 27 (Phases 3 and 8). It leaves nebula-app-creates-its-nodes.md to that file's own reread.

## Current state

Built already:

- **`OrgTree`'s tables `Nodes`, `Edges` and `Permissions`** (`#createSchema`), with `idx_Edges_child` and `idx_Permissions_sub`. *Left behind:* the tree moves into `Snapshots` (DI1), and `PLANE_TABLES` in `resources.ts` drops the tree's tables, so a `.dev` wipe drops the tree with `Snapshots`.
- **`OrgTree`'s view**, `#cached` and the `#view` built over it, which `#buildState` fills from the tables and every write invalidates. *Adapted:* `#buildState` reads the current node snapshots instead (DI11). Every permission check and every query's subtree still reads memory.
- **`OrgTree`'s writes**: `createNode`, `addEdge`, `removeEdge`, `reparentNode`, `deleteNode`, `undeleteNode`, `renameNode`, `relabelNode`, `setPermission` and `revokePermission`. Each checks against the view, then writes in one `transactionSync`. *Adapted:* the same checks and answers, a `createNode` that also reads its id by key (DI2), and each call closes the current snapshot of the one node it changes and opens another (DI3, DI6, DI9), `deleteNode` writing a tombstone and `undeleteNode` the snapshot after its gap. A call naming a deleted node answers `NodeNotFoundError` but where DI28 says otherwise, and `undeleteNode` also checks for a loop or a shared slug, which today it does not (DI28, C32).
- **`OrgTree.#ensureRoot`**, an `INSERT OR IGNORE` at every construction, run inside `Resources.#build()` before `Snapshots` creates its table, and so inside the resetter's request after a `.dev` wipe. *Adapted:* it writes the root's first snapshot once `Snapshots` has its table, under `lmz.asSystemPrincipal`, at the plane's first build and at the rebuild after a wipe (DI5).
- **`OrgTree`'s reads**: `requirePermission`, `checkPermission`, `evaluatePermissions`, `getEffectivePermission`, `getNodeAncestors`, `getNodeDescendants`, `nodesAtOrBelow` and `nodesAtOrAbove` read the view. *Carried over*, code unchanged, and `nodesAtOrBelow`'s JSDoc, which says a deleted node is included, is corrected (DI28). `getState()` returns a copy of `OrgTreeState`; *adapted*, it answers a fresh copy of the `_OrgNode` resources (DI22).
- **`org-ops.ts`'s pure functions**, the walks the host and a tab both run over a view. *Adapted:* the view they walk holds the `_OrgNode` record, and they read a node's slug and grants from its value (DI11, DI22). `OrgTreeNodeData` goes, `resolvePermission`'s JSDoc, which says deleted nodes are climbed through, is corrected (DI28), and `tierAt` joins them (DI22).
- **`OrgTreeState` and `buildOrgTreeView`**, exported from `@lumenize/resources` and its client entry, and what a page reads at `store.lmz.orgTree.value`. *Adapted:* `OrgTreeState` goes, and `buildOrgTreeView` stays exported and builds its view from the `_OrgNode` resources, which a page reads at `store.resources._OrgNode` (DI22). Today it adds every edge it is handed, and it leaves out each edge to a node it does not hold (DI28).
- **`Snapshots`' table**, its primary key `(resourceId, validFrom)`, `idx_Snapshots_node` and `idx_Snapshots_written`. *Adapted:* the foreign key from `nodeId` to `Nodes` goes (B5, C3), and a partial index over current node rows joins (DI11).
- **`Snapshots.#nextMoment()` and the key `resources:latestMoment`.** *Adapted:* a tree write takes its moment there too (DI6).
- **`Snapshots.#writeSnapshot`'s `delete`**, which opens a current snapshot with `deleted` set and the value it deleted (C30). *Adapted:* it writes a tombstone closed at its own moment, leaves a tombstone closed when it opens the snapshot after it, and refuses a `put` or `move` on a deleted resource (DI27, C29).
- **`Snapshots.#successorOf`**, which finds the snapshot after a version by joining its `validTo` to the next one's `validFrom` (C29). *Adapted:* it reads the next `validFrom` after the version (DI27).
- **`Snapshots.#getCurrentSnapshot`, `currentRecord` and `currentTypeName`**, which take a resource's latest row by its primary key, a tombstone included (C29). *Carried over unchanged:* a read by id still answers a deleted resource's tombstone, and `actUnderClaimsOf` still refuses a deleted snapshot through `currentRecord` (DI27).
- **`Snapshots.liveValues`**, which a version change on `.dev` checks against the new validator, logging how many live rows it refuses. *Adapted:* its `deleted = 0` goes, since a tombstone is never current (DI27), and it reads a node as it reads any resource, since a node carries its host's version (DI4).
- **The client door's `transaction`**, `requests.transaction` in `resources.ts`. *Adapted:* it refuses an op on a type whose name starts with `_` (DI10).
- **`PLATFORM_RESOURCE_TYPES`** in `apps/nebula/src/ontology-compile.ts`, holding `_OrgNode { platformReserved?: string }` so that `_InviteStatus.node` can name a node. *Adapted:* `_OrgNode` declares what a node's value holds (DI1), and `_InviteStatus.node` then names a resource that exists. The constant moves into a module the Worker may import, from which the Galaxy writes `src/_platform.d.ts`, exported, and `assertModelPath` refuses a write there (DI23, DI22). An app's version covers these declarations (DI23), so the JSDoc's warning that a warm Worker Loader serves a validator compiled without a newly added type goes.
- **The app's ontology version, `git.hashBlob` of `src/ontology.d.ts`**, which `Galaxy.#readOntology` computes, `#pendingOntology` compares with `.dev`'s row and `#land` checks by hashing the row's `types` again (C26). *Adapted:* the version is the tree id over `src/ontology.d.ts` and the `src/_platform.d.ts` the Galaxy writes before it hashes, by one function in `packages/resources/src/ontology-version.ts`, and the row carries both as `files` in place of `types` (DI23).
- **`CHAT_MESSAGE_ONTOLOGY_VERSION`, `'chat-message-v7'`**, the Galaxy's chat version, bumped by hand when the chat seed row changes (C28). *Adapted:* generated with the seed row, as the tree id over everything the row holds, its validator bundle included, and the header's rule to bump it by hand goes (DI25).
- **The version a page holds**, which the Galaxy's serve injects into the shell's `<meta name="nebula-scope">` and `container/app/src/nebula.ts` passes to `createNebulaClient`. It is absent until a build lands an ontology, and every data op of a page without one is refused with `NoOntologyInstalledError`, while `invite`'s JSDoc says it fails closed on a host that never had one. *Carried over:* every landed build carries a row, so only the page served before the first build lacks one, and it runs no client (C17). The serve's comment saying an app with no resources never compiles one is corrected, and `NoOntologyInstalledError` and `invite`'s precondition stay (DI24).
- **The query compile in `packages/resources/src/query/`**, `resolveField` and `currentRowsSql` (B7). *Adapted:* a filter names `value.` and `meta.` paths, typed as `Filter`'s keys, and refuses a bare key, `meta.validTo` and `meta.deleted` (DI20), and no row condition says `deleted = 0`, since a tombstone is never current (DI27). A push and a catch-up still read `deleted`, to tell a tombstone they find by its moment.
- **Studio's chat query, `{ typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { chat: DEFAULT_CHAT_ID } }`,** written out by hand in `App.vue`'s `openChatThread` and in the Galaxy's `#studioTabsOf`, its agent loop's read and `chatQuery`. *Adapted:* each calls `messagesOf(DEFAULT_CHAT_ID)`, built beside `roundsOf` and exported with it through `@lumenize/nebula/client` (DI20).
- **`WireRecordedClaims` and `toWireRecordedClaims`** in `snapshots.ts` (B8), whose type `participants.ts` and `frontend/types.ts` use. *Left behind:* a snapshot carries the record whole (DI21).
- **The tree's channel**: `doSubscribeTree`, `#broadcastTree`, the `Subscriptions` kind `tree`, the client's `handleOrgTreeUpdate` and `setOrgTreeListener`, and `NebulaClient`'s `onOrgTreeUpdate` and `handleOrgTreeUpdate`. *Left behind:* the tree reaches a tab as a live query (DI17).
- **`answerRunRequests`** in `frontend/create-nebula-client.ts`, which waits for the tree in `store.lmz.orgTree` before it runs a turn's code in a tab. *Adapted:* it waits for the tree query's `ready` (C24).
- **The plane's push, catch-up and first read**: `#touchedQueries`, `#changes`, `#whoReads`, `#sendMessages`, `doCatchUp` and `#readPage`, each finding a query's subtree through `nodesAtOrBelow` on today's tree. *Adapted:* a tree write takes the same post-commit step, an edge change patches the queries it moves (DI12), and a catch-up and a first read find a subtree through the tree as it stood at their moments (DI14). `#changes` takes the version before a write as the row closed at its moment that did not open there (C29). Any caller with passage into the host may read an `_OrgNode` resource (DI18).
- **`Resources.#recheckGrant`**, which tells a subscriber a grant shut out. *Carried over*, and an edge change runs the same check (DI13).
- **The client's `#askAgain`**, which subscribes again to a denied query when the tab's tree says its person now reads the query's node. *Adapted:* it runs when the tree query's patch lands, in the same step as the message's other patches (DI15).
- **The Galaxy's restore of the agent's grant**, which logs one ADR-016 record at `info` (nebula-galaxy-builds-its-tree.md's D14). *Carried over unchanged:* the node's snapshot now records the restore as well, and the log line still says how often a restore happens.
- **What teaches the tree and the query filter**: `access-control.md`, `api-reference.md`, `coding-your-ui.md` and `resources.md` in `website/docs/nebula/`, `platform/AGENTS.md`, and the `wire-a-view` and `define-the-cast` skills. They teach `store.lmz.orgTree` and `OrgTreeState`, a list that shows an accepted edge only when the page loads again, filters with bare keys, and a tree holding deleted nodes. *Adapted:* they teach the `_OrgNode` resources (DI22), an edge change reaching a list at once (DI12), filters that spell `'value.stage'` (DI20, C21), and a tree that holds no deleted node, so the tree example's "Deleted" branch reads the snapshots read when it is expanded (DI29), and its "Orphaned" branch stays (D12). § *Gating admin-only UI*'s `isAppAdmin` becomes `tierAt(view.value, client.claims, ROOT_NODE_ID) === 'admin'`, and the tree example builds each node's context menu from `tierAt` (DI22). `api-reference.md` § *`client.resources.read`* and § *`Snapshot` and `SnapshotMeta`*, and pattern 3 of `coding-your-ui.md` § *Loading and first paint*, teach the tombstone a read by id answers, and stay (DI27). What else reads the tree's channel or its shape is C25.

## Design intent

### What a node's resource is

- **DI1. Each node is one resource in `Snapshots`, of type `_OrgNode`, whose value holds its parents and its grants.** It sits at itself, so its `meta.nodeId` is its own id, and the tree's query holds every current node wherever it sits, one with no path to the root included (D12). `PLATFORM_RESOURCE_TYPES` declares it with the fields its value holds. One snapshot of `list-shopping`, as a reader receives it:

  ```ts
  { 
    resourceId: '7c1e9a4b-2f0d-4e8a-9b3c-5d6e7f809a1b',  // the node's id (DI2)
    value: {
      slug: 'shopping', 
      label: 'Shopping',
      parents: ['3d5f0a21-8c4e-4b7a-a1d2-6e9f0b3c7a58'],  // user-alice
      grants: { '9f2c41aa-0b7e-4c1d-8a2f-5e6d7c8b9a01': 'admin' }  // Bob
    },
    meta: { 
      nodeId: '7c1e9a4b-2f0d-4e8a-9b3c-5d6e7f809a1b',   // itself (D12)
      typeName: '_OrgNode',
      ontologyVersion: '4e7d1b…',    // the version acme.lists.home runs (DI4)
      validFrom: '2026-12-02T14:58:00.000Z',
      validTo: '9999-01-01T00:00:00.000Z', 
      deleted: false,
      recordedClaims: { 
        sub: '<alice>', 
        profileId: '<alice profile>', 
        aud: 'acme.lists.home',
        access: { authScope: 'acme.lists.home' } 
      } 
    } 
  }
  ```
  
  - **An edge is a member of its child's `parents`,** so a node has each parent once, by construction.
  - **A grant is an entry of its node's `grants`, keyed by `sub`,** so a person holds one tier at a node, by construction.
  - **So every tree call changes exactly one node:** the node it creates, renames, relabels, deletes or undeletes, the child whose parents an edge changes, or the node a grant sits at.
- **DI2. A node's resource id is its node id** (D1), a random UUID the caller mints, as any resource's id is. Node ids and resource ids then share one key, so `createNode` reads its id by key in the same synchronous step that writes, and an id a resource of another type holds answers `'differs'`, as a node renamed or moved does, and writes nothing. A member holding `write` at some node who creates a `List` whose resource id is the app's `LISTS_NODE_ID` before the next install meets the hook's `createNode(LISTS_NODE_ID, …)` answering `'differs'`. A `create` in a transaction refuses an id any resource in `Snapshots` holds, which then includes every node (DI1). Today nodes live in `Nodes`, which its check never reads.
- **DI3. A change closes the node's current snapshot and opens one, as a resource's write does.** Adding or removing an edge changes the child's `parents`, and setting or revoking a grant changes the node's `grants`. Deleting a node writes its tombstone, and undeleting it opens a snapshot after the gap, as for any resource (DI27, DI28).
- **DI4. Every snapshot of a node carries the ontology version its host runs when the node is written,** as every snapshot carries the version it was written at. That version covers `_OrgNode`'s declaration (DI23), and a host that has installed none yet stamps `''` (DI24). A tree write runs no validator (DI7), so the stamp records what the host ran and checks nothing. A node an app's hook creates during an install carries the version the Star ran before it, `''` at a first install, since the Star records the new version once the hook has run (C13).
- **DI5. The root is a node like any other, whose first snapshot is written once, the first time the plane builds a host's tree, and recorded as the host's own system principal.** Creating the tree is bookkeeping no one person asked for ([ADR-025](../../docs/adr/025-fine-grained-access-is-the-orgtree.md)), as `#ensureRoot`'s JSDoc says today. A later construction finds it and writes nothing.
  - **The plane writes it under `lmz.asSystemPrincipal`, once `Snapshots` has its table,** at its first build and again at the rebuild after a `.dev` wipe. That rebuild runs inside the resetter's request (C11), so without the system principal the root would record the resetter.

### What a delete writes

- **DI27. Every delete, of a node or of any resource, closes the current snapshot and writes a tombstone whose `validFrom` and `validTo` are both the delete's moment** (D4). The tombstone keeps the value it deleted and the claims of the call that deleted it (ADR-016), and `deleted` marks it. The `list-shopping` node, deleted by Alice and undeleted by Bob through `undeleteNode` (DI28):

  ```
  list-shopping 7c1e…  validFrom                  validTo
    v1                 2026-12-01T09:00:00.000Z   2026-12-02T14:58:00.000Z
    tombstone          2026-12-02T14:58:00.000Z   2026-12-02T14:58:00.000Z   // deleted, by Alice
    v2                 2026-12-05T10:12:00.000Z   9999-01-01T00:00:00.000Z   // undeleted, by Bob
  ```

  - **What was deleted has no current snapshot, none whose `validTo` is the end of time,** so no query, index or read as of a moment needs a condition to leave it out, and the `deleted = 0` in `currentRowsSql` and `liveValues` goes.
  - **A read by id answers the tombstone, as today** (D13). `read(id)`, a subscription to one resource and a store read such as `store.resources.Deal[id]` take the resource's latest snapshot by its primary key, which is the tombstone until an undelete. So a page can tell a deleted resource from one never created, show who deleted it, and offer an undelete that names the tombstone's version. `meta.deleted` stays on `SnapshotMeta` for these reads, though a filter may not name it (D5). `buildOrgTreeView` skips a snapshot marked deleted, so a deleted node a page subscribed to by id stays out of its view (DI28). A page learns a deleted resource's id only by having held it before the delete, since no query of current resources returns it. Listing what is deleted is the snapshots read (DI29).
  - **The tombstone covers no instant,** so a read as of a moment, `validFrom <= t AND validTo > t` (C12), never finds it, and the resource is absent from the delete's moment until an undelete. Ending it 1 ms later would make it the resource for that millisecond, and would end it on a moment no transaction minted (C31).
  - **A push and a catch-up find it by its moment,** through `idx_Snapshots_written`, and send `null` to every query holding the resource. To build a patch, a push reads the version a write replaced, which today is the row whose `validTo` is the write's moment. At a delete, more than one row ends at that moment: `list-shopping`'s v1 above, which opened on 12-01, and the tombstone, which opened at the delete itself. The version before the delete is the one that did not open there, v1 (C29).
  - **An undelete opens a snapshot at its own moment, after the gap,** and the gap is the time the resource was deleted. `#writeSnapshot` leaves the tombstone closed as it is. A version's successor is the next `validFrom` after it, which `#successorOf` reads in place of joining `validTo` to `validFrom` (C29), so a tombstone is never its own successor and the snapshot across a gap is found.
  - **A write naming a tombstone's version is refused as deleted,** and so is a `put` or `move` on a deleted resource, where today both keep the resource deleted (C30). The refusal is a `TransactionError` of its own, `{ type: 'deleted'; tombstone }`, decided after the permission check, since a `conflict` would invite the client's retry. The client surfaces it as a refusal and does not retry. A delete never cascades: deleting a node writes that node's tombstone alone (DI28), so its children are orphaned, not deleted, and each can be reparented with one call.
- **DI28. A deleted node leaves the tree until it is undeleted.** `deleteNode` writes the node's tombstone and `undeleteNode` the snapshot after its gap, with their names and arguments as today (DI16).
  - **While deleted, the node is absent from the host's view and from the tree's query.** A page reads the deleted nodes through the snapshots read, when someone opens the tree's "Deleted" branch (DI29). Its grants stop applying. A resource at it is refused as one at a node the tree does not hold, whether read by id or queried, until the node is undeleted (C3). The host's view and a page's `buildOrgTreeView` leave out each edge to a node they do not hold, so a child with a deleted parent and a live one sits under the live one alone, and a rename checks its slug there. A child whose parents were all deleted is cut off from the root. That child stays in every tab's tree, where a page shows it as orphaned so someone can reparent it (D12).
  - **A deleted node is one the tree does not hold for a dominion holder too.** `requirePermission` looks the node up before it reads dominion, so a write there throws `NodeNotFoundError` for an admin as for anyone, and `evaluatePermissions` denies a node the view does not hold whatever verdict it is handed, where today it admits a dominion holder anywhere. An admin's open query at a deleted node is sent `deniedNodes` at the delete and asks again at the undelete (DI13).
  - **The Galaxy brings its own nodes back.** A collaborator holds `write` at `messages` and could delete it, after which every post, source read and landing would throw, the owner's included. `#buildTree` undeletes `chat`, `messages` and `rounds` under `lmz.asSystemPrincipal` at each start and before a post, beside the grant it already restores, and each restore is one snapshot recorded as `system:<galaxy>`. `deleteNode` still asks `write`.
  - **An undelete brings all of it back with no other write.** The resources at the node were never touched, each child still names the node in its `parents`, and the grants come back from the tombstone's value.
  - **`undeleteNode` reads the tree as it would stand with the node back** (D15). It asks for `write` there, through the grants its tombstone holds and what its parents pass down, or dominion over the host, so whoever could delete it can bring it back. It refuses, writing nothing, when that tree holds a loop through the node, or a slug shared by two children of one of its parents or by two of its own children, answering the cycle error `addEdge` throws or `SlugTakenError`. The person renames or moves what stands in the way and undeletes again. With root→A→B and B named `shopping`, deleting B, creating a sibling of it named `shopping` and undeleting B answers `SlugTakenError` and writes nothing. The checks that let a clash in cannot see a deleted node (C32).
  - **A tree call naming a deleted node answers `NodeNotFoundError`, as for a node the tree never held,** except where the call is about the delete itself or only cuts an edge to the node (D14). A page that wants to say a node is deleted reads it by id, which answers its tombstone (D13).
    - **`deleteNode` and `undeleteNode` find a deleted node by reading its id by key,** as `createNode` does (DI2). `deleteNode` then leaves it as it stands, and `undeleteNode` on a live node leaves that as it stands, as today. The root can be neither deleted nor undeleted, as today.
    - **A `createNode` naming a deleted node's id answers `'differs'`,** as it does today, and writes nothing.
    - **`removeEdge(B, C)` and `reparentNode(C, B, X)` accept a deleted B as the old parent, and write only C.** Each asks what it asks today, read through the tree as it would stand with B back, as `undeleteNode` reads it. So a page moves an orphan with the call that moves any node, and can cut it loose from B for good.

### Which version a host runs

- **DI23. An app's ontology version covers the platform's declarations beside the app's own types** (D9). The compile already folds `PLATFORM_RESOURCE_TYPES` into the row's validator, fields and indexes, and only the hash leaves them out today (C26).
  - **The Galaxy writes `src/_platform.d.ts` into the Workspace from the `PLATFORM_RESOURCE_TYPES` it was deployed with, before `#pendingOntology` hashes,** so a build hashes the declarations it compiles with. Today `#pendingOntology` hashes the Workspace before the job runs, so a file the box wrote would be hashed one build late. The constant moves out of `ontology-compile.ts` into a module the Worker may import, since `check-worker-graph.mjs` keeps the compile module out of the Worker's graph. `assertModelPath` refuses a write to the path, compared after normalising it, where today it refuses only a first segment starting with a dot. That refusal is a courtesy to the model. What holds the line is the Galaxy rewriting the file before each hash and `#land` hashing the row's `files` again, since code in the box can write `/workspace` directly.
  - **The compile takes the platform's text as an argument and reads it from the file,** and no longer unions its own copy of the constant, so a box image a deploy behind compiles what the Workspace holds. Only the Galaxy's writer, `gen-validator-seeds.ts` and `fake-build.ts` import the constant.
  - **The version is the tree id git would give a folder holding exactly the files the compile reads,** worked out by one function this build exports from `packages/resources/src/ontology-version.ts`, which today holds only types. It builds git's tree object by hand and hashes it with `crypto.subtle`, so it is async and adds no dependency. `#pendingOntology`, `#land` and `gen-validator-seeds.ts` call it. For `acme.lists`:

    ```ts
    // the files hashed: a name in the folder, and its text
    { 'ontology.d.ts':  'export interface Todo { title: string; done?: boolean }',
      '_platform.d.ts': 'export interface _OrgNode { slug: string; … }\nexport interface _InviteStatus { … }' }
    // → '5b1e9c…', git's tree id for that folder: acme.lists's version
    ```
  - **`OntologyVersionRow` carries those files as `files: Record<string, string>`, in place of `types`,** so `#land` hashes again exactly what the validator was compiled from, and a Worker Loader keyed by the version never serves a validator compiled from other declarations.
  - **An app moves onto new platform types at its next build,** which hashes to a new version, and keeps the ones it was built and tested against until then, since an app's code can depend on them. Each Star holds its own snapshots, so two Stars on different declarations share nothing.
  - **nebula-app-creates-its-nodes.md's Phase 3 extends the function and the row,** moving both files into `src/ontology/` beside the app's hook.
- **DI24. Every page that runs a client holds the version its build landed, and a host runs none until it installs one** (D16). Every build that lands on `.dev` carries an ontology row, and before the first one `.dev` serves a page that runs no client (C17). An app whose types file declares nothing still has a version, the hash of the platform's declarations and that file, kept until its next build like any other (DI23).
  - **A tenant Star installs nothing until a publish lands its app's version** (fast-follow's Item 4). No page reaches it before then, since `#serveBuiltApp` answers 404 on every Star host but `.dev`, and nebula-app-creates-its-nodes.md's hook creates its nodes at that first install.
  - **A snapshot written before its host has installed any version carries `''` as its version,** which is what the host ran. That is a root written before the host's first install, and each node the hook creates at a Star's first install (C13). The plane writes these in the platform's current shapes.
  - **`NoOntologyInstalledError` and `invite`'s fail-closed precondition stay,** and no built page reaches either: every such page holds a version, and a host with none installed is a tenant Star that no page reaches.
- **DI25. The Galaxy's chat version is the tree id, from the same function, over the platform's declarations, `CHAT_MESSAGE_TYPES` and the validator bundle its seed row commits,** generated with the row by `gen-validator-seeds.ts` in place of the hand-bumped `'chat-message-v7'` (C28). The label covers everything the row holds, so it moves whenever the row does, a parser-validator bump included, and `--check` reds a stale one. Over the declarations alone, a bump would leave its new bundle under the old label, where a warm isolate keyed `{galaxy}/chat/{version}` keeps serving the old one. The Galaxy's chat types, its Studio page and our code all change with a deploy, so its nodes `chat`, `messages` and `rounds` carry the version of the deploy that wrote them: the Galaxy's `onStart` installs its chat seed before `#buildTree` runs, where today it builds the tree first. Its root is written when the plane is built, before that install, and carries `''` (DI24).
- **DI26. ADR-024 gains the rule for changing a platform type: a host is always written a shape its version accepts, so a field is added as optional, and a removal, rename or retype waits for each host's migration** (D19). The ADR gains the paragraph below, written into it by the last phase that changes how versions work, and the ADR is then the rule's home. The bullets after it are this file's reasoning, and stay here.

  > **The platform's own types are part of every ontology version, and a host is always written a shape its version accepts.** `_OrgNode` and `_InviteStatus` are hashed with the app's types, so an app keeps the platform shapes it was built against until its next build. Our code, which changes at every deploy, adds a field to a platform type only as optional, which every older version's validator accepts. A removal, a rename or a retype waits for each host's migration: until a Star moves to a version without the old shape, the plane writes that Star the old shape. Renaming `_OrgNode.label` to `title`, a Star whose version declares `label` is written both, and its migration copies `label` into `title` and drops it.
 The plane's code stays in the Worker, so a fix to the tree's checks reaches every Star at its deploy, never at each app's next build.
  - **An added optional field needs nothing more.** Every older version's validator accepts it (C27), so the plane writes it into every host, and a page built before it ignores it.
  - **Removing, renaming or retyping a field is contracted in each Star by the migration that moves it to a version without the old shape.** Until then the plane writes the old shape into a Star whose installed row declares it.
  - **A rename of `_OrgNode.label` to `title` shows the order.** A Star on a version that declares `label` gets `label` and `title`, and one whose version declares `title` gets `title` alone. When `acme.lists.home` moves onto `title`, its migration copies `label` into `title` on each node snapshot and drops `label`.
  - **The Galaxy's own nodes migrate at the deploy that makes such a change.** Its chat version moves at every deploy (DI25), but `#buildTree`'s `createNode` answers `'existing'` for `chat`, `messages` and `rounds` and leaves them as they are, so their old shape stays until a migration moves it.
  - **The branch that writes an old shape goes once no Star runs a version that declares it,** and fast-follow's Item 27 says what must be true first.
  - **Until migrations exist after pre-alpha, the wipe resets every Star.** This file's own change to `_OrgNode` needs neither, since the older declaration, `{ platformReserved?: string }`, accepts the new value (C27).

### When it is written, and by whom

- **DI6. Every snapshot in `Snapshots` takes its moment from `Snapshots.#nextMoment()`, past `resources:latestMoment`,** so a host has one order of commits, its tree changes and its resource writes together. A tree call writes its one snapshot at one moment.
- **DI7. A tree write stays synchronous.** `OrgTree` checks against its view and writes in one synchronous step, as today, never through `Snapshots.transaction`, which awaits the app's validator between its checks and its commit (C7).
- **DI8. Each snapshot of a node records the full claims of the call that wrote it,** through `toRecordedClaims`, as a resource's snapshot does ([ADR-016](../../docs/adr/016-record-the-acting-principal.md)). Alice's offer is recorded as Alice's and Bob's edge as Bob's, and a node an app's hook creates as the Star's system principal. The first snapshot names who created the node, and who granted Bob `admin` is whoever wrote the snapshot where Bob's entry appears.
- **DI9. A tree call that would leave the node as it stands writes nothing, takes no moment and pushes nothing to any tab, and the call still answers as done.**  That covers `setPermission` at the tier the person already holds at the node, `renameNode` to the slug the node has, and `relabelNode` to its label. Today `setPermission` writes and sends the tree whatever it finds.
- **DI10. A Client's `transaction` refuses an op on a type whose name starts with `_`.** Without it Bob, holding `write` at `list-shopping`, could `put` the node's resource with `grants: { <bob>: 'admin' }`, since a `put` asks only for `write` at the resource's node, and so turn `write` into `admin` past every check `OrgTree` makes. Only the plane writes those types: `OrgTree` its nodes, and the invite its `_InviteStatus` resources through `doTransaction`, which the client door does not reach (C5). The refusal is new, and closes the same door on `_InviteStatus` (C5). Only a `create` names its type, so for a `put`, a `move` and a `delete` the door reads the stored type of the id the op names. Without that, a `delete` of a node's resource id would write its tombstone past `deleteNode`'s checks, the root's included.

### What a query can name, and what a reader receives

- **DI20. A query's filter names paths into the snapshot a reader holds, `value.` for a value's fields and `meta.` for its meta** (D5, D8). A page reads `entry.value.stage` and `entry.meta.validFrom`, and filters by `'value.stage'` and `'meta.validFrom'`. A query holds every current resource its filter matches, and a deleted resource is not current (DI27), so a list of live resources needs no condition: `{ 'value.stage': 'open' }`.
  - **A bare key is refused, naming the path it likely meant:** `{ stage: 'open' }` is answered with a message to write `'value.stage'`. Every key is a `value.` or `meta.` path or a `$` operator, so a field named `meta` is `'value.meta'` and nothing is reserved.
  - **`Filter`'s keys are typed as those paths** (D18): `` `value.${string}` ``, the `meta.` paths a filter may name, and the `$` operators. So a bare key or `'meta.deleted'` in an object literal fails the type check before any page runs: ours at `npm run type-check`, and generated code at the build box's type check, whose finding names its line and holds the build back.
  - **Studio's chat query is built by one function that takes the chat's id, `messagesOf(chatId)`, as `roundsOf(messageId)` builds a turn's rounds query** (D18). `App.vue`'s subscription and the Galaxy's copies call it, two of which find a tab by the query's hash through `subscriberAddresses` and `streamProgress`, so the query a tab subscribes with and the one the Galaxy looks it up by cannot differ (C21).
  - **The tree's query is `{}`** (DI28).
  - **A query covers resources, each at its current snapshot, so every `meta` field can be named but `validTo` and `deleted`:** `validFrom`, `nodeId`, `ontologyVersion` and `typeName`, which are columns, and any path under `recordedClaims`, such as `'meta.recordedClaims.sub'`, `'meta.recordedClaims.access.scopeAdmin'` or `'meta.recordedClaims.act.act.sub'` for a chain two deep (DI21). The compile knows the columns by name and passes a `recordedClaims` path through to that JSON column as written, each segment checked to be a plain name, since the path goes into the SQL's text. So a field the record gains later is filterable with no change here. Any other `meta.` path is refused by name. A filter naming either is refused with a message saying so, since neither tells a reader anything about a current snapshot (D5).
  - **A `meta` field follows the rule `compileQuery` applies to any field** (`query/where.ts`): a filter needs a condition an index can look up, or `allowScan`. An `@index` stays on a type's field, and `'value.stage'` resolves to it as `stage` does today. `{ 'meta.validFrom': { $gt: '2026-12-01T00:00:00.000Z' }, 'value.stage': 'open' }` is what changed since a moment. A filter naming `meta.recordedClaims.sub` or `meta.recordedClaims.profileId` is told that it answers who last changed a resource, never whose it is, and pointed at a node per person (`define-the-cast`), whether or not it compiles: by a `warn` in the page's console when it subscribes or queries, and in the refusal when it lacks `allowScan`. `{ 'value.stage': 'open', 'meta.recordedClaims.sub': me }` compiles, beside the index on `stage`, and loses a Deal from "my open deals" as soon as a colleague edits it.
  - **No index condition names `deleted`.** A tombstone is never current, so `validTo` at the end of time leaves it out of every partial index: `@index` indexes drop `deleted = 0` from their condition (C20), and `idx_Snapshots_node` stays as it is.
- **DI21. A snapshot carries the record of the claims it was written under whole, to every reader** (D6): `sub`, the `act` chain, `profileId`, `access` and `aud`, as the column stores them. `WireRecordedClaims` goes, and `meta.recordedClaims` is the stored record (C22).

### The host's view and a tab's tree

- **DI11. The host keeps its in-memory view, built from the current node snapshots, which a deleted node has none of (DI28), through a partial index over current node rows.** Every permission check reads it, and so does every query's subtree, on a first read, a push and a catch-up, where it is far cheaper than SQL (C15). A cold rebuild costs more than today's (C10). It reads through the partial index, since `idx_Snapshots_node` leads with a node's id, which a cold rebuild does not know, and without it the read falls back to `idx_Snapshots_written` and every past version. The partial index costs each tree write one more row written.
- **DI17. A tab holds the tree as one live query of `_OrgNode` at the root** (D2), which holds every current node wherever it sits, orphans included (D12), so the tree's first read is paged, a change is a patch, and a tab coming back catches up from its moment, as every list does. `createNebulaClient` opens it at connect, as it subscribes the tree today, and a headless client or a denied query opens it when it first needs the tree, as today. The tree's own channel goes, and with it the tree half of fast-follow's Item 14 (§ *Relationships*). A tab builds the view it walks from the query's results, and applies a patch to that view far faster than today's rebuild (C16).
- **DI18. Any caller with passage into the host may read an `_OrgNode` resource, with no grant asked for and no subtree applied,** however it reads it: a query, a subscribe or a `read` by id, or a catch-up. A resource of any other type needs `read` at its node, and a query of it holds only what sits beneath the node it names. A query of `_OrgNode` holds every current node, whatever node it names, and a node's write reaches every query of `_OrgNode` (D12). The tree is visible to everyone with passage into its host, a tenant reaching its Galaxy included ([ADR-008](../../docs/adr/008-full-org-tree-visibility.md)), and passage is already settled by the time a call reaches the host. So every member's tab can hold it, and a store read of `store.resources._OrgNode[id]` that subscribes the resource alone, before the query holds it, is answered too.
  - **The rule holds on every path a node's snapshot travels,** each of which tests a subtree or a grant today: `#touchedQueries`, `#changes`, `#whoReads`, `#recheckGrant` and `#fanOut` in `resources.ts`, and `Snapshots.read`, which reaches `#requireNodeExists` and would throw for a deleted node where D13 answers its tombstone. So a member with no grant keeps the tree's query across pushes, hears an orphan's relabel and a delete's `null`, and reads a deleted node's tombstone by id.
  - **It names the one type, never the `_` prefix.** An `_InviteStatus` row holds an invitee's email, and still asks `read` at its node on every path.
- **DI19. The tree's query names the page's ontology version, as every query does** ([ADR-024](../../docs/adr/024-two-versions-keep-an-app-in-step.md), D9). A stale page is answered `OntologyStaleError` and reloads with its lists. Every page that runs a client holds a version (DI24, C17). A client built with none, as a headless or harness client can be, opens no tree query and throws nothing at connect: it reads the tree through the wire's `orgTree.getState()` (DI22), and `tierAt`, `#askAgain` and `answerRunRequests` treat a tree not yet held as holding no node. On a host that has installed no version, the tree's query is answered as any query is there.
- **DI16. The tree's mutation methods, their arguments and their answers stay as they are,** apart from DI2's `'differs'` for an id another resource holds, and what DI28 says of a call naming a deleted node and of `undeleteNode`'s checks, so a page and nebula-app-creates-its-nodes.md's hook call the same ones: `createNode`, `addEdge`, `removeEdge`, `reparentNode`, `deleteNode`, `undeleteNode`, `renameNode`, `relabelNode`, `setPermission` and `revokePermission`.
- **DI22. Every caller reads the tree as the `_OrgNode` resources** (D7).
  - **A page reads them at `store.resources._OrgNode`, as it reads any list:** `store.resources._OrgNode[nodeId].value.grants` is a node's roster, and `Object.entries(store.resources._OrgNode).find(([, n]) => n.value.grants[me] === 'admin' && n.value.parents.includes(ROOT_NODE_ID))?.[0]` is Bob's own node.
  - **A page's types know `_OrgNode` and `_InviteStatus`.** `src/_platform.d.ts` exports its declarations, and the box's type check reads it into `LumenizeOntology` beside the app's types, so `StoreResources` types `store.resources._OrgNode[id].value.parents` as the page's version declares it, and a misspelt field is a finding (C33). Today `ontologyTypesDts` fills `LumenizeOntology` from the app's exported types alone, so `store.resources._OrgNode` is a type error in every app that declares a type.
  - **The server's `OrgTree.getState()` answers the same resources, keyed by node id, as a fresh copy,** the shape `store.resources._OrgNode` holds, so a page and nebula-app-creates-its-nodes.md's hook read one shape. It never hands back the objects the view decides with, since it is reachable past the `resources` gate, where a chained `.value.grants` write would otherwise change what every permission check reads, as its JSDoc says of today's copy.
  - **The store holds every type whose name starts with `_` read-only.** A write to `store.resources._OrgNode[id].value.label` throws in the page before anything is sent, naming `client.orgTree`, where today's write path would show it and then meet DI10's refusal.
  - **A page walks the tree with the exported walks, over a view it builds from the store** (D10): `const view = computed(() => buildOrgTreeView(store.resources._OrgNode))`, then `view.value.childrenByParent` for a node's children. The walks keep their signatures, `buildOrgTreeView` takes the `_OrgNode` resources, and the host builds its view the same way (DI11). `OrgTreeView` holds the `_OrgNode` record it was built from in place of `state`, beside `parentsByChild` and `childrenByParent`, and the walks read a node's slug and grants from its value.
  - **`tierAt(view.value, client.claims, nodeId)` answers the tier the page's person holds at a node, `'admin'`, `'write'`, `'read'` or `null`, computed in the tab with no call** (D17). It answers `'admin'` where `hasDominionOver(claims, claims.aud)` holds, since a page's host is its `aud` and `requirePermission` lets such an admin act with no grant, and otherwise the person's best grant through `getEffectivePermission`. It is exported beside the walks, and `resolvePermission` and `getEffectivePermission` stay grant-only, answering who holds which grant.
  - **A page builds a node's context menu from `tierAt`, and draws no "…" when the menu is empty.** The menu holds each action the tier allows, `write` to rename, relabel, add a child or delete, and `admin` to grant, invite or move the node, with "request write" at `read` and "request read" at `null`. A small A, W or R can tag the node's label. Moving a node also asks `write` at both parents, and the root cannot be deleted, both read from the same view. A page computes a node's tier as it renders, so nodes never expanded cost nothing, and a check costs about a microsecond in memory (C15). The host still checks every call, so after a demotion a menu can offer an action until the token's next refresh, and the call is refused.
  - **A page's `getState()` and `checkPermission`, from nebula-app-creates-its-nodes.md's D39, stay so code written for the hook runs on a page as well.** `getState()` answers with the store's own `_OrgNode` object once the tree query is ready, and `checkPermission`, async and grant-only as the server's is, serves that shared code, while a template uses `tierAt`.
  - **`requests.orgTree`'s read members stay on the wire,** since what they answer is visible to any caller with passage into the host (DI18).
  - **`store.lmz.orgTree`, `NebulaClient.onOrgTreeUpdate`, `OrgTreeState` and `OrgTreeNodeData` go,** since the host's view and a page's alike hold the resources themselves. `OrgTreeView` and the walks stay exported from `@lumenize/resources/client`.

- **DI29. A second read asks for snapshots, where `query` and `subscribeQuery` ask for resources, each at its current snapshot** (D20). `querySnapshots`, and `subscribeSnapshots` for its live form, is where a caller asks for what no current snapshot holds: deleted resources here, and a moment or a range of time once reading the past is built (§ *Beyond this task*).
  - **This build gives it one selector, the deleted resources of a type under a node:** `client.resources.subscribeSnapshots({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, deleted: true })` holds each `_OrgNode` whose latest snapshot is a tombstone, as that tombstone, with the value it deleted and who deleted it.
  - **It is a query's subscription with `deleted: true` in its descriptor,** so its hash, its row in `Subscriptions`, its drain at a version change or a wipe, its paging, its catch-up and its grant re-checks are a query's (DI13). Each request names the page's ontology version and is answered stale as a query is.
  - **A page holds it as it holds a query:** a handle with `resourceIds` and `ready`, whose tombstones sit in the store at `store.resources[type][id]`, where a read by id already puts one (DI27).
  - **A delete enters it and an undelete leaves it,** the mirror of a query's push, in the commit's one message (DI15). A tab that slept across a delete and its undelete catches up to a listing without the resource.
  - **"Under a node" is today's tree.** A deleted resource is listed where the node it was deleted from is beneath the query's node now, so one at a deleted node is listed again once that node is undeleted, and an edge removed above it takes it out.
  - **It asks what a query asks:** `read` at the node for any other type, where a deleted resource sits at the node it was deleted from, and passage alone for `_OrgNode`, which it lists wherever the node sat (DI18).
  - **A page opens it when someone expands the tree's "Deleted" branch and drops it when they collapse it,** so no page pays for deleted nodes until someone looks. "Deleted" and "Orphaned" are virtual branches, as `coding-your-ui.md`'s tree example draws them today, and "Deleted" starts closed. A deleted node's context menu offers undelete (DI22, DI28).
  - **A resource filter still names `meta.validFrom`,** a fact about the current snapshot, and still refuses `meta.validTo` and `meta.deleted` (DI20): those belong to this read.

### What a reader hears of a change

- **DI12. A tree write takes the step a transaction takes after it commits, `#touchedQueries` and `#changes` building each query's patch and `#sendMessages` sending each tab one message, and an edge change also patches every live query whose subtree it changes.**
  - **A node's new snapshot reaches whatever subscribes to it,** the tree's query among them, as any resource's write does. The tree's query reads no subtree, so an edge change never moves a result of it (D12).
  - **An edge change moves results without writing them.** In the commit's message, each result at a node that came under a query's node enters whole, and each at a node that left leaves as `null`, the push [nebula-query-upgrade.md](nebula-query-upgrade.md)'s DI14 defines. Bob's todos from `list-shopping` enter his query at `user-bob` this way.
  - **An edge that leaves a query's subtree as it was patches nothing,** as a second path to a node already beneath the query's node does.
  - **A message past 256 KiB carries only moments, and the tab catches up in pages,** as the query upgrade has it for any commit. A subtree holding a long list therefore reaches a tab a page at a time, which answers what the query upgrade's D19 found missing from a patch built at the change.
  - **A grant changes who reads, never what a result holds,** since a subscriber reads a whole result or none of it. A node renamed or relabelled moves no result. A node deleted or undeleted moves results as an edge does: what sits at it, and beneath it only through it, leaves or enters each query whose subtree it changes (C6, DI28).
- **DI13. An edge change, or a node's delete or undelete, re-checks at once the live queries at or below the node it changed, with the check a grant change runs (`#whoReads`).** A grant inherited through the edge is what the change gives or takes away there, while those queries' results stay as they were. Bob's tab holding a query at `list-shopping`, which he read only through an edge Alice then removes, is sent `deniedNodes` at the removal, where today it is told at the query's next push. A grant on a deleted node stops applying with it (DI28).
- **DI14. A catch-up reads through the tree as it stood at the moments it bridges, and a first read through the tree as it stood when the read began.**
  - **The tree as of a moment is today's tree with each node written since then put back as it was at that moment,** each read by key (C12), as the query upgrade's DI23 reads a resource's past version.
  - **A catch-up** compares each query's subtree at the client's moment with its subtree at the last moment the catch-up's page covers, and patches what sits at the nodes in one and not the other, beside what was written. Bob's tab asleep since 14:30 gets the shopping list's todos this way.
  - **A first read** keeps the moment it began in its cursor, and each of its pages reads the subtree as it stood then. An edge changed while it pages reaches the tab once, at the edge change's own push.
  - **With no node written since the moment,** both read today's tree, as now, and that is nearly every catch-up.
  - **A past tree decides what entered and left, and never what a caller may be sent.** The moment comes from the client, in a catch-up's request or a first read's cursor, so a result is sent only where its node is beneath the query's node in today's tree as well. A member granted `read` at X after Y moved out from under it, naming a moment when Y sat there, is sent nothing at Y.
- **DI15. A tree change reaches a tab in one message with the patches it causes, and the tab applies it as one step.** The tree query's patch and each list's patch ride the commit's message, so Bob's tab never shows the shopping list among his nodes with its todos missing, or the reverse (C8). `#askAgain` runs on the tree as that step leaves it.

### Claims the design rests on

- **C1. Only `Snapshots.transaction` mints a moment today.** `#nextMoment()` has one caller, its commit step, and `ensureResource` and the invite's status rows reach it through that same transaction.
- **C2. `idx_Snapshots_written`, on `Snapshots(typeName, validFrom)`, already finds the nodes' snapshots written since a moment** through `WRITTEN_SINCE`, so a catch-up needs no new index. The research proposed a partial index on `validFrom` for the tree before the query upgrade built this one.
- **C3. `Snapshots.nodeId`'s foreign key says only that a node was once created,** since no node's row is ever removed. Every write already reaches `OrgTree.#requireNodeExists` through `requirePermission`, which refuses a node the tree never held. The research adds that this check also refuses a deleted node. Today it does not: it reads `nodes.has`, deleted nodes included, so a resource can be written at a deleted node. Once a deleted node leaves the view (DI28), the same check refuses it.
- **C5. A Client's `transaction` reaches `doTransaction` through `#transaction`, and the plane's own writes reach the store another way:** the invite's status rows by calling `doTransaction`, and the agent's reply and a landing's `ServedBuild` through `ensureResource`. A refusal at the client door leaves them alone. Nothing at the door refuses a `_`-prefixed type today: `_OrgNode`'s declared type accepts `{}`, so a Client can create one, and can create or put an `_InviteStatus` row.
- **C6. Today `nodesAtOrBelow` counts a deleted node**, as its JSDoc says a query reads through one as a grant reaches through one, so deleting or undeleting a node moves no result. A deleted node leaves the view (DI28), so both move results as an edge change does (DI12).
- **C7. Through `transaction()`, two admins' moves could form a loop** (the research's § *Option B with the tree's rows as resources*). With A and B under the root, one moves A under B while another moves B under A. Each passes the cycle check before the validator's `await`, both commit, and A and B loop, cut off from the root. The moves write different nodes, so neither names a version the other changed.
- **C8. The plane sends a tab one message for each commit, and the tab applies it as one step** (`#sendMessages`; the query upgrade's DI15 and DI19), so a tree write's message carries the tree query's patch beside the lists' patches with no new mechanism.
- **C10. Rebuilding the host's view from one resource per node costs about 1.6 times today's cold and 2 times warm.** Measured deployed at 10,000 nodes with 10,000 changes of history, through the partial index over current node rows: 72 ms of CPU cold against 46 ms, and 77 ms warm against 40 ms. Through `idx_Snapshots_written`, which the read falls back to without the partial index and which holds every version, it costs 168 ms warm. A resource per node, edge and grant costs about three times today's cold and three and a half times warm (experiments/org-tree-server-view).
- **C11. Mesh can build a host's system principal wherever the plane builds its tree.** The plane builds its parts inside the host's `onStart`, and the Galaxy's `onStart` already runs `#buildTree` under `lmz.asSystemPrincipal` at every start. `#wipe` rebuilds them inside the resetter's request, calling `#build()`, which constructs `OrgTree`, and so runs `#ensureRoot`, before `Snapshots` creates its table.
- **C12. A past version of a node is one read by key,** the statement `doCatchUp` already runs for a resource's version at a moment: `WHERE resourceId = ? AND validFrom <= ? AND validTo > ?`.
- **C13. nebula-app-creates-its-nodes.md's hook creates nodes before the Star records the version it installs,** so those nodes carry the version the Star ran before. A host with no ontology installed serves tree calls today, and a tenant Star's first install relies on it, so the nodes that install creates carry `''` (DI24).
- **C14. A tree change writes more rows than today:** 4 for a create and 5 for any other change, against 1 to 3 today, with the partial index of DI11 counted (experiments/org-tree-server-view). Tree changes are rare beside the writes to the resources under them.
- **C15. On the reads every op makes, the view is far cheaper than SQL.** A permission check costs 1 µs in memory and 0.15 ms walking up nodes by key, about 150 times as much. With parents held in a node's value, no index can find a node's children, so a query's subtree has no SQL walk at all. The nearest measured, a recursive walk over a row-per-edge table, took 109 ms for the root's subtree at 10,000 nodes, against 1.4 ms in memory (experiments/org-tree-server-view).
- **C16. A tab pays less for the tree on every change and more on its first read.** At 10,000 nodes a change is 350 to 650 bytes against today's 2.16 MB, applied in about 10 µs against a 19 ms rebuild. The first read is 5.1 MB against 2.16 MB raw, 1.06 MB against 758 KB deflated, most of the difference being the `meta` every snapshot carries (experiments/org-tree-client-shape), and 6.0 MB once each snapshot carries its whole recorded claims (DI21, C23).
- **C17. Every page that runs a client holds a version.** The Galaxy's serve injects the version of `.dev`'s last landed row into the shell, `container/app/src/nebula.ts` hands it to `createNebulaClient`, and Studio's page passes `CHAT_MESSAGE_ONTOLOGY_VERSION`. Every landed build carries a row:
  - the Galaxy's first-run seed writes `src/ontology.d.ts` with a starter `Item` interface (`scaffold-seed.ts`);
  - no tool in `CODEGEN_TOOLS` deletes a file, so the model can empty that file but never remove it;
  - `#readOntology` hashes the file at every build, and `decideLanding` refuses to land a build whose ontology compile failed.

  Before the first build `.dev` serves the page that says nothing is built yet, which runs no client. Unchecked: that the compile accepts a types file declaring nothing, which an app with no data of its own has once the model empties `Item`. The serve's comment that an app with no resources never compiles one is therefore stale. A harness client defaults to `CHAT_MESSAGE_ONTOLOGY_VERSION` (`harness/lib/harness.ts`), which no app's Star runs.
- **C18. The ontology compile accepts `_OrgNode`'s value**, a relationship array of `_OrgNode` and a record of tiers keyed by `sub`, and a query of the type with an empty filter. Unchecked.
- **C20. A tombstone enters no partial index, so a delete writes one index entry fewer than today, and dropping `deleted = 0` adds none.** Every `@index` index and `idx_Snapshots_node` is partial on `validTo` at the end of time, and each `@index` index on `deleted = 0` too, since `compileIndex` builds its condition from `currentRowsSql`. Today's delete opens a current snapshot, which `idx_Snapshots_node` holds and the `@index` indexes skip. A tombstone's `validTo` is a moment, so every partial index skips it, and closing a row adds no entry anywhere (the cost rule measured in `experiments/asof-index-cost/RESULTS.md`).
- **C21. The filters this build respells are what the type check finds, and what `grep -rnE '\bfilter(:| ?[,}])' --exclude-dir=.artifacts --exclude-dir=node_modules` finds read by eye,** over `apps/nebula/src`, `apps/nebula-studio-ui/src`, `packages/resources/src`, `website/docs/nebula`, `apps/nebula/platform`, `apps/nebula/container/app` and `apps/nebula/harness`, the docs' embed aside. Once `Filter`'s keys are typed (DI20), the type check finds each object literal typed as a filter. The grep finds the rest:
  - a filter typed by its own declaration, as `roundsOf`'s return type `filter: { message: string }` is, which tsc 5.9 lets through;
  - `App.vue`'s chat subscription, passed through a parameter typed `unknown`;
  - a filter passed by name, which the grep shows as `filter,` or `filter }`;
  - the bare keys in `query-hash.ts`'s and `client-resources.ts`'s JSDoc.

  A grep for the calls that compile a filter misses the Galaxy's copies of Studio's chat query, since `subscriberAddresses` and `streamProgress` find subscribers by `canonicalQueryHash`, and a stale key there finds none and raises nothing. The build spells each value key `value.<field>` in every one.
- **C22. A stored record holds `sub`, `act`, `profileId`, `access` and `aud`, and nothing else** (`toRecordedClaims` in `packages/mesh/src/auth/access-claims.ts`): no token and no expiry, so nothing a reader could use to act rides the wire with it.
- **C23. For serving the tree to a tab, the host's view makes only the first read cheaper.** The experiment put each node at itself, as DI1 does, and read through the partial index over current node rows, the arm below, which holds every current node without naming a subtree (D12). Measured deployed at 10,000 nodes, one send to one tab: the first read costs 185 to 194 ms of CPU as a query read from SQL, 80 ms as the same snapshots built from the view, and 44 ms as today's whole `OrgTreeState` from memory. Every change after that costs 0.09 ms as a query's patch against today's 39 ms, paid again for each subscribing tab. At 1,000 nodes the first read is 16 to 18.5 ms against 3.2 (experiments/org-tree-server-view § *Serving the tree to a tab*).
- **C24. `answerRunRequests` waits up to `TREE_WAIT_MS`, 5 s, for `store.lmz.orgTree.value` before it runs a turn's code,** reading it through a cast. Removing that path still compiles, and every run would then wait the 5 s and run with no tree, which `cast-from-a-tab` and `persona-tabs` would meet.
- **C25. What reads the tree's channel or its shape is what `grep -rlnE 'store\.lmz\.orgTree|OrgTreeState|OrgTreeNodeData|onOrgTreeUpdate|handleOrgTreeUpdate|getState\(\)' --exclude-dir=.artifacts --exclude-dir=node_modules` finds over `apps`, `packages` and `website/docs/nebula`,** scenarios and tests among them, each read by eye since `getState()` names other methods too. Each moves to the `_OrgNode` resources.
- **C26. The compiled row already freezes the platform's declarations, and the version leaves them out.** `compileOntologyVersion`, run in the build box, folds `PLATFORM_RESOURCE_TYPES` into the validator, `fields`, `relationships` and `indexes` it returns. The version is `git.hashBlob` of the app's text alone (`Galaxy.#readOntology`), and `#land` checks a row by hashing its `types`, which hold the app's text alone. So one app's types built under two sets of declarations share a version and differ in validator, which `ontology-compile.ts`'s JSDoc warns a warm Worker Loader then serves.
- **C27. The generated validator accepts a property its type does not declare.** `generateParseModule` synthesizes `typia.createValidate<T>()` for each type, and typia's `validateEquals` is the form that refuses one. So a field a platform type gains passes every older version's validator (DI26). Tightening the validator to refuse undeclared properties would make every platform change a breaking one, and no test would say so.
- **C28. `CHAT_MESSAGE_ONTOLOGY_VERSION` is bumped by hand.** `gen-validator-seeds.ts`'s header says a changed chat seed row needs the bump, and that nothing catches a stale label as `--check` catches a stale literal. The chat seed row is compiled by `compileOntologyVersion`, so it holds the platform's declarations too.
- **C29. Today's code finds a version's neighbours through its `validTo`, in places a tombstone covering no instant would break.**
  - `#successorOf` joins the version's `validTo` to the next one's `validFrom`, so a row whose `validFrom` and `validTo` are equal would be found as its own successor, and a snapshot across a gap would never be found. A repeat of a committed transaction is recognized through it.
  - `#writeSnapshot` closes whatever `#getCurrentSnapshot` returns before it opens a snapshot, so an undelete would close the tombstone again at the undelete's moment and the gap would vanish.
  - `#changes` reads a resource's rows at a moment as `validFrom = ? OR validTo = ?` and takes the first whose `validTo` is that moment as the version before. A tombstone matches both arms, so the version before a delete would be found only because rows arrive in primary-key order, which no `ORDER BY` asks for. `#touchedQueries` reads the same rows for their nodes, which either order serves.
  - `#getCurrentSnapshot`, `currentRecord` and `currentTypeName` take the latest row, `ORDER BY validFrom DESC LIMIT 1` on the primary key, and never read `validTo`, so each finds a tombstone as it finds any latest row, at the same cost.
- **C30. Today a delete opens a current snapshot carrying `deleted` and the value it deleted, a `put` or `move` on a deleted resource keeps it deleted, and no op undeletes a resource** (`#writeSnapshot`'s `switch`).
- **C31. `#nextMoment()` mints the later of now and the latest moment plus 1 ms,** so a tombstone ending 1 ms after its delete would end on a moment no transaction minted, which the next transaction may then take.
- **C32. The slug and cycle checks read only the view, and `undeleteNode` runs neither today,** so once a deleted node leaves the view (DI28), a clash with it can come in while it is deleted. `checkSlugUniqueness` reads a parent's children from the view, and `detectCycle` walks up from the new parent through the view's parents. With root→A→B→C, deleting B and then calling `addEdge(C, A)` passes, since the walk up from C stops where B was, and undeleting B would bring back A→B→C→A. With P holding C1 named `a` and C2 named `b`, deleting P and renaming C2 to `a` passes, since C2 sits under no parent the view holds, and undeleting P would give it two children named `a`. A sibling taking B's slug under B's parent is DI28's example.
- **C34. Unmeasured: what it costs to find the resources of a type whose latest snapshot is a tombstone.** No index names `deleted`, and `idx_Snapshots_written` holds every version of the type, so the listing may need a partial index over tombstones, at one more row written per delete.
- **C33. A page's types hold only the app's own types today.** `StoreResources` maps `keyof LumenizeOntology` (`frontend/types.ts`), and the box's `ontologyTypesDts` (`container/compiler/sfc-check.ts`) fills `LumenizeOntology` from the app ontology's `export interface` and `export type` names. `PLATFORM_RESOURCE_TYPES` are unexported `interface _OrgNode …` strings, so `store.resources._OrgNode` is a type error in an app that declares a type, and the finding holds the build back. Once DI22 lands, a page reading `store.resources._OrgNode[id].value.parents` type-checks, and a misspelt field is a finding.

## Constraints

- **[ADR-004](../../docs/adr/004-snodgrass-temporal-resources.md)**: a node is a snapshot sequence like a resource, with no destructive write, and a current read finds the current snapshot on purpose (DI11). A delete closes a resource's last version and writes a tombstone covering no instant, so a deleted resource has no current snapshot, and an undelete opens one after the gap (DI27). The ADR's text speaks of resources, and gains the tree with the code. Its Decision's sentence that the intervals tile time with exactly one current snapshot per resource changes with the code, since a deleted resource has none until an undelete. Its Consequences' rule that a read of one resource takes its latest `validFrom` stands, and that read answers the tombstone (DI27).
- **[ADR-005](../../docs/adr/005-optimistic-concurrency.md)**: a tree write takes one moment, which only the server mints (DI6). A tree call names no version it read and is not recognized as a repeat, since each method is idempotent by its own rule, as today, and a call that changes nothing writes nothing (DI9).
- **[ADR-006](../../docs/adr/006-resources-reference-by-id.md)**: a node names its parents by id, and `_InviteStatus.node` names a node by its resource id.
- **[ADR-008](../../docs/adr/008-full-org-tree-visibility.md)**: the tree stays visible to everyone with passage into its host, however a node is read (DI18). This file shows no person the tree's history.
- **[ADR-010](../../docs/adr/010-random-opaque-keys.md)**: a node's id is a random UUID its caller mints (DI2).
- **[ADR-011](../../docs/adr/011-iso-timestamps.md)**: a node's moments are ISO strings, as every moment is.
- **[ADR-016](../../docs/adr/016-record-the-acting-principal.md)**: every snapshot of a node records the full claims through `toRecordedClaims` (DI8), and a delete's record is its tombstone's (DI27). The ADR counts a data-plane grant as authority, and these snapshots are the first durable record of one. Its Corollary says `WireRecordedClaims` keeps the stored `access` and `aud` inside the column; that sentence changes with the code, since every reader now sees the record whole (DI21). The ADR is `Proposed` and is amended from what work on it finds.
- **[ADR-024](../../docs/adr/024-two-versions-keep-an-app-in-step.md)**: the tree's query runs only at the version its page was built against (DI19), and that version covers the platform's declarations (DI23). It stays a digest compared by equality, and an app whose types declare nothing has one too (DI24). The ADR never mentions the platform's types today. With the code, its definition of the version covers their declarations (DI23), and it gains DI26's rule for changing one. It measures 11.5 KB against its 13 KB budget, so the rule fits as a paragraph. nebula-app-creates-its-nodes.md amends the same definition, to the hash of `src/ontology/`.
- **[ADR-025](../../docs/adr/025-fine-grained-access-is-the-orgtree.md)**: the orgTree stays the one fine-grained control and `OrgTree.requirePermission` the one check. Its view is a copy of the nodes that every write in the same Durable Object rebuilds, which is the convergence ADR-010's replication rule asks of a copy. The root's record names the host's system principal, doing the bookkeeping the ADR describes.
- **[`docs/vision/auth.md`](../../docs/vision/auth.md) § *Attribution*** (accepted): a tree change's record is its node's snapshot, so the durable record it asks of an authority change exists for the tree, and its *Today's code differs* note narrows to what is still only a log line. Its sentence that records show each person only what their scope and admin status entitle them to see changes with D6, to each record riding whole to whoever may read what it sits on. `_ai-security.md` (rough draft) says the durable record is absent, and catches up the same way.
- **`tasks/backlog.md`**: its rows on a queryable ADR-016 trail, on client-side DAG display patterns, and on the cross-DO data-consistency sweep describe the tree's tables and `OrgTreeState`, and change with the code. Its *Typed relationships* row builds on an edge set, where a node's `parents` is now an array of ids that carries no type, so a typed relationship would make `parents` a map of parent to type. Its *Bulk demo-data load* row assumes an empty Star, where every Star now holds its root's first snapshot (DI5), so a loaded timeline either begins after its nodes' first snapshots or loads their history with it. Its check of "continuous `validTo` chains" becomes: each snapshot's `validTo` is the next one's `validFrom`, except a tombstone's, which equals its own `validFrom` and may be followed by a gap (DI27).
- **`durable-objects.md`** § *Initialization*: until the wipe, `Snapshots` changes in place with no migration, and the tree's tables stop being created.
- **`security.md`**: the `lmz.asSystemPrincipal` bullet's grep proof gains the root's write (DI5), and § *Permission checks before resource mutation* gains the client door's refusal (DI10).
- **`mesh.md`** § *Nebula reaches its resources the way an app does*: the tree's methods stay operations a page calls (DI16). § *Object-capability access: gate once, then chain*: `requests.orgTree` hands `OrgTree` itself to the wire, so whatever this build gives it to write snapshots and take moments stays `#`-private, and each of its public members stays a call a page may make, its reads included (D10).
- **`live.md`**: a `/live` scenario is written first. Bob accepts Alice's offer and his open query gains the list with no reload, in the same message that brings his tab's tree the new edge. A second tab asleep across the edge catches up and gains it, and Alice removing her own edge takes the list out of her open query while Bob's keeps it. Each limb has a mutation check (`live-scenarios.md`). A harness client on an app's Star names that Star's version, since its default names the chat's (C17). The registry sweep runs, since every scenario C25 finds changes with this build. The query upgrade's `it.skip` un-skips in the vitest lane.
- **`studio-guidance.md`**: the docs and the guidance that teach the tree change with the code, and the platform embed is regenerated.

## Beyond this task

- **Reading the past is a time-series query that reads each tick through today's tree, or in a second mode through the tree as it stood at that tick,** as [on-hold/nebula-resource-history-r2.md](../on-hold/nebula-resource-history-r2.md) § *Reading the past: queries and time series* sets out. The tree as of a moment, which DI14 builds for a catch-up, is what the second mode reads.
- **A history of the tree a person can read:** who granted what and when, and undoing a change by writing an earlier snapshot back (ADR-004's undo). A past grant was visible to every member while it held, so ADR-008's reasoning reaches its history. `tasks/backlog.md`'s row on a queryable ADR-016 trail would read the same records, whole, since every reader sees them (DI21).
- **An undelete of a resource opens a snapshot after its tombstone's gap,** as `undeleteNode` does for a node (DI27, DI28). No op does it yet, and Larry expects one. Its write names the tombstone's version, and its check asks for `write` at the resource's node.
- **A trash view for any type** is a page over the snapshots read's deleted listing, which this file builds (DI29). An undelete op for a resource other than a node is the bullet above.
- **A tree control a user-developer can drop into a page,** like blueprint's, with settings for how it shows orphaned and deleted nodes (Larry, 2026-11-28). Each node carries the context menu DI22 builds from `tierAt` and a small A, W or R on its label, and the control computes a node's tier only once it is expanded into view (Larry, 2026-11-29). When someone deletes a node that resources sit at, the page decides whether to delete them too or move them first. Whoever goes around the page is reversed by an undelete, which brings the resources back with the node (DI28).
- ⚠️ Design consideration: **chat becomes a capability any app can add, its backend and its page component together** (Larry, 2026-11-29). Both halves build a chat's query with `messagesOf(chatId)`, so the component's subscription and the backend's lookups cannot hash different queries. Whether its lookups find subscribers by the chat's id instead of a query's hash is that work's to decide. No task file or backlog row holds it yet.
- **A client-side cache of resources in `localStorage`, a query that names the fields it returns, and a snapshot's `meta` on the wire leaving out what a list already knows** are rows in `tasks/backlog.md` § *Other Nebula backlog* (Larry, 2026-11-27, for later).
- ⚠️ Design consideration: **a retention rule for node resources has to keep who authorized what is still in force,** each node's first snapshot and the snapshot that introduced each live grant and parent, or keep node resources whole. [on-hold/nebula-resource-history-r2.md](../on-hold/nebula-resource-history-r2.md) § *Reading the past: queries and time series* holds it, where whoever truncates history reads.
- **A cold host could answer a permission check before it builds its view,** walking nodes by key for 0.15 ms rather than rebuilding (the research's § *Adjacent DAG optimization: lazy access-control reads*). A query's subtree still needs the view.
- **The client could hand a page the view it patches for itself,** so a page that walks the tree stops rebuilding its own at each change, about 19 ms at 10,000 nodes (C16, D10). It waits until a page's rebuild is noticed.
- **The host could answer the tree query's first read from its view,** at about half the CPU of a read from SQL (C23). No client would see the difference, so it waits until a first read's cost is noticed.
- ⚠️ Design consideration: **a node holding many grants stores its whole grant map again at each change.** The root of a Star with 1,000 grants writes about 60 KB of storage per grant change, where a patch on the wire stays one entry. Rows are billed per row, so what grows is storage, which history's retention bounds.

## Open questions

None open. Q6 became D20.

## Decisions

Started at the Pass 1 gate, holding only what Larry has settled.

| Decision | Rejected alternatives |
|---|---|
| **D1. Each node is one resource, whose value folds in its parents and its grants, and its resource id is its node id** (Larry, 2026-11-27; was Q1, which asked how a row per edge and per grant would be keyed). Larry asked why a tree row's id should differ from any other row's. With edges and grants inside their node's value there are no edge or grant resources to key, and a node's id is a random UUID its caller mints, like any resource's. Measured against a resource per node, edge and grant: half the first read, about two thirds of a tab's build time, half the host's cold rebuild, and fewer rows written for a create and a reparent (C10, C14, C16) | A resource per node, edge and grant, keyed by a reserved prefix such as `_edge:<parent>:<child>`: it guarded against a member taking a tree row's id first, which `createNode`'s read by key answers as `'differs'` (DI2), and needed a client-door refusal of ids of its own. The same resources with random ids: one edge per pair kept by the synchronous check, about twice the first read and the cold rebuild, and pushes as large or larger for every change but a revoke and a tier change |
| **D2. A tab holds the tree as one live query of `_OrgNode` at the root, and the tree's channel goes** (Larry, 2026-11-27). A change rides the commit's message with the patches it causes, and paging, catch-up and reconnect come with the query (C16) | Keeping the channel with the whole tree at each change: the whole tree and a full rebuild per change, applied apart from the lists. Patching the channel by `diff`, as fast-follow's Item 14 planned: smaller pushes, but a mechanism of its own beside the query's, with an order column to keep a Map's patches small |
| **D3. The host keeps its in-memory view of the tree** (Larry, 2026-11-27). Every permission check and every query's subtree reads it, so it serves every op, where the tree's changes are rare. A costlier cold rebuild is what the new storage costs (C10, C15) | Asking SQL on every op: about 150 times the cost of a permission check, and with parents in a node's value, no index finds a node's children |
| **D4. A delete, of a node or of any resource, closes the current snapshot and writes a tombstone whose `validFrom` and `validTo` are both the delete's moment, and an undelete opens a snapshot after the gap** (Larry, 2026-11-27, revised 2026-11-28). Larry: this is the way we deal with deletes always, from a system he built before. What was deleted is not current, so no query or index has to skip it (DI27). A deleted node goes dark and loses nothing, since an undelete brings back its grants, its edges and the resources at it (DI28). A tombstone covering no time needs no moment of its own | A tombstone ending 1 ms after its delete: the resource is the tombstone for that millisecond, so every read as of a moment needs a `deleted` check, and its end is a moment no transaction minted (C31); Larry hit both before. A delete that opens a current snapshot with `meta.deleted` set, as today and as this decision first had it: every query and index carries `deleted = 0`, or holds deleted resources unless it excludes them. A deleted node kept current with its mark in its value, its grants in force: every delete but a node's would be a tombstone |
| **D5. A query holds the current resources its filter matches, and a filter may name any `meta` field but `validTo` and `deleted`** (Larry, 2026-11-27, revised 2026-11-28, which answers Q5). A deleted resource is not current (D4), so no query carries a condition nobody wrote, and a total over a query never counts a deleted resource. `deleted` is false on everything a query covers, as `validTo` is the end of time, so naming either tells a reader nothing. A database behaves the same way: a `DELETE` removes the row from the table, and SQL:2011 keeps it only in history | `meta.deleted` with no default, a query holding deleted resources unless its filter excluded them: a list showed them where a user-developer would fix it, but a total or a count included them with nothing on screen to say so (was Q5). `meta.deleted` defaulting to `false`: a hidden condition in a language that looks generic. The `Filter` type requiring a `'meta.deleted'` key, or a build-box finding for a filter without one: each caught the silent total, at the cost of a rule only `deleted` had |
| **D6. Every reader sees a snapshot's recorded claims whole, and the wire allow-list goes** (Larry, 2026-11-27). A writer's admin bit and the page they acted from are mild information, and every member already sees the tree's grants and who holds them (ADR-008). The allow-list is complexity nobody has asked for, and comes back only if someone does. A filter then names any `meta` field but `validTo` and `deleted`, with no list of its own | Keeping `access` and `aud` from readers, with a fuller record for whoever passes `admin` at the tree's root: two projections, and two variants of every push where today every subscriber gets one. Marking withheld fields with a `_` prefix: it fails open for a field added without one, gives `_` a second meaning beside "the platform's", and renames the token's registered `aud` |
| **D7. A page reads the tree as the `_OrgNode` resources at `store.resources._OrgNode`** (Larry, 2026-11-27; was Q2). One shape from storage through the wire to the store, as every list has, so the model learns it once, and its lookups read as plainly as `OrgTreeState`'s. The host's view gave no reason to keep the tree special for a client: it makes only a first read cheaper, and the host can use it there without a client knowing (C23) | `OrgTreeState` kept at `store.lmz.orgTree.value`, derived from the resources: a second public copy the client keeps for every page at a second path, with code to keep it in step, where D10's view is built on demand only by a page that walks. The resources under the old name, `store.lmz.orgTree` as the same object: one shape, but two paths to it |
| **D8. A filter names a value's fields as `value.<field>` and a snapshot's meta as `meta.<field>`, the paths a reader holds** (Larry, 2026-11-27). Nothing is reserved and no field name can collide, since a field named `meta` is `'value.meta'`, and the store, page code and filters share one path rule, as MongoDB's filters do over a document. The cost is six characters a value key and a sweep of today's filters, which typed keys make a type check (C21, D18) | Reserving `meta` as a field name the compile refuses: the same paths for meta, but a rule on every ontology and a value key spelled differently from where a page reads it. A `$meta` operator, `{ $meta: { deleted: false } }`: nothing reserved, but a second spelling beside the `.meta` a page reads |
| **D9. The platform's types are part of every app's ontology version, and a host is always written a shape its version accepts, so a platform type gains a field only as optional and changes otherwise only by each host's migration** (Larry, 2026-11-28, revised 2026-11-29 by D16 and D19; was Q3, which asked whether the tree's query names the page's version). An app's code can depend on the platform's types, so an app keeps the ones it was built and tested against until its next build, and each Star holds its own snapshots, so Stars on different declarations never share a row. The tree's query then names the page's version as every query does (DI19), a node carries its host's (DI4), and the warm Worker Loader's stale validator and the hand-bumped chat label go (DI23, DI25). Our code writes into each Star the shape its version declares, and a field removed, renamed or retyped is contracted in each Star by the migration that moves it (DI26). Larry: once four or five such migrations accumulate, the branching gets messy, so fast-follow's Item 27 says what must be true before a branch goes | A version of the platform's types of their own, a digest stamped on their snapshots and keying their validator: one more version, and after every deploy an app's page reads platform shapes it was not built against. Q3's option (a), a `_` type compiled against the platform's declaration with no app version: the same split, and a compile path of its own. Our writing code versioned with each app: a fix to the tree's checks would wait for every app to be rebuilt. Moving every Star onto new platform types at the deploy: it breaks an app built against the old ones. Writing both shapes into every Star until none runs the old one: a Star on the new version carries a field its version dropped, and the contract waits for the last Star rather than happening in each Star's migration |
| **D10. A page walks the tree with the walks `@lumenize/resources/frontend` exports, over a view it builds in a `computed` from `store.resources._OrgNode`** (Larry, 2026-11-28; was Q4). Vue makes a `computed` over the store synchronous and reactive, which a template needs. The hook's `orgTree` is typed from a page's `client.orgTree` (nebula-app-creates-its-nodes.md's D37), and a hook's call crosses into the Star and returns a Promise, so a walk on `client.orgTree` could not be synchronous on both. The hook needs only the `checkPermission` and `getState()` its D39 gives it. A page's `getState()` and `checkPermission` from that D39 stay, so code written for the hook runs on a page, `getState()` answering with the store's own object. The cost is that a page that walks rebuilds its view at each tree change, about 19 ms at 10,000 nodes (C16), beside the view the tab patches for `#askAgain` | Walk methods on `client.orgTree`, `childrenOf`, `parentsOf`, `ancestorsOf` and `descendantsOf`, answered from the tab's patched view: one view per tab, patched in microseconds, but the hook's type would promise synchronous reads its facet cannot give, and each method would have to read something reactive for a template to re-render. The walks made private with no replacement: a page could not find a node's children short of filtering every node's `parents` |
| **D11. A catch-up and a first read patch the results a tree change moved, through the tree as it stood at their moments, and never answer `readWhole` for it** (Larry, 2026-11-28, on the third Stage 1's question whether DI14 was worth its code). [nebula-query-upgrade.md](nebula-query-upgrade.md)'s D19 set the direction: this tree patches an edge change in step and in a catch-up alike. A tab that slept through Bob's edge gets the shopping list's todos as a patch, though none of them was written, because the plane compares the query's subtree at the tab's moment with its subtree now (DI14). The extra reads happen only when a node was written in the gap, each one a read by key (C12) | `readWhole` for a catch-up or a first read whose gap holds a tree change, with DI14 and Goal 2 moved to the history file: less code now, but every query the change touched is read again from its start, the tree's own query included unless it is exempted, 5.1 MB at 10,000 nodes (C16), which is the whole-result catch-up D19 said this tree deletes |
| **D12. A query of `_OrgNode` holds every current node wherever it sits, and each node's resource sits at itself** (Larry, 2026-11-28, on the third Stage 1's finding that orphans dropped out of every tab: *"The sync needs to send all of the nodes of the tree that aren't deleted"*). A page shows a node with no path to the root as orphaned, so someone can reparent it and bring it and the resources at it back into the tree, as blueprint's `separateTreeAndDeleted` did, and `removeEdge` has no last-parent check, so orphans exist today. A resource at an orphaned node keeps its `nodeId`. The tree is read whole, with no grant (DI18) and no subtree, since everyone with passage sees all of it (ADR-008), and an edge change never moves a result of the tree's query | Every node's resource at the root, so a query at the root held them all: `meta.nodeId` then named the root even for a node no path from the root reaches. Each node at itself with the tree's query reading its subtree, as every other query does: a node with no path to the root drops out of every tab's tree while the host's view and `getState()` keep it, against ADR-008. Orphans left out on purpose: no page could find one to reparent it |
| **D13. A read by id answers a deleted resource's tombstone, as today, while a query leaves it out** (Larry, 2026-11-28, on the third Stage 1's finding that the file never said what a read by id returns). `read(id)`, a one-resource subscription and a store read take the latest snapshot by the primary key and read no `validTo`, so closing the tombstone costs them nothing (C29). A page needs the tombstone to tell a deleted resource from one never created, to show who deleted it, and to name the version an undelete follows. The docs' contract for a read stays as written. A resource at a deleted node can be read neither way until the node is undeleted, which Larry accepted | A read by id answering `null`, as a query does: a deleted resource would look like one never created, and who deleted it, like the version an undelete names, would take a read of history. `api-reference.md` § *`client.resources.read`* and pattern 3 of `coding-your-ui.md` § *Loading and first paint* would change with it |
| **D14. A tree call naming a deleted node answers `NodeNotFoundError`, as for a node the tree never held, except `deleteNode` and `undeleteNode`, which find it by key, `createNode`, which answers `'differs'`, and `removeEdge` and `reparentNode`, which accept it as the old parent** (Larry, 2026-11-29, on the third Stage 1's finding that once a deleted node left the view, every call naming it would throw, `deleteNode`'s repeat included). Each call stays as safe to repeat as its own rule makes it. A page moves an orphan with the call that moves any node, and can cut it loose from its deleted parent for good, asking what the call asks with that parent back (DI28) | `NodeNotFoundError` for every call but `deleteNode`, `undeleteNode` and `createNode`: one permission path fewer, but a page re-attaches an orphan with `addEdge`, the orphan goes back under its parent when that parent is undeleted, and cutting it loose takes an undelete, a `removeEdge` and a second delete. Every call naming a deleted node leaving what it finds, as nebula-app-creates-its-nodes.md's DI4 reads: a rename or a grant on a deleted node would answer as done and write nothing, so a page would show a change that never happened |
| **D15. `undeleteNode` refuses, writing nothing, when the tree with the node back would hold a loop through it or a slug shared under one parent** (Larry, 2026-11-29, on the third Stage 1's finding that an undelete could bring back a clash the checks let in while the node was deleted, C32). The person renames or moves what stands in the way and undeletes again, and an undelete still writes nothing but the node (DI28) | Restoring the node and dropping the edge that clashes: a clash among its children sits in a child's `parents`, so the fix writes another node, and a loop can be broken at any of its edges, so which one goes is arbitrary. Keeping deleted nodes in the slug and cycle checks: a deleted `shopping` holds its name under its parent until someone purges it, so whoever deleted a list could not make a new one with that name, and the checks would need tombstones by parent, which the view does not hold and no index finds |
| **D16. A host runs no version until it installs one, and no version of our own stands in for an app with no types** (Larry, 2026-11-29, on the third Stage 1's finding that DI24's reason for replacing an older empty version was false and that nothing handed one out; Larry asked whether requiring a type before the first build would be simpler). Every landed build on `.dev` already carries an ontology row, and no page runs a client before one (C17), so every page that runs a client holds a version. An app whose types declare nothing has a version like any other, kept until its next build (DI23), so D9's rule has no exception. A tenant Star runs none until a publish, and nothing reaches it before then (DI24). A snapshot written before any install carries `''`, which is what its host ran | The empty app's version, a row committed beside the chat seed's that the Galaxy handed out wherever it held none of its own. Either it moved with each deploy that changed the platform's declarations, which made the empty app the one version not kept until a build, or it was kept until a build or publish, which pinned old platform shapes in the Stars of every app never built or published, so fast-follow's Item 27 waited on Stars nobody uses. Requiring at least one type before the first build: a guidance rule and a build refusal for an app with no data, buying nothing the seed's starter type and an emptied file's row do not already give |
| **D17. A page reads the tier its person holds at a node from `tierAt(view, claims, nodeId)`, computed in the tab** (Larry, 2026-11-29, on the third Stage 1's finding that DI22's example ignored dominion). Larry: a page shows what a person can do at a node as a context menu, with no "…" when it is empty, and perhaps an A, W or R badge, and *"I don't want the client to make a mesh call for every node."* The tab holds every node's grants and its own claims, so the tier needs no call, and a node's tier can be computed as it renders. `tierAt` answers `'admin'` under dominion over the page's host, as the host does, so a scope admin holding no grant sees every action | A boolean for one tier, `canAct(view, claims, nodeId, tier)`: a menu and a badge need the tier itself. `client.claims.access.scopeAdmin ||` in front of each `resolvePermission`, as `coding-your-ui.md` does today: every gate a generated app writes must remember it, and DI22's first example forgot it. Claims added to `resolvePermission`: the host's grant-only callers would then need a second walk. A mesh call per node: a round trip for what the tab already holds |
| **D18. `Filter`'s keys are typed as the paths a filter may name, and Studio's chat query is built by one function that takes the chat's id** (Larry, 2026-11-29, on the third Stage 1's finding that a stale filter could fail silently). The type check finds a bare key in our code and in generated code before any page runs, and the build box holds a build back on its finding (C21). `subscriberAddresses` and `streamProgress` find a query's subscribers by its hash, so a copy of Studio's chat query left with the old key would leave `run_in_tab` with no tab and the reply's chunks with no reader, raising nothing. One builder, `messagesOf(chatId)`, removes the copies. It takes the chat's id because chat becomes a capability any app can add (§ *Beyond this task*) | Re-anchoring C21's grep alone: it finds today's literals, but `App.vue`'s subscription passes through a parameter typed `unknown`, and a bare key in generated code fails only in a running page. Typed keys without the builder: the hand-written copies of one query stay, for the next change to find again. A constant pinned to `DEFAULT_CHAT_ID`: costs the same as the builder, and is an interim a general chat would have to unlearn |
| **D19. The rule for changing a platform type lives in ADR-024, which DI26 holds the text of until the build writes it there** (Larry, 2026-11-29, on the third Stage 1's finding that DI26 was standing guidance in a task file). It governs every later change to `_OrgNode` and `_InviteStatus`, long after this file is archived, and ADR-024 is where `/review-task` reads it and already defines the version. Larry reads the words now, in DI26, and the last phase that changes how versions work writes them into the ADR and repoints fast-follow's Item 27 from D9 to it. The headline now matches the bullets, and the Galaxy's own nodes gain a bullet | Keeping the rule in DI26 with the headline fixed: it archives with this file, and Item 27 keeps citing a task file's handle where `workflow.md` asks for the durable commitment. A rule file: it is a commitment rather than a convention, and no rule file covers ontology versions |
| **D20. A snapshots read, apart from the query of resources, is where deleted and past snapshots are asked for, and this build gives it only its deleted listing** (Larry, 2026-11-29; was Q6, which asked which deleted nodes the tree's sync sends). Larry: the current query is for resources and wants only current, while a query of snapshots could ask for a moment, a range or what is deleted, and a node being a resource, the deleted listing should serve any type. Every deleted node is then available to undelete, fetched only when someone expands "Deleted", and any app gets a trash view. A resource filter keeps `meta.validFrom`, which says when the current snapshot was written | Sending no deleted node (Q6's a): the docs' "Deleted" branch goes, and no page can undelete a node. Sending only deleted nodes that still hold a child or a resource (b, c): a test per deleted node where sending them all needs none. Deleted nodes riding the tree's own query: every tab pays for them at connect. Refusing `meta.validFrom` in a resource filter: it would end lists of what changed since a moment |
| **D21. Stage 2's additions to the design intent stand as written** (Larry, 2026-11-29, accepting them together). Each follows from an earlier decision: a past tree never decides what a caller is sent (DI14, from the non-goal of reading the tree's past); the Galaxy undeletes its own nodes, and a deleted node is not held for an admin either (DI28, from D4 and D14); the `deleted` refusal's shape (DI27); a rule for `meta.` paths that keeps D5's "any `meta` field": its columns by name, and any path under `recordedClaims` passed through with each segment checked (DI20; Larry, 2026-11-29: address what is there today and pass the rest through, to save maintenance later); the door reading an op's stored type (DI10); `_OrgNode`'s read rule on every path and for that type alone (DI18, from D12); a client with no version (DI19, from D16); the snapshots read as a query's row (DI29, from D20); and ADR-024's paragraph (DI26, from D19) | Teeing each up on its own: Larry chose to take them together. A closed table of every `meta.` path: a row to add whenever the record gains a field, and no nested `act` chain, where checking each segment is all the SQL needs |

## Phases

Each phase leaves every suite green. The phases run in this order, since each builds on the one before, and the reasons for what they build are in § *Design intent*, cited by item. A criterion that names a `/live` scenario or a whole suite is checked at the build; every other command in a criterion was run against today's tree on 2026-11-29, where each grep printed the hits its phase is to remove.

### Before the first phase

- **Check what Pass 1 left unchecked,** and stop for Larry if one fails:
  - the ontology compile accepts `_OrgNode`'s value, a relationship array of `_OrgNode` and a record of tiers keyed by `sub`, and a query of the type with `{}` (C18);
  - the compile accepts a types file that declares nothing (C17).
- **Measure C34 in a deployed `experiment-tombstone-listing` Worker under `experiments/`:** at 10,000 resources of a type with 10,000 changes of history and 100 of them deleted, the rows read and CPU to list the resources whose latest snapshot is a tombstone, through `idx_Snapshots_written` and through a partial index over tombstones, and the rows written per delete with that index. Phase 7 takes the cheaper, and `RESULTS.md` records both.
- **Run C21's and C25's greps again,** since both inventories move with the tree.

### Phase 1: a delete writes a tombstone that covers no time

**Goal:** every delete of a resource closes its last version and writes a tombstone whose `validFrom` and `validTo` are the delete's moment, and nothing that reads current rows names `deleted` (DI27, D4, D13).

- **`Snapshots.#writeSnapshot`'s `delete` writes the tombstone closed at its own moment,** with the value it deleted, the claims of the call and `deleted` set. A write that opens a snapshot after a tombstone leaves the tombstone closed as it is, where today's code closes the current row again. Phase 4's `undeleteNode` is the first caller that opens one.
- **A `put` or a `move` on a deleted resource, and a write naming a tombstone's version, resolve `{ type: 'deleted'; tombstone }`,** a new member of `TransactionError`, decided after the permission check. The client surfaces it and does not retry (C30).
- **`#changes` takes the version before a write as the row closed at its moment that did not open there.** `#successorOf` reads the next `validFrom` after a version, and its JSDoc says the resource undelete of § *Beyond this task* is its first caller across a gap (C29).
- **`currentRowsSql`, `liveValues` and `compileIndex` drop `deleted = 0`,** so each `@index` index is partial on `validTo` at the end of time alone, and `#matchIndexes` rebuilds an index whose condition changed (C20).
- **A push and a catch-up find a tombstone by its moment and send `null`** to every query that held the resource. They still read `deleted`, to tell a tombstone from a version.
- **`#getCurrentSnapshot`, `currentRecord` and `currentTypeName` are unchanged,** so `read(id)`, a one-resource subscription and `actUnderClaimsOf` behave as today.

**Success criteria (capable of failing):**

- In `packages/resources/test/tombstone.test.ts`, a resource created, changed and deleted holds a row for each: the tombstone's `validFrom` equals its `validTo` and the changed version's `validTo`, and no row's `validTo` is the end of time. A second delete writes no row.
- A query with `{}` and a query by an indexed field each leave the deleted resource out, and `EXPLAIN QUERY PLAN` for the indexed one names the index, whose SQL in `sqlite_master` holds no `deleted`.
- A host that built that index under the old condition installs the same version again, and the index's SQL in `sqlite_master` then holds no `deleted`.
- `read(id)` of the deleted resource answers the tombstone, with `meta.deleted` true, the deleted value, and the deleter's claims. A one-resource subscriber receives the tombstone at the delete.
- A `put`, a `move` and a write naming the tombstone's `validFrom` each resolve `{ type: 'deleted' }` carrying the tombstone, write no row, and the client's `transaction` resolves it without a second request.
- A live query holding the resource receives `null` at the delete, and a client that slept through it receives `null` in its catch-up.
- A read as of the delete's own moment, by the statement `doCatchUp` runs, finds no row for the resource.
- A row seeded through `runInDurableObject` as a snapshot after a tombstone, since no door writes one until Phase 4, is what `#successorOf` answers for the version before the tombstone. The test says why it seeds.
- The `each-transaction-gets-one-moment` scenario gains a limb: a real page deletes a resource, its open list loses it, and a `read` by id shows who deleted it.

**Mutation notes:** end the tombstone 1 ms after its `validFrom`, and the as-of read finds it. Leave the tombstone's `validTo` at the end of time, and both queries hold it. Take the version before a delete by `validTo` alone, and the push patches from the tombstone, so the list keeps the resource. Let `put` through, and a row appears after the tombstone. Answer `conflict` for it, and the client sends a second request. Join `validTo` to `validFrom` in `#successorOf`, and the seeded case answers the tombstone.

### Phase 2: a filter names `value.` and `meta.` paths, and a reader receives the record whole

**Goal:** a filter spells a value's field `'value.stage'` and a snapshot's meta `'meta.validFrom'`, a bare key is refused before a page runs, and `meta.recordedClaims` is the stored record (DI20, DI21, D5, D6, D8, D18).

- **`resolveField` resolves `value.<field>` to the type's field and its index, and a `meta.` path in `query/fields.ts`** by a rule for each kind: `validFrom`, `nodeId`, `ontologyVersion` and `typeName` to their columns, and any path under `recordedClaims` to a JSON path into that column, each segment checked to be a plain name. An operand there is bound by its own type, compared as SQLite reads that JSON value. A bare key is refused with a message naming `'value.<key>'`, `meta.validTo` and `meta.deleted` with a message that neither says anything of a current snapshot, and any other `meta.` path by name.
- **`Filter`'s keys are typed** as `` `value.${string}` ``, the `meta.` columns, `` `meta.recordedClaims.${string}` `` and the `$` operators, in `packages/resources/src/query/where.ts`.
- **`messagesOf(chatId)` is built beside `roundsOf` in `apps/nebula/src/participants.ts`** and exported through `@lumenize/nebula/client`. `App.vue`'s `openChatThread` and the Galaxy's `#studioTabsOf`, its agent loop's read and `chatQuery` call it, and `openChatThread`'s parameter is typed as a query.
- **Every filter C21 finds is respelled,** `roundsOf`'s declared return type and the JSDoc examples in `query-hash.ts` and `client-resources.ts` among them.
- **`WireRecordedClaims` and `toWireRecordedClaims` go,** `metaOfRow` hands a reader the stored record, `Snapshots.currentRecord`'s JSDoc stops citing the allow-list, and `scripts/audit-act-readers.mjs` drops the function's `ALLOWED` entry.
- **The client warns in the console, once per query, when a filter names `meta.recordedClaims.sub` or `meta.recordedClaims.profileId`,** and the host's refusal for want of `allowScan` carries the same text.
- **The filter's docs and guidance change here, and the platform embed is regenerated,** so the model is never taught a spelling the host refuses: the filter sections of `resources.md`, `api-reference.md` and `coding-your-ui.md`, and `platform/AGENTS.md`.

**Success criteria (capable of failing):**

- A table of filters in `packages/resources/test/query` compiles `'value.stage'` to the SQL `stage` compiles to today, and refuses, each by its own message: `{ stage: 'open' }`, `{ 'meta.validTo': … }`, `{ 'meta.deleted': false }`, `{ 'meta.foo': 1 }`, and a `recordedClaims` path holding a quote or an empty segment. Its header says it needs no running system, since it tests a compile table.
- `{ 'meta.validFrom': { $gt: m }, 'value.stage': 'open' }` returns the open resources written after `m` and no other, and its plan names an index.
- With `allowScan`, `{ 'meta.recordedClaims.access.scopeAdmin': true }` holds exactly what an admin wrote, `{ 'meta.recordedClaims.aud': host }` what that page wrote, and `{ 'meta.recordedClaims.act.sub': 'agent:lumenize' }` what the agent wrote for a person.
- A type-level test file holds `{ stage: 'open' }`, `{ 'meta.deleted': false }` and an inline `filter: { chat }`, each under `@ts-expect-error`, and `npm run type-check` passes.
- A reader's snapshot carries `meta.recordedClaims.access` and `aud` equal to the writer's token's.
- In `apps/nebula/test/offline/codegen-gate.test.ts`, the box's type check reports a finding with its line for a component whose filter spells a bare key, and `decideLanding` holds that build back unless the model passes `preview: true`.
- `rounds-as-they-land` passes, which drives the reply's stream through `messagesOf`, and `apps/nebula/test/test-apps/baseline/run-in-tab.test.ts` passes with its chat query built by `messagesOf`, which drives `#studioTabsOf`.
- `npm run audit:act-readers` and `platform-embed-drift.test.ts` pass.
- `grep -rnE '\bfilter(:| ?[,}])' --exclude-dir=.artifacts --exclude-dir=node_modules` over C21's folders shows no bare value key, read by eye.

**Mutation notes:** resolve a bare key as today, and the refusal row fails. Interpolate an unknown `meta.` path, and `meta.foo` compiles. Compare a boolean operand as text against the claims column, and the `scopeAdmin` query holds nothing. Skip the segment check, and the quoted path compiles. Spell the Galaxy's `#studioTabsOf` query by hand with `chat`, and the type check fails; with the type loosened, `run-in-tab.test.ts` finds no tab. Keep `toWireRecordedClaims`, and the `access` criterion fails.

### Phase 3: an app's version covers the platform's declarations

**Goal:** a version is the tree id over the app's types and the platform's declarations, the row carries the files it was compiled from, and a page's types know `_OrgNode` (DI23, DI24, DI25, DI26, D9, D16, D19).

- **`PLATFORM_RESOURCE_TYPES` moves to a module the Worker may import,** declares `_OrgNode` with `slug`, `label`, `parents` and `grants` (DI1), and exports each declaration. The module's guard on entry names accepts `export interface`.
- **`compileOntologyVersion` takes the platform's text as an argument,** and the box's job hands it `src/_platform.d.ts`'s. Only the Galaxy's writer, `gen-validator-seeds.ts` and `fake-build.ts` import the constant.
- **One exported async function in `packages/resources/src/ontology-version.ts` answers git's tree id for a `Record<string, string>` of file names to text,** building the tree object by hand and hashing with `crypto.subtle`, with no new dependency. `#pendingOntology`, `#land` and `gen-validator-seeds.ts` call it.
- **The Galaxy writes `src/_platform.d.ts` from the constant before `#pendingOntology` hashes,** whenever its text differs, and `assertModelPath` refuses a write to that path after normalising it.
- **`OntologyVersionRow` carries `files`, keyed `ontology.d.ts` and `_platform.d.ts`, in place of `types`.** The job returns them, `#land` hashes the row's `files`, and `fake-build.ts` builds the same row.
- **`gen-validator-seeds.ts` generates `CHAT_MESSAGE_ONTOLOGY_VERSION` as the tree id over the platform's declarations, `CHAT_MESSAGE_TYPES` and the row's validator bundle,** and its header's rule to bump the label by hand goes.
- **The box's type check reads `_platform.d.ts` into `LumenizeOntology` beside the app's types** (`ontologyTypesDts`), so `StoreResources` holds `_OrgNode` and `_InviteStatus`.
- **The serve's comment that an app with no resources never compiles an ontology is corrected** (C17). `NoOntologyInstalledError` and `invite`'s precondition stay.
- **ADR-024 gains DI26's paragraph, and its definition of the version names the platform's declarations,** and fast-follow's Item 27 cites the ADR for the rule in place of this file's D9. `workflow.md`'s line for ADR-024 names the rule.

**Success criteria (capable of failing):**

- The function answers the id `git mktree` gives for the same two files, checked against a literal computed once with git, and a changed byte in either file changes it. Inputs that differ only in the validator bundle, or only in a declaration, give different chat labels. The test's header says these are pure functions.
- With a stale `src/_platform.d.ts` and a landed row seeded in the Workspace, the next build of an unchanged app lands a row whose version differs, whose `files['_platform.d.ts']` is the constant's text, and whose `fields._OrgNode` matches that text. `#land` refuses a row whose `files` hash to another version.
- A job run with a `_platform.d.ts` that differs from the image's own constant returns a row whose `fields._OrgNode` matches the file.
- The model's `write_file` and `edit_file` to `src/_platform.d.ts` and to `src/./_platform.d.ts` are refused by message, and `read_file` returns it. With the file overwritten in the Workspace, the next build's row carries the constant's text.
- The version in the served shell's `nebula-scope` meta equals the tree id of the landed row's `files`.
- In `codegen-gate.test.ts`, a component reading `store.resources._OrgNode[id].value.parents` type-checks with no finding, and one reading `.value.parent` yields a finding naming its line (C33).
- `dev-star-follows-the-build` and `star-serves-current-ontology` pass.
- `node scripts/check-prose.mjs docs/adr/024-two-versions-keep-an-app-in-step.md` passes, and Item 27 of `tasks/nebula-pre-alpha-fast-follow.md` cites ADR-024 and no handle of this file.

**Mutation notes:** hash the app's file alone, and the stale-file build lands the old version. Write `_platform.d.ts` after hashing, and `#land` refuses that build. Keep the compile's own union, and the differing-file job returns the image's fields. Leave the declarations unexported, and the `.value.parents` component yields a finding. Compare the raw path in `assertModelPath`, and `src/./_platform.d.ts` is written.

### Phase 4: each node is one `_OrgNode` resource the host writes and reads

**Goal:** `OrgTree` keeps each node as a snapshot sequence in `Snapshots`, writes each change in one synchronous step with a moment and the caller's claims, and builds its view from the current node snapshots (DI1 to DI11, DI16, DI28, D1, D3, D14, D15).

- **`Snapshots` owns the synchronous write of one node snapshot:** one `transactionSync` that mints the moment with `#nextMoment()`, keeps `resources:latestMoment` and `resources:oldestMoment`, stamps the installed version or `''`, and records the claims through `toRecordedClaims`. `Snapshots` is handed a thunk to the tree, so the plane builds it first, and `OrgTree` holds the write as a closure in a `#` field. Nothing new is reachable through `requests.orgTree`.
- **Each tree call writes the one node it changes,** after the checks it runs today, and a call that would leave the node as it stands writes nothing and sends no frame (DI9).
- **`createNode` reads its id by key** and answers `'differs'` for an id a resource of another type holds, or a deleted node holds. A transaction's `create` at a node's id is refused, as at any resource's.
- **`deleteNode` writes the node's tombstone and `undeleteNode` the snapshot after its gap,** leaving the tombstone closed. `undeleteNode` builds the tree as it would stand with the node back, from copies, asks `write` there, and refuses on a loop or a shared slug, writing nothing (D15).
- **A call naming a deleted node answers `NodeNotFoundError`,** but `deleteNode`, `undeleteNode` and `createNode` as above, and `removeEdge` and `reparentNode` with a deleted old parent, which ask what they ask today through the tree with that parent back (D14). `evaluatePermissions` denies a node the view does not hold, whatever verdict it is handed.
- **The view is built from the current node snapshots through a partial index, `idx_Snapshots_orgNodes` on `Snapshots(resourceId) WHERE typeName = '_OrgNode' AND validTo = <end of time>`,** named in the rebuild's SQL with `INDEXED BY`, and leaves out each edge to a node it does not hold. `OrgTreeView` holds the `_OrgNode` record, and the walks read slug and grants from a node's value.
- **The root's first snapshot is written under `lmz.asSystemPrincipal`** at the plane's first build and at the rebuild after a wipe, once `Snapshots` and `Subscriptions` exist, and takes no post-commit step, since nothing can subscribe yet.
- **The Galaxy's `onStart` installs its chat seed before `#buildTree`,** and `#buildTree` undeletes `chat`, `messages` and `rounds` under `lmz.asSystemPrincipal` at each start and before a post (DI28, DI25).
- **The wire's `getState()` and the tree's channel keep today's `OrgTreeState` until Phase 6,** derived from the record by one function labelled `TEMP → target = the _OrgNode record (Phase 6)`. So `store.lmz.orgTree` and every reader of `.nodes`, `.edges` and `.permissions` work unchanged in Phases 4 and 5, with no deleted node in them. Phase 6 deletes the function.
- **The client door's `transaction` refuses an op on a type whose name starts with `_`,** reading the stored type of the id for a `put`, a `move` and a `delete` (DI10).
- **`OrgTree`'s tables stop being created,** and `PLANE_TABLES` drops them. Fixtures that read `FROM Nodes`, in `galaxy-builds-its-tree.test.ts`, the baseline `index.ts` and `packages/resources/test/test-worker.ts`, read node snapshots. `org-tree.test.ts`, `nebula-orgtree.test.ts` and `orgtree-factory-autosubscribe.test.ts` keep their cases, with the ones asserting a deleted node stays in the tree inverted.

**Success criteria (capable of failing):**

- New cases in `packages/resources/test/org-tree.test.ts`, driven through the plane's door by members logged in with `loginAt`:
  - Alice's create, her grant to Bob, Bob's edge and Bob's revoke leave a snapshot each of `list-shopping`, whose `validFrom`, `validTo`, `parents`, `grants` and `recordedClaims.sub` are the Objective's table.
  - A tree write and a resource write made in turn take strictly rising moments from one sequence, and a paged read of `_OrgNode` succeeds on a host that has only ever had tree writes.
  - `setPermission` at the tier held, `renameNode` to the slug held and `relabelNode` to the label held each leave the row count as it was and send a subscribed tab no frame, where a real change sends one.
  - `rowsWritten` for each tree call is 4 for a create and 5 otherwise (C14).
  - Every snapshot each tree call writes, the root's among them, passes the compiled `_OrgNode` validator.
  - A node written before any install carries `''`, one written after carries the installed version, the root's stamp does not change, and one read holds both.
  - A `createNode` naming a `List` resource's id answers `'differs'` and writes nothing, and a transaction's `create` at a node's id is refused.
  - Changing the object `getState()` answered leaves `checkPermission` as it was, and a chain `resources.orgTree.<the new write>` is refused as not callable.
- Interleaving cases there, each holding a transaction at its validator as `plane-wipe.test.ts` does, with a line saying why the lane:
  - a transaction's `create` of X and `createNode(X)` issued together: exactly one wins, in either order;
  - a write at N issued with `deleteNode(N)`: refused when the delete commits first;
  - two admins moving A under B and B under A: one is refused, and no loop commits (C7).
- A table over every tree call names a deleted node in each of its positions and requires `NodeNotFoundError`, or the exception D14 gives, with no row written on a refusal.
- After `deleteNode(B)`: a write to a resource at B is refused for a grant holder and for an admin, B's grant no longer lets its holder read beneath it, and an admin's open query at B is sent `deniedNodes`. `undeleteNode(B)` brings all of it back with exactly one new row, the tombstone's `validFrom` still equals its `validTo`, and a read as of a moment inside the gap finds no row.
- Each of C32's clashes, built while the node is deleted, makes `undeleteNode` answer `SlugTakenError` or the cycle error and write nothing, and it succeeds once the clash is renamed away.
- An orphan C under a deleted B moves with `reparentNode(C, B, X)`, and after `undeleteNode(B)` C sits under X alone.
- A Client's `transaction` with a `create`, a `put`, a `move` and a `delete` naming an `_OrgNode` id, the root's among them, and an `_InviteStatus` id, each resolve a refusal with no row written and the view unchanged. `node-invite-roundtrip` still passes.
- A host given history, a grant then its revoke, an edge then its removal, a delete, and a rename, is evicted and built again, and answers each as before. `EXPLAIN QUERY PLAN` for the rebuild names `idx_Snapshots_orgNodes`.
- In `plane-wipe.test.ts`, `resetDevData` returns, the root records `system:<host>` and not the resetter, and a read begun before the wipe is refused.
- In `galaxy-builds-its-tree.test.ts`, a collaborator's `deleteNode(messages)` is followed by a post that lands: one new snapshot of `messages` records `system:<galaxy>`. `chat` carries `CHAT_MESSAGE_ONTOLOGY_VERSION`.
- `drive.ts all --fast` passes, `orgtree-factory-autosubscribe.test.ts` passes, and `persona-tabs`, which reads `store.lmz.orgTree.value.nodes`, passes.

**Mutation notes:** write through `Snapshots.transaction`, and the two-admin case commits a loop. Skip DI9's comparison, and the row counts rise. Leave `oldestMoment` unset, and the paged read is refused. Omit `label` from the root, and the validator case fails. Write the root with the caller's claims, and the wipe case records the resetter. Close the current row again at an undelete, and the tombstone's `validTo` moves. Keep a deleted node in the view, and the write at B succeeds. Let `evaluatePermissions` admit a dominion holder anywhere, and the admin's query keeps its results. Drop the slug check from `undeleteNode`, and a clash restores two children named `shopping`. Check `op.typeName` alone at the door, and a `delete` of the root's id writes a tombstone. Drop `#buildTree`'s undelete, and the post after the collaborator's delete throws.

### Phase 5: a tree change patches the lists it moves, at the change and in a catch-up

**Goal:** an edge change, a delete or an undelete of a node moves results into and out of every live query whose subtree it changes, in the commit's one message, and a catch-up or a first read reads through the tree as it stood (DI12 to DI15, DI18, D11).

- **A tree write takes the post-commit step a transaction takes,** `#touchedQueries`, `#changes` and `#sendMessages`, so a node's snapshot reaches whatever subscribes to it.
- **An edge change, a delete or an undelete also patches each live query whose subtree changed:** what sits at a node that came under the query's node enters whole, and what left leaves as `null`. A message past 256 KiB carries moments alone.
- **The same change re-checks the live queries at or below the node at once,** through `#whoReads`, and sends `deniedNodes` to a subscriber it shut out (DI13).
- **A read of `_OrgNode`, and of no other type, asks for passage alone and applies no subtree, on every path:** a query, a subscribe, `Snapshots.read` and a catch-up, and the push's `#touchedQueries`, `#changes`, `#whoReads`, `#recheckGrant` and `#fanOut`. Its page read and its catch-up use a plan keyed by `resourceId` over `idx_Snapshots_orgNodes`, with no subtree test (DI18).
- **`doCatchUp` and `#readPage` build the tree as of a moment in `Resources`, from copies,** by putting back each node written since, read by key, only when a node was written in the gap. A first read's cursor carries the moment it began. A result is sent only where its node is beneath the query's node in today's tree as well (DI14).
- **The query upgrade's `it.skip` in `query-holds-its-result.test.ts` un-skips.**
- **The `/live` scenario `tree-change-moves-lists` is written first,** with `needsContainer: true`: one real build lands a `Todo` type on an app's `.dev` Star, as `query-by-filter` does, and Alice and Bob are members the owner invites, each onto a node of their own. Each limb's failure is collected by name, and it is registered in `drive.ts`.

**Success criteria (capable of failing):**

- `tree-change-moves-lists`, each limb with its mutation below:
  - Bob accepts Alice's offer, and his open query at `user-bob` gains the shopping list's todos with no reload, in one message.
  - A second tab of Bob's, asleep past the grace period across the edge, wakes and gains them from its catch-up, reading nothing from the start.
  - Alice removes her own edge while that second tab sleeps again: her open query loses the todos, Bob's keeps them, and his sleeping tab wakes to an unchanged list.
  - Bob's query at `list-shopping`, read only through an edge Alice removes, is told `deniedNodes` at the removal.
  - Alice deletes a node holding todos, and each open query over it loses them; her undelete brings them back.
- The un-skipped test passes.
- In-lane cases beside `query-holds-its-result.test.ts`'s cases for a tab that missed writes, each asserting the exact patch a catch-up sends when its gap holds: an edge removed; a node deleted; a node created with resources; a delete then its undelete; an edge added then removed; and a tree change between two catch-up pages.
- A member granted `read` at X after Y moved out from under it sends a hand-built cursor, and a catch-up, each naming a moment when Y sat under X, and is sent nothing at Y.
- An edge added as a second path to a node already under the query's node sends that query no patch.
- A subtree of 2,000 todos entering a query arrives as a message of moments and then pages, and the tab ends holding all 2,000.
- A first read paging across an edge change returns each page's subtree as it stood when the read began, and the change arrives once, by its own push.
- In `packages/resources/test`, a member with no grant anywhere:
  - reads `_OrgNode` by query, by `read` and by catch-up, and `EXPLAIN QUERY PLAN` for the page read names `idx_Snapshots_orgNodes`;
  - holds the tree's query across two pushes, and receives an orphan's relabel and a delete's `null`;
  - receives the tombstone on a one-node subscription, and `read(id)` of a deleted node answers it;
  - is refused a `List` at the same node, and is refused `_InviteStatus` by query, subscribe, `read` and catch-up.
- A member whose only grant is revoked keeps the tree's query and receives that revoke's patch.

**Mutation notes:** skip the subtree patch, and the first limb's todos wait for a reload. Read a catch-up through today's tree alone, and the sleeping tab misses todos nobody wrote. Treat a node with no row at the earlier moment as unchanged, and the created-node case sends nothing. Compare against now where the page's last moment belongs, and the between-pages case patches twice. Serve from the as-of subtree alone, and the hand-built cursor is sent Y's rows. Compare subtrees with the removed edge still counted, and Alice's query keeps the todos. Drop the re-check, and `deniedNodes` arrives only at the next push. Leave `#whoReads` as it is, and the grantless member's row is gone at the second push. Exempt every `_` type, and `_InviteStatus` is read.

### Phase 6: a tab holds the tree as a live query, and a page reads it from the store

**Goal:** the tree reaches a tab as one live query of `_OrgNode`, applied in one step with the lists' patches, and every reader of the old channel and shape reads `store.resources._OrgNode` (DI15, DI17, DI19, DI22, D2, D7, D10, D17).

- **`createNebulaClient` opens the tree's query at connect,** naming the page's version. A client built with no version opens none and throws nothing: it reads the tree through the wire's `orgTree.getState()`, and `tierAt`, `#askAgain` and `answerRunRequests` treat a tree not yet held as holding no node (DI19).
- **The tree's channel goes:** `doSubscribeTree`, `#broadcastTree`, the `Subscriptions` kind `tree` and its place in both `clear()` lists, `handleOrgTreeUpdate`, `setOrgTreeListener`, `onOrgTreeUpdate`, `store.lmz.orgTree`, and Phase 4's `TEMP` function. The wire's `getState()` answers a fresh copy of the `_OrgNode` record, and `OrgTreeState` and `OrgTreeNodeData` go.
- **A message's tree patch and list patches are applied as one step,** and `#askAgain` runs on the tree as that step leaves it.
- **The store holds every `_`-prefixed type read-only,** and a write there throws in the page, naming `client.orgTree`.
- **`buildOrgTreeView` takes the `_OrgNode` resources and skips a snapshot marked deleted. `tierAt(view, claims, nodeId)` is exported beside the walks.**
- **A page's `getState()` answers the store's own `_OrgNode` object once the tree's query is ready,** and `answerRunRequests` waits for that query's `ready` (C24).
- **Every reader C25 finds moves,** scenarios, tests and harness helpers among them. A harness client on an app's Star names that Star's version, and one on a host with no version, as `scope-hosts-its-clients` opens on a tenant Star, reads through the wire's `getState()`.
- **`resolveNebulaClientConfig`'s JSDoc and `#restoreSubscriptions`' comment say what a client with no version does,** and `no-ontology-still-boots.test.ts` keeps its case and gains the tree: such a client connects, reads the tree by `getState()`, and opens no query.
- **The tree's docs and guidance change here, and the platform embed is regenerated:** `store.resources._OrgNode`, `tierAt` and a node's context menu, in `access-control.md`, `api-reference.md`, `coding-your-ui.md`, `platform/AGENTS.md` and the `wire-a-view` and `define-the-cast` skills. The "Deleted" branch is Phase 7's.

**Success criteria (capable of failing):**

- `tree-change-moves-lists` gains limbs:
  - In the message that brings Bob's query the todos, his tab's tree gains `user-bob` among `list-shopping`'s parents, and a watcher on both never sees one without the other.
  - A relabel at a tree of 500 nodes reaches a second member's tab as a frame naming exactly one resource id, and the other 499 store entries keep their identity.
  - An orphan made by removing a node's last edge stays in every tab's `store.resources._OrgNode`.
- In `nebula-client-ontology-stale.test.ts`, a page on a stale version is answered `OntologyStaleError` for the tree's query, as for its lists.
- For Alice, admin of `.dev` with no grant, `tierAt` answers `'admin'` at every node; for a member granted `write` at one node it answers `'write'` there and beneath, and `null` elsewhere; after an edge gives that member `admin` through a parent, `'admin'`; and with no tree held, `null`.
- A write to `store.resources._OrgNode[id].value.label` throws before any frame is sent.
- In `apps/nebula/test/frontend/run-request.test.ts`, with the tree's query ready a run is answered without `TREE_WAIT_MS` elapsing, and with it never ready the run waits the bound and runs with no tree.
- `no-ontology-still-boots.test.ts` and `scope-hosts-its-clients` pass.
- `grep -rlnE 'store\.lmz\.orgTree|OrgTreeState|OrgTreeNodeData|onOrgTreeUpdate|handleOrgTreeUpdate' apps packages website/docs/nebula --exclude-dir=.artifacts --exclude-dir=node_modules --exclude-dir=.wrangler --exclude-dir=dist` finds nothing, and each remaining `getState()` of the tree is read by eye.
- `npm run type-check` and `platform-embed-drift.test.ts` pass.

**Mutation notes:** apply the tree's patch in a step of its own, and the watcher sees the list without its todos. Send the whole tree for a relabel, and the frame names 500 ids. Leave `answerRunRequests` on `store.lmz.orgTree`, and the ready case waits the bound. Have `tierAt` call `resolvePermission` alone, and Alice's tier is `null`. Let the tree's query read its node's subtree, and the orphan leaves every tab. Throw at connect for a client with no version, and `no-ontology-still-boots.test.ts` fails.

### Phase 7: a snapshots read lists what is deleted

**Goal:** `querySnapshots` and `subscribeSnapshots` answer the deleted resources of a type under a node, and a page's tree shows and undeletes deleted nodes through it (DI29, D20).

- **`requests.querySnapshots` and `requests.subscribeSnapshots` take the page's ontology version and `{ typeName, nodeId, deleted: true }`,** pass the version rule a query passes, and refuse any other selector by message.
- **The subscription is a query's row whose descriptor carries `deleted: true`,** so its hash, its drain at a version change and a wipe, its paging, its catch-up and its re-checks are a query's. It answers each resource whose latest snapshot is a tombstone, as that tombstone, through whichever index the measurement before the first phase chose.
- **It asks what a query asks:** `read` at the node for a type other than `_OrgNode`, tested against today's tree for the node each resource was deleted from, and passage alone for `_OrgNode`, listed wherever it sat.
- **A delete enters a live subscription and an undelete leaves it,** in the commit's message.
- **`client.resources` gains both,** answering a handle with `resourceIds` and `ready`, with each tombstone in the store at its type and id.
- **The docs' tree example draws "Deleted" as a branch that opens the listing when expanded and drops it when collapsed,** with undelete in a deleted node's context menu, and the platform embed is regenerated.

**Success criteria (capable of failing):**

- `tree-change-moves-lists` gains a limb, counting frames by client id: Alice deletes `list-work`; Bob's tab, which has opened the deleted listing, gains it with her as deleter, while a third tab that never opened it receives no frame for the listing; Bob, holding `admin` there through his grant on the tombstone, undeletes it from that entry, and it leaves the listing and enters his tree in one message.
- A deleted `Deal` is listed to a member with `read` at its node and refused to one without, and a member with no grant is refused a listing of deleted `_InviteStatus`.
- A member whose `read` is revoked while the listing is open is sent `deniedNodes`, and nothing at the next delete.
- An edge removed above a deleted `Deal`'s node takes it out of a listing at the node above, and a `Deal` deleted at a node that is then deleted is listed again once the node is undeleted.
- A resource deleted and then undeleted is in no listing, one deleted twice is listed once, and a tab that slept across a delete and its undelete catches up to a listing without it.
- A listing of 3,000 tombstones arrives in pages, and the tab ends holding all 3,000.
- A page on a stale version is answered `OntologyStaleError`, and a version change and a `.dev` wipe each end the subscription as they end a query's.
- `{ typeName, nodeId }` with no `deleted`, and `{ …, deleted: false }`, are each refused by message.

**Mutation notes:** list every tombstone, and the undeleted resource appears. Push a delete to every tab, and the third tab receives a frame. Ask passage alone for every type, and the grantless member lists the `Deal`. Skip the push-time check, and the revoked member receives the next delete. Leave the new rows out of the wipe's drain, and the subscription outlives the wipe.

### Phase 8: standing guidance says what was built

**Goal:** each commitment this build changes says so, and the docs left over from Phases 2, 6 and 7 are checked whole.

- **ADRs:** ADR-004's Decision says a deleted resource has no current snapshot until an undelete, and its text gains the tree. ADR-016's Corollary says a reader sees the record whole.
- **Vision:** `docs/vision/auth.md` § *Attribution* says a tree change's record is its node's snapshot, and that each record rides whole to whoever may read what it sits on. `_ai-security.md` catches up the same way.
- **Rules:** `security.md`'s `asSystemPrincipal` proof gains the root's write and the Galaxy's undelete, its § *Permission checks before resource mutation* gains the client door's refusal, and it gains a line stated by property: a read of `_OrgNode`, by any path, asks passage alone, and no other type does. `mesh.md`'s list of a Client's operations gains the snapshots read. `durable-objects.md` § *Initialization* names `Snapshots` alone as the model.
- **`website/docs/nebula/`:** a read by id answering a tombstone, and `{ type: 'deleted' }`, in `api-reference.md` and `resources.md`.
- **Task files:** `tasks/backlog.md`'s rows named in § *Constraints* change, fast-follow's Item 14 loses its tree half, and its Item 4 gains what § *Relationships* says.
- **No source file cites a handle of this file.**

**Success criteria (capable of failing):**

- `npm run test:doc` passes, and no block this build changed is `@skip-check`.
- `platform-embed-drift.test.ts` passes on the regenerated embed, and `studio-guidance-loop` passes.
- `grep -rnE "store\.lmz\.orgTree|OrgTreeState" website/docs/nebula apps/nebula/platform` finds nothing.
- `grep -nE '\b(DI|[SDQCB])([1-9][0-9]?)\b|\bPhase[ -][0-9]+\b'` over this build's changed source files finds no handle, read by eye, after the pattern is shown to print on a scratch file holding `DI27`.
- `node scripts/check-prose.mjs` passes on each changed ADR, rule and vision file, and the byte counts are zero.
- `grep -rnE '\.asSystemPrincipal\(' apps/nebula/src packages/resources/src` prints the calls `security.md` then names.

**Mutation notes:** leave `store.lmz.orgTree` in one doc block, and its `@check-example` fails. Hand-edit the embed, and the drift test fails.

### Phase 9: the sweep, and the deployed pass

**Goal:** nothing the registry holds broke, and what only shows deployed was seen deployed.

- **`drive.ts all` runs locally, Docker scenarios included,** since the box's image changed in Phase 3. A stopped or failed sweep resumes with `--rerun`, and a flake is reported as one.
- **`bash apps/nebula/scripts/deploy-test.sh`, then every scenario this build wrote or edited, against `test-nebula`,** named to `drive.ts` together and resumed with `--rerun`, only once the deploy prints that it matches `HEAD`.
- **The pass ends by reading `test-nebula`'s Workers Issues since it began.**

**Success criteria (capable of failing):** every scenario passes locally, every scenario this build wrote or edited passes deployed, and no new Workers Issue is unexplained.

## Build notes

Written by the build as it goes, one entry per phase.

### Before the first phase (2026-11-29)

- **C18 holds.** `extractTypeMetadata` and `generateParseModule` compile `_OrgNode { slug: string; label: string; parents: _OrgNode[]; grants: Record<string, 'admin' | 'write' | 'read'> }`. The write shape types `parents` as `string[]`, and the relationship is recorded as many `_OrgNode` in an array. The generated validator, run in Node, accepts a node's value and the root's, and refuses a tier outside the three, a missing `label` and an embedded parent. `compileQuery` answers a query of `_OrgNode` with `{}` as a scan of the type's current rows.
- **C17's unchecked half holds.** A types file that is empty, or holds only a comment, compiles with the platform's declarations: the row's types are `_OrgNode` and `_InviteStatus` alone.
- **C27 was seen on the way.** The validator accepted a node carrying a field its type does not declare.
- **C34 is measured,** in [experiments/experiment-tombstone-listing/RESULTS.md](../../experiments/experiment-tombstone-listing/RESULTS.md), deployed. Listing 100 deleted of 10,000 Deals reads 20,375 rows and takes 104 ms through `idx_Snapshots_written`, and 250 rows and 0.40 ms through a partial index over tombstones. The index adds one row written to a delete, 4 against 3, and none to any other write. Phase 7 takes the index: `Snapshots(typeName, resourceId) WHERE deleted = 1`.
- **C20 was confirmed by the same run:** without the tombstone index, a tombstone's insert writes one row fewer than a create's.
- **C21's grep prints 91 lines in 38 files, and C25's lists 55 files,** on the tree at `77fb120`.

### Phase 1 (2026-11-29)

For the human:

- **Any put, move or delete of a deleted resource is refused as `deleted`, whatever version it names.** The phase asked this of a put, a move, and a write naming the tombstone's version. That left a delete naming an older version, by someone other than the deleter, answering `conflict` with the tombstone as its current snapshot. The client would then resolve it, name the tombstone and be refused as deleted one request later. Answering `deleted` at once reaches the same end, so `Snapshots.transaction` decides it from the latest snapshot alone. The deleter's own repeat of the delete is still recognized and answered its moment.
- **A put on a deleted resource that carries an invalid value is answered `validation`, not `deleted`.** The validator runs before the transaction's synchronous step, where `deleted` is decided after the permission check, as DI27 asks. Nothing is written either way.
- **A page's engine reports the refusal as `{ kind: 'deleted', tombstone }` on the resource, under a top-level `rejected` that is not retryable,** and puts the tombstone in the store, where a read by id would put it. The docs for it are Phase 8's.
- **`#writeSnapshot` does not yet leave a tombstone closed when a snapshot opens after it.** The phase lists that change, and nothing can reach it until `undeleteNode` writes through `Snapshots` in Phase 4: a mutation removing it survived every test. It lands in Phase 4 with its caller and the mutation that phase names.

- **`cast-from-a-tab` is a flake, and its cause is in the scenario.** The full local sweep passed 80 of 81, and `cast-from-a-tab` failed limb 3 with "limb 2's Deal must be gone after the wipe", then passed on `--rerun` with nothing changed. In the failed run the model wiped the data, then rebuilt the cast as `docs/personas.md` says and created a Deal with the title limb 2 used, which the limb finds by title. A follow-up outside this build: have the limb look for limb 2's Deal by its id.
- **Sweeps from here are chosen per phase** (Larry, 2026-11-29: a full sweep takes about an hour, so not every phase needs one). Each phase's notes say which run it took.

Retro notes:

- **All seven new tests passed on first write, and mutation found one survivor.** Recognition's test that a repeated put or move wrote no tombstone had no case: the deleter's own put naming the version the delete closed, with the value it held, was answered as a repeat of the delete. The refusal test now sends that put and that move.
- **The in-lane fixtures that seeded a deleted row as current were the only reds in `packages/resources`:** `query-sqlite.test.ts`'s `gone` row is now the version a delete closed and its tombstone.
- **A statement that reads only what `idx_Snapshots_node` holds is now answered from the index alone,** since no row condition names `deleted`. The plan test for a scan at a node reads `value`, as a page read does.
- **`apps/nebula` had four reds, each a test of the old behaviour:** three in `star-resources.test.ts` asserted that a put, a move and a second delete of a deleted resource succeed, and now assert the refusal. `moments.test.ts`'s helper read current rows to find a deleted resource's moment, and reads each resource's latest.
- **The full `apps/nebula` run counted one error,** an `EnvironmentTeardownError` from `nebula-client-ontology-stale.test.ts`, the kind `testing.md` describes as an event landing after a file's last test.

Close-out notes:

- `api-reference.md` still says a soft-deleted resource "returns a real `Snapshot` with `meta.deleted: true`", which holds, and Phase 8 adds the tombstone's `validTo` and `{ type: 'deleted' }`.

Mutations run, each against `packages/resources/test/tombstone.test.ts` unless it says otherwise:

- End the tombstone 1 ms after its `validFrom` → the rows case reds, with four others.
- Leave the tombstone's `validTo` at the end of time → the rows case and both queries red.
- Take the version before a write as the last row closed at its moment → the live query keeps the resource.
- Drop the tombstone test from `#changes` → the live query keeps the resource.
- Skip the deleted check in the transaction → a row appears after the tombstone.
- Answer `conflict` for it → the refusal case reds on the error's type.
- Join `validTo` to `validFrom` in `#successorOf` → the seeded repeat is refused.
- Put `deleted = 0` back in `currentRowsSql` → the index's statement holds it.
- Keep an index by its name alone in `#matchIndexes` → the old statement stays.
- Drop the engine's mapping of `deleted` → the client's transaction ends `timeout`.
- Drop `!written.deleted` from recognition's put, then from its move → the deleter's own put, then move, is answered as a repeat.
- In the `each-transaction-gets-one-moment` limb, each on a fresh stack: drop the tombstone test from `#changes` → "the open list still holds the deleted Chat"; leave `validTo` at the end of time → "a fresh read of the list holds the deleted Chat"; answer `null` for a deleted resource in `Snapshots.read` → the Chat does not read back; answer `conflict` → the put is reported `use-server`.

### Phase 2 (2026-11-29)

For the human:

- **The Galaxy keeps an allow-list of its own, `wireClaims` in `galaxy.ts`, and this phase left it.** It writes onto a turn's round the claims each tool call ran under, as `sub`, `profileId` and `act`, with a JSDoc saying "Never `access` or `aud`". D6 removed the allow-list from a snapshot's `meta.recordedClaims`, and its reasoning reaches this one, but the phase names only `WireRecordedClaims`. A reader of a round now sees the round's own `meta.recordedClaims` whole and each call's claims cut down. Dropping `wireClaims` is a few lines. It needs Larry's word, since it puts a poster's `access` into a stored value.
- **A message names a value's field as `Deal.stage` and a meta path as `Deal.meta.validFrom`.** A filter writes `'value.stage'`, and every refusal that named `Deal.stage` before still does, so the text reads as the ontology declares the field.
- **A path under `meta.recordedClaims` compares as the kind of the value it is compared with,** a string, a number or a boolean, since no type declares it. It holds a value when it is any JSON value but `null`, an object included, so `{ 'meta.recordedClaims.act': null }` selects what a person wrote themselves.
- **A `meta.` path never counts as something an index can look up,** so a filter of meta paths alone needs `allowScan`, as DI20 says. `idx_Snapshots_written` could serve `meta.validFrom` alone. Nothing asks for that yet.
- **`Filter` is now exported from `@lumenize/resources` and its client entry,** so a page and the type test can name it.
- **`platform/AGENTS.md` teaches no filter, so it did not change.** `ontology.md` had two filter examples the phase did not list, and they are respelled with the rest.
- **The gate criterion's second half rests on an existing table.** `codegen-gate.test.ts` runs in Node and cannot load the Galaxy's module, so it asserts the finding and its line, and `ontology-landing.test.ts` already holds `decideLanding` to "a build with type findings is held unless the model previews it" for any finding.
- **`shared-lists-turn` is a flake of its time budget.** It failed in the named run with a timeout after 905 s, and passed alone with nothing changed, in 843 s. In the failed run the model answered the first post with a question and wrote nothing, so the scenario posted its answer and a second turn ran, which the run's bound cut off. Each passing run's one turn took 14 minutes, against the model's own 14-minute backstop, so the scenario has no room for the question it allows. The run that passed built its lists with `'value.'` filters and verified them. A follow-up outside this build: give the scenario room for both turns, or count the first turn's question as its answer.
- **This phase ran `drive.ts all --fast`, 66 of 66, and then the nine container scenarios it edited by name,** in place of the full registry: every scenario that spells a filter was edited, and the Docker-free ones are in `--fast`.

Retro notes:

- **Phase 1 committed `tombstone.test.ts` with type errors.** The package's `tsc` was last run before the test file was written, and vitest strips types. This phase's type check found them: an override whose parameter was typed `never`, and an op type imported from the wrong entry. Both are fixed here. The package's `tsc` now runs after every test file is written.
- **Typed keys did most of the sweep.** A script read each `TS2353` the type check reported for `Filter` and respelled the key at that position, 126 in `packages/resources`. A second script walked each object after `filter:` in source text, for the literals no type reaches: scenario code inside template strings, untyped test descriptors and the docs. It respelled 168 more, and twice it reached into an error message that quotes `filter: { typeName, nodeId, filter }`, which was put back by hand.
- **Four tests asserted the allow-list and now assert the whole record:** `query-once.test.ts`, `act-under-claims-of.test.ts`, `star-resources.test.ts` and `mint-narrower-token-payoff.test.ts`.

Close-out notes:

- ADR-016's Corollary still names `WireRecordedClaims`, which Phase 8 rewrites.

Mutations run, against `packages/resources` unless it says otherwise:

- Resolve a bare key as a value's field → the bare-key rows of `where.test.ts` red.
- Take any unknown `meta.` name as a column → `meta.foo` compiles.
- Skip the check of each segment under `recordedClaims` → the quoted path and the empty segment compile.
- Bind a boolean compared with a claim as text → "what an admin wrote" holds nothing, in SQLite and through real clients.
- Allow `meta.validTo`, then `meta.deleted` → each one's row reds.
- Count only a scalar as a held claim → "what a person wrote themselves" holds the agent's write too.
- Hand a reader a pick of `sub`, `act` and `profileId` → the two whole-record tests red.
- Leave the writer's note out of the refusal → the refusal test and the real-client test red.
- Warn on every subscribe, then never → the count of warnings is 2, then 0.
- Let a `meta.` path match an index by its last name → survived, so the same-named index case was added, and it reds.
- Widen `Filter`'s keys to `string` → five unused `@ts-expect-error` in `filter-keys.types.ts`, and the gate's bare-key finding goes.
- In `apps/nebula`: spell `#studioTabsOf`'s query by hand with `chat` → `TS2353` at that line; with the literal cast, four cases of `run-in-tab.test.ts` find no tab.

### Phase 3 (2026-11-29)

For the human:

- **The platform's declarations live in a new module, `apps/nebula/src/platform-types.ts`,** with the text the Galaxy writes as `src/_platform.d.ts`. The compile takes that text as its second argument and holds no copy.
- **Tests import the platform's text too.** DI23 says only the Galaxy's writer, `gen-validator-seeds.ts` and `fake-build.ts` import the constant. Nine test files import it as well, to hand to a compile they call directly or to hash a version they expect, since a test has no Workspace to read the file from. `fake-build.ts` reads the Workspace's file, as the job does, and so imports nothing. In `src/` and `scripts/` only the Galaxy and the seed generator import it.
- **The chat version is in a generated file of its own, `src/chat-version.ts`.** Clients import the version, and `validator-seeds.ts` holds the validator bundle, which no client should load, so the generator writes the version beside it and `--check` reds on either file. It is now `46cfdb04…`, where it was `chat-message-v7`.
- **The Galaxy no longer imports `isomorphic-git`,** whose `hashBlob` was its one use. `apps/nebula/package.json` still lists the dependency. Removing it changes the lockfile, so it is left for Larry's word. Removed 2026-11-30 on his word, with the lockfile; `apps/nebula` then passed 1438 with 2 skipped.
- **A row's `files` replaced its `types` everywhere,** the Resources test worker's hand-built rows included.
- **ADR-024's body is 12.6 KB against its 13 KB budget** with the definition and DI26's paragraph in. `workflow.md`'s line for the ADR carries the rule as a tripwire.
- **This phase ran five scenarios by name,** in place of a sweep: the two the phase names, `first-app-built`, `each-transaction-gets-one-moment` and `query-by-filter`. Phase 4 changes far more and sweeps `--fast`, as its criteria ask. All five passed, in a box image rebuilt from this phase's compile and type check.

Retro notes:

- **The tree id matched git on the first run,** for two files and for four with an empty one. A fifth probe with a non-ASCII file name did not match, and the name is the likely cause: macOS stores `é` decomposed, so git hashed another name than the test passed. It was not chased, since an ontology's file names are ASCII.
- **Three tests hashed the app's types with `git.hashBlob` themselves** and would have failed at run time only. A grep for the old hash found them before the suite did.
- **Every new test passed on first write here,** and every mutation the phase names reds its test.

Close-out notes:

- `tasks/nebula-pre-alpha-fast-follow.md` § *Item 27* now cites ADR-024 for the rule.
- `nebula-app-creates-its-nodes.md`'s Phase 3 extends `ontologyVersionOf` and the row's `files` to `src/ontology/`, as § *Relationships* says.

Mutations run:

- Hash the app's file alone in `#readOntology` → the stale-file build lands a version that is not the tree id of both files, and seven other dev-studio cases red.
- Hash the platform file as found, before writing it → the stale-file build reds, with seven other dev-studio cases.
- Write the platform's file only when it is absent → the stale-file build and the overwritten-file build red.
- Drop the hash check in `#land` → the job that compiled other declarations lands.
- Compare the raw path in `assertModelPath` → `src/./_platform.d.ts` is written.
- Have the compile union declarations of its own → `run-job.test.ts`'s row has the image's fields.
- Leave the platform's names out of `LumenizeOntology` → `store.resources._OrgNode` is a finding.
- Leave the bundle out of `chatVersionFiles` → the committed version is not the row's, and two bundles share a version.
- Reverse the tree's entry order, then hash a blob without git's header → the literals from git red.

### Phase 4 (2026-11-29)

For the human:

- **The Galaxy brings back a deleted node of its own at the delete, where the phase says "before a post".** A post is a Message created at `messages`, and a create at a deleted node is refused before it commits, so a restore that ran when a post committed would never run. The plane now tells its host of a node's write through the post-commit hook it already had, and the Galaxy undeletes `chat`, `messages` or `rounds` as soon as it hears one was deleted. The start still restores one left deleted. The criterion holds as written: a collaborator's `deleteNode(messages)` is followed by a post that lands, and `messages` gains one snapshot recorded as `system:<galaxy>`. The mutation that reds it is dropping the hook's restore, where the phase names `#buildTree`'s.
- **The client door's refusal is a thrown Error, not a resolved `TransactionError`.** The criterion says "resolve a refusal". The door throws before any op is read, with a message naming `client.orgTree` and `client.resources.invite`, since the call is a misuse and no per-resource answer fits it.
- **A delete writes 3 rows and an undelete 4.** The criterion says 4 for a create and 5 otherwise. A tombstone enters no index of current rows, and an undelete closes nothing, so those two differ, as the experiment's write table shows for a resource.
- **A host whose name spells no scope gets no root, and logs it at `error`.** `lmz.asSystemPrincipal` refuses such a name, and two existing tests construct hosts named `_platform` and `a.b.c.d.e` to exercise the response-leg gate. A throw from the plane's build would fail every call to the host, so `#ensureRoot` catches it. No page reaches such a host.
- **`setPermission` now refuses a tier that is none of the three, and an empty `sub`.** The `Permissions` table's `CHECK` did the first, and a grant keyed by `''` would be a key nobody holds.
- **The re-check of live queries at a delete is Phase 5's,** so the criterion that an admin's open query at a deleted node is sent `deniedNodes` is asserted there. Here the verdict itself is asserted: `evaluatePermissions` denies the deleted node to a dominion holder.
- **The two-admins case asserts the outcome, and its named mutation was not run.** Writing the tree through `Snapshots.transaction` is a rewrite, not an edit. The case sends both moves at once and requires one refusal and no loop.
- **The resources test host's ontology now declares `_OrgNode` and `_InviteStatus`,** as a copy of the platform's declarations, since `packages/resources` cannot import `apps/nebula`.
- **The foreign key from `Snapshots.nodeId` to `Nodes` is gone from the table's `CREATE`, and an object created before this build keeps it.** `Snapshots` changes in place until the wipe. On `test-nebula`, a long-lived object such as the sweep's shared app would refuse a node's insert, which Phase 9's deployed pass will show.

- **This phase ran `drive.ts all --fast`, 66 of 66, and `persona-tabs`, `node-invite-roundtrip` and `cast-from-a-tab` by name.** `cast-from-a-tab` failed once on the flake Phase 1's notes describe, with the same message, and passed alone.

Retro notes:

- **Only twelve of 1,422 nebula tests and three of 322 resources tests failed once the storage moved,** each a fixture reading the old tables, an expectation of the table set, or a case asserting a deleted node stays in the tree. The tree's checks and answers carried over unchanged.
- **A wiped host's first moment is now the root's.** The rebuild writes the root, which takes the first moment after the wipe, so `plane-wipe.test.ts`'s moment expectations moved by one.
- **A fixture keyed by `lmz.instanceName` broke when `onStart` began asking the plane for its ontology,** since no name is stamped then. It now reads the name the object was addressed by, as the Galaxy's own bundle id does.
- **Mutation found one survivor:** `undeleteNode`'s own permission check had no case, since every undelete in the tests was made by someone who held `write`. An outsider's refused undelete was added.

Close-out notes:

- `OrgTree`'s JSDoc for `nodesAtOrBelow` and `resolvePermission`'s, which said a deleted node is included and climbed through, are corrected.
- The wire's `getState()` and the tree's channel still answer `OrgTreeState`, derived by `orgTreeStateOf`, and `buildOrgTreeView` still accepts it. Both are labelled `TEMP` and go in Phase 6.

Mutations run, against `packages/resources/test/org-tree.test.ts` unless it says otherwise:

- Skip the comparison in `setPermission`, then `renameNode`, then `relabelNode` → the no-op case and the row counts red, each time.
- Leave `resources:oldestMoment` unset in the node's write → the catch-up on a host with only tree writes answers `readWhole`.
- Omit `label` from the root → the validator case reds.
- Close the latest row again at an undelete → the tombstone's `validTo` moves, and the row count for an undelete is 5.
- Write a live snapshot where a delete writes a tombstone → seven cases red, the write at a deleted node among them.
- Let `evaluatePermissions` admit a dominion holder anywhere → the admin's verdict at the deleted node is allowed.
- Drop the parent's slug check from `undeleteNode`, then the children's, then the cycle check → the clash case reds each time.
- Judge an op at the door by `op.typeName` alone → a `put`, `move` and `delete` of a node pass it.
- Skip `createNode`'s read of its id by key → a node is written over a Board's id, and two other cases red.
- Refuse a deleted old parent → the orphan cannot be moved.
- Stamp every node `''` → the node written after the install carries no version.
- Drop `undeleteNode`'s permission check → survived, so the outsider's refused undelete was added, and it reds.
- In `apps/nebula`: write the root outside `asSystemPrincipal` → `plane-wipe.test.ts` reds. Drop the restore from the Galaxy's post-commit hook → the collaborator's delete leaves `messages` deleted. Drop the undelete from the start's create → a tombstone left in storage is not restored.

### Phase 5 (2026-11-29)

For the human:

- **A catch-up can send a tab `null` for a resource it never held.** A resource that sat under the query's node at the moment the catch-up names, and no longer does, leaves as `null`, since a tab that was there needs it. A caller naming a moment by hand, from before a grant it now holds, is sent those ids with no value. The criterion says such a member "is sent nothing" at the node that left: no snapshot is sent, which the cursor case and the catch-up case each assert. An id is random and reads nothing by itself.
- **The mutation note for "a node created with resources" has no case that reds on it, and the undelete case carries it.** Whatever sits at a node created in the gap was written in the gap, so it enters by its own write however the earlier tree is built. A node with no row at the earlier moment matters when the tab's moment falls while the node was deleted, and `a node undeleted in the gap brings back what sat at it` reds when such a node is read as it is today.
- **A subtree entering that is past one page of values is answered `readWhole`.** The phase says a subtree of 2,000 todos "arrives as a message of moments and then pages". The 2,000 arrive as a message of moments and one catch-up page, and a subtree past 2 MB has the tab read the list again in pages, as a first read does. A catch-up's pages are cut by what was written, and nothing was.
- **A query at a node deleted while its tab was away is answered a denial in the catch-up,** where the query's compile would have refused it for naming a node the tree does not hold. The delete's own push denies a tab that was there, so both end the same, and the tab asks again once the node is back. The phase does not name this case.
- **Nothing a Client can do now reaches the check a commit's push makes of who still reads a query.** Every change that shuts a subscriber out, a grant, an edge, a delete, tells them itself and drops their row. The check stays, as the last guard before values are sent, and its test plants a row whose subscriber holds nothing, in SQL. Whether to keep a guard nothing reaches is Larry's call (`calibration.md` §2).
- **Three existing tests said an edge cut sends nothing, and now say what it sends.** `an edge cut sends the denial at once…` was `an edge cut sends nothing; the next commit sends the denial…`. The page-denial case reads the second page's own answer, since the cut's message would end the list denied either way. `.claude/rules/testing.md`'s canonical for a self-healing end state describes that test as it was, and Phase 8 corrects it.
- **The read check a streamed chunk makes is in the same place:** a row it would exclude has already been dropped. `child3-stream.test.ts` and `child3-targets.test.ts` cut an edge to leave such a row, and now hold the turn after its first commit and plant the row there. Planted before the turn, the row was dropped by the post's own commit ahead of any chunk, and the cases passed with the chunk's check removed.
- **The re-check reads every query row at a tree change,** in `Subscriptions.queryRowsAtNodes`, since no index leads with the node. A tree change is rare beside a write, and reads cost a thousandth of writes.
- **`tree-change-moves-lists` limb 4 reads the frames Bob's socket was sent.** His page holds the tree and works a denial out for itself, so the list's own state passed with the re-check removed.
- **This phase ran `tree-change-moves-lists` alone and under its mutations, `drive.ts all --fast`, 66 of 66, and `query-by-filter`, `persona-tabs` and `node-invite-roundtrip` by name, each passing.** The other container scenarios wait for Phase 9's full sweep.

Retro notes:

- **Every new in-lane case passed on first write, and the mutations then found some that could not fail.** No case put a list beneath a deleted node, and the live limb above. Both were fixed by adding the dangerous shape, not by changing the code.
- **One line was deleted on a mutation's evidence:** a catch-up skipped a resource already placed by its own write when it looked at nodes that left, which changed no answer. The same skip for nodes that entered is kept, with a case: without it a resource moved to an entering node is sent whole beside the version its patch was cut from.
- **The scenario's first run failed in its own setup:** an invite was the Star's first call naming the version, and needs the retry a first write gets while the install lands.
- **`resources.query` on a client answers no `moment`,** so a catch-up asked by hand takes its moment from a write or a read.

Close-out notes:

- The `it.skip` in `query-holds-its-result.test.ts` runs, and asserts the removal as well.
- Phase 4's deferred criterion is asserted: an admin's open list at a deleted node is sent `deniedNodes`, in `a delete takes a node's resources out of a list above it…`.
- `.claude/rules/testing.md` § *Tests must be capable of failing*, the self-healing canonical dated 2026-11-24, says a cut edge "sends the tab nothing". Phase 8 owes it.

Mutations run. Against `packages/resources/test/tree-change.test.ts`:

- Ask `read` at the query's node for a tree query → the query, the subscribe and the revoked member's case red. Read every `_` type as the tree is read → the `_InviteStatus` case reds, for the query and, separately, for the read by id.
- Ask `read` in `Snapshots.read` for a node → the read of a node and of a deleted node red.
- Read the tree's page through `idx_Snapshots_node` → the plan case reds. Apply the subtree to the page → the orphan is missing.
- Select a node's queries by the node, then test a node's write against the query's subtree → the orphan's relabel is not sent, each time.
- Check `read` before sending a node to its subscriber → the member is sent a denial.
- Require `allowScan` for a filter over the tree → the filtered read is refused. Apply the subtree in the catch-up → the orphan is not caught up.

Against `apps/nebula/test/test-apps/baseline/query-holds-its-result.test.ts`:

- Send a tree change no patch → the edge, the delete and the 2,000 cases red. Skip the re-check → the edge cut sends nothing.
- Count a node as entering, then as leaving, whatever it was before → the second path sends the list, each time.
- Find the changed node's ancestors in today's tree alone → an edge removed and a delete patch nothing. Find the nodes beneath it in today's tree alone → survived, so a member's list beneath a deleted node was added, and it reds.
- Read the tree before the change as it is after → no change patches anything.
- Skip the filter on what enters, then on what leaves → the stray Child is sent, each time.
- In a catch-up: take the earlier tree for today's → an edge removed and a node deleted send nothing. Take the page's tree for today's → the first of two pages brings what the second should. Drop the test against today's tree → the member is sent what was written at a node that left. Keep a node with no earlier row as it is today → the undelete brings nothing back. Send what entered as it is now → the first page carries a later version. Pass over one written since at a node that left → it is never taken out. Place a moved resource twice → it is sent whole. Count every node under the query as entering → older catch-up cases red. Skip the filter on what left → a stray Child is sent `null`.
- Read later pages through today's tree → the second page carries the row the edge brought. Read them through the earlier tree alone → the hand-built cursor is sent the Child at the node that left.
- Never answer `readWhole` → the list past one page is not read again. Refuse a query at a deleted node → the catch-up refuses.
- Send a chunk to every row of the query, checked or not → the two `child3` cases red, once the row was planted after the turn's first commit; planted before it, both passed.
- Skip the page's own denial → the page-denial case reds on the page's answer. Skip the push's own check → the planted row is sent values. Strip no message → no catch-up follows the 2,000.

Against the `/live` scenario `tree-change-moves-lists`, which collects each limb's failure:

- Send a tree change no patch → limbs 1, 3 and 5 red, 2 and 4 pass.
- Take a catch-up's earlier tree for today's → limbs 2 and 3 red, the rest pass.
- Skip the re-check → limb 4 alone reds, once it read the socket's frames; before that it passed.
- Find the changed node's ancestors in today's tree alone, then count every node as leaving → limbs 3 and 5 red, each time.

### Phase 6 (2026-11-30)

For the human:

- **A Star with no version pushes a tab nothing of its own any more.** The tree's old channel named no version, and some scenarios used a tree push as "a push from this Star" on a tenant Star that has installed none: `scope-hosts-its-clients`, `redeploy-strands-no-client`, `resubscribe-when-lost` and `forged-continuation`. They now use a Profile's push, which reaches a tab through its host's socket, or a roster's first answer, which a stale subscribe is still pushed. `redeploy-strands-no-client` runs deployed only and was changed without a run.
- **A denied list has its tab hold the tree, as before, and that is now a query row.** A test counting a tab's query rows sees one more, and the tests that counted say so.
- **`client.orgTree` gained `getState()` and `open()`.** The phase names a page's `getState()`; `open()` is how the factory holds the tree's query and how `answerRunRequests` waits for it, and it answers `undefined` for a client with no version. `NebulaClient.setTreeSource` hands the client the store's `_OrgNode` object, so `getState()` answers the page's own.
- **The first connection no longer restarts a read already under way.** The factory opens the tree's query before the page connects, and the first connection's restore then read the tree a second time, as it does any list opened before connecting. Found by the scenario's count of reads. The fix covers every query, so a list a page opens before it connects is read once too.
- **A store entry no query holds and nothing reads now leaves the store.** The store kept every entry a query had ever held, with its last value. That was harmless while pages walked a list by its handle's ids, and wrong once a page walks `store.resources._OrgNode`: a deleted node stayed, and after a `.dev` wipe so did every old node, which `cast-from-a-tab` found. An entry a component still reads is subscribed alone, as before, and leaves when that subscribe finds no such resource. The change covers every type.
- **A page walks the tree through `buildOrgTreeView`, and the docs say so.** An entry of `store.resources._OrgNode` can hold no value, after a read of an id the tree does not hold, or be a tombstone a page read by id. The view leaves both out. DI22's own example walks `Object.entries(store.resources._OrgNode)` and reads `n.value.grants`, which throws on the first kind.
- **`tierAt` reads `claims.aud` for dominion,** as the design says, so a caller passes the page's own claims. A token whose `aud` is absent holds no dominion there.
- **The docs' tree example draws no "Deleted" branch in this phase.** A deleted node is no longer in the tree, and the listing that shows deleted nodes is Phase 7's, which adds the branch back.
- **The API reference's sentence that an `orgTree` call hangs on a dropped socket was false and is gone:** the call is a `callAsync`, which survives a reconnect and rejects on its timeout.
- **`T-local-skip` in `scope-isolation.test.ts` failed once in the full run and passed alone three times.** `testing.md` § *Asserting on `@lumenize/debug` log output* names it as sensitive to load. A flake, and not from this phase.
- **`packages/resources/test/org-tree.test.ts`'s create-against-a-held-transaction case failed once under the whole suite,** before its fixture stopped holding a tree query on a host about to change version. It has passed in every run since.

Retro notes:

- **Most of the phase was readers.** The host and client changes were small, and about forty test, scenario and doc files read the old channel or its shape.
- **A scenario the build did not write counted a page's subscribes, and each page now holds one more query, the tree.** `query-catches-up` counts its own lists by hash now. The phase's `--fast` sweep found it.
- **Mutation found tests that could not fail:** `getState()` answering the view's own objects passed, since a chained edit of a node's `parents` changes no index the checks read. It is the node's next write that would persist it, so both copy cases now make that write. And nothing covered a node's writer hearing it on a one-node subscription.
- **A page reading `store.resources._OrgNode[id]` before the tree's query holds it subscribes that one node,** as any store read does, and is answered. A test waits on `client.orgTree.open()` instead.

Close-out notes:

- The `TEMP` bridge from Phase 4 is gone: `orgTreeStateOf`, `OrgTreeState`, `OrgTreeNodeData`, `EdgeKey` and `makeEdgeKey`, and `buildOrgTreeView` takes the node record alone.
- The tree half of fast-follow's Item 14 is closed by the channel going. The item's own text is Phase 8's.
- `orgtree-factory-autosubscribe.test.ts` became `tree-in-the-store.test.ts`, and `nebula-orgtree.test.ts` lost the cases about a channel of its own.

Mutations run:

- Open no tree query in the factory → the store never holds a node, and the frontend count stays 0.
- Let a local write under a `_` type through → the label changes and a transaction is sent, in both lanes.
- `tierAt` reading grants alone → the admin with no grant holds nothing. Reading the node's own grants alone → nothing beneath a grant.
- Answer `getState()` from the client's copies → it is not the store's object. Answer the view's own objects from the host's → survived twice, until both copy cases made the node's next write.
- Skip the ask-again after a step that changed the tree → a path added and a grant given reveal nothing. Open no tree for a denied list → the same cases red.
- Let the ask-again deny the tree's own query → a member with one grant loses the tree.
- Run a tab's code without waiting on the tree's query → every run waits the bound. Wait with no bound → the never-ready run never runs.
- Throw where a client with no version opens the tree → `open()` throws. Answer the tree's query whatever version it names → the stale page is never told.
- Leave the writer's tab out of a node's push → survived, since a query's push goes to its writer anyway. A one-node subscription's case was added, and it reds.
- Start every read again on the first connection → each page reads its tree twice.
- Keep an entry no query holds and nothing reads → the deleted node stays in each page's tree, and the unread row stays. Keep one whose own subscribe found no such resource → the pane's row keeps its value.

Against the `/live` scenario `tree-change-moves-lists`:

- Send the tree's entry in a message of its own → limb 6 alone reds: a change found the edge with no todos.
- Test a node's write against the tree query's subtree → limb 7 alone reds: the orphan leaves each page.
- Send every node at each tree change → limb 8 alone reds: the frame names every node.

### Phase 7 (2026-11-30)

For the human:

- **An app's own resources cannot be undeleted yet, so the undelete criteria are shown with tree nodes.** A transaction has `create`, `put`, `move` and `delete`, and every one of them answers `deleted` for a deleted resource. Only `undeleteNode` brings anything back. "A resource deleted and then undeleted is in no listing, one deleted twice is listed once" is asserted on nodes, through a listing of deleted `_OrgNode`. A `Deal`'s cases cover its delete, its node's edge and its node's delete and undelete. Decided 2026-11-30: undeleting an app's resource goes to the backlog, as a capability with its own design.
- **The criterion's mutation "skip the push-time check, and the revoked member receives the next delete" cannot red.** A revoke re-checks the listing's row at once and drops it, as it does a query's, so no row is left for the next delete to reach. The case asserts the denial at the revoke and silence at the next delete, and the mutation that reds it is skipping the grant's re-check.
- **A listing's rows are a query's, so no code of their own drains them.** A version change and a `.dev` wipe each end a listing through the lines that end a query, and both are asserted. The mutation "leave the new rows out of the wipe's drain" has nothing of its own to remove.
- **A catch-up of a listing reads it from its start where the tree's shape changed in the gap.** A listing follows today's tree, so working out which tombstones moved under or out of its node across a gap is the tree-as-it-stood logic again, for a read a page holds only while a branch is open. `readWhole` costs one page of tombstones.
- **A later page of a listing can carry a resource deleted after the read began,** which a subscriber's push then brings again as the same tombstone. A line that left those out changed no answer and was removed on its mutation.
- **`QueryDescriptor` gained `deleted?: true`,** set only by a snapshots read, so that a listing's row, hash, catch-up and re-checks are a query's. `query` and `subscribeQuery` refuse a descriptor that names it.
- **A delete now writes 4 rows where it wrote 3:** its tombstone enters `idx_Snapshots_deleted`, as the measurement before the first phase chose.
- **The mutation tool exits 1 when its table fails to load,** which reads as a survivor. Two mutations were recorded as surviving on a table with a broken string, and reran caught.

Retro notes:

- **The whole suite found what the narrow runs missed:** surface inventories in `resources-door.test.ts`, `scope-isolation.test.ts` and `galaxy-resource-surface.test.ts` list the door's members by name, and each needed the new ones, the second with a written reason a Star may reach it.
- **Every case but one passed on first write, and the mutations held:** each reds its own case. The one that did not pass assumed a host's version change would leave a `v1` client stale, where this lane's test host answers the version its source names.
- **The listing reuses a query's whole life,** so the phase's code is the read, the delete's and undelete's effect on it, and the door's two members.

Close-out notes:

- The docs' tree example draws "Deleted" again, as a branch that opens the listing when expanded.
- `experiments/experiment-tombstone-listing` has done its work: its index is in `Snapshots`' schema.

Mutations run, against `packages/resources/test/deleted-listing.test.ts`:

- Hold every tombstone whatever node it sits at → the Deal deleted elsewhere is listed, and an edge removed takes nothing out.
- Ask no `read` for a listing → the member with no grant lists the Deal.
- Accept any selector, then accept `deleted: false` → the refusal case reds each time. Let a query name `deleted` → `query` answers the listing.
- Drop a delete's push → the open listing never gains the Deal. Drop an undelete's → it keeps the node.
- Skip a grant's re-check → the revoked member is sent no denial.
- List every tombstone, latest or not → the undeleted node is listed, and the one deleted twice is listed twice.
- Catch up from any tombstone written in the gap → the node deleted and undeleted comes back.
- Leave a tree change out of the listings, then leave out only what left → the edge case reds each time.
- Start each later page from the first resource → the 3,000 never finish.
- Answer a listing whatever version it names → the stale page reads it. Hash a listing as its query → the two share a row.
- Carry no tombstone written after a read began → survived, and the line went.

Against the `/live` scenario `tree-change-moves-lists`, limb 9, the other limbs passing each time:

- Drop a delete's push → the deleted list never enters Bob's open listing.
- Send a listing's entry to every tab holding the tree → the page that never opened it is sent it.
- Drop an undelete's push → Bob's undelete leaves the listing as it was.

This phase ran that scenario and both suites. The sweep is Phase 9's, which follows a phase of prose.

### Phase 8 (2026-11-30)

For the human:

- **The ADR and vision edits want your hand.** `git diff ef9e9bd -- docs/adr docs/vision` shows them: ADR-004's Decision (a deleted resource has no current snapshot, the tombstone, a node is a resource), ADR-016's Corollary (a reader is sent the record whole), `auth.md` § *Attribution* with its *Today's code differs* note, and the row and paragraph of `_ai-security.md` that said no record had a durable home.
- **What the vision's note still calls missing:** a query over a resource's earlier versions, a durable home and a reader for the Registry's records (a membership invited, a session established), and the call's path, which is written nowhere.
- **The rule edits, one line each.** `security.md`: the `asSystemPrincipal` proof names today's calls by file, the client door's `transaction` refuses a type whose name starts with `_`, and a read of `_OrgNode` asks passage alone while every other type asks `read`. `mesh.md`: a Client's operations gain `querySnapshots` and `subscribeSnapshots`. `durable-objects.md`: `Snapshots` alone is the model of a table edited in place. `testing.md`: the self-healing canonical now says its test asserts the second page's own answer, since an edge cut sends the tab a denial.
- **The docs' `TransactionResourceResolution` block is now checked against source.** It had been `@skip-check` and lacked the `deleted` branch, which the code has had since the first phase. A changed name in the block reds the checker.
- **fast-follow's Item 14 had lost its tree half before this phase,** in the edit that planned this build. Its line on visitors named `subscribeTree`, which is gone, and now names the read rule.
- **Not touched:** `tasks/nebula-app-creates-its-nodes.md` still names `store.lmz.orgTree` or `OrgTreeState` on three lines, left to that file's own reread as § *Constraints* says.

Retro notes:

- **Most of this phase's docs had landed with their code.** Phases 6 and 7 changed `api-reference.md`, `coding-your-ui.md` and the platform guidance as they went, so the docs' work here was the tombstone a read answers and the `deleted` resolution.
- **A grep for the retired names over standing guidance** found the fast-follow line above and nothing else outside the file this build leaves alone.

Close-out notes:

- `tasks/backlog.md`: the rows on typed relationships, the cross-DO sweep, the bulk demo-data load, client-side DAG display and the queryable ADR-016 trail describe nodes as `_OrgNode` resources.
- fast-follow's Item 4 gains our own migrations of platform types, and a tenant Star's tree holding only its root until a publish.

Checks run:

- The handle pattern printed `DI27` and `Phase 3` from a scratch file, then printed nothing but test data (`'D2'`, `'B2'`, `C2`) over the lines this build added to source.
- `grep -rnE "store\.lmz\.orgTree|OrgTreeState" website/docs/nebula apps/nebula/platform` prints nothing; the same pattern prints three lines in `tasks/nebula-app-creates-its-nodes.md`.
- `grep -rnE '\.asSystemPrincipal\(' apps/nebula/src packages/resources/src` prints the calls `security.md` names: three in `galaxy.ts`, two in `resources.ts`.
- `node scripts/check-prose.mjs` passes on each changed ADR, rule and vision file, after one bullet of `security.md` this phase lengthened past 185 words was split. NUL and NBSP counts are zero.
- Mutation: `tombstone` renamed in the docs' resolution block fails `check-examples`.
- `npm run test:doc` passes with 191 examples, `platform-embed-drift.test.ts` passes on the regenerated embed, and `studio-guidance-loop` passed 6 of 6 limbs locally.

### After the last phase: the verifier panel (2026-11-30)

One read-only verifier per phase read Phases 1 to 8. Each finding below was checked against the code before anything changed.

Fixed, each with a test and a mutation that reds it:

- **A paged catch-up never removed a resource at a node that left the query's node, where the resource was deleted or moved away after the first page's moment** (Phase 5). The first page looked only among current rows at such a node, and a later page read the resource through a tree the node had already left, so the tab kept it. The page now also looks among what was written after its moment. `query-holds-its-result.test.ts` holds both cases.
- **A restore after a `.dev` wipe or an install skipped a query whose read was under way,** on any tab that had never reconnected (Phase 6). Phase 6 had made the first connection's notice skip such a read, by counting connections. A host that had dropped the query's row then never pushed that list again. The skip now applies only to the first connection's own notice.
- **A catch-up could register a query naming `deleted` as anything but `true`** (Phase 7). `deleted: 1` hashed as the plain query and was stored under its hash, where the row was read as a listing for every tab holding that query. The door now refuses a catch-up whose query names `deleted` in any form but a snapshots read's, and the client's own `query` and `subscribeQuery` refuse one before sending.
- **The rebuild's `EXPLAIN` ran on a copy of the statement** (Phase 4). The source now exports `CURRENT_NODES_SQL`, and the test explains that.
- **`reparentNode(child, P, P)` wrote a snapshot identical to the last** (Phase 4). It now writes nothing, as a grant at the tier held does.
- **The store dropped an entry the page had subscribed to itself,** outside any component, when a query let go of it (Phase 6). The entry now stays while that subscription holds.
- **`message-roundtrip` asserted that `access` does not ride a snapshot.** Phase 2 made it ride, and the scenario is a container one that no `--fast` sweep ran. It now asserts `access` and `aud` equal the writer's token's.
- **Text left false:** `chat-ontology.ts`'s header on bumping a label by hand, `subscriptions.ts`'s count of kinds, `ROOT_NODE_ID`'s JSDoc, `doCatchUp`'s JSDoc, two orphaned JSDoc blocks in `client-resources.ts`, the docs' `deleteNode` and `undeleteNode` lines and `meta.recordedClaims` line, `coding-your-ui.md` on tombstones in a slice, `security.md` on what the factory refuses, ADR-004's "tile time", the backlog row's `childIds`, and fast-follow's `git.hashBlob`.
- **The docs' deleted-nodes example is now run by `for-docs.test.ts`** and checked against it.

For the human:

- **A host that keeps its version never rebuilds an index built under the old `deleted = 0` condition** (Phase 1's third criterion). An install of the version a host already runs returns before it matches indexes, and the test installs another version. A page read names its index, so on such a host an indexed read would fail with `no query solution` until the next build installs a new version. Every Star a test or scenario reads is created fresh, and `durable-objects.md` § *Initialization* says an object that predates an edit keeps its old shape until the wipe. The test's name and comment now say what it shows. A fix would be to match indexes when the constructor runs, which costs one read of `sqlite_master` per start.
- **Seven doc blocks this build added or edited are still `@skip-check`,** against Phase 8's criterion: the signatures of `subscribeSnapshots`, `querySnapshots` and `tierAt`, the `_OrgNode` shape, and the Vue examples `tree.ts`, `DeletedBranch.vue` and two beside them. The page's other signatures and Vue examples are `@skip-check` too, and only a person may approve one. The grep for retired names is the only check on them. Decided 2026-11-30: they stay `@skip-check`, like the page's others, for `/doc-example-audit` to take with the whole page.
- **`OrgTree.getState()` on the host answers each node as `{ value }`, and a page's answers its store entries, which also carry `meta`.** Code shared by an app's hook and a page that reads `meta` would see it only on a page. Decided 2026-11-30: the host answers `meta` too (§ *After the hand-off: the host's `getState()` carries each node's `meta`*).
- **`client.resources.querySnapshots` throws at the call for a bad selector, though it returns a Promise for a good one.** `subscribeSnapshots` throws the same way, as `subscribeQuery`'s version check does. Moved 2026-11-30: Larry asked for one rule across every Client method, which is `tasks/nebula-client-resolves-its-outcome-or-rejects.md` and ADR-026.
- **No test type-checks a component that names `_OrgNode` on the build box's disk path.** The codegen gate test passes the platform's types in, so the box's own read of that file is exercised only by a real build. Left 2026-11-30: `checkVueSfc` reads the file from disk for every component of every real build, so each container scenario in the sweep runs that read, and a missing or malformed file fails them all.
- **`edit_file`'s own refusal of the platform's file has no test.** Both write tools go through `writeSource`, which the test drives. Left 2026-11-30: `edit_file` has no refusal of its own to test, since the refusal is `writeSource`'s.
- **The tree's snapshots are validated in tests against a copy of `_OrgNode`'s declaration** in `packages/resources/test/test-worker.ts`. Nothing compares it with `apps/nebula/src/platform-types.ts`. Closed 2026-11-30: the test Worker compiles the real declarations (§ *After the hand-off: a snapshot's meta is a platform type*).
- **A filter on `meta.recordedClaims` compares by the operand's kind,** so `{ 'meta.recordedClaims.access.scopeAdmin': 1 }` matches a stored `true`. Decided 2026-11-30: a claims path is typed (§ *After the hand-off: a filter on recorded claims compares by the claims' own types*).
- **`redeploy-strands-no-client` now witnesses a Profile push, where it witnessed the plane's own push.** No scenario shows the plane's subscription rows surviving a redeploy, and it runs only deployed with `HARNESS_REDEPLOY=1`. Deferred 2026-11-30 (Larry): what a redeploy should do to subscriptions waits for migrations, since a new ontology version may have to drop them all and have each Client subscribe again. The backlog holds it.
- **Stale text in files this build does not own:** `tasks/reference/nebula-dev-flows.md` describes a version as a blob hash, and `tasks/on-hold/wire-merge-patch-sync.md` places `PLATFORM_RESOURCE_TYPES` in `ontology-compile.ts`. Fixed 2026-11-30 in both files.

- **`dev-star-follows-the-build` counted 5 rows where a `.dev` Star now holds 6.** The count of rows a new version's validator refuses covers every live row, and the tree's root node is one since Phase 4. It is a container scenario, so no `--fast` sweep had run it. Its limb now expects 0 of 6 and 2 of 6.

Mutations run on the fixes:

- Look only among current rows at a node that left → both new catch-up cases answer an empty patch.
- Skip a read under way at any restore → no read is sent again.
- Accept any `deleted` in a catch-up, then accept a listing with a filter → the forged case reds each time.
- Let the client's `query`, then its `subscribeQuery`, name `deleted` → neither throws.
- Name `idx_Snapshots_written` in the rebuild's statement → the hint's assertion reds.
- Let a move to the parent held write → a fourth row.
- Drop an entry the page subscribed to itself → the store loses it.

### Phase 9 (2026-11-30): the local half

- **Suites on the fixed tree:** `packages/resources` passed whole, and `apps/nebula` passed 1438 with 2 skipped, up from 1436 by the two catch-up cases the panel's fix added.
- **`drive.ts all`, locally, Docker scenarios included:** 81 of 82 passed in 53.9 minutes, with `redeploy-strands-no-client` and `deploy-cuts-a-turn` parked as deployed only. The one failure was `dev-star-follows-the-build`, on the count above. With its expectation corrected, `--rerun` ran it alone and it passed. That is a wrong expectation fixed, not a flake.
- **An earlier sweep, stopped when the panel reported,** had failed `message-roundtrip` on its first scenario, which is the stale assertion above.

### Phase 9 (2026-11-30): the deployed half

`deploy-test.sh` printed that the test Worker matched `HEAD`, then at `acd729f`. `/_version` also answers `dirty: true`, because other sessions' uncommitted files sat in the checkout at the deploy. For the same reason the harness kept no verdict, so `--rerun` ran the whole list again.

- **The first run of the build's scenarios passed 32 of 33** in 75.7 minutes at two at a time. `studio-codegen-rest` failed its count of `delivered in place` lines: 1065 logged for 1141 chunks.
- **The second run passed 29 of 33.** `studio-codegen-rest` failed the same count, 315 for 494. `tree-change-moves-lists`, `waiting-posts-answered` and `cast-from-a-tab` had passed the first run and failed this one, with nothing changed.
- **`tree-change-moves-lists` is a flake.** Its limb 2 counted one `subscribe` line for the tree and none for the list, where each query logs one. It passed the first run and a third, and failed the second. A dropped log line would explain it, and I did not confirm that.
- **`studio-codegen-rest` never passed deployed.** `tasks/backlog.md` already holds this limb as one that deployed log delivery drops lines under, since 2026-10-14. The turn completed in both runs. This build changed one line of the scenario, in Phase 2, and not this limb.
- **`cast-from-a-tab` failed twice running, and its limb was wrong.** Limb 3 asserted that no Deal titled `Initech pilot` remained after the wipe. The turn had added that Deal to the cast's steps, as the skill asks, so the rebuild after the wipe made one of the same title under a new id. The limb now compares the Deal's id.
- **`waiting-posts-answered` failed twice running on the order of its `took up` lines.** The scenario read the first one in the capture's order, and a deployed capture holds lines in the order they arrived. The scenario now orders a turn's lines by their timestamp. I inferred the cause from the code and did not see the capture's order, since the run keeps only its last 400 lines.
- **Both repaired scenarios then passed deployed and locally.** Neither repair has a mutation shown red: each failure needs a model's choice or a late log line that I cannot arrange.
- **`redeploy-strands-no-client` and `deploy-cuts-a-turn` passed,** run alone with `HARNESS_REDEPLOY=1`. `/_version` matched `HEAD` afterwards.
- **A certificate pack was left behind in more than one run,** which the harness reports as a failed cleanup. The standing `certificate pack delete failed` issue is the same failure.

**Workers Issues since the deploy began (06:25Z) hold new ones, and all come from Galaxies that October's runs left behind.** A scanner fetches a page on `www.first.test-1014-…` or `www.g18.test-1015-…`, the Galaxy wakes, and its `onStart` builds the plane over tables in the shape they had then:

- `the root could not be written`, 94 times: `Snapshots` there has no `recordedClaims` column.
- `tree setup failed`, 94 times: the root node is absent, which follows from the line above.
- `no such column: typeName` in `new Subscriptions`, 4 times, uncaught, so that Galaxy does not start.

`durable-objects.md` says an object that predates an edit keeps its old shape, which no run reads. That holds for runs. A scanner does read them, and each read raises issues until the wipe.

**For the human, from this half:**

- Whether the left-behind test Galaxies should be deleted, or their issues listed as standing in `scripts/issues.mjs`. Decided 2026-11-30: listed as standing (§ *After the hand-off: the issues from old test hosts are standing*).
- `studio-codegen-rest` cannot pass the wipe gate's deployed pass in its present form. The backlog row names two forms that survive a dropped line.
- `tree-change-moves-lists` limb 2 counts log lines the same way, and can fail deployed for the same reason.

### After the hand-off: a host matches its indexes at its first read (2026-11-30)

Larry decided the first item teed up: a host that keeps its version must not wait for the wipe, since the wipe removes today's stale hosts and not the gap. How an index's statement is compiled changes with a deploy, which installs nothing.

- **`#ensureFacet` matches the host's indexes when it loads the installed row from storage,** once each time the constructor has run, before any read can name an index. It costs one read of `sqlite_master` and writes nothing unless an index differs.
- **It is not in the constructor,** because matching needs the row, and the row carries the validator bundle. A host that starts for a page fetch would load it for nothing.
- **The install keeps its own match.** Without it three tests red, each asserting a host's indexes right after an install, before any read.
- **Mutation:** drop the match from `#ensureFacet` → the new test in `tombstone.test.ts` reds alone, with `no query solution`.
- **This closes the panel's note above on Phase 1's third criterion.**
- **Runs on this tree:** `packages/resources` passed 354, `apps/nebula` passed 1438 with 2 skipped, and `drive.ts all` passed all 82 it runs locally in 44.2 minutes. It is not deployed: `test-nebula` still runs the commit before it.

### After the hand-off: a tool call's claims are stored whole (2026-11-30)

Larry decided the Phase 2 item on `wireClaims`: each tool call's claims go onto its round whole, as a snapshot's `meta.recordedClaims` holds them.

- **`wireClaims` is gone from `galaxy.ts`.** `CallClaims` is now `RecordedClaims`, and `Round`'s declared `claims` gained `access` and `aud` as optional fields, so the chat ontology's version changed and its seed was generated again.
- **The `took up` log line carries them too,** `access` and `aud` included. Neither is a secret under `critical.md`.
- **The tests that asserted the cut-down shape were the reds:** three in `waiting-posts.test.ts`, which now assert `access` and `aud`. Jennifer's `access` names her Universe with the admin bit, and Austen's the Galaxy alone. That stands as the mutation: the old code fails those three.
- **`waiting-posts-answered` limb 6 asserted the old rule** and now asserts that both fields are present.
- **Runs on this tree:** `apps/nebula` passed 1438 with 2 skipped, and `drive.ts all` passed all 82 it runs locally in 52.4 minutes. It is not deployed.

### After the hand-off: the host's `getState()` carries each node's `meta` (2026-11-30)

Larry decided the panel's item on the two `getState()` shapes: the host answers `{ value, meta }` for each node, as a page's store does.

- **The host reads it from storage at each call.** `Snapshots.currentNodeSnapshots()` reads the current `_OrgNode` rows through `idx_Snapshots_orgNodes` and builds each with `snapshotOfRow`, the projection every other reader uses. The view that permission checks read still holds values alone, so no check pays for `meta`.
- **The copy the old `getState()` made is gone with its reason.** Nothing answered is the view's own object, since each call parses its own rows. The test that chains `splice` onto an answered node's `parents` still passes.
- **`OrgNodeEntry.meta` is typed `SnapshotMeta`** in place of an open record, and a cast in `client-resources.ts` went with it.
- **Mutation:** answering `{ value }` alone from the host reds the new test in `packages/resources/test/org-tree.test.ts`, alone. That test compares the host's answer with the row's `validFrom` and writer, and then with the page's own `getState()`.
- **One test asserted the old shape and went red:** the root-node case in `apps/nebula/test/test-apps/baseline/org-tree.test.ts`. It now also asserts that the root's `meta` records the Star's system principal.
- **Runs on this tree:** `packages/resources` passed 355. `apps/nebula` passed 1437 with 2 skipped and that one red, and the file passed 56 of 56 after its fix. `drive.ts all` passed all 82 it runs locally in 57.3 minutes. It is not deployed.

### After the hand-off: the issues from old test hosts are standing (2026-11-30)

Larry first said to delete the Galaxies that raise the new Workers Issues, and there turned out to be none to delete. He then agreed to list the issues as standing and to put the cause in the backlog.

- **§ *Phase 9: the deployed half* calls them Galaxies that October's runs left behind, and that is wrong.** The test Worker's Registry held 9 universes, all from 2026-11-30. The issues come from Galaxy Durable Objects with storage and no Registry row.
- **A scanner's request builds them.** The Worker's page step forwards any Star-tier host to its app's Galaxy without checking that the app exists, and `onStart` builds the plane. Workers Logs named 155 distinct old test hosts in nine hours, all over plain `http`, some under labels a scanner made up.
- **Inferred, not observed:** a teardown deletes all of a Galaxy's storage, so the old-shape tables were most likely built by such a request after each teardown, by October's code.
- **`scripts/issues.mjs` lists the issues as standing on `test-nebula`,** and says which occurrence would still be a finding.
- **`tasks/backlog.md` § *Other Nebula backlog* has the row** for a page request that builds tables for an app nobody registered. It is outside this task.
- **Nothing was deleted, and nothing can be from outside:** a scope's deletion goes through its Registry row.

### After the hand-off: `studio-codegen-rest` asks for one in-place line (2026-11-30)

Larry chose to give the limb a form that survives dropped log lines, counting from the tab's side. That form does not exist, and the recommendation that offered it was not checked first.

- **A tab cannot tell how a chunk reached it.** `dispatchEnvelope` hands the same envelope to the Galaxy's own door or to a stub of it, and the tab receives the same frame either way. The Galaxy's `delivered in place` line is the only witness.
- **The limb now asks for at least one such line** for `handleStreamChunk` at the tab's address, waits up to a minute for it, and prints the count beside the chunk count. One branch decides how every chunk to an address travels, so one line shows which way it went.
- **Mutation:** sending `handleStreamChunk` through a stub fails the limb, with 651 chunks at the tab and no line. As is, a local run read 424 lines for 424 chunks.
- **Not yet run deployed in this form.** `tasks/backlog.md`'s row on the two log-counting limbs says so, and `delete-from-its-own-page`'s limb is unchanged.
- **`tree-change-moves-lists` limb 2 reads log lines too** and failed one deployed run of three. It is not changed here.

### After the hand-off: a filter on recorded claims compares by the claims' own types (2026-11-30)

Larry asked that a filter on `meta.recordedClaims` behave as one on a value field does, and it now does.

- **`fields.ts` holds a table of the claims' fields:** `sub`, `profileId`, `aud`, `access.authScope`, `access.scopeAdmin`, and the `act` chain, whose own `act` is the same table, so `act.act.sub` resolves at any depth. The table's type is derived from `RecordedClaims`, so a field added, dropped or given another kind there fails to compile here.
- **The untyped comparison is gone:** `ResolvedField.untyped`, `kindOfOperand`, and the check that each segment is a plain name, since only a name the table declares now reaches SQL.
- **What a filter is now refused for:** a field the claims do not have, a path past a string, `scopeAdmin: 1`, `aud: 5`, and an order comparison on a boolean. `{ …scopeAdmin: true }` compiles to the SQL it did before.
- **`$exists` asks for the field's own JSON type** in place of "anything but null", as a value field's does.
- **`{ …scopeAdmin: false }` matches no row,** because the claim is left out when it is not true. An optional value field behaves the same way, since both compile `$eq` to the same comparison, and the docs now say to write `{ $exists: false }`.
- **Mutations, each caught by `where.test.ts`:** `scopeAdmin` typed as a string; an unknown name passed through as a string; a path allowed past a string; any JSON value counted as present. Two more were caught by the type-check: `aud` typed as a boolean, and `aud` left out of the table.
- **`website/docs/nebula/api-reference.md` names the fields** and the refusals, and `platform-embed.ts` was generated again from it.
- **Runs on this tree:** `packages/resources` passed 362, `apps/nebula` passed 1438 with 2 skipped, and `drive.ts all` passed all 82 it runs locally in 61.8 minutes. It is not deployed.

### After the hand-off: a snapshot's meta is a platform type (2026-11-30)

Larry asked why meta's types were held in a table in the query engine when the platform's other types are compiled into the ontology, and said one way is wanted unless there is a reason for two. There was none, so the section above is superseded in mechanism: its refusals stand, and its table is gone.

- **`_SnapshotMeta` is declared with the platform's types,** beside `_OrgNode` and `_InviteStatus`: a snapshot's node, type, version and moments, and its recorded claims. It is compiled into every ontology and hashed into every ontology version (ADR-024), so a later change to meta is a new version, and each snapshot already records the version it was written under.
- **The `act` chain is a type alias that names itself, `_ActLink`.** An interface named in a field is read as a reference by id, and the chain is nested. The compiler follows an alias eight levels, so a filter reaches about that far down the chain and refuses a deeper path. The compiler did not change.
- **`fields.ts` keeps no types for meta.** `CLAIM_FIELDS`, its mapped type and the kinds in `META_COLUMNS` are deleted. A `meta.` path walks `_SnapshotMeta` with the walker a `value.` path uses, and the engine keeps only where each field is stored: the columns, and `recordedClaims` as plain JSON.
- **The declarations moved to `packages/resources/src/platform-types.ts`,** exported as `@lumenize/resources/platform-types`, a module with no imports. `apps/nebula/src/platform-types.ts` re-exports them and still builds a Workspace's `src/_platform.d.ts`. The plane's test Worker and its query fixture compile the real text, so the hand-kept copy of `_OrgNode` this file listed as uncompared is gone.
- **`test/platform-types.test.ts` ties the text to `SnapshotMeta`.** A table typed from that interface fails to compile when it gains or retypes a field, and the test fails when the declaration disagrees with the table.
- **An ontology compiled before this refuses a `meta.` filter** by a message saying to build the app again. A `value.` filter on it still compiles.
- **A refusal reads differently:** `Deal.meta has no field "recordedClaims.acess"`, the walker's wording for a value's field.
- **`_SnapshotMeta` is an interface, so an ontology lists it as a type** though no resource is written under it. A query naming it compiles and finds nothing. Nothing in `apps/nebula/src`, the container or Studio's UI lists an ontology's type names.
- **Every ontology version changed.** The chat ontology's seed and `chat-version.ts` were generated again.
- **Mutations, each caught:** the check for a missing `_SnapshotMeta` removed; an unknown name passed through as a string; a path allowed past a scalar; any JSON value counted as present; a column's kind taken from the engine. In the declaration: `aud` dropped, `scopeAdmin` a string, `act` required. `SnapshotMeta` given a field the table lacks was caught by the type-check.
- **Runs on this tree:** `packages/resources` passed 367, `apps/nebula` passed 1438 with 2 skipped, and `drive.ts all` passed all 82 it runs locally in 59.0 minutes. It is not deployed.

### After the hand-off: the deployed pass for the commits since `acd729f` (2026-11-30)

`deploy-test.sh` printed that the test Worker matched `HEAD`, then at `6bc33ca`, at 22:21Z. It was the first deployed contact for everything in the sections above, a new ontology version on every host among them. The harness kept no verdict, since other sessions' uncommitted files sat in the checkout.

- **The first run of the build's scenarios passed 23 of 33** in 73.2 minutes, two at a time. `studio-codegen-rest` passed in its one-line form, its first deployed pass, and `tree-change-moves-lists` passed.
- **All ten that failed passed a second run against the same deploy, with nothing changed,** in 34.1 minutes. Each is therefore a flake or a failure to start, and none is counted as a pass that cancels its failure:
  - `dev-tab-frame`, `persona-tabs`, `node-invite-roundtrip` and `query-by-filter` never started: `wrangler tail test-nebula never showed an event`, within 15 seconds.
  - `claim-lifecycle` died on `TypeError: fetch failed`, and `dev-star-follows-the-build` on a timeout with no assertion reached.
  - `resubscribe-when-lost` limb 2, `rounds-as-they-land` and `cast-from-a-tab` each failed an assertion about the order of what happened, and are flakes. I did not find the cause of any of the three.
  - `scope-teardown` counted a `teardown failed` line that belonged to another scenario's deletion. It now counts only its own operation's. It then passed deployed. The repair has no mutation shown red, since it needs another run's deletion to fail inside its window.
- **That `teardown failed` line is the standing one the backlog has held since 2026-10-15:** *Durable Object reset because its code was updated*, here 31 minutes after the deploy, on a Galaxy `first-app-built` had made after it.
- **Workers Issues since the pass began hold no new issue.** Two recurred, both first seen in October: `scope-deleted`, every teardown's ordered abort, and the `teardown failed` above. The redeploy scenarios then raised a further pair, each seen twice and first on 2026-11-20: `Durable Object reset` and `fire-back transport to __handleResponse failed`, at 00:24Z, when `deploy-cuts-a-turn` cut a turn by deploying. That is the cut the scenario makes, and it passed.
- **`redeploy-strands-no-client` and `deploy-cuts-a-turn` passed,** run alone with `HARNESS_REDEPLOY=1`, and each redeploy printed that the Worker matched `HEAD`. In the first, one tab's socket stayed open and the other reconnected and was told to subscribe again.

## Phase Retro

Written 2026-12-01 at the close-out, from each phase's retro notes and what the hand-off and the deployed pass found.

### What did we learn?

- **A delete as a tombstone covering no time takes `deleted` out of every current-row condition.** A statement that reads only what `idx_Snapshots_node` holds is answered from the index alone, and the storage change broke few tests: twelve of 1,422 in `apps/nebula`, each a fixture or an expectation of the old tables.
- **A type alias that names itself carries a nested chain through the ontology compiler with no compiler change.** `_ActLink` reaches about eight links, which let a snapshot's meta become a platform type.
- **A count of log lines cannot be trusted deployed.** `studio-codegen-rest` counted one line for each chunk and never passed there, and `scope-teardown` counted a line that another scenario's deletion wrote on the shared Worker.
- **Old test hosts on `test-nebula` are read by scanners.** A page request for a host nobody registered wakes its Galaxy, which builds the plane over tables in an old shape and raises an issue each time.
- **A Durable Object can be reset for a code update half an hour after the deploy.** It happened to a Galaxy made after the deploy, during a teardown. A host that started on the old version fits, and nobody confirmed it.
- **`callAsync` accepts `onErrorOnly`,** and a call sent that way can only time out.

### What did we struggle with?

- **Each hand-off answer that changed source took a sweep of its own,** about an hour each, and there were several. The answers could have been applied with their suites and swept once at the end.
- **A recommendation offered an option that could not be built.** Counting `studio-codegen-rest`'s deliveries from the tab's side was recommended and chosen, and a tab receives the same frame either way.
- **The recorded claims' types were written as a table in the query engine,** when the platform's other types are compiled into the ontology. Larry asked why there were two ways, and the table was deleted the same day.
- **A diagnosis was stated before it was checked.** The new issues were first put down to Galaxies "left behind by October's runs", when the Registry held none of them and scanners were waking Galaxies it never listed.
- **Two decisions were written into a task file as Larry's before he had made them,** and moved back to open questions when noticed.
- **A scripted edit cut a declaration in half.** It looked for the first `];` and found the one inside `parents: _OrgNode[];`. The damage showed at once and was redone from the committed file.
- **The first phase committed a test file with type errors,** since vitest strips types and the package's type check had last run before the file was written.

### Did any tests fail unexpectedly?

- **Scenarios the build had not written, and that no `--fast` sweep runs.** `dev-star-follows-the-build` counted five rows where a `.dev` Star now holds six, the root node being a resource. `message-roundtrip` asserted that `access` does not ride a snapshot, which Phase 2 changed. Both are container scenarios.
- **`query-catches-up` counted a page's subscribes,** and each page now holds one more query, the tree.
- **Ten of 33 scenarios failed the last deployed run and passed a second with nothing changed.** Four never started because the log tail did not attach, one lost its connection, one timed out, three failed an assertion about order with no cause found, and one was the `scope-teardown` defect above.
- **Mutation found tests that could not fail in most phases,** each time because a fixture was in the safe shape: no list beneath a deleted node, every undelete made by someone who held `write`, a copy check that no index reads.

### Impact on follow-on work

- **A child task goes ahead of the next one in the plan.** `nebula-client-resolves-its-outcome-or-rejects.md` and ADR-026 came from a hand-off item here, and land before `nebula-app-creates-its-nodes.md`, whose file they edit: `createNode` becomes `ensureNode`, and its hook's `transaction` rejects where it resolved a kind.
- **Every ontology version changed** when a snapshot's meta joined the platform's types. That is free before the wipe.
- **New backlog rows:** a page request for an unregistered app building a Galaxy's tables, what a redeploy does to subscriptions, undeleting an app's own resource, the revert flash that is documented and not built, and two deployed limbs that count log lines.
- **`mesh-1-alpha.md` gained Item 12,** on what a call between nodes returns and throws.
- **Seven doc blocks stay `@skip-check`,** for `/doc-example-audit` to take with their pages.

### Process changes

Proposed five, and Larry kept two on 2026-12-01:

- **Applied, `/build-task` § *Hand off*:** an answer that changes source is committed with its package suites, and its sweep is the closing one. The skill already said the closing sweep comes after the last answer; the added clause stops a per-phase sweep being read into each answer.
- **Applied, `live-scenarios.md` § *Reading the Worker's logs*:** a check that a line is absent counts only lines carrying an id its own run minted.
- **Declined:** checking each alternative is possible before offering it, since it is rare and caught at once; reading a platform shape from the ontology's field map, as fitted to one case; and a `/write-task` line on Decisions rows and links, since it is rare and review rounds catch it.

## Non-goals

- **A person reading the tree's past,** who granted what and when, and undoing a change by writing an earlier snapshot back (§ *Beyond this task*).
- **An undelete op for a resource other than a node,** and a moment or a range in the snapshots read, which [on-hold/nebula-resource-history-r2.md](../on-hold/nebula-resource-history-r2.md) holds.
- **A retention rule for node snapshots,** and migrations of any kind: until pre-alpha's wipe, the wipe resets every Star.
- **A tree control component,** and chat as a capability any app can add.
- **Changing who may add an edge, or folding Bob's revoke into `addEdge`:** Larry weighed both on 2026-11-29 and kept the two explicit calls, since the grants sit on two nodes.
- **`publish()`,** which fast-follow's Item 4 holds, so no tenant Star installs a version in this build.
- **A cold host answering a permission check before it builds its view, the client handing a page its patched view, and the first read answered from the view,** each waiting until its cost is noticed.
