---
vocabulary:            # the key is the name this file uses; the list holds the names it rejects
  subscription: [member]
  view: [screen]
---

# A tab subscribes in batches, and each batch brings it to one moment

**Status:** Built and archived 2026-12-18. Its line is in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md) § *Shipped*, and § *Build notes* records the build. Pass 2 was written on 2026-12-17, after Larry read Pass 1 whole that day. Larry answered Q4 the same day, as D37. He also dropped the Gateway's report of a lost connection and the random wait (D38), which added Phase 4. Stage 2 ran the same day, in a session of its own, and its findings are applied. Larry decided the ones Pass 1 left open: the reply stream still checks each reader (D39), and nothing from before the deploy is carried (D40). The file is ready for `/build-task`. It builds as row RM329 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md), first of the rows before the first invite, where Larry moved it on 2026-12-17. It builds after [a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md), which is built. § *Current state* and B1 to B6 were checked against the code on 2026-12-17. `/build-task` checks them again.

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q2 is the second question asked, wherever it sits. A gap is an item removed or answered. In a decision's cell, `(was Q2)` names the question it answered, and `(was D8)` a decision it replaced.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code.
- `Q` is an open question, and `D` a decision.
- `F` is a review finding not yet resolved.

A **tab** is one `NebulaClient`, as the code says. A **host** is the mesh node a tab subscribes at, such as the Star `acme.crm.tenant1`, and it has one timeline. The **tab's moment** at a host is the moment everything it holds from that host is as of. A **subscription** is one thing a tab subscribes to at a host, and the host keeps a row for it: a query such as the open deals under a node, or one resource by id. A query is subscribed through `subscribeCurrent`, `subscribeLatest` or `subscribeDeleted`, and each call writes its own clause into the filter, such as `'meta.deleted': true`. So a type's deleted resources are a query too, and a batch names a query by that filter alone. A **batch** is one `sync` call that names a list of subscriptions. It names each one as **added**, when the tab has no copy of it and the host reads all of it, or as **held**, when the tab has a copy as of its moment. A **message** is what a host sends a tab after a commit that touched something the tab subscribes to, `{ moment: '108' }`. A roster's own message is named as such wherever it appears. A **reaper** is the host's code that removes a tab's rows after a send to that tab failed. It is no part of a view's own unsubscribe. A **roster** is the list of who subscribes to a query right now, such as who is in a chat. A tab watches one with `subscribeCurrentSubscribers`, a call of its own that no batch names.

A **node**, with no other word, is a node of a host's orgTree, such as `sales`. A Star or a Galaxy is a **mesh node**. The tab's **own host** is the mesh node that holds its socket, and any other host it subscribes at is a **second host**.

A batch's **end moment** is the host's latest moment when the host reads the batch's first page. A **page** is what one `sync` call of a batch answers, and a batch that fits one page is one call. A subscription's **entry** in a batch's answer names the resources that entered or left it, or what DI8 answers for it. A **view** is what a person has open in the app, such as the deals view, and it is never called a page here. A **step** is one change to what the tab holds, made in one synchronous run, so a view never shows half of it. A subscription the tab adds **joins** when its whole read is applied in a step, and the tab then holds it as of its moment.

A moment is always a full ISO string (ADR-011). The examples write only its milliseconds, so `105` stands for `2026-12-09T15:04:50.105Z`.

## Objective

**A tab sends one `sync` whenever it adds a subscription at a host or falls behind there. The call names every subscription the tab holds at that host, and the tab's one moment there. Its answer brings every subscription it names to one later moment. The message a host sends after a commit carries only that commit's moment, and tells the tab it is behind.**

An example. A tab opens a deals view on the Star `acme.crm.tenant1`. The view shows a list of open deals and a list of the person's tasks. It also shows a form on deal `d1`, which it subscribes to by id.

| | Today | After |
|---|---|---|
| The view opens at `106` | Three calls: `subscribeCurrent` twice and `subscribe` once. Each answer joins the tab on its own. | One `sync` names the three subscriptions as added. Its answer is as of `106`, and joins in one step. |
| A commit at `108` changes `d1`'s amount and adds a task, so it touches both lists | The host writes a `QueryMoments` row for each list. Each list's entry in the tab's message names the moment of that list's last push. | The host writes nothing to order its messages, and builds no patch. The tab's message names `108` and nothing else. The tab then sends one `sync` that names the three subscriptions as held at `106`. Its answer brings both lists to `108`. The `QueryMoments` table goes, since the host has one timeline and the tab one moment on it (D4). |
| The socket drops, a send at `109` fails, and the tab reconnects at `112` | One `catchUp` names each list at `108` and `d1` at the version it holds, `101`. A catch-up that lands before the reaper of the send at `109` writes no row, and the reaper then drops all three. | One `sync` names one moment, `108`, and the three subscriptions as held at it. `d1` carries no version of its own. The reaper of the send at `109` has removed the tab's rows, so the call writes each again. § *The flows* has the order where the reaper lands after the call. |

The examples in this file share the Star's timeline below. An example that adds a moment says so, and the Galaxy's moments start with `2`, since each host has its own timeline.

| Moment | What happens on the Star `acme.crm.tenant1` |
|---|---|
| `101` | `d1` is written, the version alice's tab first reads. |
| `106` | A commit lands that touches nothing alice's view shows, and her tab opens the deals view just after it. |
| `108` | Bob changes `d1`'s amount and adds a task. |
| `109` | A commit touches her lists while her socket is down, and its send to her tab fails. |
| `112` | A commit lands that touches nothing she holds, and her tab reconnects just after it. |

Later examples go on from it, and each names the moments it uses:

| Moment | What happens |
|---|---|
| `113` | Alice edits `d1`. |
| `115` | A commit changes a deal. |
| `116`, `160` | Deal `d2` moves to the `finance` node, then back to `sales`. |
| `120`, `140`, `170` | `d1` changes. |
| `150` | The `west` node moves under `sales`. |
| `175` | One transaction writes 3 MB of deals. |
| `180` | The host's latest, for a tab that was away since `108`. |

A few examples branch from that timeline, and no other example assumes them. Carol removes alice's `read` on the tasks node at `110` in one and at `185` in another, and grants it again at `130`.

## Context

[a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md) made a tab hold everything from a host as of one moment. Its catch-up names everything the tab holds there. One read of the host's timeline then brings all of it to a later moment. Its D3 kept parts of the older model. A gap is still noticed for each query on its own, and a catch-up names each subscription with its own moment.

Larry then set the next step.

- **On 2026-12-09: a host has one moment for a tab,** the same for every subscription the tab holds there, and a catch-up is something one batch call does (D4).
- **On 2026-12-10: a message from the host carries only a moment,** and the tab learns what changed from a batch, even for one resource it subscribes to by id (D2). That is the model of Resource Events, [modelcontextprotocol/ext-events#19](https://github.com/modelcontextprotocol/ext-events/pull/19), whose event names what changed and carries none of it.

- **On 2026-12-14: the tab applies a batch's whole answer in one step,** after its last page. Everything a tab holds from a host is then as of one moment at all times (D24).
- **On 2026-12-15: a batch brings each changed resource once, and a page ends anywhere.** The first follows from the second: nothing is applied page by page, so a page need not end at a moment. A whole read in the same batch carries its own resources whole besides (D31). A batch's values and the tree's shape are as of its end moment, and its checks of grants are as of now (D25, D26, D32).

D2 removes what the per-query chain was for. The chain lets a tab notice a message it missed before it applies the next one. With D2 the tab applies no message, so a missed one only delays its next batch (C1).

These things stand in the way:

- **B1. Each subscription carries its own moment on the wire.** `CatchUpRequest` names a query with its own `moment` and a resource by id with its own `validFrom`. Each query's entry in a message names that query's `previousMoment`. `#startsCatchUp` compares it with the moment the tab holds that query at.
- **B2. That chain costs a write for each live query a commit touches.** Before it sends, `#fanOut` reads the query's `QueryMoments` row and writes it again with `setLastPushMoment`, for each touched query on every commit.
- **B3. What a view opens reaches the host one subscription at a time.** A query's first page is a `subscribeCurrent`, `subscribeLatest` or `subscribeDeleted`, and a resource by id is a `subscribe`. What the tab already holds is a `catchUp`. So a view that opens three subscriptions makes three calls, and each is paged and answered on its own.
- **B4. A catch-up that lands before a reaper loses its rows.** A catch-up writes a subscription's row only where the host holds none, or where the caller's `sub` or admin verdict differs. `removeAddress` then drops every row of the address that is no newer than the failed send. On one host that order is all but closed, since the Gateway records the loss and fires the failed send back in one call. On a second host that a view's store addresses, that host's reaper and the catch-up are separate calls.
- **B5. A message carries the change, built in the commit.** `#fanOut` checks each subscriber's read of what the commit wrote. It builds each touched query's patch with `patchOf`, and puts each resource subscribed by id in the message whole. A message past `PUSH_BYTES` goes out with each query's moment alone, and so does a query whose patch throws. So a tab learns of a change from the message or from a catch-up, and the catch-up runs only for a large commit or a bug.
- **B6. A catch-up's page ends at a moment, and is a small catch-up of its own.** `doCatchUp` sums each written version's stored size, and ends a page at the first moment past `QUERY_PAGE_BYTES`. A resource that changed in several pages' spans comes on each. A query whose moved resources pass the budget is read whole.

The sections that follow say what a batch names, how its answer is paged and applied, and what becomes of each part the last build made.

## Goals

1. **One moment for each host on the wire.** A batch names the tab's moment, and its answer names the moment it ends at. Today each subscription carries its own (B1).
2. **A commit writes no row for a query it touches.** Today it writes one `QueryMoments` row for each (B2). A commit still writes the host's latest moment, one write however many queries it touches, as today.
3. **Subscriptions asked for in the same tick go in one call.** Today each subscription is a call of its own (B3). A view adds and drops subscriptions for as long as it is open, as its components come and go, and DI6 walks through a route change.
4. **A tab whose rows a host removes has its connection closed, and its next connection sends a batch.** Today a catch-up that lands before a reaper loses its rows, and nothing tells the tab (B4). A roster's row goes with the rest, so the tab then sends `subscribeCurrentSubscribers` again for each roster it watches (DI11).
5. **The message a host sends a tab after a commit carries a moment and nothing else.** Today it carries each change, and carries moments alone only as a fallback (B5).
6. **A batch's values are as of one moment, however many pages carry them.** Today each page of a catch-up is as of its own end (B6).

## Relationships

- **Builds on [the-store-answers-in-values.md](the-store-answers-in-values.md), built and archived 2026-12-10.** Its store sits over the Client's subscribe methods, and this file keeps their signatures (DI6).
- **Follows [a-tab-is-caught-up-to-one-moment.md](a-tab-is-caught-up-to-one-moment.md).** It reverses that file's D3 (D4), and takes the reaper race that its § *Build notes* sent here.
- **Rows of [roadmap-backlog.md](../roadmap-backlog.md) this build closes or leaves.**
  - **Closed by it:** RM206, since every new connection sends a batch (DI4). RM226, since a send that throws no longer fails the write (DI9). RM81 narrows to the agent's reply stream, the one reader of a row's admin verdict (D39).
  - **Left, with the row updated:** RM70, RM99, RM203 and RM219. So are RM221, RM222, RM227 and RM261. Each row says what this build changes for it.
- **Comes after [a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md), built 2026-12-17.** It made a type's deleted resources a query whose filter names `'meta.deleted': true`, and removed the listing. So a batch here names queries and resources by id, and a deleted deal enters or leaves a query as any resource does. This file builds on what it left:
  - **A resource's latest version at or before a moment,** read by key and tested against a query's clause, in `#asLatest` and `#versionAt`. A batch reads each changed resource this way at the tab's moment and at the end moment (D25, D31).
  - **A one-time read as of one moment across its pages.** Its cursor carries the moment the read began. A batch's whole read is that read, begun at the end moment.
  - **Its rule for the tree's shape,** which a batch takes too (D32).
- **Comes before [roadmap-backlog.md](../roadmap-backlog.md), row RM326,** whose narrow windows sit in code this file replaces. The build's close-out checks each window against the new code and updates the row.
- **Takes in [roadmap-backlog.md](../roadmap-backlog.md), row RM325.** A reconnect does subscribe again, which answers the row's question. The `catch-up answered` log line its limb counts goes with `catchUp`, so the phases rewrite each scenario that counts it (F8).
- **Compared with `../resource-webhooks-on-events/tasks/events-carry-only-the-moment.md`,** which revises the Resource Events proposal, [modelcontextprotocol/ext-events#19](https://github.com/modelcontextprotocol/ext-events/pull/19). That file followed D2 here on 2026-12-10, and compares the two designs as of 2026-12-12. The two agree on one moment for a timeline (D4) and one net change for each resource (D5). D5 and D6 here answer that file's Q7(b) and Q10. They differ on pages: here a page ends anywhere, since the tab applies a batch in one step (D24, D25). § *Beyond this task* has Larry's reversal of the proposal's R14 to match.

## Current state

Built already on the Client, in `client-resources.ts`, each with its fate:

- **Carried over: the tab's moment for a host,** `#moment` on `MeshNodeResources`. A batch now names it.
- **Carried over: the step and its order.** A message, a first read's join and a catch-up apply in the order they were queued. A read or a catch-up under way puts off every message behind it.
- **Left behind: `#holdOwnCommit` and `#ownCommits`** (D17). The writer's tab is now sent its commit's message (DI9).
- **Carried over: the public `resources.subscribe`, `subscribeCurrent`, `subscribeLatest` and `subscribeDeleted`,** each returning its handle at once.
- **Kept: the count of failed catch-ups,** which stops the Client with `OutOfSyncError` at `CATCH_UP_FAILURE_LIMIT` in a row. A refused page and a timeout while connected each count, a dropped socket does not, and a batch whose step is applied sets it back to zero (D24).
- **Adapted: `#firstRead`, `#sendSubscribe` and `#catchUp`.** Each puts its subscriptions in the next batch instead of making a call of its own.
- **Kept: the one step `#runCatchUp` applies after its last page.** A batch's answer is applied the same way (DI5, D24).
- **Left behind: the Gateway's report of a lost connection, `subscriptionRequired`, and `onSubscriptionRequired`** (D38). The Client sends one batch at each host on every new connection, with each roster it watches and each transaction in flight (DI4). `MeshClient` sends every live profile subscribe again on every new connection too.
- **Adapted: a write refused as stale,** which waits for the batch the refusal starts, as it waits for a catch-up today.
- **Left behind: the random wait,** `SHARED_CAUSE_SPREAD_MS` (D38).
- **Left behind: each query's own moment,** `QueryEntry.moment`, and the comparison of `push.previousMoment` with it in `#startsCatchUp`.
- **Left behind: the step's split between a message it applies and a message that starts a catch-up,** `step.missed` and `step.momentsOnly`. Every message starts a batch (DI7).

Built already on the host, in `resources.ts`, `subscriptions.ts` and `query-hash.ts`:

- **Carried over: the one-time reads,** which are `read` and the `query` calls, such as `queryCurrent` and `querySnapshots`.
- **Adapted: `#sendMessages`.** Every tab a commit touches is sent the same message (DI9).
- **Adapted: `#fanOut`.** It still finds the rows of what a commit touched. It builds no patch, checks no subscriber's read, and no longer skips the writer's tab (DI9). `patchOf` stays for the batch's pages. *(The build removed `patchOf` too: the batch's pages build each patch through `#netChange`.)*
- **Adapted: `#recheckGrant`.** It finds the same rows and sends each the commit's moment, where it sends a denial today (DI9).
- **Adapted: the `Subscriptions` rows.** A row loses `subscribedAt` (DI4). A query's row keeps `sub`, `profileId` and the admin verdict, which is renamed `dominionOverHost` (D39). A resource's row loses `sub` and the verdict, and the table's `CHECK` constraints change to match. The table gains an index by address, `idx_Subscriptions_clientAddress`. A batch reads the tab's rows through it, where a catch-up reads every subscriber's row of each query it names today, and the reaper removes through it, where it scans the table today.
- **Adapted: the reaper,** `removeAddress(clientAddress, sentAt)`. It loses its `sentAt` argument. It removes every row of the address, and has the tab's connection closed where it removed any (DI4, D34).
- **Adapted: the notice after an install or a wipe,** `#notifyStale`. The host still removes every row with `Subscriptions.clear`, and now has each tab's connection closed (DI4, D23, D34). The build renamed the method `clearAll`. `OntologyStaleError`'s `notice`, `decideStale`'s `restore` and the notice's branch of `handleResourceUpdate` go.
- **Carried over: the roster,** `subscribeCurrentSubscribers`, a call of its own outside `sync` (DI11).
- **Adapted: `doCatchUp`'s read of the timeline,** one read of `idx_Snapshots_written` for each type, merged by moment. It reads from the tab's moment, sends each resource once, and ends a page wherever the budget falls (D25).
- **Carried over: `#readsQuery` on each page** (D26). `#readSubtree` is carried over too, and it says which nodes a page reads (D32). The `today.has(node)` half of `doCatchUp`'s `isUnder` goes.
- **Left behind: the whole read of a query whose moved resources pass a page's budget,** `movedBytes > QUERY_PAGE_BYTES`. They fill pages (DI3, D27).
- **Adapted: the rule for writing a row.** A batch writes a row where the host holds none, and removes each row of the tab's that it does not name (D18). A catch-up writes one today where none is held or the claims differ.
- **Left behind: `unsubscribe` and `unsubscribeQuery` on `ResourcesRequests`,** and the Client's calls of them (D18). `unsubscribeCurrentSubscribers` stays, with the roster.
- **Left behind: `QueryPush`, `ResourceDeniedPush`, `PUSH_BYTES` and `momentsOnly`.** `PushMessage` keeps its `moment` alone.
- **Replaced: every subscribe entry on `ResourcesRequests`, and `catchUp`,** by one `sync` (D13). The subscribe entries are `subscribe` for a resource by id, and `subscribeCurrent`, `subscribeLatest` and `subscribeDeleted` for a query. The Client's public `subscribe` methods keep their names. `CatchUpRequest`, `CatchUpPage` and `SubscribeAnswer` go with them.
- **Left behind: the `QueryMoments` table,** with `lastPushMoment`, `setLastPushMoment` and `#dropMomentIfUnused`.

## The flows

These diagrams show the model from first principles, and § *Design intent* specifies it. A row is the host's record that a tab wants to hear of a commit: the tab's address and what the subscription covers. A row holds nothing that decides access. A batch's claims ride its call.

**A view opens, then a commit lands.** The batch's answer needs nothing stored about the tab. The commit sends only its moment, to every address with a row that covers what it touched.

```mermaid
sequenceDiagram
    participant A as alice's tab
    participant S as Star acme.crm.tenant1
    participant B as bob's tab
    A->>S: sync { deals whole, tasks whole, d1 whole }
    Note over S: reads at 106, writes a row for each
    S-->>A: the three, as of 106
    Note over A: applies them, moment 106
    B->>S: transaction, d1's amount and a new task
    Note over S: commits at 108, finds alice's rows that cover them
    S-->>B: committed at 108
    S-->>A: { moment: 108 }
    A->>S: sync { moment: 106, deals, tasks, d1 }
    Note over S: each row is there already, so it writes nothing. It reads 106 to 108 under the call's claims
    S-->>A: d1 as a patch and the new task, ends at 108
    Note over A: applies it, moment 108
```

**A grant is removed.** A change to a node is a commit like any other, so it reaches the tabs the same way. Each page of the batch checks access under its call's claims, against the tree as it stands (D26). This flow is a branch: the examples after it go on as if carol had not removed the grant.

```mermaid
sequenceDiagram
    participant A as alice's tab
    participant S as Star acme.crm.tenant1
    participant C as carol's tab, an admin
    C->>S: remove alice's read on the tasks node
    Note over S: commits the node at 110, finds the rows under it
    S-->>A: { moment: 110 }
    A->>S: sync { moment: 108, deals, tasks, d1 }
    Note over S: alice no longer reads the tasks node, so that row goes
    S-->>A: tasks answered with deniedNodes, ends at 110
    Note over A: the task list shows readError
```

**The socket drops, and a send from a second host fails late.** The tab sends a batch at every host on each new connection, which covers the usual order: the reaper runs, then the tab reconnects and its batch writes the rows again. This diagram shows the other order. The Star reports the failed send to the Galaxy as one call, and alice's batch after she reconnects is another, so the batch can land first. The reaper then removes a row she believes she holds. So a reaper that removed any row has the tab's connection closed (D34). The Galaxy asks the Star, which holds alice's socket. Her next connection sends a batch at every host, as every connection does. The Star's rows were never removed here, so its batch writes nothing.

```mermaid
sequenceDiagram
    participant A as alice's tab
    participant S as Star acme.crm.tenant1, which holds alice's socket
    participant G as Galaxy acme.crm, a second host the view reads
    Note over A,S: alice's socket drops
    G->>S: { moment: 209 } for alice
    Note over S: no socket past the grace period
    A->>S: reconnects
    A->>S: sync { moment: 108, deals, tasks, d1 }
    Note over S: each row is there, so it writes nothing
    A->>G: sync { moment: 207, ... } through the Star
    Note over G: its row is there, so it writes nothing, and answers to 209
    S-->>G: ClientDisconnectedError for the send at 209
    Note over G: the reaper removes alice's row
    G->>S: close alice's connection
    Note over A,S: the Star closes her socket with 4408
    A->>S: reconnects
    A->>S: sync { moment: 108, deals, tasks, d1 }
    A->>G: sync { moment: 209, ... } through the Star
    Note over G: writes the row again, and reads from 209
```

## Design intent

- **DI1. A batch carries one moment, the tab's moment at that host. No subscription in it carries a moment or a version of its own** (D4). The moment is the one `#moment` keeps. The host keeps no moment for the tab and no claims for it (DI4), and reads neither to answer.
  
  - **C1. A message that never arrives delays a change and loses none.** The tab's moment moves only when a batch's answer is applied (DI5, DI7). That batch includes every subscription the tab holds at the host (DI2), and its answer brings every one of them to the batch's end moment (DI3).
    - **Say the message at `109` never reaches alice's tab, as in the timeline.** The tab stays at `108` and shows her lists as they stood then. Its batch on the reconnect at `112` names `108`, and brings the change at `109` with everything else from `108` to `112`.
    - **A missed message is a failed send, and a failed send ends in a new connection.** The Gateway closes a socket still open after one, and every new connection starts a batch at every host (DI4). A second host's message goes through the tab's own host, so the same Gateway closes the socket when the Galaxy's send fails. So the tab does not wait on a later commit to catch up.
- **DI2. A batch names every subscription the tab holds at a host, each as added or held** (D7). A tab that subscribes at a Star and at a Galaxy sends a batch at each, with its moment there. An added subscription is one the tab has no copy of yet, and the host reads it whole. A held one gets the changes after the tab's moment. On the wire an added one carries `whole: true`, and a held one carries nothing more:

  ```ts
  // The reconnect in § Objective's table. The field names are the build's to settle.
  { moment: '2026-12-09T15:04:50.108Z', subscriptions: [
    { query: openDeals }, { query: myTasks }, { resourceId: 'd1' },
  ] }
  
  // A component then mounts and adds the contacts list
  { moment: '2026-12-09T15:04:50.112Z', subscriptions: [
    { query: openDeals }, { query: myTasks }, { resourceId: 'd1' },
    { query: contacts, whole: true },
  ] }
  
  // The message a commit sends
  { moment: '2026-12-09T15:04:50.115Z' }
  ```
  
  - **The tab sends a batch when it adds a subscription, and whenever it is behind.** It is behind on every new connection, after every message a commit sends it (DI7), and after a write refused as stale. A host that removed the tab's rows closes its connection (DI4), so that case is a new connection too.
  - **A batch for an added subscription names the held ones too, so a commit in flight cannot be lost.** Take the second batch above. The tab holds the two lists and `d1` at `112`, and a commit at `115` changes a deal while its message is still on the way. A component mounts and adds the contacts list. The batch names the contacts list as added and the other three as held at `112`. It ends at `115`, so the deals list gets the change, and the message at `115` then starts nothing. A batch that named only the contacts list would move the tab to `115` with the deals list still at `112`. The message at `115` would then start nothing, and the deal's change would never arrive.
  - **Naming a held subscription writes its row only where the host holds none (DI4),** so a batch costs no write in the usual case. In § *Objective*'s table, the view's opening names three subscriptions as added, and the reconnect names the same three as held at `108`.
  - **The tab's own commit names nothing whole** (D17). The host sends the writer's tab the commit's message as it sends any tab's (DI9), and the batch that follows brings the change as a patch from the tab's moment. Say alice's tab is at `112` and her edit to `d1` commits at `113`. Her view shows the edit at once. The tab's copy of the host's `d1` stays as of `112` until that batch's answer is applied, which brings `d1` at `113` with the fields the host's `@default` filled.
  - **A resource a refused write named, which the tab holds by no subscription, is read once in the batch.** The host answers it whole and writes no row for it, as a catch-up does today.
- **DI3. A batch ends at one moment, the host's latest when it reads the first page, and its answer comes in parts in a fixed order.** A subscription the tab holds gets every change after the tab's moment, up to the end moment. A subscription the tab adds is read whole as of the end moment. The tab applies nothing until the last page (DI5), so a page's end means nothing on its own (D25). DI7 says what a commit after the end moment does.
  
  - **A batch's values are as of its end moment, and every page checks grants as they stand when the page is read** (D26). The call's claims say who asks, and today's grants say what they may read. A query's page is answered only where the caller reads the query's node now.
    - **The tree's shape is the end moment's** (D32). A resource is in a query where its node sat under the query's node at the end moment. A node that has since left stays only where the caller holds `read` at it now. Say the `west` node leaves `sales` at `190`, after a batch that ends at `180` began. Its later pages still bring `west`'s deals to a caller who reads `west`, and the commit at `190` sends a message whose batch takes them out. This is the rule a one-time read has, in `#readSubtree`.
    - **A grant removed while a batch runs is honored on the next page.** Say a batch ends at `180`, and carol removes alice's `read` on the tasks node at `185`, before the batch's third page is read. That page answers the task list denied. The tab has applied nothing yet, and in its step a denial wins over the tasks the first pages brought, so alice never sees them.
    - **A grant gained while a batch runs waits for a later batch.** The first page answered that list denied, so no later page names it, and the subscription has ended on the Client (D19).
    - **A resource comes with a value only where an admitted subscription holds it at the end moment.** A query holds it where it sits in the query's result then, under D32's rule. The tab holds it by id where the caller reads the node it sat at then (D16). A resource that left every subscription the tab holds comes as its tombstone where it was deleted at a node the caller reads now. Otherwise it comes only as an id, in the entry of each query it left. Say `d7` leaves `sales` for `finance` at `150` and is written there at `160`, and alice reads `sales` and not `finance`. Her open-deals list's entry names `d7` as left, and nothing of `d7` at `160` arrives.
    - **A moment the caller makes up buys nothing.** The tab hands the end moment back with each later page, so a caller can name any moment. Say alice sends a call a week after `185` that names an end moment of `180`. The host checks her `read` on the tasks node now, and answers denied. A caller who does hold `read` now gets old values at nodes they may read today, which `querySnapshots` gives them too. So the host does not sign what it hands back (D32). The host refuses an end moment later than its latest, or earlier than the tab's moment.
    - **A tab's moment the caller makes up buys nothing either (Claude).** A patch says which fields changed since its base, so a caller who names a moment when `d2` sat in `finance` would learn which of its fields were the same back then. Where a resource's version at the tab's moment sat at another node than its version at the end moment, the host checks `read` at the older node too. Where that check fails, the resource comes whole.
  - **The host keeps nothing between pages.** Every read is as of the tab's moment or the end moment, and both ride every call. So the loop is the tab's, the values on a page never depend on when it is read, and a batch that fits one page is one call.
  - **The first page does what happens once in a batch.** It names the end moment. It writes and removes the tab's rows (DI4), and sends a roster where its subscribers changed (DI11). It answers each subscription that brings no changes: one denied, one refused, and a held query that is to be read whole (DI8). A later page names only the subscriptions the first page admitted, and says which of them it answered as read whole. The host reads no row on a later page, and checks access on each subscription that page names.
  - **The parts come in this order, and the tab asks for each page with what the last one handed back.** A page carries what fits, so one page can hold the end of one part and the start of the next.

    | Part | What it brings | Its order | What the tab hands back |
    |---|---|---|---|
    | Resources by id | Each resource the batch names by id, as its net change, and each resource a refused write named, whole | Resource id | The last id it got |
    | Written resources | Each resource written in the span that a held query holds at the end moment, as its net change, and an id for each that left one | Moment, then type, then resource id | The moment, type and resource id of the last write the host read |
    | Moved resources | Each resource that entered or left a held query because a node moved | Resource id | The last id it got |
    | Whole reads | Each added subscription, and each held query read whole | The batch's order of subscriptions, then each read's own order | The subscription, and that read's cursor |

  - **A resource comes as a patch where the tab held it at its moment, and whole otherwise.** The tab held it where it sat in a held query's result at the tab's moment, or where the tab holds it by id. The patch runs from the host's version at the tab's moment to its version at the end moment, as today's catch-up builds one (D25). A resource that entered a query comes whole where the tab held it in no other subscription, since the tab then has no copy of it. So does a resource the host holds no version of at the tab's moment, as after a wipe of a `.dev` Star.
  - **Each changed resource comes once in the parts before the whole reads, as its net change** (D5, D25). Say a second tab of alice's has been offline since `108`, and its batch ends at `180`. `d1` changed at `113`, `120`, `140` and `170`. It comes once, as one patch from `108` to `180`. In § *Objective*'s example, `d1`'s new amount at `108` comes once, for the deals list and the form alike.
  - **A whole read carries each of its resources whole, one an earlier part brought included** (D31). It is the one-time read whose cursor carries the moment it began, begun here at the end moment (C2). Both copies of such a resource are as of the end moment, so they agree, and the cost is the bytes of the second.
  - **A subscription's entry names only the resources that entered or left it, and may ride any page** (D31). The tab collects each subscription's entries across pages. In its one step it finds each id among the resources that every page brought. In § *Objective*'s example the deals list's entry names nothing, since `d1` stayed open. The task list's entry names the new task as entered.
  - **Resources by id are read by key, and never from the timeline** (D31). The host reads each as of the tab's moment and as of the end moment, and sends its net change where the two differ. It checks `read` at the node each sat at as of the end moment, and answers one the caller cannot read denied, with no value (D16). An `_OrgNode` asks passage alone (`security.md`). A tab that holds only `d1` then costs no read of every `Deal` written since. The written and the moved parts pass over a resource the batch names by id, which they tell from the batch's own list. They still name it in a query's entry where it entered or left.
    - **A resource a refused write named comes in this part, whole** (DI2). The tab holds it by no subscription, so the host writes no row for it and gives it no entry. Where the caller cannot read the node it sat at as of the end moment, it comes marked denied, with no value (Claude), and the tab rolls the write back with nothing to show in its place.
  - **Written resources come in the order they were written, and the host counts nothing ahead.** At a resource's first write after the tab's moment it builds the resource's net change, and adds the bytes it built to the page. It passes over the resource's later writes.
    - **C5. The host can tell a resource's first write in the span with one read by key, and keeps nothing to do it.** The read asks for the resource's earliest version after the tab's moment. A write whose moment is later than that one is passed over. Within one page the host reads so once for each resource, and a resource whose writes fall on several pages costs that read on each. Every write in the span is one row read from `idx_Snapshots_written`, whether it is sent or passed over.
    - **The tab hands back the moment, the type and the resource id of the last write the host read.** A page can end among the writes of one moment, so the moment alone would not say where the next page starts.
    - **C6. `idx_Snapshots_written` already orders one moment's writes by resource id.** Its key is `(typeName, validFrom)`. SQLite adds to each index of a `WITHOUT ROWID` table the columns of its primary key that the index lacks. Here that is `resourceId`, so each type's read seeks past the cursor. Today's catch-up already merges one read for each type by moment, through `WRITTEN_SINCE`.
  - **Moved resources follow the written ones, in order of resource id** (D27). Say the `west` node moves under `sales` at `150`, and its 400 deals enter alice's open-deals list, though nothing wrote them. The host finds them from the tree at the tab's moment and at the end moment, as `doCatchUp` does today. Both moments are the same on every page, so the set is too. A resource written in the span came with the written ones, and is passed over here by one read by key.
  - **A delete and an undelete need no form of their own, and the gap between them never shows.** A resource that ends the batch's span as a tombstone comes as that tombstone, where the caller reads the node it was deleted at. One that began the span in the gap after a tombstone, and ends it as a version, comes whole. One deleted and undeleted inside the span comes as a patch from its version at the tab's moment. These are the Resource Events proposal's `deleted`, `created` and `updated` (the proposal's R19).
  - **A page ends at its budget of bytes, or at its limit of rows read** (D36). A write the host passes over adds no bytes, so bytes alone would not bound a page's work. Say `d1` was written 50,000 times since the tab's moment: the page that reads them all would carry one patch. So a page also ends once it has read a set number of rows. Every row counts, in every part: a row of the timeline, a read by key and a row of a whole read. A page can then hand back `hasMore` with no resource on it, from any part. The phases set both figures.
    - **The budget of bytes rises from 2 MB.** At 200 Mbit/s a 2 MB page takes 80 ms to send, and the round trip that asks for the next one takes 40 ms to 1 s. The budget now counts the bytes a page carries, where it counts each written version's stored size today.
    - **No moment is special.** Say a transaction writes 3 MB of deals at `175`. Its deals fill pages as any other writes do, and a page ends among them.
  - **A worked batch of two pages.** Say the second tab of alice's, offline since `108`, holds the open-deals list under `sales` and `d1` by id. It reconnects when the host's latest is `180`. The field names are the build's to settle, as in DI2.
    1. **The first call names the tab's moment and its subscriptions:** `{ moment: '108', subscriptions: [{ query: openDeals }, { resourceId: 'd1' }] }`.
    2. **The first page's answer names `180` as the end moment.** The host finds both rows and admits both. The by-id part brings `d1` as one patch from `108` to `180`. The written part reads the deals written after `108`, in order, and passes over `d1`. It brings `d2` once, as its net change across its moves at `116` and `160`. The budget falls among the deals written at `175`, after deal `d412`. The page hands back `{ part: 'written', moment: '175', typeName: 'Deal', resourceId: 'd412' }`.
    3. **The second call names `108`, `180`, the two admitted subscriptions and that cursor.** The host checks alice's `read` at `sales` again.
    4. **The second page's answer brings the rest of the deals written at `175`, then the moved part.** That part is the 400 deals of `west`, each whole and in order of resource id. The deals list's entry names them as entered. The page carries no `hasMore`.
    5. **The tab applies both pages in one step,** and its moment moves to `180` (DI5).
  - **C2. A whole read as of a moment already past is how a first read's later pages work today.** Every page of one read is as of the moment its first page names (`QueryPage.moment`), however many commits land between pages.
