# What resets a Galaxy mid-build on `test-nebula`?

Deployed as `experiment-abort-neighbor`, 2026-12-08. Delete it from the dashboard, never with `wrangler delete`, once nothing here needs a rerun (`workflow.md` § *Experiments*). Its container application `experiment-abort-neighbor-probe` goes with `wrangler containers delete`.

## The question

`build-box` lost its build on `test-nebula` in 9 of 30 deployed runs on 2026-12-08 (`tasks/roadmap-backlog.md`, row RM318). In every loss, the Galaxy's `onStart` ran again a few seconds into a build cycle, and the caller's `buildNow` got no answer within 240 s.

Workers Logs place each of the 7 losses examined:

- 6 of the 7 were the second run of a pair the sweep started 20 s apart, with `--concurrency=2`.
- In 5 of the 7, the reset fell within about 2 s of the other run's Galaxy being torn down by its scope deletion.
- In 4 of those, that other Galaxy's own teardown failed with *Durable Object reset because its code was updated*, and no deploy ran near any of them.
- One loss came about 3 minutes after a deploy, inside the window where a deploy's code update reaches running objects.

The other run's teardown destroys its container and ends in `ctx.abort()`. So the first suspect was a neighbor: one Galaxy's abort or container destroy resetting another Galaxy in the same isolate.

## Probe

`Probe` reports its isolate (a module-scope id) and its instance (an id made in the constructor). `/run` creates up to 48 probes, finds two in one isolate (A and B) and one in another (the control), and holds a call open on B and on the control. A second later it acts on A. It then reports B's held call and B's instance afterwards.

| Mode | What A does |
|---|---|
| `hold` | `ctx.abort()` after a macrotask, no container |
| `idle` | the same, with no call held on B |
| `destroy` | starts its container, then awaits `ctx.container.destroy()` |
| `teardown` | starts its container, then runs a Galaxy's teardown order: destroy, `deleteAll()`, a macrotask, `ctx.abort()` |

`bBox=1` starts a container on B too, before its call is held. The containers run under the `durable_object` scheduling policy, as the Galaxy's do, with a monitor attached as `@cloudflare/computer`'s backend attaches one.

## Results

**Nothing one object does resets another object in its isolate.** B kept its instance, and its held call answered, in every round:

| Mode | Rounds with A and B in one isolate | B reset |
|---|---|---|
| `hold` | 3 | 0 |
| `idle` | 3 | 0 |
| `destroy` | 1 | 0 |
| `destroy`, `bBox=1` | 2 | 0 |
| `teardown` | 3 | 0 |
| `teardown`, `bBox=1` | 3 | 0 |

The control in another isolate answered in every round as well.

Objects do share isolates: a round of 48 new probes put between 2 and 5 pairs in one isolate, though a round of 24 found none.

Destroying a container with a monitor attached reports `Container exited with unexpected exit code: 137` to the monitor. That is the line `@cloudflare/computer` logs as `workspace.container.exited` with `expected: false` for every Galaxy destroy, so the line is noise, not a symptom.

## The tail

Cloudflare's known issues say *"Enabling `wrangler tail` or Cloudflare dashboard logs requires a software update"*, and a code update reaches a busy object no later than 300 s after it starts. Every deployed `/live` run attaches a `wrangler tail` at its start (`harness/lib/tail.ts`), and a deployed sweep with `--concurrency=2` attaches one every few minutes.

`/hold` holds a call on one object for 6 minutes and writes a heartbeat row every 2 s. `/detach` runs the same loop under `ctx.waitUntil` and returns at once, which is how a Mesh call's work runs after its early ack, a Galaxy's build included. Every constructor writes a row too, so the log shows when each instance stopped and the next began. Each run attached `wrangler tail experiment-abort-neighbor` 30 s in and detached it 90 s later, with no deploy in between.

