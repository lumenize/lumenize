---
vocabulary:            # the key is the name this file uses; the list holds the names it rejects
  subscription: [member]
---

# A tab subscribes in batches, and each batch brings it to one moment

**Status:** Pass 1, with no phases yet. Larry's read of 2026-12-15 changed how a batch is paged (D25). It builds after the rest of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), as row RM329 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md).

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q2 is the second question asked, wherever it sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code.
- `Q` is an open question, and `D` a decision.
- `F` is a review finding not yet resolved.

A **tab** is one `NebulaClient`, as the code says. A **host** is the mesh node a tab subscribes at, such as the Star `acme.crm.tenant1`, and it has one timeline. The **tab's moment** at a host is the moment everything it holds from that host is as of. A **subscription** is one thing a tab subscribes to at a host, and the host keeps a row for it: a query such as the open deals under a node, or one resource by id. A type's deleted resources are a query too, by the time this builds ([roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM338). A **batch** is one `sync` call that names a list of subscriptions. It names each one as **added**, when the tab has no copy of it and the host reads all of it, or as **held**, when the tab has a copy as of its moment. A **message** is what a host sends a tab after a commit that touched something the tab subscribes to, `{ moment: '108' }`. A reaper's `{ syncAgain: true }` and a roster's own message are named as such wherever they appear. A **reaper** is the host's code that removes a tab's rows after a send to that tab failed. It is no part of a page's own unsubscribe. A **roster** is the list of who subscribes to a query right now, such as who is in a chat. A tab watches one with `subscribeQuerySubscribers`, a call of its own that no batch names.

A **node**, with no other word, is a node of a host's orgTree, such as `sales`. A Star or a Galaxy is a **mesh node**. The tab's **own host** is the mesh node that holds its socket, and any other host it subscribes at is a **second host**.

A batch's **end moment** is the host's latest moment when the host reads the batch's first page. A **step** is one change to what the tab holds, made in one synchronous run, so a page never shows half of it. A subscription the tab adds **joins** when its whole read is applied in a step, and the tab then holds it as of its moment.

A moment is always a full ISO string (ADR-011). The examples write only its milliseconds, so `105` stands for `2026-12-09T15:04:50.105Z`.

## Objective

**A tab sends one `sync` whenever it adds a subscription at a host or falls behind there. The call names every subscription the tab holds at that host, and the tab's one moment there. Its answer brings every subscription it names to one later moment. The message a host sends after a commit carries only that commit's moment, and tells the tab it is behind.**

An example. A tab opens a deals page on the Star `acme.crm.tenant1`. The page shows a list of open deals and a list of the person's tasks. It also shows a form on deal `d1`, which it subscribes to by id.

| | Today | After |
|---|---|---|
| The page opens at `106` | Three calls: `subscribeQuery` twice and `subscribe` once. Each answer joins the tab on its own. | One `sync` names the three subscriptions as added. Its answer is as of `106`, and joins in one step. |
| A commit at `108` changes `d1`'s amount and adds a task, so it touches both lists | The host writes a `QueryMoments` row for each list. Each list's entry in the tab's message names the moment of that list's last push. | The host writes nothing to order its messages, and builds no patch. The tab's message names `108` and nothing else. The tab then sends one `sync` that names the three subscriptions as held at `106`. Its answer brings both lists to `108`. The `QueryMoments` table goes, since the host has one timeline and the tab one moment on it (D4). |
| The socket drops, a send at `109` fails, and the tab reconnects at `112` | One `catchUp` names each list at `108` and `d1` at the version it holds, `101`. A catch-up that lands before the reaper of the send at `109` writes no row, and the reaper then drops all three. | One `sync` names one moment, `108`, and the three subscriptions as held at it. `d1` carries no version of its own. The reaper of the send at `109` has removed the tab's rows, so the call writes each again. § *The flows* has the order where the reaper lands after the call. |

The examples in this file share the Star's timeline below. An example that adds a moment says so, and the Galaxy's moments start with `2`, since each host has its own timeline.

| Moment | What happens on the Star `acme.crm.tenant1` |
|---|---|
| `101` | `d1` is written, the version alice's tab first reads. |
| `106` | Alice's tab opens the deals page. |
| `108` | Bob changes `d1`'s amount and adds a task. |
| `109` | A commit touches her lists while her socket is down, and its send to her tab fails. |
| `112` | Her tab reconnects. |

## Context

[a-tab-is-caught-up-to-one-moment.md](archive/a-tab-is-caught-up-to-one-moment.md) made a tab hold everything from a host as of one moment. Its catch-up names everything the tab holds there. One read of the host's timeline then brings all of it to a later moment. Its D3 kept parts of the older model. A gap is still noticed for each query on its own, and a catch-up names each subscription with its own moment.

Larry then set the next step.

- **On 2026-12-09: a host has one moment for a tab,** the same for every subscription the tab holds there, and a catch-up is something one batch call does (D4).
- **On 2026-12-10: a message from the host carries only a moment,** and the tab learns what changed from a batch, even for one resource it subscribes to by id (D2). That is the model of Resource Events, [modelcontextprotocol/ext-events#19](https://github.com/modelcontextprotocol/ext-events/pull/19), whose event names what changed and carries none of it.

D2 removes what the per-query chain was for. The chain lets a tab notice a message it missed before it applies the next one. With D2 the tab applies no message, so a missed one only delays its next batch (C1).

These things stand in the way:

- **B1. Each subscription carries its own moment on the wire.** `CatchUpRequest` names a query with its own `moment` and a resource by id with its own `validFrom`. Each query's entry in a message names that query's `previousMoment`. `#startsCatchUp` compares it with the moment the tab holds that query at.
- **B2. That chain costs a write for each live query a commit touches.** Before it sends, `#fanOut` reads the query's `QueryMoments` row and writes it again with `setLastPushMoment`, for each touched query on every commit.
- **B3. What a page opens reaches the host one subscription at a time.** A query's first page is a `subscribeQuery`, and a resource by id is a `subscribe`. What the tab already holds is a `catchUp`. So a page that opens three subscriptions makes three calls, and each is paged and answered on its own.
- **B4. A catch-up that lands before a reaper loses its rows.** A catch-up writes a subscription's row only where the host holds none, or where the caller's `sub` or admin verdict differs. `removeAddress` then drops every row of the address that is no newer than the failed send. On one host that order is all but closed, since the Gateway records the loss and fires the failed send back in one call. On a second host that a page's store addresses, that host's reaper and the catch-up are separate calls.
- **B5. A message carries the change, built in the commit.** `#fanOut` checks each subscriber's read of what the commit wrote. It builds each touched query's patch with `patchOf`, and puts each resource subscribed by id in the message whole. A message past `PUSH_BYTES` goes out with each query's moment alone, and so does a query whose patch throws. So a tab learns of a change from the message or from a catch-up, and the catch-up runs only for a large commit or a bug.

The sections that follow say what a batch names, how its answer is paged and applied, and what becomes of each part the last build made.

## Goals

1. **One moment for each host on the wire.** A batch names the tab's moment, and its answer names the moment it ends at. Today each subscription carries its own (B1).
2. **A commit writes no row for a query it touches.** Today it writes one `QueryMoments` row for each, which holds the moment of that query's last message. The next message names that moment, so the tab can tell that it missed none in between (B2). The tab now applies no message, so it has no gap to notice (C1). A commit still writes the host's latest moment, one write however many queries it touches, as today.
3. **Subscriptions asked for in the same tick go in one call.** Today each subscription is a call of its own (B3). A page adds and drops subscriptions for as long as it is open, as its components come and go, and DI6 walks through a route change.
4. **A tab whose rows a reaper removes is told, and syncs again.** Today a catch-up that lands before a reaper loses its rows, and nothing tells the tab (B4). A roster's row goes with the rest, so the tab then sends `subscribeQuerySubscribers` again for each roster it watches (DI11).
5. **The message a host sends a tab after a commit carries a moment and nothing else.** Today it carries each change, and carries moments alone only as a fallback (B5).



## Relationships

- **Builds on [the-store-answers-in-values.md](archive/the-store-answers-in-values.md), built and archived 2026-12-10.** Its `store.query` sits over the Client's `subscribeQuery`, and this file keeps that method's signature (DI6).
- **Follows [a-tab-is-caught-up-to-one-moment.md](archive/a-tab-is-caught-up-to-one-moment.md).** It reverses that file's D3 (D4), and takes the reaper race that its § *Build notes* sent here.
- **Rows of [roadmap-backlog.md](roadmap-backlog.md) this build closes or leaves.**
  - **Closed by it:** RM81, since no row holds an admin verdict (D10). RM206, since every new connection sends a batch (DI4). RM226, since the build rewrites `#fanOut`, and a send that throws now only delays a tab (C1).
  - **Left, with the row updated:** RM70, RM203 and RM219. So are RM222 and RM227. Each row says what this build changes for it.
- **Comes after [roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM338,** which makes a type's deleted resources a query whose filter names `'meta.deleted': true`, and removes `subscribeSnapshots`, `querySnapshots` and `#catchUpListing` (Larry, 2026-12-15). So a batch here names queries and resources by id, and a deleted deal enters or leaves a query as any resource does. If this build ran first, it would have to carry today's listing through D25 to D27 itself.
- **Comes before [roadmap-backlog.md](roadmap-backlog.md), row RM326,** whose narrow windows sit in code this file replaces. The build's close-out checks each window against the new code and updates the row.
- **Takes in [roadmap-backlog.md](roadmap-backlog.md), row RM325.** A reconnect does subscribe again, which answers the row's question. The `catch-up answered` log line its limb counts goes with `catchUp`, so the phases rewrite each scenario that counts it (F8).
- **Kept in step with `../resource-webhooks-on-events/tasks/events-carry-only-the-moment.md`,** which revises the Resource Events proposal, [modelcontextprotocol/ext-events#19](https://github.com/modelcontextprotocol/ext-events/pull/19). On 2026-12-10 that file followed D2 here: an event names only its timeline and moment, and goes only to a subscription that covers what the change touched. That file compares the two designs point by point as of 2026-12-12, before D16 to D24 here.
- **Where the two agree.**
  - **One resource's net change.** Each entry of the proposal's catch-up is one resource's change across the span, as a patch or whole, and a deleted resource comes as a tombstone (the proposal's R19 and R13). That is D5 here.
  - **One moment for a timeline.** A client whose set holds everything it reads on a timeline keeps one moment for it (that file's D8). That is D4 here. The two spell an added subscription differently. In that file's D4 each uri-specification of a set carries its own `from`, and a sync with no `from` is a first read. A batch here has one moment, so an added subscription carries `whole: true`.
  - **A resource by id.** It is a `uri` there, a collection of one (the proposal's R22).
- **Where the two differ: pages.** The proposal's catch-up answers in pages with `hasMore`, and no page ends inside a moment, so its client may apply each page as it lands (the proposal's R14 and D15). Here the tab applies every page of a batch in one step (D24). So a page ends anywhere, and each resource comes once for the whole batch (D25). A moment too large for one page then needs no rule, where the proposal's server answers `momentTooLarge`. Larry would reverse R14 in the proposal, since anyone who builds it meets the same choice (2026-12-15).
- **Where this file bears on a question that file still asks.**
  - **A resource that enters or leaves a collection** (that file's Q7(b)). D5 keeps a resource's change apart from which subscriptions it enters or leaves, since one resource can leave one query and stay in another in the same batch.
  - **A refusal of one part of a set** (that file's Q10). D6 answers it as data in the batch's one result, where the proposal fails the whole set today.
- **A Lumenize delete and undelete need nothing from the proposal.** A delete closes the last version with a tombstone, and an undelete opens a version after the gap. The proposal's R19 asks only whether a resource exists at each end of a span, so these read as `deleted` and `created`, and the gap never shows (DI3).

## Current state

Built already on the Client, in `client-resources.ts`, each with its fate:

- **Carried over: the tab's moment for a host,** `#moment` on `MeshNodeResources`. A batch now names it.
- **Carried over: the step and its order.** A message, a first read's join and a catch-up apply in the order they were queued. A read or a catch-up under way puts off every message behind it.
- **Left behind: `#holdOwnCommit` and `#ownCommits`** (D17). The writer's tab is now sent its commit's message (DI9).
- **Carried over: the public `resources.subscribe` and `subscribeQuery`,** each returning its handle at once.
- **Kept: the count of failed catch-ups,** which stops the Client with `OutOfSyncError` at `CATCH_UP_FAILURE_LIMIT` in a row. A refused page and a timeout while connected each count, a dropped socket does not, and a batch whose step is applied sets it back to zero (D24).
- **Adapted: `#firstRead`, `#sendSubscribe` and `#catchUp`.** Each puts its subscriptions in the next batch instead of making a call of its own.
- **Kept: the one step `#runCatchUp` applies after its last page.** A batch's answer is applied the same way (DI5, D24).
- **Adapted: `onSubscriptionRequired`'s restore.** The Client sends one batch at each host on every new connection, told or not (DI4). `onSubscriptionRequired` keeps its resend of transactions in flight, and of each roster the tab watches (D15).
- **Adapted: a write refused as stale,** which waits for the batch the refusal starts, as it waits for a catch-up today.
- **Adapted: the random wait,** `SHARED_CAUSE_SPREAD_MS`. It stays for a new connection. A message starts its batch with no wait (DI7).
- **Left behind: each query's own moment,** `QueryEntry.moment`, and the comparison of `push.previousMoment` with it in `#startsCatchUp`.
- **Left behind: the step's split between a message it applies and a message that starts a catch-up,** `step.missed` and `step.momentsOnly`. Every message starts a batch (DI7).

Built already on the host, in `resources.ts`, `subscriptions.ts` and `query-hash.ts`:

- **Carried over: the one-time reads** `read` and `query`.
- **Adapted: `#sendMessages`.** Every tab a commit touches is sent the same message (DI9).
- **Adapted: `#fanOut`.** It still finds the rows of what a commit touched. It builds no patch, checks no subscriber's read, and no longer skips the writer's tab (DI9). `patchOf` stays for the batch's pages.
- **Adapted: `#recheckGrant`.** It finds the same rows and sends each the commit's moment, where it sends a denial today (DI9).
- **Adapted: the `Subscriptions` rows.** A row loses `dominionOverHostAtSubscribe` and `subscribedAt` (DI4). A query's row keeps `sub` and `profileId`. The roster of that query shows them, a grant's message finds its rows by `sub` (DI9), and no access check reads either. A resource's row loses `sub`, and the table's `CHECK` constraints change to match. The table gains an index by address, `idx_Subscriptions_clientAddress`. A batch reads the tab's rows through it, where a catch-up reads every subscriber's row of each query it names today, and the reaper removes through it, where it scans the table today.
- **Adapted: the reaper,** `removeAddress(clientAddress, sentAt)`. It loses its `sentAt` argument. It removes every row of the address, and tells the address to sync again where it removed any (DI4).
- **Adapted: the notice after an install or a wipe,** `#notifyStale`. The host still removes every row with `Subscriptions.clear`, and now sends each address the reaper's `{ syncAgain: true }` (DI4, D23). `OntologyStaleError`'s `notice`, `decideStale`'s `restore` and the notice's branch of `handleResourceUpdate` go.
- **Carried over: the roster,** `subscribeQuerySubscribers`, a call of its own outside `sync` (DI11).
- **Adapted: `doCatchUp`'s read of the timeline,** one read of `idx_Snapshots_written` for each type, merged by moment. It reads from the tab's moment, sends each resource once, and ends a page wherever the budget falls (D25).
- **Left behind, in a batch: the checks against today's tree,** which are `#readsQuery` on each page and the `today.has(node)` half of `isUnder`. A batch checks the tree as of its end moment (DI3, D26).
- **Left behind: the whole read of a query whose moved resources pass a page's budget,** `movedBytes > QUERY_PAGE_BYTES`. They fill pages (DI3, D27).
- **Adapted: the rule for writing a row.** A batch writes a row where the host holds none, and removes each row of the tab's that it does not name (D18). A catch-up writes one today where none is held or the claims differ.
- **Left behind: `unsubscribe` and `unsubscribeQuery` on `ResourcesRequests`,** and the Client's calls of them (D18). `unsubscribeQuerySubscribers` stays, with the roster.
- **Left behind: `QueryPush`, `ResourceDeniedPush`, `PUSH_BYTES` and `momentsOnly`.** `PushMessage` keeps its `moment` alone.
- **Replaced: `subscribe`, `subscribeQuery` and `catchUp` on `ResourcesRequests`,** by one `sync` (D13). The Client's public `subscribe` methods keep their names. `CatchUpRequest`, `CatchUpPage` and `SubscribeAnswer` go with them.
- **Left behind: the `QueryMoments` table,** with `lastPushMoment`, `setLastPushMoment` and `#dropMomentIfUnused`.

## The flows

These diagrams show the model from first principles, and § *Design intent* specifies it. A row is the host's record that a tab wants to hear of a commit: the tab's address and what the subscription covers. A row holds nothing that decides access. A batch's claims ride its call.

**A page opens, then a commit lands.** The batch's answer needs nothing stored about the tab. The commit sends only its moment, to every address with a row that covers what it touched.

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

**A grant is removed.** A change to a node is a commit like any other, so it reaches the tabs the same way. The batch checks access under its call's claims, against the tree as of its end moment (D26). This flow is a branch: the examples after it go on as if carol had not removed the grant.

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

**The socket drops, and a send from a second host fails late.** The tab sends a batch at every host on each new connection, which covers the usual order: the reaper runs, then the tab reconnects and its batch writes the rows again. This diagram shows the other order. The Star reports the failed send to the Galaxy as one call, and alice's batch after she reconnects is another, so the batch can land first. The reaper then removes a row she believes she holds. So a reaper that removed any row tells that address to sync again. A tab knows which mesh node sent each message, as it does today, so alice's tab sends that batch at the Galaxy alone. The Star's rows were never removed here, so the Star sends no `syncAgain`.

```mermaid
sequenceDiagram
    participant A as alice's tab
    participant S as Star acme.crm.tenant1, which holds alice's socket
    participant G as Galaxy acme.crm, a second host the page reads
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
    G->>S: { syncAgain: true } for alice
    Note over A,S: alice is connected again, so the Star delivers it
    S-->>A: { syncAgain: true }
    A->>G: sync { moment: 209, ... } through the Star
    Note over G: writes the row again, and reads from 209
```

## Design intent

- **DI1. A batch carries one moment, the tab's moment at that host. No subscription in it carries a moment or a version of its own** (D4). The moment is the one `#moment` keeps. The host keeps no moment for the tab and no claims for it (DI4), and reads neither to answer.
  
  - **C1. A message that never arrives delays a change and loses none.** The tab's moment moves only when a batch's answer is applied (DI5, DI7). That batch includes every subscription the tab holds at the host (DI2), and its answer brings every one of them to the batch's end moment (DI3).
    - **Say the message at `108` never reaches alice's tab.** The tab stays at `106` and shows `d1`'s old amount. Its next batch names `106`, whether a message at `110` starts it or a new connection does, and brings `d1`'s change with everything else from `106` to `110`. 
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
  
  // The message a reaper sends after it removed the tab's rows
  { syncAgain: true }
  ```
  
  - **The tab sends a batch when it adds a subscription, and whenever it is behind.** It is behind on every new connection, after every message a commit sends it (DI7), after a reaper's `syncAgain` (DI4), and after a write refused as stale.
  - **A batch for an added subscription names the held ones too, so a commit in flight cannot be lost.** Take the second batch above. The tab holds the two lists and `d1` at `112`, and a commit at `115` changes a deal while its message is still on the way. A component mounts and adds the contacts list. The batch names the contacts list as added and the other three as held at `112`. It ends at `115`, so the deals list gets the change, and the message at `115` then starts nothing. A batch that named only the contacts list would move the tab to `115` with the deals list still at `112`. The message at `115` would then start nothing, and the deal's change would never arrive.
  - **Naming a held subscription writes its row only where the host holds none (DI4),** so a batch costs no write in the usual case. In § *Objective*'s table, the page's opening names three subscriptions as added, and the reconnect names the same three as held at `108`.
  - **The tab's own commit names nothing whole** (D17). The host sends the writer's tab the commit's message as it sends any tab's (DI9), and the batch that follows brings the change as a patch from the tab's moment. Say alice's tab is at `108` and her edit to `d1` commits at `113`. Her page shows the edit at once. The tab's copy of the host's `d1` stays as of `108` until the batch's page lands, which brings `d1` at `113` with the fields the host's `@default` filled.
  - **A resource a refused write named, which the tab holds by no subscription, is read once in the batch.** The host answers it whole and writes no row for it, as a catch-up does today.
- **DI3. A batch ends at one moment, the host's latest when it reads the first page.** A subscription the tab holds gets every change after the tab's moment, up to that moment. A subscription the tab adds is read whole as of that moment. A commit after that moment arrives as a message, which the tab puts off until the batch's answer is applied.
  
  - **Pages.** The held subscriptions' changes come first, and the added subscriptions follow, as of the end moment. A page ends wherever its budget of bytes falls. Its end means nothing on its own, since the tab applies nothing until the last page (DI5, D25).
  - **Each changed resource comes once in a batch, as its net change from the tab's moment to the end moment** (D5, D25). Say alice's tab is at `108`, the batch ends at `180`, and `d1` changed at `120`, `150` and `170`. `d1` comes once, as a patch from `d1` at `108` to `d1` at `180`, or whole. A deleted resource comes as its tombstone. Each subscription's entry names only the resources that entered or left it between those two moments. In § *Objective*'s example, `d1`'s new amount at `108` comes once, for the deals list and the form alike. The deals list's entry names nothing, since `d1` stayed open, and the task list's entry names the new task as entered.
  - **The host cuts a page as it reads, and counts nothing ahead.** It reads the timeline's writes in order, from the tab's moment to the end moment. At a resource's first write in that span it builds the resource's net change, and adds the bytes it built to the page. It passes over the resource's later writes. The page ends once it is past its budget. It hands back its place in that order and the end moment, and the tab asks for the next page with both. So the loop is the tab's, and a batch that fits one page is one read.
    - **C5. The host can tell a resource's first write in the span with one read by key, and keeps nothing to do it.** `doCatchUp` already reads each written resource as of the tab's moment and as of the page's. The version as of the tab's moment ends where the first write begins, so its `validTo` names that write. A resource with no version at the tab's moment needs one more read by key, for a version of it between the tab's moment and the write.
  - **No moment is special.** Say a transaction writes 3 MB of deals at `170`. Its deals fill pages as any other writes do, and a page ends among them.
  - **The budget rises from 2 MB, and the phases set the figure.** At 200 Mbit/s a 2 MB page takes 80 ms to send, and the round trip that asks for the next one takes 40 ms to 1 s. The budget now counts the bytes a page carries, where it counts each written version's stored size today.
  - **A resource that entered or left a query because a node moved has no write in that order, and fills pages after the written ones** (D27). Say the `west` node moves under `sales` at `150`, and its 400 deals enter alice's open-deals list, though nothing wrote them. The host finds them from the tree at the tab's moment and at the end moment, as `doCatchUp` does today. Both moments are the same on every page, so the set is too. The host sends them in order of resource id, and the tab hands back the last id it got. A resource written in the span came with the written ones, and is passed over here by one read by key. Today a query whose moved resources pass one page's budget is read whole, `movedBytes > QUERY_PAGE_BYTES`, and that rule goes.
  - **A resource subscribed by id is one more resource in the batch,** on the page its first write falls on.
  - **Everything a batch reads is as of its end moment, grants included** (D26). The call's claims say who asks, and the tree as of the end moment says what they may read. Say a batch ends at `180`, and carol removes alice's `read` on the tasks node at `185`, before the batch's third page is read. That page checks the tree as it stood at `180`, so it brings the tasks. The commit at `185` sends alice's tab a message, and the batch it starts answers the task list denied. So a page's answer never depends on when it is read.
    - **The code that decides it another way goes from `doCatchUp`.** Today each page checks each query's grant against today's tree, through `#readsQuery`. It also sends a resource only where its node sits under the query's node in today's tree as well as at the page's moment, the `today.has(node)` half of `isUnder`. A batch runs the same permission check on the view `#treeAt` builds for the end moment, and tests where a node sits in that view alone. The one-time reads `read` and `query` keep `#readsNode`, which checks today's tree.
  - **A resource subscribed by id is answered denied where the caller cannot read the node it sits at as of the end moment** (D16). The entry names the node in `deniedNodes`, the row goes, and the subscription ends on the Client (D19). Say alice reads `sales` and not `finance`, and her tab holds deal `d2` by id as of `108`. `d2` moves to `finance` at `110` and back to `sales` at `150`. A tab of hers that is online gets a batch that ends at `110`, and `d2` is denied. She gets `d2` back when a component subscribes to it again. A tab that was offline from `108` gets one batch that ends at `180`. It brings `d2`'s net change, and the host reads nothing of `d2` as it stood in `finance`. That tab keeps `d2`. Each tab is right as of its own moment.
  - **A delete and an undelete come as those three forms, and the gap between them never shows.** A resource that ends the batch's span as a tombstone comes as that tombstone. One that began the span in the gap after a tombstone, and ends it as a version, comes whole. One deleted and undeleted inside the span comes as a patch from its version at the tab's moment. These are the Resource Events proposal's `deleted`, `created` and `updated` (the proposal's R19).
  - **The host keeps nothing between pages.** The tab asks for each page after the first with what the last page handed back.
  - **C2. A whole read as of a moment already past is how a first read's later pages work today.** Every page of one read is as of the moment its first page names (`QueryPage.moment`), however many commits land between pages.
- **DI4. A row holds the tab's address and what its subscription covers, and a batch leaves the tab with a row for each subscription it names and no other** (D10, D11, D18). The host reads the tab's rows in one read, by its address. It writes a row for each named subscription that has none, and removes each row the batch does not name. The address is the one string `STAR/acme.crm.tenant1/alice.9f2c41aa`, as today: the host's binding and name, then the tab's own id, which starts with its `sub`. It stays the same across reconnects under the same `sub`. The host takes it from the chain the tab's own host stamped on the call, never from anything the batch says. The Gateway finds the tab's socket from it.
  - **A row holds nothing that decides access.** Today it holds the subscriber's `sub` and admin verdict, which a commit reads to check each subscriber's read. No commit checks one now (DI9), and a batch checks access under its own call's claims (DI8). A query's row keeps the subscriber's `sub` and `profileId`, which the roster of that query shows, and by which a grant's message finds its rows (DI9).
  - **A row the batch does not name is one the tab dropped, so the host removes it** (D18). A batch names every subscription the tab holds (DI2), so no call says unsubscribe. Say alice leaves the deals page. Her tab drops the deals list 2 s later (DI6) and sends a batch that names only the task list and `d1`. The host removes the deals list's row.
  - **A tab that drops its last subscription at a host sends a batch that names none.** The host removes the last of the tab's rows there.
  - **The tab sends a batch at each host on every new connection.** It no longer waits to be told `subscriptionRequired`, which stays for resending transactions. A `connect()` after a `disconnect()` is a new connection too, and the Client keeps its list across the two, which closes row RM206. In the reconnect of § *Objective*'s table, the reaper of the send at `109` has run, so the batch at `112` writes each row again. Where no send failed while the tab was away, the batch finds each row and writes none.
  - **A reaper removes every row of the address its send failed for, and tells that address to sync again where it removed any.** It compares no times. The message is `{ syncAgain: true }`, sent as any message is. A tab that is back gets it and sends a batch at that host, which writes its rows again and brings every commit since its moment. It sends `subscribeQuerySubscribers` again too, for each roster it watches (DI11). A tab that is gone fails that send as well, and the reaper then finds no row and sends nothing. § *The flows* shows the order that needs the message, a reaper that lands after the tab's batch on its new connection.
  - **An install of a new ontology version and a wipe of a `.dev` Star send the same `{ syncAgain: true }`** (D23). Each removes every tab's rows, as today, and today sends each tab an `OntologyStaleError` notice. The tab's batch then finds out which it was. After an install the batch carries the page's old version, so the host refuses the call as stale and the page reloads onto the new build, as it does for any stale answer (DI8). A tab already on the new version is not refused, and its batch writes its rows again. A second host's install never reloads the page, as today. After a wipe the tab's moment is earlier than the host's oldest, so the host answers every held subscription `readWhole`, as `doCatchUp` does today.
  - **Several sends that failed in one outage can each remove the rows and send `syncAgain`.** That is at most one for each commit that touched the tab before the first reaper ran, since a reaped tab is sent nothing.
  - **C3. Row writes grow only with what the tab adds, and with the times a reaper removed its rows,** though every batch names everything the tab holds. A row costs one write and one more for the index by address, and a query's row one more for its own index. A batch that finds its rows writes none, on a new connection too.
- **DI5. The tab applies a batch's whole answer in one step, after its last page lands, and moves its moment to the batch's end moment** (D24). It keeps each page as it lands and changes nothing it holds until then, as `#runCatchUp` does today. So everything the tab holds from a host is as of one moment at all times. Say alice's tab is at `106` with the deals list, a component adds the tasks list, and the host's latest is `112`. The pages bring the deals' changes from `106` to `112`, then the tasks as of `112`. The page shows the deals as of `106` and no tasks until the last page lands, and then both as of `112`.
  - **A subscription the tab adds joins in that step.** Its read is as of the batch's end moment (DI3), which is the moment the step brings the tab to.
  - **A held subscription the host answers `readWhole` is read whole in the pages that follow, and joins the same step.** The host answers so for a query it cannot patch from the tab's moment (DI8). Its read is as of the end moment, as an added subscription's is. The page shows the tab's copy of it as of the tab's moment until the step, as it shows everything else.
  - **A message that lands while a batch runs waits for the batch's last page.** It then starts a batch only if it is past the batch's end moment (DI7).
  - **Writes stay held until the batch's answer is applied, whatever started the batch (D22).** A held write is decided from one moment, as a catch-up's are today. Say alice saves `d1` and the commit lands at `113`. Her tab is sent `{ moment: '113' }` and starts a batch. A second save she makes before that batch's answer is applied is sent once it is.
  - **A batch cut off partway starts again from the tab's moment, and keeps none of its pages.** Say alice's tab reconnects at `108`, and its held changes come in three pages. The socket drops after the second page. The tab is still at `108`, so the batch it sends on the new connection names its subscriptions as held at `108`, and reads the three pages. The two pages hold some resources as of `180`, and the rest are still as of `108`, so the tab keeps neither page (D24, D25). A dropped socket is no failure, as today. A page the host refuses and a timeout while connected each count as one, and `CATCH_UP_FAILURE_LIMIT` of them in a row stop the Client with `OutOfSyncError`, as today.
  - **A batch asked for while another runs at the same host waits for it.** It then goes, with every subscription asked for meanwhile.
- **DI6. Subscriptions asked for in one tick go in one batch.** The Client's `resources.subscribe` and `subscribeQuery` keep their signatures, and each still returns its handle at once. A page whose setup opens three lists sends one batch, and declares nothing (D3).
  - **A page opens a subscription where it reads it, and the Client keeps the list.** The deals page's template reads `store.query` for the open deals, and that read opens the subscription. The Client adds it to the subscriptions it holds at the host, and drops it when the component that read it goes away. A component that mounts later, such as a row shown once the list arrives, adds its own in a later batch.
  - **A route change drops and adds subscriptions, and the menu bar's stay.** Say the menu bar reads the person's task list, and the main part shows the deals page. The person goes to the contacts page. The deals page's components go away, and the store drops their subscriptions `unsubscribeGraceMs` later, 2 s by default. The contacts page's components read their lists in the same tick, so one batch names them as added. It names the task list and the deals page's subscriptions as held, since the wait has not passed. A person who goes back within that wait finds the deals page's subscriptions still held, and nothing is read again. After it, going back reads them whole, as a first visit does.
  - **Grouping decides only which call a new subscription goes in, never how long it lives.** The Client collects what is asked for and sends one batch when the JavaScript that is running finishes, in a microtask. A drop starts a batch the same way once its wait has passed, so the drops of one route change share one too (D21). Vue mounts every component of a route change in one such run, so their reads share a batch. A subscription asked for later, such as one made after an `await`, goes in a later batch.
  - **A subscription lives as long as the component that asked for it.** That is the store's rule for a read in a template. [roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM334, extends it to a subscription made in a component's code, and this build adds nothing to it.
  - **The Client subscribes again from that list, with no code on the page.** A batch on a new connection or after a message (DI4, DI7) names what the list holds.
- **DI7. A message past the tab's moment starts a batch, and the tab's moment stays where it was until that batch's answer is applied.** The message tells the tab only that its host has moved past it.
  - **A message the tab is already past starts nothing.** That is a message at or before the tab's moment, or at or before the end moment of a batch running at that host, once its first page names it. A batch ends at the host's latest moment (DI3), so messages that land during one batch cost at most one more batch (DI5).
  - **A message starts its batch with no random wait.** A wait on every message would delay every change a tab shows. The wait stays for a new connection, since a host that restarts drops every tab at once.
- **DI8. A batch has one result, and the host answers each subscription in it as data** (D6).
  - **A refusal of the call itself refuses the whole batch:** a stale ontology version, as it refuses a `catchUp` today, or a call that names no list of subscriptions.
  - **Nothing about one subscription is the call's error.** A subscription whose node the caller cannot read brings no resources and keeps no row, and its entry names the node in `deniedNodes`. A subscription the host refuses keeps no row, and its entry carries the Error a subscribe would throw. A query the host cannot patch from the tab's moment is read whole, as an added subscription is.
  - **Each handle's `ready` resolves or rejects on its own subscription's entry** (ADR-026). In § *Objective*'s example, a person who cannot read the task list's node sees `readError` on that list, while the deals list and `d1` arrive in the same batch.
  - **A denial ends the subscription on the Client, as today** (D19). Its handle stays rejected, and no later batch names it. Say carol grants alice `read` on the tasks node again at `130`. Alice has no query's row under that node, so the grant finds none of hers. Her tab's query of the tree's nodes brings her the node's change, and her task list stays at `readError`. It comes back when a component subscribes to it again. That is on purpose: a page that was denied needs something to change before it can work, such as the person picking another node in the page's view of the orgTree, or a change to their permission.
- **DI9. A message names the moment of its commit and nothing else** (D2). In § *Objective*'s table, the commit at `108` sends the tab `{ moment: '108' }`. A write to `d1` at `110` sends a tab that holds only `d1` the same, `{ moment: '110' }`.
  - **The host sends the message to every address with a row that covers what the commit touched** (D10). A write to a resource touches the row of each query it entered, left or changed in, and its own row by id, as `#fanOut` finds them today.
  - **A write to a node is a commit like any other, and the host finds its rows by the kind of write, as it does today.**
    - **Every write to a node** touches the node's own row by id and the row of each query of the tree's nodes, which a page's factory opens.
    - **A change to the tree's shape** also touches each query's row at a node above or below it, in the tree before the change and after. An edge added or removed, a delete and an undelete are such changes.
    - **A grant set or removed** also touches the query rows of the grant's `sub` at its node or beneath it, found by the `sub` a query's row keeps. A grant to `anyone` touches every query's row there.
    - **No write to a node finds a resource's row by id,** which holds no node and no `sub`. The next batch of the tab that holds it checks it (D16).
  - **The host sends those rows the moment, where `#recheckGrant` and `#fanOut` send each denial today.** In § *The flows*, carol removes alice's `read` on the tasks node at `110`. Alice's tab is sent `{ moment: '110' }`, and her batch answers her task list with `deniedNodes`.
  - **The writer's tab is sent the message too.** Today `#fanOut` skips it for a resource it subscribes to by id. What the tab sent lacks the defaults the host fills, and a commit's answer carries only its moment, so the tab reads its commit back in a batch (DI2). Its moment then moves as every tab's does, when a page is applied (C1).
  - **The host checks no subscriber's read before it sends.** The batch checks it under the call's claims, as DI8 says, and drops the row of a subscription the caller no longer reads. A person whose grant was removed gets nothing more than moments until then.
  - **C4. A message tells a person shut out of a node nothing they could not learn already.** It names a moment at which something they subscribed to changed, and carries none of it. Their batch then answers them the node in `deniedNodes`, which ADR-008 discloses anyway.
- **DI10. The build measures once what a batch after every commit costs, and gates on nothing** (D20). It is a measurement taken after the build, and no check runs in a deployed app.
  - **A writer's first save waits for nothing new, and a save made during a batch waits for it (D22).** The store shows alice's edit at once, and the commit's answer tells her page it landed. Her next save is held while the batch her own commit started runs, so it is sent up to one round trip later. Another person's tab pays a round trip for every change. Say bob has the deals list open when alice edits `d1` at `113`. Today his message carries the change. Now his tab gets `{ moment: '113' }`, sends a batch, and shows the change when its page lands.
  - **A one-off driver in `experiments/` holds 50 tabs on one list and commits to it once a second, against the deployed test target.** It runs on the commit before the build and on the build's last commit. Its `RESULTS.md` reports the time from a commit to its change showing in another tab, as a median and a 95th percentile. It also reports the batches the host answers each second and the rows each one reads. One tab then saves the same resource twice in a row, and the report gives the time from the second save to its commit's answer, which D22's hold adds to. It is no `/live` scenario, since it gates on nothing and every sweep would pay for it.
  - **An app that meets the host's ceiling is designed around it.** ADR-018 measures one Durable Object at about 1000 requests a second at best, and 50 batches a second is far below it. A tab whose batches keep failing already stops with `OutOfSyncError`, which says what went wrong.
- **DI11. A roster stays a call of its own, `subscribeQuerySubscribers`, which no batch names** (D15, D21). A batch leaves a roster's row alone.
  - **Each send answers with the whole roster, and so does each message about one.** A roster keeps no history for a tab to catch up from.
  - **The tab sends it again for each roster it watches on every new connection, as today, and after `syncAgain`.** A reaper removes a roster's row with the rest, and that send writes it back.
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
- **`mesh.md` § *Nebula reaches its resources the way an app does*.** A batch is a Client operation that an app's page makes too, and that section's list of operations changes with it.
- **`mesh.md` § *A broadcast target's `bindingName` comes from a source the client cannot write*.** A row's address still comes from the host-stamped chain (DI4).
- **`live.md`.** `/live` is the default tier. This changes what a Client hears back, so its close-out ends with a deployed pass of its own scenarios.

## Beyond this task

- ⚠️ **Design consideration: RM222's set declared per route becomes one batch per navigation.** A declared set is one more source of subscriptions, and a batch takes them with no new call. D3 leaves it to RM222, built on this batch.
- ⚠️ **Design consideration: one browser could hold one set of rows for all its tabs** (Larry, 2026-12-12). A shared worker would hold the subscriptions and write what a batch brings to RM221's cache, and each tab would update from the cache's change events. The host would then send one message for a browser, where it sends one for each tab today. Nothing here rules it out: a row belongs to an address, and the shared worker would be the one address.
- ⚠️ **Design consideration: an HTTP client has no socket that closes when a send fails.** It needs some way to notice a lost message, such as each message naming the moment of the one before it. Each message keeps its `moment`, so a chain for that transport can be added without changing a tab on a socket.
- ⚠️ **Design consideration: a list painted from RM221's cache is held at the cache's moment, not the tab's.** With one moment on the wire, the batch names that list's subscription as added, so the host reads it whole. If that cost shows, such a subscription could carry its own moment. That is the one case where a moment per subscription pays.

## Open questions

Every question raised so far is answered in § *Decisions*.

## Findings still open

These findings are carried into the phases.

- **F7. `removeAddress`'s JSDoc and `onPushResult`'s comments describe the comparison of times,** which D11 removes. So do `mesh.md`'s `onPushResult(sentAt, …)` example and the JSDoc of `ClientGateway.#subscriptionLost`. The phases name each.
- **F8. `/live` scenarios wait on the `catch-up answered` log line,** which goes with `catchUp`. `grep -rln 'catch-up answered' apps/nebula/harness/scenarios` lists them, `resubscribe-when-lost` among them. Each waits on the batch's own line instead, with `loggedAfter`, as row RM325 asks.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | One thing a tab subscribes to at a host is a subscription (Larry, 2026-12-09). | `member`, the word `a-tab-is-caught-up-to-one-moment.md` uses for one entry of a catch-up request: a reader had to translate it, and it reads as a person's membership of a scope. |
| D2 | A message names the moment of its commit and nothing else. A tab learns every change from a batch, a resource it subscribes to by id included (Larry, 2026-12-10). It follows Resource Events, [modelcontextprotocol/ext-events#19](https://github.com/modelcontextprotocol/ext-events/pull/19). It reverses D4 of [nebula-query-upgrade.md](archive/nebula-query-upgrade.md), that a push carries the patch. | A message that carries the change, as built: a tab learns of a change from the message or from a catch-up, and the catch-up runs only for a large commit or a bug. The commit also checks every subscriber's read and builds every patch. Naming each changed resource with its new version, as #19's event does: a tab holds the new version of nothing another tab wrote. The writer's own copy lacks the defaults the host fills (D21 of `a-tab-is-caught-up-to-one-moment.md`). So every tab would send its batch anyway. |
| D3 | A page subscribes where it reads, and the Client sends what one tick asks for as one batch (was Q3, Larry, 2026-12-10). A declaration of a page's subscriptions, readable before the page renders, stays row RM222 of [roadmap-backlog.md](roadmap-backlog.md), built on this batch. It adds no field to the batch, since it only hands the batch its list sooner. | A callback with a reserved name, such as `onPageSubscribe`, that the Client calls when the page opens and whenever the tab must subscribe again: the Client already subscribes again from the list it holds. A callback run again could name a different set from the one the page shows. Its handling of a refusal would be a second place beside `readError` (ADR-026). Building RM222's declaration here: it helps only where a page's whole route, from its layout down, is named before anything renders. A generated app has no router, so where a page declares needs a design of its own. |
| D4 | The tab keeps one moment for each host and sends it with every batch, and no subscription carries a moment or version of its own (was Q1, Larry, 2026-12-10). The host keeps no moment for the tab. `QueryMoments`, each query's `previousMoment` and the write each commit makes for them go. It reverses D3 of `a-tab-is-caught-up-to-one-moment.md`. | Each subscription keeps its own moment, as built: under D2 a message carries no change for a gap to corrupt, so the chain of moments guards nothing. It would also keep a `QueryMoments` write for each touched query on every commit. The host works out a chain for each tab from what it stores: it costs an index write on every subscribe and a read on every commit, to find a gap that no longer matters. |
| D5 | A page of a batch's answer carries each resource it brings once: changed, with a patch from its version at the tab's moment or whole, or deleted, as its tombstone (was Q2, Larry, 2026-12-10, and D25 for the patch's base). Each subscription's entry names only the resources that entered or left it, or what DI8 answers for it. A resource subscribed by id is one more resource on the page. It is the shape of a catch-up's `changes` in the Resource Events proposal (the proposal's R13 and R19). | One patch for each subscription, as built: under D4 every subscription starts from the tab's one moment, so two subscriptions' patches for one resource are the same patch. Under D2 every commit starts a batch, so a resource in a list and open in a form would travel twice on every commit. The changes in timeline order: the tab applies a whole batch in one step, so a resource's net change over the batch is all it needs. |
| D6 | A batch has one result (Larry, 2026-12-10). A refusal of the call itself refuses the whole batch, as SEP-3415's one error response does: a stale ontology version, or a call that names no list of subscriptions. Anything about one subscription is data in its entry, never the call's error: its node in `deniedNodes`, or the Error a subscribe would throw for it. Q10 of `../resource-webhooks-on-events/tasks/events-carry-only-the-moment.md` offers this to the Resource Events proposal. | Any refusal fails the whole batch, as a set in the proposal fails today: ADR-008 shows every node while it gates each node's data, so a page often shows one the person cannot read. One such list, or one scan refused as its type grows, would blank the page, and a revoke at one node would end every subscription the tab holds at that host. The Client cannot put such subscriptions in batches of their own, since it cannot know ahead which will be refused. One call for each subscription, as SEP-3415 has one subscription per request: it undoes Goal 3. |
| D7 | Every batch names every subscription the tab holds at its host, each as added or held (Larry, 2026-12-10, from Stage 1's review). A batch for an added subscription then also brings what the tab holds to the batch's end moment. | A tab that is current names only what it adds, as drafted: a commit in flight when a component mounts moves the tab's moment past a change its held lists never get, and the message that follows starts nothing. A batch from a current tab read as of the tab's moment, which then stays put: a commit that touched only the added subscription sends the tab no message, since its row did not exist yet, so that list stays behind for good. A second batch when the end moment passes the tab's: every add would cost two calls, where one batch brings the added list and the held ones to the same moment. |
| D10 | A row holds nothing that decides access, and a commit sends only its moment, a grant's removal included (Larry, 2026-12-10, from Stage 1's review). A batch checks each subscription's access under its own call's claims, and drops the row of one the caller no longer reads. `#recheckGrant`'s denials, `#fanOut`'s read check and the row's admin verdict go. A query's row keeps `sub` for its roster and for finding a grant's rows, and no access check reads it. | The row keeps the claims and a batch writes it where they differ, as built: every batch would compare them, and a commit that sends no change has no read to check. Close the tab's socket when a grant is removed or lowered, so it reconnects and subscribes again (Larry's first thought): the batch that the node's message starts already checks every subscription, with no reconnect. A grant's removal sends each denial at once, as `#recheckGrant` does: it is a second path for a message, which D2 removed. |
| D11 | A reaper removes every row of the address its send failed for, and tells that address to sync again where it removed any. The tab sends a batch at each host on every new connection, and a batch writes a row only where the host holds none (Larry, 2026-12-12). | Times, as built: `removeAddress` drops rows no newer than the failed send, so a catch-up that lands first and writes no row loses them all, and nothing tells the tab (B4). A connection id stamped on each row, with a reaper that removes only rows stamped with the id its send was for, as first decided here on 2026-12-10: every reconnect writes each row again though nothing was lost, each row gains a column, and `lmz.broadcast` needs a handler for each target. A flag on the batch that makes the host write every row with a new time: the host would need to know why each batch was sent. The reaper closes the tab's socket, since every new connection sends a batch (raised by Larry, 2026-12-15): a second host cannot close a socket the tab's own host holds without a new call for it. A new connection also sends a batch at every host and waits out `SHARED_CAUSE_SPREAD_MS`, where `syncAgain` starts one batch at one host at once. An install would close every tab's socket on a Star together. |
| D13 | The call a tab sends its host is named `sync`, and a page's methods keep the name subscribe (Larry, 2026-12-12). A page subscribes once to a list. Its tab then sends a `sync` when it adds one and after every commit, and most of those change no subscription. The Resource Events proposal names its one method `resources/collection/sync` for the same reason. It narrows Larry's direction of 2026-12-09, that subscribe is the root term, to the page's side. | `subscribe` for the call too, as drafted: the call goes out after every commit, where a reader expects a subscribe to happen once. Asking the proposal to rename its method `subscribe`: it fits that method no better. |
| D15 | A roster stays outside `sync`. The tab sends `subscribeQuerySubscribers` again for each roster it watches on every new connection, as built, and after `syncAgain` (Larry, 2026-12-12). A reaper removes roster rows with the rest, so a tab that sent it again only after `syncAgain` would lose its presence list on the usual reconnect, with nothing to report it. A roster's message carries the whole roster, where a commit's carries only its moment (DI11). | Name a roster in every batch as one more kind of subscription: a batch goes out after every commit and a roster has no moment, so the host would send the whole roster each time, or need a second rule for when to answer it. |
| D16 | The host answers a resource subscribed by id denied where the caller cannot read the node it sits at as of the batch's end moment, and the subscription ends as D19 says (Larry, 2026-12-13, moved from each page's end to the batch's by D25). | As of each page's end, on any page, as decided on 2026-12-13: a page then carried a resource as it stood at the page's end. Under D25 a batch carries it only as it stands at the end moment, so no page reads `d2` in `finance`. Where a tab's pages fell also decided whether it kept `d2`. No check: the batch would carry a version that no other call lets the caller read. The row stays after a denial, as first decided: a kept row sends its owner a moment for every write they cannot read. The tab also checks each subscription against its own copy of the tree: the host's check is the control, and the commit that moves a resource or changes a grant already sends the tab a message, whose batch brings the host's answer. |
| D17 | The tab makes no copy of its own commit to stand in for the host's, and the host sends the writer's tab the commit's message with no exception (Larry, 2026-12-13). The batch that follows brings the commit as any change. `#holdOwnCommit`, `#ownCommits` and the rule that named such a resource whole go. The store still shows the page's edit at once, as today (DI2). What goes is the Client's own copy of the host's version. | Name the resource's subscription `whole: true`, as drafted: a deal in the deals list would read the whole list again. Keep the copy and read the resource once in the next batch: it keeps code the writer's message makes unneeded, and sends the resource whole after every commit of the tab's own. Skip the writer and have its tab send a batch when its write's answer lands: it saves one send for each commit and no latency, costs a batch after a write that touched nothing the tab subscribes to, and keeps an exception for the writer at the host. Fill the defaults in the Client, so its copy equals the host's: a new capability this design does not need, kept as `tasks/roadmap-backlog.md`, row RM335. |
| D18 | A batch removes each row of the tab's that it does not name, and the unsubscribe calls go (Larry, 2026-12-13). Every batch already names every subscription the tab holds (D7), so the list itself says what was dropped. The table gains an index by address, which the batch and the reaper both read. | The unsubscribe calls, as built: a lost call leaves a row for good, and every commit that touches it sends the tab a message that starts a batch for nothing. A list of subscriptions to drop in the batch: it says again what the full list already says. |
| D19 | A subscription the host denied ends on the Client, as built, and the page gets it back by subscribing again (Larry, 2026-12-13, was F4). A denied page needs something to change before it works, such as the node its picker names or the person's permission. | The tab names it as added in every later batch: one access check for each batch while the page is open, and a handle whose `ready` rejected would have to come alive later, which ADR-026 does not describe. The host keeps its row, so a grant's return sends a message: until then every commit to the list sends the person a moment and starts a batch that brings nothing. |
| D20 | The cost of a batch after every commit is measured once, after the build, and reported. Nothing gates on it and no check runs in a deployed app (Larry, 2026-12-13, was F1). Nobody yet knows what we would do past a limit, and an app that meets one is designed around it. | A gate on the added time for another tab to show a change, or for a writer's second save to be sent (D22): a miss has no agreed response. A runtime check that reports a host near its ceiling: a tab that falls behind already stops with `OutOfSyncError`. |
| D21 | The tab sends a batch when it drops a subscription, as it does when it adds one, and a batch that adds a person to a query's subscribers or removes one sends that query's roster (Larry, 2026-12-14, from Stage 1's review). A roster's message keeps carrying the whole roster, since a roster keeps no history. | A drop waits for the tab's next batch, as D18 was first written: a person who left a quiet chat would stay in its roster until some commit touched their tab, and a row would outlive its component, which row RM334 of roadmap-pre-alpha.md checks against. |
| D22 | A tab's writes at a host are held while any batch to that host runs, a batch started by a message included (Larry, 2026-12-14, from Stage 1's review). A held write is decided from the moment the batch ends at. A save made while a batch runs is therefore sent up to one round trip later, and the store shows the edit at once either way. | Hold writes only for a batch on a new connection or after `{ syncAgain: true }`: a save would go out during a message's batch, a page of that batch could then hold a version older than the one the tab just committed, and the tab would need a rule for which copy wins, which D17 removed. |
| D23 | After an install of a new ontology version or a wipe, the host sends each tab whose rows it removed the reaper's `{ syncAgain: true }`, and the `OntologyStaleError` notice goes (2026-12-14, from Stage 1's review, settled in the edit and not yet read by Larry). The tab's batch is refused as stale after an install, which reloads the page, and reads every subscription whole after a wipe. | The notice, as built: a second message that tells a tab its rows are gone, with its own handler on the Client. The version it names reaches the tab anyway, in the refusal of its next batch. |
| D24 | The tab applies a batch's whole answer in one step after its last page lands, as built, and its moment moves only then (Larry, 2026-12-14). A batch cut off partway starts again from the tab's moment. A dropped socket is no failure, so the restart is the batch alone and never a page load. Everything the tab holds from a host is then as of one moment at all times, with no exception. | Each page applied as it lands, with the tab's moment moved to the page's end, as decided on 2026-12-11 (was D8): it buys a resume from the last page after a cut-off, and costs an exception, since a held list the host answers `readWhole` sat at its old moment beside the rest (was D14). Larry can live with the batch starting again. Each page applied as it lands with no promise between pages: the page would show a deals list at `112` beside a total from a deal still at `106`, and a restart partway would have to be shown harmless for a query's entered and left lists. A stored copy of what the tab holds must be as of one moment, and under one step it always is. |
| D25 | A batch brings each changed resource once, as its net change from the tab's moment to the batch's end moment, and a page ends wherever its budget falls (Larry, 2026-12-15). D24 makes it safe. The tab applies nothing until the last page, so a page's end means nothing. Everything the tab holds is as of its moment, so the host patches from there. No moment is special, so the rule for a large one goes (was D9). The host checks each read as of the end moment (D16). The budget counts the bytes a page carries and rises from 2 MB. | Pages that each end at a moment and carry the net change of their own span, as built, as the Resource Events proposal's R14 has it, and as D9 kept it on 2026-12-12: a resource changed in several spans comes on each. The budget counts stored versions, which can be ten times a patch's bytes. A moment past the budget needs a rule of its own. Where a tab's pages fall decides whether a resource that moved out and back is denied. It buys a client that applies each page as it lands, which D24 gave up. No budget below the socket's limit, so a batch is one page up to about 30 MB: a page's call times out at 30 s, which 30 MB passes on a link under 8 Mbit/s, and the host answers no other call while it builds a page. No end moment, with each page as of the host's latest when it is read: the pages would be as of different moments, and a loop would have to level them. |
| D26 | Everything a batch reads is as of its end moment, grants included: values, where a resource sits in the tree, and who may read a node (Larry, 2026-12-15, from Stage 1's review). The call's claims say who asks. A grant removed after the end moment is honored by the next batch, which that commit's message starts. `doCatchUp`'s checks against today's tree go. | Each page checks the grant as it stands when the page is read, as built: a list can be denied on a third page after two pages brought it, the host reads a third tree, and a page's answer depends on when it is read. It honors a removal one batch sooner, which nothing needs. The first page's verdict rides in what the tab hands back: the tab could forge it, so the host would have to sign it, for the same result. |
| D27 | Resources that entered or left a query because a node moved fill pages after the written ones, in order of resource id (Larry, 2026-12-15, from Stage 1's review). The tab's moment and the end moment are fixed for the batch, so every page finds the same set. | The query is read whole once they pass a page's budget, as built: the rule existed because one page had to hold a query's whole patch, which D25 ended. A node's move would make every tab read its lists whole, where the ids that entered would do. |