- **DI4. A row holds the tab's address and what its subscription covers, and a batch leaves the tab with a row for each subscription it names and no other** (D10, D11, D18). The host reads the tab's rows in one read, by its address. It writes a row for each named subscription that has none, and removes each row the batch does not name. The address is the one string `STAR/acme.crm.tenant1/alice.9f2c41aa`, as today: the host's binding and name, then the tab's own id, which starts with its `sub`. It stays the same across reconnects under the same `sub`. The host takes it from the chain the tab's own host stamped on the call, never from anything the batch says. The Gateway finds the tab's socket from it.
  - **No commit reads a row to decide access, and only the agent's reply stream reads one to decide who gets text.** Today a row holds the subscriber's `sub` and admin verdict, which a commit reads to check each subscriber's read. No commit checks one now (DI9), and a batch checks access under its own call's claims (DI8).
    - **A query's row keeps the subscriber's `sub` and `profileId`.** The roster of that query shows them, and a grant's message finds its rows by the `sub` (DI9). `Galaxy.runInTab` also reads the `sub`, to call only a Studio tab whose chat subscription was made under the poster's `sub`, as `security.md` requires.
    - **A query's row keeps the subscriber's admin verdict too, for the reply stream** (D39). `streamProgress` sends each chunk of the agent's reply only to a row whose subscriber reads the node now, by the live grant or by the verdict. Say carol removes dave's `read` on the chat's `messages` node while a turn streams. The next chunk skips dave's row, though his tab still holds it until its batch. Each batch writes the verdict from its call's claims, and writes the row again where it differs. A changed admin bit reaches the row with the batch of the next connection, which the new token opens.
    - **A resource's row keeps neither.** It holds the tab's address and the resource's id.
  - **A row the batch does not name is one the tab dropped, so the host removes it** (D18). A batch names every subscription the tab holds (DI2), so no call says unsubscribe. Say alice leaves the deals view. Her tab drops the deals list 2 s later (DI6) and sends a batch that names only the task list and `d1`. The host removes the deals list's row.
  - **A tab that drops its last subscription at a host sends a batch that names none.** The host removes the last of the tab's rows there.
  - **The tab sends a batch at each host on every new connection, and nothing waits first** (D33, D38). The Gateway no longer reports whether a connection was lost. On every new connection the tab also sends `subscribeCurrentSubscribers` again for each roster it watches (DI11), and each transaction still waiting for its answer. A blip of 200 ms inside the Gateway's grace period therefore costs one batch at each host, and writes are held only from that batch's send. A `connect()` after a `disconnect()` is a new connection too, and the Client keeps its list across the two, which closes row RM206. In the reconnect of § *Objective*'s table, the reaper of the send at `109` has run, so the batch at `112` writes each row again. Where no send failed while the tab was away, the batch finds each row and writes none.
  - **A reaper removes every row of the address its send failed for, and has that tab's connection closed where it removed any** (D34). It compares no times. The tab's own host holds its socket, and closes it with 4408, as its Gateway does after a failed send. A second host asks the tab's own host to do so, with `lmz.closeClient` (D37). A tab that is back then reconnects, so it sends a batch at each host and each roster it watches again (D38). A tab that is gone has no socket to close, and its next connection does the same. § *The flows* shows the order that needs the close, a reaper that lands after the tab's batch on its new connection.
    - **A close rejects no call the tab has in flight.** The Client reconnects after a 4408. The Gateway holds an answer for a tab between sockets within its grace period, and the Client sends each `idempotent` call again on the new socket. The first answer to any of its sends settles an `idempotent` call. Every new connection also resends each transaction still waiting (D38), at once and outside D22's hold, as `resendInFlight` does today. The transaction then settles on the resend's answer, which the host gives as a repeat where the first send committed (ADR-005). An answer to the first send is stale and ignored. This was read in `mesh-client.ts`, `client-gateway.ts` and `debounce.ts` on 2026-12-17, and Phase 1 runs it.
  - **An install of a new ontology version and a wipe of a `.dev` Star close each tab's connection the same way** (D23, D34). Each removes every tab's rows, as today, and today sends each tab an `OntologyStaleError` notice. An install also closes the connection of each tab it answered `checking` while its hook ran, as it tells each today, since such a tab may hold a list it never filled. The tab's batch then finds out which it was. After an install the batch carries the app's old version, so the host refuses the call as stale and the app reloads onto the new build, as it does for any stale answer (DI8). A tab already on the new version is not refused, and its batch writes its rows again. A second host's install never reloads the app, as today. After a wipe the tab's moment is earlier than the host's oldest, so the host answers every held subscription `readWhole`, as `doCatchUp` does today. No wait spreads the tabs' batches, which a `.dev` Star's few tabs can bear (D38).
  - **Several sends that failed in one outage can each remove the rows and close the connection.** That is at most one for each commit that touched the tab before the first reaper ran, since a reaped tab is sent nothing.
  - **C3. Row writes grow only with what the tab adds, and with the times a reaper removed its rows,** though every batch names everything the tab holds. A row costs one write and one more for the index by address, and a query's row one more for its own index. A batch that finds its rows writes none, on a new connection too.
- **DI5. The tab applies a batch's whole answer in one step, after its last page lands, and moves its moment to the batch's end moment** (D24). It keeps each page as it lands and changes nothing it holds until then, as `#runCatchUp` does today. So everything the tab holds from a host is as of one moment at all times. Say alice's tab is at `112`, and a component adds the contacts list as a deal changes at `115`. The pages bring the deal's change from `112` to `115`, then the contacts as of `115`. The view shows the deals as of `112` and no contacts until the last page lands, and then both as of `115`.
  - **A subscription the tab adds joins in that step.** Its read is as of the batch's end moment (DI3), which is the moment the step brings the tab to.
  - **A held subscription the host answers `readWhole` is read whole in the pages that follow, and joins the same step.** The host answers so for a query it cannot patch from the tab's moment (DI8). Its read is as of the end moment, as an added subscription's is. The view shows the tab's copy of it as of the tab's moment until the step, as it shows everything else.
  - **Writes stay held until the batch's answer is applied, whatever started the batch (D22).** Once the step is applied, each held write is sent, and its host decides it (D41). Say alice saves `d1` and the commit lands at `113`. Her tab is sent `{ moment: '113' }` and starts a batch. A second save she makes before that batch's answer is applied is sent once it is.
  - **A batch cut off partway starts again from the tab's moment, and keeps none of its pages.** Say the second tab of alice's, offline since `108`, reconnects when the host's latest is `180`, and its batch takes three pages. The socket drops after the second page. The tab is still at `108`, so the batch it sends on the new connection names its subscriptions as held at `108`, and reads its pages again, to a later end moment. The two pages hold some resources as of `180`, and the rest are still as of `108`, so the tab keeps neither page (D24, D25).
    - **A page's call passes no `idempotent` (Claude).** So the Client never sends a page again on a new socket, and the drop ends the batch. An answer to its page that arrives on the new socket names a batch the Client no longer runs, and the Client drops it. D28's wait counts only a batch still running, so a batch cut off holds back none asked for after it. A dropped socket is no failure, as today. A page the host refuses and a timeout while connected each count as one, and `CATCH_UP_FAILURE_LIMIT` of them in a row stop the Client with `OutOfSyncError`, as today.
  - **A batch cut off again and again is logged and shown to the person, and nothing else changes** (D29, D35). Say alice is on a train, her batch needs 20 s to arrive, and her connection lasts 15 s at a time. Each batch is cut off and starts again, her tab stays at `108`, and her writes stay held. The Client counts the cut-offs in a row at a host, in memory. From the third it logs each one at `error`, with the count and the pages it discarded. The debug package prints `error` whatever `DEBUG` selects, so the line shows in a deployed app.
    - **The person is told too** (D35). The Client sets the count on `store.lmz.connection`, in a field such as `batchesCutOff`, and from the third it pushes one toast onto `store.lmz.toasts`: "Your connection keeps dropping. Recent changes are not saved yet." Alice's edits show in her store at once, so without the toast she takes them as saved, and they are lost if she closes the tab.
    - **The count returns to zero when a batch is applied.** A `/live` scenario cuts one batch off three times and waits for the line and the toast. [conditions-to-watch.md](../conditions-to-watch.md), row W10, says what we do when it shows.
  - **A batch asked for while another runs at the same host waits for it, and the running one always finishes** (D28). It then goes, with every subscription asked for meanwhile. Say alice opens the contacts view, whose 10 MB list starts a batch, and goes to the deals view a second later. Her tab reads the rest of the contacts, then sends one batch for the deals view's lists. So a small list added beside a large one shows only when the large one has arrived. The Client decides this from the subscriptions asked for and dropped, and no router takes part.
- **DI6. Subscriptions asked for in one tick go in one batch.** The Client's `resources.subscribe`, `subscribeCurrent`, `subscribeLatest` and `subscribeDeleted` keep their signatures, and each still returns its handle at once. A view whose setup opens three lists sends one batch, and declares nothing (D3).
  - **A view opens a subscription where it reads it, and the Client keeps the list.** The deals view's template reads `store.query` for the open deals, and that read opens the subscription. The Client adds it to the subscriptions it holds at the host, and drops it when the component that read it goes away. A component that mounts later, such as a row shown once the list arrives, adds its own in a later batch.
  - **A route change drops and adds subscriptions, and the menu bar's stay.** Say the menu bar reads the person's task list, and the main part shows the deals view. The person goes to the contacts view. The deals view's components go away, and the store drops their subscriptions `unsubscribeGraceMs` later, 2 s by default. The contacts view's components read their lists in the same tick, so one batch names them as added. It names the task list and the deals view's subscriptions as held, since the wait has not passed. A person who goes back within that wait finds the deals view's subscriptions still held, and nothing is read again. After it, going back reads them whole, as a first visit does.
  - **Grouping decides only which call a new subscription goes in, never how long it lives.** The Client collects what is asked for and sends one batch when the JavaScript that is running finishes, in a microtask. A drop starts a batch the same way once its wait has passed, so the drops of one route change share one too (D21). Vue mounts every component of a route change in one such run, so their reads share a batch. A subscription asked for later, such as one made after an `await`, goes in a later batch.
  - **A subscription lives as long as the component that asked for it.** That is the store's rule for a read in a template. [roadmap-pre-alpha.md](../roadmap-pre-alpha.md), row RM334, extends it to a subscription made in a component's code, and this build adds nothing to it.
  - **The Client subscribes again from that list, with no code in the view.** A batch on a new connection or after a message (DI4, DI7) names what the list holds.
- **DI7. A message past the tab's moment starts a batch, and the tab's moment stays where it was until that batch's answer is applied.** The message tells the tab only that its host has moved past it.
  - **A message at or before the tab's moment starts nothing.**
  - **A message that lands while a batch runs is put off until that batch's answer is applied, and is then judged against the tab's new moment.** Say alice's save at `113` starts a batch, and another commit lands at `115` before the host reads its first page. The batch ends at `115`, and the message at `115` lands while it runs. It then starts nothing. A message at `120` starts one batch. So do several messages past `115` that land together, since the one batch ends at the host's latest moment (DI3).
- **DI8. A batch has one result, and the host answers each subscription in it as data** (D6).
  - **A refusal of the call itself refuses the whole batch:** a stale ontology version, as it refuses a `catchUp` today, a call that names no list of subscriptions, or a list longer than `SYNC_SUBSCRIPTIONS_MAX` (Claude). An empty list is a list, and drops the tab's last rows at the host (DI4). The refusal rejects the `ready` of each handle the batch added, and a held subscription keeps what the tab holds.
  - **Nothing about one subscription is the call's error.** A subscription whose node the caller cannot read brings no resources and keeps no row, and its entry names the node in `deniedNodes`. A subscription the host refuses keeps no row, and its entry carries the Error a subscribe would throw. A query the host cannot patch from the tab's moment is read whole, as an added subscription is.
  - **Each handle's `ready` resolves or rejects on its own subscription's entry** (ADR-026). In § *Objective*'s example, a person who cannot read the task list's node sees `readError` on that list, while the deals list and `d1` arrive in the same batch.
  - **A denial ends the subscription on the Client, as today** (D19). Its handle stays rejected, and no later batch names it. Say carol grants alice `read` on the tasks node again at `130`. Alice has no query's row under that node, so the grant finds none of hers. Her tab's query of the tree's nodes brings her the node's change, and her task list stays at `readError`. It comes back when she reloads the app, or leaves the view and opens it again. That is on purpose. A fix to a permission usually comes from someone else, and it can take days, so the person expects to refresh once they hear it is done.
  - **A resource subscribed by id is answered denied where the caller cannot read, now, the node it sat at as of the end moment** (D16). The entry names the node in `deniedNodes`, the row goes, and the subscription ends on the Client (D19). Say alice reads `sales` and not `finance`, and her tab holds deal `d2` by id as of `108`. `d2` moves to `finance` at `116` and back to `sales` at `160`. A tab of hers that is online gets a batch that ends at `116`, and `d2` is denied. She gets `d2` back when she opens its view again or reloads the app (D19). A tab that was offline from `108` gets one batch that ends at `180`. `d2` sat in `sales` then, which she reads now, so the batch brings `d2`'s net change. The host reads nothing of `d2` as it stood in `finance`, and that tab keeps `d2`.
- **DI9. A message names the moment of its commit and nothing else** (D2). In § *Objective*'s table, the commit at `108` sends the tab `{ moment: '108' }`. A write to `d1` at `113` sends a tab that holds only `d1` the same, `{ moment: '113' }`.
  - **The host sends the message to every address with a row that covers what the commit touched** (D10). A write to a resource touches the row of each query it entered, left or changed in, and its own row by id, as `#fanOut` finds them today.
  - **A write to a node is a commit like any other, and the host finds its rows by the kind of write, as it does today.**
    - **Every write to a node** touches the node's own row by id and the row of each query of the tree's nodes, which the store factory opens.
    - **A change to the tree's shape** also touches each query's row at a node above or below it, in the tree before the change and after. An edge added or removed, a delete and an undelete are such changes.
    - **A grant set or removed** also touches the query rows of the grant's `sub` at its node or beneath it, found by the `sub` a query's row keeps. A grant to `anyone` touches every query's row there.
    - **No write to a node finds a resource's row by id,** which holds no node and no `sub`. The next batch of the tab that holds it checks it (D16).
  - **The host sends those rows the moment, where `#recheckGrant` and `#fanOut` send each denial today.** In § *The flows*, carol removes alice's `read` on the tasks node at `110`. Alice's tab is sent `{ moment: '110' }`, and her batch answers her task list with `deniedNodes`.
  - **A send that throws fails no write.** Today `#fanOut` runs inside the transaction's `try`, so a throw from a send rejects the caller's write though it is stored, and the commit's observer never runs. The host now logs the throw and runs the observer whatever the sends do, which closes row RM226. The tab that missed its message catches up as C1 says.
  - **The writer's tab is sent the message too.** Today `#fanOut` skips it for a resource it subscribes to by id. What the tab sent lacks the defaults the host fills, and a commit's answer carries only its moment, so the tab reads its commit back in a batch (DI2). Its moment then moves as every tab's does, when a batch's answer is applied (C1).
  - **The host checks no subscriber's read before it sends a message.** The batch checks it under the call's claims, as DI8 says, and drops the row of a subscription the caller no longer reads. A person whose grant was removed gets nothing more than moments until then. The agent's reply stream carries text, so it still checks each reader (D39).
  - **C4. A message tells a person shut out of a node only that something they subscribed to there changed, and when.** It carries none of the change. Their batch then answers them the node in `deniedNodes`, which ADR-008 discloses anyway, and removes the row. A Client that sends no batch keeps its row, so it keeps hearing the moment of each commit there until its socket closes. That is what D10 costs: such a Client learns when the node is written, and nothing of what was written. The agent's reply stream checks the live grant at each chunk, so a revoked reader gets no more of its text (D39). Only an admin demoted while their Client sends no batch keeps getting it, under the verdict the row still holds, which row RM81 tracks.
- **DI10. The build measures once what a batch after every commit costs, and gates on nothing** (D20). It is a measurement taken after the build, and no check runs in a deployed app.
  - **A writer's first save waits for nothing new, and a save made during a batch waits for it (D22).** The store shows alice's edit at once, and the commit's answer tells her view it landed. Her next save is held until the answer of the batch her own commit started is applied. That is one round trip for a batch of one page. A save made while a large list is being added waits for that batch's last page. Another person's tab pays a round trip for every change. Say bob has the deals list open when alice edits `d1` at `113`. Today his message carries the change. Now his tab gets `{ moment: '113' }`, sends a batch, and shows the change when the batch's answer is applied.
  - **A one-off driver in `experiments/` holds 50 tabs on one list and commits to it once a second, against the deployed test target.** It runs on the commit before the build and on the build's last commit. Its `RESULTS.md` reports the time from a commit to its change showing in another tab, as a median and a 95th percentile. It also reports the batches the host answers each second and the rows each one reads. It reports the time for a small list to show when a large one is added in the same batch, and when one is still arriving from the batch before (D28). One tab then saves the same resource twice in a row, and the report gives the time from the second save to its commit's answer, which D22's hold adds to. It is no `/live` scenario, since it gates on nothing and every sweep would pay for it.
    - **It also measures a reconnect.** It drops one tab's socket for 200 ms, and reports what that blip costs: the batch at each host, and how long a save made then waits (D33). It then drops all 50 sockets at once, and reports how long the host takes to answer their batches, which no wait spreads (D38).
  - **An app that meets the host's ceiling is designed around it.** ADR-018 measures one Durable Object at about 1000 requests a second at best, and 50 batches a second is far below it. A tab whose batches keep failing already stops with `OutOfSyncError`, which says what went wrong.