| Run | Object | When the first instance stopped | After the tail was spawned |
|---|---|---|---|
| 1 | holding a call | 15:59:56.7, when the call rejected with *Durable Object reset because its code was updated* | 304 s |
| 2 | holding a call | 16:06:54.9, the same rejection | 304 s |
| 2 | loop under `waitUntil`, no events | 16:07:03.1, its last heartbeat; a new instance served the next request | 312 s |
| 3 | loop under `waitUntil`, poked every 10 s | 16:13:36.2, its last heartbeat | 304 s |

**Attaching a tail resets every object that was running before it, about 300 s later.** That holds whether the object holds a call, runs work under `waitUntil` or receives events meanwhile. The reset kills the work it was doing and rejects a held call with the error a deploy gives.

Runs 4 to 6 made objects on both sides of the attach and the detach. Each object ran the `waitUntil` loop, and most also cycled their container the way a build does: `/box` destroys the container and starts a fresh one.

| Run | Object | Made | When the first instance stopped | Measured from |
|---|---|---|---|---|
| 4 | K, cycling its container every 22 s | 30 s before the attach | 16:21:33.7 | 270 s after the attach |
| 5 | P, cycling its container every 10 s, and Q, poked every 10 s | 30 s before the attach | 16:29:03.9 and 16:29:04.4 | 303 s after the attach |
| 5 | M5, M10 and N90, each cycling its container | 5, 11 and 91 s after the attach; N90 10 s before the detach | 16:30:41.5 to 16:30:42.0 | 299 s after the detach |
| 6 | Z, poked every 5 s | after two tails attached 20 s apart, before either detached | 16:41:13.1 | 299 s after the first detach |
| 6 | Z2, cycling its container every 10 s | with Z | 16:40:21.5 | 247 s after the first detach |

These things follow:

- **Detaching a tail resets objects just as attaching one does.** M5, M10 and N90 were made after the attach, so only the detach could have reset them.
- **The reset lands no later than about 300 s after the attach or detach.** It came early for two objects that were cycling their container, at 247 s and 270 s. P, M5, M10 and N90 were cycling theirs too and ran the full 300 s.
- **After the reset, an object kept busy only by requests came back as a new instance on almost every request, for minutes.** Q, poked every 10 s, was constructed 22 times between 16:29:07 and 16:32:44. P, whose container cycles kept it busy, was constructed once.

A deployed `/live` run attaches its tail at its start and detaches it at its end. So every object running on `test-nebula` at either moment is reset about 5 minutes later. That includes the other run's Galaxy when a sweep runs with `--concurrency=2`.

## App deletions

A tail explains a reset 5 minutes after a run's end, but the `build-box` losses came within about 2 s of the other run's app being deleted. Workers Logs for `test-nebula` on 2026-12-08, 03:53 to 13:06 UTC, were read for the moments around each deletion. A deletion is one `operationId` on the `nebula.scope.teardown` lines. The count is of deletions after which a Galaxy outside that deletion had an invocation end in an error, `aborted` excluded, within the window.

| Deletions or creations | 0–9 s after | 30–39 s after | 60–69 s after | 120–129 s after |
|---|---|---|---|---|
| Deletions that tore down a Galaxy (151) | 35 | 11 | 12 | 19 |
| … whose Galaxy had run a build container (61) | 14 | 2 | 3 | 2 |
| … whose Galaxy never had (90) | 21 | 9 | 9 | 17 |
| Creations that tore down a Galaxy (200) | 12 | 21 | 18 | 17 |

**After an app is deleted, a Galaxy outside the deletion ends an invocation in an error about three times as often as at other moments.** The rise is clearest when the deleted Galaxy had run builds. A creation tears down the same objects and shows nothing.

The count is per deletion because a count per teardown misleads. Deleting a universe that holds 17 apps tears down 17 Galaxies within a second, and each one's own canceled alarm then counts once against every sibling's teardown. A first pass counted that way and read 63 resets in 196 pack deletions, nearly all of them siblings.

**The deleting Galaxy is itself reset in some deletions.** That day 12 Galaxy teardowns logged `teardown failed`, reading *Durable Object reset because its code was updated*. Each came 0 to 16 ms after that Galaxy's own `pack deleted`, and each Galaxy had run a build container. The error surfaces at the first `await` after the pack's DELETE returns, so the reset itself could have landed at any point in that call, which takes 0.3 to 2 s.

