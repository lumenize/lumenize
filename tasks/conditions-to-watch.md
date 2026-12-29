---
reading_mode: register
---

# Conditions to watch

**What this file is.** The conditions in the running system that someone should be told about when they occur, because each one means a decision we deferred has come due. It was started on 2026-11-29 at Larry's request. A row says what the condition is, why it matters, how it can be read today, where the line is, and what we do when it is crossed.

**What it is not.** A backlog row's **Trigger:** that reads "seen in a session", such as a stuck invite or a host-node reset, stays in [roadmap-backlog.md](roadmap-backlog.md) with its row. Those are noticed by a person at the moment they happen. The rows here are quantities and signals that nobody sees unless something reads them.

**Conventions.** Each row carries an ID, `W` and a number, assigned in the order rows were added and never reused. W3 is the third condition added, wherever it sits. A row leaves when its condition can no longer occur, and its number is not given to another.

**Most of these have no reader yet.** A row says so where that is true. Building the thing that reads them and tells someone is its own work, and the first row is the one that most needs it.

**How they will be read** (Larry, 2026-11-29). Some are reported by each Durable Object when it starts, to one central place. The others are queries run on a schedule over Workers Logs. Between them these may cover every row. What the central place is, and how a crossed line reaches a person, are not decided.

## Storage

- **W1. How fast a tenant is filling its Star.** Larry's first worry of all of these (2026-11-29).
  - **Why:** a Durable Object holds 10 GB and no more, and reaching it is an outage for that tenant, not a warning. Every committed write keeps a full snapshot, so a Star grows with every change and never shrinks. The time-series cube ([rm28-time-series-cube.md](rm28-time-series-cube.md)) will add its cells to the same Star.
  - **How to read it:** `ctx.storage.sql.databaseSize` inside the Star. Nothing reads it yet. The shape Larry sketched on 2026-11-08 is that each Star logs its size when it starts and a query over Workers Logs finds the large ones. The rate matters as much as the size, so the log line should let two readings be compared.
  - **The line:** 1 GB, a tenth of the limit, or a rate that reaches 10 GB within a year.
  - **What we do:** open the bound that [on-hold/resource-history-r2.md](on-hold/resource-history-r2.md) defers: moving old snapshots to R2, compaction, or both. The cube task's D9 keeps all history on the host, so that work must first say how old ticks are computed.
  - **Where it came from:** [roadmap-backlog.md](roadmap-backlog.md), row RM175.

- **W2. How fast the Registry is filling, and how hard it is being hit.**
  - **Why:** the Registry is a global singleton, so it has the same 10 GB limit with every tenant's identities in it, and one object's request ceiling ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md) has the measurements).
  - **How to read it:** its `databaseSize`, and its request rate in Workers analytics. Nothing reads either yet.
  - **The line:** the same tenth of each limit.
  - **What we do:** move its storage to Postgres (Larry, 2026-11-29). That is why this one worries him less than W1.
  - **Related:** [roadmap-backlog.md](roadmap-backlog.md), row RM285, is a per-`sub` limit, whose trigger is a looping client's traffic showing in the Registry's load.

- **W3. A written row added to a path that runs on every request or every wake.**
  - **Why:** row writes dominate the storage bill, and a change that adds one to a hot path leaves every test green while the bill grows with usage.
  - **How to read it:** `node scripts/do-queries.mjs --worker <name>` ranks every SQL statement by its share of the bill, from Workers Traces. It is run by hand.
  - **The line:** a statement that was not near the top of the last run and now is.
  - **What we do:** find the change that added it and remove the write.

- **W4. How much of a Star the time-series cube's cells take.** Not built yet.
  - **Why:** [experiments/tick-fill/RESULTS.md](../experiments/tick-fill/RESULTS.md) measured 56 MB for one chart definition's year of daily ticks on a host with small nodes. Charts are expected to stay under about 20 ticks, where the same definition is about 2 MB, and definitions nobody reads are deleted (the cube task's D18). This row is the check on both expectations.
  - **How to read it:** the size of the cells table against the Star's `databaseSize`, logged with W1's line.
  - **The line:** cells passing a tenth of a Star's size.
  - **What we do:** move the cells off the host, which the cube task's DI8 keeps possible, or shorten how long a definition is kept.

## Correctness of an answer

- **W5. A measure whose values are too close together, next to their size, for its percentiles to be told apart.** Not built yet.
  - **Why:** a cube cell holds a measure's values in a sketch whose error is 1% of each value. Values near 1000 that vary by 1 all land in one bucket, so every percentile returns nearly the same number ([experiments/values-sketch/RESULTS.md](../experiments/values-sketch/RESULTS.md)).
  - **How to read it:** the cube task's D20. When a rolled-up cell that has become a sketch occupies only a handful of buckets, the host logs it with the definition, the measure and the cell's mean, standard deviation, `min` and `max`, and marks that cell's percentiles in the answer.
  - **The line:** any occurrence on a real measure.
  - **What we do:** add the per-measure origin that the cube task holds in § *Beyond this task*. The first real occurrence is the consumer it is waiting for.

