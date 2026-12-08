# A tab holds everything from a host as of one moment, and a stale write catches it up

**Status:** Pass 1, drafted 2026-12-07 for Larry's read, from his ask of the same day while answering Q11 of [the-store-answers-in-values.md](the-store-answers-in-values.md). It is built before that file, whose form and refused-write phases rest on it (Larry, 2026-12-07). It has no phases yet, and § *Criteria for the phases* holds what a phase must carry. On 2026-12-07 he answered Q1 from the MCP proposal's planned model, now D3, which settles Q4 too, then Q2, now D4, and Q5, now D5. Q3 fell to D4, as D6. No question is open, so the file waits for his full read and then Stage 1.

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q2 is the second question asked, wherever it sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code.
- `Q` is an open question, and `D` a decision.

A **tab** is one `NebulaClient`, as the code says. A **host** is the mesh node a tab subscribes at, such as a Star, and it has one timeline. The **tab's moment** is the moment everything it holds from one host is as of, such as `2026-12-07T15:04:50.588Z`. The MCP proposal calls it the moment a client is "caught up to".

## Objective

**A tab holds every resource and every query result from one host as of one moment. A catch-up moves all of them to a later moment in one step, and a write the server refuses as stale starts one.**

An example, with short moments for reading. A tab shows a form on deal `d1`, which it subscribes to by id, beside a list of open deals that holds `d1` and `d2`. Everything is as of `105`. Someone else closes both deals in one transaction, at `108`. The tab then saves the form.



| | `d1` in the form | The list of open deals | The tab's moment |
|---|---|---|---|
| Before the save | open, as of `105` | `d1`, `d2` | `105` |
| Today, after the refusal | closed, as of `108` | `d1`, `d2`, as of `105` | none |
| After this task | closed, as of `108` | empty, as of `108` | `108` |

Today's middle row lasts until the push for `108` is applied. That is at once when the push is next in line, and much later when the tab is holding messages for a read, or never when the push was lost.

## Context

The server already runs on one timeline. Each transaction commits at one moment, later than the node's latest (ADR-005), and one message carries everything that commit changes for a tab. The tab applies a message as one step, so two lists that hold one resource never disagree.

The MCP Resource Events proposal is moving the same way, in a revision that is planned and not yet built: `../resource-webhooks-on-events/tasks/events-carry-the-change.md`. Its model has these parts:

- **A client names several collections as one set, and the set is one subscription** (its D4). For us a tab's set is everything it subscribes to at one host. A host has one timeline and no two hosts share one, so a tab never has to split its set.
- **One moment's change reaches the set as one event,** which the client applies whole or not at all (its DI9). Our message for each commit is that event.
- **One sync catches up the whole set** (its DI10). The request names each member with the moment the client holds it at, and the result ends them all at one moment. A client that thinks it is behind, for any reason, runs this sync. It never catches up one member alone.
- **Where the gap is noticed is the server's choice.** The proposal's set has one `previousMoment`. Its § *Beyond this task* lets a server keep one last-sent moment for a collection where every subscriber is sent every event, and says Lumenize does.

An HTTP MCP interface over the whole Resources surface is coming, and it will catch a client up this way. So the tab should work the way that interface will.

A few things in the tab stand in the way:

- **B1. A conflict's snapshot goes into the store on its own.** `conflict-outcome.ts` calls `applyServer` with the snapshot the refusal carries, for each conflicted resource. No step is involved, so nothing else the tab holds moves with it.
- **B2. A resource subscribed by id has no moment.** Its subscribe's answer is applied when it arrives, through `applyResourceUpdate`, outside any step. A query's first read waits and joins with the messages held meanwhile, so no list joins at a moment another has not reached. A resource by id has no such wait.
- **B3. A catch-up brings forward only the queries known to be behind.** `#catchUp` names each such query with its own moment. Resources subscribed by id are not in it, and neither is a query that has not yet seen its own gap. So a catch-up can leave the tab at more moments than it found it.
- **B4. Each query keeps its own moment, and the tab keeps none.** `QueryEntry.moment` is compared with each push's `previousMoment`, which the server stores for each query in `QueryMoments`. `handlePush` logs a message's moment and keeps nothing of it. So the tab cannot say what moment it is at, and a write cannot name one.
- **B5. A lost message for a resource by id is never noticed.** A query's push names the moment before it, so the tab sees a gap. A resource's entry in a message names nothing.

The sections that follow say what the change must achieve, what exists and what becomes of it, the contract the phases will be written to, and the questions that are Larry's.

