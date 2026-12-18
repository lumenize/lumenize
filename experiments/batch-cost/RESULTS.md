# What a batch after every commit costs

DI10 of the task file `tasks/archive/a-tab-subscribes-in-batches.md` asked for one measurement of what the build changes, taken after the build. Nothing gates on it (D20 there). `driver.ts` beside this file took it on the deployed test target, `https://platform.lumenize-test.dev`, on 2026-12-18, once on each of two commits:

| Run | Commit | App | Started (UTC) |
|---|---|---|---|
| Before the build | `6ceb83a`, the commit before its first | `kept-v3-0.app` | 09:42 |
| After the build | `f96e378`, the build through its last phase of code | `kept-v5-0.app` | 09:53 |

Each run began once `apps/nebula/scripts/deploy-test.sh` printed that the deployed Worker matched its commit. The driver labels a run with the checkout's commit and reads no deployed version itself, so that match rests on the deploy's own output. The base run copied `driver.ts` into a `git worktree` of `6ceb83a` and ran it there against that commit's packages, which have no `sync`. The driver ran on one Mac, so every time below includes the trip from there to Cloudflare and back. `run-6ceb83a.json` and `run-f96e378.json` hold every figure but the rows each batch wrote. `rows-written.mjs` read those from Workers Logs afterwards, for the after run's window.

## The fixture

- **50 tabs of one owner hold one list,** a query over 20 Chats at one node of a leased kept app.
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