In each `build-box` loss sampled, both runs' Galaxies had destroyed a build container within a few seconds before the reset:

| Other run's pack deleted | Losing Galaxy reset | Build containers destroyed just before |
|---|---|---|
| 07:49:06.501 | 07:49:07.552 | 07:49:02.7 by the other run, 07:49:05.8 by the losing run |
| 08:16:16.985 | 08:16:17.014 | 08:16:13.1 and 08:16:14.3 |
| 08:24:00.641 | 08:24:01.457 | 08:23:56.8 and 08:23:57.0 |
| 08:48:28.366 | 08:48:29.304 | 08:48:22.0 and 08:48:24.4 |

At 07:49 the losing Galaxy started its next build cycle at 05.786, 29 ms after its destroy. That cycle's fetch ended `canceled` at 06.109, before the other Galaxy's pack DELETE returned at 06.501.

A build cycle's `computer.internal/api` fetch ends `canceled` or `responseStreamDisconnected` whenever its container is destroyed, in passing runs too. So a fetch ending that way is weak evidence on its own, and a build's routine destroy shows no clear rise: 43 of 169 destroys away from any deletion at 0–9 s, against 38 at 30–39 s.

## Deleting a pack on its own

A Galaxy deletes its certificate pack in `beforeScopeTeardown` (`#deletePacksNamingHost` in `apps/nebula/src/galaxy.ts`), just before it destroys its container. To separate the two, `scripts/pack-probe.mjs` ordered packs on the test zone and deleted them while a deployed `build-box` was building, with no app deleted anywhere. The probe deleted only packs it had ordered, matched by the id each order returned, and refuses any other. Every pack was still `pending_validation` when it was deleted. At each delete the `build-box` Galaxy was inside its 10 s certificate-poll alarm or a build cycle.

| Trial | Hosts the pack named | Deleted | What ended in an error on `test-nebula` within 9 s | `build-box` |
|---|---|---|---|---|
| 1 | the apex, `rm318-probe.lumenize-test.dev` | 16:57:59.1 to 16:58:00.9 | nothing | passed, 231 s |
| 2 | the apex, `rm318-w1-….lumenize-test.dev` and its wildcard | 17:02:17.1 to 17:02:19.1 | nothing | passed, 216 s |
| 2 | the apex, `rm318-w2-….lumenize-test.dev` and its wildcard | 17:03:21.7 to 17:03:22.9 | nothing | (the same run) |
| 3 | the apex, the running Galaxy's own host `buildbox.test-1208-boxs3tcc7.lumenize-test.dev` and its wildcard | 17:07:36.9 to 17:07:37.3 | nothing | passed, 195 s |
| 3 | the same hosts, in a second pack | 17:08:43.1 to 17:08:43.6 | the build cycle's fetch ended `canceled` at 17:08:47.6, as every cycle's does; the Galaxy did not restart | (the same run) |

Two calls held on the experiment Worker for 7 minutes, across trial 1 and the first `build-box`'s own app deletion, both answered from their first instances.

**Deleting a pending certificate pack resets nothing, whether it names hosts nobody serves or the running Galaxy's own.**

## The update a tail leaves pending

A deployed run's tail announces itself with a request to `/_version?sha=tail-probe` (`harness/lib/deployed-logs.ts`), so Workers Logs records when each run's tail attached. It does not record when one detached. An instance's start is the invocation that logs `nebula.Galaxy.onStart`. Three `build-box` pairs were read this way:

| Pair | Deleting Galaxy's instance began | Paired run's tail attached | Losing Galaxy's instance began | Deleting Galaxy's pack deleted | Losing Galaxy reset |
|---|---|---|---|---|---|
| 07:49 | 07:45:26.2, and again at 07:45:36.2 on an alarm | 07:45:31.6 | 07:45:37.5 | 07:49:06.5 | 07:49:07.6 |
| 08:24 | 08:20:38.1 | 08:20:50.4 | 08:20:58.2 | 08:24:00.6 | 08:24:01.5 |
| 08:48 | 08:44:56.7 | 08:45:08.6 | 08:45:18.5 | 08:48:28.4 | 08:48:29.3 |

