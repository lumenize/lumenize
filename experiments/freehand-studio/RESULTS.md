# Freehand-shaped Studio loop: results

Written as runs finish (`README.md` § *What `RESULTS.md` records*). Until the last section says so, this file is incomplete.

## Run conditions

- **Branch:** `experiment-freehand-studio`, started from `pre-alpha` at `0bceb9d2`. Arm B's code is commit `e93262ce` and later.
- **Date:** 2026-12-17, one cloud session ("Lumenize in cloud").
- **Venue:** local `wrangler dev` on the cloud machine, with Docker, through `drive.ts`. Nothing deployed, `HARNESS_TARGET_URL` never set.
- **Every run:** `HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1`, plus `HARNESS_LOCAL=1` (see § *Surprises*). Arm B adds `HARNESS_BOOT_VARS=STUDIO_ARM:B`. The `cast-from-a-tab` runs add three namespaces to `HARNESS_WORKER_DEBUG` (surprise 8).
- **Spend** is counted by `tally.mjs` from each run's `nebula.Galaxy.model` `reply` lines, at the prices below.

### List prices, dollars per million tokens

| Model | Input | Cached input | Cache write | Output |
|---|---|---|---|---|
| DeepSeek V4.1 Flash 1214 (`@cf/deepseek-ai/deepseek-v4.1-flash-1214`, Workers AI) | 0.30 | 0.006 | none billed (Workers AI reports no cache writes) | 1.20 |
| Opus 5.5 (`STUDIO_ALT_MODEL`, Messages API) | 4.00 | 0.20 | 5.00 (5-minute writes, 1.25× input) | 20.00 |

The DeepSeek rates are Workers AI's for DeepSeek V4.1 Flash. The 1214 snapshot is assumed to bill as the model it updates.

## What did not run, and why

- **Opus 5.5, every cell (H1, B1).** This session's environment had no `ANTHROPIC_API_KEY` when it started. Larry has since added it to the environment's variables, which a session reads only when it starts, so this one still cannot see it. A network secret cannot be saved for an Anthropic host, so the key can reach a session only as an environment variable, which `scripts/claude-web-session.sh` copies into `.dev.vars` at a session's start. A session started after Larry adds it can run these cells from this branch: `HARNESS_BOOT_VARS=STUDIO_ALT_MODEL_EFFORT:medium` for arm A, and `HARNESS_BOOT_VARS=STUDIO_ALT_MODEL_EFFORT:medium,STUDIO_ARM:B` for arm B.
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
| B-c2 | B | DeepSeek | FAILED | pass | pass | pass | 59 | 2.2 | 863,144 | 800,640 | 0 | 13,557 | $0.0398 | 62 | 1 | 120 | an undeclared page error: `"PROFILE" serves nodes named by an id; the call names none` |

- A-c1 passed every limb. P's wipe turn built the cast again unasked, as `define-the-cast` says, and none of its `run_in_tab` calls was refused for a node the wipe dropped.
- B-c1 passed every limb, in 85 rounds to A-c1's 23 and at 3.2 times the cost. Its scripts made 58 `readSource` and 15 `grep` calls across the three turns, against 30 `runInTab`. One script threw after 19 ms with no handle call. In P's wipe turn one `run_in_tab` call was refused with `NodeNotFoundError`, a step made before the install had put `deals` back, and the turn built the cast again.
- A-c2 passed every limb in 25 rounds. P's wipe turn built the cast again unasked, and none of its `run_in_tab` calls was refused.
- B-c2 passed every limb, and the scenario then failed on a page error it does not declare. In the wipe turn the model's tab code called `client.subscribeProfile()` with no id. The call's `snapshot` rejected with `InvalidArgumentError`, which the script caught and `run_in_tab` returned, and the page also reported the same message as an uncaught error, which is what failed the run. Earlier in the run its tab code had called `client.resources.subscribeProfile`, which does not exist, and returned a `Promise`, which cannot be sent back. Neither failed anything.

## Per cell

Spend is every counted run in the cell. The gate (arm A, landed, $0.2203) and the `cast-from-a-tab` run that failed on the logging ($0.0089, surprise 8) are outside every cell.

