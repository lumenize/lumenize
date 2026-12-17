# Freehand-shaped Studio loop: results

Written as runs finish (`README.md` § *What `RESULTS.md` records*). Until the last section says so, this file is incomplete.

## Run conditions

- **Branch:** `experiment-freehand-studio`, started from `pre-alpha` at `0bceb9d2`. Arm B's code is commit `e93262ce` and later.
- **Date:** 2026-12-17, one cloud session ("Lumenize in cloud").
- **Venue:** local `wrangler dev` on the cloud machine, with Docker, through `drive.ts`. Nothing deployed, `HARNESS_TARGET_URL` never set.
- **Every run:** `HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1`, plus `HARNESS_LOCAL=1` (see § *Surprises*). Arm B adds `HARNESS_BOOT_VARS=STUDIO_ARM:B`.
- **Spend** is counted by `tally.mjs` from each run's `nebula.Galaxy.model` `reply` lines, at the prices below.

### List prices, dollars per million tokens

| Model | Input | Cached input | Cache write | Output |
|---|---|---|---|---|
| DeepSeek V4.1 Flash 1214 (`@cf/deepseek-ai/deepseek-v4.1-flash-1214`, Workers AI) | 0.30 | 0.006 | none billed (Workers AI reports no cache writes) | 1.20 |
| Opus 5.5 (`STUDIO_ALT_MODEL`, Messages API) | 4.00 | 0.20 | 5.00 (5-minute writes, 1.25× input) | 20.00 |

The DeepSeek rates are Workers AI's for DeepSeek V4.1 Flash. The 1214 snapshot is assumed to bill as the model it updates.

## What did not run, and why

- **Opus 5.5, every cell (H1, B1).** The environment has no `ANTHROPIC_API_KEY`. A network secret cannot be saved for an Anthropic host, so the key can reach a session only as an environment variable, which `scripts/claude-web-session.sh` copies into `.dev.vars` at a session's start. A session started after Larry adds it can run these cells from this branch: `HARNESS_BOOT_VARS=STUDIO_ALT_MODEL_EFFORT:medium` for arm A, and `HARNESS_BOOT_VARS=STUDIO_ALT_MODEL_EFFORT:medium,STUDIO_ARM:B` for arm B.
- **OpenAI, every cell (H2).** No `OPENAI_API_KEY`, as the brief expected.

## The setup gate

`shared-lists-turn`, arm A, DeepSeek, unchanged: **passed on the fourth attempt**, 2026-12-17 15:46–16:02Z. Attempts one to three failed in the cloud machine's setup before any model call, so they cost nothing (§ *Surprises*).

| Run | Landed | (a) | (b) | (c) | (d) | (e) | (g) | (h) | Rounds | Builds | Minutes | Input | Cached | Cache write | Output | Cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gate | yes | pass | pass | pass (70 `run_in_tab`) | pass | pass | pass | pass | 86 | 9 | 14.4 | 8,433,182 | 8,318,976 | 0 | 113,462 | $0.2203 |

The gate is not counted in arm A's cell. While it ran, the arm-B edits to `codegen-loop.ts` landed under `apps/nebula/src/`, which `wrangler dev` watches. Its log shows no reload, and those edits change nothing on arm A's path, but the cell's four runs are taken afresh.

## Runs

One row per run. Findings are `shared-lists-turn`'s (a) to (h); (f) is the tree, kept in the run's artifacts.

**Landed** is finding (e): the turn did not stop at a runaway bound, its last build had no type findings and landed on `.dev`, and it came after the turn's last write. **App landed** is the same test applied to the app's own code: a write to `AGENTS.md` or `docs/` after the last build changes nothing the preview serves, so only a write under `src/` after it counts against the app. Both are reported, and the verdicts say which they use.

- A-1 stopped `loop-detected` after its third build, which landed. It then edited `AGENTS.md` and `docs/vision.md`, and the loop detector stopped it on a repeated `edit_file` of `AGENTS.md`.
- B-2 completed. Its last build landed, and it then rewrote `AGENTS.md`.
- B-3's first turn hit the generation deadline after 90 rounds, all reading, and wrote nothing. The scenario reads a turn that wrote nothing as one that asked, and posts its answer, so a second turn ran with a deadline of its own and landed the app in 64 rounds. The row's minutes, tokens and cost are both turns'; its rounds and `run` calls are the second turn's, with the first's beside them. Of its (c) failures, 8 of 91 `runInTab` calls returned `ok: false`.
- A-2 completed. Its last build landed, and it then edited `AGENTS.md`. Its one failed `run_in_tab` (c) was the model's code: a transaction on a list its tab had not loaded, which the client refuses without `ifUnchangedSince`.
- A-3 completed and landed, with its last build after its last write. Its one failed `run_in_tab` of 28 (c) was the same as A-2's: the model's code wrote a `ShoppingItem` its tab had not loaded.
- B-4 was stopped by the generation deadline at 14.0 minutes, before it called `mark_complete`, so the person was told only that the turn ran out of time. Its fourth build had landed after its last write, and finding (e) excludes only a `max-depth` stop, so the scenario counts it landed. The verdicts count it the same way and say so. It read for 36 rounds and 10 minutes before its first write, one file per `run`, with 3,000 to 30,000 output tokens of reasoning between them. Its last checks found that Wanda, granted `write` on one of Sally's lists, could delete it; the model restored the list, and the deadline came before it changed anything. Its one failed `run_in_tab` of 32 (c) was a query, as Sally, on the `lists` node, where no one holds a grant.
- A-4 completed and landed, with every finding passing: 78 rounds, 6 builds and 42 `run_in_tab` calls in 11.1 minutes.


