# A tab holds everything from a host as of one moment, and a stale write catches it up

**Status:** Built 2026-12-08 and 2026-12-09, and archived 2026-12-09. The reaper race that Phase 4's build notes raise goes to the follow-up that replaces `catchUp` with one batch `subscribe` (Larry, 2026-12-09), not to the backlog row those notes recommend. Pass 1 was drafted 2026-12-07 for Larry's read, from his ask of the same day while answering Q11 of [the-store-answers-in-values.md](../the-store-answers-in-values.md). It is built before that file, whose form and refused-write phases rest on it (Larry, 2026-12-07). On 2026-12-07 he answered every open question, and § *Decisions* has the answers. His pen round of 2026-12-08 is in, with D7 from it. Stage 1 of `/review-task` ran on 2026-12-08. Its plain fixes are in, and Larry answered what it raised the same day, as D8 to D15. Pass 2 was written on 2026-12-08: § *Phases*, § *Non-goals*, and the rest of § *Relationships*. Stage 2 of `/review-task` ran the same day, and its plain fixes are in. Larry answered what the two raised as D16 to D18.

**Gate:** deploy, before the first invite, all of it (D15). It builds ahead of [the-store-answers-in-values.md](../the-store-answers-in-values.md).

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q2 is the second question asked, wherever it sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code.
- `Q` is an open question, and `D` a decision.

A **tab** is one `NebulaClient`, as the code says. A **host** is the mesh node a tab subscribes at, such as a Star, and it has one timeline. The **tab's moment** is the moment everything it holds from one host is as of, such as `2026-12-07T15:04:50.588Z`. The MCP proposal calls it the moment a client is "caught up to".

A moment is always a full ISO string (ADR-011). The examples write only its milliseconds, so `105` stands for `2026-12-07T15:04:50.105Z`.

## Objective

**A tab holds every resource and every query result from one host as of one moment. A catch-up moves all of them to a later moment in one step, and a write the server refuses as stale starts one.**

The MCP Resource Events proposal is planned to work the same way, and this design stays one it could adopt (Goal 4).

An example, with moments in the short form of § *Conventions*. A tab shows a form on deal `d1`, which it subscribes to by id, beside a list of open deals that holds `d1` and `d2`. Everything is as of `105`. Someone else closes both deals in one transaction, at `108`. The tab then saves the form.

| | `d1` in the form | The list of open deals | The tab's moment |
|---|---|---|---|
| Before the save | open, as of `105` | `d1`, `d2` | `105` |
| Today, after the refusal | closed, as of `108` | `d1`, `d2`, as of `105` | none |
| After this task | closed, as of `108` | empty, as of `108` | `108` |

Today's middle row is rarer than it looks. The host sends the message for `108` while it commits that transaction, before it decides the tab's save. So the tab usually applies the push first, and the list is at `108` when the refusal lands. The row appears when the push has not been applied by then:

- **The tab is putting off applying messages,** for a first read, a catch-up, or the random wait after a cause every tab shares.
- **The push was lost.** The reconnect then catches the list up, after its own random wait.

## Context

Each host runs on one timeline. Each transaction commits at one moment, later than the host's latest (ADR-005), and one message carries everything that commit changes for a tab. The tab applies a message as one step, so two lists never disagree about what one message changed.

The MCP Resource Events proposal is moving the same way, in a revision that is planned and not yet built: `../resource-webhooks-on-events/tasks/events-carry-the-change.md`. Its model has these parts:

- **A client names several collections as one set, and the set is one subscription** (the proposal's D4). For us a tab's set is everything it subscribes to for a given host. A host has one timeline and no two hosts share one, so a tab never has to split its set.
- **One moment's change reaches the set as one event,** which the client applies whole or not at all (the proposal's DI9). Our message for each commit is that event.
- **One sync catches up the whole set** (the proposal's DI10). The request names each member with the moment the client holds it at, and the result ends them all at one moment. A client that thinks it is behind, for any reason, runs this sync. It never catches up one member alone.
- **A set's event names one `previousMoment`,** the set's (the proposal's DI9). We keep one for each query instead (D3), and § *Relationships* lists that difference. The proposal's § *Beyond this task* lets a server keep one last-sent moment for a uri-specification whose every subscriber is sent every event, and says Lumenize does.

An HTTP MCP interface over the whole Resources surface is coming, and it will catch a client up this way. So the tab should work the way that interface will.

A few things in the tab and on the server stand in the way:

- **B1. A conflict's snapshot goes into the store on its own.** `conflict-outcome.ts` calls `applyServer` with the snapshot the refusal carries, for each conflicted resource. No step is involved, so nothing else the tab holds moves with it.
- **B2. A resource subscribed by id has no moment.** Its subscribe's answer is applied when it arrives, through `applyResourceUpdate`, outside any step. A query's first read waits and joins with the messages put off meanwhile, so no list joins at a moment another has not reached. A resource by id has no such wait.
- **B3. A catch-up brings forward only the queries known to be behind.** `#catchUp` names each such query with its own moment. Resources subscribed by id are not in it, and neither is a query that has not yet seen its own gap. So a catch-up can leave the tab at more moments than it found it.
- **B4. Each query keeps its own moment, and the tab keeps none.** `QueryEntry.moment` is compared with each push's `previousMoment`, which the server stores for each query in `QueryMoments`. `handlePush` logs a message's moment and keeps nothing of it. So the tab cannot say what moment it is at.
- **B5. A resource subscribed by id cannot show the tab a gap.** A query's push names the moment before it, so the tab sees a gap itself. A resource's entry in a message names nothing. The tab learns of a lost push only from its host. A push to a socket that stayed down past the Gateway's grace period fails, the host drops the tab's rows, and the reconnect is told `subscriptionRequired`. The tab then subscribes again to each resource by id, outside any step (B2).
- **B6. The server's check is equality.** A put names its resource's version as `ifValidFromMatches`, and Step 9 of `Snapshots.transaction` refuses it unless that is still the resource's `validFrom`. So one moment cannot serve for several resources. A form saves deal `d1` and its contact `c1`. `d1` changed at `108`, and `c1` was last written at `100`. A second Save naming `108` for both is refused on `c1`, since `108` is not `c1`'s version.

The sections that follow say what the change must achieve, what exists and what becomes of it, the contract the phases will be written to, and the decisions made.

## Goals

1. **A page never shows the server's data from one host at two moments.** Today a refused write does that (B1), and so does a subscribe by id that answers while a list waits (B2).
2. **A write refused as stale tells the tab it is behind, and nothing is decided until the tab has caught up.** Today the refusal brings the conflicted resources alone. A handler that merges, or a person who saves again, decides against a store that is part old.
3. **A tab can say what moment it is at.** A form's second Save names the refusal's `latestMoment` (DI7). That is honest only if the tab has been brought to that moment.
4. **The MCP proposal could adopt this design, and the tab catches up the way an HTTP client will.** Neither side is the authority. Where the two differ, § *Relationships* says so, and either may change. The catch-up's request names nothing only a browser tab knows, since the HTTP MCP edge will call the same catch-up.
5. **A commit costs no more storage writes than today.** Writes dominate a Durable Object's bill, and a message can go to many tabs. D3 keeps it.

## Relationships

- **Gates:** [the-store-answers-in-values.md](../the-store-answers-in-values.md). Its DI11 lists a toast with `reload: true` for the Error DI10's stop carries. Its form's second Save names `latestMoment` (its D21). Its refused write adds a toast in the `end…` functions of `conflict-outcome.ts`, where a write that did not commit ends, and DI3 changes when a conflict reaches them. Once this file is built, that file owes these:
  - its toast for the stop reads `store.lmz.connection.stoppedWith` (D16), which Phase 6 sets for every stop, and tests it for `OutOfSyncError` (D17);
  - its second Save reads `latestMoment` from `TransactionRefusedError`. Phase 1 puts it there for a host's refusal, and a transaction the tab decides unsent carries the tab's moment (D18);
  - its edits to the `end…` functions start from Phase 2's conflict path, which runs after the catch-up and takes the server's copy from `#held`.
- **Kept in step with:** `../resource-webhooks-on-events/tasks/events-carry-the-change.md`. The proposal's Goal 6, D4, DI9 and DI10 are a set of collections that move together, which is what a tab holds from one host. The two differ in a few places:
  - **A message names a `previousMoment` for each query, and the proposal's set has one** (D3). The proposal could let an event name one for each member of a set, or we could store one for each tab. This is owed to that file as a question.
  - **The proposal leaves writes to the Filesystems strawman,** whose `ifMatch` is equality on a revision. A revision is a moment that passes DI7's check, so an edge maps one to the other.
  - **A refused write as a reason to sync is ours.** The proposal's client syncs on a gap. It could add this one, since the strawman's refusal says the client is behind.
  - **A tab's set changes while it lives, and the proposal's does not.** A tab's set grows as its page subscribes, member by member (DI4). The proposal's set is fixed for its subscription's life, so a client that changes its list subscribes anew (the proposal's D4).
- **Touches:** rows of `tasks/roadmap-backlog.md`:
  - **RM70.** Its sub-bullet on the Resource Events revision says that row is where Lumenize's queries stay in step with the revision. For a tab, this file now does that, so once this file is built, the sub-bullet points here.
  - **RM231.** This file takes in the row's last open point, that a query and a resource by id part on a reconnect (D13). `doCatchUp` on the host, and `#catchUp` with `#planCatchUp` on the tab, are the one path for both kinds: DI2, DI4 and the reconnect bullet in § *Current state*. The row is deleted when this file is built.
  - **RM221.** Its accepted mismatch, a cached page older than the live tab for one round trip, stays accepted, as an exception DI5 names (D12). The row owes a line that says so.
  - **RM222.** Its *Why* says a route's set is what the proposal makes one subscription. Here a tab's set is everything it subscribes to at a host, so that reason goes (D13). The row stays for its other reason: queries opened one at a time each put the tab's messages off once, and a declared set does so once for each navigation. The row owes that rewrite.
- **In `tasks/roadmap-pre-alpha.md`:** this file is row RM320, ahead of RM317 and gated `deploy`, added 2026-12-08. RM221's line was added the same day. Phase 7 makes the edits to RM70, RM222 and RM231, which wait for the build.
- **Renames the field in two other task files,** `tasks/roadmap-pre-alpha-fast-follow.md` and `tasks/on-hold/wire-merge-patch-sync.md`, in Phase 1, since Phase 1's grep covers them.
- **Extends Mesh** (Phase 6, Claude):
  - `MeshClient` gains a protected stop that takes an Error, which `NebulaClient` calls when DI10's catch-ups keep failing. It tears down as `disconnect()` does, then calls the private `#stopWith`. Today only a session's end and a host's deletion stop a Client, and each reaches `#stopWith` with its socket already gone.
  - `MeshClientConfig` gains `onStopped(error)`, called for every stop. Today a factory hears a stop only through `onLoginRequired` or `onHostDeleted`.
- **Un-skips:** the skipped test in `apps/nebula/test/chromium/conflict-modal-browser.test.ts`. Its banner says it owes one run of the chromium lane, and it drives the conflict path DI3 changes. Phase 2 rewrites it to the new refusal and runs it.
- **Supersedes:** the `#firstRead` fallback in `#catchUp` (DI10), the subscribe sent again for each resource by id on a reported loss (D13), and the snapshot and tombstone a stale refusal carries (D4).
- **Amends:** ADR-005, which is Proposed.
  - § *A stale write fails* is reworded to DI7, with its bound on a moment later than the host's latest. § *A retry changes nothing* says a landed write moved its resource past the moment it named. Both in Phase 1.
  - § *A retry of a write that landed is told it succeeded* looks for the snapshot that followed the one current at the moment named. Today it looks for the one that followed the version an op names. Phase 1.
  - § *What the client does with each answer* gains that a handler runs after the catch-up a stale refusal starts, and that a write the tab already knows is stale goes down the conflict path unsent (DI8). Phase 5.
- **Owed in `.claude/rules/workflow.md`:** its ADR-005 line says a write names "the `validFrom` it was working from". After Phase 1 it should name the moment a write was working from, `ifUnchangedSince`, and say the write fails as a conflict when its resource changed after that moment. Rules files are Larry's, and he approved this edit for Phase 1 on 2026-12-08. Phase 1 has the wording.
- **Amends:** the docs the Studio model reads each turn, which `gen-platform.mjs` copies from `website/docs/nebula/` (D14). Each edit lands in the last phase that changes what it describes, and the phase regenerates `apps/nebula/src/platform-embed.ts`:
  - `api-reference.md` § *Explicit version override* teaches the equality check, with an example that keeps a conflict's `server.meta.validFrom` for a later write. It is rewritten to DI7 in Phase 1, with the op type, the paragraph on auto-derive and the `InvalidArgumentError` row above it.
  - `api-reference.md`'s section on `TransactionRefusedError` gains `latestMoment`, in Phase 6. A conflict's fate keeps the server's `snapshot`, which the tab now takes from the catch-up. Only the refusal on the wire loses its copy (D4). Phases 2, 5 and 6 each change what the section says: its opening clause speaks only of a refusal the host made, and its last paragraph says only the end of the session ends a waiting write.
  - `api-reference.md`'s table of the Errors a Client rejects with gains DI10's Error, in Phase 6.
  - `api-reference.md` § *How a call fails*, the bullet "A write made offline waits", and `resources.md` § *Awaiting `transaction()` at the call-site*, its sentence on when a write made offline lands in the `catch`. Each says only the end of the session ends the wait. Phase 6 makes that false, so each is rewritten there.
  - `resources.md`'s `human-in-the-loop` example passes a version it kept from the refusal. It reads the server's copy from the store, after the catch-up, in Phase 2. Its paragraph on `meta.validFrom` names the new field in Phase 1.
  - `coding-your-ui.md` has one comment naming the old field. The-store-answers-in-values rewrites that page's conflict teaching (its DI16), and this file changes only the comment, in Phase 1.

## Current state

Built already:

- **One message for each commit, applied as one step** (`#sendMessages` in `resources.ts`, `#drain` and `#applyStep` in `client-resources.ts`). **Carried unchanged.**
- **The catch-up** (`doCatchUp`, `#catchUp`, `#planCatchUp`, `CatchUpPage`). One request names several queries, each page ends at the end of a moment, and the tab puts off applying every message until the last page. **Adapted:** it names everything the tab holds, resources by id included (DI2), and its pages are applied together (DI6).
- **A query's first read** (`#firstRead`, `#planJoin`), which joins in a step as B2 says. **Carried unchanged,** and a subscribe by id joins the same way (DI4).
- **Each query's moment and its `previousMoment` check** (`QueryEntry.moment`, `QueryMoments`, `#planMessage`). **Carried unchanged** (D3). The moment is also what a catch-up names for that query.
- **The conflict path** (`resultOfOp` in `client-resources.ts`, and `endUseServer` and its siblings in `conflict-outcome.ts`). A refusal carries each conflicted resource's snapshot, and the engine applies it and hands it to a handler. **Adapted:** the refusal carries no snapshot, the catch-up brings it, and a handler runs after it (DI3).
- **Holding a push while a write is pending** (`notifyFanout`). A push for a resource with an unsent or unanswered edit waits for that write's answer. **Carried unchanged.** It holds a push until its resource has no write pending, and keeps no copy the conflict path could read. So the tab also keeps the server's copy of each resource it subscribes to by id, as it does for a query's resources, and the conflict path takes that copy in place of the refusal's snapshot (DI3).
- **The version check** (`OperationDescriptor`, and the conflict check, the pre-check, `#recognize` and `#successorOf` in `snapshots.ts`). A put, move or delete names its resource's version as `ifValidFromMatches`, and the server refuses it unless that is still the current one. **Adapted** to DI7.
- **The reconnect paths** (`#afterReconnect`, `#restoreSubscriptions`). A tab the host dropped subscribes to everything again. **Adapted:** it catches up everything the tab holds in one request, each member from its own moment (DI2).

Missing:

1. The tab's moment, kept for each host the tab subscribes at.
2. A catch-up that covers everything the tab holds from that host.
3. A refused write that starts a catch-up and waits for it.
4. A subscribe by id that joins in a step.
5. A write that names a moment, and a refusal that carries the host's latest.

## Design intent

- **DI1. A tab keeps one moment for each host, and everything it holds from that host is as of it.** The few things DI5 lists are the exceptions. The tab already keeps one `MeshNodeResources` for each host it subscribes at, and the moment lives there. Each step moves it: a message to its commit's moment, a catch-up to its last page's moment or to that of a whole read it made (DI10), whichever is later, a first read's join to the later of the two. `store.lmz` does not show it to a page.
  - **C1.** A commit that sends a tab no message changed nothing that tab holds, other than the writer's own write (DI5). So a tab at `105` that is sent nothing for `106` and `107` is also as of `107`. Checked 2026-12-08:
    - `#fanOut` in `resources.ts` sends each tab an entry for every live query of its that the commit touched, and every resource by id the commit wrote. It skips the writer's own tab only for a resource by id, since that tab holds what it wrote.
    - A grant change is a commit too. `OrgTree.#commit` writes the node's next snapshot, and `#fanOut` sends it. `#recheckGrant` then sends its denials at `latestMoment()`, which is that commit's moment.
    - A grant that lets someone in sends nothing. It changes nothing a tab holds until the tab subscribes again.
- **DI2. A catch-up names everything the tab holds from the host, and ends it all at one moment** (D3). The request names each query with the moment the tab holds it at, and each resource by id with its `validFrom`. A resource whose subscribe found nothing has no version, so it is named without one and answered with nothing until it exists. Each resource that changed comes as a merge patch from the version the tab holds, or whole when no patch applies. That is the same for a resource a query holds and one the tab subscribes to by id. A query's entry also names each resource that left it.
  - **Each member names its own moment because the tab's moment can be wrong for one.** Say the push that moved a query at `105` never arrived, and a message for another query moved the tab to `107`. A catch-up from `107` would skip the change at `105`. Named from `100`, where the tab holds that query, it brings it.
- **DI9. Each of these starts a catch-up of the whole tab for that host, and no path catches up one query or one resource alone:**
  - **A push whose `previousMoment` is later than its query's moment.** A push before it was lost or is late.
  - **A message whose queries carry moments alone.** The host sends a message past `PUSH_BYTES`, 256 KiB, that way.
  - **A reconnect the host reports as a loss.** It answers `subscriptionRequired` after a push to the tab failed past the Gateway's grace period.
  - **A write refused as stale** (DI3).
  - **A message that starts one is applied in no part** (D11). The tab sets the whole message aside, its other queries and its resources by id included. The catch-up brings what it carried for each member it names. The catch-up does not name a list still in its first read, or a subscribe by id not yet answered. After the catch-up the tab applies that member's part of the message, where it is later than what the member's own answer brought. Today `#applyStep` applies the rest of such a message at once, so the page shows two moments until the catch-up ends.
  - **The random wait stays.** A message with moments alone and a reported loss can reach every tab of a host at once. So each tab waits at random up to `SHARED_CAUSE_SPREAD_MS` first, as today, and its host is not asked by every tab together.
- **DI3. A write refused as stale waits for that catch-up, and goes down the conflict path only after it** (D4). The refusal names each resource that changed and carries `latestMoment`. It carries no snapshot and no tombstone, and a resource deleted since the tab read it counts as changed. The tab catches up until its moment is `latestMoment` or later, unless it is there already (D8). The write then goes down the conflict path, against what the tab now holds. A handler takes the server's value, or merges and sends again, or `transaction()` rejects to its caller. A form with Save is such a caller: it tells the person, who saves again or cancels (DI16 of the-store-answers-in-values).
  - **Example, from § *Objective*.** The tab saves the form on `d1`, last written at `100`, beside the list of open deals at `105`. The refusal names `d1` and carries `latestMoment` `108`. The catch-up names the list from `105` and `d1` from `100`. Its one page ends at `108`: `d1` and `d2` leave the list, and `d1` comes as a patch to closed. The write then goes down the conflict path against `d1` at `108`.
  - **The catch-up also names each refused resource the tab does not subscribe to,** and the host answers it whole, since the tab kept no copy to patch. A transaction can write a resource the tab read once, and the handler needs its current snapshot too. The catch-up reads such a resource once and leaves no subscription row for it. That differs from a query, for which `doCatchUp` registers a row when the tab holds none.
  - **A write says nothing of the tab's moment, and its answer carries no part of a catch-up** (D7). The tab must already be putting off its messages when a catch-up's pages arrive, and it starts when it asks.
  - **A refusal for permission or validation starts no catch-up.** The tab is not behind in those.
  - **A tab already at `latestMoment` skips the catch-up** (D8). The host sends the message for a commit before it answers a write that commit made stale, so the push has usually been applied when the refusal arrives. The tab skips only when both of these are true: its moment is `latestMoment` or later, and the server's copy it holds of each refused resource is at a later `validFrom` than the write named. The second part catches a member whose push was lost, which the tab's moment alone cannot see (DI2). The tab's own commit of that resource does not count, since it is not what refused the write. A refused resource the tab read once has no copy to test, so it always gets a catch-up. This is what reads the tab's moment.
- **DI4. A subscribe by id joins in a step, as a first read does.** Its answer names the moment it was read at. It waits while a read or a catch-up is under way, and joins with the messages put off meanwhile.
- **DI5. A few things the tab holds are not at its moment, each as today:**
  - **Its own committed write.** A write that commits at `109` shows at once, while the tab is at `108`. The message for `109` then moves the rest. The MCP proposal's writer does the same.
  - **An edit not yet committed,** which the page shows as typed.
  - **The server's copy of a resource with a pending write.** `notifyFanout` holds its push until the resource has no write pending.
  - **A list painted from a client-side cache, until its catch-up ends** (D12). RM221 is not built. When it is, a list a live tab opens paints from the cache at once, beside what the tab already shows, and is older for one catch-up.
- **DI6. Each path that changes what the tab holds runs as a step, in the order it was queued.** These are a message, a catch-up, a first read's join and a subscribe by id's join. A read or a catch-up under way puts off applying every message behind it. A catch-up's pages are applied together, after its last. A second catch-up asked for while one runs joins it, as today.
  - **C2.** The push for a conflicting commit cannot be applied halfway through the catch-up its refusal started. Checked: `#catchUp` adds itself to `#holds`, and `#drain` applies nothing while `#holds` has an entry.
- **DI7. A write names a moment, and the server refuses it when the resource changed after that moment** (D1). This replaces B6's equality check. The field becomes `ifUnchangedSince`, after HTTP's `If-Unmodified-Since`. The server refuses the op when the resource's current `validFrom` is later than the moment named. Example: a put naming `2026-12-07T15:04:50.588Z` commits on a resource last written then or earlier.
  - **A resource's own version is still a moment to name.** It is the earliest one that passes, and it gets the answer the old check gave. So the store keeps naming each entry's `validFrom`.
  - **A refusal the conflict check made carries the host's latest moment as `latestMoment`,** one value for the whole transaction, on the Error that `transaction()` rejects with (D9). Such a refusal names every resource that changed. So a resource it does not name is unchanged up to that moment, and a write sent again may name it for every op. For a resource the refusal named, that overwrites the change that refused it. D1 has a second Save do that, and the-store-answers-in-values' D21 puts it in the form.
  - **A refusal for validation or permission carries no `latestMoment`.** The server decides those before it checks any op for a conflict. So a transaction with one invalid op and one stale op is refused with the stale one never checked, and a moment on that refusal would let a write sent again overwrite a change nobody was told of.
  - **The server refuses a moment later than its own latest,** so no write names the far future to skip the check.
  - **A repeat is still recognized.** The server looks for the snapshot that followed the one current at the moment named, and compares the two as ADR-005 says.
  - **`actUnderClaimsOf` keeps its equality.** It names one snapshot to act under, which is no precondition of a write.
- **DI8. While a catch-up runs, the tab sends that host no write, and afterwards it decides what it can without sending** (D5). A write queued meanwhile stays queued, as one does while the tab is disconnected, so nothing typed is lost.
  - **After the last page, each transaction not yet sent is checked against what the tab now holds.** If the resource of one of its ops is at a later `validFrom` than the op names, the server would refuse the transaction as stale. Versions only move forward, so that cannot change. The transaction goes down the conflict path at once, as DI3's does, and is never sent. Its other ops end as a refused op's siblings do, so a transaction still commits whole or not at all.
  - **The tab decides a transaction this way only when it holds the resource of every op,** by a query or by id. For an op on a resource it read once it has no copy to test, so it sends that transaction and the host decides.
  - **Every other queued transaction is sent.**
  - **A write already sent is not checked this way.** A later version of its resource may be its own commit, so only the server's answer can say.
  - **The page shows nothing for a catch-up that succeeds.** DI10 says what happens when one keeps failing.
- **DI10. A catch-up that fails is tried again, and after three failures in a row the Client stops until the page loads again** (D10). Nothing goes forward past a failed catch-up: the refused write and the queued writes keep waiting, since sending them would break DI1 and the host would likely refuse them again.
  - **The tab counts the catch-ups that failed in a row for a host.** A page that is refused or times out while the tab is connected is a failure. The count carries across a reconnect, and a catch-up that succeeds sets it to zero.
  - **At three the Client stops with an `OutOfSyncError`** (D17). Its waiting calls reject as they do today when its session ends or its host is deleted. Those stops find the socket already gone, and this one finds it open. So the stop also closes the socket and turns reconnecting off, and the Client's own reconnecting cannot turn this into a loop.
  - **The writes it was keeping reject with that Error.** This is the one case here where something typed can be lost. A page that looked alive and saved nothing would be worse.
  - **The page knows the Client stopped by a value in the store** (D16). `store.lmz.connection.stoppedWith` holds the Error a Client stopped with, and nothing while it runs. It is set for every stop, so it also holds a `LoginRequiredError` or a `HostDeletedError`. A page reads it as it reads `store.lmz.connection.state`, for example `v-if="store.lmz.connection.stoppedWith"` on a banner. The value is the mechanism, and the stopped socket under it only keeps the tab from going on.
  - **The person is told by a toast with a reload button,** which the-store-answers-in-values adds from that value, as it does for a stale ontology.
  - **A catch-up refused because the ontology version moved goes to the stale handler,** as today, which reloads the page.
  - **Today's fallback goes.** `#catchUp` reads each of its queries from the start when a page fails. That cannot bring a resource by id, and it is a second way to catch up.
  - **A member the host answers with "read it whole" is read before the step is applied, and joins it** (Claude). Today it is read after, so one list stays at its old moment beside the lists that moved.
  - **A member the host refuses leaves the tab's set with its Error, and the rest of the catch-up goes on** (Claude).

## Constraints

- **ADR-003.** The tab awaits the catch-up's answer with `callAsync`, which only a Client may do. No node holds a Promise for it.
- **ADR-005.** Recognition of a repeat comes before the conflict check, so a resent write that landed is told it committed and starts no catch-up.
- **ADR-026.** `transaction()` still rejects for a conflict whose retries ran out. DI3 changes when, not whether.
- **ADR-008 and the orgTree.** A catch-up checks each query and resource as a subscribe does. A person shut out since the tab's moment is told the node, as a push tells them today.
- **`durable-objects.md` § *SQLite write-cost optimization*.** Goal 5 holds the design to today's writes for each commit.

## Beyond this task

- ⚠️ Design consideration: once a tab can say its moment, a write could name that moment for every op, in place of each entry's own `validFrom` (DI7).
- ⚠️ Design consideration: a page could show that it is behind, from the tab's moment and a refusal's `latestMoment`. Nothing here needs it.
- ⚠️ Design consideration: nothing here may assume the moment a member is named at came from this tab's own session. A client-side cache (RM221) will hand the tab members at moments a week old, and DI2's catch-up is what brings them forward.

## Open questions

Q1 to Q7 were answered, and § *Decisions* has the answers. None is open.


## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | A write names a moment as `ifUnchangedSince`, the server refuses a resource that changed after it, and a refusal carries the host's `latestMoment` (Larry, 2026-12-07, answering Q11 of the-store-answers-in-values). | Keeping the equality check and adding the latest moment: a second Save naming it fails for every resource that did not just change. Making the switch later: the store's form is the first thing built on moments, and it would be one more thing to change then. |
| D3 | A gap is still noticed for each query, as today, and a catch-up is always the whole tab's. Its request names each member with its own moment (Larry, 2026-12-07, from the MCP proposal's planned model; was Q1, and settles Q4). | A chain for each tab, the proposal's default: the server stores a moment for each tab, so a commit that sends 100 tabs a message writes 100 rows where it writes 1 today. No chain, trusting the socket's order: an HTTP client has no socket. A request that names one `from` and lets the server read its own subscription rows: the tab's moment can be wrong for one member (DI2), and a tab the host dropped has no rows. |
| D4 | A refusal for a stale write carries no snapshot and no tombstone. It starts a catch-up of the whole tab for that host, which brings them (Larry, 2026-12-07; was Q2). The tombstone is Claude's reading of the same answer. | Keeping the snapshot for a resource the tab does not subscribe to: a second way for the server's copy to arrive, and outside the step the rest arrives in. The catch-up names such a resource instead (DI3). |
| D5 | While a catch-up runs the tab keeps its writes to that host queued, then decides locally each unsent one it can, and the page shows nothing (Larry, 2026-12-07; was Q5). That such a write goes down the conflict path, and that a write already sent is left to the server, are Claude's reading. | A spinner over the page: most catch-ups end before a person could act, so it would flash. A spinner only after a short wait: a timer and a value in `store.lmz` for a case the queued writes already make safe. Sending the queued writes and letting the server refuse them: a round trip for an answer the tab already holds. |
| D7 | A write carries nothing of the tab's moment, and its answer carries no part of a catch-up. The tab asks in a call of its own (Larry, 2026-12-08). It takes in D6, the same answer to Q3 (Larry, 2026-12-07). | The refusal carrying the first page: it puts a catch-up's permission checks and paging inside `transaction`. Every write carrying the tab's moment, with the answer bringing what the tab lacks: it saves one round trip, and pages would arrive before the tab is putting off its messages. It also puts a catch-up's request, one moment for each member, on every write. |
| D8 | The tab stores its moment, and a refused write reads it to skip a catch-up the tab does not need (Larry, 2026-12-08, answering Stage 1). The second part of the skip's test is Claude's. | Cutting the stored moment, Stage 1's recommendation: every conflict then costs a catch-up, though the push has usually arrived first. Skipping on the moment alone: the tab's moment can be wrong for one member (DI2). |
| D9 | Only a refusal the conflict check made carries `latestMoment` (Larry, 2026-12-08, answering Stage 1). | Checking every op for a conflict before any refusal, so that each could carry it: the conflict check sits after the permission check so that nothing of a resource reaches someone who may not read it. |
| D10 | A failed catch-up is tried again, and after three failures in a row the Client stops with a typed Error until the page loads again. A toast with a reload button tells the person (Larry, 2026-12-08, answering Stage 1). The number three is Claude's. | Letting the waiting writes go on, Stage 1's recommendation: it breaks the rule that the tab is at one moment, and the writes would likely be refused again. Dropping the connection so the page shows as not connected: the Client reconnects by itself, so it would reconnect and fail without end. Reading everything from the start: a second way to catch up, which D3 rules out. |
| D11 | A message in which any query shows a gap, or carries its moment alone, is applied in no part until the catch-up ends, and the catch-up brings what it carried for each member it names (Larry, 2026-12-08, answering Stage 1). | Applying the rest of the message and narrowing Goal 1: the page shows two moments for the length of a catch-up, which this file exists to remove. |
| D12 | A list painted from a client-side cache may be older than the rest of the page until its catch-up ends, as an exception to Goal 1, and the cache is not built here (Larry, 2026-12-08, answering Stage 1). | Reversing RM221's acceptance, so the cache paints only with the live data: a return visit waits a round trip, which is most of what the cache saves. Building the cache now: it waits on how long a host keeps its history, which is not settled, and D3 already fits members at different moments. |
| D13 | This file takes in RM231's reconnect clause and deletes the row when built. RM222 stays, with its *Why* rewritten (Larry, 2026-12-08, answering Stage 1). | Leaving RM231 as a row: its trigger is this file's own change, so the row would describe work already done. |
| D14 | This file owns the changes to `api-reference.md` and `resources.md`, with criteria for what each section teaches (Larry, 2026-12-08, answering Stage 1). | The-store-answers-in-values owning them: it is built second, so the pages would teach the old check against the new server in between. A rename alone: it passes the grep and leaves the pages teaching equality on a kept version, under the new name. |
| D15 | All of this file is built before the first invite, gated `deploy`. Its phases put DI7 first, then DI3's conflict path, then the rest (Larry, 2026-12-08, answering Stage 1; the order is Claude's). | DI7 and DI3 before the invite and the rest in the fast-follow: a refusal would keep its snapshot until the rest landed, the interim D4 rejected, built and then removed. |
| D16 | A page knows the Client stopped by `store.lmz.connection.stoppedWith`, which holds the Error for every stop. The Client also stops for good underneath, with its reconnecting off (Larry's framing, 2026-12-08, answering Stage 2: the page knowing is the concern, not the connection; the mechanism is Claude's). | A callback alone, Stage 2's proposal: a page built after the stop, or one that passed no callback, never learns of it. A new `stopped` value of `connection.state`: `disconnected` already covers a stopped Client, and every page that tests the four states would need a fifth. Leaving the socket up and only setting the value: the tab would go on receiving pushes past a catch-up that failed, which DI1 rules out. |
| D17 | The Error DI10's stop carries is `OutOfSyncError`, in `packages/resources/src/errors.ts`, with no `retryable` (Larry, 2026-12-08; was Q6). | `CatchUpFailedError`: it names what the engine was doing, and D16 makes the reader a page, which need not know what a catch-up is. `TimeoutError` or `NetworkError`: a page the host refused is neither. Defining it in Mesh: Resources raises it. |
| D18 | A transaction the tab decides unsent carries the tab's moment as its `latestMoment` (Larry, 2026-12-08; was Q7). The person's view is at that moment, and it is never later than the host's latest, so a second Save that names it overwrites only what they were shown. | None: a Save clicked during a catch-up would give the-store-answers-in-values' second Save nothing to name. Sending such transactions for the host to refuse: a round trip for a refusal the tab can work out, which D5 rejected. |
| D19 | A resource subscribed by id stays its own kind of member, and is not made a query of one id (Larry asked, 2026-12-08, and Claude costed it). In the tab it already gets a query's treatment from this file: it joins in a step (DI4), the tab keeps the server's copy, and the one catch-up names it (DI2). | A query of one id: the host finds a resource's subscribers by the resource's id in one indexed read, and tests a commit against every live query of its type at its node and above. So each such query would add a test to every commit of that type, and a `QueryMoments` write to each commit that touched it, against Goal 5. A page showing more than `MAX_LIVE_QUERIES_PER_TYPE` resources by id would be refused. A query also names a type and a node, which a page holding only an id has not got. |
| D20 | A `conflict` or `deleted` refusal ends as the server copy the catch-up brought decides: a tombstone ends the resource as deleted, and a live copy goes down the conflict path (Claude, 2026-12-09, from the verifier panel). The two agree whenever the catch-up brings the tombstone. | Keeping the refusal's kind: where the two disagree, the copy is the later fact, since the catch-up ran after the refusal. |
| D21 | The tab marks its copy of its own commit as its own, a catch-up names that resource with no version so the host answers it whole, and a host copy at the same version replaces it (Claude, 2026-12-09, from the verifier panel). The tab builds the copy from the op's value, and the host stores the validator's output, each `@default` filled. | Filling the defaults on the tab: the tab loads no validator. Naming the version as before: a patch cut from the host's row then lands on a copy missing those fields, and never heals. |
| D2 | This file is built before the-store-answers-in-values, and DI7 moved here from it (Larry, 2026-12-07). | The other order: that file's form would name a moment its tab had not been brought to, and its refused-write phase would edit the `end…` functions of `conflict-outcome.ts`, which DI3 then changes. |