## Goals

1. **A page never shows one host's data at two moments.** Today a refused write does that (B1), and so does a subscribe by id that answers while a list waits (B2).
2. **A refused write leaves the tab knowing what the server knew.** Today the tab learns the conflicted resources only. A handler that merges, or a person who presses Save again, decides against a store that is part old.
3. **A tab can say what moment it is at.** A form's second Save names the refusal's `latestMoment` (DI7). That is honest only if the tab has been brought to that moment.
4. **The tab catches up the way an HTTP client will.** One request brings everything a client subscribes to forward from one moment, so the browser and the MCP edge share the server's code path.
5. **A commit costs no more storage writes than today.** Writes dominate a Durable Object's bill, and a message can go to many tabs. D3 keeps it.

## Relationships

- **Gates:** [the-store-answers-in-values.md](the-store-answers-in-values.md). Its form's second Save names `latestMoment` (its D21), and its refused write adds a toast at the ends DI3 changes.
- **Kept in step with:** `../resource-webhooks-on-events/tasks/events-carry-the-change.md`. Its Goal 6, D4, DI9 and DI10 are a set of collections that move together, which is what a tab holds from one host.
- **Touches:** `tasks/roadmap-backlog.md`, row RM70, which says how Mesh's subscribe might adopt the MCP conventions.
- **Amends:** ADR-005, which is Proposed. § *A stale write fails* is reworded to DI7. § *What the client does with each answer* has a handler receive the server's snapshot with the refusal, which DI3 changes.

## Current state

Built already:

- **One message for each commit, applied as one step** (`#sendMessages` in `resources.ts`, `#drain` and `#applyStep` in `client-resources.ts`). **Carried unchanged.**
- **The catch-up** (`doCatchUp`, `#catchUp`, `#planCatchUp`, `CatchUpPage`). One request names several queries, each page ends at the end of a moment, and the tab holds every message until the last page. **Adapted:** it names everything the tab holds, resources by id included, and its pages are applied together (DI2).
- **A query's first read** (`#firstRead`, `#planJoin`). It reads as of one moment and joins in a step with the messages held meanwhile. **Carried unchanged,** and a subscribe by id joins the same way (DI4).
- **Each query's moment and its `previousMoment` check** (`QueryEntry.moment`, `QueryMoments`, `#planMessage`). **Carried unchanged** (D3). The moment is also what a catch-up names for that query.
- **The conflict path** (`resultOfOp`, `endUseServer` and its siblings in `conflict-outcome.ts`). A refusal carries each conflicted resource's snapshot, and the engine applies it and hands it to a handler. **Adapted:** the refusal carries no snapshot, the catch-up brings it, and a handler runs after it (DI3).
- **Holding a push while a write is pending** (`notifyFanout`). A push for a resource with an unsent or unanswered edit waits for that write's answer. **Carried unchanged.**
- **The version check** (`OperationDescriptor`, and the conflict check, the pre-check, `#recognize` and `#successorOf` in `snapshots.ts`). A put, move or delete names its resource's version as `ifValidFromMatches`, and the server refuses it unless that is still the current one. **Adapted** to DI7.
- **The reconnect paths** (`#afterReconnect`, `#restoreSubscriptions`). A tab the host dropped subscribes to everything again. **Adapted:** it catches up from the tab's moment in one request.

Missing:

1. The tab's moment, kept for each host the tab subscribes at.
2. A catch-up that covers everything the tab holds from that node.
3. A refused write that starts a catch-up and waits for it.
4. A subscribe by id that joins in a step.
5. A write that names a moment, and a refusal that carries the node's latest.

## Design intent

- **DI1. A tab keeps one moment for each host, and everything it holds from that host is as of it.** Each step moves the moment: a message to its commit's moment, a catch-up to its last page's moment, a first read's join to the later of the two. `store.lmz` does not show it to a page.
  - **C1.** A commit that sends a tab no message changed nothing that tab holds. So a tab at `105` that is sent nothing for `106` and `107` is also as of `107`. This rests on `#sendMessages` sending every tab each query result and each resource by id that a commit changed for it. Unchecked for a grant change, which sends a message at the host's latest moment.