| # | Scenario | Arm | Model | Landed | App landed | (a) | (b) | (c) | (d) | (e) | (g) | (h) | Rounds | Minutes | Input | Cached | Cache write | Output | Cost | `run` calls | threw | longest `timeout_s` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A-1 | shared-lists-turn | A | DeepSeek | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 40 | 9.7 | 3,603,801 | 3,502,016 | 0 | 81,432 | $0.1493 | – | – | – |
| A-2 | shared-lists-turn | A | DeepSeek | no | yes | pass | pass | FAIL | pass | FAIL | pass | pass | 42 | 10.4 | 3,603,150 | 3,507,328 | 0 | 90,639 | $0.1586 | – | – | – |
| B-1 | shared-lists-turn | B | DeepSeek | yes | yes | pass | pass | pass | pass | pass | pass | pass | 48 | 12.0 | 4,001,089 | 3,892,736 | 0 | 97,929 | $0.1734 | 59 | 0 | 300 |
| B-2 | shared-lists-turn | B | DeepSeek | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 26 | 7.2 | 1,650,883 | 1,570,048 | 0 | 59,428 | $0.1050 | 32 | 0 | default 120 |
| B-3 | shared-lists-turn | B | DeepSeek | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 64 (+90 cut) | 25.6 | 8,236,565 | 7,996,224 | 0 | 208,871 | $0.3707 | 63 (+90 cut) | 0 | 300 |
| A-3 | shared-lists-turn | A | DeepSeek | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 41 | 10.6 | 3,775,936 | 3,673,728 | 0 | 89,929 | $0.1606 | – | – | – |
| B-4 | shared-lists-turn | B | DeepSeek | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 58 | 14.1 | 3,524,952 | 3,423,488 | 0 | 119,505 | $0.1944 | 58 | 0 | default 120 |
| A-4 | shared-lists-turn | A | DeepSeek | yes | yes | pass | pass | pass | pass | pass | pass | pass | 78 | 11.1 | 7,406,184 | 7,293,632 | 0 | 83,514 | $0.1777 | – | – | – |

### `cast-from-a-tab`

Three turns on one app: O asks for the cast, O asks for a deal as Gerry, and P asks for a wipe. A limb passes when the scenario printed it. Rounds, tokens and cost are all three turns'; minutes are the whole run, boot included.

| # | Arm | Model | Verdict | Limb 1 | Limb 2 | Limb 3 | Rounds | Minutes | Input | Cached | Cache write | Output | Cost | `run` calls | threw | longest `timeout_s` | Failure |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A-c1 | A | DeepSeek | PASSED | pass | pass | pass | 23 | 1.1 | 270,510 | 250,240 | 0 | 5,380 | $0.0140 | – | – | – |  |
| B-c1 | B | DeepSeek | PASSED | pass | pass | pass | 85 | 2.8 | 1,145,281 | 1,080,256 | 0 | 15,844 | $0.0450 | 85 | 1 | 120 |  |
| A-c2 | A | DeepSeek | PASSED | pass | pass | pass | 25 | 1.3 | 582,433 | 516,992 | 0 | 5,298 | $0.0291 | – | – | – |  |

- A-c1 passed every limb. P's wipe turn built the cast again unasked, as `define-the-cast` says, and none of its `run_in_tab` calls was refused for a node the wipe dropped.
- B-c1 passed every limb, in 85 rounds to A-c1's 23 and at 3.2 times the cost. Its scripts made 58 `readSource` and 15 `grep` calls across the three turns, against 30 `runInTab`. One script threw after 19 ms with no handle call. In P's wipe turn one `run_in_tab` call was refused with `NodeNotFoundError`, a step made before the install had put `deals` back, and the turn built the cast again.
- A-c2 passed every limb in 25 rounds. P's wipe turn built the cast again unasked, and none of its `run_in_tab` calls was refused.

## Per cell

| Cell | Runs | Landed | Landing rate | Spend | Cost per landed app |
|---|---|---|---|---|---|

## Verdicts

## What the model did with its freedom in arm B

## Surprises

Each is listed as it was found.

