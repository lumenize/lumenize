# What a batch after every commit costs

DI10 of the task file `tasks/archive/a-tab-subscribes-in-batches.md` asked for one measurement of what the build changes, taken after the build. Nothing gates on it (D20 there). `driver.ts` beside this file took it on the deployed test target, `https://platform.lumenize-test.dev`, on 2026-12-18, once on each of two commits:

| Run | Commit | App | Started (UTC) |
|---|---|---|---|
| Before the build | `6ceb83a`, the commit before its first | `kept-v3-0.app` | 09:42 |
| After the build | `f96e378`, the build through its last phase of code | `kept-v5-0.app` | 09:53 |

Each run began once `apps/nebula/scripts/deploy-test.sh` printed that the deployed Worker matched its commit. The driver labels a run with the checkout's commit and reads no deployed version itself, so that match rests on the deploy's own output. The base run copied `driver.ts` into a `git worktree` of `6ceb83a` and ran it there against that commit's packages, which have no `sync`. The driver ran on one Mac, so every time below includes the trip from there to Cloudflare and back. `run-6ceb83a.json` and `run-f96e378.json` hold every figure but the rows each batch wrote. `rows-written.mjs` read those from Workers Logs afterwards, for the after run's window.

## The fixture

- **50 tabs of one owner hold one list,** a query over 20 Chats at one node of a leased kept app. Each tab also holds the tree, as one live query of `_OrgNode`, as every page does, so a tab holds two queries.
- **Tab 0 changes one Chat of the list once a second for a minute.** Each of the other 49 tabs' stores is read every 5 ms for the new title.
- **A large list holds three Chats of 1.5 MB each.** A page ends before the value that would carry it past its budget, so `sync`, at about 4 MB a page, sends it in two pages, and the base commit's first read, at about 2 MB, in three. A small list holds one Chat.

## Results

| What DI10 asked for | Before (`6ceb83a`) | After (`f96e378`) |
|---|---|---|
| A commit to its change in another tab, from the writer's send: median / p95 / max | 63 / 76 / 136 ms | 128 / 167 / 305 ms |
| The same, from the writer's answer: median / p95 / max | 0 / 1 / 75 ms | 78 / 111 / 256 ms |
| Changes missed out of 2,940 (49 tabs × 60 commits) | 0 | 0 |
| Calls the 50 tabs sent each second while commits ran | 1 `transaction` | 1 `transaction`, 49.9 `sync` |
| Batches the host answered each second | none: a push carried the change | 49.07 `sync answered` |
| Rows each batch read: median / p95 / max | — | 6 / 6 / 6 |
| Rows each batch wrote | — | 0, in each of the 2,950 `sync answered` lines Workers Logs kept |
| A small list and a large one added in the same tick: small, large | 181 ms, 181 ms | 173 ms, 173 ms |
| A small list added 21–23 ms after a large one, each timed from its own ask: small, large | 142 ms, 165 ms | 250 ms, 271 ms |
| A save of a Chat: median / p95 | 61 / 66 ms | 51 / 62 ms |
| The second save of it, sent as the first answers: median / p95 | 61 / 85 ms | 125 / 206 ms |
| A save made while one tab's socket is down for 200 ms: median / p95 | 975 / 1,297 ms | 957 / 1,052 ms |
| Calls that tab sent after each blip | 1 `transaction` | 1 `transaction` and 1 or 2 `sync` |
| All 50 sockets dropped at once: drop to each tab's first answered call, median / p95 / max | no call was sent | 795 / 873 / 886 ms, every one a `sync` |

The host's own lines in the minute of commits, read from Workers Logs, agree with the frames the tabs sent. Workers Logs kept a little less than was sent: the tabs sent 49.9 `sync` calls a second for 60.1 s, about 3,000, and the host's logs hold 49.07 `sync answered` lines a second, 2,950. Before, each commit logged one `push sent` and a `read checked` for each of the 50 tabs holding the list. After, each commit logged one `push sent`, then a `sync arrived`, a `read checked` and a `sync answered` for each of the 50. The writer's tab is among them, since the host now sends it the message too.