| Cell | Runs | Landed (e) | App landed | Spend | Cost per landed app (e) | Cost per app landed |
|---|---|---|---|---|---|---|
| `shared-lists-turn` · A · DeepSeek | 4 | 2/4 | 4/4 | $0.6462 | $0.3231 | $0.1616 |
| `shared-lists-turn` · B · DeepSeek | 4 | 3/4 | 4/4 | $0.8435 | $0.2812 | $0.2109 |

| Cell | Runs | Passed | Every limb passed | Spend | Cost per passed run | Cost per run with every limb |
|---|---|---|---|---|---|---|
| `cast-from-a-tab` · A · DeepSeek | 2 | 2/2 | 2/2 | $0.0431 | $0.0216 | $0.0216 |
| `cast-from-a-tab` · B · DeepSeek | 2 | 1/2 | 2/2 | $0.0848 | $0.0848 | $0.0424 |

What else separates the `shared-lists-turn` cells, per run:

| | Arm A | Arm B |
|---|---|---|
| Rounds | 40, 42, 41, 78 | 48, 26, 64 (+90 cut), 58 |
| Minutes | 9.7, 10.4, 10.6, 11.1 | 12.0, 7.2, 25.6, 14.1 |
| Turns that reached the 840 s deadline | 0 of 4 | 2 of 4 (B-3's first, B-4) |
| Output tokens, mean | 86,379 | 121,433 |
| Uncached input tokens, mean | 103,092 | 132,748 |

## Verdicts

- **H1, Opus: B cuts cost per landed app by at least 40% and lands at least as often. Not tested.** The Opus key was not visible to this session (§ *What did not run, and why*).
- **B1. Not tested,** for the same reason.
- **H2, OpenAI: B costs at most 3× DeepSeek-A per landed app. Not tested.** There is no OpenAI key.
- **H3, DeepSeek: B lands less often than A. Not supported.** Every `shared-lists-turn` run landed its app in both arms, 4 of 4. By the strict finding (e), B landed 3 of 4 and A 2 of 4, and every strict failure in either arm was an edit to `AGENTS.md` or `docs/` after the last build. Both `cast-from-a-tab` runs in each arm passed every limb. B-c2 then failed on a page error that its own tab code caused. Four runs per arm cannot separate these rates.
  - **What did separate the arms is time and cost, not landing.** B cost 31% more per app landed ($0.2109 against $0.1616) and twice as much per cast run with every limb passed ($0.0424 against $0.0216). B's turns read more before they wrote and spent 41% more output tokens. Two of B's four `shared-lists-turn` turns reached the one 840 s deadline an arm-B turn has (surprise 5). B-3's first turn landed nothing, and B-4 landed without telling the person what it built. Without B-3's cut first turn ($0.1847), B's cost per app landed is $0.1647, level with A's.
  - **So the landing rate held only because the deadline was generous enough.** With a shorter deadline, or a larger app, the same reading would make B land less often. The brief's H3 mechanism would then hold, for a different reason than it names: B's failures come from time spent reading, not from failed scripts. Of B's 449 `run` calls across its six runs, 2 threw and none reached its timeout.

**What this suggests for the Opus question. This is arithmetic, not a measurement.** At Opus 5.5's list prices, arm A's mean DeepSeek token counts per `shared-lists-turn` run would cost about $3.0 to $3.1: $0.90 of cached input, $0.41 to $0.52 of uncached input or cache writes, and $1.73 of output. That is about 19 times DeepSeek's $0.16, and output is 56% of it. Arm B's means would cost about $3.8 to $3.9, since its DeepSeek turns wrote more output. Opus will take a different number of rounds and tokens, so only the shape carries over: on Opus, output dominates the cost. For B to cut 40% there (H1), it would have to cut output and rounds, which on DeepSeek it increased.

## What the model did with its freedom in arm B

From each B run's `reply.json` (`scripts.mjs`) and the Galaxy's `freehand run` lines. The scripts quoted are the model's, verbatim except where `…` marks a cut.

| Run | `run` calls | Calls with more than one handle call | Using `Promise.all` | `readSource` | `grep` | `writeSource` | `buildForTurn` | `runInTab` | Scripts using `sql` |
|---|---|---|---|---|---|---|---|---|---|
| B-1 | 59 | 14 | 2 | 22 | 10 | 12 | 3 | 39 | 0 |
| B-2 | 32 | 17 | 8 | 35 | 1 | 10 | 2 | 25 | 0 |
| B-3, second turn | 63 | 34 | 7 | 24 | 3 | 26 | 5 | 91 | 0 |
| B-4 | 58 | 21 | 1 | 48 | 6 | 15 | 4 | 32 | 0 |

- **`grep` against whole-file reads.** Reads outnumbered greps in every run, 129 to 20 across the four. The model used `grep` three ways. As a file listing: `h.grep("src/**", ".")`, in B-1, B-2 and B-4. As a table of contents: `h.grep(".platform/docs/api-reference.md", "^#{1,3} ")`, in B-1, and `h.grep(".platform/docs/**", "^#+ ")` in B-3. As a search: `const r = await h.grep(".platform/**", "isPersonSub|profileId");` in B-4. It then read whole files anyway, most often `.platform/docs/api-reference.md` (5, 8, 3 and 7 times in B-1 to B-4). The scripts trimmed a read before returning it in 8 to 28 calls per run, such as B-2's `const ui = await h.readSource(".platform/docs/coding-your-ui.md"); return ui.slice(30109, 53786);`.
- **The `cast-from-a-tab` turns read the most.** For three turns that write no app code, B-c1's scripts made 58 `readSource` and 15 `grep` calls, and took 85 rounds to A-c1's 23.
- **No script used `sql`.** No turn of any B run kept a table in the facet's storage: every deletion from B-2 on found only our probe table (surprise 7).
- **Builds and waits.** B-1 and B-3 passed `timeout_s: 300` to every build script, and B-2 and B-4 left it at the default 120. Builds took 5.0 to 15.2 s. A longer timeout costs nothing here, since a `run` returns when its script does. The longest `timeout_s` in any run was 300, and no `run` call in any B run reached its timeout.
- **Edits were read-replace-write scripts that check their own anchor**, often with the build in the same script:

  ```js
  let sd = await h.readSource("src/components/ShareDialog.vue");
  // …the old and new text of one function…
  if (!sd.includes(oldFn)) throw new Error("no fn");
  sd = sd.replace(oldFn, newFn);
  console.log(await h.writeSource("src/components/ShareDialog.vue", sd));
  const report = await h.buildForTurn();
  return report;
  ```
- **Tabs in parallel.** `Promise.all` read several personas' pages at once, as in B-2:

  ```js
  const texts = await Promise.all([
    h.runInTab("sam", `return document.body.innerText.slice(0, 1200);`),
    h.runInTab("ollie", `return document.body.innerText.slice(0, 1200);`),
  ]);
  return texts;
  ```
- **The meter did not stop a turn from running out of time.** Each round's last tool result carried the meter line, minutes included. B-3's first turn read on past 13 minutes without a write, and B-4 made its first write at 10.1 minutes. The model's reasoning is not logged, so whether it read the meter is not known.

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
7. **Deleting a facet removes its SQLite.** At the end of B-2 the facet held our probe table, `FreehandDeleteProbe`. After `ctx.facets.delete`, a fresh instance under the same name found no table (`tablesBefore: ["FreehandDeleteProbe"]`, `tablesAfter: []`). All 11 deletions from B-2 to B-c2 found the probe table before and no table after. This is local `wrangler dev`; it is not checked deployed.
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
| B-c2 | $0.0398 | $1.8468 |

## Status

**Complete for what this session could run**, 2026-12-17. Every DeepSeek cell ran in full: four `shared-lists-turn` and two `cast-from-a-tab` runs per arm. No Opus or OpenAI cell ran (§ *What did not run, and why*), so H1, B1 and H2 are open. A session that starts with `ANTHROPIC_API_KEY` set can run the Opus cells from this branch with the boot variables named there. Model spend was $1.8468 of the $100 cap.