- **DI2. A catch-up names everything the tab holds from the host, and ends it all at one moment** (D3). The request names each query with the moment the tab holds it at, and each resource by id with its `validFrom`. The page carries a patch for each query that changed and the snapshot of each resource that changed. The tab holds every page, and every message that arrives, and applies them as one step when `hasMore` is false.
  - **Each member names its own moment because the tab's moment can be wrong for one.** Say the push that moved a query at `105` never arrived, and a message for another query moved the tab to `107`. A catch-up from `107` would skip the change at `105`. Named from `100`, where the tab holds that query, it brings it.
  - **Anything that says the tab is behind starts one:** a push whose `previousMoment` is later than its query's moment, a message that carries moments alone, a reconnect the host reports as a loss, and a write refused as stale (DI3). No path catches up one query or one resource alone.
- **DI3. A write the server refuses as stale starts a catch-up of the whole tab for that host, and waits for it** (D4). The refusal names each resource that changed and carries `latestMoment`. It carries no snapshot. The tab catches up until its moment for that host is `latestMoment` or later. Only then does a conflict handler run, or `transaction()` reject. So a handler merges against the store as the server had it, and a second Save names a moment the tab is at.
  - **The catch-up also names each refused resource the tab does not subscribe to,** with the moment its op named. A transaction can write a resource the tab read once, and the handler needs its current snapshot too.
  - **A resource deleted since the tab read it counts as stale.** The refusal names it and carries no tombstone, and the catch-up brings the deletion.
  - **Only that host's subscriptions catch up.** A tab can subscribe at more than one host, and each has its own timeline and its own moment in the tab.
  - A refusal for permission or validation starts none. The tab is not behind in those.
  - **C2.** A catch-up holds every message until its last page, so the push for the conflicting commit cannot be applied halfway through. Checked: `#catchUp` adds itself to `#holds`, and `#drain` applies nothing while `#holds` has an entry.
- **DI4. A subscribe by id joins in a step, as a first read does.** Its answer names the moment it was read at. It waits while a read or a catch-up is under way, and joins with the messages held meanwhile.
- **DI5. The tab's own committed write is the one thing it holds ahead of its moment.** A write that commits at `109` shows at once, while the tab is at `108`. The message for `109` then moves the rest. This is today's behavior, and the MCP proposal's writer does the same.
- **DI6. Each path that changes what the tab holds runs as a step, in the order it was queued.** These are a message, a catch-up page, a first read's join, a subscribe by id's join and a reconnect's catch-up. A read or a catch-up under way holds the messages behind it. A second catch-up asked for while one runs joins it, as today.
- **DI7. A write names a moment, and the server refuses it when the resource changed after that moment** (D1). Today a put, move or delete names its resource's version as `ifValidFromMatches`, and the server refuses it unless that version is still the current one. The field becomes `ifUnchangedSince`, after HTTP's `If-Unmodified-Since`. The server refuses the op when the resource's current `validFrom` is later than the moment named. Example: a put naming `2026-12-07T15:04:50.588Z` commits on a resource last written then or earlier.
  - **A resource's own version is still a moment to name.** It is the earliest one that passes, and it gets the answer the old check gave. So the store keeps naming each entry's `validFrom`.
  - **A refusal carries the node's latest moment as `latestMoment`,** one value for the whole transaction, on the Error that `transaction()` rejects with. A refusal names every resource that changed. So a resource it does not name is unchanged up to that moment, and a second Save names it for every op.
  - **The server refuses a moment later than its own latest,** so no write names the far future to skip the check.
  - **A repeat is still recognized.** The server looks for the snapshot that followed the one current at the moment named, and compares the two as ADR-005 says.
  - **`actUnderClaimsOf` keeps its equality.** It names one snapshot to act under, which is no precondition of a write.
- **DI8. While a catch-up runs, the tab sends that host no write, and afterwards it settles what it can without sending** (D5). A write queued meanwhile stays queued, as one does while the tab is disconnected, so nothing typed is lost. A catch-up can take several pages, and the writes wait for the last.
  - **After the last page, each write not yet sent is checked against what the tab now holds.** If its resource is at a later `validFrom` than the write names, the server would refuse it as stale. Versions only move forward, so that cannot change. The write goes down the conflict path at once, as if the server had refused it, and is never sent.
  - **Every other queued write is sent.**
  - **A write already sent is not checked this way.** A later version of its resource may be its own commit, so only the server's answer can say.
  - **The page shows nothing for a catch-up.** No spinner covers it, and `store.lmz` gains no value for it.

## Constraints