In each pair the deleting Galaxy's run attached its tail first, and the paired run attached its own about 20 s later. Neither Galaxy logged another start between the last one shown and the reset.

**Two pairs fit a pending update, and one does not.** At 08:24 and 08:48 the deleting Galaxy's instance began before the paired run's tail and ran until its teardown failed. So it ran code that tail's update was pending for. At 07:49 the deleting Galaxy began a new instance 5 s after the paired run's tail, and a new instance runs the new code. The losing Galaxy began after the paired run's tail in all three, so no attach left an update pending for it.

Of the six `build-box` teardowns that failed that day, five came 189 to 235 s after two tails attached about 20 s apart. The sixth came 225 s after one tail.

Two probes then copied parts of that shape. The Worker gained `/spawn`, which makes probes and reports their isolates, and `/kill` and `/teardown`, which run one probe's abort or its Galaxy-shaped teardown.

- **Run 7, a neighbor's abort with an update pending.** A and B shared an isolate, C was in another, and B and C each held a call with a heartbeat. A tail attached at 17:41:23, and A aborted 66 s later. B and C answered at 17:45:19 from their first instances. 48 probes made 30 s after the attach all started in new isolates, none in one that predated it.
- **Run 8, the pair with busybox.** A was made with a container before a tail attached, and B with one 20 s after. Each cycled its container every 10 s, and B held a call with a heartbeat. A ran a Galaxy's teardown 199 s after the attach. Its teardown ended in its own abort, and B answered at 17:57:58 from its first instance, which every one of its cycles had kept.

**Neither reproduced the reset.** A neighbor's abort does not land a pending update on an isolate, and busybox on the pair's schedule resets nothing.

## Pairs under one tail

The harness now attaches one tail for a whole deployed sweep, and each scenario reads that capture (`readSweepCapture` in `harness/lib/deployed-logs.ts`). Two runs on `test-nebula` used it on 2026-12-08, with nothing deployed since 87f1128:

- **Eight `build-box` pairs, 20 s apart, under one tail.** The tail attached at 18:55:12, and the first pair started 6 minutes later, so the attach found nothing of ours running. All 16 runs passed. In six of the pairs, the first run's app was deleted while its partner was still building. No Galaxy started again mid-build, no teardown failed, and no line read *code was updated*. The one Galaxy that started again did so after its own app's deletion, when a request to the deleted host brought it back.
- **A sweep of four scenarios at `--concurrency=2`.** `deleted-on-cloudflare` ran beside `scope-teardown`, `build-box` and `forged-continuation`, and all four passed in 16.9 minutes. One `wrangler tail` stayed attached throughout. `build-box` built while `deleted-on-cloudflare` deleted apps.

That morning, with a tail per run, 9 of 30 `build-box` runs lost their build. At that rate, 16 runs would all pass about 0.3% of the time.

**So the reset around an app's deletion needs an update pending.** With no attach or detach during the pairs, no deletion reset a Galaxy beside it. Outside the harness, only a deploy leaves an update pending.

## What is left

- **A tail is a code update.** Attaching or detaching one resets every object running on `test-nebula` about 5 minutes later, and so does each reconnect wrangler makes for a dropped tail. A deployed sweep now attaches one tail before its first request, so it resets nothing of its own.
- **An app's deletion resets a Galaxy beside it only while an update is pending.** Under a tail per run, the deleting Galaxy ran code an update was pending for in two of the three pairs traced. Under one tail, six deletions mid-build reset nothing. How the deletion reaches a Galaxy that had no update pending is not known, and the 07:49 pair does not fit it.
- **These are not causes:** the certificate pack's deletion, one object's `ctx.abort()` or container destroy resetting another in its isolate, and busybox on the pair's schedule.
- **What production keeps is the window after a deploy.** In the minutes after one, an app's deletion may reset a Galaxy building beside it, and a turn in flight would wake in `onStart`. No probe has measured that window.