## What it shows

- **Another tab sees a change one round trip later than before.** A message no longer carries the change, so the tab sends a batch and shows the change when its answer lands. The median moved from 63 ms to 128 ms after the writer sent, and from at once to 78 ms after the writer's answer.
- **The host answers a batch per subscriber per commit.** 50 tabs on one list at one commit a second came to about 50 batches a second, each reading 6 rows and writing none. ADR-018 measures one Durable Object at about 1,000 requests a second at best when they do not write, so this fixture used about a twentieth of that.
- **A second save waits for the batch its first one started (D22).** Its median doubled, to 125 ms, the save's own round trip plus the batch's.
- **This run did not time a small list asked for while a large batch runs (D28).** The driver times each list from its own ask. On one clock, the small list showed at the same instant as the large one in both runs: 23 + 142 = 165 ms before, and 21 + 250 = 271 ms after. Under D28 a list asked for while a batch runs joins the next batch, so it would show at least one round trip after the large one. Showing at the same instant means both lists were in one batch, so the large list's batch had not started when the small one was asked for, or was cut off and started again. Telling those apart needs a run that logs the frames. Added in the same tick, the two arrive together in one batch, as before.
- **A short blip costs a batch, and no longer delays a save more than before.** Before, a reconnect within the Gateway's grace period sent nothing. The host held a push sent while the socket was down and delivered it on the reconnect, and lost only one written onto a socket it had not yet seen close. Now each new connection sends a batch, so the tab catches up whatever was lost. The save's wait is the reconnect's own delay in both runs.
- **When every socket drops, each tab's batch is answered within 0.9 s of the drop.** That includes the Client's reconnect delay, so the host answered 50 batches at once with no wait spreading them (D38). Before, those tabs sent no call. Each came back within the grace period, so the host held what it sent them meanwhile, and one past it was told `subscriptionRequired` and restored.

## Caveats

- **One run of each, from one machine, an hour apart.** The figures are a scale, not a benchmark.
- **The two runs used different kept apps.** Each lease reset its app to a fresh claim first, so both started from the same state.
- **The before run's all-drop limb waited its full 60 s** for a call the base commit does not send, and recorded none.

## CPU per commit

`cpu.ts` beside this file measured what a commit costs the host in CPU, on both commits, on 2026-12-18 after the build closed: once on `6ceb83a` and once on `d431a8b`. Each run began once `deploy-test.sh` printed that the deployed Worker matched its commit. The base run ran from the deployed sweep's own checkout, moved to `6ceb83a`. `cpu-6ceb83a.json` and `cpu-d431a8b.json` hold every figure.

**How it measures.** Workers Logs rounds each invocation's CPU to a whole millisecond, and most of a batch's invocations read 0, so their sum says nothing. Cloudflare's analytics report each Durable Object's CPU per clock minute, in microseconds (`durableObjectsPeriodicGroups`). So each phase commits for two whole clock minutes and then leaves one minute idle. `cpu-join.mjs` sums the host's CPU over a phase's three minutes, and divides it by the commits the phase made. The host is the app's Galaxy object, on which every tab opened.

**The phases.** The owner's own client commits, round robin over the list's 20 Chats, and no tab commits.

- **No tabs:** a commit a second, with nobody watching.
- **1 list:** 50 tabs each hold the list and the tree, at 1, 5 and 20 commits a second.
- **20 lists:** each tab also holds 19 more lists of one Chat each, which no commit touches, at the same rates.

**Host CPU per commit (ms)**

| Phase | Before | After |
|---|---|---|
| No tabs, 1/s | 3.5 | 3.3 |
| 1 list, 1/s | 12.2 | 51.9 |
| 1 list, 5/s | 11.5 | 53.0 |
| 1 list, 20/s | 11.0 | 29.7 |
| 20 lists, 1/s | 11.9 | 111.5 |
| 20 lists, 5/s | 11.2 | 105.5 |
| 20 lists, 20/s | 10.6 | 39.1 |

**A write's round trip at 20 commits a second (ms, median / p95)**