- **DI11. A roster stays a call of its own, `subscribeCurrentSubscribers`, which no batch names** (D15, D21). A batch leaves a roster's row alone.
  - **Each send answers with the whole roster, and so does each message about one.** A roster keeps no history for a tab to catch up from.
  - **The tab sends it again for each roster it watches on every new connection** (D38). A reaper removes a roster's row with the rest and has the connection closed (D34), so that send writes it back.
  - **A batch that adds a person to a query's subscribers, or removes one, sends that query's roster.** The subscribe and unsubscribe calls do this today. Say bob watches the roster of a chat's messages query, and alice leaves the chat. Her tab's batch 2 s later no longer names the query. The host removes her row and sends bob the roster without her.

## Constraints

- **ADR-003.** Each page is the Client's `callAsync`, and no mesh node waits on another.
- **ADR-004.** A whole read as of the end moment reads the host's history.
- **ADR-005.** A write still names `ifUnchangedSince`. A refusal's `latestMoment` starts a batch.
- **ADR-008, and `security.md`'s rule for reads.** A subscription to `_OrgNode` resources asks passage alone, and any other subscription asks the tree's `read`, as today. C4 checks what DI9's message tells a person shut out.
- **ADR-018's measurements of one Durable Object's throughput,** which DI10 measures against.
- **ADR-024.** A batch carries one ontology version.
- **ADR-026.** It binds each handle's `ready` in DI8.
- **`durable-objects.md`.** The host keeps no state between pages (§ *No mutable instance state*). DI4's writes, and the `QueryMoments` writes this file removes, are priced by § *SQLite write-cost optimization*.
- **`mesh.md` § *Nebula reaches its resources the way an app does*.** A batch is a Client operation that an app's code makes too, and that section's list of operations changes with it.
- **`mesh.md` § *A broadcast target's `bindingName` comes from a source the client cannot write*.** A row's address still comes from the host-stamped chain (DI4).
- **`live.md`.** `/live` is the default tier. This changes what a Client hears back, so its close-out ends with a deployed pass of its own scenarios.

## Beyond this task

- **A denied list that comes back by itself** belongs to the flow that brokers an ask for a permission, since that flow knows when the ask was answered (D19).
- ⚠️ **Design consideration: RM222's set declared per route becomes one batch per navigation.** A declared set is one more source of subscriptions, and a batch takes them with no new call. D3 leaves it to RM222, built on this batch.
- ⚠️ **Design consideration: one browser could hold one set of rows for all its tabs** (Larry, 2026-12-12). A shared worker would hold the subscriptions and write what a batch brings to RM221's cache, and each tab would update from the cache's change events. The host would then send one message for a browser, where it sends one for each tab today. Nothing here rules it out: a row belongs to an address, and the shared worker would be the one address.
- ⚠️ **Design consideration: an HTTP client has no socket that closes when a send fails.** It needs some way to notice a lost message, such as each message naming the moment of the one before it. Each message keeps its `moment`, so a chain for that transport can be added without changing a tab on a socket.
- ⚠️ **Design consideration: a list painted from RM221's cache is held at the cache's moment, not the tab's.** With one moment on the wire, the batch names that list's subscription as added, so the host reads it whole. If that cost shows, such a subscription could carry its own moment. That is the one case where a moment per subscription pays.

- ⚠️ **Design consideration: the Resource Events proposal's R14 would be reversed to match D25** (Larry, 2026-12-15). Its pages end at a moment so a client can apply each as it lands. Anyone who builds it meets the choice D24 made here. That change is the sibling repo's to make, in a pass of its own, and it bears on that file's DI4, DI10 and Q11.

## Open questions

Every question raised so far is answered in § *Decisions*.

## Findings still open

F7 closes in Phase 1, and F8 in Phase 3. The rest were settled in Pass 1. F9 to F11 closed with D26, and F12 with D33. F14, F16 and F19 closed with D34, and F17 with D35 and D19. F13, F15 and F18 closed in the edit of 2026-12-17, which rewrote DI3 and added D36.