## Phases

Each phase ends with `npm run type-check` clean, the suites of `packages/resources` and `apps/nebula` passing, and `drive.ts all --fast` passing, or `--rerun` after a fix. Every scenario named here is a `/live` scenario under `apps/nebula/harness/scenarios/`, and each of its limbs names the mutation that reds it alone (`live-scenarios.md`). Where a criterion sits in the vitest-plugin lane, it says why. A mark of (Claude) names a mechanism chosen while writing the phases, which Pass 1 did not decide.

1. **A write names a moment as `ifUnchangedSince`, and a stale refusal carries the host's `latestMoment` (DI7, D1, D9).** The server's check changes and the field is renamed everywhere. The refusal still carries its snapshot, so the conflict path runs as today until Phase 2.
   - **The server's check.** `Snapshots.transaction` refuses an op at Step 9 when the resource's current `validFrom` is later than `ifUnchangedSince`. The pre-check at Step 4.5 uses the same test.
   - **Recognition.** `#successorOf` finds the snapshot current at the moment named, which is the latest whose `validFrom` is at or before it, and the snapshot that followed it. `#recognize` rules out a repeat when the latest `validFrom` is at or before the moment named. A write naming its resource's own version finds that same snapshot, so it gets the answer the old check gave.
   - **The bound.** A moment later than the host's latest is refused with `InvalidArgumentError`, inside the `transactionSync`, after recognition and beside Step 7's refusals of a malformed op (Claude). A repeat names a moment its first attempt named, which was at or before the latest then, so the bound never refuses one.
   - **`latestMoment`.** A refusal Step 9 makes carries it on the `TransactionResult`, read from `LATEST_MOMENT_KEY` in the same `transactionSync`. A validation or permission refusal carries none.
   - **How it reaches the Error (Claude).** `latestMoment` rides each conflict result the queue keeps for an op, since the queue keeps nothing of a batch's answer but its ops' results. `TransactionRefusedError` carries the value of the round that ended the transaction. When that round's refusal was not the conflict check's, the Error carries none. A first round refused as a conflict, then merged and refused for validation, so ends with no `latestMoment`.
   - **The rename.** These take `ifUnchangedSince`: `OperationDescriptor`, the wire ops, `EngineOp`, `QueueSubmission` and `TransactionResourceResolution`. So does every file the grep below names. `node apps/nebula/scripts/gen-platform.mjs` regenerates `apps/nebula/src/platform-embed.ts`. The store still names each entry's `validFrom`. `actUnderClaimsOf` keeps its equality check.
   - **What this phase finishes in standing guidance.** No later phase changes the check, so these land here:
     - ADR-005 § *A stale write fails* states DI7's check and its bound, § *A retry changes nothing* says a landed write moved its resource past the moment it named, and § *A retry of a write that landed is told it succeeded* says what recognition looks for now;
     - `api-reference.md` § *Explicit version override*, the op type above it, its paragraph on auto-derive, and its `InvalidArgumentError` row;
     - `resources.md`'s paragraph on `meta.validFrom`, and the one comment in `coding-your-ui.md`.
     - The ADR-005 line in `.claude/rules/workflow.md` is edited here, as Larry approved on 2026-12-08. Its clause "a write names the `validFrom` it was working from" becomes "a write names the moment it was working from (`ifUnchangedSince`)". Its clause "so a stale write fails as a conflict" becomes "so a write whose resource changed after that moment fails as a conflict". The rest of the line stays.
   - **Success criteria (capable of failing):**
     - `grep -rl "ifValidFromMatches" packages apps website/docs docs/adr tasks/roadmap-pre-alpha-fast-follow.md tasks/on-hold/wire-merge-patch-sync.md --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=dist --exclude-dir=.wrangler` prints nothing. On 2026-12-08 it printed 76 files. `.wrangler` is excluded because `wrangler dev`'s bundle under `apps/nebula/.wrangler/tmp` keeps the old name until the next boot. *Mutation:* skip the regeneration, and the grep prints `platform-embed.ts`.
     - **On the running system,** `each-transaction-gets-one-moment` gains limbs.
       - **A stale transaction, then the same one naming `latestMoment`.** The owner writes Chats `a` and `b`. A second client of the owner then changes `a`, and then writes a Chat `z`. The first client's transaction putting `a` and `b`, naming the versions it read, rejects with `TransactionRefusedError` naming `a` alone. Its `latestMoment` is `z`'s moment or later. The same transaction naming `latestMoment` for both ops commits, and both Chats carry its moment. *Mutation:* put the not-equal check back, and the second send is refused on `b`. *Second mutation:* take `latestMoment` from the refused resource's `validFrom`, and it is earlier than `z`'s.
       - **A refusal for validation carries no `latestMoment`.** A transaction with one op whose value fails validation and one stale op is refused, and its Error has no `latestMoment`. The Client sends values unvalidated, so a running stack builds this. *Mutation:* put `latestMoment` on the validation refusal.
       - **The round that ended the transaction decides.** A per-call handler answers a conflict by merging into a value that fails validation. The resend is refused for validation, and the Error has no `latestMoment`. *Mutation:* keep the first round's value.
       - **The bound.** A put naming a moment later than the host's latest rejects with `InvalidArgumentError`.
     - **In the baseline lane, beside `recognition.test.ts`,** each through a real `NebulaClient` on a real host. These assert which rows `Snapshots` holds, which only a test reads.
       - The put past the host's latest writes nothing. *Mutation:* drop the bound.
       - A put commits after naming a moment that is no snapshot's `validFrom`. Sent again unchanged, it is answered `committed` at the first moment, and the resource has no further snapshot. *Mutation:* leave `#successorOf` on an exact match.
     - `api-reference.md` § *Explicit version override* states that a write commits when its resource is unchanged since the moment named, with one literal example. It teaches `latestMoment` as the moment a second attempt names, and says that naming it overwrites the change that caused the refusal.
     - Each rewritten code block has an `@check-example`, and `npm run test:doc` passes. *Mutation:* change a rewritten block's field back to the old name, and the checker reds it.
     - `each-transaction-gets-one-moment` passes, with the rest of `drive.ts all --fast`.