- **ADR-003.** The tab awaits the catch-up's answer with `callAsync`, which only a Client may do. No node holds a Promise for it.
- **ADR-005.** Recognition of a repeat comes before the conflict check, so a resent write that landed is told it committed and starts no catch-up.
- **ADR-026.** `transaction()` still rejects for a conflict whose retries ran out. DI3 changes when, not whether.
- **ADR-008 and the orgTree.** A catch-up checks each query and resource as a subscribe does. A person shut out since the tab's moment is told the node, as a push tells them today.
- **`durable-objects.md` § *SQLite write-cost optimization*.** Goal 5 holds the design to today's writes for each commit.

## Beyond this task

- ⚠️ Design consideration: once a tab can say its moment, a write could name that moment for every op, in place of each entry's own `validFrom`. The store keeps naming each entry's version for now, since that is right even for a resource read once and never subscribed.
- ⚠️ Design consideration: the HTTP MCP edge will call the same catch-up with a client's `from`. Its request should name nothing a browser tab alone knows.
- ⚠️ Design consideration: a page could show that it is behind, from the tab's moment and a refusal's `latestMoment`. Nothing here needs it.

## Open questions

None are open. Q1 to Q5 were answered, and § *Decisions* has the answers.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | A write names a moment as `ifUnchangedSince`, the server refuses a resource that changed after it, and a refusal carries the node's `latestMoment` (Larry, 2026-12-07, answering Q11 of the-store-answers-in-values). | Keeping the equality check and adding the latest moment: a second Save naming it fails for every resource that did not just change. Making the switch later: the store's form is the first thing built on moments, and it would be one more thing to change then. |
| D3 | A gap is still noticed for each query, as today, and a catch-up is always the whole tab's. Its request names each member with its own moment (Larry, 2026-12-07, from the MCP proposal's planned model; was Q1, and settles Q4). | A chain for each tab, the proposal's default: the server stores a moment for each tab, so a commit that sends 100 tabs a message writes 100 rows where it writes 1 today. No chain, trusting the socket's order: an HTTP client has no socket. A request that names one `from` and lets the server read its own subscription rows: the tab's moment can be wrong for one member (DI2), and a tab the host dropped has no rows. |
| D4 | A refusal for a stale write carries no snapshot and no tombstone. It starts a catch-up of the whole tab for that host, which brings them (Larry, 2026-12-07; was Q2). The tombstone is Claude's reading of the same answer. | Keeping the snapshot for a resource the tab does not subscribe to: a second way for the server's copy to arrive, and outside the step the rest arrives in. The catch-up names such a resource instead (DI3). |
| D5 | While a catch-up runs the tab holds its writes to that host, then settles each unsent one it can locally, and the page shows nothing (Larry, 2026-12-07; was Q5). That such a write goes down the conflict path, and that a write already sent is left to the server, are Claude's reading. | A spinner over the page: most catch-ups end before a person could act, so it would flash. A spinner only after a short wait: a timer and a value in `store.lmz` for a case the held writes already make safe. Sending the queued writes and letting the server refuse them: a round trip for an answer the tab already holds. |
| D6 | The catch-up after a refusal is a call of its own, which D4's "it starts a catch-up" already says (was Q3). | The refusal carrying the first page: it puts a catch-up's permission checks and paging inside `transaction`. |
| D2 | This file is built before the-store-answers-in-values, and DI7 moved here from it (Larry, 2026-12-07). | The other order: that file's form would name a moment its tab had not been brought to, and its refused-write phase would edit ends that DI3 then changes. |

## Criteria for the phases

Settled, and written while it was decided. The phase that builds DI7 carries each of these:

- `grep -rl "ifValidFromMatches" packages apps website/docs docs/adr --exclude-dir=node_modules --exclude-dir=.artifacts --exclude-dir=dist` prints nothing. On 2026-12-07 it prints 76 files.
- A baseline test writes one resource, then a second one later. A put on the first that names the second's `validFrom` commits.
- A put naming a moment before its resource's current `validFrom` is refused as a conflict. The Error's `latestMoment` is the node's latest moment, and the same put naming it commits.
- A transaction puts two resources, and someone else changed one of them. The refusal names that one alone. The same transaction naming `latestMoment` for both ops commits.
- A put naming a moment later than the node's latest is refused, and writes nothing.
- A put commits after naming a moment that is no snapshot's `validFrom`. Sent again unchanged, it is answered `committed` at the first moment, and the resource has no further snapshot.
- `each-transaction-gets-one-moment` passes, with the rest of `drive.ts all --fast`.
- **Mutations:** putting the not-equal check back reds the first baseline test. Leaving `#successorOf` on an exact match reds the repeat's test. Dropping the bound reds the test of a moment later than the node's latest.