## Load

- **W6. More than about 100 subscribers on one resource or query, or a complaint of lag.**
  - **Why:** `lmz.broadcast` sends to every subscriber from the node that pushes, one call each. At 1,000 subscribers the last one waited about 5.4 s, deployed.
  - **How to read it:** nothing counts subscribers per resource yet.
  - **The line:** about 100.
  - **What we do:** build the broadcast tier, to the spec in [roadmap-backlog.md](roadmap-backlog.md), row RM99.

- **W7. How much CPU a chart's rollup takes.** Not built yet.
  - **Why:** a rollup merges one cell per node per tick, on the host, where it keeps other requests waiting. Merging cost about 10 µs for a 250-bucket cell and about 1 µs for a small one.
  - **How to read it:** the invocation's `cpuTimeMs` in Workers Logs for the rollup call.
  - **The line:** a rollup that takes more than a few hundred milliseconds.
  - **What we do:** keep whole rollups in a cache, which the cube task holds in § *Beyond this task*.

- **W12. How long a later page of a query takes on a large tree** (Larry, 2026-12-17).
  - **Why:** a first page takes its subtree from the tree the host holds in memory. A later page needs the subtree as it stood at the read's moment. When no node was written since that moment, one read of `idx_Snapshots_written` finds none and the tree in memory serves. When any node was written since, a grant or a rename included, `#treeAt` in `packages/resources/src/resources.ts` rebuilds the tree. It reads every current node from storage, parses each value and builds a whole view. It then puts back each node written since, as it stood. It does this on every later page of the read, so the cost follows the tree's size and not the nodes changed.
  - **How to read it:** nothing reads it yet, and nobody has timed it on a large tree. `experiments/query-subtree-and-catchup` builds a tree of 4,111 nodes and is the fixture to grow to 10,000, deployed. It timed the bound subtree, not the rebuild: an indexed filter cost 18 to 27 ms from one node to the root.
  - **The line:** a later page that takes more than a few hundred milliseconds, or a person who notices one.
  - **What we do:** one of the cheaper rebuilds Larry named. None is wanted before the line is crossed.
    - **Walk the tree held in memory.** Walk the query's subtree there, with the parents of each node written since read as they stood at the moment. Nothing then reads or parses a node that did not change. A write that changed no node's parents, a grant say, then changes no subtree, and today's tree serves.
    - **Build only the query's subtree.** This saves nothing for a query at the root, but on a large tree a query rarely starts there.
    - **Keep the tree's history in memory.** Each node, edge and grant keeps its latest version whole, and each earlier version as a diff on the next, linked through object prototypes. Larry built such a store before: it used little memory, and a lookup down the prototype chain cost far less than expected.
  - **What need not be watched:** the size of the subtree a query binds. It is one bound value read through `json_each`, so the limit of 100 bound parameters does not apply. A Durable Object's SQLite takes a string up to 8 MB, and a node id is a 36-character UUID, so about 200,000 nodes fit. A read through `idx_Snapshots_node` binds only the nodes from the cursor's node on, as that experiment recommended.
  - **Where it came from:** [a-deleted-resource-is-found-by-a-query.md](archive/a-deleted-resource-is-found-by-a-query.md). It was row RM346 of [roadmap-backlog.md](roadmap-backlog.md) until it moved here, the day it was written.

## A tab that never catches up

- **W10. A tab whose batch is cut off again and again.** Built by [a-tab-subscribes-in-batches.md](archive/a-tab-subscribes-in-batches.md) (Larry, 2026-12-15).
  - **Why:** a tab applies a batch only after its last page, and a batch cut off by a dropped socket starts again from the tab's moment. A tab whose connection never lasts as long as its batch takes stays at its old moment with its writes held, and looks connected.
  - **How to read it:** the Client logs at `error` from the third cut-off in a row at a host, with the count and the pages it discarded. That line is in the page's console, and the person sees a toast. A page can read the count itself, as `store.lmz.connection.batchesCutOff`. Nothing sends it to us yet, so today it is read from a person's report or a turn record.
  - **The line:** any report of it from a person who was not on a failing connection, or the same person reporting it twice.
  - **What we do:** measure how large their batch is. Then choose between smaller pages, a resume from the pages already read, and a whole read of fewer subscriptions at a time. The task file's row D29 has why none was built first.