2. **A stale refusal starts a catch-up of everything the tab holds from its host. The conflict path runs after it.** This phase builds DI3, D4 and D8, and as much of DI1, DI2 and DI6 as they need. The refusal loses its snapshot here, so the catch-up is what brings the server's copy.
   - **The tab's moment (DI1).** `MeshNodeResources` keeps it. A message's step moves it to the message's moment, and a first read's join to the later of the tab's moment and the read's. A catch-up's step moves it to the later of its last page's moment and the moment of each read a `readWhole` answer caused. Phase 3 adds the subscribe by id's join. No step moves it back.
   - **The server's copy of a resource by id (Claude).** `#held` keeps it for a resource subscribed by id, as it does today for one a query holds. The subscribe's answer writes it, and so does each push. So does each of the tab's own commits, since the host sends the writer no message for its own write to a resource by id. The store's entry cannot serve, because a pending edit paints over it.
   - **The catch-up names every resource the tab subscribes to by id (DI2),** with the `validFrom` `#held` keeps for it, beside each query. A resource whose subscribe was answered null is named with no version. `CatchUpRequest` gains a member for a resource by id, and `CatchUpPage` an answer for one.
     - `doCatchUp` answers members by id only on the page with no `hasMore` (Claude). That page ends at the host's latest moment, so the version answered is the current one. There `read` at the node of the current snapshot is the right check, which is `doSubscribe`'s. On an earlier page a version current then can sit at a node the caller cannot read today. It answers:
       - nothing for a resource unchanged;
       - a merge patch from the version named, when that snapshot is kept;
       - the whole snapshot otherwise;
       - the tombstone for a resource deleted;
       - `deniedNodes` for a resource the caller no longer reads;
       - null for a member the host holds no snapshot or tombstone of, such as one named with no version, or one on a host wiped since.
     - It writes the member's row where the host holds none, as `registerQuery` does for a query. A member answered null keeps its row, so its create is still pushed.
     - A member the tab marks to be read once leaves no row (DI3). The tab marks a refused resource it holds neither by a query nor by id, named with the moment its op named. It is answered on the same last page, and whole, since the tab keeps no server's copy of it to patch (Claude).
     - **The version gate.** On a call with no ontology version, the `catchUp` handler judges each member by id by `currentTypeName(resourceId)`, as the `subscribe` handler does. That covers read-once members too. It refuses such a member in that member's own answer, never in one keyed by a query's hash. Today the handler judges only `request.query?.typeName`, which is undefined for a member by id.
     - The catch-up's patch for a member by id applies to `#held`, and the store takes the result.
   - **A catch-up's pages are applied together, after its last (DI6).** A page with `hasMore` is followed by one that names each member from the moment the pages so far brought it to. A member answered `readWhole` is read before the step is applied, and that read joins the step with the messages put off until it.
   - **A member the host refuses ends with its Error, and the rest go on (DI10).** A query ends through `#endQuery`, and a member by id through its counterpart, so the subscriber hears the Error and no later catch-up names it. Today `#refusedWhileReady` only logs, and the next catch-up names the member again.
   - **A message put off during a catch-up is planned member by member after it (Claude).** A query skips what is at or before its moment, as `#planMessage` does today. A resource by id keeps the later of the version the step holds and the message's, as `#hold` does for a resource a query holds. No message is dropped whole. A member the catch-up did not name, such as a list still in its first read, needs what the message carried.
   - **The refusal carries no snapshot and no tombstone (D4).** Step 9's `conflict` and `deleted` errors name the resource alone, beside `latestMoment`. A `deleted` refusal keeps its kind, and its op ends as `deleted` with the tombstone the catch-up brought (Claude).
   - **The conflict path waits in `conflict-outcome.ts`'s `handleBatch`,** after the queue settled the batch. Its keys stay occupied there, as they do while a handler deliberates, and no in-flight timeout runs. A wait inside `#meshSubmit` would run under the queue's 10 s timeout, which would roll the write back first.
   - **A refusal joins a catch-up already under way, or the random wait before one (Claude).** When the catch-up it joined was sent before the refusal arrived, the conflict path tests the skip again after it. If the test still fails, the refusal starts one more, which also names the refused resources the tab reads once. A refused resource only a query held can leave the query in the catch-up's step, which leaves the tab no copy of it. One more catch-up then reads it once, and at most two are started for one refusal.
   - **The skip (D8).** The conflict path skips the catch-up when the tab's moment is `latestMoment` or later and, for each refused resource, `#held` has it at a later `validFrom` than its op named. A refused resource the tab holds neither by a query nor by id always gets a catch-up, since the tab's moment says nothing of it. The conflict engine's `newestKnown` is not read here. The tab's own commits write it too, through `onCommitted`, and so do `endUseServer` and `endMergeSunk`.
   - **The conflict path takes the server's copy from `#held`,** in place of the refusal's snapshot. For a resource the tab reads once, it takes the snapshot the catch-up brought (Claude). A read-once member the catch-up could not read, because its person lost the grant since, ends its op as `permission-denied`, naming the node from `deniedNodes` (Claude).
   - **The harness can stall a Client's socket (Claude).** `harness/lib/socket-stand-in.ts` gains a stall. It starts at a point the limb chooses, or at the first frame matching a test. From there it holds every frame in one direction, and releases them in order once a frame matching another test passes the other way, or after a set time. It records `releasedBy`, the frame or `timeout`, and how long it held, as `holdFrames` in `harness/lib/browser.ts` does. The stand-in also records each frame the Client receives, as `onSend` records each it sends.
     - **A stall changes when frames arrive, never their order.** One host sends on one socket in order, so a limb never holds one frame while a later one from the same host passes it. Production never builds that state.
     - **Every limb that stalls asserts that the stall held something, and what released it.** A stall released by its timer also asserts how long it held. `live-scenarios.md`'s rule for a hold speaks only of the frame that released it. This phase adds to that rule, as Larry approved on 2026-12-08: a hold released by a timer asserts that the timer released it and how long it held, and a stall holds every frame in one direction and releases them in order.
     - **The random wait is pinned with `NebulaClient`'s `random` option.** At `random: () => 1` a tab waits the whole `SHARED_CAUSE_SPREAD_MS`, 2 s, after a message with moments alone. It puts off every message for all of that time.
   - **Standing guidance.** `resources.md`'s `human-in-the-loop` example names `latestMoment`, and takes the server's copy from what its handler is given, after the catch-up. `api-reference.md`'s section on `TransactionRefusedError` is edited in Phase 6, the last phase that changes what it says.
   - **The skipped test in `conflict-modal-browser.test.ts`** is rewritten to the new refusal and run in the chromium lane (Claude). If it passes, it is un-skipped. If it fails for another reason, the skip stays with that reason named.
   - **Success criteria (capable of failing):** a new scenario, `stale-write-catches-up`. It runs on an app of its own, as `query-catches-up` does, so only its own writes move the host's latest moment. Without that, the skip in limbs 2 and 4 could not happen, and their mutations could not red.
     - **The cast.** Tab A is a client of the owner, with `random: () => 1`. It holds a list of the Chats on one node. Tab B is a second client of the owner. Each limb writes Chats of its own, so no limb starts from what another left. A Chat a limb reads once, or subscribes to by id apart from the list, sits on a node no list of A's queries. That limb first asserts the Chat is in none of A's lists' `resourceIds`.
     - **"With the random wait"** means B's transaction also writes a Chat into A's list whose body is past 256 KiB. The message for it then carries moments alone, and A puts off every message for 2 s.
     - **Limb 1, the catch-up comes before the handler.** A subscribes to `a`, which is in its list beside `b`. A's socket stalls inbound from just before B's transaction until A sends its put. B changes `a` and `b` in one transaction so both leave A's list, with the random wait. A puts `a`, naming the version it read. The stall releases the message and then the refusal, so the refusal arrives during A's wait. When A's per-call handler runs, A's list is empty and the server's copy carries B's moment. A sent one catch-up, after its wait, naming the list and `a`. The refusal's frame carries `latestMoment` and no snapshot. The stall's `releasedBy` is A's put. *Mutation:* run the handler when the refusal arrives, as today, and the list holds `a` and `b` when it runs. *Second mutation:* keep `currentSnapshot` on the refusal.
     - **Limb 2, the skip.** A subscribes to `a2`, which is in its list beside `b2`. B changes `a2` and `b2` in one transaction, without the random wait, and A applies the message. A then puts `a2`, naming the version it read before B's change, as a form opened earlier does. The handler sees the list without `a2`, and the server's copy at B's version. A sends no catch-up frame. *Mutation:* drop the skip. *Second mutation:* read the server's copy from `heldFanouts` alone, and the handler is given none.
     - **Limb 3, a read-once member.** A reads `d` once and puts it, and that put commits. B changes `d`, and then changes `b3`, a Chat in A's list. A applies the message for `b3`, so A's moment is the `latestMoment` of the refusal to come. A puts `d`, naming the version before its own commit, as a form opened earlier does. A sends a catch-up naming `d` to be read once, and its handler sees `d` at B's version. B then changes `d` again, and after that changes `b3`. Once A shows that change of `b3`, its `d` is still at B's first version. *Mutation:* skip on the tab's moment alone, and A sends no catch-up. *Second mutation:* skip on `newestKnown`, which A's own commit wrote, and the handler is given A's own version. *Third mutation:* write a row for a read-once member, and A's `d` moves.
     - **Limb 4, the tab's own commit.** A subscribes to `c`. A's one transaction puts `c` and a Chat `e` in its list, and it commits. The list's message for that commit moves A's moment to its moment. A then puts `c`, naming the version before its own commit. The refusal's `latestMoment` is the moment of A's own commit, so A sends no catch-up. The handler's server copy carries A's own value. *Mutation:* write nothing to `#held` for the tab's own commit, and A sends a catch-up.
     - **Limb 5, a deleted resource.** A subscribes to `f`, which is in its list. A's socket stalls as in limb 1. B deletes `f`, with the random wait, and A's put of `f` rejects as `deleted`. The refusal's frame carries no tombstone. In the Error, `resources[f]` is `deleted` and carries the tombstone's `validFrom`. A's list no longer holds `f`, and A's `f` is the tombstone. *Mutation:* keep the tombstone on the refusal. *Second mutation:* end the op `deleted` with no tombstone, and the Error's resolution has none.
     - **Limb 6, a message put off never goes behind the tab's own commit.** A subscribes to `g`. After a transaction of B's with the random wait, B changes `g`, and the message for it is put off. A reads `g` once, finds B's version, and puts `g` naming it, which commits. A synchronous recorder sees each `validFrom` A's `g` takes, as `resubscribe-when-lost`'s `TabClient` overrides `applyResourceUpdate`. After the catch-up, it saw no version of `g` older than A's own commit, and A's `g` is at that commit. *Mutation:* apply a resource by id from a message put off with no check of its version, and `g` goes back to B's version. Messages arrive in commit order, so no message put off is older than the catch-up's answer; the tab's own commit is what moves `#held` past one. **Phase 5 retired this limb.** Its put now waits for the catch-up's step (limb 10), so A's own commit no longer lands while a message is put off. `tab-at-one-moment` limb 2 reds the same version check, through a subscribe's answer planned after a later message.
     - **Limb 7, a first read under way during a catch-up.** After a transaction of B's with the random wait, A opens a second list while it waits. That list's first read is answered during the wait. B then changes a Chat in the second list, and the message for it is put off. The catch-up does not name the second list, whose first read is still joining. After the catch-up's step the second list shows B's change, and B writes nothing after. *Mutation:* drop whole a message put off when its moment is not later than the catch-up's, and the second list never shows B's change.
     - **Limb 8, a catch-up slower than the queue's timeout.** As limb 1, and A's socket also stalls inbound at the catch-up's answer for 12 s. That is past the queue's 10 s in-flight timeout, and inside `callAsync`'s 30 s bound. A's handler still runs, and the op does not end as `timeout`. The second stall's `releasedBy` is `timeout`, and it held at least 10 s. *Mutation:* await the catch-up inside `#meshSubmit`.
     - **Limb 9, a Chat held only by a list it leaves.** A holds `x` only through its list. A's socket stalls as in limb 1. B moves `x` out of the list, with the random wait, and A puts `x` naming the version it read. The catch-up moves `x` out of the list, so A holds no copy of it, and A sends one more catch-up naming `x` to be read once. The handler runs once, with the server's copy at B's move, and the op ends `use-server`. *Mutation:* return after the first catch-up, and the op ends with no server copy.
     - **`client-outcome`'s conflict limbs pass,** "a conflict lost with no handler" and "a merge in a batch". Their refused Client holds the Chat only from a one-time read. So its catch-up names one read-once member, from a tab that has no moment, and the fate still carries the server's snapshot. *Mutation:* send no catch-up when the tab holds nothing from the host, and the fate carries no snapshot.
     - **In the baseline lane,** in `query-holds-its-result.test.ts` beside the catch-up tests. Each asserts rows in `Subscriptions`, or sends a request no page of ours builds on demand.
       - A member by id is answered with a patch from the version it names, whole when that version is not kept, and with the tombstone when it was deleted.
       - A member whose node the caller no longer reads is answered `deniedNodes`, and the host drops its row.
       - A member marked to be read once writes no row, and a held member's absent row is written. *Mutation:* write the row for a read-once member.
       - A member named with no version, and one naming a version of a resource the host no longer holds, are each answered null and leave a row. *Mutation:* answer only members the host holds a snapshot of, and no row is written.
       - A catch-up whose first page stops short with `hasMore` answers no member by id on that page. A resource moved after that page's moment, from a node the caller cannot read, never arrives at the version it had there. Nothing the tab holds moves until the last page. *Mutation:* answer members by id on the first page. *Second mutation:* apply each page as its own step, as today.
       - A catch-up with no ontology version that names a resource of an app type by id is refused in that member's answer, and reads and writes nothing. The member ends with its Error, and the next catch-up does not name it. *Mutation:* gate by `request.query?.typeName` alone, and the resource arrives. *Second mutation:* only log the refusal, as today, and the next catch-up names the member again.
       - A catch-up with a member answered `readWhole` applies that read, and every message put off until it, in one step. *Mutation:* apply the read in a step of its own after the catch-up's.
     - The grep `grep -nE "(ifValidFromMatches|ifUnchangedSince): *conflict\.server\.meta\.validFrom" website/docs/nebula/*.md` prints nothing. On 2026-12-08 it printed one line in `api-reference.md` and one in `resources.md`, and Phase 1 clears the first. Each rewritten code block has an `@check-example`.

3. **A subscribe by id joins in a step, as a first read does (DI4, B2).** Its answer names the moment it was read at, and the tab applies it in its turn.
   - `doSubscribe` answers with `latestMoment()` beside the snapshot.
   - `#sendSubscribe` queues the answer as a join, and `#drain` applies it in a step with the messages put off meanwhile, as `#planJoin` does for a first read. The join keeps the snapshot only where the step holds no later version, and moves the tab's moment to the later of the two. It writes `#held`.
   - The subscribe adds no hold of its own (Claude). A message that arrives before its answer is applied in its turn, and the join then keeps the later version.
   - **Success criteria (capable of failing):** a new scenario, `tab-at-one-moment`, on an app of its own. Its cast is Phase 2's: tab A with `random: () => 1`, and tab B, each a client of the owner.
     - **Limb 1, the join waits for the step queued before it.** B's transaction writes into A's list, with the random wait. While A waits, it subscribes to `x` by id. `x` sits on a node no list of A's queries, and its answer arrives during the wait. A shows nothing of `x` until the catch-up's step is applied. When `x` first shows, A's list already shows B's transaction. *Mutation:* apply the subscribe's answer when it arrives, as today.
     - **Limb 2, the join keeps the later version, and the tab's moment never goes back.** A's list holds `y`. B's transaction writes into A's list, with the random wait. While A waits:
       - A subscribes to `y` by id, and its answer arrives. The answer's moment is that of B's transaction, the host's latest, not `y`'s `validFrom`.
       - B then changes `y`, and then writes a Chat `z` on a node no query of A's holds. That moves the host's latest moment and sends A nothing. B's writes resolve before A sends its catch-up.

       After the catch-up, A's `y` is at B's version, and a synchronous recorder sees no earlier version of it after that one. A then puts `y`, naming the version its subscribe answered with, and sends no catch-up. *Mutation:* let the join set the tab's moment to its own, and A sends a catch-up. *Second mutation:* let the join replace a later version, and the recorder sees `y` go back. *Third mutation:* answer the subscribe with the resource's `validFrom`.