- **F7. `removeAddress`'s JSDoc and `onPushResult`'s comments describe the comparison of times,** which D11 removes. So does `mesh.md`'s `onPushResult(sentAt, …)` example. The JSDoc of `onProfileBroadcastResult` in `profile.ts` says the plane reaps the same way as the Profile, which stops being true. Phase 1 names each. (Stage 2: `ClientGateway.#subscriptionLost`'s JSDoc describes the report, not a comparison of times, and changes in Phase 4.)
- **F8. `/live` scenarios wait on the `catch-up answered` log line,** which goes with `catchUp`. `grep -rln 'catch-up answered' apps/nebula/harness/scenarios` lists them, `resubscribe-when-lost` among them. Each waits on the batch's own line instead, with `loggedAfter`, as row RM325 asks.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | One thing a tab subscribes to at a host is a subscription (Larry, 2026-12-09). | `member`, the word `a-tab-is-caught-up-to-one-moment.md` uses for one entry of a catch-up request: a reader had to translate it, and it reads as a person's membership of a scope. |
| D2 | A message names the moment of its commit and nothing else. A tab learns every change from a batch, a resource it subscribes to by id included (Larry, 2026-12-10). It follows Resource Events, [modelcontextprotocol/ext-events#19](https://github.com/modelcontextprotocol/ext-events/pull/19). It reverses D4 of [nebula-query-upgrade.md](nebula-query-upgrade.md), that a push carries the patch. | A message that carries the change, as built: a tab learns of a change from the message or from a catch-up, and the catch-up runs only for a large commit or a bug. The commit also checks every subscriber's read and builds every patch. Naming each changed resource with its new version, as #19's event does: a tab holds the new version of nothing another tab wrote. The writer's own copy lacks the defaults the host fills (D21 of `a-tab-is-caught-up-to-one-moment.md`). So every tab would send its batch anyway. |
| D3 | A view subscribes where it reads, and the Client sends what one tick asks for as one batch (was Q3, Larry, 2026-12-10). A declaration of a view's subscriptions, readable before the view renders, stays row RM222 of [roadmap-backlog.md](../roadmap-backlog.md), built on this batch. It adds no field to the batch, since it only hands the batch its list sooner. | A callback with a reserved name, such as `onPageSubscribe`, that the Client calls when the view opens and whenever the tab must subscribe again: the Client already subscribes again from the list it holds. A callback run again could name a different set from the one the view shows. Its handling of a refusal would be a second place beside `readError` (ADR-026). Building RM222's declaration here: it helps only where a view's whole route, from its layout down, is named before anything renders. A generated app has no router, so where a view declares needs a design of its own. |
| D4 | The tab keeps one moment for each host and sends it with every batch, and no subscription carries a moment or version of its own (was Q1, Larry, 2026-12-10). The host keeps no moment for the tab. `QueryMoments`, each query's `previousMoment` and the write each commit makes for them go. It reverses D3 of `a-tab-is-caught-up-to-one-moment.md`. | Each subscription keeps its own moment, as built: under D2 a message carries no change for a gap to corrupt, so the chain of moments guards nothing. It would also keep a `QueryMoments` write for each touched query on every commit. The host works out a chain for each tab from what it stores: it costs an index write on every subscribe and a read on every commit, to find a gap that no longer matters. |
| D5 | A batch's answer carries each changed resource once: changed, with a patch from its version at the tab's moment or whole, or deleted, as its tombstone (was Q2, Larry, 2026-12-10, and D25 for the patch's base). Each subscription's entry names only the resources that entered or left it, or what DI8 answers for it. A resource subscribed by id is one more resource in the batch. It is the shape of a catch-up's `changes` in the Resource Events proposal (the proposal's R13 and R19). A whole read in the same batch carries its own resources whole besides (D31). | One patch for each subscription, as built: under D4 every subscription starts from the tab's one moment, so two subscriptions' patches for one resource are the same patch. Under D2 every commit starts a batch, so a resource in a list and open in a form would travel twice on every commit. The changes in timeline order: the tab applies a whole batch in one step, so a resource's net change over the batch is all it needs. |
| D6 | A batch has one result (Larry, 2026-12-10). A refusal of the call itself refuses the whole batch, as SEP-3415's one error response does: a stale ontology version, or a call that names no list of subscriptions. Anything about one subscription is data in its entry, never the call's error: its node in `deniedNodes`, or the Error a subscribe would throw for it. Q10 of `../resource-webhooks-on-events/tasks/events-carry-only-the-moment.md` offers this to the Resource Events proposal. | Any refusal fails the whole batch, as a set in the proposal fails today: ADR-008 shows every node while it gates each node's data, so a view often shows one the person cannot read. One such list, or one scan refused as its type grows, would blank the view, and a revoke at one node would end every subscription the tab holds at that host. The Client cannot put such subscriptions in batches of their own, since it cannot know ahead which will be refused. One call for each subscription, as SEP-3415 has one subscription per request: it undoes Goal 3. |
| D7 | Every batch names every subscription the tab holds at its host, each as added or held (Larry, 2026-12-10, from Stage 1's review). A batch for an added subscription then also brings what the tab holds to the batch's end moment. | A tab that is current names only what it adds, as drafted: a commit in flight when a component mounts moves the tab's moment past a change its held lists never get, and the message that follows starts nothing. A batch from a current tab read as of the tab's moment, which then stays put: a commit that touched only the added subscription sends the tab no message, since its row did not exist yet, so that list stays behind for good. A second batch when the end moment passes the tab's: every add would cost two calls, where one batch brings the added list and the held ones to the same moment. |
| D10 | A row holds nothing that decides access, and a commit sends only its moment, a grant's removal included (Larry, 2026-12-10, from Stage 1's review). A batch checks each subscription's access under its own call's claims, and drops the row of one the caller no longer reads. `#recheckGrant`'s denials, `#fanOut`'s read check and the row's admin verdict go. A query's row keeps `sub` for its roster and for finding a grant's rows, and no access check reads it. (Stage 2: `Galaxy.runInTab` reads it too, to choose the poster's own Studio tab, which `security.md` requires. D39 keeps a query row's admin verdict for the reply stream.) | The row keeps the claims and a batch writes it where they differ, as built: every batch would compare them, and a commit that sends no change has no read to check. Close the tab's socket when a grant is removed or lowered, so it reconnects and subscribes again (Larry's first thought): the batch that the node's message starts already checks every subscription, with no reconnect. A grant's removal sends each denial at once, as `#recheckGrant` does: it is a second path for a message, which D2 removed. |
| D11 | A reaper removes every row of the address its send failed for, and has the tab's connection closed where it removed any (D34). The tab sends a batch at each host on every new connection, and a batch writes a row only where the host holds none (Larry, 2026-12-12). | Times, as built: `removeAddress` drops rows no newer than the failed send, so a catch-up that lands first and writes no row loses them all, and nothing tells the tab (B4). A connection id stamped on each row, with a reaper that removes only rows stamped with the id its send was for, as first decided here on 2026-12-10: every reconnect writes each row again though nothing was lost, each row gains a column, and `lmz.broadcast` needs a handler for each target. A flag on the batch that makes the host write every row with a new time: the host would need to know why each batch was sent. |
| D13 | The call a tab sends its host is named `sync`, and a view's calls keep the name subscribe (Larry, 2026-12-12). A view subscribes once to a list. Its tab then sends a `sync` when it adds one and after every commit, and most of those change no subscription. The Resource Events proposal names its one method `resources/collection/sync` for the same reason. It narrows Larry's direction of 2026-12-09, that subscribe is the root term, to the app's side. | `subscribe` for the call too, as drafted: the call goes out after every commit, where a reader expects a subscribe to happen once. Asking the proposal to rename its method `subscribe`: it fits that method no better. |
| D15 | A roster stays outside `sync`. The tab sends `subscribeCurrentSubscribers` again for each roster it watches on every new connection (Larry, 2026-12-12; D38). A reaper removes roster rows with the rest and has the connection closed, so the next connection writes them back (D34). A roster's message carries the whole roster, where a commit's carries only its moment (DI11). | Name a roster in every batch as one more kind of subscription: a batch goes out after every commit and a roster has no moment, so the host would send the whole roster each time, or need a second rule for when to answer it. |
| D16 | The host answers a resource subscribed by id denied where the caller cannot read, as the tree stands, the node it sat at as of the batch's end moment (D26), and the subscription ends as D19 says (Larry, 2026-12-13, moved from each page's end to the batch's by D25). | As of each page's end, on any page, as decided on 2026-12-13: a page then carried a resource as it stood at the page's end. Under D25 a batch carries it only as it stands at the end moment, so no page reads `d2` in `finance`. Where a tab's pages fell also decided whether it kept `d2`. No check: the batch would carry a version that no other call lets the caller read. The row stays after a denial, as first decided: a kept row sends its owner a moment for every write they cannot read. The tab also checks each subscription against its own copy of the tree: the host's check is the control, and the commit that moves a resource or changes a grant already sends the tab a message, whose batch brings the host's answer. |
| D17 | The tab makes no copy of its own commit to stand in for the host's, and the host sends the writer's tab the commit's message with no exception (Larry, 2026-12-13). The batch that follows brings the commit as any change. `#holdOwnCommit`, `#ownCommits` and the rule that named such a resource whole go. The store still shows the person's edit at once, as today (DI2). What goes is the Client's own copy of the host's version. | Name the resource's subscription `whole: true`, as drafted: a deal in the deals list would read the whole list again. Keep the copy and read the resource once in the next batch: it keeps code the writer's message makes unneeded, and sends the resource whole after every commit of the tab's own. Skip the writer and have its tab send a batch when its write's answer lands: it saves one send for each commit and no latency, costs a batch after a write that touched nothing the tab subscribes to, and keeps an exception for the writer at the host. Fill the defaults in the Client, so its copy equals the host's: a new capability this design does not need, kept as `tasks/roadmap-backlog.md`, row RM335. |
| D18 | A batch removes each row of the tab's that it does not name, and the unsubscribe calls go (Larry, 2026-12-13). Every batch already names every subscription the tab holds (D7), so the list itself says what was dropped. The table gains an index by address, which the batch and the reaper both read. | The unsubscribe calls, as built: a lost call leaves a row for good, and every commit that touches it sends the tab a message that starts a batch for nothing. A list of subscriptions to drop in the batch: it says again what the full list already says. |
| D19 | A subscription the host denied ends on the Client, as built, and the view gets it back when it is opened again or the app reloads (Larry, 2026-12-13, was F4, and 2026-12-17). A fix to a permission can take days, and the person refreshes once they hear of it. | The tab names it as added in every later batch: one access check for each batch while the view is open, and a handle whose `ready` rejected would have to come alive later, which ADR-026 does not describe. The host keeps its row, so a grant's return sends a message: until then every commit to the list sends the person a moment and starts a batch that brings nothing. The store subscribes again when the tree's query brings a change to the denied node: it serves only a tab left open on that view until the fix, and a reload already does the same. |
| D20 | The cost of a batch after every commit is measured once, after the build, and reported. Nothing gates on it and no check runs in a deployed app (Larry, 2026-12-13, was F1). Nobody yet knows what we would do past a limit, and an app that meets one is designed around it. | A gate on the added time for another tab to show a change, or for a writer's second save to be sent (D22): a miss has no agreed response. A runtime check that reports a host near its ceiling: a tab that falls behind already stops with `OutOfSyncError`. |
| D21 | The tab sends a batch when it drops a subscription, as it does when it adds one, and a batch that adds a person to a query's subscribers or removes one sends that query's roster (Larry, 2026-12-14, from Stage 1's review). A roster's message keeps carrying the whole roster, since a roster keeps no history. | A drop waits for the tab's next batch, as D18 was first written: a person who left a quiet chat would stay in its roster until some commit touched their tab, and a row would outlive its component, which row RM334 of roadmap-pre-alpha.md checks against. |
| D22 | A tab's writes at a host are held while any batch to that host runs, a batch started by a message included (Larry, 2026-12-14, from Stage 1's review). It said a held write is decided from the moment the batch ends at, which D41 replaced. A save made while a batch runs is therefore sent once that batch's last page is applied, which is one round trip later for a batch of one page, and the store shows the edit at once either way. | Hold writes only for a batch on a new connection: a save would go out during a message's batch, a page of that batch could then hold a version older than the one the tab just committed, and the tab would need a rule for which copy wins, which D17 removed. Hold nothing for a batch that an add or a drop started, raised after D24 made the hold last a whole batch: the tab would track what started each batch, and a save behind a large add is rare (Larry, 2026-12-15). |
| D23 | After an install of a new ontology version or a wipe, the host has the connection of each tab whose rows it removed closed, as a reaper does (D34), and the `OntologyStaleError` notice goes (2026-12-14, from Stage 1's review, settled in the edit and read by Larry on 2026-12-17). The tab's batch is refused as stale after an install, which reloads the app, and reads every subscription whole after a wipe. | The notice, as built: a second message that tells a tab its rows are gone, with its own handler on the Client. The version it names reaches the tab anyway, in the refusal of its next batch. |
| D24 | The tab applies a batch's whole answer in one step after its last page lands, as built, and its moment moves only then (Larry, 2026-12-14). A batch cut off partway starts again from the tab's moment. A dropped socket is no failure, so the restart is the batch alone and never a reload. Everything the tab holds from a host is then as of one moment at all times, with no exception. | Each page applied as it lands, with the tab's moment moved to the page's end, as decided on 2026-12-11 (was D8): it buys a resume from the last page after a cut-off, and costs an exception, since a held list the host answers `readWhole` sat at its old moment beside the rest (was D14). Larry can live with the batch starting again. Each page applied as it lands with no promise between pages: the view would show a deals list at `112` beside a total from a deal still at `106`, and a restart partway would have to be shown harmless for a query's entered and left lists. A stored copy of what the tab holds must be as of one moment, and under one step it always is. |
| D25 | A batch brings each changed resource once before its whole reads, as its net change from the tab's moment to the batch's end moment, and a page ends wherever its budget falls (Larry, 2026-12-15). D24 makes it safe. The tab applies nothing until the last page, so a page's end means nothing. Everything the tab holds is as of its moment, so the host patches from there. No moment is special, so the rule for a large one goes (was D9). The budget counts the bytes a page carries and rises from 2 MB. | Pages that each end at a moment and carry the net change of their own span, as built, as the Resource Events proposal's R14 has it, and as D9 kept it on 2026-12-12: a resource changed in several spans comes on each. The budget counts stored versions, which can be ten times a patch's bytes. A moment past the budget needs a rule of its own. Where a tab's pages fall decides whether a resource that moved out and back is denied. It buys a client that applies each page as it lands, which D24 gave up. No budget below the socket's limit, so a batch is one page up to about 30 MB: a page's call times out at 30 s, which 30 MB passes on a link under 8 Mbit/s, and the host answers no other call while it builds a page. No end moment, with each page as of the host's latest when it is read: the pages would be as of different moments, and a loop would have to level them. |
| D26 | A batch's values are as of its end moment, and every page checks grants as they stand when the page is read (Larry, 2026-12-15, replacing his decision of that morning). D32 gives the rule for the tree's shape. A later page names only the subscriptions the first page admitted. This closed F9 to F11. | Grants as of the end moment too, as decided that morning: the tab hands the end moment back, so a caller whose `read` was removed could name a moment before the removal and go on reading old values. A later page answers "start again" when a node was written after its end moment: one more read, and a restart, for what the check against today's tree gives with neither. The first page's verdict rides in what the tab hands back: the tab could forge it, so the host would have to sign it. |
| D27 | Resources that entered or left a query because a node moved fill pages after the written ones, in order of resource id (Larry, 2026-12-15, from Stage 1's review). The tab's moment and the end moment are fixed for the batch, so every page finds the same set. | The query is read whole once they pass a page's budget, as built: the rule existed because one page had to hold a query's whole patch, which D25 ended. A node's move would make every tab read its lists whole, where the ids that entered would do. |
| D28 | A running batch always finishes, and a batch asked for meanwhile waits for it (Larry, 2026-12-15, from Stage 1's review). A person who leaves a slow view waits for its batch before the next view's lists arrive. | A batch that adds or drops a subscription replaces the running one, which D24 makes safe, since the tab has applied nothing: the next view would show sooner, but a tab that keeps adding subscriptions would start a large read again and again, and would need a rule against that. The wait is rare, and DI10 times it. |
| D29 | A batch cut off several times in a row is logged by the Client, at the level D35 gives, and is watched as row W10 of [conditions-to-watch.md](../conditions-to-watch.md) (Larry, 2026-12-15, from Stage 1's review). The restart of D24 is unchanged. | Count cut-offs toward `OutOfSyncError`: a reload on a bad connection reads everything whole, which is more to transfer than the batch that kept failing. Keep the pages already read after several cut-offs: that is the resume D24 gave up, and D25's pages end at no moment the tab could stop at. Record it and write no code: the tab looks connected while it never catches up, and nothing would say so. |
| D30 | This file says view for what a person has open in the app, and page only for what one `sync` call of a batch answers (Larry, 2026-12-15, from Stage 1's review). ADR-017's view state names what decides a view, so the two agree. | Screen: as plain, and Larry leaned to view. Page for both, as drafted: B3 used both senses in one sentence. Another word for a page, such as chunk: the code and the Resource Events proposal say page. |
| D32 | A batch reads the tree's shape as of its end moment, and a node that has since left the query's node stays only where the caller holds `read` at it now (Larry, 2026-12-17). It is the one-time read's rule, built as `#readSubtree`, so a whole read in a batch is that read. The host does not sign the end moment or the cursor. | Today's tree as well, as D26 first had it: a batch would hold a second rule beside the one its whole reads use, and each page would build a third tree. Signing what the tab hands back (Larry's question): a made-up moment answers only old values at nodes the caller reads now, which `querySnapshots` answers anyway. A signature needs a key on every host, and a true cursor kept from before a revoke would still verify. |
| D33 | The tab sends a batch at each host on every new connection, and nothing waits first (D38). Writes are held from the batch's send (Larry, 2026-12-17, closing F12). | As built, a batch only when reported as lost: a message lost in a short blip with no failed send would wait for a later commit. The wait on every connection: a 200 ms blip would hold a save for up to 2 s. |
| D34 | A host that removed a tab's rows has the tab's connection closed, as the Gateway does after a failed send. No message tells a tab to sync again. A second host asks the tab's own host, which is the one new call (Larry, 2026-12-17, closing F14, F16 and F19). | A `{ syncAgain: true }` message, as decided on 2026-12-12 and kept on 2026-12-15, when Larry first raised the close: it starts one batch at one host with no wait and no reconnect. It needs a handler on the Client, a rule for one that lands while a batch runs, and a second trigger for the rosters' resend. The close's costs are small: the reaper's late order is rare, a tab reloads after an install anyway, and a close rejects no call in flight (DI4). |
| D35 | From the third cut-off in a row, the Client logs at `error`, sets the count on `store.lmz.connection`, and pushes one toast that says recent changes are not saved yet (Larry, 2026-12-17, from the second Stage 1 pass). | The `warn` line alone, as D29 first had it: the debug package prints it only where `DEBUG` selects it, and a console line does not tell the person whose held writes are at risk. The count on the store with no toast: each app would have to build the notice, and most would not. |
| D36 | A page ends at its budget of bytes or at a limit of rows read, whichever comes first. Every row a page reads counts, in every part. The written part keeps the order of writes (2026-12-17, from the second Stage 1 pass, settled in the edit). Larry read it on 2026-12-17, and takes it until evidence goes against it. The budget of bytes is then the first figure to move. | Bytes alone: a page that passes over many writes of one resource carries little, so nothing would bound its work. A limit on the timeline's rows alone, as drafted: reads by key and a whole read's rows would have no bound. The written part in order of resource id, as the moved part is: `idx_Snapshots_written` gives each type's writes in order with a seek, and a page stops at its budget. Order by resource id would sort every write since the tab's moment before it returned the first, as `WRITTEN_SINCE`'s JSDoc says of a read of several types. |
| D31 | A resource the batch names by id is read by key at the tab's moment and at the end moment, in a part of its own, and the other parts pass over it. A whole read carries each of its resources whole, one an earlier part brought included (2026-12-15, from Stage 1's review, settled in the edit and read by Larry on 2026-12-17). | Read it from the timeline with the queries: a tab that holds one resource of a busy type would read every write of that type since its moment. Leave out of a whole read what an earlier part brought: the host keeps nothing between pages, so it would work out again what those parts sent, for every resource of the read. |
| D37 | A host has a tab's connection closed with `lmz.closeClient(target)`, a Mesh call sent to the tab's address as any call to a Client is. Only a node's `lmz` has it. The Gateway of the tab's host acts on it itself, as it does after a failed send. The call passes the check every call to a Client passes, which is the tab's passage into the sending node. So the nodes that may close a tab are the nodes that may already send it a message. The account page keeps subscribing at each app's Galaxy, below the Universe that hosts it (Larry, 2026-12-17, was Q4). | A `@mesh()`-decorated method on `ScopedMeshDO`, guarded by dominion over the tab's host: a host below the tab's host holds no dominion there, so the Galaxy could not close the account page's tab (`UniverseView.vue`'s `appAbout`). The form of it that works moves this check into a method any Client with passage can call, which must then refuse a Client by hand. Dominion suits a person who closes someone's tab, such as an admin who has just removed their access, and that case gets such a method when it comes. No page subscribing below its own host, which would let the dominion guard serve: the account page would need a copy of each app's `_About` at the Universe, which ADR-010 makes a cache that owes a way to converge. A one-time read instead shows an app's new name only after a reload. It would also stop a page reading downward, which is what dominion is for and what `api-reference.md` § *`client.at`* offers generated apps. A `@rawRpc()`-decorated method called through `rawRpcStub`: the plane would hold a raw stub, where every one the platform makes sits in `scope-lifecycle-hooks.ts` today. The name `markClientLost`: a close can have reasons other than a lost subscription. `disconnectClient`: a Client's own `disconnect()` means it stays off. `reconnectClient`: a host cannot reconnect a tab, only close its connection. |
| D38 | The Gateway no longer reports whether a Client's subscriptions may be gone, and every Client restores what it holds on each new connection (Larry, 2026-12-17). `subscriptionRequired` leaves the Gateway's handshake, with its tracking of a failed delivery, and `onSubscriptionRequired` leaves `MeshClient`. The grace period stays, since it holds answers for a tab between sockets. On each new connection a tab sends a batch at each host, each roster it watches, each transaction still waiting for its answer and each live profile subscribe, and nothing waits first. A token refresh opens a new socket, so a tab that shows 30 people writes 30 rows every 15 minutes, one at each person's Profile. A close, a reaper's or a failed delivery's, only closes the socket. | Keep the report, to skip work on a short blip: a batch over the rows a host kept reads only what changed since the tab's moment and writes none (C3), so the skip saves little. The report has also said nothing was lost when something was, and the Client carries a patch for each case. A reloaded page keeps its tab's id and holds nothing. A profile subscribe sent as the old socket closed may never land. A changed admin verdict is never reported, and B4 is one more. Keep the random wait on a connection reported as lost, as D33 first had it: it spread tabs that each read everything again, which a batch no longer does. The tabs of a wiped `.dev` Star still read whole together, and they are few. Leave Mesh's half for later, as a backlog row: the Gateway would keep tracking what only Profile subscriptions read, an interim someone would have to unlearn. |
| D39 | A query's row keeps the subscriber's admin verdict, for the agent's reply stream alone (Larry, 2026-12-17, from Stage 2's review). `streamProgress` sends each chunk of the reply text only to a row whose subscriber reads the node now, by the live grant or by the verdict, as `#targetsForQuery` does today. Each batch writes the verdict from its call's claims, and writes the row again where it differs. A new token reaches the host on the socket it opens, and that connection's batch carries it (D38). The column is renamed `dominionOverHost`, since no subscribe writes it now (Claude). A resource's row loses the verdict and its `sub`. Row RM81 narrows to the stream: a Client that sends no batch keeps an old verdict there. | Filter on `sub` alone, with dominion off: an admin who reads by dominion and holds no grant would see no reply until its Message lands. Drop the filter (Larry's first lean): every app page and Studio drop a revoked reader's row within a round trip, since the removal's message starts a batch, but a Client written by hand that sends no batch would get the reply text for as long as it stays connected. A grant is not in the token, so its refresh bounds nothing. |
| D40 | This build carries nothing from before its deploy (Larry, 2026-12-17, from Stage 2's review). No app exists but our own test apps, which are rebuilt and thrown away, so wiping production harms no one. A page built before the deploy holds the old Client, which throws on `{ moment }` and calls the entries Phase 5 removes, and nothing rebuilds it. A `Subscriptions` table made before the deploy keeps its old shape, since `CREATE TABLE IF NOT EXISTS` changes no table that exists. So the table is edited in place, with no migration, and production is wiped at this build's deploy, as row RM50 wipes it, unless that wipe comes after. If an invited person's app exists when this build deploys, this row is decided again before the deploy. | Rebuild each app at the deploy: no person's app exists to rebuild. Keep the old calls and message beside the new until no served build holds the old Client: it keeps what Phase 5 exists to delete. Load the Client from the platform rather than from each build: a change to building and serving, for when an app someone keeps would break. A migration that drops and creates the table again: there is no data to carry. |
| D41 | A write held during a batch is sent once the batch's step is applied, and only its host decides it (Larry, 2026-12-17, during the build). The tab decides no write it holds, so D22's second sentence no longer stands. A later version of a resource may be the tab's own commit, which only the host can tell apart: a repeat of a committed transaction is answered with the moment it committed at (ADR-005). | Decide a held write in the tab from the batch's end moment, as built from 2026-12-09: once every commit started a batch, a repeat of the tab's own commit made during that batch was told `conflict` where its host answers `committed`. Skip the tab's own commits when deciding: the tab would have to know which versions are its own. A field on the wire marking the tab's own commit: more to build, to keep a decision the host already makes. |
| D42 | `NebulaClient.handleResourceUpdate` goes (Larry, 2026-12-18, at the hand-off). No mesh node sends it once the notice's branch is gone, since a batch's step applies each resource through `applyResourceUpdate`, which has no `@mesh()`. `gateway-stamps-the-chain` forges its push into a co-member's tab through `handlePush`, the method a host calls. | Keep it, with a comment saying why. Any host the tab holds something at could still push a whole snapshot into its store, and no test covered that path. |
| D43 | A Client sends a subscribe only while it is connected, and every connection, the first included, subscribes everything the page holds (Larry, 2026-12-18, at the hand-off). `MeshClient` restores a profile this way, so `ClientResources`' rosters and the docs' `EditorClient` now do the same, and no Mesh API changes. The flag that kept the first connection from sending a subscribe again is gone. So is the second copy that a subscribe made while away used to send. | A Mesh hook that tells a Client when a connection is new. Every Client and node would carry it, and the connection state the Client already reports says enough. |

## Phases

Each phase ends with `npm run type-check` clean and the suites of every workspace it touched passing. It also runs the `/live` scenarios its change touches. `drive.ts all --fast` runs after Phase 3, Phase 4 and Phase 5, and Phase 8 runs the full sweep (`live.md`; `/build-task` § *2d*). Every scenario named here is under `apps/nebula/harness/scenarios/`, and each of its limbs names the mutation that reds it alone (`live-scenarios.md`). Where a criterion sits in the vitest-plugin lane, it says why. A mark of (Claude) names a mechanism chosen while writing the phases, which Pass 1 did not decide. The names the phases give new code, such as the log line `sync answered`, are the build's to change.

1. **A reaper removes every row of its address and has the tab's connection closed (DI4, D11, D34). An install and a wipe close each tab's connection the same way (D23).** The Client restores as it does today. On a connection reported as lost its restore writes each row again, so this phase needs nothing from the batch.
   - **The call that closes a tab's connection (D37).** Mesh gains `lmz.closeClient(target, handler)` on a node's `lmz`, and a Client's `lmz` gains nothing. Its JSDoc says that the tab reconnects and restores what it holds, whatever the reason for the close.
     - **The close has an entry of its own on the shared core, `__closeClient(envelope)` (Claude).** It sits beside the request door and the fire-back door. `lmz.closeClient` builds the envelope as `lmz.call` builds one, with the sending node's stamped chain. It sends the envelope to that entry on the tab's host, or calls the entry in place where `isForThisNode` says the sender is the tab's host. `#routeClientCall` dispatches a Client's frame only to the request door, so no Client frame can reach the close.
     - **Why an entry and not an operation in the envelope.** ADR-007 picks a mode by which entry is called, never by what a message says. A close the Gateway recognized in an envelope at the request door would break it. `#routeClientCall` passes a Client's own chain through unchanged, and `requirePassageIntoSender` returns at once for a Client sender. So any tab could close any other tab on a host it has passage into. `ClientGateway.closeAll` is the model: only `teardownScope` calls it, and that method is `@rawRpc()`-decorated.
     - **The entry runs `onBeforeCallToClient` against the tab's socket, which checks the tab's passage into the sending node (D37).** Before that it refuses an envelope whose caller is a Client, since only a node's `lmz.closeClient` sends one.
     - **It closes only an open socket, with 4408 and the reason `Host closed the connection` (Claude).** A tab with no open socket has nothing to close, inside the grace period or past it, and its next connection restores anyway. The entry never waits for a socket as `#socketToSendOn` does, so it never closes a socket that opened after the reaper ran. It closes through `#subscriptionLost`, so until Phase 4 it also marks the tab's next connection lost. That method's JSDoc then names both its callers.
     - **The handler hears only a failure (Claude):** a refusal at the entry, or a host that could not be called. The plane passes `resourcesResults.onPushUndelivered('close')`, which logs at `warn` and removes no row, so a failed close never runs the reaper again.
     - **`mesh.md` records the call.** § *`ClientGateway` is the server-side half of a Client* names the entry. It also gains the rule the close nearly broke, as a MUST NOT (Claude): no code on a host acts on what a Client's chain names except through the request door's checks, since the Gateway passes the chain through unchanged. A framework action takes an entry of its own, as the close does. § *`call()` + a continuation is the ONLY cross-node call surface* names `lmz.closeClient` beside `lmz.broadcast`.
   - **The reaper.** `Subscriptions.removeAddress(clientAddress)` loses its `sentAt`. It reads the address's rows through `idx_Subscriptions_clientAddress`, which this phase adds, and removes every one. `Resources.removeAddress` calls `closeClient` when it removed any. `onPushResult` loses its `sentAt` argument, and no send passes one.
   - **The row loses `subscribedAt`.** `subscriptions.ts`'s `CREATE TABLE` is edited in place, as `durable-objects.md` says of a table a test run creates fresh. Every type that carries the column loses it too.
   - **An install and a wipe.** `#record` hands every address it tells today to `#closeConnections`, which replaces `#notifyStale` (the build's name). That is each tab whose rows `Subscriptions.clear` removed, and each tab answered `checking` while the hook ran, which `#checkingFor` adds to `run.checking`. `#closeConnections` has each one's connection closed the same way, and sends no notice. A tab whose `checking` retries ran out holds a list it never filled, and the close is what fills it. `OntologyStaleError`'s `notice`, `decideStale`'s `restore`, and the notice's branch of `handleResourceUpdate` go. The tab's restore on its next connection is then refused as stale after an install, and reads every subscription whole after a wipe.
   - **F7 closes here, since no later phase changes the reaper.** The JSDoc of `removeAddress` and `onPushResult`'s comments drop the comparison of times. So does `mesh.md`'s `onPushResult(sentAt, …)` example, in § *`lmz.call` — the result-handler mechanics*. The JSDoc of `onProfileBroadcastResult` in `profile.ts` stops saying that the plane reaps the same way. The plane now removes every row of the address and has its connection closed, while the Profile drops only rows no newer than the send.
   - **Success criteria (capable of failing):**
     - **In the baseline lane, beside `reaper-wiring.test.ts`,** a tab holds rows at its Star with its socket open, and the Star's reaper runs for its address. Every row goes, the socket closes with 4408, and the tab's next connection writes its rows again. The order this covers, a reaper that lands after the tab's restore, has no lane that arranges it on demand (row RM326), so the test runs the reaper itself. *Mutation:* drop the call to `closeClient`, and the socket stays open.
       - **Calls in flight settle once across the close.** Before the reaper runs, the tab starts a transaction, an `idempotent` read and a tree write through `callAsync` with no `idempotent`, and the Star starts a call to the tab. Each settles once after the reconnect, and the tree write commits once. *Mutation:* reject each call in flight on 4408. *Amended at the build:* only the transaction runs in the baseline lane. The others run in `packages/mesh/test/close-client.test.ts`, with a generic write, read and host call in place of the tree write. The baseline lane's grace period, 100 ms, is shorter than a Client's first reconnect, so a call there outlives it.
       - **A close finds no open socket.** The tab's socket drops, the reaper runs inside the grace period, and the tab reconnects. The new socket stays open. *Mutation:* wait for the tab's socket as `#socketToSendOn` does, and the close lands on the new one. *Amended at the build:* this limb runs in `packages/mesh/test/close-client.test.ts`, for the grace period's reason above.
     - **The same for a second host.** The Galaxy's reaper runs for a tab its Star hosts, and that tab's socket closes. *Mutation:* send the envelope to the Galaxy's own Gateway, and the socket stays open.
     - **The same for a second host below the tab's host, as on the account page.** The Galaxy's reaper runs for a tab the Universe hosts, whose viewer holds dominion over the Galaxy, and that tab's socket closes. *Mutation:* check the sending node's dominion over the tab's host in place of the tab's passage into the sending node, and the socket stays open.
     - **In `packages/mesh/test`, a Client cannot close another Client.** A tab's frame addressed to a peer tab on the same host, naming the close's method, is refused as not mesh-callable, and the peer's socket stays open. So is one addressed to a peer on a second host. *Mutation:* recognize the close by the envelope's content at the request door.
     - **In the baseline lane, a sibling Star cannot close a tab it may not send to.** `acme.crm.tenant2` calls `lmz.closeClient` for a tab that `acme.crm.tenant1` hosts. The handler hears the refusal, and the socket stays open. No path on the running system sends such a close, since a node closes only a tab it sent to, so the test sends it. *Mutation:* skip `onBeforeCallToClient` at the close's entry.
     - **On the running system, `dev-star-follows-the-build`'s limbs that wait on the notice wait on the close instead.** Each claim has a mutation of its own:
       - **A page on the old version reloads onto the new build.** *Mutation:* skip the close in `#closeConnections`, and the page never reloads.
       - **A page already on the new version keeps its lists without reloading.** *Mutation:* refuse that page's restore as stale, and it reloads. *Amended at the build:* the restore that mutation names is gone, so the mutation run reloads the page when a spent `checking` names the page's own version.
       - **After a wipe, limb 7's page takes its lists again.** *Mutation:* skip the close on a wipe, and the page keeps its old lists.
       - **Limb 6 holds the hook past the `checking` retries, and the list fills after the install.** *Mutation:* close only the addresses `Subscriptions.clear` returned.
       - Limb 7's old mutation, a notice that names no version, goes with the notice.
     - `grep -rnE 'subscribedAt|sentAt' packages/resources/src .claude/rules/mesh.md` prints nothing. Today it prints lines in `subscriptions.ts`, `resources.ts` and `mesh.md`. *Mutation:* leave `sentAt` on `onPushResult`.
     - `grep -n 'reaps the same way' packages/mesh/src/auth/profile.ts` prints nothing. Today it prints the line in `onProfileBroadcastResult`'s JSDoc.

2. **The host answers `sync`, beside the calls it replaces (DI3, DI4, DI8 and DI11).** No Client calls it until Phase 3, so the old entries stay until Phase 5.
   - **The call.** `ResourcesRequests` gains `sync(ontologyVersion, request)`, called through the host's `resources` gate as the old entries are. A batch's first call names the tab's moment and its list of subscriptions. A tab with no moment at the host names none, and every subscription in its list is added. A later call also names the end moment, the subscriptions the first page admitted, and the cursor the last page handed back.
   - **What refuses the call (D6, DI3).** A stale ontology version refuses it, on any page, as it refuses a `catchUp` today. So does a call with no list. So does a list longer than `SYNC_SUBSCRIPTIONS_MAX`, 1,000 in `query-hash.ts` (Claude), which bounds the first page's writes. The Client refuses a subscription past the cap at once, so only a forged call meets the host's refusal. *Amended at the build:* it refuses with `QuotaExceededError`, the web's name `mesh.md` gives a Client's own quota refusal, which the host's per-type cap already uses. It counts the subscriptions the page holds at the mesh node, resources by id and lists together, and a resource a stale write reads once is not counted (§ *Build notes*). So does an end moment later than the host's latest, or earlier than the tab's moment.
   - **What refuses one subscription (ADR-024).** Every page gates each subscription it names on the call's version, as `#gateClientOp` gates a subscribe today. It gates a query by its `typeName`, and a resource by id or a refused-write id by its stored type. A type the call's version does not admit refuses that subscription's entry, or that id, and never the call. An app's type named in a call that carries no version, as the account page's do, is such a type.
   - **During an install's hook run (Claude).** `#gateClientOp` answers `sync` `checking`, as it answers a subscribe today, and `#checkingFor` adds the tab's address to `run.checking`. The close after the install then starts the tab's next batch (Phase 1).
   - **The first page.** It takes the host's latest moment as the end moment. It reads the tab's rows by address, writes a row for each named subscription that has none, and removes each row the call does not name (D18). It sends a query's roster where the batch added or removed a person (D21). It answers each subscription that is denied, refused or to be read whole (DI8).
   - **A row `sync` writes keeps `sub` and the admin verdict from the call's claims,** and the call writes a row again where they differ, as a catch-up does. A query's row keeps both for good, for the reply stream (D39). A resource's row keeps them until Phase 5, since the message still checks them until then.
   - **The pages, in DI3's parts and order.** `doCatchUp`'s merge of one read of `idx_Snapshots_written` for each type, and `patchOf`, are carried over into the written part. The by-id part reads each resource by key at both moments. The moved part reads the tree at both moments, as `doCatchUp` does. Each whole read is the one-time read begun at the end moment, with `#readSubtree`'s rule for the tree's shape (D32). Every page checks `#readsQuery` against today's grants (D26).
   - **What the caller may read, part by part (`security.md`'s rule for reads).** `_OrgNode` asks passage alone, and every other type asks the tree's `read`.
     - **A value comes only where an admitted subscription holds the resource at the end moment (DI3).** A resource that left a held query comes as an id in that query's entry, with no value, unless another admitted subscription holds it.
     - **The by-id part checks `read` for each resource at the node it sat at as of the end moment (D16), refused-write ids included.** A refused-write id the caller cannot read comes marked denied, with no value.
     - **The moved part admits a resource only under D32's rule,** at a node under the query's node at the end moment, or at a node that left it where the caller holds `read` now.
     - **A patch's base must sit at a node the caller reads now (Claude).** Where a resource's version at the tab's moment sat at another node than its version at the end moment, the host checks `read` at the base's node. Where that fails, it sends the resource whole.
   - **The figures (D36, Claude).** A page carries at most 4 MB of what it sends and reads at most 50,000 rows. They are constants in `query-hash.ts`. `Resources` takes smaller figures as an option, which only the baseline test app's hosts pass, so a test can end a page early without writing 4 MB. The first page's reads of rows count toward the limit. DI10 measures both.
   - **Every fixture that fills a page reads the figure from `query-hash.ts`'s export,** and asserts as a `fixture guard` that it ends the page where its limb says. On the running system a `Deal` with 1.5 MB in its `notes` stays under a Durable Object's 2 MB row, and three of them pass the 4 MB budget, so their batch takes two pages. *Amended at the build:* `one-engine-answers-every-call`'s `HALF_PAGE` fills a one-time read's page, so it keeps reading `QUERY_PAGE_BYTES`. A change to D36's figures then reds the fixture, where it would quietly make a one-page batch.
   - **The log line (Claude).** Each page logs `sync answered` under the namespace `nebula.Resources.sync`. Its fields:
     - the address and the end moment;
     - `page`, the page's index from 0;
     - the parts it read, the rows it read and `hasMore`;
     - `subscriptions`, each subscription's answer keyed as `catch-up answered`'s `queries` are: `patched`, `readWhole`, `denied` or `refused`. A batch that names more than 100 subscriptions logs the first 100.
   - **Success criteria (capable of failing):**
     - **On the running system, a new scenario `sync-answers-in-pages`** calls `resources.sync` through a real `NebulaClient`'s `lmz.callAsync`, since no Client method makes the call until Phase 3. Its limbs:
       - **DI3's worked batch.** A tab holds an open-deals list and `d1` by id at a moment. `d1` then changes several times, and enough deals are written to fill two pages. `d1` comes once, as one patch, and the answer ends at one end moment. *Mutation:* send a resource at each of its writes, and `d1` comes more than once.
       - **A page ends among one moment's writes.** One transaction writes more than a page holds, and the next page starts after the last write the first one read. No write is sent twice or skipped. *Mutation:* hand back the moment alone.
       - **The moved part.** A node moves under the list's node, and its deals come in order of resource id, each whole, with the list's entry naming them entered. *Mutation:* put back the whole read of a query whose moved resources pass the budget.
       - **A grant removed between pages.** The page after the removal answers the list denied. *Mutation:* check grants on the first page alone.
       - **A commit between pages is not on them.** After page 1, a commit changes a resource page 1 sent and one due on page 2, and a node moves under the list's node. Page 2, called with the end moment and the cursor, answers as of the end moment. *Mutation:* read page 2 at the host's latest moment.
       - **A made-up end moment.** A call that names an end moment from before a removal of `read` is answered denied. *Mutation:* check grants as of the end moment.
       - **The call's bounds, one call each.** An end moment later than the host's latest is refused. So is one earlier than the tab's moment, a call with no list, and a call with a stale version. *Mutation:* drop that one bound, for each.
       - **A version gate on a later page.** A call with no version names an app's type on page 2, and that entry is refused while the call goes on. *Mutation:* gate on the first page alone.
       - **A resource that leaves for a node the caller cannot read.** Deal `d7` moves to `finance` and is written there, and alice reads `sales` and not `finance`. `d7` comes as an id in the open-deals list's entry, with no value. *Mutation:* send the net change of every resource a held query held at either end.
       - **A held by-id resource whose `read` is removed** is answered with `deniedNodes`, carries no value newer than the removal, and loses its row. *Mutation:* skip the check in the by-id part.
       - **A refused-write id at a node the caller cannot read** comes marked denied, with no value. *Mutation:* skip the check for refused-write ids.
       - **A resource that enters through the moved part under a node the caller cannot read** is not sent. *Mutation:* skip D32's rule in the moved part.
       - **A made-up tab moment.** A call names a moment when `d2` sat in `finance`, and `d2` is back in `sales` now. `d2` comes whole, never as a patch from its `finance` version. *Mutation:* skip the check on a patch's base.
       - **Rows.** A first call naming two subscriptions where the host holds rows for three leaves two. A commit to the dropped one then sends the tab no message. The barrier is a later commit to a held one, whose `{ moment }` arrives with no frame for the first commit ahead of it. Frames from one host arrive on one socket in the order it sent them, so no settle is needed. *Mutation:* skip the removal.
       - **A roster.** A batch that drops a chat's messages query sends a tab watching that roster the roster without the dropper. *Mutation:* skip the roster on removal.
       - **A resource by id is read by key.** A tab that holds only `d1` reads no row of the timeline, which the log line's count of rows shows, though 1,000 deals were written. *Mutation:* read it from the timeline with the queries.
     - **In the baseline lane, with the figures lowered through the option,** a page that reads its limit of rows passing over writes of one resource ends with `hasMore` and no resource on it. A batch whose rows are all held writes no row, as C3 says, which `rowsWritten` shows. Both read what only a test of the host can see: the figures through the option, and the SQL cursor's count. *Mutation:* count only the rows a page sends. *Second mutation:* write each named row again.

3. **The Client subscribes in batches (DI2, and DI4 to DI8).** After this phase every path that changes what the tab holds from a host is a batch.
   - **The list.** `MeshNodeResources` keeps the list of subscriptions the tab holds at its host, beside `#moment`. `resources.subscribe`, `subscribeCurrent`, `subscribeLatest` and `subscribeDeleted` keep their signatures. Each adds to the list and returns its handle at once. A handle's dispose takes its subscription off the list. The store's `unsubscribeGraceMs` still delays the dispose.
   - **Grouping (DI6, D21).** A change to the list queues a microtask, which sends one batch for each host whose list changed. `#firstRead`, `#sendSubscribe` and `#catchUp` each go into the next batch instead of making a call. The Client stops calling `unsubscribe` and `unsubscribeQuery`.
   - **One batch at a time at a host (D28).** A batch asked for while another runs waits, and then names the list as it stands. A batch hands each later call what the last page handed back. It keeps each page as it lands, and applies them in one step after the last, as `#runCatchUp` does. The step moves `#moment` to the end moment (DI5, D24).
   - **What starts a batch.** These start one:
     - an add or a drop;
     - a message whose moment is later than the tab's, put off while a batch runs and judged after its step (DI7);
     - every new connection (D33);
     - a write refused as stale.
   - **Every new connection also sends each roster the tab watches and each transaction in flight again, and nothing waits first (D38).** `ClientResources.onSubscriptionRequired`, `NebulaClient`'s override of it, `SHARED_CAUSE_SPREAD_MS`, the Client's `random` option and the wait's code go. A transaction's resend goes out at once, outside D22's hold, as `resendInFlight`'s does today, and the transaction settles on the resend's answer (DI4). Phase 4 takes the report out of Mesh.
   - **A subscription answered `checking` during an install (Phase 2) is named again in the next batch,** up to `CHECKING_RETRY_LIMIT` times, as a subscribe is today. Past that the Client sends nothing more for it. The close after the install starts the batch that fills it (Phase 1).
   - **Writes are held from a batch's send until its step,** whatever started it (D22).
   - **A cut-off and a failure (D24).** A batch whose socket drops starts again from the tab's moment and keeps no page. A refused page and a timeout while connected count toward `CATCH_UP_FAILURE_LIMIT`, and a step sets the count back to zero.
     - **A page's call passes no `idempotent` (DI5, Claude).** Each batch carries an id of its own in the Client, and an answer for a batch the Client no longer runs is dropped. D28's wait counts only a batch still running.
   - **Each handle's `ready` settles on its own subscription's entry (DI8, ADR-026).** A denied subscription leaves the list and ends (D19).
   - **What goes on the Client.** These go:
     - `#holdOwnCommit` and `#ownCommits` (D17);
     - `QueryEntry.moment` and `#startsCatchUp`'s comparison of `previousMoment`;
     - `step.missed` and `step.momentsOnly`;
     - the restore that `#scopeAdminChanged` starts. Every new connection already sends a batch (D38), and the socket a new token opens carries that token's claims to it.
   - **The message's patches go unread.** The host still builds them until Phase 5, and the tab reads only the message's moment.
   - **The host's `#fanOut` stops skipping the writer's tab here** (DI9). The Client keeps no copy of its own commit from this phase on, so its tab hears of the commit only through the message.
   - **F8 closes here.** Every scenario that `grep -rln 'catch-up answered' apps/nebula/harness/scenarios` lists waits on `sync answered` instead, with `loggedAfter`, as row RM325 asks. Today that grep lists `galaxy-tree-from-a-star`, `push-survives-token-lapse`, `query-catches-up`, `resubscribe-when-lost` and `tree-change-moves-lists`. Each such scenario's `bootVars` `DEBUG` gains `nebula.Resources.sync`, since a namespace it leaves out prints nothing (`live-scenarios.md`). The baseline readers, `query-holds-its-result.test.ts` and `resubscribe-on-signal.test.ts`, read `sync answered` too.
   - **The scenarios this build changes (Claude).** Each row is a limb of today's registry, the phase that changes it, and what it then asserts. A limb keeps its own mutation unless its row names another. Phase 4 and Phase 5 each change the rows that name them.

     | Scenario, limb | Phase | What it asserts then | From | Mutation |
     |---|---|---|---|---|
     | `resubscribe-when-lost` 1 | 3 | Studio's thread comes back through its batch, read from `sync answered` | D33 | Answer every held list `readWhole` |
     | `resubscribe-when-lost` 2 | 3 | Inverted: the token rotation's new connection sends one batch, which writes no row | D33 | Write each named row again |
     | `resubscribe-when-lost` 3 | 3 | Inverted: the 2 s reconnect sends one batch at each host, and the push sent in the gap arrives once | D33, D38 | Send no batch on a new connection |
     | `resubscribe-when-lost` 4 | 3, then 4 | The batch after 8 s writes each row again and names the Chat, and the reaper's receipt stays. Phase 4 drops "told `true`" | D34, D38 | Send no batch on a new connection |
     | `resubscribe-when-lost` 5 | 4 | The second connection closes the first with 4409, and the next push arrives on it. "Told `false`" goes | D38 | Skip the 4409 close |
     | `resubscribe-when-lost` 6 | 3 | A member promoted to admin keeps reading the Chat they hold by id once the grant they were first read under is revoked. The revoke's message starts a batch on the socket the refreshed token opened, under claims that admit the Chat by dominion | D10, D38 | Check the batch's access with no dominion |
     | `resubscribe-when-lost` 8 | 4 | Becomes Phase 4's limb, a profile comes back | D38 | Phase 4's |
     | `push-survives-token-lapse` 1, 3 | 3, then 4 | Count the tab's `sync answered` lines where they count `subscribe-resource` and `catch-up answered`. Limb 3's list matches a fresh read after the batch its return sends, and Phase 4 drops what the return was told | D33, D38 | Send no batch on a new connection |
     | `stale-write-catches-up` 1 to 3, 5, 8 to 10 | 3 | Count `sync` frames where they count `"catchUp"` frames. The random wait goes, and limb 1's stall alone opens its window | D38 | Each limb's own |
     | `stale-write-catches-up` 4 | 3 | Inverted: A's own commit reaches A as a message, its batch brings the commit with the host's defaults, and A's update after that step is not refused | D17 | Skip the writer in `#fanOut` |
     | `stale-write-catches-up` 7 | 3 | A list added during the stale write's batch goes in the next batch, which waits for it | D28 | Replace the running batch |
     | `tab-at-one-moment` 1 to 3 | 3 | Retired. No subscription joins outside a batch: an add waits for the batch running (D28), and is read as of its own batch's end moment (DI3). `view-opens-in-one-batch` and `sync-answers-in-pages` hold those properties | D28, DI3 | None |
     | `query-holds-its-result` 1 | 3 | Counts `sync answered` where it counts `nebula.Resources.subscribe` `arrived` | DI6 | Its own |
     | `query-holds-its-result` 5 | 5 | A commit lands through its batch in one step, and both lists match a fresh read. The 256 KiB size goes | D2 | Apply each page as it lands |
     | `dev-star-follows-the-build` 6, 9 | 3 | Count `sync answered` where they count `nebula.Resources.subscribe` `arrived`. Limb 9 still finds none in the six seconds after the ops end | D6 | Its own |
     | `query-catches-up` 2, 3 | 3 | Read `sync answered`'s `subscriptions` where they read `catch-up answered`'s `queries` and `resources`. Limb 2 still finds no whole read of either list | DI3 | Answer every held list `readWhole` |
     | `galaxy-tree-from-a-star`, `tree-change-moves-lists` | 3 | Wait on `sync answered` where they wait on `catch-up answered` | F8 | Their own |
     | `catch-up-keeps-failing` 1 to 4 | 3 | Count batches that time out, by `sync` frames. A drop is still no failure | D24 | Their own |
     | `one-engine-answers-every-call` 2, 16 | 3 | Count tab B's `sync` frames | DI2 | Their own |
     | `one-engine-answers-every-call` 9, 10 | 5 | Send `sync` where they send `catchUp`. Limb 9's barrier is tab B's batch. The header's `PUSH_BYTES` and the guard beside `HALF_PAGE` go | DI8 | Their own |
     | `scope-hosts-its-clients`, `unwritten-profile-heals` | 4 | Drop what they read of the report | D38 | Their own |

   - **Success criteria (capable of failing):**
     - **On the running system, a new scenario `view-opens-in-one-batch`.** Its limbs:
       - **A view whose setup opens two lists and a resource by id sends one batch,** which the count of `sync answered` lines for the tab's address shows. *Mutation:* send each subscribe as its own batch.
       - **A batch for an added list names the held ones** (D7). A component mounts and adds a list, and the batch's log line names the lists already held. *Mutation:* name only what was added.
       - **A route change.** The person leaves the deals view and comes back within `unsubscribeGraceMs`, and no list is read whole. After the wait, the return reads the list whole. *Mutation:* drop at once.
       - **A batch that waits for a running one** (D28). A large list is added, then a small one during its pages. The small one's batch starts after the large one's step. *Mutation:* replace the running batch.
       - **One step.** The store shows nothing of a two-page batch until its last page lands. *Mutation:* apply each page as it lands.
       - **One refused subscription refuses only itself** (DI8). The view opens two lists and a third whose filter the host refuses. The two arrive in the batch, and the third's `ready` rejects with the Error a subscribe would throw. *Mutation:* reject the whole batch on one refused subscription.
       - **A page answered after its socket dropped.** The limb closes the tab's socket as its first page's call leaves, and the tab reconnects inside the grace period. The Gateway then hands the first page's answer to the new socket, which the limb asserts arrived. The tab applies only its new batch, and its moment is that batch's end moment. *Mutation:* apply an answer for a batch the Client no longer runs.
     - **`tab-at-one-moment` gains limbs.**
       - **A save made while a batch runs is sent after its step** (D22). *Mutation:* hold writes only for a batch on a new connection.
       - **The writer's tab.** The tab holds the resource by id and by no list, and nothing else commits until the limb reads the tab's copy. After a save, that copy carries the fields the host's `@default` filled, once the batch its own message started is applied. *Mutation:* skip the writer in `#fanOut`.
       - **A cut-off.** The socket drops after the first page of two, and the next batch names the tab's old moment. *Mutation:* resume from the last cursor.
     - **`resubscribe-when-lost` gains limbs.**
       - **A 200 ms blip inside the grace period sends one batch at each host with no random wait** (D33, D38). *Mutation:* wait on every new connection.
       - **A save in flight while the socket stays down past the grace period resolves once after the reconnect** (D38). *Mutation:* skip the transactions' resend on a new connection.
       - **A roster comes back.** Carol joins a chat while alice's tab is away past the grace period, and dave joins once it is back. The roster alice watches shows both. *Mutation:* skip the rosters' resend on a new connection.
     - **In the baseline lane, a changed admin bit reaches a query's row with the next connection's batch** (D39). `resubscribe-on-signal.test.ts`'s case for a dropped `scopeAdmin` holds a list as well as the resource by id. Once the token lapses and the socket reopens, the list's row reads verdict 0, and the by-id handle ends with `PermissionDeniedError`, as today. *Mutation:* skip `sync`'s comparison of the verdict, so the row keeps 1.
       - **A `connect()` after a `disconnect()` sends a batch that brings what changed meanwhile,** which closes row RM206. *Mutation:* clear the list on `disconnect()`.
     - **`grant-needs-a-new-subscribe` gains a limb.** A list denied in a batch stays denied after the grant comes back, and a reload brings it back (D19). *Mutation:* name a denied subscription in later batches.
     - Every scenario that waited on `catch-up answered` passes, waiting on `sync answered`, and so does every row the table above gives Phase 3.

4. **The Gateway stops reporting a lost connection, and every Client restores on each new connection (D38).** Phase 3 already took Resources off the report, so only Mesh reads it here.
   - **The Gateway.** `subscriptionRequired` leaves the handshake in `gateway-messages.ts`. `#isSubscriptionRequired`, the grace period's `lost` and the attachments' `subscriptionsLost` go. `#subscriptionLost` then only closes an open socket with 4408, and takes a name that says so (Claude). The grace period stays, with the answers it holds for a Client between sockets. The JSDoc table of a Client's states loses its last column.
   - **`MeshClient`.** `onSubscriptionRequired` and its config option go. Every new connection sends each live profile subscribe again. That replaces today's two branches: the report's resend of every profile, and the resend of one still waiting or answered never-written. A Client that restores something of its own does it in `onConnectionStateChange`.
   - **`lmz.closeClient`'s JSDoc** says only that the socket closes and the tab reconnects.
   - **Guidance and docs.** `mesh.md`'s bullets on `callAsync` drop the reconnect's report, and say a transaction goes again on every new connection. `website/docs/mesh/lumenize-client.mdx`, `gateway.mdx` and `getting-started.mdx` teach restoring on every connection, and the `packages/mesh/test/for-docs` examples they check change with them. `calls.mdx` and `managing-context.mdx` check examples from the same files, `calls/editor-client.ts` and `getting-started/editor-client.ts` among them.
   - **The harness.** `apps/nebula/harness/lib/socket-stand-in.ts` and each scenario that reads the report drop it.
   - **Success criteria (capable of failing):**
     - `grep -rnE 'subscriptionRequired|SubscriptionRequired|subscriptionsLost' packages apps website/docs .claude/rules --exclude-dir=node_modules --exclude-dir=.wrangler --exclude-dir=dist --exclude-dir=.artifacts` prints nothing. At `fce9240`, the commit before Phase 4, it printed lines in 22 files. *Mutation:* keep `subscriptionRequired` on the handshake.
     - **On the running system, `resubscribe-when-lost` gains a limb: a profile comes back.** Bob renames himself while alice's tab is away past the grace period. Once it is back, it shows his new name. *Mutation:* send again only the profile subscribes still waiting.
     - Every scenario that read the report passes without it, `unwritten-profile-heals` among them, and so does every row Phase 3's table gives Phase 4.
     - `npm run test:doc` passes, so no checked block in the five pages above still shows the report.
     - `drive.ts all --fast` passes, since every scenario's Client reconnects through this code.

5. **The message carries its commit's moment alone, and the calls `sync` replaced go (DI9, D10 and D13).**
   - **The message (D2).** `#fanOut` finds the rows of what a commit touched as today. It builds no patch and checks no subscriber's read. `#recheckGrant` finds its rows as today and sends each the commit's moment. `#sendMessages` sends each touched tab `{ moment }` once.
   - **A send that throws fails no write** (DI9). The sends move out of the transaction's `try`. A throw is logged at `error` with the Error itself, and the commit's observer runs whatever the sends do. This closes row RM226.
   - **What goes on the host.** These go:
     - `QueryPush`, `ResourceDeniedPush`, `PUSH_BYTES` and `momentsOnly`;
     - the `QueryMoments` table, its entry in `PLANE_TABLES`, `lastPushMoment`, `setLastPushMoment` and `#dropMomentIfUnused`;
     - a resource row's `sub` and admin verdict, and the `CHECK` constraints that named them. A query's row keeps its verdict, renamed `dominionOverHost` (D39);
     - the subscribe entries on `ResourcesRequests`: `subscribe`, `subscribeCurrent`, `subscribeLatest` and `subscribeDeleted`, with `doSubscribe`;
     - `catchUp`, `unsubscribe` and `unsubscribeQuery` on `ResourcesRequests`, with `doCatchUp`;
     - `CatchUpRequest`, `CatchUpPage` and `SubscribeAnswer`;
     - the claims Phase 2 had `sync` write on a resource's row.
   - **`#targetsForQuery` reads the renamed column, and its JSDoc stops citing the per-push recheck,** which this phase removes. The reply stream is now the one reader of a row's verdict (D39).
   - **The tests that read a row's verdict read a query's row, or stop reading it.** `grep -rln dominionOverHostAtSubscribe apps/nebula/test packages/resources/test` lists them, and the first grep below holds the rename. A limb that checked a resource row's verdict, as `confine-org-plane.test.ts`'s rows for a covering admin and a granted member do, moves to the list those two hold.
   - **`KEPT_GENERATION` in `apps/nebula/harness/lib/kept-app-names.ts` is bumped here,** since this is the last phase to change the `Subscriptions` table and no deployed run comes before Phase 7 (`durable-objects.md`).
   - **Standing guidance and docs change here, since no later phase changes the calls.**
     - `mesh.md` § *Nebula reaches its resources the way an app does* lists `sync` where it lists `catchUp`.
     - `security.md`'s rule for a read of `_OrgNode` names a batch's pages where it names a push and a catch-up.
     - `website/docs/nebula/api-reference.md` says batch where it says catch-up, as in `OutOfSyncError`'s row. So does `coding-your-ui.md`, whose `stoppedWith` row says catch-ups keep failing. `node apps/nebula/scripts/gen-platform.mjs` regenerates `platform-embed.ts`.
   - **Success criteria (capable of failing):**
     - `grep -rnE 'QueryMoments|QueryPush|ResourceDeniedPush|PUSH_BYTES|CatchUpRequest|CatchUpPage|SubscribeAnswer|dominionOverHostAtSubscribe|unsubscribeQuery\b|resources\.catchUp|doCatchUp' packages apps website/docs .claude/rules --exclude-dir=node_modules --exclude-dir=.wrangler --exclude-dir=dist --exclude-dir=.artifacts` prints nothing. Today it prints lines in 32 files. *Mutation:* keep `doCatchUp`.
     - `grep -rlnE 'catch-up|catchUp' website/docs/nebula apps/nebula/platform apps/nebula/src/platform-embed.ts` prints nothing. Today it prints `coding-your-ui.md`, `api-reference.md` and `platform-embed.ts`. *Mutation:* skip the regeneration, and the grep prints `platform-embed.ts`.
     - `grep -rlnE '"catchUp"|"subscribe"|random: \(\) =>|SHARED_CAUSE|moments alone|subscribe-resource|catch-up answered|nebula\.Resources\.(subscribe|catchUp)\b' apps/nebula/harness/scenarios` prints nothing, so no scenario still reads what this build took away. Today it prints each scenario Phase 3's table names, except `scope-hosts-its-clients` and `unwritten-profile-heals`. *Mutation:* leave `query-holds-its-result`'s `random: () => 1`. *Amended at the build:* it prints `catch-up-keeps-failing.ts`, whose `random: () => 0` is MeshClient's reconnect jitter, which the build kept. That is the one line it may print.
     - Every row Phase 3's table gives Phase 5 passes.
     - **`child3-targets.test.ts` still reddens under its own mutations once the column is renamed** (D39). Forcing the verdict to false leaves `admin@example.com` with no chunk, and forcing the filter true sends `denied` one.
     - **On the running system, `grant-needs-a-new-subscribe` gains a limb.** Carol removes alice's `read` on a node. Alice's tab receives `{ moment }` and nothing else, then its batch answers the list denied (C4). *Mutation:* send the denial in the message, as `#recheckGrant` does today.
     - **In the baseline lane, a row naming a binding the Worker does not declare makes a commit's send throw.** The writer's transaction resolves, and the commit's observer runs. No running stack can write such a row, since the Gateway builds every chain from the socket's verified origin (`gateway-stamps-the-chain`), so the test writes it. *Mutation:* put the sends back inside the `try`.
     - **In the baseline lane,** a commit that touches several live queries writes as many rows as one that touches none, which `rowsWritten` shows (Goal 2). The count is the SQL cursor's, which only a test of the host reads. *Mutation:* keep `setLastPushMoment`.
     - `drive.ts all --fast` passes.

6. **A batch cut off again and again is logged and shown to the person (D29, D35).**
   - The Client counts the batches in a row cut off at a host, in memory, and a step sets the count back to zero.
   - From the third, each cut-off logs `batch cut off again` at `error`, with the host, the count and the pages it discarded.
   - The count is set on `store.lmz.connection.batchesCutOff`. From the third, one toast goes onto `store.lmz.toasts`, through `addPlatformToast`: "Your connection keeps dropping. Recent changes are not saved yet."
   - **The docs name the count and the toast.** `coding-your-ui.md`'s table of `store.lmz.connection` and `api-reference.md`'s, in § *`store.lmz.connection`*, gain `batchesCutOff`. `coding-your-ui.md` § *Toasts* names the toast, and says a page adds none of its own for it, as it says of `OutOfSyncError`'s. `gen-platform.mjs` regenerates `platform-embed.ts`.
   - **Success criteria (capable of failing):**
     - **On the running system, `catch-up-keeps-failing` gains a limb.** Its socket drops after the first page of a two-page batch three times running. The log line and the toast both appear, and `batchesCutOff` reads 3. A batch then lands, and the count reads 0. *Mutation:* set the count back to zero on each new connection, and no toast appears.
     - `grep -n 'keeps dropping' website/docs/nebula/coding-your-ui.md apps/nebula/src/platform-embed.ts` prints a line for each file. Today it prints nothing.

7. **DI10's measurement runs once, and its `RESULTS.md` gates nothing (D20).**
   - **A driver in `experiments/batch-cost/`,** a workspace of its own, holds 50 tabs on one list on the deployed test target. It commits to the list once a second and records what DI10 lists. It is no Worker, so no `experiment-` name applies.
   - **It runs twice.** It first runs on a deploy of the commit before the build's first, by `bash apps/nebula/scripts/deploy-test.sh` at that commit, and then on a deploy of `HEAD`. Each run counts only once the deploy's self-check matches its commit (`live.md`).
     - **The base run uses the base commit's Client (Claude).** That Client has no `sync`, and `HEAD`'s Client sends nothing else. So the driver calls only `NebulaClient` methods both commits have, and the base run copies it into a `git worktree` of the base commit and runs it there, against that commit's packages. No code from the worktree comes back.
   - **Success criteria:** `experiments/batch-cost/RESULTS.md` holds each figure DI10 names for both runs, beside the commits they ran on.

8. **The whole change passes the full local sweep, then a deployed pass of its own scenarios (`live.md`).**
   - `drive.ts all` passes, or `drive.ts all --rerun` after a fix. A flake is reported as one.
   - `deploy-test.sh` deploys `HEAD`, and every scenario this build wrote or changed passes against it with `HARNESS_TARGET_URL`. A red is first run on the commit before the build. The pass ends by reading the target's Workers Issues since it began.
   - **Rows this build closes or changes.**
     - Each window of row RM326 is checked against the new code, and the row says which are gone.
     - Rows RM206 and RM226 close.
     - Row RM81 says that it now covers only the agent's reply stream, the one reader of a row's admin verdict (D39).
     - Row RM325 records that a reconnect subscribes again.
     - Row RM329 leaves the table in `roadmap-pre-alpha.md`, and a line for it goes in that file's § *Shipped*.
   - **Production (D40).** This build changes stored shapes, so its deploy to production wipes it, unless row RM50's wipe comes after. An app built before the deploy is not carried. The build lands before the first invite, so no invited person's app exists then.

## Non-goals

§ *Beyond this task* names what this build leaves, and the home of each. These rows are also outside it. Filling the host's defaults in the Client is row RM335 (D17). A subscription made in a component's code, released with its component, is row RM334 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md), and this build adds nothing to it (DI6).

## Build notes

### Phase 1

**For Larry.**

- **A `checking` answer now names the version whose hook runs, not the installed one (Claude).** The file did not say which version such an answer names. `#checkingFor` named the installed version, so a page already on the new version read its own spent `checking` as naming another version and reloaded. That broke the criterion that such a page keeps its lists without reloading. Naming `run.row.version` lets `decideStale`'s existing rule settle it: a page on that version resolves, and a page on an older one reloads. An earlier draft added an `installing` field to `OntologyStaleError` and a branch in `decideStale`. The field always equalled the op's pinned version, so `/simplify` removed it. A call that carries no version never reaches `#settle`, so the account page cannot reload on such an answer.
- **`NebulaClient.handleResourceUpdate` had no production sender after this phase, and went at the hand-off (D42).** The phase retired only the notice's branch of it, as the file says. Only test code still called it: `index.ts`'s overrides, `harness-client.ts` and the scenario `gateway-stamps-the-chain`.
- **One of the four per-limb mutations on `dev-star-follows-the-build` differs from the file's wording.** The file says to refuse the new-version page's restore as stale. No edit refuses only a restore, so the mutation has a spent `checking` that names the page's own version reload the page. The scenario's header already names that as a red of limb 6.

**Retro notes.**

- **The baseline lane's grace, 100 ms, is shorter than a Client's first reconnect, 500 to 1000 ms.** An answer sent to a tab whose connection its host just closed is lost there, where production's 5 s keeps it. So a test that closes a tab's connection cannot also wait on that tab's own install answer. The fixtures install through a second Client that holds no subscription, as Studio and the Galaxy do in production. The limbs that need an answer to cross the close run in `packages/mesh/test/close-client.test.ts`, whose grace is 60 s.
- **The first `decideStale` change was a blanket "settle every spent `checking`".** It broke the old page's reload. Its mutation, `settle-every-spent-checking`, is now one the table catches.
- **2c found four nebula tests still asserting the notice.** `plane-wipe.test.ts` twice, `child2-query-subs.test.ts` m1 and `version-rule.test.ts`'s Galaxy drain read `lastErrorObject` for an `OntologyStaleError` the host no longer sends. Each now watches its tab's socket for the close, through `watching` in `reaper-support.ts`, and the drain also waits for the reload the restore asks for. They encoded the old behaviour (`calibration.md` §3(b)).

**The sweep.** The phase ran the full `drive.ts all`, Docker included. The install's close touches every scenario that builds an app, and the Client changed. 97 of 97 passed, with 2 parked, in 67.6 minutes, and none failed first.

**Edits outside the phase's diff, from `/simplify`.**

- `lmz-api.ts`: `callShared` and `closeClientShared` share `senderIdentity`, `buildEnvelope` and `extractHandlerChain`. The messages `call()` throws are unchanged, and `mesh-do.test.ts` and `mesh-worker.test.ts` match them.
- `CLOSED_BY_HOST` moved to `gateway-messages.ts` and is exported from `@lumenize/mesh/client`, so tests assert the reason by name.
- `packages/mesh/test/support/client-host.ts` holds `answerAt` and `closeFromHost`. `passage-step`, `resubscribe-and-redelivery` and `short-tokens` moved onto them.
- `apps/nebula/test/test-apps/baseline/reaper-support.ts` holds `everyRow`, `through`, `gone`, `fireBack` and `watching`. `reaper-wiring.test.ts` and the four tests above moved onto them.
- `Subscriptions.clear` returns the addresses, and the `DroppedAddress` type and its export are gone. `removeAddress` deletes with `RETURNING`, the repo's first use of it.
- `ClientResources.#onPushStale` lost its `canResend` parameter, whose only caller passed `false`.
- `star-serves-current-ontology`'s push counter kept its Error filter, and its comment no longer cites the notice.

**The untouched file, `apps/nebula/src/messages-api.ts`.** Its lines were mutated first. `blank-stable-kept` survived, so its line was left alone. The edit, committed on its own: `systemBlocks` cuts once, `USAGE_KEYS` types `MessagesUsage` and feeds a module-level `takeUsage`, and the reducer reads `p.index ?? 0` once. Not taken: the delta flush that repeats `model-stream.ts`'s, `parseInput` repeating `codegen-loop.ts`'s `parseToolCall`, and moving the empty-arguments fix into `finishAccumulator`. Each needs another file. A throw on a non-leading system message was also left, since no test covers that line.

**Close-out notes (candidate rows for `tasks/roadmap-backlog.md`).**

- The Profile's reaper still compares `subscribedAt` with the send's time, where the plane now removes the address. F7 keeps that difference, and a row could bring the Profile onto the plane's rule.
- `#afterSpread`'s `hold` parameter has one caller, which passes `true`. Phase 4 deletes the spread, so it is left for that phase.
- A WebSocket subclass that records closes lives in both `packages/mesh/test/close-client.test.ts` and `reaper-support.ts`. Sharing it needs a home both can import, such as `@lumenize/testing`.
- The `messages-api.ts` duplicates named above.

**Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message, and CAUGHT unless marked).

- From `packages/mesh`, in `close-client.test.ts`:
  - The Gateway's close leaves the socket open → the closes the watched socket heard.
  - The Client rejects each call in flight on 4408 → each call settles once after the reconnect.
  - The close waits for the tab's socket, as `#socketToSendOn` does → the new socket stays open.
  - The request door recognizes the close by the envelope's method → the peer's socket stays open.
  - The entry accepts an envelope whose caller is a Client → the refusal the handler hears.
  - The entry accepts an envelope that names no Client it hosts → the refusal the handler hears.
  - `lmz.closeClient` accepts a target that is not a Client's address → the throw at the call.
- From `apps/nebula`, in `reaper-closes-the-connection.test.ts`:
  - `removeAddress` closes nothing → the tab's socket stays open.
  - The Client rejects each call in flight on 4408 → the calls in flight settle once.
  - The Galaxy sends the close to its own Gateway → the Star's tab stays open.
  - The close checks the sender's dominion over the tab's host in place of the tab's passage → the account page's tab stays open.
  - The close skips `onBeforeCallToClient` → the sibling Star's close is not refused.
- From `packages/resources`, in `stale-decision.test.ts` and `ontology-hook.test.ts`:
  - `#checkingFor` names the installed version → the `checking` answer's `currentVersion`.
  - `decideStale` settles every spent `checking` → the old page's reload.
  - `decideStale` reloads on a spent `checking` that names the page's own version → the page on that version resolves.
- From `apps/nebula`, for the install and the wipe:
  - `#record` closes nothing → `install-closes-an-old-page`'s hook is never called, and `version-rule`'s drained subscriber hears no close.
  - The catch-up's `#versioned` says the op is no longer wanted → `stale-guard-and-retry`'s catch-up is not sent again.
  - `resetDevData` closes nothing → `plane-wipe`'s listener hears no close.
  - The wipe clears every kind but the roster → `plane-wipe`'s roster tab hears no close.
  - The install clears every kind but the query → `child2-query-subs`' query-only tab hears no close.
- From the repo root, on `dev-star-follows-the-build`:
  - The install closes no connection → limb 8, the top-level page never reloads.
  - The install closes only the tabs whose rows it removed → limb 6, the page on the new version misses its list.
  - A spent `checking` naming the page's own version reloads it → limb 6.
  - A wipe closes no connection → limb 7.
- From `apps/nebula`, in `messages-api.test.ts`, before the cleanup of the untouched file:
  - `systemBlocks` sends the history with the stable part, or drops the history → CAUGHT, both.
  - The cache mark always goes on the last block → CAUGHT.
  - `takeUsage` keeps only `output_tokens` → CAUGHT.
  - Every tool call's deltas go to index 0 → CAUGHT.
  - `systemBlocks` keeps a blank stable block → SURVIVED, so its line was left alone.

### Phase 2

**For Larry.**

- **A query that does not hash refuses the whole call, and so does an end moment on a first call (Claude).** The file lists what refuses a call and what refuses one subscription, and names neither case. A query `canonicalQueryHash` cannot hash has no key for its entry, so only a forged call sends one. A first call that names an end moment is forged as well, since the first page takes the host's latest.
- **A query not in its stored form is refused in its own entry.** The check is that its filter holds `'meta.latest': true` at the top level. Without it, a batch would register a query that no subscribe call makes.
- **The fixture is the chat's `Chat`, not the file's `Deal` (Claude).** The scenario works in the run's shared app, which has no build, so the Galaxy's chat ontology is the only app type it holds. A big Chat carries its 1.5 MB in its `title`.
- **`Star.syncPageFigures()` is the option's seam.** It is protected and answers `undefined`. The baseline app's `StarTest` overrides it to read `KV_SYNC_PAGE` at each page, so a test lowers the figures with one storage write. The Galaxy passes no figures.
- **`SyncPage.endMoment` is optional.** A host with no write has no latest moment, so its first page names none and hands back no cursor, and the batch ends there.
- **The moved part works out its candidates again on every page.** Both moments ride every call, so the set is the same on each page, and the host keeps nothing between pages.
- **Limb 6's mutation differs from the file's wording.** The file says to check grants as of the end moment. No edit does that, since `#readsQuery` reads today's tree through `evaluatePermissions`. The limb runs under limb 4's mutation, which gates grants on the first page alone, and a later call with a made-up end moment meets that too.
- **The first page removes every row its list does not name, the Client's own tree subscription included.** A Client that sends a batch naming less than it holds loses the rest. Phase 3 builds the list, and the hand-off checks this there.
- **`workflow.md`'s handle grep missed a handle from 20 up.** `(1[0-9]|[1-9])` matched no `D32`, and this phase's source walk used `[0-9]+`. The rule now reads `[1-9][0-9]*` (§ *Verifier panel*).

**Retro notes.**

- **`/simplify` found a real defect.** Each later page of the written part kept the span's start as its lower bound, with its resume as a second condition. So every later page re-read every write of the pages before it, uncounted by the budget. The plan shows one search of `idx_Snapshots_written` either way, so `query-sqlite.test.ts` asserts the rows SQLite read. `writtenInSpan` now builds one lower bound for each case.
- **The catch-up reads rows from `#rowsAt` and `#latestBefore` through one check.** Renaming only `#latestBefore`'s match column to `m0` failed `deleted-listing.test.ts`'s catch-up across a tree change. `#rowsAt` names its column `m0` too.
- **The scenario's first run failed limbs 8 and 15 on its own code.** Limb 8 passed an explicit `undefined` for the version, which a default parameter replaced, so `null` now stands for no version. Limb 15 subscribed the roster with a stored form, which the subscribe refuses, so it passes the plain query.

**The sweep.** `drive.ts all --fast`, run after the mutations. `#readPage`, `#readSubtree` and `#asLatest` serve every one-time read, catch-up and push, so the phase touches what most scenarios lean on. No Docker scenario reads differently, since the build box and Studio are untouched. 79 of 79 passed, with 1 parked, in 36.6 minutes, and none failed first.

**Edits outside the phase's diff, from `/simplify`.**

- `#asLatest` takes a list of clauses and answers each as `m0`, `m1` and on, so the written part reads one row per resource for every query of its type. `#latestBefore`, `#aroundCommit` and `#versionAt` pass a list, and `#rowsAt` names its column `m0`.
- `patchesBetween` serves `patchOf`'s changed branch, `#catchUpResource` and `#netChange`.
- `#readPage` takes the batch's `treeAt`, so a whole read shares the page's trees.
- `writtenInSpan` is exported for its plan test.
- The scenario uses `recordingSocket` from `harness/lib/socket-stand-in.ts` in place of its own socket stand-in.
- Four lists of what the `resources` gate hands back name `sync`: `resources-door.test.ts`, `galaxy-resource-surface.test.ts`, `scope-isolation.test.ts`'s reasons, and `version-rule.test.ts`'s walk. The walk asserts a stale version refuses the call and an app's type with no version refuses its entry. The phase's first full run of `apps/nebula` found all four red, since the narrow runs read none of them.

**Not taken from `/simplify`.**

- doCatchUp's admission, `holdsCaller` and merge copies, since Phase 5 retires `doCatchUp`.
- `#syncArrived`, which Phase 3's port of `stale-guard-and-retry` may read.
- Merging `SyncBudget`'s counters, which answer different stops.
- Moving the budget into `#readPage`, which would change one-time reads.

**The untouched file, `apps/nebula/src/studio-model.ts`.** Three constants and their JSDoc, with nothing to simplify. No edit, so no mutation.

**Close-out notes (candidate rows for `tasks/roadmap-backlog.md`).**

- `#pastCap` and `registerQuery` each call `forQuery` for one query.
- `holdsCaller` calls `#identity` for each row.
- `firstWrite` runs a statement for each resource the written part meets, which the stream could carry.
- `Subscriptions.reconcile` would serve Phase 5's row writes.
- The scenario's `until`, `limb`, `node` and invite-accept steps repeat other scenarios' copies, and could live in `harness/lib`.

**Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message, and CAUGHT unless marked).

- From `packages/resources`, in `query-sqlite.test.ts`:
  - A later page keeps the span's start as its lower bound, with its resume beside it → the rows read, in each case that resumes.
- From `apps/nebula`, in `query-holds-its-result.test.ts`:
  - The written part counts only the rows a page sends → page 2 ends the batch.
  - The first page writes each named row again → the second batch's `rowsWritten`.
- From `apps/nebula`, in `version-rule.test.ts`'s walk:
  - `sync` passes no version gate → "sync with no version".
  - `sync` throws no stale version → "sync with a version that differs".
- From the repo root, on `sync-answers-in-pages`, one for each limb. A limb named after the arrow also red, since the mutation removes what it leans on too:
  - The written part sends a resource at each of its writes → limb 1.
  - The cursor hands back the write's moment alone → limb 2.
  - The moved part reads a query whole once its resources pass the page → limb 3.
  - Grants are checked on the first page alone → limbs 4 and 6.
  - A later page reads at the host's latest moment → limb 5, and 7a and 7b, whose bounds it skips.
  - Each bound dropped in turn → 7a, 7b, 7c and 7d, each alone.
  - The version gate runs on the first page alone → limb 8.
  - The written part sends the net change of every resource a held query held at either end → limb 9.
  - The first page skips the check for a held id → limb 10.
  - The first page skips the check for a refused-write id → limb 11.
  - The moved part reads the tree at the end moment without `#readSubtree`'s rule → limb 12.
  - `#netChange` skips the check on a patch's base → limb 13.
  - The first page removes no row it does not name → limb 14, and limb 16, whose rows read then count the rows earlier limbs left.
  - A removed row sends no roster → limb 15.
  - A resource by id rides the timeline with the queries → limb 16.

### Phase 3

**For Larry.**

- **Settled as D41: a write held during a batch is sent after the step, and only its host decides it (Larry, 2026-12-17).** The tab had decided a held write it saw was stale, unsent. Once this phase made the tab's own commit start a batch, a repeat of a committed transaction made during that batch was told `conflict`, where the host answers `committed` at the first attempt's moment (ADR-005). `each-transaction-gets-one-moment` limb 8b failed on it. The decider went, with `DecideHeld` and `HeldMember` in the engine.
- **The second batch a refused write can ask for stays, though no scenario reaches it (Claude).** The batch a refusal asks for reads once each refused resource the tab holds no copy of. A resource the tab still held at the refusal, which then leaves its list in that batch, needs one batch more. That happens only when a commit lands while another write awaits its validator, during a batch of more than one page. No scenario can arrange that, so the mutation that drops the second batch survives. Reading every refused resource once in the first batch would end the loop. But a batch's list leaves out what the tab holds by a subscription, so that would need a change to the wire.
- **A refusal of a batch's call refuses each subscription the batch added, whatever refused it (Claude).** The Design intent says this of a stale version and of a malformed list. The build had applied it to the stale version alone, so any other refusal was sent again at once and counted. A `client.at` subscribe at a `PROFILE`, which holds no Resources plane, was then refused three times and stopped the page. Now a refusal that carries no `retryable` rejects the `ready` of each subscription the batch added, as a stale version does. A held subscription keeps what the tab holds. A timeout, which is `retryable`, is sent again at once, as before.
- **A refused batch that leaves nothing to send again counts no failure (Claude).** The Design intent says a refused page counts toward `BATCH_FAILURE_LIMIT`. Counted, three subscribes to a plane-less node stop the page, where before this phase each was its own `callAsync` and stopped nothing. So a refusal counts only while something is left to name or read once: the stale write's read in `batch-failures.test.ts` still counts, and `subscribe-refusal-arrives` limb 5 drives the other case.
- **A batch with nothing to do is not sent.** That is a batch naming no subscription and reading nothing once, at a host that holds no row of the tab's. A host may hold rows once a page of a batch was answered there, or once a batch was cut off or timed out after its send. A host that only ever refused holds none, so a reconnect sends it nothing. D38's restore on each new connection still holds wherever there is something to restore.
- **A stop rejects each subscription waiting for its first answer, and each one made before the Client connects again.** A batch never brings them an answer. Before this phase a subscribe was a `callAsync`, which the stop rejected, so this keeps that. So does a subscribe at a mesh node the page first names through `client.at` after the stop. `batch-failures.test.ts` asserts both (ADR-026).
- **The wrong-type refusal left the subscription's state behind.** A refused handle kept its entry in the Client's access map. A later subscribe of the right type then shared it, so disposing the refused handle ended the new subscription. The refusal now goes through `#endResource` without filing the error in the store. `subscribe-refusal-arrives` limb 4 drives it.
- **Decisions the file left to the build.**
  - A `checking` answer is retried as the version rule says, then the batch waits for the install's close or ends.
  - A query a batch added keeps its refusal, and no later batch names it until a subscribe asks again.
  - `#latestHeard` defers a message heard while a batch runs, and the batch's step judges it.
  - A host's `rowsWritten` reports the rows its cursors wrote, not a count of the rows it meant to write.
  - MeshClient's `random` is kept as the jitter on its reconnects. It no longer spreads catch-ups, which batches replaced.
- **Renames.** `CATCH_UP_FAILURE_LIMIT` became `BATCH_FAILURE_LIMIT`, and the test key became `KV_REFUSE_BATCHES`. `catch-up-failures.test.ts` became `batch-failures.test.ts`, and `own-commit-copy.test.ts` became `writer-hears-its-commit.test.ts`. The engine's `catchUp` hook became `serverCopies`, and `_restoreSubscriptionsForTest` became `_batchForTest`.
- **The docs wait for Phase 5**, which retires the entries they describe.

**Retro notes.**

- **An apps/nebula run was tainted.** `client-resources.ts` was edited while a full `npm test` ran, so that run's result belongs to no tree. It was not counted.
- **The design gap surfaced while gathering mutation sites, not from a red test.** No test subscribed through `client.at` at a node with no plane, so the stop it caused was silent until `subscribe-refusal-arrives` was read against the new batch path.
- **The held-answer mutation first survived because of the test client.** `NebulaClientTest.handlePush` drops what `super.handlePush` returns, so a late answer never reached the Client's reply. A `NebulaClient` with no override would have answered late. The rerun carried the Promise through the override.
- **`resubscribe-on-signal`'s disconnect test passed with no batch on a new connection.** The write's message waited out the Gateway's 100 ms grace and reached the reconnected tab. The test now waits for the host to drop the tab's row first, so only the batch can bring the change.
- **A batch undid a row two tests plant.** `child3-stream.test.ts` and `child3-targets.test.ts` plant a query row whose `sub` reads nothing, then assert a reply chunk misses it. The post's message now starts a batch on the planted tab, and that batch writes the row again under the tab's own claims. Under load the batch landed after the plant, so a chunk reached the tab: 1 of 1 full `apps/nebula` runs and 2 of 6 loaded runs of the two files failed at `child3-stream.test.ts:132`. Each test now waits for the tab to hold the post, which only that batch brings, before it plants. With that wait, 8 of 8 loaded runs passed. `query-holds-its-result.test.ts`'s plant carries no such race, since its write's own check reads the row before any message is sent.
- **A mutation run hung rather than went red.** With the refusal path mutated, the Client stopped and the scenario's subscribe never settled, so the run waited until it was stopped by hand. That hang was the stop's own gap. The scenario now bounds every wait, so a mutation there ends in a `✗` line.
- **A second mutation hung for the same reason, in `view-opens-in-one-batch` limb 6.** The mutation marked the refused list settled before it rejected the rest, so nothing rejected that list, and the limb's `Promise.allSettled` waited for good. The mutation now rejects every list the batch sent. Each wait on a list's `ready` in the scenario is bounded by `within`, so a batch that never answers ends its limb.

- **A mutation in a branch nothing runs survived, and the branch went.** `#runBatch`'s `catch` handled a wait that a disconnect ended. But `onConnectionStateChange` hears the disconnect first, synchronously, and cuts the batch off, so the `catch` only ever met a batch no longer current. A mutation that reset the failure count there survived `catch-up-keeps-failing` limb 2. The branch is deleted, and the mutation now sits in the handler.
- **A scenario mutation survived where its limb never ran the code, though the code was live.** `stale-write-catches-up` limb 1 never had a batch running when its refusal came back, so the wait on that batch never ran there. Limb 8 holds the batch's call while the refusal comes back, so it now asserts that A sent only the batch already running. `resubscribe-when-lost` limb 2's tab held no list, so its query rows went unchecked, and it now holds one. The first `rw6` read `claims.authScope`, which is under `claims.access`, so it changed nothing. Limb 9's 1 s wait on a new connection's batch survived once, with batches 129 and 233 ms after the connection it measured from. That run recorded too little to say why. A message landing just after the reconnect starts a batch of its own, and a later connection status moved the point the limb measured from. Either would pass for the new connection's batch. So limb 9 now drops the socket only once it has gone quiet, measures from the first new connection, and prints each status's time.
- **Limb 10 of `stale-write-catches-up` asserted the decision D41 deleted.** It expected A's write of h and e to end with e `sibling-refused`, which only the tab's decision gave. The write is now sent once e's key is free, after A's own update of e committed, so the host refuses e as changed too, and the limb expects `use-server`.
- **The tab's decision of a held write was deleted, not fixed (D41).** It predates this phase (2026-12-09), and only showed once every commit started a batch. With it went the decider's types in the engine and the debounce tests that drove it. The queue's functions that sent or settled a held batch lost their branch for a decided one. `writer-hears-its-commit.test.ts`'s repeat went red on the tree before the deletion and green after.

**The sweep.** The phase changes the Client, which most scenarios lean on, so it ran `drive.ts all --fast`. That run took 36.4 min: 71 of 80 scenarios passed, and `redeploy-strands-no-client` stayed parked. Each red but one was a scenario still reading the model this phase retired. The fixes went to the scenarios, and runs of the reds by name then passed each of them:

- **`gateway-stamps-the-chain` counted the forging tab's Chat at `applyResourceUpdate`.** That tab's row comes from a raw call its store does not know of, so the tab hears the message and applies nothing. It now counts the message at `applyPush`. It no longer waits for a subscribe's own push either, which a batch does not send.
- **`catch-up-keeps-failing` stalled every `sync` frame from the tab's first.** A tab's own subscribes and reads are batches now, so the stall caught the limb's setup and stopped the Client in every limb. The stall is armed once the setup has read what it needs.
- **`resubscribe-when-lost` limb 5 counted the Chat its second connection applied.** That connection holds nothing itself: the row the host's message comes for is the first tab's, made under the same name. So it hears the message and applies nothing, and the limb now counts the message.
- **`rounds-as-they-land` limb 1 asserted that each round arrived before the message.** A tab applies a batch's answer in one step, so the last round and the message can land together. The limb now records the rounds the tab holds when the message first shows, and each stored round must be among them.
- **`push-survives-token-lapse` limbs 1 and 3 counted one batch for each connection.** A message starts a batch too. Limb 3 also counted every whole read, and a Chat the tab holds by id is read whole by its own subscription. The limb now counts only the list's whole reads.
- **`stale-write-catches-up` limb 8's stall, on what A receives, also held the update's answer.** The host can answer the batch B's message started before it answers the update. The stall now holds what A sends, from the batch on, and is set as the update leaves.
- **`pages-ask-for-names` limb 8 is retired, and limbs 9 to 12 are now 8 to 11.** It held a page's tree until the account's `_About` arrived. The factory opens the tree before the page asks for its `_About`, and a batch's answer is applied in one step, so a page holds its tree no later than its `_About`, and the hold held nothing. `about-form.test.ts` still feeds both orders by hand.
- **`view-opens-in-one-batch` limb 7 moved its batch to the Universe.** A's own host answers a call in the event the call arrives in, before it hears the close, so that answer goes down the socket that dropped. The app's `.dev` Star installs no ontology until a build lands, so it cannot validate a write. The Universe can, and B writes from the account's page, since the owner holds only passage into the Universe from the app's page. B's last change writes back the value the limb started from, because a kept app's lease keeps its Universe.
- **Limb 7's hand-over is a race, so the limb tries again (Claude, a harness decision).** The Universe's answer and the close race to A's host. The host hands the answer to the new socket only when it heard the close first. Locally the close lost about three runs in four. With the Gateway's debug lines on, which slow the host, it won 3 runs of 3. The limb now drops the socket again until one try hands the answer to the new socket, up to eight tries. On every try it asserts that A applies only the new connection's batch. It passed 3 runs of 3, on tries 2, 2 and 3.
- **A loop of runs reported a refusal none of its runs met.** It printed each run's limb 7 line from the newest sweep folder, which a single run's `drive.ts` does not write. So it printed the sweep's own failure three times, a permission refusal from before B moved to the account's page. Each run's own log holds the hand-over failure instead.
- **Two of the reruns overlapped an edit to a scenario they had already run.** `view-opens-in-one-batch` was edited while the first two reruns of the failed scenarios ran, after each had run it. A child imports a scenario when it spawns, so neither run read the edit, and each run's record of that scenario is of the file before it.
- **`each-transaction-gets-one-moment` limb 8b failed on this phase's code, and D41 settled it.** The tab's decision of a held write is deleted, and the limb passes once the held repeat reaches its host. `writer-hears-its-commit.test.ts` holds the same case in the baseline lane, and went red on the tree before the deletion.
- **After D41 and the limb fixes, `drive.ts all --fast --rerun` passed.** It ran 76 of 76, 4 more had passed on that tree, and `redeploy-strands-no-client` stayed parked, in 32.4 min. No scenario failed, so it names no flake.

**Edits outside the phase's diff, from `/simplify`.**

- `harness/lib/stdio.ts` holds `syncAnswers` and `newestLogged`, which dedupe a line by when it was logged. Each scenario this phase changed that reads a `sync answered` line reads through them. `sync-answers-in-pages`, which the phase did not touch, keeps its own filter. `resubscribe-when-lost` limbs 2 and 6 also compare by `loggedAfter` in place of a position.
- `harness/lib/socket-stand-in.ts` holds `pageMomentOf` and `momentsIn`, moved from `stale-write-catches-up`, `tab-at-one-moment` and `view-opens-in-one-batch`.
- `view-opens-in-one-batch` hashes through `storedHashOf`. `push-survives-token-lapse`'s socket is `openRecordingSocket`, so it no longer shadows the library's `recordingSocket`.
- `resubscribe-on-signal.test.ts` filters its sink with `addressOfClient`.
- `harness/lib/within.ts` holds `within`, which bounds a wait on a Promise. `view-opens-in-one-batch` and `galaxy-tree-from-a-star` each had a copy of their own, and `stale-write-catches-up` limb 10 uses it too.

**Not taken from `/simplify`.**

- A host-side check of a by-id subscription's type: a batch names no type, so the host has nothing to check against.
- Narrowing a refusal without the explicit `in` checks, which TypeScript needs.
- Efficiency findings that D22, D33 and DI9 decide.
- A full queue refactor of the batch's owed callers. `#cutOff` took the part that repeated.
- The efficiency findings that Phase 7's measure or the backlog should settle.
- The sink filters in `query-holds-its-result.test.ts` and `own-mesh-node.test.ts`, which each use a sink of their own file.
- Moving the stale decision's outcome into `decideStale`, and the patch base's self-repair.
- A shared stall helper and a shared big-fixture helper across scenarios.

**The untouched file, `packages/resources/src/frontend/deep-equals.ts`.** The line `/simplify` would change, the own-key check on the second object, was mutated to always pass. `deep-equals.test.ts` stayed green, 22 of 22, so the file was left alone and is recorded as untested there.

**Close-out notes (candidate rows for `tasks/roadmap-backlog.md`).**

- `deep-equals.ts` compares `{ b: undefined }` and `{ c: undefined }` as equal under that mutation, and no test would notice.
- `sync-answers-in-pages` could read its `sync answered` lines through `syncAnswers`.

**Mutations run** (`scripts/mutate.mjs`, each against the assertion's own line or a scenario limb's `✗` line, and CAUGHT unless marked).

- From the repo root, on `subscribe-refusal-arrives`, one for each new limb:
  - A refusal of the call refuses nothing the batch added → limbs 1, 3 and 5.
  - The Client's type check is dropped → limbs 2 and 4.
  - The wrong-type refusal leaves the subscription's state behind → limb 4 alone.
  - Each refusal that leaves nothing to send counts → limb 5 alone.
- From `apps/nebula`, in `query-holds-its-result.test.ts`:
  - A batch reads every list whole → each tab reads its list whole once.
  - A new connection sends no batch → the batch after an abort.
  - A message moves the tab's moment before its batch → a send that throws loses no change.
  - A batch starts while one runs → a list added while a batch runs waits for it.
  - A message heard during a batch is dropped → a batch with writes between its pages.
  - A message heard during a batch is answered after the batch's step → the held tab is reaped past the Gateway's wait.
  - The host reads a held list whole on a later call → a message dropped before delivery, and both missed.
  - A refused ready list is logged at `warn` → its `console.error`.
  - A list let go during its batch is applied at the step → the tab holds the root's child.
  - A let-go list stays on the list → the next batch names it again.
  - The version gate reads the type a call names, not the stored one → an app type's resource by id.
  - A refused resource stays on the list → the next batch names it again.
- From `apps/nebula`, in `batch-failures.test.ts`:
  - Each refusal ends the subscriptions it added and counts nothing → three refusals in a row.
  - The stop keeps the failure count → the page that connects again.
  - The first failure stops the Client → two refusals are tried again.
  - A subscribe after a stop starts no batch → it never settles.
  - A mesh node first named after a stop is handed no stop → its subscribe never settles.
- From `apps/nebula`, the host's fan-out skips the writer → `writer-hears-its-commit.test.ts`, for a commit and for a delete, and `star-fanout.test.ts`'s writer.
- From `apps/nebula`, every batch reads a by-id subscription whole → `writer-hears-its-commit.test.ts`'s rows read.
- From `apps/nebula`, in `stale-guard-and-retry.test.ts`:
  - A let-go subscription stays on the list → the next batch names it.
  - A `checking` answer is not retried → the batch is not sent again, alone and across a reconnect.
- From `apps/nebula`, in `resubscribe-on-signal.test.ts`:
  - A row keeps its verdict whatever the call's claims are → the dropped verdict (D39).
  - The list is cleared on a disconnect → the change made meanwhile never arrives.
  - A new connection sends no batch → the same.
  - A batch leaves out the queries the tab holds → the tree does not come back.
  - MeshClient reports no new connection for a rotation's socket → the rotation sends no batch.
  - A batch only after `reconnecting` → SURVIVED, since a rotation passes through `reconnecting` as a close does. The test's comment named it, and now names the rotation's mutation.
- From `packages/resources`, in `client-resources.test.ts`'s batch sent again at once:
  - A timeout refuses what the batch added → the tree read fails with the `TimeoutError`.
  - A failed batch is not sent again → the tree read never settles, and the test times out.
- From `apps/nebula`, in `debounce.test.ts`, after D41:
  - The release sends a write whose key is busy → the edit must wait for the write sent before the hold.
  - The release drops the resends it kept → the release must send each resend it kept.
- From the repo root, on `view-opens-in-one-batch`, one for each limb:
  - A subscribe starts its batch at once, not after its task → limb 1.
  - A batch names only the lists it adds → limb 2.
  - A let-go subscription is dropped at once, not after its grace → limb 3.
  - A new batch replaces the running one → limb 4.
  - Each page is applied as it lands → limb 5.
  - A refused list rejects every list the batch sent → limb 6.
  - A batch cut off by a disconnect is applied anyway → limb 7.
- From the repo root, on `gateway-stamps-the-chain`: the Gateway copies a frame's hops, and the plane reads the last one → its data-plane host line.
- From the repo root, on `stale-write-catches-up`:
  - A refusal owes a batch without waiting for the one running → limb 8, after limb 1 let it survive (Retro notes).
  - The refusal never skips its batch → limb 2.
  - The skip checks the moment alone, not each copy → limb 3.
  - The host's message skips the writer's tab → limb 4.
  - The refusal's resolution carries no tombstone → limb 5.
  - A new batch replaces the running one → limb 7.
  - The send awaits the batch → limb 8.
  - A refused write never asks for a second batch → SURVIVED, kept (For Larry).
  - A batch holds no writes → limb 10.
  - The release wakes no parked write → limb 10, which waits no longer than 30 s for A's four transactions.
- From the repo root, on `catch-up-keeps-failing`:
  - Each failure resets the count to one → limb 1.
  - A reconnect resets the count → limb 2, once the mutation moved into the handler (Retro notes).
  - A batch that lands keeps the count → limb 3.
  - The stop adds no toast → limb 4.
- From the repo root, on `resubscribe-when-lost`:
  - A batch reads every held list whole → limb 1b.
  - A rotation's batch writes each named query row again → limb 2, once limb 2's tab held a list (Retro notes).
  - A rotation's batch writes each named resource row again → limb 2.
  - A new connection sends no batch → limbs 3 and 4.
  - A membership at the host itself holds no dominion → limb 6, once the mutation read the claim where it sits (Retro notes).
  - A new connection's batch waits 1 s → limb 9, after it survived once (Retro notes).
  - A new connection sends no transaction again → limb 10.
  - A new connection sends no roster again → limb 11.
- From the repo root, on `push-survives-token-lapse`: every list is read whole → limb 3.

### Phase 4

**For Larry.**

- **A Client that restores something of its own still keeps a flag to know a new connection (Claude, a proposal).** The phase restores in `onConnectionStateChange`, as the phase says. Each Client that does keeps its own flag to tell the first connection from a later one: `ClientResources` keeps `#connectedBefore`, and the docs' `EditorClient` now keeps one too. The docs had taught `#lastState === 'reconnecting'`, which misses a `connect()` after a `disconnect()`, since that goes through `disconnected` and `connecting`. `MeshClient` already knows which connection is a new one, since it sends every live profile subscribe there. A hook it calls on each connection after the first, from `#handleConnectionStatus` beside that loop, would let a subclass restore with no flag. That changes Mesh's API, so the phase left it for you.

**Retro notes.**

- **`waiting-posts.test.ts` failed once in a full apps/nebula run, a race that Phase 3's batching exposed.** It read the agent's message from Jennifer's list as soon as the decision's log line arrived. The message reaches her list with the batch its commit's message starts, which can land after that line. The test now waits for the message, and passed 4 runs of 4 alone.
- **The profile loop's comment claimed a repeat subscribe writes nothing new.** A repeat replaces the Profile's row and sends the snapshot again, and the comment now says so.
- **A profile subscribe made while no connection was up went twice on the next socket.** The queue sent it, and so did the loop that sends every live profile. `/simplify` found it. `#sendProfileSubscribe` now sends nothing until the Client connects, unless the Client stopped, where the queue still refuses it at once. Two `mesh-client.test.ts` cases hold each branch.
- **Every limb that read the report now reads what the host did instead.** `resubscribe-when-lost` limb 4 reads the reap and the batch after it, limb 5 the close of the first connection, and limb 8 is the profile limb Phase 4's criterion names. Limb 8 had asserted that the reconnect was told `true`. `client-outcome` and `query-catches-up` had guarded on the reconnect being told `true`. `query-catches-up` now waits for the host's line reaping the away page. `client-outcome` reads the host's `grace period started` line for the tab, and checks that the tab connected again only after that grace period ran out. A hold too short for the grace period then fails the guard by name.
- **`client-outcome`'s first new guard waited for a line that a fast answer never logs.** It waited for the host to log each lost answer as dropped. A read's answer comes back before the host processes the close, so the host sends it down the old socket, and logs nothing. Limb 2 failed on it in the first run of the phase's scenarios. What the limbs stand on is that the host held no answer for the new socket, which the grace period's start and the reconnect's time show. The guard's next run found nothing, because the Gateway names a socket by the Client's address there, `{host}/{id}`, and the guard compared the bare id.
- **`query-catches-up` slept past the grace period before a guard that waits for the reap anyway.** A mutation that cut the sleep to 500 ms survived, since the guard's wait for the reap line did the waiting. The sleep is gone, and the guard is now the wait. `catch-up-keeps-failing` limb 2 had guarded on the report being `false`, and now bounds its reconnect by the grace period.
- **`SocketLog` records when each connection came, as `connectedAt`.** It had held each report's `subscriptionRequired`. Limb 9 measures its batch from that time, as Phase 3's note says it should.

**The suites and the sweep.** `packages/mesh` passed 1168 tests in 86 files, and `apps/nebula` passed 1767 with 2 skipped. `npm run test:doc` and `npm run type-check` were clean. The phase changes the Client and a shared harness helper, `socket-stand-in.ts`, so it ran `drive.ts all --fast`. 80 of 80 passed, with `redeploy-strands-no-client` parked, in 33.3 minutes, and none failed first.

**Edits outside the phase's diff, from `/simplify`.**

- The rename of `SocketLog.statuses` to `connectedAt` reached the scenarios that read it and that the phase did not otherwise change: `stale-write-catches-up`, `galaxy-tree-from-a-star`, `tab-at-one-moment`, `view-opens-in-one-batch` and `one-engine-answers-every-call`.
- `drive.ts`'s comment on `resubscribe-when-lost` says every new connection restores what a Client holds.
- `connectAndWait` in `client-gateway.test.ts` and `connect` in `gateway-timing.test.ts` return the socket alone, since no caller read the status they returned.
- `mesh-client.test.ts` keeps one `STATUS` frame at module scope, in place of the literals each test built.
- `client-session.test.ts` drops a socket with `closeFromHost`, as the other Mesh tests do.

**Not taken from `/simplify`.**

- Narrowing `#profilesNeverWritten`, which would change what a never-written Profile's first write does.
- Renaming the scenario `resubscribe-when-lost`, whose name no longer says what the Client is told.
- A `drops` field in `SocketLog`, and a lookup by name in `#closeOpenSocket`.

**The untouched file, `packages/mesh/src/auth/testing.ts`.** `/simplify` changed one comment, which named a phase of an archived task file. It now says what the local mint is, with ADR-009's rung. A comment has nothing to mutate.

**Close-out notes (candidate rows for `tasks/roadmap-backlog.md`).**

- `scope-hosts-its-clients` limb 7 asserts that the tab reconnects, and not that it restored what it held. The tab's profile subscription cannot show the restore. The Profile keeps its row through the Star's founding, and the tab keeps its address, so a later nickname push reaches the tab either way. A Resources subscription at the Star would show it, if founding wipes the Star's storage.
- The hook in the For Larry item above, if you take it.

**Mutations run** (`scripts/mutate.mjs`, each against the assertion's own line or a scenario limb's `✗` line, and CAUGHT unless marked).

- From `packages/mesh`:
  - The handshake carries `subscriptionRequired` again → `client-gateway.test.ts`'s handshake names the address alone. This is the criterion's own mutation.
  - The loop sends only the profile subscribes still waiting → `mesh-client.test.ts`'s answered profile, and `client-session.test.ts`'s written profile.
  - A released profile stays in the count → `mesh-client.test.ts`'s released profile goes again.
  - The new guard is gone → the subscribe made while away goes twice.
  - The guard ignores a stop → the stopped Client's subscribe does not reject.
- From the repo root, on the phase's scenarios:
  - The loop sends only the profile subscribes still waiting → `resubscribe-when-lost` limb 8, the criterion's mutation.
  - No profile subscribe goes again on a new connection → `unwritten-profile-heals` limb 2.
  - A second connection under one name leaves the first open → `resubscribe-when-lost` limb 5.
  - `client-outcome`'s holds end inside the grace period → its guard, in each limb that loses an answer.
  - `query-catches-up`'s page comes back before its rows are reaped → its guard. The mutation that only shortened the sleep survived, and the sleep went (Retro notes).

### Phase 5

**For Larry.**

- **The Client no longer checks its own lists against the tree it holds (Claude).** `#endQueriesTheTreeShutsOut` in `client-resources.ts` went, though the phase did not name it. D16's rejected alternatives already turn down a tab that checks a subscription against its own copy of the tree, because the host's check is the control. Once a message carries only its moment, every change to the tree reaches the tab through a batch, and that batch checks every list the tab names. `client-at.test.ts` had a test of a denial from another mesh node that failed to arrive. It now asserts that a revoke at the Galaxy ends the list held there, through the batch.
- **The third grep of the criteria prints one line, and it stays.** `catch-up-keeps-failing` passes `random: () => 0`, which is `MeshClient`'s reconnect jitter. Phase 3 kept that jitter, and the scenario sets it so a dropped socket reconnects at the shortest backoff. The pattern was written for the Client's spread of catch-ups, which went in Phase 3.
- **`patchOf` went, where § *Current state* had it stay for the batch's pages.** Its callers were `doCatchUp` and `#fanOut`, which both went here. The batch's pages build each patch through `#netChange`.
- **A change to the tree's shape now sends its moment to every query row above or below the node, as DI9 says (Claude, from `/simplify`).** The phase's first cut sent it only to a query whose result the change moved, through `#resultMoved`, which DI9 does not ask for. `#resultMoved`, `#rowsAt` and `#aroundCommit` went with it. `query-holds-its-result.test.ts` asserted that a second path to a node already under a query sends the query nothing. That held at HEAD because a push carried a patch, and an empty patch was never sent. The test now asserts what DI9 makes true: the second path sends the query's tab its moment, and the batch it starts reads no row in its moved part.
- **`Subscriptions.clear(kinds)` became `clearAll()`.** Its two callers passed every kind, and its JSDoc named a `tree` kind the table does not hold. § *Current state* now notes the rename.
- **A grant's lookup of the query rows it changes now matters only to a Client that holds no tree (Claude, kept).** Every page holds the tree's query, and a grant writes an `_OrgNode`, so the grant's moment reaches every page through the tree, and the batch it starts checks every list. `anyone-reads` limb 5's mutation of the lookup survived for that reason. A Client a script builds, as `nebula-client.md` teaches, holds no tree, and only the lookup tells it of the grant. So the lookup stays, and limb 5 now holds the list on such a Client too.
- **`mesh.md` said a send's throw fails the writer's call.** That stays true of the Profile's broadcast, whose write still fails, and stopped being true of the Resources plane. § *A broadcast target's `bindingName` comes from a source the client cannot write* now says the plane logs the throw and the write succeeds.

**Retro notes.**

- **A test seeded its Deals before the host's oldest moment, so its batch read whole.** `query-subscriptions.test.ts`'s "one result of a thousand" sent its batch from the seed's `validFrom`, `2026-01-01T00:00:00.000Z`. The host answers a tab whose moment is older than `resources:oldestMoment` with `readWhole`, so the batch named no Deal as a resource. The test now takes its moment from the host's first commit.
- **A raw batch drops every row of its tab that it does not name.** So a scenario that sends one by hand sends it from a tab holding nothing: `one-engine-answers-every-call` limbs 9 and 10 use a fresh tab C. Sent from B, the batch would end B's lists at the host while B's store held them. Limb 9's check that the refused batch opens no subscription is that C receives no message at the next commit, with B's own batch as the barrier.
- **What a limb read in a message now comes from a batch page.** `anyone-reads` limb 5, `tree-change-moves-lists` limbs 4, 8 and 9, `query-by-filter` limb 7 and `query-holds-its-result` limb 2 read the batch the message starts. `pageMomentOf` in `socket-stand-in.ts` tells a page's frame from a message's.
- **A resource row carries no verdict, so the tests that read one read a query's row.** `resubscribe-on-signal` asserts a resource row by its address, and `confine-org-plane`'s stored-verdict limb reads the list's query row.
- **Raw subscribe initiators went from the test subclasses.** The tests use the public handles, and a raw `catchUp` became a raw `resources.sync`. `treeUpdateCount` counts the tree handle's `onChange`.
- **Deleted with what they tested:** `star-subscribe`'s test that a repeat subscribe adds no row, since the table's key makes a second row impossible; `query-sqlite`'s catch-up plan test, since the written part has its own; `reaper-wiring`'s count of moment rows; and `Subscriptions`' `snapshots` constructor parameter, which only the moment rows read.
- **`query-holds-its-result.test.ts`'s cap test first failed for the wrong reason under its mutation.** It passed `undefined` to `toMatch`, which throws a `TypeError` of its own. The assertion now matches a string, so the mutation reds on the assertion's message.
- **`host-dominion.ts`'s JSDoc said every subscription row stores the verdict.** Only a query's row does now, for the agent's reply stream, and the JSDoc says so.
- **`query-by-filter` limb 7 sent its raw batches from Gerry's own tab, so each dropped his other lists at the host.** Its commit then waited on a list Gerry's store held and the host did not. The subscribe meant as its barrier sent no batch, since the store sends one only for a list it does not hold yet. A second tab of Gerry's now sends the raw batches. `/simplify`'s altitude review found it before any sweep ran the scenario.
- **`mesh.md`'s first correction overstated the recovery.** It said a tab past an unroutable row learns of the commit at its next batch. The throw comes before any send, so no reaper removes the row, and it throws again at every commit it covers. The tab hears nothing until its next subscribe or connection sends a batch, and the rule now says that.
- **`#touches`' node check survived a mutation of its whole test file.** `#touchedQueries` already reads only the query rows at or above a written row's node, so the check decides only for a commit that writes at two nodes. A test of that commit now catches the mutation.
- **Three live mutations survived their first run, each because its limb never built what the mutation changes.** `anyone-reads` limb 5's page holds the tree, which tells it of the revoke without the grant's lookup. `query-by-filter` limb 7's second tab never held a row at the denied node, so keeping that row could not show; the limb now names registering one, and `deleted-listing.test.ts` catches a batch that keeps one after a revoke. `query-by-filter` limb 6 named a message for each list, which no longer splits a step, since every message carries the same moment.
- **Comments in tests and scenarios named code the phase deleted:** `#fanOut`, `patchOf`, `#sendSubscribe`, `#rowsAt` and `#aroundCommit`. Each now names a mutation of the batch, run where it reds. `nebula-client-denied`'s check that a refused subscription asks nothing again matched a log line that went with `doSubscribe`, so it could not fail. It now reads the resources each batch names.

**The suites and the sweep.** `packages/resources` passed 430 tests with 1 skipped, and `apps/nebula` 1765 with 2 skipped, both after `/simplify`. `npm run test:doc` and `npm run type-check` passed. `npm run audit:mesh-vocab` flags one line, in `tasks/time-series-cube.md`, which another session wrote and this build does not touch; a second flagged line, a comment in `create-nebula-client.ts` that predates the build, now says "records its key as shown". The phase ran `drive.ts all --fast`, since it changes what every tab is sent, and then the container scenarios it edited by name: `anyone-reads`, `tree-change-moves-lists`, `grant-needs-a-new-subscribe` and `query-by-filter`. The fast sweep passed 79 of 80, and the four container scenarios passed. `refresh-reads-the-host` failed once, waiting for a login mail that Resend accepted and reported nothing further on, and passed on `drive.ts all --rerun --fast` with nothing changed: a flake.

**Edits outside the phase's diff, from `/simplify`.** `org-tree.ts`'s `evaluatePermissions` JSDoc described a push's read check, and `nebula-client-denied.test.ts` matched a deleted log line; the phase made both false. The rest of its edits fell inside files the phase changed:

- **Kept:** the deletions above; `#announce` takes the tree's `TreeChange` whole; `#touches` reads the row a commit wrote and the one it replaced in one call; `rowsOf` answers a map of query rows and a set of resource ids; `hashOrEmpty` and `#subscribeArrived` lose the parameter every caller passed the same; dead imports in `resources.ts`, `baseline/index.ts` and `org-tree.test.ts`; stale JSDoc in `resources.ts`, `nebula-client.ts` and `query-hash.ts`; and the shared helpers the scenarios and tests already had (`recordingSocket`, `pageMomentOf`, `syncQueries`, `QuerySubscriberRow`).
- **Skipped as moot:** a `#liveClause` and a `#byQuery` helper, each with one caller once `#resultMoved` went.
- **Skipped, recorded below as close-out candidates:** the efficiency findings. `#touches` compiles its clause once for each resource, `#touchedQueries`' read by moment visits every version of a resource, the batch's moved part builds both moments' subtrees with no tree change in its span, and `holdsCaller` derives the caller's identity once for each row. Rewriting the version read with `LIMIT 2` is not equivalent where an undelete follows a tombstone, and clause-per-resource changes the `query tested` count a test asserts.

**The untouched file, `packages/resources/src/host-dominion.ts`.** Its function is one line and `/simplify` found nothing to change in it. Its JSDoc was text this phase made false, so that fix went with the phase (Retro notes).

**Close-out notes.** Row RM226 of `tasks/roadmap-backlog.md` closes: a send that throws is logged, and the write and its observer go on. Candidates for new backlog rows, from `/simplify`:

- **`lmz.broadcast` has no catch for each target**, so one unroutable row stops every target after it. The plane now catches the throw, but the row stays and throws again at every commit it covers.
- **The `sync answered` line could name what each resource entry was**, a patch, a snapshot or a denial. Several tests send a batch again from a second, empty tab to learn it.
- **The efficiency findings above**, each measured before it is changed.

**Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message or a scenario limb's `✗` line, and CAUGHT unless marked).

- From `apps/nebula`, on `query-holds-its-result.test.ts`:
  - The commit sends each resource row a message of its own → the tab hears one message.
  - A query denied in a batch keeps its row → the denied list leaves no row.
  - A batch writes a query's row only where none is → the row is written again under the call's claims.
  - An edge cut sends no message to the lists it moved → the cut sends one message.
  - Each touched query writes a row → a commit at live queries writes what one at a quiet node writes.
  - The cap is skipped → the query past the cap is refused.
  - Every resource named by id is answered whole → the first answer is a patch from the tab's moment.
  - A deleted resource is patched → it is answered its tombstone.
  - A denied resource keeps its row → the host drops it.
  - A resource read once writes a row → it writes none, and a held one writes its row.
  - A resource read once is patched → it is answered whole.
  - A row is written only for a resource the host holds → each resource named leaves a row.
  - A resource is placed by the tree at the tab's moment → nothing written at the node that left is sent.
  - A resource is placed by the tree at the end moment → the resource that came under enters.
  - A resource that left gets no tombstone → it leaves the list.
- From `apps/nebula`, on `galaxy-builds-its-tree.test.ts`'s failed send:
  - The observer runs inside the send's `try` → `rounds` stays deleted. This is the criterion's mutation.
  - The send's throw escapes → the admin's delete rejects with the send's error.
- From `apps/nebula`, on `child3-targets.test.ts`, once the column was renamed:
  - The verdict is forced false → the admin receives no chunk.
  - The filter is forced true → `denied` receives a chunk.
- From `packages/resources`:
  - A batch keeps a query row whose verdict differs → `client-resources.test.ts`'s demoted batch keeps the list's row at 1.
  - A denied resource keeps its row → the hidden Board's row stays.
  - A query whose tab sent a moment is answered whole → `query-subscriptions.test.ts`'s batch names no Deal.
- From `apps/nebula`, after `/simplify`:
  - On `query-holds-its-result.test.ts`: a change to the tree's shape sends no message to the queries above it → the edge sends the query above it its moment; the batch counts every node under a query as moved → a second path reads no row in the moved part; a row counts as in a query's result at any node → the commits outside the list's node send no message; a commit's check reads only the row it wrote → the commit taking the deal out of the open list sends its moment. The earlier entries whose lines `/simplify` rewrote ran again, and each was caught.
  - On `nebula-client-denied.test.ts`: a refused resource stays among those the Client's batch names → no batch names it again.
  - On `plane-wipe.test.ts`: `clearAll` returns no roster row's address → the wipe closes each kind's connection.
- From `packages/resources`, on `deleted-listing.test.ts`: the batch's moved part reads no tombstone → the undelete brings the Deal's tombstone back; it reads nothing at the nodes that left → the removed edge takes the Deal out.
- From the repo root, on the phase's scenarios:
  - `query-holds-its-result` limb 2: each touched row gets a message of its own → the change reaches the page in more than one message.
  - `one-engine-answers-every-call` limb 9: a batch naming a query with no clause is accepted → the batch is not refused; a refused query's row is registered → the commit sends C a message.
  - `query-by-filter` limb 7: a batch runs no read check → each kind's batch answers no `deniedNodes`; a batch writes a row for a list it denies → the commit sends the second tab a message. The second survived its first run, whose last batch named the deleted list, which the commit's create does not touch. The current list's batch now goes last.
  - `grant-needs-a-new-subscribe` limb 5: the message carries a denial → the member's tab hears more than its moment.
  - `anyone-reads` limb 5: the grant's lookup reads rows by the grant's `sub` alone → Bo's Client that holds no tree is sent nothing. It survived its first run, before the limb held the list on such a Client.
  - `tree-change-moves-lists`: the moved lists' lookup sends nothing → Bob's Client that holds no tree is sent nothing (limb 4, which survived its first run as `anyone-reads` did); every query is read whole → limb 8's page names more than the relabelled node; each touched row gets a message of its own → limb 9's message and page split. The first run of limb 4's mutation was refused when its login mail never arrived.
  - Dropped: `query-by-filter` limb 6's message for each list, which survived, since every message carries the same moment.

### Phase 6

**For Larry.**

- **The count goes back to zero wherever the hold on writes ends, and at a stop (Claude, from `/simplify`).** The phase says a step sets it back to zero. The toast says recent changes are not saved yet, which stays true until the writes the hold kept are sent. So `#holdWrites(false)` sets the count to zero, which covers a step, a batch with no work and a stale end. A stop sets it to zero too, since a stop refuses every held write and adds the `OutOfSyncError` toast of its own. `catch-up-keeps-failing` limb 2 now checks the count before and after its stop.
- **The toast is a `warning`, with no reload button (Claude).** D35 names neither. Reloading does not help a connection that keeps dropping, and the writes are still held, not lost.
- **The store shows the most batches cut off in a row at any one mesh node the page talks to (Claude).** The Client keeps a count for each mesh node, and `store.lmz.connection` has one field.
- **The toast is added as the count reaches 3, and not again until it has fallen below 3 (Claude).** D35 says "one toast". A person who clears it while the count stays at 3 or more does not see it come back. It is taken away when the count reads 0.
- **The store hears the count through its adapter, `NebulaStoreAdapter.onBatchesCutOff`, beside the adapter's other effects (Claude, from `/simplify`).** The phase's first cut had the Client hold a listener the store set, which `NebulaClient` and `StoreClient` both had to carry.

**Retro notes.**

- **Limb 5 needs a batch of two pages, so it writes big Chats.** Three scenarios already wrote them, each with its own copy of the title's size and guards. `harness/lib/big-chats.ts` now holds `BIG` and `bigTitle`, and the four scenarios import them.
- **The frontend test that the store removes only its own toast first passed under a mutation that removes the last toast.** The app's toast was added before the platform's, so the last toast was the platform's. The app's toast now comes after it.
- **`dev-star-follows-the-build` limb 6 still asserted what a spent `checking` did before Phase 3, and no run reached it until this phase.** Phase 3's batch leaves a list waiting once its `checking` retries are spent, and the close after the install fills it. The limb asserted that the list's first read ends `OntologyStaleError`, as a subscribe's did. Phases 3 to 5 ran `drive.ts all --fast` and only the container scenarios they edited. A grep of the scenarios for `checking`, which `/build-task`'s 2d asks for, would have named this one at Phase 3. The Star's log showed five refused batches 400 ms apart, the install, then the batch that filled the list, so the code did what Phase 3 says. The limb now asserts that the list has not settled 3 s after it subscribed, and that it fills once the go node ends the hold. Its log half requires five refusals, where it required two, so a hold that ended inside the retries fails it. Limbs 7 to 10, which the failure hid, ran again after the fix.
- **A store whose count falls from 4 to 3 cannot be built on demand on the running stack.** It needs one mesh node to take a step while another stays cut off. `batches-cut-off.test.ts` drives the store's adapter over `MockClient`, and its header says why it needs no running system.

**The suites and the sweep.** `packages/resources` passed 430 tests with 1 skipped, as in Phase 5. `apps/nebula` passed 1768 with 2 skipped: the three tests more than Phase 5 are `batches-cut-off.test.ts`'s. The phase changes the Client and the store factory, so it ran `drive.ts all --fast`. 80 of 80 passed, with `redeploy-strands-no-client` parked, in 35.7 minutes, and none failed first. It then ran by name the two container scenarios that read toasts. `toasts-in-an-app` passed. `dev-star-follows-the-build` failed at limb 6 (Retro notes), and passed every limb after the fix. Three other container scenarios read a stale answer and had not run since Phase 3: `app-creates-its-nodes`, `node-invite-roundtrip` and `star-serves-current-ontology`. All three passed.

**Edits outside the phase's diff, from `/simplify`.**

- **Kept:**
  - `toasts.ts`'s `removePlatformToast`, and the predicate it shares with `addPlatformToast`.
  - `harness/lib/big-chats.ts`. It moved the copies out of `sync-answers-in-pages`, `tab-at-one-moment` and `view-opens-in-one-batch`.
  - `impersonation-lifecycle`'s recording adapter, which gains the new effect.
  - `Batch.pages` holds the pages, where it held a count.
  - One `toasts()` in `catch-up-keeps-failing`'s tab, and `DebugLogOutput` for limb 5's captured lines.
- **Skipped:** handing the store's callback to `MeshNodeResources` in an options object, not as a sixth argument to its constructor; asking the composite on each per-node change rather than only when the count moves, since a step would then call it each time; a getter for the Client's known address.

**The untouched file, `packages/resources/src/platform-types.ts`.** Both mutations of the meta type's name were caught by `platform-types.test.ts`. The entry's `name` now reads `SNAPSHOT_META_TYPE`, defined above the list, so the name has one spelling. It is committed on its own, before the phase.

**Close-out notes.** No backlog row closes. A candidate row, from `/simplify`: `MeshNodeResources`' constructor takes six positional arguments, and an options object would name them.

**Mutations run** (`scripts/mutate.mjs`, each against the assertion's own message or a scenario limb's `✗` line, and CAUGHT unless marked).

- From `apps/nebula`, on `batches-cut-off.test.ts`:
  - The store does not mirror the count → the store must mirror the count.
  - The toast is added at every count of 3 or more → a fall back to three must not add back a toast the person cleared.
  - The toast is added only past 3 → the third cut-off in a row must add one toast.
  - The toast stays at 0 → the count back at zero must take the toast away.
  - `removePlatformToast` removes the last toast → the count back at zero must leave the app's toast. It SURVIVED until the app's toast came after the platform's.
- From `packages/resources`, on the untouched file: the entry's name changed, and the constant changed. Each reddened `platform-types.test.ts`.
- From the repo root, on `catch-up-keeps-failing`, which passed every limb unmutated first:
  - A new connection sets the count back to zero → three cut-offs in a row must add one toast. This is the criterion's mutation.
  - The line is not logged → the third cut-off, and only it, must be logged.
  - The line is logged at `warn` → the line must be logged at error.
  - Releasing the hold leaves the count → a batch's step must set the count back to zero.
  - A stop leaves the count → the stop must set the count of batches cut off back to 0.
  - The store does not mirror the count → the count must read 3 as the fourth batch goes out.
  - The toast stays at 0 → a batch's step must take the toast away.
- From the repo root, on `dev-star-follows-the-build` limb 6 as rewritten, which passed every limb unmutated first:
  - The install closes only the tabs whose rows it removed → limb 6, the page on the new version misses its list.
  - A spent `checking` naming the page's own version reloads it → limb 6.
  - A spent `checking` naming the page's own version refuses the list → the list must wait out the install once its checking retries are spent.

### Phase 7

**For Larry.**

- **What a batch after every commit costs, measured once (D20).** [experiments/batch-cost/RESULTS.md](../../experiments/batch-cost/RESULTS.md) has every figure, each beside its commit.
  - Another tab shows a change 128 ms after the writer sent it, at the median, against 63 ms before the build. A message no longer carries the change, so the tab sends a batch for it first.
  - 50 tabs on one list, at a commit a second, sent the host 49.9 batches a second, and Workers Logs kept 49.07 a second of the host's answers. Each read 6 rows and wrote none. That is about a twentieth of what ADR-018 measures one Durable Object to answer.
  - A second save waited 125 ms at the median, against 61 ms (D22).
  - **The run did not time D28's case, a small list asked for while a large batch runs** (found by the verifier panel). On one clock the small list showed at the same instant as the large one in both runs, so both were in one batch, and the large list's batch had not started when the small one was asked for. `RESULTS.md` says so. D28's wait is held by the baseline test `a list added while a batch runs waits for it`, and its cost is not measured.
  - When all 50 sockets dropped at once, each tab's batch was answered within 0.9 s of the drop. Before the build those tabs sent nothing.
- **The rows each batch wrote were read from Workers Logs after the run (Claude).** The driver kept only the rows read. [experiments/batch-cost/rows-written.mjs](../../experiments/batch-cost/rows-written.mjs) ran the driver's own query again over the `HEAD` run's window, and all 2,950 `sync answered` lines that Workers Logs kept wrote 0 rows. The tabs sent about 3,000, so Workers Logs dropped about 50.

**Retro notes.**

- **The base commit had every call the driver makes.** Before the base run, each of these was read at `6ceb83a`:
  - the socket stand-in's drop and frame hooks;
  - `scenarioApp`, its lease, and `connectDriver`;
  - `hostOrigin` and the message types in Mesh's client index;
  - the chat ontology's version;
  - the test deploy's origin and persona domain.
- **The first draft of `RESULTS.md` stated figures the driver had not measured.** It said the large list came in two pages, and its comparison with ADR-018 assumed a batch writes nothing. The page rule in `resources.ts` gives two pages at `HEAD` and three at the base commit, whose first read cut at 2 MB. The window read again gave the rows written. A results file's prose is a claim about code, as a JSDoc is, and 2b's first read applies to it.
- **Each run took about 11 minutes, 6 of them waiting for Workers Logs to hold the window.** The `HEAD` run also waited for `kept-v5-0`'s pack, which this run ordered.

**Certificates.** The `HEAD` run claimed `kept-v5-0`, the first app of the generation Phase 5 set, and ordered one pack. The base run leased `kept-v3-0`, whose pack it already had. Neither run deleted a retired generation, since only a deployed sweep's start does.

**Close-out notes.**

- **Rows W10 and W11 of `conditions-to-watch.md` both said "Not built yet", which this build made false.** W10's line and toast arrived in Phase 6. Phase 6's walk of its diff read the docs and the platform guidance, and not that file, though D29 names the row. W10 now says it is built, and that a page reads the count as `store.lmz.connection.batchesCutOff`. W11 now says it is built, and gives the figures this phase measured.
- `RESULTS.md` is new prose in an experiment, outside the prose gate's paths. The task file and `conditions-to-watch.md` pass it.

**No suite or scenario ran.** The phase changed no source a suite or a scenario runs: the driver is an experiment, and the root `package.json` gains its workspace. No mutation ran, since the phase adds no test.

### Phase 8

**For Larry.**

- **Row RM325 leaves the backlog, where the phase said it records the answer (Claude).** Its first half asked that `resubscribe-when-lost` limb 6 compare lines with `loggedAfter`, and Phase 3's rewrite does. Its second half asked whether a reconnect subscribes again, and so whether the scenario's name fits. Each new connection's batch names every subscription the tab holds, and the host writes a row only where it holds none (DI4). So the name fits where a reaper removed the rows, the case the scenario drives, and limb 2 asserts that a token rotation's new connection writes no row. With both halves answered, the row holds nothing more. The task file's Context says this build takes it in.

**Rows this build closes or changes.** Each was checked against the code at `HEAD` before the edit.

- **Row RM326 goes, since none of its windows is left.**
  - A step that skips a by-id answer, because the tab holds a later version, no longer leaves the subscription unanswered. `applyResourceUpdate`, named `handleResourceUpdate` until the hand-off, calls `#applyReadable` before it compares versions.
  - The tab decides no held write any more (D41), so `#decideHeld` and `readAgain` are gone. A refusal carries the host's `latestMoment`, and `#serverCopies` brings the copy of each refused resource there by a batch. A batch's step always moves the tab's moment to the batch's end.
  - A resource no longer runs ahead of the lists. A batch's step applies its resources and its lists at one moment (D24). A one-time `read` returns its snapshot, and the store makes no such read.
  - `#restoreWaiting` is gone. A restore is the batch every new connection sends, and no wait spreads it (D38).
  - A drop no longer counts as a failure. It cuts the running batch off, and a page call that rejects afterwards finds its batch no longer current and returns before the count. The cut-off counts toward `batchesCutOff` instead (D29).
- **Rows RM206 and RM226 go.** A `connect()` after a `disconnect()` sends a batch, which Phase 3's criterion checks with a mutation of its own. A send that throws is logged, and the write and its observer go on (Phase 5).
- **Row RM81 narrows to the reply stream (D39).** A query's row keeps the verdict as `dominionOverHost`, and `streamProgress` reads it through `#targetsForQuery`, its one reader. A Client that sends no batch keeps an old verdict there.
- **`reaper-closes-the-connection.test.ts` cited row RM326** for an order no lane arranges. The citation goes with the row, and the sentence stays.
- **Row RM329 leaves `roadmap-pre-alpha.md`'s table at the close-out**, with its line in § *Shipped*, once the deployed pass has run.

**The sweep and the deployed pass run at the close.** `/build-task` runs the closing sweep and the deployed pass after the panel and the decisions, since an answer that changes source makes an earlier result stale. This phase's sweep and its deployed pass are met there, and the close-out records their results in this section.

**No suite or scenario ran for this phase.** It changed task files and one comment in a test.

### Verifier panel

The panel read each phase against the tree at `a817140`. Phases 1, 2, 5 and 6 conformed, with minor findings. Phases 3, 4, 7 and 8 failed, each on one finding.

**What it found, and what changed.**

- **Phase 3: a cut-off batch's `checking` retry was sent after the new connection's batch.** `#versioned` slept 400 ms and sent the old first page again without asking whether its batch still ran. On the new socket that page landed after the new batch's, and removed the row of any subscription added meanwhile. A node model of the order showed the tab holding a list whose row the host had dropped. `#runBatch` now passes `current` as `stillWanted`, and `#versioned` asks it again after the wait. `stale-guard-and-retry.test.ts` has a test for that order.
- **Phase 4: a profile subscribe made while away waited out its timeout when the Client then stopped.** The guard that keeps a subscribe from going out twice left it in `#profilePending`, which `#stopWith` never rejected. It rejected 30 s later with a `TimeoutError` marked `retryable`, where it had rejected at once with the stop's Error. `#stopWith` now rejects each waiting profile with the stop's Error, and `mesh-client.test.ts` has a test for it.
- **Phase 7: the D28 figure did not time D28's case.** On one clock both lists showed at the same instant in both runs, so both were in one batch. `RESULTS.md`, Phase 7's note above and W11 now say the run did not time it. The same file's counts of 49 are now 50, its sentences on the base commit match `client-gateway.ts` there, and `rows-written.mjs` is committed beside it.
- **Phase 8: rows RM70, RM203, RM219 and RM342 named mechanisms this build removed.** Each is rewritten against `HEAD`. RM81's last sentence now names where per-chunk checking was turned down, and why it would put the Registry on a path that grows with use. RM325's note above no longer says every new connection writes every row.
- **Phase 2: a later page did not check a resource by id that an earlier page had sent.** A query was checked on every page, as DI3 says. A grant removed between pages left the earlier page's value applied. Each later page now checks every id again, and the later entry wins at the step. `query-holds-its-result.test.ts` has a test for it.
- **Phase 2: no Client built the cap on subscriptions.** The Client now refuses a subscription past `SYNC_SUBSCRIPTIONS_MAX` at once, with `QuotaExceededError`, and counts every subscription the page holds at that mesh node. The cap is counted on what the page holds, where the task file counted what a batch names. A subscription refused at the host still counts until it is disposed, which a count of what a batch names would not do. `api-reference.md` says so.
- **Phase 6: no test held the count at the largest of any mesh node's.** `store-views.test.ts` now holds a tab's Galaxy and Star at different counts on a real Client, and drives three cut-offs from the host.
- **Phase 5: no test asserted that a transaction resolves while its send throws.** The test `a send that throws loses no change` now asserts the writer's answer as committed.
- **Text the phases made false outside their diffs is fixed.** `mesh-api.mdx` gains a section on `closeClient`, and the doc checker excludes that page, so nothing checks its example. The fixes are in these places:
  - `gateway.mdx`;
  - the headers of `nebula-client.ts` and `subscriptions.ts`;
  - the JSDoc of `subscribeCurrentSubscribers` and of `bindStore`;
  - `GRACE_MS` in `tree-change-moves-lists.ts`;
  - testing.md's canonical example;
  - `api-reference.md`'s line on how a subscribe's first snapshot arrives.
- **Each criterion text that no longer matched the build carries an *Amended at the build* note.** They are Phase 1's lane split and its dev-star mutation, Phase 2's cap and `HALF_PAGE`, grep 3's one hit, and Phase 4's count. § *Current state* notes `patchOf` and `clearAll`.
- **workflow.md's grep for handles in source could not match D20 and above.** Its number is now `[1-9][0-9]*`. It found no handle in the lines this build added.

**Left as found.**

- **A page at the cap whose stale write refuses a resource with no copy names one more id in its batch.** The resource is read once and holds no subscription, so the Client's count does not see it. The host refuses that batch whole. A page holding 1,000 subscriptions at one mesh node is not one anyone builds today.
- **A subscribe opened while the Client reconnects went out twice:** once queued, and again from the restore. D43 settles it for rosters and for the docs' `EditorClient`, which now send nothing while away. A profile subscribed from inside the connection-state handler still goes out twice, since the state is already `connected` there and `MeshClient`'s profile loop runs after the handler. It is a harmless repeat. The docs teach the restore as the one path that sends a subscribe again.
- **The addresses answered `checking` live only in the hook run's memory.** A hook that throws, a run another version replaces, or an eviction during the hook closes none of those tabs. A tab whose retries are spent then keeps an unfilled list until its next connection. The old notice had the same gap.
- **`gateway.mdx` still describes a Gateway per Client in places**, where every scope's node composes one. That page is Mesh's, and its rewrite is a row of its own.

**The mutations run for these fixes, each CAUGHT by the assertion named.**

- `stale-guard-and-retry.test.ts`, the cut-off batch's retry: no check after the wait; the batch passes no `stillWanted`.
- `mesh-client.test.ts`, a profile subscribe made while away: the stop leaves `#profilePending` alone.
- `client-resources.test.ts`, the cap: the cap off by one; a resource the page holds refused; a list the page holds refused.
- `store-views.test.ts`, two mesh nodes: the sum of the counts; the changing node's own count.
- `query-holds-its-result.test.ts`, a send that throws: the throw escapes `#announce`.
- `query-holds-its-result.test.ts`, a grant removed between pages: no check on a later page; a check only of the ids a later page reads.

### Hand-off

**D42: `NebulaClient.handleResourceUpdate` went.** A batch's step applies each resource through `applyResourceUpdate`, which has no `@mesh()`. `ClientResources`' own two methods of the old name are now `applyResourceUpdate` too, so one name runs from the Client to each mesh node's plane. Test code that nothing read went with it: `SubscriberProbe.handleResourceUpdate` and its `updates` in `profile-subscribe.test.ts`, and `ProbeClient.chatId` in `gateway-stamps-the-chain`.

- **`gateway-stamps-the-chain` limb 3 now forges a `handlePush` into the honest tab**, and the probe counts the forged moment in `applyPush`. The scenario passed.
- **The fanout benchmark had counted arrivals in `handleResourceUpdate`, which no host called after Phase 3.** Its arrival map stayed empty, so `waitForFanoutArrival` would have timed out on every commit. `HarnessNebulaClient` now counts in `applyResourceUpdate`. The `browser-bench` project is in no run, and was not run here.
- **`debounce.ts` still described the Gateway's report that answers may be lost**, which D38 removed. Its header, the reconnect branch and `resendInFlight`'s JSDoc now say the Client calls `resendInFlight` on each new connection.

**The mutations run for limb 3, each CAUGHT by the limb's own line.**

- The honest tab's guard off: the forged push resolved instead of carrying the tab's refusal.
- The Gateway copying the frame's chain after the verified origin, as before the fix: the honest tab ran the forged push once. Limbs 1 and 2 held, since the Profile and the plane read the chain's first element.

**D43: a roster is sent only while the Client is connected, and every connection sends each one.** Before this, the first connection sent nothing again, and a roster made while away was queued and then sent a second time by the restore.

- **The restore runs on a microtask after the connection's state change (Claude).** `MeshClient` reports `connected` before it sends what it queued while away. Run inside the state change, a roster dropped and watched again while away reached the host as a subscribe and then an unsubscribe, and the host dropped the row. A set of unsubscribes owed while away, sent ahead of the restore, would also work. The microtask keeps no state of its own, and `MeshClient` orders its profile restore the same way.
- **A stop now rejects a roster still waiting for its first answer.** A roster made while away was never sent, so before this its `ready` never settled.
- **A roster made after a stop, before any connection was accepted, now rejects with the stop's own Error.** It had rejected with an `InvalidArgumentError` wrapping it. Only an Error that `lmz.call` throws is wrapped now, since it comes from what the caller passed.
- **`#resendRosters` is now `#sendRosters`**, since the first connection sends each roster too.
- **Tests.** `apps/nebula/test/frontend/roster-restore.test.ts` holds the roster cases on a scripted socket. A running host answers a repeated subscribe by replacing its row, so it cannot show a frame sent twice. `client-resources.test.ts` keeps the reconnect against a real host. `resend-subscribe.test.ts` adds the docs' `EditorClient` opening a document before its first connection.
- **Docs.** `lumenize-client.mdx` § *Setting Up Subscriptions* and `getting-started.mdx`'s key patterns now teach the pattern, and both fixtures follow it.

**The mutations run for D43, each CAUGHT by its assertion's own message.**

- A roster sent while away: the new socket carried it twice.
- No roster sent while stopped: a roster made after a stop never settled.
- The restore run inside the state change: the subscribe reached the host ahead of the queued unsubscribe.
- No restore: a roster made before the first connection was never sent.
- A stop that leaves rosters alone: a roster made while away never settled.
- Every Error the roster's call hears wrapped as the argument's refusal: a roster made after a stop before any connection rejected with an `InvalidArgumentError`, not the stop's Error.
- `EditorClient.openDocument` subscribing whatever the state: the document got its snapshot twice.
- `EditorClient` skipping the restore on its first connection: a document opened before it got none.

### Closing runs

- **Suites, after D43's commit.** `apps/nebula`'s `npm test` passed 1777 tests with 2 skipped, 6 more than before D43. Resources passed 431 and Mesh 1170. `npm run type-check` and `npm run test:doc` were clean.
- **The browser projects.** `chromium` passed. `ui-smoke`'s codegen test timed out at its 180 s wait in each of three runs, and it is not this build's (§ *Phase Retro*, question 3). Row RM354 holds it.
- **The closing sweep, `drive.ts all`, passed 99 of 99 in 66.0 min, with 2 parked and no flake.** `build-reaches-every-studio` and `first-app-built` had passed on their own before it.
- **A last sweep after the scenario fixes, `drive.ts all --rerun`, passed 98 of 99, and `shared-lists-turn` failed twice in a row on a toast.** Each failure ended on "You cannot see part of this page.", which the scenario does not declare. The product source was the source of the 99 of 99 sweep, where the scenario passed. In each failed run the model's app met a refused read while testing: Sam's tab reloaded on a list he had just deleted with its node, and Sam revoked Rita's grant on a list. In the first run the page also said "You cannot see this list.", so the toast may come from a refusal of another key on that page, or from the store's check. Neither was read further, so this is open, not judged a flake.
- **The deployed pass.** `deploy-test.sh` printed `Test worker live and matches HEAD` at `7c27b6d`. The 27 scenarios the build wrote or changed ran two at a time, and 23 passed.
  - `galaxy-tree-from-a-star` limb 3 failed once and passed on both reruns with nothing changed, so it is a flake.
  - The other three failed again on a rerun. Each cause was in the scenario, and the fixes change no source a deploy carries.
  - **`view-opens-in-one-batch` limb 1** took `prior` before Workers Logs had delivered the store's first batch, its tree read whole, and counted that batch as the view's. It now counts only batches that name what the view opened. Mutation: a subscribe starts its batch at once, not after its task, CAUGHT by limb 1's own line.
  - **`resubscribe-when-lost` limb 1b** matched any client's reap that was not one of its own Node tabs, and on the shared target it read another scenario's. It now matches the page's tab id, kept under `lmz_tab`. Once it read its own page, it showed that the page had been paused before it sent its thread's lists, so on waking it opened them new and read them whole, as it should. The page is now paused only once the message posted before it opened shows. Both predate this build's batches only in part: the match was older, and the late thread is a batch's order.
  - **`resubscribe-when-lost` limbs 11 and 4 then failed deployed, each on one run.** The tab saw its socket drop before the host did, so the push sent while it was away went down a socket the host still held open. The Gateway kept that push as a call waiting for an answer and sent it again on the tab's next socket, as it should, so no reaper removed its row. Before the push, limbs 4, 8 and 11 now wait up to 20 s for the host's `grace period started` line. Each holds the socket 30 s, so the push's 5 s grace runs out first. Deployed, the line can arrive after the 20 s, so each limb's reap still decides it. Mutation: no roster sent again on a new connection, CAUGHT by limb 11's own line, its roster empty.
  - **`resubscribe-when-lost` limb 6** read the logs as soon as its tab heard the Chat. It now waits for the batch's line, which deployed can arrive minutes later.
  - **`resubscribe-when-lost` named its node with the slug `granted`** on the shared app every run reuses, so a second run died with `SlugTakenError`. It now uses `testSlug`, as its roster node did. This predates the build.
  - **`pages-ask-for-names` limb 8's helper counted the held frames when the tree's frame arrived**, before the 3 s in which the hold goes on catching `_About` frames. A page's `_About` now comes one round trip after its tree, since the second batch waits for the first one's step. Locally that is under the helper's 100 ms poll, and deployed it is not. `FrameHold.letGo` now says when a hold has sent on what it held, and `released()` waits for it. A probe of the frames the limb saw deployed showed the order.
- **Workers Issues since the deploy.** Only the standing ones that `scripts/issues.mjs`' header lists appeared, among them `scope-deleted`, `galaxy-reset` and the old hosts' tree setup failures. A `no such column: latest` beside them, first seen 2026-12-17, is the same class: an old host's `Snapshots` in the shape the code before 2026-12-17 built. I did not check each one's host.
- **Certificates.** The pass ordered 4 packs and its reruns 2, against Let's Encrypt's 50 a week.

## Phase Retro

Written at the close-out from each phase's notes, the verifier panel, the hand-off and the closing runs.

1. **What did we learn?**
   - **Two of the hand-off's answers deleted a mechanism rather than fix it.** The tab no longer decides a held write (D41). A refusal carries the host's moment, and a batch brings the refused resource's copy there. `NebulaClient.handleResourceUpdate` went too (D42), so one name, `applyResourceUpdate`, runs from the Client to each mesh node's plane.
   - **Closing a tab's connection tells the tab what the Gateway's report could not.** A reaper that drops a tab's rows has its connection closed with `lmz.closeClient` (D37), and every new connection sends a batch. So the report of lost answers went (D38), and a Client asks nothing about what it lost.
   - **A restore made inside the connection-state handler runs before the Client sends what it queued while away.** `MeshClient` reports `connected` first. A roster dropped and watched again while away therefore reached the host as a subscribe and then an unsubscribe. The roster restore runs on a microtask now (D43). The docs teach Larry's profile pattern: send nothing while away, and send everything on every connection, the first included.
   - **A batch after every commit wrote no rows once a tab held its lists** (Phase 7, `experiments/batch-cost/RESULTS.md`). Every `sync answered` line Workers Logs kept, 2,950 of them, wrote 0 rows. Workers Logs dropped about 50 of the 3,000 or so the tabs sent.
   - **A raw batch drops every row of its tab that it does not name.** A test or scenario that sends one by hand sends it from a tab holding nothing, or it ends that tab's other lists at the host.
   - **A tab now hears a change one batch later, and that showed races in tests that read a result as soon as a log line arrived.** `waiting-posts.test.ts`, `child3-stream.test.ts` and `child3-targets.test.ts` each wait now for what they read.

2. **What did we struggle with?**
   - **Scenarios that read the retired model.** Phase 3's fast sweep failed scenarios that counted a message at `applyResourceUpdate`, a push for each subscribe, or one batch for each connection. All but one of its reds were such a scenario.
   - **Mutations that hung instead of failing.** A mutated refusal path stopped the Client, and a subscribe that never settled held the run until it was stopped by hand. Every wait in those scenarios is bounded by `within` now.
   - **Mutations that survived because their limb never built the state they change.** `stale-write-catches-up` limb 1 and `resubscribe-when-lost` limb 2 in Phase 3, then `anyone-reads` limb 5 and `query-by-filter` limbs 6 and 7 in Phase 5. Each limb now builds it.
   - **The baseline lane's grace, 100 ms, is shorter than a Client's first reconnect.** A test that closes a tab's connection cannot also wait on that tab's install answer, so those limbs run in `close-client.test.ts`, whose grace is 60 s.
   - **Text outside the diffs.** The panel failed Phases 3, 4, 7 and 8 on one finding each. Several were docs, JSDoc or backlog rows that a phase had made false without touching them.

3. **Did any tests fail unexpectedly?**
   - **`dev-star-follows-the-build` limb 6 asserted what a spent `checking` did before Phase 3, and no run reached it until Phase 6.** Phases 3 to 5 ran `drive.ts all --fast`, which skips every container scenario. A grep of the scenarios for `checking` would have named it at Phase 3.
   - **The panel's Phase 3 finding was an order no test arranged.** A cut-off batch's `checking` retry landed after the new connection's batch and removed a row. A verifier modelled that order in a node script.
   - **`query-subscriptions.test.ts` seeded its Deals before the host's oldest moment**, so its batch read the list whole and named no Deal.
   - **`ui-smoke`'s codegen test timed out at its 180 s wait in each of three runs, and it is not this build's.** In the run that kept the stack's log, the model's turn had written 24 rounds and landed no build when the wait ended. The turn runs in the Galaxy and sends nothing through a tab's subscriptions. The same test timed out at the close of the build before this one. `first-app-built` and `build-reaches-every-studio`, which drive the same flow with a 15-minute turn budget, passed. Row RM354 holds it.
   - **The closing sweep passed 99 of 99 locally, with no flake.** Every red came at the deployed pass, and § *Closing runs* has each. A last rerun after the scenario fixes left `shared-lists-turn` red on a toast, which § *Closing runs* records as open.
   - **Every deployed red was the scenario's, and each was a deployed timing the local stack hides.** A log line arrived after the moment a limb read the logs, a helper counted frames before its hold had let them go, a reap was matched to the wrong client on a shared target, and a tab saw its socket drop before the host did. `galaxy-tree-from-a-star` limb 3 failed once and passed on both reruns, so it is a flake.

4. **Impact on follow-on work?**
   - **Production is wiped next (RM50).** This build edited `Subscriptions` in place and dropped `QueryMoments` (D40), so no app built before its deploy is carried.
   - **RM334 and the generated-app Vapor build start from batches.** [generated-apps-are-pure-vapor.md](../generated-apps-are-pure-vapor.md)'s Pass 2 waited for this build.
   - **The Resource Events proposal can follow this design**, which was settled ahead of its build for that reason.
   - **`anonymous-visitors-read-what-anyone-may.md` checks its C3, DI4 and DI5 against the built code before its Pass 2**, as its own status line says.
   - **Backlog.** RM326, RM206, RM226 and RM325 are closed. RM81 narrowed to the reply stream, and RM70, RM203, RM219 and RM342 were rewritten against the code. RM348 to RM354 are new, and RM342 and RM344 hold more of what `/simplify` saw.

5. **Process changes?**
   - **Made:** `/build-task` § *2d*'s `--fast` bullet says the phase also runs by name each Docker scenario its grep names, since `--fast` skips them.
   - **Made:** `live-scenarios.md` § *Timing a limb against the code it drives* says every wait a scenario makes is bounded, so a mutation that leaves it unsettled ends in the limb's `✗` line.
   - **Made, by the panel's finding:** `workflow.md`'s grep for task-file handles in source matches D20 and above.
   - **Made:** a data point at the top of `/build-task`'s `history.md`.
   - **Made:** `live-scenarios.md` § *Reading the Worker's logs* says a limb picks its own Client's line by that Client's id, never by leaving out the ids it opened, since a deployed target's logs carry other runs' Clients.