| Phase | Before | After |
|---|---|---|
| 1 list | 84 / 143 | 90 / 195 |
| 20 lists | 58 / 75 | 393 / 848 |

Every phase on both commits ended with every tab showing each Chat's last title.

**What it shows.**

- **A commit nobody watches costs the same on both commits,** about 3.3–3.5 ms.
- **Before, each watching tab cost the host about 0.16 ms a commit,** and the 19 lists no commit touched cost nothing, since a push went only to the subscriptions a commit matched.
- **After, at a commit a second or five, each watching tab costs about 1 ms a commit with two queries held, and about 2.1 ms with 21.** That is about 0.9 ms for each batch, and about 0.06 ms more for each query the tab holds.
- **At 20 commits a second, a batch covers several commits,** so the cost per commit falls to about 30 and 39 ms. It is still three or four times the base commit's.
- **At 20 lists and 20 commits a second, the host spent about three quarters of each second on CPU.** That is about 93 s of CPU in three minutes, two of them busy, against about 26 s before. The write's round trip grew from 58 ms to 393 ms at the median.
- **So CPU alone would stop this host somewhere above 20 commits a second** with 50 tabs holding 21 queries each, where before it would stop near 90. That is a ceiling on CPU, not a throughput figure. No realistic mix of edits, drops and reconnects was run.

**Caveats.**

- **One run of each, from one machine.** The two runs used different kept apps, each reset to a fresh claim by its lease.
- **The test target logs with broad `DEBUG`,** as production does in pre-alpha. A batch logs more lines than a push did, so part of the difference is logging. § *Where a batch's CPU goes* has the share.
- **The 20-list phases at 20 commits a second skipped a few writes** whose Chat's last write was still unanswered: 0 before and 20 after.

## Where a batch's CPU goes

On 2026-12-19 the host was profiled under two of the phases above, on `d431a8b`: 50 tabs at 5 commits a second, holding 1 list each and then 20. Cloudflare's on-demand profiling captured 50 s of the Galaxy object's CPU in each, starting 20 s into the phase. `profile-1list-5.pprof.gz` and `profile-20lists-5.pprof.gz` are the captures, and `python3 pprof-top.py <file>` ranks their functions. `BATCH_CPU_ONLY=1list-5,20lists-5` makes `cpu.ts` run only those phases, as the load.

The capture is a `POST` to `/accounts/<id>/workers/workers/test-nebula/versions/latest-deployed/profile` with `duration_ms`, `profile_type: "cpu"`, the Galaxy namespace's `namespace_id` and the object's `actor_id`. `CLOUDFLARE_WORKERS_READ_TOKEN` is accepted. The answer is the pprof itself. Frames carry source names and lines, and time inside SQLite shows as one frame, `exec`, under the function that ran the statement.

**Share of the host's CPU in the capture**

| What | 1 list | 20 lists |
|---|---|---|
| The batch handler, `doSync` | 50% | 72% |
| — the change itself: the timeline read, each changed resource's two versions, the tree at each moment, the patch | 28% | 23% |
| — checks for each query held: compile, the query's hash, the grant check, the tab's rows | 14% | 41% |
| — its log line, and the rest | 8% | 8% |
| Each call outside the handler: the frame in, routing, passage, the answer out | 26% | 16% |
| The commits themselves, with their messages to the tabs | 8% | 4% |
| Idle, the runtime and garbage collection | 10% | 6% |

Logging, counted across all of the rows above, is 9% and 10%.

**What it shows.**

- **No one part is over half.** The change itself, which every tab at the same moment works out again, is about a quarter of the host's CPU in both.
- **The two versions of a changed resource are the largest single item,** 13% and 16% (`#latestBefore`). Each read evaluates every held query's filter on the row, so it grows with the queries a tab holds.
- **With 20 lists, the checks for each query held are the largest part.** Compiling each query is 15%, its grant check 11%, and its hash 7%.
- **The patch alone is about 1%.**

## After the tuning