4. **Every cause of a catch-up starts the same one, and a message that starts one is applied in no part (DI9, D11, D13).** After this phase, every path that changes what the tab holds is a step, so this phase states their order.
   - **Causes.** A gap, a message with moments alone, a reconnect reported as a loss, and a stale refusal each start the one catch-up of the whole tab. The first two come from `#planMessage`, the third from `#restoreSubscriptions` and the fourth from Phase 2. A message with moments alone and a reported loss wait at random up to `SHARED_CAUSE_SPREAD_MS` first, as today.
   - **A message that starts one is applied in no part (D11).** `#planMessage` stops at the first such message. It and every message behind it wait for the catch-up. Each is then planned member by member after the catch-up's step, as Phase 2 plans a message put off during one.
   - **A reconnect reported as a loss sends one catch-up (D13).** `#resendVersioned('all')` names every query and every resource by id, each from its own moment, and sends no subscribe for a resource by id. A resource by id the host answered null is named with no version, so its row is written again and its create is still pushed. The catch-up writes each member's row where the host dropped it, or where the caller's admin verdict changed, as it does for a query. A query mid-read still starts over, and a subscribe still awaiting its first answer is sent again. `doCatchUp` with `#catchUp` and `#planCatchUp` are then the one path for both kinds of subscription, which closes RM231's last point.
   - **Standing guidance.** The comments that say a stored admin verdict converges because the Client subscribes again are rewritten to say a reconnect's catch-up rewrites each row whose verdict changed. They are the JSDoc of `SubscriberRow.dominionOverHostAtSubscribe` and of `doSubscribe` in `subscriptions.ts`, and of `#restoreSubscriptions` and the subscription registry in `client-resources.ts`. `resources.ts`'s line on a reconnect stays, since a query mid-read still subscribes again.
   - **The order, as claims a reviewer checks against the code:**
     - **C3.** Steps run one at a time, in the order they were queued. A message's step, a catch-up's step, a first read's join and a subscribe by id's join each wait for every step queued before them (`#step`).
     - **C4.** No message is applied while a first read, a catch-up or the random wait before one is under way. Messages put off meanwhile are applied after it, in the order they arrived.
     - **C5.** A catch-up's pages are applied in one step, after its last page.
     - **C6.** After a catch-up's step, each message put off during it is planned member by member. A query skips what is at or before its moment, and a resource by id keeps the later version.
     - **C7.** A message that shows a gap, or carries a query's moment alone, is applied in no part, and every message behind it waits for the catch-up it starts.
     - **C8.** A first read's join and a subscribe by id's join keep a resource's snapshot only where the step holds no later version of it.
     - **C9.** Each step moves the tab's moment only forward. A message moves it to its moment, and a join to the later of the tab's and its own. A catch-up moves it to the later of its last page's moment and each `readWhole` read's.
   - **Success criteria (capable of failing):**
     - **Each claim has a test that reds when it breaks:**
       - C3 is `tab-at-one-moment` limbs 1 and 2.
       - C4 is `query-holds-its-result` limb 5 for the random wait, the gap lane test below for a catch-up, and the lane test "two reads under way join together, with every message held while they ran, and `ready` waits for both" for a first read.
       - C5 is Phase 2's paging lane test.
       - C6 is `stale-write-catches-up` limb 7 for a query, and `tab-at-one-moment` limb 2 for a resource by id, since Phase 5 retired limb 6.
       - C7 is `query-holds-its-result` limb 5 and the gap lane test.
       - C8 is `tab-at-one-moment` limb 2.
       - C9 is `tab-at-one-moment` limb 2, `stale-write-catches-up` limb 2, and Phase 2's `readWhole` lane test.
     - **`query-holds-its-result` limb 5, moments alone.** The page's Client sets `random: () => 1`. Before the commit past 256 KiB, the page subscribes by id to an existing Chat `c`, and opens a third list on a node that commit does not touch. The commit also puts `c`. While the page waits, a later commit changes a Chat in the third list alone. Until the catch-up's step is applied, `c` and the third list show neither change. After it, both lists, `c` and the third list show their changes. *Mutation:* apply the message's resources by id, as today, and `c` moves during the wait. *Second mutation:* drop the message from the queue, and put messages off only from the catch-up's send. The third list then moves during the wait. Each half alone leaves it still, since the message at the head and the hold each keep the messages behind it off (changed in the build, see § *Build notes*).
     - **In the baseline lane, a gap.** A message that shows a gap for one query, and also carries another query's patch and a resource by id, is applied in no part. The catch-up brings all three to one moment. It is in the lane because no running host sends a push out of order on demand. *Mutation:* apply the rest of the message, as today.
     - **`query-catches-up`, a reported loss.** The first page also holds a Chat by id, which the owner changes while its socket is down past the grace period. It also subscribes by id to an id nothing holds yet. On its return, that Chat arrives through the catch-up. The stack's logs show no subscribe for it from that client after a barrier. A create of the empty id after the return is pushed to the page. *Mutation:* restore the subscribe for each resource by id in `#resendVersioned('all')`. *Second mutation:* leave out a member with no version, and the create is not pushed.
     - **`resubscribe-when-lost` and `push-survives-token-lapse`** pass, with their counts rewritten to the catch-up. Limb 2 of the first, and limb 1 of the second, count one `subscribe-resource` for the first subscribe and one catch-up for each later `true` status. `resubscribe-when-lost` limb 6 shows the by-id row made again under the new admin verdict through the host's log line for the catch-up naming that member, not through `pushes`. *Mutation:* restore the subscribe for each resource by id in `#resendVersioned('all')`, and limb 4's count reds. Limb 2's return is told `false`, so the mutation has nothing to act on there (changed in the build). *Second mutation:* leave a member's row as it was when the verdict changed, and the revoke's next push ends that subscription.
     - The lane test "on the reconnect after a token whose admin verdict changed", in `client-resources.test.ts`, still passes.
     - `grep -n 're-subscri' packages/resources/src/subscriptions.ts packages/resources/src/client-resources.ts` prints no line that says a verdict converges by a subscribe sent again.

5. **While a catch-up runs, writes to its host wait, and afterwards the tab decides each unsent transaction it can (DI8, D5).**
   - **The hold is a gate of its own in the debounce queue (Claude),** not `setConnectionState`. That gate suspends in-flight timeouts and marks a sent write for `resendInFlight`, and a catch-up must do neither. The hold covers the span C4 puts messages off for: from the random wait, or from the catch-up's send when it has none, until the step is applied. While the hold is on, no new write to that host is sent. A write already sent keeps its timer and waits for its answer. `clientStopped` lifts the hold, and the writes it kept reject with the stop's Error.
   - **After the step, each unsent transaction is checked whole (Claude).** The tab decides one without sending it only when it holds the resource of every op, by a query or by id, and some op's resource is at a later `validFrom` than the op names. Each such op goes down the conflict path with the server's copy from `#held`. Every other op of that transaction ends `sibling-refused`, as the server would answer. A transaction with an op on a resource the tab does not hold is sent, and its host decides. Every other unsent transaction is sent.
   - **A transaction decided in the tab carries the tab's moment as its `latestMoment` (D18).** The tab has just caught up to that moment, so every op's resource is as of it.
   - **Standing guidance.** ADR-005 § *What the client does with each answer* gains both changes to the client: a handler runs after the catch-up a stale refusal starts, and a transaction the tab already knows is stale goes down the conflict path unsent. This is the last phase that changes it.
   - **Success criteria (capable of failing):** `stale-write-catches-up` gains limbs.
     - **Limb 10, queued transactions wait and are decided.** A's list holds `h` and `e`. A also reads `k` once, on a node no list of A's queries. B's transaction changes `h`, with the random wait. While A waits, it calls `transaction` with each of these:
       - a put of `h`, naming the version it read;
       - a put of `e`, which nobody changed;
       - one transaction putting `h` and `e`;
       - one transaction putting `h` and `k`.

       `onSend` records no transaction frame until the catch-up's step is applied. After it, the put of `h` goes down the conflict path, and no transaction frame names `h` alone. One frame names `e` alone. The transaction of `h` and `e` ends with `h` a conflict and `e` `sibling-refused`, and no frame names it. The transaction of `h` and `k` is sent, and its host refuses it. No frame names `k` alone, since `k` waits for `h`'s key with its transaction (added in the build). Each transaction decided in the tab carries the tab's moment as its `latestMoment`, which the limb compares with the moment of the catch-up's last page. *Mutation for it:* carry none. *Mutation:* send queued writes during the wait. *Second mutation:* send every queued write after the step, and a frame names `h` alone. *Third mutation:* decide a transaction only when every op of it is stale. The transaction of `h` and `e` then waits for `h`'s key, a later catch-up decides it once A's own put of `e` has made `e` stale too, and `e` ends a conflict (changed in the build: the queue settles a batch whole, so no edit of the decision sends `e` on its own). *Fourth mutation:* decide a transaction with an op the tab does not hold, and no frame names `k`. *Fifth mutation:* send each dirty key at the release, a parked transaction's included, and a frame names `k` alone.
     - **In the lane, beside the debounce queue's tests, a write already sent is left to its answer.** A write sent before the hold went on is never decided after the step. *Mutation:* check sent writes too. It is in the lane because it needs the write's answer to arrive after the catch-up's. One host answers on one socket in the order it sends, so the running system does not build that state on demand.
     - **In the lane, a transaction parked behind a busy key leaves whole (added in the build).** No key of it is sent alone, at the release, at a reconnect, or on an edit made while it waits. The edit is sent after the transaction. *Mutation:* send a parked transaction's key on each of those paths, and drop the edit.

6. **A catch-up that fails is tried again, and after three failures in a row the Client stops (DI10, D10).**
   - **The count.** The tab counts failed catch-ups in a row for each host. A page refused, or timed out while the tab is connected, is a failure. A wait ended by a disconnect is not, since the reconnect catches up again. The count carries across a reconnect, and a catch-up that succeeds sets it to zero.
   - **A failed catch-up is tried again after the random wait up to `SHARED_CAUSE_SPREAD_MS` (Claude),** since a failure from a host under load is likely shared by every tab.
   - **At three, the Client stops with an `OutOfSyncError` (D17).** It is defined in `packages/resources/src/errors.ts` and carries no `retryable`. `MeshClient` gains a protected stop that takes an Error, and `NebulaClient` calls it (Claude).
     - **It tears down as `disconnect()` does, then stops as a session's end does.** It sets `#stoppedOnPurpose`, clears the reconnect timer and the heartbeat, and closes the socket with its handlers detached. It then calls `#stopWith(error)`. Today `#stopWith` assumes the socket is already gone, so on an open socket a 4401, an `online` event or a later close would bring the Client back.
     - **`MeshClientConfig` gains `onStopped(error)`, called for every stop (Claude),** beside `onLoginRequired` and `onHostDeleted`. The factory hears every stop through it, since today it hears a stop only through the callback for its reason.
     - **The factory writes the Error to `store.lmz.connection.stoppedWith` (D16),** beside `writeConnectionState` in `create-nebula-client.ts`, and the host-deleted path stops through the protected stop in place of setting `#stoppedOnPurpose` by hand. `coding-your-ui.md`'s table of `store.lmz.connection` gains the row.
     - **Every wait ends with the Error.** `ClientResources.onStopped` and `clientStopped` run as they do for a session's end. The refused write, the queued writes, Phase 5's hold and the wait in `handleBatch` each end with the Error, and the Client does not reconnect.
     - The JSDoc that lists why a Client stops gains DI10's stop: that of `#stopWith`, `#stoppedWith`, `MeshClient`'s `onStopped` hook and `ClientResources.onStopped`.
   - **A catch-up answered with a stale ontology goes to the stale handler,** as today, and counts nothing.
   - **The fallback goes.** `#catchUp` no longer reads its queries from the start when a page fails.
   - **Standing guidance.** Phases 2, 5 and 6 each change what these say, so they are edited here:
     - `api-reference.md`'s table of the Errors a Client rejects with gains the Error, and says when a Client stops with it.
     - `api-reference.md`'s section on `TransactionRefusedError` lists `latestMoment`, and says only a conflict's refusal carries it. A conflict's fate still carries the server's `snapshot`, which the tab now takes from the catch-up. Its opening clause covers a refusal the tab decided from what it holds.
     - The sentence in that section that only the end of the session ends a waiting write, the bullet "A write made offline waits" in § *How a call fails*, and `resources.md`'s sentence in § *Awaiting `transaction()` at the call-site* on when a write made offline lands in the `catch`. Each says the wait ends when the Client stops, with the Error it stopped with.
   - **Success criteria (capable of failing):** a new scenario, `catch-up-keeps-failing`. Its Client sets `subscribeTimeoutMs` to 5 s, an option any app may set, so an answer held past that times out in seconds. It sets `random: () => 0`, so a retry goes at once.
     - **The cause.** A reads `d` once, on a node no list of A's queries. B changes `d`, and A puts `d` naming the version it read. A read-once resource always gets a catch-up, so each such put starts one.
     - **The stall.** A's socket stalls inbound at each catch-up's answer for 6 s, one stall after another. Each limb asserts that each stall's `releasedBy` is `timeout`, and that it held at least 5 s.
     - **Limb 1, the stop.** Three catch-ups time out in a row. The Client then stops: the config's `onStopped` hears the Error by name, and a write queued meanwhile and the refused write reject with it. A's socket is closed, and no new socket opens in the next 10 s. `onSend` records no query read after any failure. *Mutation:* reset the count on each try, and the Client never stops. *Second mutation:* keep the fallback, and a query read is sent after the first failure. *Third mutation:* expose `#stopWith` alone, and A's socket stays open.
     - **Limb 2, the count carries across a reconnect.** Two failures, then a drop inside the grace period, then a third failure stops the Client. *Mutation:* reset the count on a reconnect.
     - **Limb 3, a success resets it.** Two failures, then one catch-up answered in time. B then changes `d` again, and A puts `d` naming the version it read, which starts the next catch-up. The limb asserts that frame was sent before it counts the failure. Two failures then leave the Client running, and a third stops it. *Mutation:* leave the count after a success.
     - In the baseline lane, a page the host refuses counts as a failure. The lane's host subclass throws from `catchUp`, because no host of ours refuses a well-formed catch-up on demand. *Mutation:* count only timeouts.
     - In `packages/mesh`'s lane, after the protected stop an `online` event and a close of the old socket each open no socket. It is in the lane because `online` fires only in a browser window, and the harness drives this Client from Node. *Mutation:* expose `#stopWith` alone.
     - In the lane that tests `create-nebula-client.ts`, `store.lmz.connection.stoppedWith` is absent while the Client runs and holds the Error after each kind of stop: DI10's, a session's end and a host's deletion. *Mutation:* write it from `onLoginRequired` and `onHostDeleted` alone, and DI10's stop leaves it absent.
     - Each docs sentence named above says what it should, and `npm run test:doc` passes.

7. **The whole change passes the full local sweep and a deployed pass, before the first invite (D15, the gate).**
   - Before the deploy, each branch on `HARNESS_TARGET_URL` (`grep -rln 'HARNESS_TARGET_URL' apps/nebula/harness`) is read against what a Client now hears back: the refusal's shape, the catch-up's answer and the subscribe's moment.
   - **Success criteria (capable of failing):**
     - `drive.ts all` passes locally, the container scenarios included.
     - `bash apps/nebula/scripts/deploy-test.sh` ends with `Test worker live and matches HEAD`. Only then does each scenario this build wrote or touched run with `HARNESS_TARGET_URL` set, and each passes:
       - `each-transaction-gets-one-moment`
       - `stale-write-catches-up`
       - `tab-at-one-moment`
       - `catch-up-keeps-failing`
       - `query-catches-up`
       - `query-holds-its-result`
       - `resubscribe-when-lost`
       - `push-survives-token-lapse`
       - `client-outcome`
       - each scenario Phase 1 renamed.
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` lists no new issue.
     - `tasks/roadmap-backlog.md` is brought up to date, as § *Relationships* says for each row: RM231 is deleted, RM222's *Why* is rewritten, and RM70's sub-bullet on the Resource Events revision points at this file. `npm run audit:roadmap-ids` passes.
   - **Mutation note.** Each limb's mutation was checked locally in the phase that wrote it. The deployed pass adds what only a deploy has: real latency between a push and a refusal, and an abort that ends a socket's frames.

## Non-goals

- **A page that shows it is behind,** from the tab's moment and a refusal's `latestMoment`. § *Beyond this task* keeps it, and nothing here needs it.
- **A write that names the tab's moment for every op,** in place of each entry's `validFrom`. § *Beyond this task* keeps it.
- **The client-side cache.** RM221 holds it, and D12 accepts its one exception to Goal 1.
- **A moment stored on the server for each tab.** D3 rejects it, for Goal 5.
- **A page's data declared per route.** RM222 holds it, with its *Why* rewritten (D13).
- **The toast for DI10's stop.** The-store-answers-in-values adds it, from the value D16 puts in the store.
- **The tab's moment in `store.lmz`** (DI1).
- **Rosters and Profiles.** A query's subscriber roster and the Profile channel keep their own paths. Neither is a resource the tab holds from its host.
- **`actUnderClaimsOf`.** It keeps its equality check (DI7).
- **A page built before this deploys (Claude).** A generated app's page bundles `@lumenize/resources/frontend`, and under ADR-024 its code moves only at its app's next build. After Phase 1 such a page's write names the old field, and the host refuses it. It is refused until its app is built again. That is accepted because nobody is invited yet, and the harness builds a fresh app for each run. The server takes no old field for a while, and no answer keeps an old shape: D15 rules out an interim.

## Build notes

### Phase 1

**For the human.**
- `TransactionResourceResolution`'s `conflict-pending` branch now names `local.ifUnchangedSince` and `base.ifUnchangedSince`, where it named `validFrom`. The phase's rename list names the type, and both fields carry the moment the op named. `text-merge.ts` reads neither, and no handler outside our tests does.
- A refusal Step 9 makes for a deleted resource carries `latestMoment` too, since Step 9 is the conflict check (D9) and DI3 counts a delete as a change. A second attempt naming it is refused as deleted again, as any write on a tombstone is.
- `api-reference.md` § *TransactionRefusedError* gains a `latestMoment` row, which the criteria did not list. Its second-attempt example is backed by a new block in `for-docs.test.ts`, which spies on `transaction` to show the first send was refused and the second named a moment no earlier than the change.
- The same section loses its use case and example for a baseline kept from a conflict, as Phase 2's grep criterion says Phase 1 does, and so does its `for-docs.test.ts` block. The second attempt naming `latestMoment` takes its place. That section and `TransactionRefusedError`'s JSDoc no longer say `resources` names each resource that changed, since it holds a fate for every op.

**Retro.**
- The rename ran as a text replace over 75 files, from a list kept in the scratchpad. `npm run type-check` then found the one inline cast it could not see, `capturedLocal` in `nebula-client-conflicts.test.ts`.
- Every new limb and test passed on first write. Each mutation below reds its own limb or test with that limb's own message.
- `latest-from-resource` also reds limb 8c: the mutated line reads `currentSnapshot` from a refusal that holds a tombstone.
- Some tests named a random UUID or a word as a stale version. Most such strings sort after any moment, so the bound refused them with `InvalidArgumentError`, and `apps/nebula`'s suite failed on each that drew one. Each now names `2000-01-01T00:00:00.000Z`, a moment before any write.
- The bound sits at Step 7, before the permission check, where the mechanism places it. A caller with no grant who names a moment past the host's latest is told `InvalidArgumentError`, whose message holds only the id and the moment it sent.

**Close-out.** ADR-005's sections on a stale write, a retry and recognition state the moment check, its bound and `latestMoment`. The ADR-005 line in `workflow.md` reads as Larry approved. `api-reference.md`, `resources.md` and the embed are regenerated. The grep criterion prints nothing; with the new name, the same command lists 78 files. The local sweep, `drive.ts all --fast`, passed every scenario it ran, with `redeploy-strands-no-client` parked as always.

**Mutations run** (`scripts/mutate.mjs`, each CAUGHT on the assertion named):
- `not-equal`, Step 9 back to `!==`: limb 11, the second send refused on both Chats.
- `latest-from-resource`, `latestMoment` from the refused resource's `validFrom`: limb 11, `latestMoment` 2 ms earlier than z's moment.
- `validation-latest`, `latestMoment` on the validation refusal: limb 12, and limb 13.
- `keep-first-round`, the engine keeps a round's `latestMoment` when a later round carries none: limb 13 alone.
- `no-bound-live`, the bound dropped: limb 14, the put a day ahead committed.
- `no-bound-lane`, the same: `if-unchanged-since.test.ts`, the put resolved where it should reject.
- `exact-successor`, `#successorOf` on an exact match: `if-unchanged-since.test.ts`, the repeat answered `ok: false` as a conflict.
- `error-no-latest`, `TransactionRefusedError` built without `latestMoment`: `for-docs.test.ts`, the doc block's catch rethrew the refusal.
- `doc-old-name`, the doc block's field back to `ifValidFromMatches`: the checker failed on `api-reference.md:560`.