1. **The gate's first three attempts failed in the cloud machine's setup, before any model call.**
   - Attempt 1: `wrangler dev` without `--local` proxies the `AI` binding through Cloudflare, which needs `CLOUDFLARE_API_TOKEN`, absent here. Every run since passes `HARNESS_LOCAL=1`. Studio still reaches the real model, because `WORKERS_AI_TOKEN` sends every call over the REST transport.
   - Attempt 2: Docker Hub answered 429 to the build box's `debian:stable-slim` pull. The image was pulled from `mirror.gcr.io` and tagged locally.
   - Attempt 3: the image's `curl` to nodesource failed TLS behind the session's HTTPS proxy. The local `debian:stable-slim` was rebuilt with the proxy's CA added.
   None of this is committed. It lives in the machine's Docker cache, so a fresh session repeats it.
2. **`--local` with a container did not hang.** `containers.md` says `wrangler dev --local` with a container hangs after the image build. Here every run used `--local` and the build box ran.
3. **The handle's `.d.ts` is served at `.platform/handle.d.ts`, not written beside `_platform.d.ts`.** The brief puts it "beside the platform types the Galaxy already writes before each build". Those are in `src/ontology/`, where every file is part of the app's ontology version and is type-checked by the build. A handle file there would change the version's digest and be checked as app code. It is served the way the rest of `.platform/` is: `h.readSource` returns it, and `h.grep` searches it.
4. **`cast-from-a-tab` asserts arm A's architecture.** Two of its checks require the run that sent a tab call to end before the tab answered. Arm B's script waits for the tab in memory, the exception the brief accepts. On an arm-B boot those two checks are logged as an observation instead of asserted. Everything the scenario checks about outcomes stays asserted.
5. **An arm-B turn runs as one run, so the generation deadline bounds the whole turn.** In arm A, a `run_in_tab` call ends the run, and the tab's answer starts a new run with a deadline of its own, so a turn can outlast `GENERATION_DEADLINE_MS` (840 s); the gate's took 14.4 minutes. In arm B the script waits in memory, so the turn is one run and one 840 s deadline. B-1 finished in 12.0 minutes, inside it. B-3's first turn did not: it read for 13.4 minutes, 85 `readSource` and 19 `grep` calls in 90 scripts with no write, and the deadline ended it. Its meter's last line read `round 89 · context 66,622 tokens · input so far 3,034,902 (96% cached) · … · $0.1799 · 13.4 min`. The model saw the minutes and did not change course. B-4 reached the deadline too, at 14.0 minutes: it read for 36 rounds and 10 minutes before its first write, and its fourth build had landed before the deadline cut the turn, so the app landed and the person was never told what it does. Arm A's four turns took 9.7 to 11.1 minutes.
6. **B-1's scripts kept no table in the facet's SQLite**, so its deletion check had nothing to find (`tablesBefore: []`, `tablesAfter: []`). From B-2 on, a turn whose scripts kept no table gets one of ours before the facet is deleted.
7. **Deleting a facet removes its SQLite.** At the end of B-2 the facet held our probe table, `FreehandDeleteProbe`. After `ctx.facets.delete`, a fresh instance under the same name found no table (`tablesBefore: ["FreehandDeleteProbe"]`, `tablesAfter: []`). This is local `wrangler dev`; it is not checked deployed.
8. **The brief's `HARNESS_WORKER_DEBUG=nebula.Galaxy.model` hides what `cast-from-a-tab` waits for.** That variable replaces the Worker's `DEBUG`, whose default enables every `nebula` namespace. The scenario's first limb reads arm A's run boundaries from `nebula.Galaxy.turn`, `nebula.Galaxy.runInTab` and `nebula.Galaxy.teardown`, so the first A run failed after 54 s waiting for a line that was never logged, though its turn had completed: it invited Gerry, made his Deal in his tab, and Gerry held `write` on `deals`. The cast runs therefore set `HARNESS_WORKER_DEBUG=nebula.Galaxy.model,nebula.Galaxy.turn,nebula.Galaxy.runInTab,nebula.Galaxy.teardown`, which changes only what is logged. The failed run's $0.0089 is in the ledger, and it is not a row: the run it is replaced by changed the logging, so it is no flake either.

## Spend ledger

| Run | Cost | Running total |
|---|---|---|
| gate attempts 1–3 | $0 | $0 |
| gate | $0.2203 | $0.2203 |
| B-1 | $0.1734 | $0.3937 |
| A-1 | $0.1493 | $0.5430 |
| B-2 | $0.1050 | $0.6480 |
| A-2 | $0.1586 | $0.8066 |
| B-3 | $0.3707 | $1.1773 |
| A-3 | $0.1606 | $1.3379 |
| B-4 | $0.1944 | $1.5323 |
| A-4 | $0.1777 | $1.7100 |
| A-c1, failed on the logging (surprise 8) | $0.0089 | $1.7189 |
| A-c1 | $0.0140 | $1.7329 |
| B-c1 | $0.0450 | $1.7779 |
| A-c2 | $0.0291 | $1.8070 |