- **W11. A save or a small list that waits behind a large batch.** Built by [a-tab-subscribes-in-batches.md](archive/a-tab-subscribes-in-batches.md).
  - **Why:** a tab's writes at a host are held while a batch to that host runs, and a batch asked for meanwhile waits for the running one. Both were chosen as the simpler rule, on the view that a large batch is rare.
  - **How to read it:** nothing measures it in a running app. It is read from a person's report that a save was slow, or that a list stayed empty while another loaded. [experiments/batch-cost/RESULTS.md](../experiments/batch-cost/RESULTS.md) measured it once on the test target. There a save sent as the save before it answered waited 125 ms at the median, against 61 ms before the build. The run did not time a small list asked for while a large batch runs: both lists landed in one batch, so that half of the wait is unmeasured.
  - **The line:** the same report twice.
  - **What we do:** the task file's rows D22 and D28 each name the alternative that was turned down. They are holding no write for a batch that an add started, and letting a small batch go ahead of a large one.

## The model's host

- **W9. Workers AI refusing Studio's model call for capacity** (Larry, 2026-12-15).
  - **Why:** a refused call ends the turn. The person reads "I couldn't finish", with whatever the turn had built left half done, and must ask again. Studio's default model, DeepSeek V4.1 Flash 1214, was released on Workers AI on 2026-12-14 and runs on capacity shared with every other account.
  - **How to read it:** the Galaxy logs a `model call refused` warning under `nebula.Galaxy.model` with the status and the service's own body. The refusal is a `429` whose body carries code 3040, "Capacity temporarily exceeded". Nothing counts them yet: each was seen by reading a `/live` run's output. Deployed, a query over Workers Logs for that message would count them.
  - **What has been seen:** four refusals in two days of local `/live` runs. One ended a turn at its 23rd round on 2026-12-14. Three came within about five minutes on 2026-12-15, two of them on a turn's first call. Each had already been retried twice by `galaxy.ts`, after 5 s and 15 s. Runs minutes later went through.
  - **A second way it gives up** (2026-12-23). A call that has had no reply for a minute ends in a `499`, "Client Closed Request", though our side of it is still open. The log of one build turn shows it, five minutes in, with a request of 445 KB. A turn a few minutes before had stopped a minute after its last round too, and its log is gone. `model-call.ts` took it for a request that is wrong in itself, so it never tried again. It now tries again, as it does for a `429`.
  - **The line:** not set. A refusal in more than about one turn in twenty would make the default model unfit for a person's first session.
  - **What we do:** first lengthen the retry, since the refusals seen cleared within minutes and a turn can wait where a person cannot be asked to. If they persist, weigh the default model again: `STUDIO_ALT_MODEL` is the lane that already runs another one.
  - **What it is not:** a billing limit. The refusals cleared with no change to the account, and a spent allowance has its own wording.

- **W13. How many model calls a minute the account makes, against its limit** (2026-12-28).
  - **Why:** the limit is for the whole account. Production has an account of its own from the wipe on, and the test target and local runs share today's. Cloudflare counts DeepSeek V4.1 Flash 1214 among its "paid models", and [publishes](https://developers.cloudflare.com/workers-ai/platform/limits/) 20 calls a minute for one. With prepaid AI Gateway credits it is 50. Two people building at once could pass 20.
  - **How to read it:** the account's Workers AI usage, by minute. Nothing reads it on a schedule.
  - **What has been seen:** Cloudflare has let us go well past the published number. The most answered in one minute was 150, on 2026-12-26. About 4,500 calls were refused that day, when large test batches ran.
  - **What we log:** a call still refused after its last try logs `model call refused` with the service's own words, and the turn it ends raises a Workers Issue. A call that is refused and then answered on a later try logs nothing, so the first sign is a turn that failed.
  - **The line:** a person's turn refused for a rate, and not for capacity, which is W9. Larry chose to wait for this rather than ask ahead (2026-12-29).
  - **What we do:** from production's account, ask for a higher limit through Cloudflare's [custom requirements form](https://forms.gle/axnnpGDb6xrmR31T6). The number to ask for is 300 a minute, its limit for ordinary text models.
  - **What the calls cost:** about $175 at list price for 1 to 28 December, for testing alone. $34 of it was 2026-12-26.

## After a deploy

- **W8. A new Workers Issue on a deployed target.**
  - **Why:** an error raised deployed that no local tier can raise leaves every suite green.
  - **How to read it:** `node scripts/issues.mjs --worker <name> --since <time>`, run by hand at the end of a deployed pass. Its header lists the standing issues that are not findings.
  - **The line:** any issue not in that list.
  - **What we do:** treat it as a finding even when every scenario passed (`.claude/rules/live.md`).