### Phase 2

**For the human.**
- **A refused Chat that only a list held, and that leaves the list in the catch-up, gets one more catch-up.** The task file did not foresee this. The catch-up's step drops the Chat from `#held`, so the conflict path found no server copy and ended the op with the TEMP `infrastructure-error`. `#serverCopies` now starts one more catch-up, which reads such a resource once, and starts at most two for a refusal. Limb 9 of `stale-write-catches-up` drives it. The Phase 2 text on joining a catch-up says so.
- **Limb 6 as written could not fail.** Its mutation survived. Messages arrive in commit order, so no message put off is older than the catch-up's answer, and the step's map keeps the last version set. The tab's own commit is what moves `#held` past a message put off, since the host sends the writer no message for its own write. Limb 6 now reads `g` once while A waits and writes over it, and its criterion is rewritten to match. Phase 5 holds a tab's writes from the random wait to the catch-up's step, which removes this window, so Phase 5 re-arranges limb 6 again or records what still sets the check off.
- **A message with moments alone does not move the tab's moment; its catch-up does.** The step moves the moment only when it found no member missed, none carried in moments alone, and no query to read again. The Phase 2 text on the tab's moment says a message's step moves it to the message's moment, which holds only for a message carried whole.
- **The `.claude/rules/live-scenarios.md` edit Larry approved is not in this commit.** A hook refuses edits under `.claude/` from this session. The text, and where it goes, is in the side-session notes folder as `live-scenarios-hold-rule.md`. `stallSocket` lands here, so the rule describes code that exists.
- **A write through the store gets no `latestMoment`.** It returns no Promise, so nothing hands its handler the refusal. `resources.md`'s `human-in-the-loop` example says so and saves through a helper that calls `transaction`. The alternative is to put `latestMoment` on the resolution the handler is given, which would change `TransactionResourceResolution`.
- **A first read refused while the tab is ready still only logs.** DI10's ending, `#endQuery` and its counterpart for a member by id, runs on the catch-up path alone; `#firstRead`'s catch logs `a query read was refused` and keeps the entry.
- **Two TEMP endings stay.** The conflict path ends an op with `infrastructure-error` when the catch-up brought no copy, marked TEMP in `conflict-outcome.ts`. A catch-up the host refuses reads its queries again, marked TEMP in `#runCatchUp`. Phase 6's retry and failure count replace both.
- **A subscribe by id's answer is still applied when it arrives.** `#sendSubscribe` hands it to `applyResourceUpdate` at once, even while a catch-up's step is being planned. Phase 3 makes it a join.

**Retro.**
- `#catchUpResource` answers `deniedNodes` for a `NodeNotFoundError` as for a `PermissionDeniedError`. A member whose node was deleted since is one the caller can no longer read, and a refusal in `refused` would end it with an Error instead.
- `#holdOwnCommit` builds the server's copy from the op and the copy before it, so its `recordedClaims` are the Client's own claims and its `ontologyVersion` the page's. It writes nothing for a resource a query holds, or for an op other than a create with no copy before it.
- The 2 MB test in `query-holds-its-result.test.ts` asserted that a tab stopped after a page holds the result as of that page. DI6 applies pages together, so it was inverted to assert that the tab applies none of them until the last is in.
- The lane test of the version gate needed a member by id with no version for an app type, which no page of ours sends. It subscribes to the id under `_About`, a platform type a call with no version may name, before the id exists, then creates the id as a `Child`.
- `rowsWritten` in `query-holds-its-result.test.ts` moved to module scope, since the tests by id count rows too.
- The `first read` debug line moved into `#readQueryPages`, which a first read and a catch-up's whole read share. A catch-up that reads a query whole now logs it too, and the tests that count first reads count those.
- Limb 8's mutation was first refused: limb 8 failed on its stall's assertion, which came before the assertion on the op's fate. The fate's assertion now comes first.
- The three lane mutations below that first reported REFUSED did so on patterns that expected `0` where vitest prints `+0`, and an array's contents where it prints `Array(2)`; each log showed the intended assertion failing.
- The `--fast` sweep failed `resubscribe-when-lost` limb 3 and `push-survives-token-lapse` limb 1, and every vitest suite was green. Each tab holds a Chat by id and in a list. `#planResource` skipped a by-id copy at the version the same message's list patch had planned, so `applyResourceUpdate` never ran for it, and both scenarios count updates there. Before this phase a message's resources by id always went through it. The guard now skips only a strictly later version, which is what its JSDoc already said. Both failures are the mutation check of the fix.

**Close-out.** The skipped test in `conflict-modal-browser.test.ts` is rewritten to the refusal with no snapshot. It now asserts the modal's server copy is the change made after the version the put named, and it passes in the chromium lane. `resources.md`'s `human-in-the-loop` example names `latestMoment`. `api-reference.md`'s section on `TransactionRefusedError` waits for Phase 6. The local sweep was `drive.ts all --fast`, since the phase changed no container code: it passed every scenario but the two the retro names, with `redeploy-strands-no-client` parked. After the fix those two and `stale-write-catches-up` passed by name, and Phase 3's `--fast` run covers the rest.

**Mutations run** (`scripts/mutate.mjs`, each CAUGHT on the assertion named unless it says otherwise). On `stale-write-catches-up`:
- `l1-no-wait`, the conflict path does not wait for the catch-up: limb 1, the list still held a and b when the handler ran.
- `l1-snapshot-on-refusal`, the refusal keeps `currentSnapshot`: limb 1, the refusal's frame carried a snapshot.
- `l2-no-skip`: limb 2, A sent a catch-up.
- `l2-copies-readonce-only`, the server copy taken only from what the catch-up read once: limb 2, the handler was given no copy.
- `l3-moment-alone`, the skip on the tab's moment alone: limb 3, no catch-up for d.
- `l3-own-commit-version`, the skip on `newestKnown`: limb 3.
- `l3-readonce-row`, a row written for a member read once: limb 3, A applied a later version of d.
- `l4-no-hold-own-commit`: limb 4, A sent a catch-up after its own commit.
- `l5-tombstone-on-refusal`: limb 5, the refusal's frame carried the tombstone.
- `l5-no-tombstone`, the op ends `deleted` with none: limb 5.
- `l6-no-version-check`, `#planResource` with no check of the version: SURVIVED on limb 6 as first written, CAUGHT on the re-arranged limb 6, A applied B's version after its own commit.
- `l7-drop-message`, a message put off dropped when no later than the catch-up: limb 7, the second list never showed B's change.
- `l8-await-in-send`, the catch-up awaited inside the send: limb 8, the put ended as a timeout.
- `l9-return-after-first`, `#serverCopies` returns after its first catch-up: limb 9, the op did not end `use-server`.

In the baseline lane, in `query-holds-its-result.test.ts`:
- `whole-always`, a member answered whole when a patch was due: CAUGHT.
- `patch-tombstone`, a tombstone answered as a patch: CAUGHT.
- `keep-denied-row`, the row kept for a denied member: CAUGHT.
- `readonce-patch`, a member read once answered with a patch: CAUGHT.
- `by-id-on-first-page`, members by id answered on a page with `hasMore`: CAUGHT.
- `gate-by-query`, the version gate by `request.query?.typeName`: CAUGHT.
- `refused-only-logs`, the refusal only logged: CAUGHT, the next catch-up named the member again.
- `read-own-step`, a `readWhole` read applied in a step of its own: CAUGHT.
- `readonce-row`, a row written for a member read once: CAUGHT, `[ 1, 1 ]` rows where `[ 0, 1 ]` was due.
- `null-no-row`, no row for a member answered null: CAUGHT, `[ 0, 0 ]` rows where `[ 1, 1 ]` was due.
- `page-per-step`, each page applied as its own step: CAUGHT, the first page moved what the tab holds.

Elsewhere:
- `co-no-catchup-without-moment`, no catch-up from a tab that holds nothing from the host: `client-outcome`'s limb for a conflict lost with no handler, which rejected with the conflict path's Error that the catch-up brought no copy.
- `tomb-deleted-as-conflict`, the conflict path treats a deleted copy as a conflict: `tombstone.test.ts`, the resolution was `use-server` where `deleted` was due.
- `modal-readonce-old-value`, a member read once answered with the value of the version named: `conflict-modal-browser.test.ts`, the modal's server copy was `original` where `theirs` was due.
- `modal-readonce-old-meta`, the same with the named version's meta: the same test, the copy's `validFrom` was the version named. Before the test's `finally` closed the dialog, both mutations timed out instead, since disposing the client waited on the transaction the open dialog parked.
- `doc-no-latest`, the doc example keeps no `latestMoment`: `for-docs.test.ts`, the stash had none.
- `doc-old-baseline`, the doc block names the server copy's `validFrom` again: the checker failed on `resources.md`.

### Phase 3

**For the human.**
- **A subscribe's answer joins the catch-up's own step, after its messages, as DI4 says.** The drain that ends a catch-up would join it a step later, with the same result in the store. A tab re-subscribing after a lost socket would then show a resource it already holds one step behind its lists. Limb 1 now asserts that x is applied in the step that brings A's list to B's transaction, so moving the join to the step after reds it.
- **An answer of `null` is kept where the step holds no version from after the answer's moment (Claude).** The task file says the join keeps a snapshot only where the step holds no later version. For `null` the version to compare is the moment, so a version held from before it is replaced, and one from after it is kept.
- **`.snapshot` can resolve with a version later than the subscribe's answer.** It resolves once the step is applied, with the copy the step left. The public `subscribe`'s JSDoc says so.

**Retro.**
- Both limbs passed on first write. Then `join-sets-moment` survived: the answers had first been left to the drain after the catch-up, where the answer's step is a step of its own, and an earlier moment there cannot move the tab's moment back. That survivor is why the answers went back into the catch-up's step.
- A reconnect resends every subscribe still pending, and an attempt now stays pending until its answer joins. The resend skips an attempt whose answer is already waiting to join.
- The baseline test app's `recordSubscribeAnswer` unwraps the answer, dropping its moment, so the tests that read a raw subscribe through `lastResourceUpdate` are unchanged.
- `resources-door.test.ts` and `version-rule.test.ts` read the door's answer as a bare snapshot, and failed on the new shape. Each now reads it under `snapshot`.

**Close-out.** B2 is closed: a subscribe by id's answer is no longer applied outside a step. Phase 2's note that the answer is still applied when it arrives is answered here.

**Mutations run** (`scripts/mutate.mjs`, each CAUGHT on the assertion named unless it says otherwise). On `tab-at-one-moment`:
- `apply-at-arrival`, the answer applied when it arrives: limb 1, A showed x while it waited.
- `answers-after-catchup`, the answers left to the step after the catch-up's: SURVIVED on limb 1 as first written, CAUGHT once limb 1 asserted the step, x was applied after the catch-up's step was over.
- `join-sets-moment`, the join sets the step's moment to its own: SURVIVED while the answers joined a step of their own, CAUGHT once they joined the catch-up's step, A's put sent a catch-up.
- `join-replaces-later`, the join keeps its snapshot over a later version: limb 2, A's `y` was not at B's version.
- `answer-validfrom`, the host answers the resource's `validFrom`: limb 2, the answer did not name B's transaction's moment.

**Sweep.** `drive.ts all --fast` passed every scenario it ran, with `redeploy-strands-no-client` parked as it always is, in 29.2 min. No flake.

### Phase 4

**For the human.**
- **A catch-up that finds a row unchanged writes nothing, so a reaper that runs after it still drops that row.** `removeAddress` drops every row of an address no newer than the failed send. A subscribe sent again wrote a newer row, so it survived a reaper that ran after it. A catch-up writes a member's row only where the host has none, or where its `sub` or admin verdict differs (D13). A query's catch-up has always done the same. So a catch-up that lands before the reaper leaves a row the reaper then drops, and no push follows that subscription. On one host this order is all but closed: the Gateway records the loss and fires the failed send back in one call, and the catch-up comes only after the reconnect. On a second mesh node that a page's store addresses, that node's reaper and the catch-up are separate calls. No test drives this order, for a query or by id. The options:
  - Leave it, since it predates this build for queries and one host cannot reach it.
  - Have a reported loss's catch-up write every member's row. A loss is rare, so the writes are bounded.
  - Have every catch-up write every row, a row write per member on every gap.
  I recommend the second, as its own backlog row. `mesh.md`'s example of the reaper says a re-subscribe that lands first keeps its row. This session cannot edit `.claude/`, so that line waits for this answer.