On 2026-12-19 commit `0a78447` cut the work the profile above found each batch repeating, and `cpu.ts` ran its phases again on it. The run began once `deploy-test.sh` printed that the test worker matched that commit.

**What changed.**

- **A node holds its stored name in memory.** Each read of `lmz.instanceName` had read storage.
- **A query's hash and its compiled form are worked out once** and kept in memory. The compiled form is kept while the installed ontology row stands. Whether the query's node is still in the tree is asked each time.
- **What a batch reads about a change is shared with the batches after it.** That is the timeline rows of the span, a resource's first write, its version at each moment, the tree at each moment and the patch between two versions. A stored row at or before a moment never changes, so each entry is keyed by the moments it names. The next commit empties the map, so no timer does.
- **The line a grant check logs builds its data only when a log level is on.**
- **Every grant check still runs for each batch,** under its own call's claims.

**Host CPU per commit (ms)**

| Phase | Before | After | Tuned | Tuned / Before |
|---|---|---|---|---|
| No tabs, 1/s | 3.5 | 3.3 | 2.6 | 0.8 |
| 1 list, 1/s | 12.2 | 51.9 | 28.3 | 2.3 |
| 1 list, 5/s | 11.5 | 53.0 | 25.1 | 2.2 |
| 1 list, 20/s | 11.0 | 29.7 | 18.4 | 1.7 |
| 20 lists, 1/s | 11.9 | 111.5 | 43.2 | 3.6 |
| 20 lists, 5/s | 11.2 | 105.5 | 38.2 | 3.4 |
| 20 lists, 20/s | 10.6 | 39.1 | 23.0 | 2.2 |

**A write's round trip at 20 commits a second (ms, median / p95)**

| Phase | Before | After | Tuned |
|---|---|---|---|
| 1 list | 84 / 143 | 90 / 195 | 55 / 88 |
| 20 lists | 58 / 75 | 393 / 848 | 62 / 103 |

Every phase caught up, and none skipped a write.

**What it shows.**

- **The tuning took off about half of what a batch cost with one list held, and about three fifths with 20.**
- **A batch now costs about 0.45 ms, and about 0.015 ms more for each query the tab holds.** Those were about 0.9 ms and 0.06 ms.
- **At 20 lists and 20 commits a second the host spent about 55 s of CPU in three minutes,** against about 93 s untuned and about 26 s before. The write's round trip is back beside the base commit's.
- **What is left is mostly the call itself.** Each tab's batch is a message in, a route through the Gateway and an answer out, and the profile put that near 0.3 ms a call. No tuning of the batch's handler removes it.

The caveats of § *CPU per commit* hold here too: one run, one machine, broad `DEBUG` on the target.

## Where the tuned host's CPU goes

On 2026-12-19 the host was profiled again on `0a78447`, under the same two phases as § *Where a batch's CPU goes*: 50 tabs at 5 commits a second, holding 1 list each and then 20. The captures are `profile-tuned-1list-5.pprof.gz` and `profile-tuned-20lists-5.pprof.gz` beside this file.

**Share of host CPU**

| What | 1 list | 20 lists |
|---|---|---|
| Log lines, all of them | 10.6% | 18.7% |
| The `read checked` line, one for each query a batch names | 1.8% | 12.4% |
| The tab's subscription rows, read by each batch (`rowsOf`) | 6.3% | 11.6% |
| The host's latest and oldest moment, read from storage by each batch | 6.0% | 4.5% |
| The Gateway's route of the call in | 20.6% | 18.4% |
| The answer's way back | 14.5% | 10.4% |
| Commits with their messages | 10.0% | 6.8% |

**What it shows.**

- **No step of the call itself stands out.** The largest single step in the route in or the way back is under 5%, so the call is many small costs: decode, the envelope, the passage check, encode, the socket send.
- **What stands out is still in the batch's handler.** The subscription rows and the two moments could be held in memory, as the node's name now is. Together they are about 12% with 1 list and 16% with 20.
- **The `read checked` line is most of the logging with 20 lists.** It is written for each query, where one line for a batch would say as much. The target logs with broad `DEBUG`, so a host that logs less pays less of the first row.