- **`resubscribe-when-lost` now names a mechanism it no longer uses.** A reconnect told `true` catches up and subscribes to nothing again. Its limbs say so, and its name stays because the registry, the sweep record and other files cite it. A rename to `catches-up-when-lost` is a mechanical sweep; I left it for your call.
- **Limb 5 needs both halves of its wait removed before it can fail, so its criterion now names one mutation of both.** The criterion's second and third mutations each moved the third list during the wait, and neither can. The message that starts the catch-up stays at the head of the queue, and it keeps every message behind it off. The catch-up's hold keeps them off too, from `#catchUp` on. Planning the messages behind the stopped one (`behind-planned`) survived limb 5, since none is queued behind it when it is planned and the later ones arrive under the hold; the join lane test catches it. Taking the hold only at the send (`hold-from-send`) hung limb 5. `#drain`'s loop ends only on a hold, so it planned the stopped message again without end, and the harness's timers never fired. `#drain`'s JSDoc now says so. Dropping the stopped message as well (`consumed-hold-from-send`), the shape before this phase with the hold moved, is the one mutation that moves the third list.
- **The resubscribe criterion named limb 2 for its mutation, and limb 4 is the one that reds.** Limb 2's return is told `false`, so a subscribe sent again on a `true` return never runs there. The criterion now says limb 4.
- **A sweep sets no limit on a scenario's time.** `drive.ts` has no watchdog, so a scenario that hangs holds a sweep until someone stops it, as `hold-from-send` held my loop overnight. A tab that spins starves the harness's own timers too, so no `until` in the scenario can fail it. A limit per child in the sweep would turn a hang into a failure. That is harness work outside this task.
- **Three lane tests built their case on the old order, and now build it another way.** "A patch cut from a version the tab no longer holds is read whole" and both "a catch-up replaced …" tests had `inTeam` apply a message while `all` started a catch-up. This phase applies such a message in no part, so that case cannot arise. The tab still holds a version later than a list's moment when a list joins later, so the fixture now has `inTeam` miss the write that gives X a key, and `all` read X with it afterwards. The read-whole path and both replaced-run mutations are reached the same way as before.

**Retro.**
- Both new lane tests passed on first write, and each mutation aimed at them was caught.
- The replaced-run tests' mutations survived on the new fixture. A probe showed the mutated run did put Z back, but in a step that landed after the test's last check: the check passed in the window before it. A later write is now the barrier, since the tab applies its push only after every step queued before it.
- A message that starts a catch-up stays at the head of the queue. The catch-up's own step plans it after the pages, where its queries skip what is at or before their moment.
- `#resendVersioned('all')` sends a catch-up whenever any resource is held by id, even with every query mid-read, so a page holding only resources by id still catches up.
- Limb 5's third list first sat at `chat`, the parent of `messages`, so the big commit changed it too, and its message then showed the list a gap of its own. The combined mutation survived there. At `rounds`, a sibling of `messages`, it reds.

**Close-out.**
- RM231's last point is closed: `doCatchUp`, `#catchUp` and `#planCatchUp` are the one path for a query and a resource by id after a reported loss.
- These comments now say a reconnect catches up what the tab holds, which writes each dropped row again. The criterion listed only some of them.
  - In `subscriptions.ts`: `dominionOverHostAtSubscribe`, `subscribeResource` and `removeAddress`.
  - In `resources.ts`: `onPushResult` and `removeAddress`.
  - In `client-resources.ts`: `onSubscriptionRequired`, `#restoreSubscriptions`, `#resendVersioned`, `#subscribeResource` and `#handleStale`.
  - `stale-decision.ts`, and `NebulaClient._restoreSubscriptionsForTest`.
- `coding-your-ui.md` and `api-reference.md` said a reconnect or an install subscribes again. They now say it catches up, and restores its subscriptions.
- `doSubscribeQuery`'s line on a reconnect stays, as the task file says, since a query mid-read still subscribes again.

**Mutations run** (`scripts/mutate.mjs`, each CAUGHT on the assertion named unless it says otherwise). In the baseline lane:
- `gap-apply-rest`, the rest of a message that shows a gap applied: the gap test, both lists and the resource moved while the catch-up was held.
- `behind-planned`, the messages behind a stopping message planned in the same step: the join test, the other list moved while the catch-up was held.
- `patch-any-cut`, every patch applied whatever version it was cut from: the read-whole test, X kept its key.
- `replaced-page-applied`, a page answered after its run was replaced applied: SURVIVED on the new fixture until the test waited for a later write, then CAUGHT, `all` kept Z.
- `requests-at-once`, run 2's requests built at once rather than after the step under way: SURVIVED and then CAUGHT the same way.

On the running stack (`drive.ts`, each with a 15-minute limit):
- `byid-at-arrival`, the message's resources by id applied when it stops: `query-holds-its-result` limb 5, the Chat held by id moved before the big Chat was in. Run again once the third list moved to `rounds`, and caught again.
- `behind-planned`: SURVIVED limb 5, as § *For the human* says. The join lane test above catches it.
- `hold-from-send`, the hold taken only at the send: no verdict. Limb 5 hung, and I stopped it.
- `consumed-hold-from-send`, the stopped message dropped and the hold taken only at the send: limb 5, the third list moved before the big Chat was in. It SURVIVED while the third list sat at `chat`.
- `resend-subscribe-all`, a subscribe sent again for each resource by id on a reported loss:
  - `query-catches-up` limb 3: the catch-up did not name the Chat held by id, since its subscribe was pending again.
  - `resubscribe-when-lost` limb 4: subscribes 2, and no catch-up named the Chat.
  - SURVIVED `push-survives-token-lapse` limb 1, whose return is told `false` locally.
- `no-versionless-member`, a member with no version left out of the catch-up: `query-catches-up` limb 3, the create of the empty id never reached the page.
- `skip-scopeadmin`, the Client not noting that a new token's admin verdict changed: `resubscribe-when-lost` limb 6, the refresh sent no catch-up naming the Chat.
- `row-as-was`, the host keeping a member's row when its verdict changed: `resubscribe-when-lost` limb 6, the Chat still arrived after the revoke.

**Sweep.** `drive.ts all --fast` passed every scenario it ran, with `redeploy-strands-no-client` parked as it always is, in 28.8 min. No flake. After it, `src/platform-embed.ts` was regenerated for the two docs phrases this phase changed, which Studio's model reads, and nothing else in it moved.

**After the sweep.** The `apps/nebula` suite then failed three tests, each counting the subscribes by id a restore used to send. Each now counts what a restore sends instead:
- `nebula-client-reconnect.test.ts` waits for the row the host dropped to come back, since a catch-up of an unchanged resource sends no snapshot.
- `own-mesh-node.test.ts` counts one subscribe, not two: the first connection's restore subscribes to nothing again.
- `stale-guard-and-retry.test.ts` counts the restore's catch-up, sent again after each `checking` answer and admitted once the Star installs.

The last needed a log line at the host's catch-up door, `nebula.Resources.catchUp` `arrived`, naming each resource by id the catch-up names, as `nebula.Resources.subscribe` does for a subscribe. The catch-up scenarios ran again on that tree. `stale-write-catches-up` failed limb 9's fixture guard once, a flake: B's message reached A's socket after A had sent its put, so the stall held nothing. Limbs 1, 5, 8 and 9 shared that race, since each sent A's put as soon as B's commit was answered. Each now waits until the stall holds a frame before A writes, and the scenario then passed. Mutations, each run from `apps/nebula`:
- `catchup-no-retry`, the catch-up told its op is no longer wanted after a `checking` answer: `stale-guard-and-retry`, one arrival where two were owed.
- `catchup-no-row`, `registerResource` writing no row the client lacks: `nebula-client-reconnect`, no row came back.
- `first-restore-subscribes`, the first restore subscribing to every resource by id again: `own-mesh-node`, two subscribes. A first cut that skipped a waiting subscribe survived, since this test's subscribe is always still waiting at the restore.

### Phase 5

**For the human.**
- **A key of a parked transaction could be sent on its own, and the build closed that.** At a release, at a reconnect and on an edit's timer, the queue sent every dirty key whose own batch was free, a key a parked batch held included. Limb 10 found it. A's transaction of `h` and `k` waited for `h`'s key, which the decided put of `h` held, so the release sent `k` alone and it committed. The transaction then named `k`'s old version, and the host refused both ops. The reconnect and the edit paths predate this build. A key a parked batch holds now leaves only with that batch.
- **An edit made while a transaction waits is now sent after it.** Before, the edit's timer sent the key alone, apart from the transaction. A transaction that carries its own value now keeps it, and the edit goes out once the transaction's answer frees the key. A transaction over store values, `transaction(keys)`, reads the edit in when it leaves.
- **Two batches parked on one key each kept the other's value.** `explicitBatch` set the key's payload when a batch parked, so a second batch on the key overwrote the first's. Each parked batch now keeps its own payload until it leaves. This predates the build, and the hold made it common.
- **The release decides every transaction the hold kept at once, not each as it leaves.** The tab is then at the catch-up's moment, which is the moment a decided transaction carries. A transaction parked behind a write sent before the hold is decided then, and settles once that write's answer frees its key. Deciding at leave time would read the tab after that answer, against a copy newer than the moment it carries.
- **Limb 6 is retired, and its version check is still red-able.** Its put now waits for the catch-up's step, so A's own commit no longer lands while a message is put off. `tab-at-one-moment` limb 2 reds the same check (`no-version-check` below). C6 now cites both limbs.
- **The criterion named the new limb 9, which Phase 4 had already used.** It is limb 10.

**Retro.**
- Limb 10's first run failed on its own instrument. The note marking the step read A's store version of `h`, which stays at A's pending edit (DI5). It now reads whether A's list holds B's big Chat, which only the catch-up's step brings.
- Limb 10's second run found the parked-key defect. Every lane test had passed, because none parked a transaction behind a busy key with another key of it free. The two lane tests that now do were written after the scenario failed.
- A restore's random wait holds writes as well, since the catch-up it sends puts messages off from then.

**Close-out.**
- ADR-005 § *What the client does with each answer* gains both of this task's changes to the client. No later phase changes it.
- `api-reference.md` § *TransactionRefusedError* waits for Phase 6, as the task file says.

**Mutations run** (`scripts/mutate.mjs`, each CAUGHT on the assertion named). In the frontend lane, `debounce.test.ts`:
- `hold-not-in-cansend`, the hold left out of `canSend`: sends no write while held.
- `hold-suspends-timers`, the hold suspending in-flight timeouts as a disconnect does: a write sent before the hold keeps its timeout.
- `decide-sent-writes`, the release deciding open batches too: a write sent before the hold is left to its answer.
- `release-ignores-decide`, the release sending what it was asked to decide: a batch the release decides settles unsent.
- `decided-ignores-busy-keys`, a decided batch leaving while its key is busy: a batch parked behind a write sent before the hold.
- `explicit-at-park`, the key's payload set when a batch parks: two batches parked on one key.
- `reconnect-sends-held`, a reconnect sending while held: a reconnect while held sends nothing.
- `stop-keeps-hold`, a stop leaving the hold on: a stop sends what the hold kept.
- `release-sends-parked-keys`, `reconnect-sends-parked-keys` and `edit-sends-parked-key`, each path sending a parked transaction's key alone: the matching test of a parked transaction leaving whole.
- `drop-edit-while-parked`, the edit made while a transaction waits dropped: the edit is sent after it.

On the running stack (`drive.ts`), `stale-write-catches-up` limb 10 unless named:
- `l10-carry-none`, no `latestMoment` on a decided transaction: the decided put of `h` must carry the catch-up's moment.
- `l10-send-during-wait`, the hold never set: A must send no transaction until the catch-up's step.
- `l10-send-all-after`, the release deciding nothing: no transaction frame may name `h` alone.
- `l10-each-op-alone`, a transaction decided only when every op of it is stale: `e` must end `sibling-refused`, and it ended a conflict. The criterion named a frame naming `h` and `e`, and none went out: a later catch-up, which the host's refusal of `h` and `k` started, decided the transaction once A's own put of `e` had made `e` stale too. The first run had `expect` set to the criterion's line, so it reported REFUSED; the rerun with the line it reds on reported CAUGHT.
- `l10-decide-unheld`, a transaction decided with an op on a resource the tab does not hold: one transaction frame must name `h` and `k`.
- `l10-release-sends-parked`, the release sending a parked transaction's key alone: no transaction frame may name `k` alone.
- `no-version-check`, the version check in `#planResource` removed: `tab-at-one-moment` limb 2, the check limb 6 drove.

**Suites.** `apps/nebula`'s passed. `packages/resources` failed once, then passed on a rerun with nothing changed, so it is a flake. The test was "reads the tree again for a call made after the refusal, and once read, reads it no more" in `client-resources.test.ts`. It ended in a `TimeoutError` from its own 500 ms wait, and it makes no write. It passed alone three times too.

**Sweep.** `drive.ts all --fast` passed every scenario it ran, with `redeploy-strands-no-client` parked as it always is, in 31.7 min. No flake.


### Phase 6

**For the human.**
- **The host never answers a Client's close frame, so a socket the Client closes stays half open.** `catch-up-keeps-failing` saw A's real socket still open 10 s after the stop. `ScopedMeshDO.webSocketClose` hands the close to `ClientGateway.socketClosed`, and neither calls `ws.close`. Cloudflare's docs say a hibernatable socket must reply with `ws.close()` in `webSocketClose()`, even with `web_socket_auto_reply_to_close` on, and `raw-comm.md` § *Hibernation WebSocket API* says to echo the code. This predates the build, and `disconnect()` meets it too. The build does not fix it, and the scenario asserts the Client's own close, code 1000 and reason `OutOfSyncError`. It is proposed as a follow-up.
- **A catch-up that succeeds and brings no copy of a refused resource ends the op `infrastructure-error`, now for good.** That branch in `conflict-outcome.ts` was a TEMP waiting for this phase. A failed catch-up never reaches it now, since it is tried again until the Client stops. What remains is a host that refused a write at an id it holds nothing at, and no handler can merge against that.
- **`disconnect()` and the protected stop share one teardown, `#tearDown(reason)`.** The stop closes the socket with the Error's name as the reason. The host-deleted path now stops through the protected stop.
- **The "keep the fallback" mutation reads the queries the run asks, not `run.entries`.** Every cause of a catch-up now names every query the tab holds (`everything`), so the old line, which read `run.entries`, read nothing in this scenario.

**Retro.**
- **The scenario's first run failed in limbs 1 and 2, each on its own instrument.** In limb 2, the stall still holding the old socket's answer held the new socket's frames too: a stall belongs to the log, not to a socket. At the drop, a stall that never starts now takes its place. In limb 1, the wait for the real socket's close timed out, which is how the half-open socket above was found.
- **A mutation that only detached the socket's handlers at the stop survived in both mesh lanes.** The close handler's own guard, `this.#ws !== thisWs`, drops a close of the old socket anyway. The mutation that reds removes both.
- **The frontend test stayed `connecting` until its scripted socket sent a `connection_status` frame**, since a Client is connected only once its host says so.
- **The baseline test passed while it failed to type-check.** Its admin's put carried a `typeName` that the `write` helper's type refuses, and vitest does not type-check. The phase's `tsc` run found it.

**Close-out.**
- The TEMP fallback in `#runCatchUp` is gone, and so is the TEMP in `conflict-outcome.ts`.
- `api-reference.md`'s `TransactionRefusedError` section now lists `latestMoment`, as Phase 5's notes said it would. It also gains the `OutOfSyncError` row and the stop in the offline-write bullet. `resources.md`, `coding-your-ui.md` and `lumenize-client.mdx` say when a waiting write ends and what `stoppedWith` holds. `npm run test:doc` passed, and `platform-embed.ts` was regenerated.

**Mutations run** (`scripts/mutate.mjs`, each CAUGHT on the assertion named). In `packages/mesh`'s Node lane, `mesh-client.test.ts`, and browser lane, `wake-up-browser.test.ts`:
- `stop-is-stopwith-alone`, the protected stop calling `#stopWith` alone: the stop must close its socket, in both lanes.
- `teardown-not-on-purpose`, the teardown leaving `#stoppedOnPurpose` unset: an `online` event may not open a socket for a stopped Client.
- `old-close-reaches-handler`, the handlers left attached and the stale-close guard removed: a close of the old socket may not schedule a reconnect, in both lanes. `stop-keeps-close-handler`, the handlers left attached alone, SURVIVED, as the retro says.
- `no-config-onstopped`, the config's `onStopped` never called: the told list lacks `config:OwnStop`.

In the baseline lane, `catch-up-failures.test.ts`:
- `count-only-timeouts`, a refused page not counted: the refused write must reject with the stop's Error.
- `stop-at-first-failure`, the limit set to 1: the write must end as a conflict once a try succeeds.

In the frontend lane, `stopped-with.test.ts`:
- `write-from-login-and-deleted-alone`, `stoppedWith` written from `onLoginRequired` and `onHostDeleted` alone: the store must hold the Error the Client stopped with.
- `keep-on-reconnect`, `stoppedWith` kept on a reconnect: a Client connected again must report no stop. Its first run had a `// MUTATION` comment swallow the rest of the statement and reported REFUSED; the rerun reported CAUGHT.

On the running stack (`drive.ts catch-up-keeps-failing`):
- `reset-each-try`, the count set to zero as each try starts: limb 1, three failed catch-ups must stop the Client.
- `keep-fallback`, a failure reading again every query the run asks: limb 1, A must read no query after a failure. Its first run SURVIVED, because the scenario counted only `query` and `querySnapshots` as reads, and a query's first page is a `subscribeQuery`. The scenario now counts both subscribes, and the rerun reported CAUGHT.
- `stopwith-alone`, the protected stop calling `#stopWith` alone: limb 1, the stop must close A's socket.
- `reset-on-reconnect`, the count set to zero on a reconnect: limb 2, one catch-up after the reconnect must stop the Client.
- `keep-after-success`, the count left after a catch-up succeeds: limb 3, two failures after a success must leave the Client running.

**Suites.** `packages/mesh`, `packages/resources` and `apps/nebula` each passed whole. No flake.

**Sweep.** `drive.ts all --fast` passed every scenario it ran, with `redeploy-strands-no-client` parked as it always is, in 31.2 min. No flake.

### Phase 7

**The deployed-only paths.** Each branch on `HARNESS_TARGET_URL` was read against what a Client now hears back. None reads a stale refusal, a catch-up's answer or a subscribe's moment. `drive.ts`'s account sweep and the shared app's cleanup make no Resources write. `connectDriver`'s `onTree` subscribes to the tree and reads it through `orgTree.getState()`. The scenario branches skip a limb, choose a timeout, or read a deployed login.

**Backlog.** In `tasks/roadmap-backlog.md`, RM231 is deleted. RM222's *Why* now rests on DI6, since a tab puts off its messages from a host for each first read there. RM70's sub-bullet now names this file as where a tab stays in step with the Resource Events revision. `npm run audit:roadmap-ids` passed.

**The scenarios for the deployed pass.** The criterion's list, and the scenarios Phase 1's rename touched:
- `account-and-app-names`
- `anyone-reads`
- `four-party-chat`
- `host-rule`
- `passage-not-dominion`
- `post-edited-mid-turn`
- `query-by-filter`
- `studio-shows-names`

### Panel

**Fixed.** Each fix has its own commit.
- **An `ifUnchangedSince` must be a moment as the host gives one.** The ordered check let a moment without its milliseconds, `2026-12-07T15:04:49Z`, pass a resource that changed at `…49.550Z`, since a string compare puts `Z` after `.`. `assertOpFields` now refuses an `ifUnchangedSince` that does not match `MOMENT_SHAPE`, with `InvalidArgumentError`. `MOMENT_SHAPE` moved to `snapshots.ts`. `each-transaction-gets-one-moment` limb 15 names such a moment.
- **A denial from after a subscribe's answer outlasts the join.** `#planAnswers` runs after the step's messages, so it replaced a later denial with the answer's snapshot. The step now records each denial's moment in `deniedAt`, and the join skips an answer older than it. `tab-at-one-moment` limb 3 arranges that order with a stall.
- **A catch-up does not patch the tab's copy of its own commit** (D21). `own-commit-copy.test.ts` uses a type with a `@default` field, which the shared app's types lack, so it runs in the vitest-plugin lane.
- **A resend made while writes are held waits for the release.** `resubmitTogether` sent at once. It now keeps the batch in `heldResends`, and the release decides it or sends it. A stop or `dispose` sends it.
- **`dispose` sends each parked batch:** one the hold parked at once, and one parked behind a write in flight once that write settles.
- **No subclass can take over the 4410 stop.** The host-deleted close called the protected `stop`. It now calls the private `#stopForGood`, which `stop` calls too.
- **The failure count starts afresh after a stop.** `onStopped` sets `#catchUpFailures` to zero, so a page that connects again by hand counts its own failures.
- **Comments and docs the build made false.**
  - The reaper's comments in `resources.ts` and `subscriptions.ts` now say a catch-up that lands before the reaper writes no row, so the reaper drops it.
  - The comments on `TransactionRefusedError` and both `latestMoment` fields now name the tab's moment too, for a transaction the tab decided unsent.
  - These now say what the code does: `actUnderClaimsOf`'s JSDoc, the subscribe JSDoc in `client-resources.ts`, the write queue's reasons for a stop, and `stallSocket`'s docstring.
  - `coding-your-ui.md` says a page on the new version catches up. It and `api-reference.md` say a flush waits while the page catches up.
  - ADR-005's *Evidence*, RM222's link for DI19 and `resource-history-r2.md`'s refusal shape are corrected.
- `tab-at-one-moment` limb 1 checks its fixture before the code: x is in none of A's lists, and the answer arrived before the catch-up.

**Mutations run.** Each was CAUGHT, matched on the assertion's own message.
- `no-moment-shape`, dropping the `MOMENT_SHAPE` check: limb 15.
- `answer-over-denial`, dropping the `deniedAt` skip: limb 3.
- `name-own-commit`, naming an own commit's version in the catch-up: the first catch-up's check.
- `keep-own-commit`, dropping the same-version replace: the second catch-up's check.
- `held-resend-sent` and `resend-not-asked`, sending a kept resend at once or releasing it without asking: the held-resend test.
- `dispose-no-parked` and `dispose-parked-once`, dropping either `leaveFreeParked` call: the dispose test.
- `overridable-stop`, calling `this.stop` on a 4410: the subclass test in `mesh-client.test.ts`.
- `count-survives-stop`, dropping the reset in `onStopped`: the reconnect test in `catch-up-failures.test.ts`.

**Recorded, not fixed.** Each is narrow, and no lane arranges it on demand.
- A join that skips an answer, because the step holds a later version, never marks the subscription answered. A later denial then fires no `onChange`. Calling `#applyReadable` for each answered attempt in `#applyStep` would close it. The frontend lane's MockClient plans no steps.
- When a catch-up's step leaves `readAgain`, `#applyStep` keeps the older `#moment`, and `#decideHeld` gives a decided transaction that moment as `latestMoment`. A second Save naming it is refused again. Deciding only when the moment moved would close it.
- An answer joins a step whose head message stopped to start a catch-up, so the resource is at a later moment than the lists until the catch-up ends. A first read's join does the same.
- `#restoreWaiting` is one boolean, so a second restore inside the spread can see writes released early.
- A catch-up whose wait times out inside the spread after a reconnect past grace counts as a failure, though a disconnect ended it.
- `catch-up-keeps-failing` limb 1's check that no socket opens for 10 s cannot fail live, since the host never answers the Client's close. The mesh lanes carry that property.
- `resubscribe-when-lost` limb 6 counts `catch-up answered` lines by arrival. Deployed, a late line from an earlier catch-up can satisfy its wait. Its second half still discriminates.
- Two `@skip-check` blocks in `api-reference.md` had only a field renamed: `OperationDescriptor` under *ops shape* and `ConflictPending` under *Handler bindings*. The first could point an `@check-example` at the client's op type.
- `stallSocket` lets frames overtake those a replaced stall still holds. `catch-up-keeps-failing` sets a stall while another holds, so the helper keeps that and its docstring says so.

**For the human.**
- **The reaper race in Phase 4's first bullet is carried to a follow-up, and this build changes nothing for it** (Larry, 2026-12-09: *"Yes, close it"*). The panel found three comments claiming a catch-up that lands first keeps its row. They now say it does not, and they stay so. The follow-up is drafted next. It replaces `catchUp`, the subscribe by id and `subscribeQuery` with one batch `subscribe`. That call brings each member up from one moment for each host, and gaps are noticed for the whole tab instead of for each query. Every subscribe then writes its subscription row, so the race goes.
- **D20 and D21 are mine,** made on the panel's findings.
- **`mesh.md`'s reaper example still says a re-subscribe that lands before the reaper keeps its row,** though a reported loss sends a catch-up now. It stays as it is: the follow-up's batch `subscribe` writes its row, which makes the sentence true again (Larry, 2026-12-09).
- **The `live-scenarios.md` rule on stalls,** approved 2026-12-08, is still only in the side-session notes, as `live-scenarios-hold-rule.md`.

### Close-out

**Closing suites,** each after the last source edit:
- `packages/mesh`: 85 files, 1166 tests passed, 4 skipped.
- `packages/resources`: 21 files, 418 passed, 1 skipped.
- `apps/nebula` `npm test`: 160 files passed, 1 skipped; 1704 tests passed, 2 skipped.
- `apps/nebula` `chromium` and `ui-smoke`: 15 files, 43 tests passed.

**Closing sweep.** `drive.ts all` passed 93 of 94 in 57.9 minutes, with two scenarios parked as always. `cast-from-a-tab` failed to boot, `bind(): Address already in use`, and passed on `--rerun` with nothing changed. It is a flake of the stack's boot.

**Deployed pass.** `deploy-test.sh` matched HEAD, `3b42189`. The 17 scenarios this build wrote or touched passed but one, `query-catches-up`. Its limb 2 failed with each Chat listed twice: the tail and Workers Logs each delivered the page's `catch-up answered` line, and the limb counted lines by arrival. Limb 2's other count and limb 3's did the same. The limb predates this build. The scenario now keeps each line once, known by when it was logged, its client and the id or query it names. A mutation that subscribes again once the catch-up succeeds still reds limb 3's count. The fix is commit `86c7b18`, and the scenario then passed deployed against the same deploy. Row RM328 would drop a second copy for every scenario.

**Workers Issues** since the pass began, 2026-12-09T17:24:55Z: only `scope-deleted`, which `scripts/issues.mjs`'s header lists as standing, and scanner traffic. No new issue.

## Phase Retro

1. **What did we learn?**
   - **Each major the verifier panel found sat where no fixture had the dangerous shape.** The shared `/live` app's types carry no `@default` field, so the tab's copy of its own commit always matched the host's. Every moment a test named came from the host, so each one had its milliseconds. No limb put a denial between a subscribe's answer and the catch-up. Every suite and the sweep passed over all three.
   - **Moving a check from equality to order changes what a malformed value does.** Under equality, any string that was not the version conflicted. Under order, a moment written without its milliseconds passed a resource that changed later in the same second. The bound refused strings that sort after the host's latest moment, and nothing refused one that sorts between two real moments.
   - **The order in which a step plans its parts decides which state wins.** Planning a subscribe's answers after the step's messages let an older answer replace a later denial.
2. **What did we struggle with?**
   - **A comment a phase rewrote kept the claim the phase removed.** Phase 4 rewrote the reaper's comments and kept the sentence that a subscribe landing first keeps its row, which its own change made false. The panel found it in three places.
   - **A phase's change made comments false in files it did not touch.** The panel found them on `TransactionRefusedError`, the subscribe JSDoc, the write queue's reasons for a stop and `stallSocket`.
   - **A mutation that made a tab's step loop spin held a sweep overnight,** since `drive.ts` sets no limit on a scenario's time.
3. **Did any tests fail unexpectedly?**
   - **Phase 1:** tests that named a UUID as a stale version met the bound, since such a string sorts after any moment.
   - **Phase 2:** the `--fast` sweep failed `resubscribe-when-lost` and `push-survives-token-lapse` while every vitest suite passed. `#planResource` skipped a copy by id at the version a list patch in the same message had planned.
   - **Phase 5:** limb 10 found a transaction parked behind a busy key, which no lane test had parked.
   - **Phase 6:** the scenario's first run failed on its own instruments, and found the half-open socket.
   - **The closing sweep:** `cast-from-a-tab` failed to boot with `bind(): Address already in use`, then passed on `--rerun` with nothing changed. It is a flake of the stack's boot, not of this build's code.
   - **The deployed pass:** `query-catches-up` limb 2 read each Chat twice, since the tail and Workers Logs each delivered one line and the limb counted by arrival. The limb predates this build, and it passed every local run, where each line arrives once.
4. **Impact on follow-on work?**
   - **The follow-up that replaces `catchUp`, the subscribe by id and `subscribeQuery` with one batch `subscribe` takes the reaper race** (Larry, 2026-12-09). It also changes the code row RM326's windows sit in, and decides whether row RM325's scenario name still fits.
   - **New rows in [roadmap-backlog.md](../roadmap-backlog.md):**
     - RM323, the half-open socket.
     - RM324, a limit on a scenario's time.
     - RM325, `resubscribe-when-lost` limb 6.
     - RM326, the catch-up's narrow windows.
     - RM327, the two `@skip-check` blocks.
     - RM328, `debugLines` keeping each line once.
   - **[the-store-answers-in-values.md](../the-store-answers-in-values.md) builds next,** on `latestMoment` and `OutOfSyncError`.
5. **Process changes?** This session cannot edit `.claude/`, so each edit below waits for Larry or another session.
   - **`workflow.md` § *Symbol renames*:** widen the rule that every changed comment line is read to any comment a phase rewrites, read clause by clause against the new code. Phase 4's reaper comments are the case.
   - **`testing.md` § *Tests must be capable of failing*:** add a bullet. A check that compares by order needs a fixture that writes the same value another way, such as `…:49Z` for `…:49.000Z`, because values taken from the system under test all share one form.
   - **`.claude/skills/build-task/history.md`:** add a data point. The panel found majors after green suites and a green sweep, each a fixture in the safe shape or a comment in another file that the change made false.
   - **`live-scenarios.md`:** the rule on stalls Larry approved on 2026-12-08, which is in the side-session notes as `live-scenarios-hold-rule.md`.
