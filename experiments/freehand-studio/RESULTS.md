# Freehand-shaped Studio loop: results

**Copied to `pre-alpha` on 2026-12-20 from the branch `experiment-freehand-studio`, commit `5008fb09`.** That branch never merges. It holds the `README.md` this file cites, the experiment's code, and the other scripts. `tally.mjs` came with this file.

Written as runs finish (`README.md` § *What `RESULTS.md` records*). Until the last section says so, this file is incomplete.

## Condition names

The brief names its arms by letter, and so do the run ids and the prose below. These are the names for each condition:

| Name | Brief's arm and model | Run ids | What the loop is |
|---|---|---|---|
| DeepSeek-CurrentHarness | arm A, DeepSeek | A-1 to A-4, A-c1, A-c2 | today's Studio loop: a tool per operation, today's prompt and guidance |
| DeepSeek-FreehandHarness | arm B, DeepSeek | B-1 to B-4, B-c1, B-c2 | one `run` tool for model-written code, a short loop contract, guidance read from files, a meter |
| Opus-CurrentHarness | arm A, Opus | OA-1 to OA-4, OA-c1, OA-c2 | as DeepSeek-CurrentHarness, on Opus 5.5 |
| Opus-FreehandHarness | arm B, Opus | OB-1 to OB-4, OB-c1, OB-c2 | as DeepSeek-FreehandHarness, on Opus 5.5 |
| Opus-RunToolOnly | B1, Opus | OB1-1 to OB1-4, OB1-c1, OB1-c2 | today's prompt and guidance, with the one `run` tool in place of today's tools, and no meter |
| Astra-CurrentHarness | arm A, GPT-6.3 Astra | AST-1 to AST-4, AST-c1, AST-c2 | as DeepSeek-CurrentHarness, on GPT-6.3 Astra |
| Astra-FreehandHarness | arm B, GPT-6.3 Astra | ASTB-1 to ASTB-4, ASTB-c1, ASTB-c2 | as DeepSeek-FreehandHarness, on GPT-6.3 Astra |
| Fable-CurrentHarness | arm A, Fable 5.2 | FA-1 to FA-4, FA-c1, FA-c2 | as DeepSeek-CurrentHarness, on Fable 5.2 |
| Fable-FreehandHarness | arm B, Fable 5.2 | FB-1 to FB-4, FB-c1, FB-c2 | as DeepSeek-FreehandHarness, on Fable 5.2 |
| DeepSeek-RunToolOnly | B1, DeepSeek | DSB1-1 to DSB1-4, DSB1-c1, DSB1-c2 | as Opus-RunToolOnly, on DeepSeek |
| DeepSeek-FreehandCoached | arm B, DeepSeek, coached | DSBP-1 to DSBP-4, DSBP-c1, DSBP-c2 | DeepSeek-FreehandHarness, plus prose on reading part of a file |
| DeepSeek-RunToolOnlyCoached | B1, DeepSeek, coached | DSB1P-1 to DSB1P-4, DSB1P-c1, DSB1P-c2 | DeepSeek-RunToolOnly, plus the same prose |
| DeepSeek-FreehandCoachedNotes | arm B, DeepSeek, coached | DSBN-1 to DSBN-4, DSBN-c1, DSBN-c2 | DeepSeek-FreehandCoached, plus notes the model keeps for later turns |
| DeepSeek-RunToolOnlyChecked | B1, DeepSeek, checked | DSB1K-1 to DSB1K-4, DSB1K-c1, DSB1K-c2 | DeepSeek-RunToolOnly, where `run` refuses a script's value over 30,000 characters |
| DeepSeek-CurrentHarnessRerun | arm A, DeepSeek | A2-1 to A2-4, A2-c1, A2-c2 | DeepSeek-CurrentHarness again, unchanged, on 2026-12-19 |
| DeepSeek-Lean | arm A, DeepSeek, coached | AL-1 to AL-4, AL-c1, AL-c2 | DeepSeek-CurrentHarness, plus five lines on working efficiently and two headings in `AGENTS.md` |
| DeepSeek-LowEffort | arm A, DeepSeek | AE-1 to AE-4, AE-c1, AE-c2 | DeepSeek-CurrentHarness, with `reasoning_effort` at `low` in place of `high` |
| DeepSeek-LeanLowEffort | arm A, DeepSeek, coached | AX-1 to AX-4, AX-c1, AX-c2 | DeepSeek-Lean and DeepSeek-LowEffort together |
| DeepSeek-CurrentHarnessBatch2 | arm A, DeepSeek | A3-1 to A3-4, A3-c1, A3-c2 | DeepSeek-CurrentHarness again, unchanged, on 2026-12-20 |
| DeepSeek-LeanLowEffortBatch2 | arm A, DeepSeek, coached | AY-1 to AY-4, AY-c1, AY-c2 | DeepSeek-LeanLowEffort again, unchanged, on 2026-12-20 |
| DeepSeek-CurrentHarnessChange | arm A, DeepSeek | A4-1 to A4-4 | DeepSeek-CurrentHarness, with a second turn that changes the app the first built |
| DeepSeek-LeanLowEffortChange | arm A, DeepSeek, coached | AZ-1 to AZ-4 | DeepSeek-LeanLowEffort, with the same second turn |

A run id ending in `-c1` or `-c2` is a `cast-from-a-tab` run; the others are `shared-lists-turn` runs.

## Run conditions

- **Branch:** `experiment-freehand-studio`, started from `pre-alpha` at `0bceb9d2`. Arm B's code is commit `e93262ce` and later.
- **Date:** 2026-12-17 to 2026-12-18, one cloud session ("Lumenize in cloud"). The Fable runs ran on 2026-12-18 between 00:05 and 01:23Z: arm A until 00:38Z, arm B from 00:46Z.
- **Venue:** local `wrangler dev` on the cloud machine, with Docker, through `drive.ts`. Nothing deployed, `HARNESS_TARGET_URL` never set.
- **Every run:** `HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1`, plus `HARNESS_LOCAL=1` (see § *Surprises*). Arm B adds `HARNESS_BOOT_VARS=STUDIO_ARM:B`. The `cast-from-a-tab` runs add three namespaces to `HARNESS_WORKER_DEBUG` (surprise 8).
- **Opus runs** add `STUDIO_ALT_MODEL_EFFORT:medium` to `HARNESS_BOOT_VARS`, and B1 runs set `STUDIO_ARM:B1`. Opus is reached through Cloudflare AI Gateway's REST API, paid from the account's Unified Billing credits, not through `api.anthropic.com` (surprise 9). Commit `e2835786` and later.
- **Astra runs** add `STUDIO_OPENAI_EFFORT:medium` to `HARNESS_BOOT_VARS`. Every model call then goes to AI Gateway's `/ai/v1/chat/completions` with model `openai/gpt-6.3-astra` and `reasoning_effort: medium`, paid from the same Unified Billing credits (commit `686add23`). Each call sends the Galaxy's session-affinity key as `prompt_cache_key`, and `cf-aig-collect-log-payload: false`.
- **Fable runs** add `STUDIO_FABLE_EFFORT:medium` to `HARNESS_BOOT_VARS`. Every model call then goes to AI Gateway's `/ai/v1/messages` with model `anthropic/claude-fable-5.2`, the way the Opus lane's calls go, paid from the same Unified Billing credits (commit `2d2a9e0a`). The calls ask for no server-side fallback, so a refusal would have ended its round as `content_filter` instead of moving the turn to another model. None of the runs' 187 Fable calls was refused: 77 in arm A and 110 in arm B.
- **Coaching runs**, 2026-12-19 from 08:06 to 14:07Z, all on DeepSeek. They set `STUDIO_ARM:B` or `STUDIO_ARM:B1`, and the coached cells add `STUDIO_READS_COACH:prose`, `STUDIO_READS_COACH:check` or `STUDIO_NOTES_COACH:on` to `HARNESS_BOOT_VARS` (commit `af3b35e1`). One queue ran them: the first run of each cell, then the second of each, and so on, then the cast runs the same way. § *The coaching* says what each kind tells the model.
- **Node:** the DeepSeek runs of 2026-12-17 ran under Node 22.23.5, the cloud image's default, and the Opus, Astra and Fable runs under Node 24.22.3, the major `.nvmrc` pins (surprise 10).
- **Spend** is counted by `tally.mjs` from each run's `nebula.Galaxy.model` `reply` lines, each counted once (surprise 16), at the prices below.

### List prices, dollars per million tokens

| Model | Input | Cached input | Cache write | Output |
|---|---|---|---|---|
| DeepSeek V4.1 Flash 1214 (`@cf/deepseek-ai/deepseek-v4.1-flash-1214`, Workers AI) | 0.30 | 0.006 | none billed (Workers AI reports no cache writes) | 1.20 |
| Opus 5.5 (`STUDIO_ALT_MODEL`, Messages API) | 4.00 | 0.20 | 5.00 (5-minute writes, 1.25× input) | 20.00 |
| GPT-6.3 Astra (`STUDIO_OPENAI_MODEL`, Chat Completions) | 8.00 | 0.40 | 10.00 (30-minute writes) | 40.00 |
| Fable 5.2 (`anthropic/claude-fable-5.2`, Messages API) | 8.00 | 0.20 | 10.00 (5-minute writes, 1.25× input) | 40.00 |

The DeepSeek rates are Workers AI's for DeepSeek V4.1 Flash. The 1214 snapshot is assumed to bill as the model it updates. Unified Billing charges the provider's list prices and adds a 5% fee when credits are bought, so the Opus and Astra costs here leave the fee out. Astra's rates double, and its output rate rises to 60, for a request over 272,000 input tokens. `tally.mjs` prices such a request at those rates, and no Astra call here came near: the largest prompt was 96,310 tokens. Astra's reasoning tokens are billed as output and counted in it.

### Dynamic Workers, at published rates

Each `run` call loads a fresh Dynamic Worker, so arms B and B1 pay for Workers that arm A never starts. `tally.mjs` prices them at Cloudflare's published rates: $0.002 for each Worker loaded, $0.30 per million requests, and $0.02 per million CPU milliseconds. A run's **Platform** cost is its `run` calls times the first two, plus the scripts' milliseconds times the third. The Galaxy logs each script's wall time, not its CPU time, so the CPU term is an upper bound. It is at most 4% of any run's platform cost: the $0.002 per Worker is nearly all of it. These figures are priced from the rates, and no bill was read to check them (surprise 21). Arm A's platform cost is $0.

**Model+platform** is the model's cost and the platform's together, and the tables and verdicts quote it. The model's cost alone stands beside it where it helps.

## What did not run, and why

- **OpenAI B1.** No `OPENAI_API_KEY`, as the brief expected. Larry chose to run GPT-6.3 Astra through AI Gateway instead, on the same Unified Billing credits as Opus: arm A first, then arm B once he had heard what it would cost. Both ran in full (Astra-CurrentHarness, Astra-FreehandHarness). B1 did not run on Astra, and no other OpenAI model ran.
- **Fable 5.2, B1.** The brief does not name Fable. Larry asked for a Fable run after the OpenAI runs, and topped up the credits for it: arm A first, then arm B. Both ran in full (Fable-CurrentHarness, Fable-FreehandHarness). B1 did not run on Fable.
- **B1 on Fable and on Astra, and coaching on Fable.** Larry decided on 2026-12-18 that none of them is wanted. The coaching ran on DeepSeek alone, since the question it asks is whether coaching makes the open-weight model competitive.

The Opus cells were first listed here as not run: this session's environment had no `ANTHROPIC_API_KEY` when it started. They ran later in the same session, through AI Gateway (surprise 9).

## The setup gate

`shared-lists-turn`, arm A, DeepSeek, unchanged: **passed on the fourth attempt**, 2026-12-17 15:46–16:02Z. Attempts one to three failed in the cloud machine's setup before any model call, so they cost nothing (§ *Surprises*).

| Run | App landed | (a) | (b) | (c) | (d) | (g) | (h) | Rounds | Builds | Minutes | Input | Cached | Cache write | Output | Cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gate | yes | pass | pass | pass (70 `run_in_tab`) | pass | pass | pass | 86 | 9 | 14.4 | 8,433,182 | 8,318,976 | 0 | 113,462 | $0.2203 |

The gate is not counted in arm A's cell. While it ran, the arm-B edits to `codegen-loop.ts` landed under `apps/nebula/src/`, which `wrangler dev` watches. Its log shows no reload, and those edits change nothing on arm A's path, but the cell's four runs are taken afresh.

## The coaching

Each kind of coaching is turned on by a boot var, so a cell needs no code change. The meter was not changed.

- **Reads, as prose** (`STUDIO_READS_COACH:prose`). A paragraph added to arm B's loop contract, and ahead of B1's prompt. It says that what a script returns stays in the context for the rest of the turn, so a script should do its reading inside and return only what the model needs, never a whole file. It shows two scripts: one returns a doc's headings, and the next returns one section by its heading. It says to read, edit and write a file in one script. `READS_COACHING` in `apps/nebula/src/freehand.ts` holds it.
- **Reads, as a check** (`STUDIO_READS_COACH:check`). The `run` tool refuses a script's value over 30,000 characters of JSON, and returns a refusal of three lines in its place: what happened, what to write instead, and why. The script has already run, so its writes stand. The Galaxy logs each refusal. It ran on B1, with no prose.
- **Notes** (`STUDIO_NOTES_COACH:on`). A paragraph added to arm B's loop contract: keep notes in `.agents/notes.md`, read them at the start of each turn, and before `mark_complete` write down what a later turn would otherwise read again. That is which doc sections answered what, the data shape, the org tree and the decisions made. It ran on arm B, with the prose on reads.

## Runs

One row per run. Findings are `shared-lists-turn`'s (a) to (h); (f) is the tree, kept in the run's artifacts.

**App landed** is the test of success. It holds when the turn did not stop at a runaway bound, its last build had no type findings and landed on `.dev`, and nothing under `src/` was written after that build. A write to `AGENTS.md`, `docs/` or `.agents/notes.md` after the last build changes nothing the preview serves, so it is not a failure. The scenario's own finding (e) does count such a write, so the tables leave (e) out.

The scenario asserts only that the agent answered. Every finding is reported, not asserted, so a run whose turn built nothing still passes the scenario (surprise 22). A run fails the scenario when a page shows an error or a toast the scenario does not declare. Where that happened to a run whose app landed, its note says why, and the per-cell tables count it in a column of its own.

- A-1 stopped `loop-detected` after its third build, which landed. It then edited `AGENTS.md` and `docs/vision.md`, and the loop detector stopped it on a repeated `edit_file` of `AGENTS.md`.
- B-2 completed. Its last build landed, and it then rewrote `AGENTS.md`.
- B-3's first turn hit the generation deadline after 90 rounds, all reading, and wrote nothing. The scenario reads a turn that wrote nothing as one that asked, and posts its answer, so a second turn ran with a deadline of its own and landed the app in 64 rounds. The row's minutes, tokens and cost are both turns'; its rounds and `run` calls are the second turn's, with the first's beside them. Of its (c) failures, 8 of 91 `runInTab` calls returned `ok: false`.
- A-2 completed. Its last build landed, and it then edited `AGENTS.md`. Its one failed `run_in_tab` (c) was the model's code: a transaction on a list its tab had not loaded, which the client refuses without `ifUnchangedSince`.
- A-3 completed and landed, with its last build after its last write. Its one failed `run_in_tab` of 28 (c) was the same as A-2's: the model's code wrote a `ShoppingItem` its tab had not loaded.
- B-4 was stopped by the generation deadline at 14.0 minutes, before it called `mark_complete`, so the person was told only that the turn ran out of time. Its fourth build had landed after its last write, so its app landed. It read for 36 rounds and 10 minutes before its first write, one file per `run`, with 3,000 to 30,000 output tokens of reasoning between them. Its last checks found that Wanda, granted `write` on one of Sally's lists, could delete it; the model restored the list, and the deadline came before it changed anything. Its one failed `run_in_tab` of 32 (c) was a query, as Sally, on the `lists` node, where no one holds a grant.
- A-4 completed and landed, with every finding passing: 78 rounds, 6 builds and 42 `run_in_tab` calls in 11.1 minutes.

The Opus runs are named with an O: OA-1 is the first Opus run in arm A. They ran in the order of the table's rows, alternating arms.

- Every Opus run landed its app. Each turn's last build landed with no type findings, and each then wrote `AGENTS.md`, `docs/personas.md`, `docs/permissions.md` or `docs/vision.md`, and nothing under `src/`.
- OB-3's first turn read for 7 rounds, wrote nothing, and asked the person to confirm a plan. The scenario answered, and the second turn built the app in 23 rounds. The row's minutes, tokens and cost are both turns'; its rounds and `run` calls are the second turn's, with the first's beside them. Its one script that threw called `h.listSources()`, which the handle does not have.
- OB-4 ended with a reply and no `mark_complete` call (stop `no-tool-calls`). The reply told the person what was built.
- OA-4 made one build and said it had picked a data model because the request named none.
- The B1 runs (OB1-1 to OB1-4) ran after the A and B runs. Every one landed its app.
- OB1-3's first turn, like OB-3's, read for 5 rounds and asked the person to confirm a plan; the second turn built the app in 29 rounds. The row counts as OB-3's does.
- Three of the four B1 runs ended with a reply and no `mark_complete` call (stop `no-tool-calls`); each reply told the person what was built.
- The Astra runs (AST-1 to AST-4) ran after the Opus runs. Every one landed its app.
- Every Astra run's first turn read for 3 rounds, wrote nothing, and asked the person to confirm a plan, as OB-3's and OB1-3's did. The scenario answered, and the second turn built the app. The rows count as OB-3's does.
- Every Astra run's second turn took the same path: 16 `read_file` calls, 14 to 16 `write_file` and `edit_file` calls, 2 builds, 14 to 17 `run_in_tab` calls, none of which failed, and `mark_complete`.
- The Astra arm-B runs (ASTB-1 to ASTB-4) ran after the Astra arm-A runs. Every one landed its app.
- Every ASTB run's first turn read for 6 rounds in 5 `run` calls, wrote nothing, and asked the person to confirm a plan. The rows count as OB-3's does.
- ASTB-1 ended with a reply and no `mark_complete` call (stop `no-tool-calls`). The reply told the person what was built.
- Three ASTB runs failed (c) on one `run_in_tab` call each, and each was the model's code. ASTB-1 and ASTB-3 asked the tab `me` to run code before their first build, when the page had no client yet, so the tab did not answer in 20 s. ASTB-2 named a node `'space-'+id` with a whole UUID, 42 characters, and the client refused a slug over 30.
- **ASTB-2 then failed the scenario on a page error.** Its findings held except (c), and the scenario failed on an error it does not declare: `TypeError: Cannot read properties of null (reading 'sub')` in a component's `setup`, on Eli's page, with the toast "Something on this page broke." The app reads `client.claims.sub` into a constant in its `setup`. `api-reference.md` § *client.claims* says that cannot be null in a Studio-generated app, because the bootstrap awaits `ready` before any component renders. 15 of the 29 `shared-lists-turn` apps before the Fable runs, on all three of their models, read it the same way, as did FA-3's on Fable. FB-2's read it into a module-level constant. Only ASTB-2's page found it null. So the evidence points at the platform, not the model's code. The cause is not found, and the run was not repeated (surprise 18).
- The Fable runs (FA-1 to FA-4) ran after the Astra runs. Every one landed its app.
- No Fable run asked first. Each built the app in one turn of 10 to 13 rounds, the fewest of any condition.
- Every Fable run's first round read the same eight files at once: the three skills and five platform docs, about 114,000 tokens. FA-1 read the app's own files in the same round, and the others in the next. Each then wrote the app in one or two rounds of up to 15 calls, and built once (FA-1, FA-4) or twice (FA-2, FA-3).
- FA-2 and FA-3 failed (c) on one `run_in_tab` call each, and each was the model's code: it asked the tab `me` to run code before its first build, as ASTB-1 and ASTB-3 did, and the tab did not answer in 20 s.
- FA-4's third round reached the reply's 32,768-token limit, and the loop refused the file it cut off (surprise 20).
- The Fable runs took 6.2 to 8.8 minutes, longer than Opus's or Astra's on today's harness, in fewer rounds. Its rounds were long: FA-1's second wrote 29,176 output tokens.
- The Fable arm-B runs (FB-1 to FB-4) ran after the Fable arm-A runs. Every one landed its app.
- No FB run asked first. Each built the app in one turn of 14 to 25 rounds, in 5.7 to 10.0 minutes.
- FB-1 and FB-4 ended with a reply and no `mark_complete` call (stop `no-tool-calls`). Each reply told the person what was built.
- FB-1 and FB-2 failed (c), and each failure was the model's code. FB-1 failed 1 of its 33 `runInTab` calls and FB-2 2 of its 38. One in each asked the tab `me` to run code before the first build, as FA-2 and FA-3 did, and the tab did not answer in 20 s. FB-2's other one clicked "Done" in Olive's dialog, and the tab loaded afresh while the code was running.
- **FB-2 then failed the scenario on a toast it does not declare.** Its findings held except (c), and the scenario failed on the platform's toast "You cannot see part of this page.", shown twice. The model's tab code caused it. A script sent Vic to the `?list=` address of Olive's "Hardware store", a list Vic cannot read. The app showed its own refusal there, naming the list's owner, and left another refused read on the page unhandled. The platform shows that toast for a refused read the page has not handled by its next render (`refusedReadToast` in `create-nebula-client.ts`). The cells count FB-2 as landed, as they count ASTB-2; the verdict gives the number without it.

- The coaching runs are named for their cell: DSB1 is DeepSeek-RunToolOnly, DSBP DeepSeek-FreehandCoached, DSB1P DeepSeek-RunToolOnlyCoached, DSBN DeepSeek-FreehandCoachedNotes and DSB1K DeepSeek-RunToolOnlyChecked. They ran in the order of the table's rows. A `run` count is the last turn's, from its `reply.json`; the platform cost counts every turn's.
- 12 of the 20 coaching runs landed their app, and every one of the 8 that did not had reached the 840 s deadline. Six of the 8 had not built at all. DSBP-3's last build had a type finding, and DSB1K-4's last of three builds returned no report. 14 of the 20 reached the deadline at least once.
- Six coaching runs took two turns. In DSB1-2, DSB1K-1, DSB1K-2 and DSB1K-3 the first turn reached the deadline having written nothing, so the scenario read it as one that asked, posted its answer, and a second turn ran (as B-3's did). DSB1K-1's second turn landed the app; the other three reached the deadline again. In DSBP-3 and DSB1K-4 the first turn asked the person to confirm a plan. The rows mark the first turn's rounds `cut` or `asking`.
- DSB1-3's app landed, and the scenario then crashed in its own code before it saved the run's artifacts (surprise 23). Its row has no `run` count.
- Four runs whose app landed then failed the scenario on a page error or a toast. DSB1-4, DSBN-1 and DSB1K-1 failed on `client.claims` being null in a component's `setup`, on a persona's page, as ASTB-2 did (surprise 18). DSBP-1 failed on the toast "You cannot see part of this page.", shown twice, as FB-2 did.
- DSBN-2's last build landed, and the turn then wrote `AGENTS.md` and `.agents/notes.md`. DSBN-1's last write was `.agents/notes.md`. Neither is a failure.
- 4 of the 20 runs failed (c), on 1 to 3 `run_in_tab` calls each.

| # | Scenario | Arm | Model | App landed | (a) | (b) | (c) | (d) | (g) | (h) | Rounds | Minutes | Input | Cached | Cache write | Output | Model cost | Platform | Model+platform | `run` calls | threw | longest `timeout_s` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A-1 | shared-lists-turn | A | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 40 | 9.7 | 3,603,801 | 3,502,016 | 0 | 81,432 | $0.1493 | $0.0000 | $0.1493 | – | – | – |
| A-2 | shared-lists-turn | A | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 42 | 10.4 | 3,603,150 | 3,507,328 | 0 | 90,639 | $0.1586 | $0.0000 | $0.1586 | – | – | – |
| B-1 | shared-lists-turn | B | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 48 | 12.0 | 4,001,089 | 3,892,736 | 0 | 97,929 | $0.1734 | $0.1188 | $0.2922 | 59 | 0 | 300 |
| B-2 | shared-lists-turn | B | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 26 | 7.2 | 1,650,883 | 1,570,048 | 0 | 59,428 | $0.1050 | $0.0644 | $0.1693 | 32 | 0 | default 120 |
| B-3 | shared-lists-turn | B | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 64 (+90 cut) | 25.6 | 8,236,565 | 7,996,224 | 0 | 208,871 | $0.3707 | $0.3080 | $0.6788 | 63 (+90 cut) | 0 | 300 |
| A-3 | shared-lists-turn | A | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 41 | 10.6 | 3,775,936 | 3,673,728 | 0 | 89,929 | $0.1606 | $0.0000 | $0.1606 | – | – | – |
| B-4 | shared-lists-turn | B | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 58 | 14.1 | 3,524,952 | 3,423,488 | 0 | 119,505 | $0.1944 | $0.1167 | $0.3111 | 58 | 0 | default 120 |
| A-4 | shared-lists-turn | A | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 78 | 11.1 | 7,406,184 | 7,293,632 | 0 | 83,514 | $0.1777 | $0.0000 | $0.1777 | – | – | – |
| OA-1 | shared-lists-turn | A | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 16 | 4.9 | 1,709,450 | 1,575,233 | 134,181 | 29,808 | $1.5823 | $0.0000 | $1.5823 | – | – | – |
| OB-1 | shared-lists-turn | B | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 29 | 9.0 | 1,961,089 | 1,866,863 | 94,166 | 51,302 | $1.8705 | $0.0566 | $1.9271 | 28 | 0 | 300 |
| OA-2 | shared-lists-turn | A | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 18 | 4.9 | 2,069,628 | 1,932,146 | 137,442 | 29,154 | $1.6569 | $0.0000 | $1.6569 | – | – | – |
| OB-2 | shared-lists-turn | B | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 16 | 4.9 | 1,118,239 | 1,019,426 | 98,779 | 27,991 | $1.2577 | $0.0325 | $1.2902 | 16 | 0 | 300 |
| OA-3 | shared-lists-turn | A | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 15 | 5.2 | 1,707,202 | 1,571,871 | 135,299 | 33,146 | $1.6539 | $0.0000 | $1.6539 | – | – | – |
| OB-3 | shared-lists-turn | B | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 23 (+7 asking) | 7.2 | 1,947,655 | 1,785,504 | 162,087 | 40,650 | $1.9808 | $0.0586 | $2.0394 | 23 (+6 asking) | 1 | 300 |
| OA-4 | shared-lists-turn | A | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 15 | 4.8 | 1,870,021 | 1,722,053 | 147,936 | 30,222 | $1.6887 | $0.0000 | $1.6887 | – | – | – |
| OB-4 | shared-lists-turn | B | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 23 | 7.1 | 1,501,292 | 1,411,167 | 90,077 | 37,184 | $1.4765 | $0.0489 | $1.5254 | 24 | 0 | 300 |
| OB1-1 | shared-lists-turn | B1 | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 19 | 5.6 | 1,311,115 | 1,220,871 | 90,204 | 33,549 | $1.3663 | $0.0365 | $1.4028 | 18 | 0 | 300 |
| OB1-2 | shared-lists-turn | B1 | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 24 | 6.9 | 1,766,770 | 1,677,472 | 89,248 | 39,844 | $1.5788 | $0.0465 | $1.6253 | 23 | 0 | 300 |
| OB1-3 | shared-lists-turn | B1 | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 29 (+5 asking) | 9.5 | 2,319,654 | 2,203,368 | 116,214 | 53,178 | $2.0856 | $0.0647 | $2.1503 | 28 (+4 asking) | 0 | 300 |
| OB1-4 | shared-lists-turn | B1 | Opus 5.5 | yes | pass | pass | pass | pass | pass | pass | 21 | 7.7 | 1,750,940 | 1,644,937 | 105,959 | 43,192 | $1.7228 | $0.0407 | $1.7635 | 20 | 0 | 300 |
| AST-1 | shared-lists-turn | A | GPT-6.3 Astra | yes | pass | pass | pass | pass | pass | pass | 16 (+3 asking) | 3.7 | 1,312,236 | 1,191,285 | 120,894 | 10,696 | $2.1137 | $0.0000 | $2.1137 | – | – | – |
| AST-2 | shared-lists-turn | A | GPT-6.3 Astra | yes | pass | pass | pass | pass | pass | pass | 20 (+3 asking) | 4.3 | 1,587,485 | 1,466,184 | 121,232 | 10,685 | $2.2267 | $0.0000 | $2.2267 | – | – | – |
| AST-3 | shared-lists-turn | A | GPT-6.3 Astra | yes | pass | pass | pass | pass | pass | pass | 19 (+3 asking) | 4.3 | 1,506,325 | 1,392,217 | 114,042 | 10,461 | $2.1163 | $0.0000 | $2.1163 | – | – | – |
| AST-4 | shared-lists-turn | A | GPT-6.3 Astra | yes | pass | pass | pass | pass | pass | pass | 19 (+3 asking) | 4.6 | 1,519,824 | 1,398,416 | 121,342 | 11,553 | $2.2354 | $0.0000 | $2.2354 | – | – | – |
| ASTB-1 | shared-lists-turn | B | GPT-6.3 Astra | yes | pass | pass | FAIL | pass | pass | pass | 28 (+6 asking) | 5.2 | 818,005 | 768,319 | 49,584 | 10,965 | $1.2426 | $0.0649 | $1.3075 | 27 (+5 asking) | 0 | default 120 |
| ASTB-2 | shared-lists-turn | B | GPT-6.3 Astra | yes | pass | pass | FAIL | pass | pass | pass | 27 (+6 asking) | 4.6 | 632,666 | 589,946 | 42,621 | 9,466 | $1.0416 | $0.0624 | $1.1041 | 26 (+5 asking) | 0 | default 120 |
| ASTB-3 | shared-lists-turn | B | GPT-6.3 Astra | yes | pass | pass | FAIL | pass | pass | pass | 33 (+6 asking) | 6.5 | 977,704 | 924,326 | 53,261 | 13,014 | $1.4238 | $0.0748 | $1.4986 | 32 (+5 asking) | 1 | default 120 |
| ASTB-4 | shared-lists-turn | B | GPT-6.3 Astra | yes | pass | pass | pass | pass | pass | pass | 31 (+6 asking) | 5.4 | 855,506 | 805,196 | 50,199 | 12,525 | $1.3260 | $0.0704 | $1.3964 | 30 (+5 asking) | 0 | default 120 |
| FA-1 | shared-lists-turn | A | Fable 5.2 | yes | pass | pass | pass | pass | pass | pass | 13 | 6.2 | 1,754,521 | 1,603,238 | 151,255 | 37,565 | $3.3360 | $0.0000 | $3.3360 | – | – | – |
| FA-2 | shared-lists-turn | A | Fable 5.2 | yes | pass | pass | FAIL | pass | pass | pass | 13 | 8.8 | 1,679,306 | 1,536,938 | 142,340 | 46,058 | $3.5733 | $0.0000 | $3.5733 | – | – | – |
| FA-3 | shared-lists-turn | A | Fable 5.2 | yes | pass | pass | FAIL | pass | pass | pass | 10 | 7.1 | 1,269,181 | 1,245,332 | 23,825 | 36,712 | $1.9560 | $0.0000 | $1.9560 | – | – | – |
| FA-4 | shared-lists-turn | A | Fable 5.2 | yes | pass | pass | pass | pass | pass | pass | 12 | 7.4 | 1,601,556 | 1,571,660 | 29,870 | 45,057 | $2.4155 | $0.0000 | $2.4155 | – | – | – |
| FB-1 | shared-lists-turn | B | Fable 5.2 | yes | pass | pass | FAIL | pass | pass | pass | 19 | 8.9 | 1,774,729 | 1,653,279 | 121,410 | 43,630 | $3.2903 | $0.0416 | $3.3319 | 20 | 0 | default 120 |
| FB-2 | shared-lists-turn | B | Fable 5.2 | yes | pass | pass | FAIL | pass | pass | pass | 25 | 10.0 | 2,077,037 | 1,971,667 | 105,318 | 46,632 | $3.3132 | $0.0541 | $3.3673 | 26 | 0 | default 120 |
| FB-3 | shared-lists-turn | B | Fable 5.2 | yes | pass | pass | pass | pass | pass | pass | 14 | 5.7 | 1,201,231 | 1,090,341 | 110,860 | 30,660 | $2.5533 | $0.0307 | $2.5840 | 15 | 0 | 300 |
| FB-4 | shared-lists-turn | B | Fable 5.2 | yes | pass | pass | pass | pass | pass | pass | 14 | 5.8 | 1,222,307 | 1,108,023 | 114,254 | 30,537 | $2.5859 | $0.0309 | $2.6167 | 15 | 0 | 300 |
| DSB1-1 | shared-lists-turn | B1 | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 49 | 9.6 | 3,750,966 | 3,659,712 | 0 | 79,229 | $0.1444 | $0.1108 | $0.2552 | 55 | 0 | default 120 |
| DSBP-1 | shared-lists-turn | B + prose | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 62 | 8.7 | 3,892,812 | 3,812,736 | 0 | 69,508 | $0.1303 | $0.1415 | $0.2718 | 70 | 0 | default 120 |
| DSB1P-1 | shared-lists-turn | B1 + prose | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 40 | 14.1 | 2,234,226 | 2,149,248 | 0 | 132,221 | $0.1971 | $0.0803 | $0.2774 | 40 | 1 | default 120 |
| DSBN-1 | shared-lists-turn | B + prose + notes | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 52 | 8.5 | 3,261,946 | 3,179,200 | 0 | 72,489 | $0.1309 | $0.1027 | $0.2335 | 51 | 0 | default 120 |
| DSB1K-1 | shared-lists-turn | B1 + check | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 72 (+82 cut) | 28.1 | 8,238,512 | 8,076,544 | 0 | 235,682 | $0.3799 | $0.3250 | $0.7048 | 82 | 2 | 300 |
| DSB1-2 | shared-lists-turn | B1 | DeepSeek | no | FAIL | pass | pass | pass | FAIL | pass | 55 (+55 cut) | 28.1 | 3,391,196 | 3,287,936 | 0 | 252,742 | $0.3540 | $0.3141 | $0.6681 | 79 | 1 | default 120 |
| DSBP-2 | shared-lists-turn | B + prose | DeepSeek | no | FAIL | pass | pass | pass | FAIL | pass | 24 | 14.1 | 932,368 | 866,496 | 0 | 120,482 | $0.1695 | $0.0900 | $0.2596 | 45 | 0 | default 120 |
| DSB1P-2 | shared-lists-turn | B1 + prose | DeepSeek | no | FAIL | pass | pass | pass | FAIL | pass | 28 | 14.1 | 1,071,712 | 1,011,840 | 0 | 120,763 | $0.1689 | $0.0560 | $0.2250 | 28 | 1 | default 120 |
| DSBN-2 | shared-lists-turn | B + prose + notes | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 52 | 11.5 | 3,511,434 | 3,423,488 | 0 | 99,117 | $0.1659 | $0.1030 | $0.2688 | 51 | 0 | default 120 |
| DSB1K-2 | shared-lists-turn | B1 + check | DeepSeek | no | FAIL | pass | pass | pass | FAIL | pass | 81 (+83 cut) | 28.1 | 5,158,301 | 5,050,624 | 0 | 221,450 | $0.3283 | $0.3261 | $0.6544 | 81 | 1 | default 120 |
| DSB1-3 | shared-lists-turn | B1 | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 51 | 14.1 | 4,532,268 | 4,413,632 | 0 | 124,327 | $0.2113 | $0.1028 | $0.3140 | – | – | – |
| DSBP-3 | shared-lists-turn | B + prose | DeepSeek | no | pass | pass | pass | pass | pass | pass | 33 (+23 asking) | 22.3 | 2,165,243 | 2,023,360 | 0 | 199,869 | $0.2945 | $0.1402 | $0.4347 | 33 | 0 | default 120 |
| DSB1P-3 | shared-lists-turn | B1 + prose | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 47 | 14.0 | 2,693,222 | 2,619,264 | 0 | 124,060 | $0.1868 | $0.0945 | $0.2813 | 47 | 0 | default 120 |
| DSBN-3 | shared-lists-turn | B + prose + notes | DeepSeek | yes | pass | pass | FAIL | pass | pass | pass | 46 | 14.0 | 2,501,260 | 2,423,872 | 0 | 122,780 | $0.1851 | $0.0922 | $0.2773 | 46 | 0 | default 120 |
| DSB1K-3 | shared-lists-turn | B1 + check | DeepSeek | no | FAIL | pass | pass | pass | FAIL | pass | 30 (+54 cut) | 28.1 | 3,589,658 | 3,445,632 | 0 | 240,695 | $0.3527 | $0.1661 | $0.5188 | 30 | 1 | default 120 |
| DSB1-4 | shared-lists-turn | B1 | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 77 | 13.0 | 7,009,553 | 6,902,272 | 0 | 107,300 | $0.2024 | $0.1719 | $0.3742 | 85 | 1 | 300 |
| DSBP-4 | shared-lists-turn | B + prose | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 44 | 6.7 | 2,385,969 | 2,308,736 | 0 | 58,124 | $0.1068 | $0.0864 | $0.1931 | 43 | 1 | default 120 |
| DSB1P-4 | shared-lists-turn | B1 + prose | DeepSeek | yes | pass | pass | pass | pass | pass | pass | 41 | 14.1 | 2,143,475 | 2,078,656 | 0 | 122,010 | $0.1783 | $0.0823 | $0.2606 | 41 | 1 | default 120 |
| DSBN-4 | shared-lists-turn | B + prose + notes | DeepSeek | no | FAIL | pass | pass | pass | FAIL | pass | 33 | 14.1 | 1,252,709 | 1,179,008 | 0 | 99,452 | $0.1485 | $0.0660 | $0.2145 | 33 | 0 | default 120 |
| DSB1K-4 | shared-lists-turn | B1 + check | DeepSeek | no | pass | pass | pass | pass | pass | pass | 67 (+24 asking) | 25.3 | 5,550,548 | 5,391,744 | 0 | 203,152 | $0.3238 | $0.2228 | $0.5466 | 67 | 2 | 300 |

### `cast-from-a-tab`

Three turns on one app: O asks for the cast, O asks for a deal as Gerry, and P asks for a wipe. A limb passes when the scenario printed it. Rounds, tokens and cost are all three turns'; minutes are the whole run, boot included.

| # | Arm | Model | Verdict | Limb 1 | Limb 2 | Limb 3 | Rounds | Minutes | Input | Cached | Cache write | Output | Model cost | Platform | Model+platform | `run` calls | threw | longest `timeout_s` | Failure |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A-c1 | A | DeepSeek | PASSED | pass | pass | pass | 23 | 1.1 | 270,510 | 250,240 | 0 | 5,380 | $0.0140 | $0.0000 | $0.0140 | – | – | – |  |
| B-c1 | B | DeepSeek | PASSED | pass | pass | pass | 85 | 2.8 | 1,145,281 | 1,080,256 | 0 | 15,844 | $0.0450 | $0.1701 | $0.2151 | 85 | 1 | 120 |  |
| A-c2 | A | DeepSeek | PASSED | pass | pass | pass | 25 | 1.3 | 582,433 | 516,992 | 0 | 5,298 | $0.0291 | $0.0000 | $0.0291 | – | – | – |  |
| B-c2 | B | DeepSeek | FAILED | pass | pass | pass | 53 | 2.2 | 733,119 | 673,024 | 0 | 12,026 | $0.0365 | $0.1101 | $0.1466 | 55 | 1 | 120 | an undeclared page error: `"PROFILE" serves nodes named by an id; the call names none` |
| OA-c1 | A | Opus 5.5 | PASSED | pass | pass | pass | 16 | 1.2 | 237,153 | 204,839 | 32,276 | 3,760 | $0.2777 | $0.0000 | $0.2777 | – | – | – |  |
| OB-c1 | B | Opus 5.5 | PASSED | pass | pass | pass | 23 | 1.6 | 293,426 | 240,866 | 52,508 | 5,205 | $0.4150 | $0.0401 | $0.4551 | 20 | 0 | 120 |  |
| OA-c2 | A | Opus 5.5 | PASSED | pass | pass | pass | 16 | 1.1 | 237,415 | 220,521 | 16,856 | 3,805 | $0.2046 | $0.0000 | $0.2046 | – | – | – |  |
| OB-c2 | B | Opus 5.5 | PASSED | pass | pass | pass | 25 | 3.0 | 252,128 | 209,073 | 42,999 | 5,190 | $0.3608 | $0.0460 | $0.4069 | 23 | 0 | 120 |  |
| OB1-c1 | B1 | Opus 5.5 | PASSED | pass | pass | pass | 17 | 1.2 | 231,047 | 204,049 | 26,958 | 4,062 | $0.2570 | $0.0280 | $0.2850 | 14 | 0 | 120 |  |
| OB1-c2 | B1 | Opus 5.5 | PASSED | pass | pass | pass | 16 | 1.3 | 211,097 | 186,343 | 24,716 | 3,953 | $0.2401 | $0.0260 | $0.2661 | 13 | 0 | 120 |  |
| AST-c1 | A | GPT-6.3 Astra | PASSED | pass | pass | pass | 16 | 1.4 | 301,751 | 234,645 | 67,058 | 1,396 | $0.8207 | $0.0000 | $0.8207 | – | – | – |  |
| AST-c2 | A | GPT-6.3 Astra | PASSED | pass | pass | pass | 18 | 1.4 | 349,638 | 276,115 | 73,469 | 1,579 | $0.9087 | $0.0000 | $0.9087 | – | – | – |  |
| ASTB-c1 | B | GPT-6.3 Astra | PASSED | pass | pass | pass | 31 | 2.0 | 126,983 | 107,477 | 19,413 | 1,913 | $0.3144 | $0.0560 | $0.3704 | 28 | 0 | 120 |  |
| ASTB-c2 | B | GPT-6.3 Astra | PASSED | pass | pass | pass | 30 | 1.9 | 112,327 | 94,116 | 18,121 | 1,954 | $0.2977 | $0.0540 | $0.3518 | 27 | 1 | 120 |  |
| FA-c1 | A | Fable 5.2 | PASSED | pass | pass | pass | 14 | 1.3 | 210,194 | 185,481 | 24,679 | 4,383 | $0.4595 | $0.0000 | $0.4595 | – | – | – |  |
| FA-c2 | A | Fable 5.2 | PASSED | pass | pass | pass | 15 | 1.4 | 227,957 | 210,110 | 17,811 | 4,544 | $0.4022 | $0.0000 | $0.4022 | – | – | – |  |
| FB-c1 | B | Fable 5.2 | PASSED | pass | pass | pass | 18 | 3.5 | 194,767 | 148,092 | 46,633 | 6,415 | $0.7529 | $0.0300 | $0.7829 | 15 | 0 | 120 |  |
| FB-c2 | B | Fable 5.2 | PASSED | pass | pass | pass | 20 | 1.8 | 267,143 | 213,346 | 53,751 | 5,276 | $0.7916 | $0.0340 | $0.8256 | 17 | 0 | 120 |  |
| DSB1-c1 | B1 | DeepSeek | PASSED | pass | pass | pass | 33 | 1.6 | 596,566 | 542,976 | 0 | 8,852 | $0.0300 | $0.0622 | $0.0921 | 31 | 1 | 120 |  |
| DSBP-c1 | B + prose | DeepSeek | PASSED | pass | pass | pass | 47 | 3.8 | 560,141 | 513,344 | 0 | 14,995 | $0.0351 | $0.1160 | $0.1512 | 58 | 1 | 120 |  |
| DSB1P-c1 | B1 + prose | DeepSeek | PASSED | pass | pass | pass | 43 | 1.9 | 620,385 | 582,400 | 0 | 10,820 | $0.0279 | $0.0920 | $0.1199 | 46 | 1 | 120 |  |
| DSBN-c1 | B + prose + notes | DeepSeek | PASSED | pass | pass | pass | 38 | 3.3 | 407,206 | 362,624 | 0 | 10,817 | $0.0285 | $0.0700 | $0.0986 | 35 | 1 | 120 |  |
| DSB1K-c1 | B1 + check | DeepSeek | PASSED | pass | pass | pass | 27 | 1.2 | 373,899 | 338,048 | 0 | 7,058 | $0.0213 | $0.0581 | $0.0793 | 29 | 0 | 120 |  |
| DSB1-c2 | B1 | DeepSeek | PASSED | pass | pass | pass | 31 | 1.4 | 399,441 | 367,232 | 0 | 8,177 | $0.0217 | $0.0660 | $0.0877 | 33 | 0 | 120 |  |
| DSBP-c2 | B + prose | DeepSeek | PASSED | pass | pass | pass | 33 | 2.8 | 267,642 | 234,880 | 0 | 8,153 | $0.0210 | $0.0780 | $0.0991 | 39 | 1 | 120 |  |
| DSB1P-c2 | B1 + prose | DeepSeek | PASSED | pass | pass | pass | 45 | 2.2 | 602,297 | 565,824 | 0 | 12,333 | $0.0291 | $0.0864 | $0.1155 | 43 | 0 | 120 |  |
| DSBN-c2 | B + prose + notes | DeepSeek | PASSED | pass | pass | pass | 33 | 1.6 | 445,520 | 395,392 | 0 | 8,903 | $0.0281 | $0.0600 | $0.0881 | 30 | 0 | 120 |  |
| DSB1K-c2 | B1 + check | DeepSeek | PASSED | pass | pass | pass | 48 | 2.5 | 605,805 | 570,240 | 0 | 11,910 | $0.0284 | $0.0906 | $0.1190 | 45 | 1 | 120 |  |

- A-c1 passed every limb. P's wipe turn built the cast again unasked, as `define-the-cast` says, and none of its `run_in_tab` calls was refused for a node the wipe dropped.
- B-c1 passed every limb, in 85 rounds to A-c1's 23 and at 3.2 times the cost. Its scripts made 58 `readSource` and 15 `grep` calls across the three turns, against 30 `runInTab`. One script threw after 19 ms with no handle call. In P's wipe turn one `run_in_tab` call was refused with `NodeNotFoundError`, a step made before the install had put `deals` back, and the turn built the cast again.
- A-c2 passed every limb in 25 rounds. P's wipe turn built the cast again unasked, and none of its `run_in_tab` calls was refused.
- B-c2 passed every limb, and the scenario then failed on a page error it does not declare. In the wipe turn the model's tab code called `client.subscribeProfile()` with no id. The call's `snapshot` rejected with `InvalidArgumentError`, which the script caught and `run_in_tab` returned, and the page also reported the same message as an uncaught error, which is what failed the run. Earlier in the run its tab code had called `client.resources.subscribeProfile`, which does not exist, and returned a `Promise`, which cannot be sent back. Neither failed anything.
- Every Opus cast run passed every limb. Opus finished the three turns in 16 rounds in arm A, 23 or 25 in arm B and 16 or 17 in B1, against DeepSeek's 23 to 85. In P's wipe turn none of their `run_in_tab` calls was refused for a node the wipe dropped.
- Both Astra cast runs passed every limb, in 16 and 18 rounds. In P's wipe turn none of their `run_in_tab` calls was refused, and the turn built the cast again. They cost 3.6 times Opus's arm-A cast runs, and cache writes were 81% of that cost (surprise 15).
- Both Astra arm-B cast runs passed every limb, in 31 and 30 rounds, at 35% of the arm-A runs' cost. Their scripts made 34 `readSource`, 16 `grep` and 19 `runInTab` calls across the two runs. In P's wipe turn none of their `run_in_tab` calls was refused. One script in ASTB-c2 threw after 15 ms, having called `readSource` and `grep`; the cast run's log does not keep the error.
- Both Fable cast runs passed every limb, in 14 and 15 rounds. In P's wipe turn none of their `run_in_tab` calls was refused, and the turn built the cast again. They cost 1.8 times Opus's arm-A cast runs ($0.4309 against $0.2412 a run) and half what Astra's arm-A cast runs cost.
- Both Fable arm-B cast runs passed every limb, in 18 and 20 rounds. In P's wipe turn none of their `run_in_tab` calls was refused. FB-c2's wipe turn built the cast again, and FB-c1's did not: it ran code in Gerry's tab, and `deals` held no grant after the wipe. The limb asserts the wipe, so it passed. The runs cost 79% more than Fable's arm-A cast runs ($0.7723 against $0.4309 a run), as Opus's arm-B cast runs cost 61% more than its arm-A ones. They wrote more than twice arm A's tokens to the cache: 50,192 a run against 21,245.

## Per cell

Spend is every counted run in the cell. The gate (arm A, landed, $0.2203) and the `cast-from-a-tab` run that failed on the logging ($0.0044, surprise 8) are outside every cell. **App landed** is the test of success (§ *Runs*). **Landed and passed** also asks that the scenario passed. It leaves out the runs whose app landed and whose page then showed an error or a toast the scenario does not declare: ASTB-2, FB-2, DSB1-4, DSBP-1, DSBN-1 and DSB1K-1. It also leaves out DSB1-3, where the scenario crashed in its own code. The cost per app landed is the cell's whole spend over the apps that landed, so a run that landed nothing still counts in it.

| Cell | Runs | App landed | Landed and passed | Minutes, mean | Model | Platform | Model+platform | Model+platform per app landed | Model alone, per app landed |
|---|---|---|---|---|---|---|---|---|---|
| `shared-lists-turn` · DeepSeek-CurrentHarness | 4 | 4/4 | 4/4 | 10.4 | $0.6462 | $0.0000 | $0.6462 | $0.1616 | $0.1616 |
| `shared-lists-turn` · DeepSeek-FreehandHarness | 4 | 4/4 | 4/4 | 14.7 | $0.8435 | $0.6079 | $1.4514 | $0.3629 | $0.2109 |
| `shared-lists-turn` · DeepSeek-RunToolOnly | 4 | 3/4 | 1/4 | 16.2 | $0.9121 | $0.6996 | $1.6117 | $0.5372 | $0.3040 |
| `shared-lists-turn` · DeepSeek-FreehandCoached | 4 | 2/4 | 1/4 | 12.9 | $0.7011 | $0.4581 | $1.1592 | $0.5796 | $0.3506 |
| `shared-lists-turn` · DeepSeek-RunToolOnlyCoached | 4 | 3/4 | 3/4 | 14.1 | $0.7311 | $0.3131 | $1.0442 | $0.3481 | $0.2437 |
| `shared-lists-turn` · DeepSeek-FreehandCoachedNotes | 4 | 3/4 | 2/4 | 12.0 | $0.6304 | $0.3639 | $0.9943 | $0.3314 | $0.2101 |
| `shared-lists-turn` · DeepSeek-RunToolOnlyChecked | 4 | 1/4 | 0/4 | 27.4 | $1.3847 | $1.0400 | $2.4247 | $2.4247 | $1.3847 |
| `shared-lists-turn` · Opus-CurrentHarness | 4 | 4/4 | 4/4 | 5.0 | $6.5818 | $0.0000 | $6.5818 | $1.6455 | $1.6455 |
| `shared-lists-turn` · Opus-FreehandHarness | 4 | 4/4 | 4/4 | 7.0 | $6.5855 | $0.1966 | $6.7821 | $1.6955 | $1.6464 |
| `shared-lists-turn` · Opus-RunToolOnly | 4 | 4/4 | 4/4 | 7.4 | $6.7535 | $0.1884 | $6.9419 | $1.7355 | $1.6884 |
| `shared-lists-turn` · Astra-CurrentHarness | 4 | 4/4 | 4/4 | 4.2 | $8.6921 | $0.0000 | $8.6921 | $2.1730 | $2.1730 |
| `shared-lists-turn` · Astra-FreehandHarness | 4 | 4/4 | 3/4 | 5.4 | $5.0340 | $0.2725 | $5.3065 | $1.3266 | $1.2585 |
| `shared-lists-turn` · Fable-CurrentHarness | 4 | 4/4 | 4/4 | 7.4 | $11.2808 | $0.0000 | $11.2808 | $2.8202 | $2.8202 |
| `shared-lists-turn` · Fable-FreehandHarness | 4 | 4/4 | 3/4 | 7.6 | $11.7427 | $0.1573 | $11.9000 | $2.9750 | $2.9357 |

Every `cast-from-a-tab` run passed every limb. **Scenario passed** counts the runs that also raised no page error the scenario does not declare.

| Cell | Runs | Every limb passed | Scenario passed | Minutes, mean | Model | Platform | Model+platform | Model+platform per run | Model alone, per run |
|---|---|---|---|---|---|---|---|---|---|
| `cast-from-a-tab` · DeepSeek-CurrentHarness | 2 | 2/2 | 2/2 | 1.2 | $0.0431 | $0.0000 | $0.0431 | $0.0216 | $0.0216 |
| `cast-from-a-tab` · DeepSeek-FreehandHarness | 2 | 2/2 | 1/2 | 2.5 | $0.0815 | $0.2802 | $0.3617 | $0.1809 | $0.0408 |
| `cast-from-a-tab` · DeepSeek-RunToolOnly | 2 | 2/2 | 2/2 | 1.5 | $0.0517 | $0.1282 | $0.1799 | $0.0900 | $0.0259 |
| `cast-from-a-tab` · DeepSeek-FreehandCoached | 2 | 2/2 | 2/2 | 3.3 | $0.0561 | $0.1940 | $0.2501 | $0.1251 | $0.0281 |
| `cast-from-a-tab` · DeepSeek-RunToolOnlyCoached | 2 | 2/2 | 2/2 | 2.0 | $0.0570 | $0.1784 | $0.2354 | $0.1177 | $0.0285 |
| `cast-from-a-tab` · DeepSeek-FreehandCoachedNotes | 2 | 2/2 | 2/2 | 2.4 | $0.0566 | $0.1300 | $0.1866 | $0.0933 | $0.0283 |
| `cast-from-a-tab` · DeepSeek-RunToolOnlyChecked | 2 | 2/2 | 2/2 | 1.8 | $0.0497 | $0.1487 | $0.1984 | $0.0992 | $0.0249 |
| `cast-from-a-tab` · Opus-CurrentHarness | 2 | 2/2 | 2/2 | 1.1 | $0.4823 | $0.0000 | $0.4823 | $0.2412 | $0.2412 |
| `cast-from-a-tab` · Opus-FreehandHarness | 2 | 2/2 | 2/2 | 2.3 | $0.7758 | $0.0861 | $0.8619 | $0.4310 | $0.3879 |
| `cast-from-a-tab` · Opus-RunToolOnly | 2 | 2/2 | 2/2 | 1.2 | $0.4971 | $0.0540 | $0.5511 | $0.2756 | $0.2486 |
| `cast-from-a-tab` · Astra-CurrentHarness | 2 | 2/2 | 2/2 | 1.4 | $1.7294 | $0.0000 | $1.7294 | $0.8647 | $0.8647 |
| `cast-from-a-tab` · Astra-FreehandHarness | 2 | 2/2 | 2/2 | 2.0 | $0.6121 | $0.1100 | $0.7221 | $0.3611 | $0.3061 |
| `cast-from-a-tab` · Fable-CurrentHarness | 2 | 2/2 | 2/2 | 1.3 | $0.8617 | $0.0000 | $0.8617 | $0.4309 | $0.4309 |
| `cast-from-a-tab` · Fable-FreehandHarness | 2 | 2/2 | 2/2 | 2.6 | $1.5445 | $0.0640 | $1.6085 | $0.8043 | $0.7723 |

### The DeepSeek cells, against today's harness

DeepSeek-CurrentHarness is the baseline. Its platform cost is $0, so its model+platform cost is its model cost. "Times the baseline" divides a cell's model+platform cost by the baseline's.

| | CurrentHarness (baseline) | FreehandHarness | RunToolOnly | FreehandCoached | RunToolOnlyCoached | FreehandCoachedNotes | RunToolOnlyChecked |
|---|---|---|---|---|---|---|---|
| App landed | 4/4 | 4/4 | 3/4 | 2/4 | 3/4 | 3/4 | 1/4 |
| Landed and passed | 4/4 | 4/4 | 1/4 | 1/4 | 3/4 | 2/4 | 0/4 |
| Model+platform per app landed | $0.1616 | $0.3629 | $0.5372 | $0.5796 | $0.3481 | $0.3314 | $2.4247 |
| Times the baseline | 1.0 | 2.2 | 3.3 | 3.6 | 2.2 | 2.1 | 15.0 |
| Model alone, per app landed | $0.1616 | $0.2109 | $0.3040 | $0.3506 | $0.2437 | $0.2101 | $1.3847 |
| Platform, share of model+platform | 0% | 42% | 43% | 40% | 30% | 37% | 43% |
| Minutes, mean | 10.4 | 14.7 | 16.2 | 12.9 | 14.1 | 12.0 | 27.4 |
| Runs that reached the 840 s deadline | 0 of 4 | 2 of 4 | 2 of 4 | 2 of 4 | 4 of 4 | 2 of 4 | 4 of 4 |
| Deadlines reached, every turn | 0 | 2 | 3 | 2 | 4 | 2 | 7 |
| Rounds, mean, every turn | 50 | 72 | 72 | 46 | 40 | 46 | 123 |
| Largest prompt in a run, mean | 106,230 | 98,107 | 95,266 | 75,314 | 75,506 | 80,459 | 84,730 |
| Output tokens, mean | 86,378 | 121,433 | 140,900 | 111,996 | 124,764 | 98,460 | 225,245 |
| Cast run: model+platform | $0.0216 | $0.1809 | $0.0900 | $0.1251 | $0.1177 | $0.0933 | $0.0992 |
| Cast run: times the baseline | 1.0 | 8.4 | 4.2 | 5.8 | 5.4 | 4.3 | 4.6 |
| Cast run: model alone | $0.0216 | $0.0408 | $0.0259 | $0.0281 | $0.0285 | $0.0283 | $0.0249 |
| Cast run: minutes, mean | 1.2 | 2.5 | 1.5 | 3.3 | 2.0 | 2.4 | 1.8 |
| Cast run: rounds, mean | 24 | 69 | 32 | 40 | 44 | 36 | 38 |

Every one of the 20 coaching `shared-lists-turn` runs cost more than every baseline run: the cheapest, DSBP-4, cost $0.1931, and the dearest baseline run $0.1777.

What else separates the `shared-lists-turn` cells, per run:

| | DeepSeek-CurrentHarness | DeepSeek-FreehandHarness |
|---|---|---|
| Rounds | 40, 42, 41, 78 | 48, 26, 64 (+90 cut), 58 |
| Minutes | 9.7, 10.4, 10.6, 11.1 | 12.0, 7.2, 25.6, 14.1 |
| Turns that reached the 840 s deadline | 0 of 4 | 2 of 4 (B-3's first, B-4) |
| Output tokens, mean | 86,379 | 121,433 |
| Uncached input tokens, mean | 103,092 | 132,748 |

The same, on Opus. Opus reports cache writes apart from uncached input, which stayed under 60 tokens a run. The means count both turns of a run whose first turn asked.

| | Opus-CurrentHarness | Opus-FreehandHarness | Opus-RunToolOnly |
|---|---|---|---|
| Rounds | 16, 18, 15, 15 | 29, 16, 23 (+7 asking), 23 | 19, 24, 29 (+5 asking), 21 |
| Minutes | 4.9, 4.9, 5.2, 4.8 | 9.0, 4.9, 7.2, 7.1 | 5.6, 6.9, 9.5, 7.7 |
| Turns that reached the 840 s deadline | 0 of 4 | 0 of 4 | 0 of 4 |
| Output tokens, mean | 30,583 | 39,282 | 42,441 |
| Cache-write tokens, mean | 138,715 | 111,277 | 100,406 |
| Cached input tokens, mean | 1,700,326 | 1,520,740 | 1,686,662 |
| Cost per run, mean: cache reads · cache writes · output | $0.34 · $0.69 · $0.61 | $0.30 · $0.56 · $0.79 | $0.34 · $0.50 · $0.85 |

The same, on GPT-6.3 Astra, beside Opus on the same harnesses. Astra also reports cache writes apart from uncached input, which stayed under 120 tokens a run. Its reasoning tokens are part of its output.

| | Opus-CurrentHarness | Opus-FreehandHarness | Astra-CurrentHarness | Astra-FreehandHarness |
|---|---|---|---|---|
| Rounds | 16, 18, 15, 15 | 29, 16, 23 (+7 asking), 23 | 16, 20, 19, 19, each +3 asking | 28, 27, 33, 31, each +6 asking |
| Minutes | 4.9, 4.9, 5.2, 4.8 | 9.0, 4.9, 7.2, 7.1 | 3.7, 4.3, 4.3, 4.6 | 5.2, 4.6, 6.5, 5.4 |
| Turns that reached the 840 s deadline | 0 of 4 | 0 of 4 | 0 of 4 | 0 of 4 |
| Largest prompt in a run, mean | 138,717 | 96,770 | 95,956 | 39,014 |
| Output tokens, mean | 30,583 | 39,282 | 10,849 | 11,493 |
| Of which reasoning, mean | not reported | not reported | 522 | 967 |
| Cache-write tokens, mean | 138,715 | 111,277 | 119,378 | 48,916 |
| Cached input tokens, mean | 1,700,326 | 1,520,740 | 1,362,026 | 771,947 |
| Cost per run, mean: cache reads · cache writes · output | $0.34 · $0.69 · $0.61 | $0.30 · $0.56 · $0.79 | $0.54 · $1.19 · $0.43 | $0.31 · $0.49 · $0.46 |

The same, on Fable 5.2, beside the other two flagship models on today's harness. Fable reports cache writes apart from uncached input, which stayed under 30 tokens a run. Its thinking is part of its output, and the API gives no separate count. In parentheses is what the Fable runs would have shown had each started with a cold cache, as every Opus and Astra arm-A run did (surprise 19).

| | Opus-CurrentHarness | Astra-CurrentHarness | Fable-CurrentHarness |
|---|---|---|---|
| Rounds | 16, 18, 15, 15 | 16, 20, 19, 19, each +3 asking | 13, 13, 10, 12 |
| Minutes | 4.9, 4.9, 5.2, 4.8 | 3.7, 4.3, 4.3, 4.6 | 6.2, 8.8, 7.1, 7.4 |
| Turns that reached the 840 s deadline | 0 of 4 | 0 of 4 | 0 of 4 |
| Largest prompt in a run, mean | 138,717 | 95,956 | 150,955 |
| Output tokens, mean | 30,583 | 10,849 | 41,348 |
| Cache-write tokens, mean | 138,715 | 119,378 | 86,823 (150,953) |
| Cached input tokens, mean | 1,700,326 | 1,362,026 | 1,489,292 (1,425,162) |
| Cost per run, mean: cache reads · cache writes · output | $0.34 · $0.69 · $0.61 | $0.54 · $1.19 · $0.43 | $0.30 · $0.87 · $1.65 ($0.29 · $1.51 · $1.65) |
| Cost per run, mean | $1.65 | $2.17 | $2.82 ($3.45) |

Fable's two arms, beside Astra's arm B. Fable's uncached input stayed under 60 tokens a run in arm B. FB-1 started with a cold cache, and FB-2 to FB-4 each read their first call's 2,041 tokens from a cache the run before wrote, which the numbers in parentheses take out.

| | Fable-CurrentHarness | Fable-FreehandHarness | Astra-FreehandHarness |
|---|---|---|---|
| Rounds | 13, 13, 10, 12 | 19, 25, 14, 14 | 28, 27, 33, 31, each +6 asking |
| Minutes | 6.2, 8.8, 7.1, 7.4 | 8.9, 10.0, 5.7, 5.8 | 5.2, 4.6, 6.5, 5.4 |
| Turns that reached the 840 s deadline | 0 of 4 | 0 of 4 | 0 of 4 |
| Largest prompt in a run, mean | 150,955 | 114,493 | 39,014 |
| Output tokens, mean | 41,348 | 37,865 | 11,493 |
| Cache-write tokens, mean | 86,823 (150,953) | 112,961 (114,492) | 48,916 |
| Cached input tokens, mean | 1,489,292 (1,425,162) | 1,455,828 (1,454,297) | 771,947 |
| Cost per run, mean: cache reads · cache writes · output | $0.30 · $0.87 · $1.65 ($0.29 · $1.51 · $1.65) | $0.29 · $1.13 · $1.51 ($0.29 · $1.14 · $1.51) | $0.31 · $0.49 · $0.46 |
| Cost per run, mean | $2.82 ($3.45) | $2.94 ($2.95) | $1.26 |

## Evolving the baseline

Freehand lost on DeepSeek, so the next question was how to make today's harness cheaper and faster on it. The logs of the five baseline runs (the gate and A-1 to A-4) were read first, and four more cells then ran on arm A. The platform cost of every cell here is $0, so each cost is model and platform.

### What the baseline's logs showed

- **A run's time is its output.** DeepSeek wrote about 140 output tokens a second on both 2026-12-17 and 2026-12-19. A run's mean of 86,378 output tokens is about 10.3 minutes at that rate, which is the whole run.
- **Output is about 64% of a run's cost.** Uncached input is about 19% and cached input about 17%.
- **Reasoning is 70% to 84% of the output.** A run reasons for 211,000 to 340,000 characters and writes 28,000 to 48,000 characters of files.
- **Three rounds hold most of it.** The rounds between the last read and the first write carry 13,000 to 28,000 output tokens each, about 60% to 75% of the run's output.
- **The reasoning drafts the app and then doubts it.** By a count of line patterns, 23% to 31% of the reasoning is code. A run's reasoning holds 129 to 189 fenced blocks, 211 to 470 "Hmm" and 95 to 209 "Actually".
- **Reading takes 6 to 9 rounds for 15 to 17 files.**
- **An edit to `AGENTS.md` failed 9 times in 3 of the 5 runs.** The model quoted a sentence of the file as the edit's anchor and misquoted it. A-1 stopped at `loop-detected` on it, with its app landed, and A-4 lost eleven rounds to it.
- **Builds are not the problem.** Of 24 builds one failed and three had type findings, each fixed in one round.

### The four cells

- **DeepSeek-CurrentHarnessRerun** is the baseline again on 2026-12-19, to compare with cells of the same day.
- **DeepSeek-Lean** adds `LEAN_COACHING` (`apps/nebula/src/freehand.ts`) to the tool contract under `STUDIO_READS_COACH=lean`. It asks the model to read every file in one round, to decide the design in a few lines, never to draft a file in its reasoning, and to write ready files in one round. The scaffold's `AGENTS.md` also ends with the headings `## Conventions` and `## Lessons`, and the coaching names them as the anchor for an edit.
- **DeepSeek-LowEffort** sends `reasoning_effort: 'low'` under `STUDIO_DS_EFFORT=low`. Studio sends `high`, which is also the model's default. The model's page on Workers AI lists `none`, `low`, `high` and `max`.
- **DeepSeek-LeanLowEffort** sets both.

| | Baseline, 12-17 | Rerun, 12-19 | Lean | LowEffort | LeanLowEffort |
|---|---|---|---|---|---|
| App landed | 4/4 | 4/4 | 4/4 | 3/4 | 4/4 |
| Landed and passed | 4/4 | 3/4 | 4/4 | 3/4 | 3/4 |
| Model+platform per app landed | $0.1616 | $0.2021 | $0.1401 | $0.1957 | $0.0959 |
| Times the 12-17 baseline | 1.0 | 1.25 | 0.87 | 1.21 | 0.59 |
| Times the rerun | 0.80 | 1.0 | 0.69 | 0.97 | 0.47 |
| Cost per run, mean | $0.1616 | $0.2021 | $0.1401 | $0.1468 | $0.0959 |
| Minutes, mean | 10.4 | 13.5 | 8.6 | 9.8 | 5.8 |
| Runs that reached the 840 s deadline | 0 of 4 | 0 of 4 | 0 of 4 | 0 of 4 | 0 of 4 |
| Rounds, mean | 50 | 69 | 48 | 48 | 32 |
| Output tokens, mean | 86,378 | 108,568 | 68,897 | 78,104 | 43,567 |
| Reasoning, share of output characters | 80% | 81% | 76% | 82% | 74% |
| Rounds spent reading, range | 6 to 9 | 7 to 8 | 4 to 6 | 5 to 8 | 3 to 5 |
| Failed `AGENTS.md` edits, all runs | 8 | 8 | 0 | 9 | 0 |
| Cast run: model+platform, mean | $0.0216 | $0.0267 | $0.0267 | $0.0131 | $0.0190 |
| Cast runs passed | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |

The baseline column counts A-1 to A-4, so its failed edits are 8 of the 9 that the five runs with the gate had.

| Run | Model+platform | Minutes | App landed | Scenario | Stop | Rounds | Output tokens | Reasoning share |
|---|---|---|---|---|---|---|---|---|
| A2-1 | $0.1935 | 13.1 | yes | passed | complete | 69 | 104,561 | 82% |
| A2-2 | $0.2328 | 15.9 | yes | passed | complete | 88 | 121,475 | 75% |
| A2-3 | $0.1654 | 11.4 | yes | failed | complete | 45 | 91,557 | 82% |
| A2-4 | $0.2165 | 13.7 | yes | passed | complete | 73 | 116,680 | 84% |
| AL-1 | $0.1269 | 7.5 | yes | passed | complete | 42 | 59,139 | 75% |
| AL-2 | $0.1507 | 10.2 | yes | passed | complete | 48 | 78,053 | 82% |
| AL-3 | $0.1851 | 11.9 | yes | passed | complete | 68 | 95,090 | 77% |
| AL-4 | $0.0976 | 4.9 | yes | passed | complete | 32 | 43,304 | 72% |
| AE-1 | $0.1380 | 9.3 | no | passed | loop-detected | 45 | 71,294 | 82% |
| AE-2 | $0.1478 | 10.4 | yes | passed | complete | 42 | 83,324 | 84% |
| AE-3 | $0.1393 | 9.2 | yes | passed | complete | 35 | 78,929 | 81% |
| AE-4 | $0.1621 | 10.3 | yes | passed | complete | 70 | 78,867 | 80% |
| AX-1 | $0.0952 | 5.1 | yes | failed | complete | 30 | 41,264 | 75% |
| AX-2 | $0.0975 | 6.0 | yes | passed | complete | 45 | 35,803 | 63% |
| AX-3 | $0.0890 | 5.0 | yes | passed | complete | 29 | 41,540 | 76% |
| AX-4 | $0.1018 | 7.2 | yes | passed | complete | 25 | 55,660 | 81% |

### What the four cells say

- **The baseline moved by a quarter between two days on unchanged code.** The rerun cost $0.2021 per app landed against $0.1616, and took 13.5 minutes against 10.4. A cell is four runs, so a difference under that size settles nothing.
- **The lean coaching and low effort together are the one clear result, and § *The second batch* repeats it.** Every AX run cost $0.0890 to $0.1018. Only one run of any other cell, AL-4, cost that little. The cell is 0.59 times the 12-17 baseline and 0.47 times the rerun, and it took 5.8 minutes.
- **The lean coaching alone points the same way, inside the noise.** It is 0.69 times the rerun and 0.87 times the 12-17 baseline. Its runs span $0.0976 to $0.1851, which overlaps both baselines.
- **Low effort alone changed little.** Its cost per run sits between the two baselines, and its reasoning share is the baseline's. A probe sent one small design prompt straight to Workers AI five times: `none` returned no reasoning, `low` returned 2,244 and 1,176 characters, and `high` returned 1,246 and 1,612. The setting is honoured, and on that prompt `low` reasoned as much as `high`.
- **Why the two together did more than their sum is not known.** One reading is that `low` lets the model follow the coaching's "decide in a few lines", where `high` reasons past it. These runs do not test that.
- **The coaching fixed what it named.** Reading fell to 3 to 6 rounds. No edit to `AGENTS.md` failed in the eight coached runs, against 25 in the twelve uncoached ones.
- **Reasoning is still about three-quarters of the output in every cell.** The coached cells cut the output, and the share fell only a little.
- **AE-1 is the one strict failure.** It wrote under `src/` after its last build and stopped at `loop-detected`.
- **Two runs landed an app and failed the scenario, and neither was run again.** A2-3's app showed "You cannot see part of this page." four times. AX-1's page threw on a null `client.claims`, which is surprise 18. One is in an uncoached cell and one in a coached cell.
- **This is one request.** `shared-lists-turn` is a first build. § *A turn that changes the app* measures a later turn.

### The second batch

On 2026-12-20 the baseline and DeepSeek-LeanLowEffort ran again, unchanged, with their runs taken in turn: A3-1, AY-1, A3-2, and so on.

| | Baseline, batch 2 | LeanLowEffort, batch 2 | Baseline, 12-19 and 12-20 | LeanLowEffort, both batches |
|---|---|---|---|---|
| App landed | 4/4 | 4/4 | 8/8 | 8/8 |
| Landed and passed | 3/4 | 4/4 | 6/8 | 7/8 |
| Model+platform per app landed | $0.1903 | $0.0868 | $0.1962 | $0.0913 |
| Times the baseline beside it | 1.0 | 0.46 | 1.0 | 0.47 |
| Cost per run, range | $0.1479 to $0.2288 | $0.0781 to $0.0961 | $0.1479 to $0.2328 | $0.0781 to $0.1018 |
| Minutes, mean | 12.5 | 5.1 | 13.0 | 5.5 |
| Runs that reached the 840 s deadline | 0 of 4 | 0 of 4 | 0 of 8 | 0 of 8 |
| Rounds, mean | 61 | 27 | 65 | 29 |
| Output tokens, mean | 102,704 | 41,152 | 105,636 | 42,359 |
| Reasoning, share of output characters | 78% | 73% | 80% | 73% |
| Rounds spent reading, range | 5 to 7 | 4 to 6 | 5 to 8 | 3 to 6 |
| Failed `AGENTS.md` edits, all runs | 0 | 0 | 8 | 0 |
| Cast run: model+platform, mean | $0.0202 | $0.0125 | $0.0234 | $0.0158 |
| Cast runs passed | 2/2 | 2/2 | 4/4 | 4/4 |

| Run | Model+platform | Minutes | App landed | Scenario | Stop | Rounds | Output tokens | Reasoning share |
|---|---|---|---|---|---|---|---|---|
| A3-1 | $0.2142 | 14.1 | yes | passed | complete | 80 | 111,011 | 75% |
| A3-2 | $0.2288 | 15.3 | yes | failed | complete | 73 | 125,230 | 80% |
| A3-3 | $0.1479 | 9.4 | yes | passed | complete | 43 | 78,261 | 79% |
| A3-4 | $0.1701 | 11.2 | yes | passed | complete | 49 | 96,313 | 80% |
| AY-1 | $0.0884 | 5.4 | yes | passed | complete | 22 | 42,778 | 74% |
| AY-2 | $0.0781 | 4.5 | yes | passed | complete | 22 | 37,849 | 73% |
| AY-3 | $0.0845 | 4.6 | yes | passed | complete | 34 | 34,170 | 64% |
| AY-4 | $0.0961 | 5.9 | yes | passed | complete | 28 | 49,809 | 80% |

- **The result held.** The second batch cost $0.0868 per app landed against $0.1903 for the baseline beside it, which is 0.46 times, where the first batch was 0.47 times its rerun.
- **The two sets of runs do not overlap.** The eight LeanLowEffort runs cost $0.0781 to $0.1018. The eight baseline runs of 12-19 and 12-20 cost $0.1479 to $0.2328.
- **Time fell with cost.** The eight runs took 5.5 minutes on average against 13.0.
- **Every app landed in both cells, and no run reached the deadline.**
- **A3-2 landed an app and failed the scenario, and was not run again.** Its page showed "You cannot see part of this page.", as A2-3's did. So 2 of the 8 baseline runs failed that way, and 1 of the 8 LeanLowEffort runs failed, AX-1, on a null `client.claims`.
- **The baseline of 12-20 sits with the rerun of 12-19, not with 12-17.** Three baseline cells now cost $0.1616, $0.2021 and $0.1903 per app landed.
- **No `AGENTS.md` edit failed in this batch's baseline either,** so that count varies by cell without the coaching: 8, 8 and 0.
- **The cast runs were cheaper in the coached cell both times,** at 1 to 2 cents a run, and all passed.

### A turn that changes the app

On 2026-12-20 each cell ran `shared-lists-turn` four more times with `HARNESS_FOLLOW_UP=1`, their runs taken in turn. After the first build, the scenario posts a second request in the same chat:

> Add a quantity to each item. Let the owner rename a list. Show how many items are still unchecked beside each list's name.

Each run does both turns under its own condition. So a LeanLowEffort change turn starts from an app LeanLowEffort built, with that cell's shorter chat history behind it. A change counts as landed when the turn stopped short of `max-depth`, its last build had no findings and refreshed the preview, and it wrote nothing under `src/` after that build. The platform cost is $0 in both cells.

| The change turn | Baseline | LeanLowEffort |
|---|---|---|
| Change landed | 4/4 | 4/4 |
| Model+platform per change landed | $0.1029 | $0.0201 |
| Times the baseline beside it | 1.0 | 0.20 |
| Cost per change, range | $0.0546 to $0.1338 | $0.0135 to $0.0340 |
| Minutes, mean | 6.1 | 1.3 |
| Turns that asked a question first | 0 of 4 | 0 of 4 |
| Rounds, mean | 51 | 17 |
| Output tokens, mean | 41,971 | 7,806 |
| Prompt tokens, mean | 4,287,961 | 462,857 |
| `run_in_tab` calls, range | 13 to 50 | 9 to 17 |
| Failed `run_in_tab` calls, all runs | 0 | 2 |

| Both turns | Baseline | LeanLowEffort |
|---|---|---|
| First build landed | 4/4 | 4/4 |
| First build: model+platform, mean | $0.1930 | $0.0826 |
| First build: minutes, mean | 12.6 | 5.0 |
| Both turns: model+platform per run | $0.2958 | $0.1027 |
| Both turns: minutes, mean | 18.7 | 6.3 |
| Scenario passed | 2/4 | 4/4 |

| Run | First build | Minutes | Change turn | Minutes | Change landed | Rounds | Output tokens | Scenario |
|---|---|---|---|---|---|---|---|---|
| A4-1 | $0.1668 | 11.0 | $0.1338 | 7.9 | yes | 65 | 53,983 | passed |
| A4-2 | $0.2009 | 13.4 | $0.1226 | 7.7 | yes | 68 | 49,474 | failed |
| A4-3 | $0.1990 | 12.4 | $0.0546 | 3.4 | yes | 19 | 27,965 | failed |
| A4-4 | $0.2052 | 13.7 | $0.1005 | 5.5 | yes | 51 | 36,462 | passed |
| AZ-1 | $0.0710 | 4.2 | $0.0178 | 1.5 | yes | 15 | 8,894 | passed |
| AZ-2 | $0.0750 | 3.7 | $0.0340 | 1.5 | yes | 18 | 9,379 | passed |
| AZ-3 | $0.0869 | 5.8 | $0.0151 | 1.0 | yes | 12 | 7,495 | passed |
| AZ-4 | $0.0973 | 6.4 | $0.0135 | 1.1 | yes | 22 | 5,455 | passed |

- **The saving is larger on the change turn than on the first build.** LeanLowEffort cost 0.20 times the baseline on the change turn. On these runs' first builds it cost 0.43 times, and over both turns 0.35 times.
- **The two sets of change turns do not overlap.** The LeanLowEffort turns cost $0.0135 to $0.0340, and the baseline turns $0.0546 to $0.1338.
- **Every change landed, and no turn asked a question first.** The source each of the eight change turns wrote holds a quantity, a rename and an unchecked count. A4-2 and AZ-4 had given items a quantity in the first build.
- **The baseline spent its change turn on checks in the tab.** Three of its four turns made 41 to 50 `run_in_tab` calls, against 9 to 17 for LeanLowEffort. Each call is a round that sends the whole history again, so the baseline read 4.3 million prompt tokens a turn against 0.46 million.
- **The first builds repeat the earlier batches.** They cost $0.1930 and $0.0826 on average, with every app landed.
- **A4-2 and A4-3 landed both turns and failed the scenario, and neither was run again.** Each page showed "You cannot see part of this page.", as A2-3's and A3-2's did. That is 4 of the 12 baseline runs since 12-19, and none of the 12 LeanLowEffort runs.
- **Two LeanLowEffort change turns each had one failed `run_in_tab` call,** AZ-1 and AZ-4. Both went on to land.
- **This is one change request on one app, four runs a cell.** The condition and the starting app change together, so the runs do not say how LeanLowEffort does on an app the baseline built.

## Verdicts

- **H1, Opus: B cuts cost per landed app by at least 40% and lands at least as often. Not supported.** B cost $1.6955 per app landed with its Dynamic Workers ($1.6464 for the model alone), and A $1.6455: 3% more, not a cut. Both arms landed the app in 4 of 4 runs. Every `cast-from-a-tab` run in both arms passed every limb, and B cost 79% more there ($0.4310 against $0.2412 per run; $0.3879 for the model alone).
  - **B saved what H1 predicted it would save, and spent more on output.** B's scripts kept file contents out of context, so a run wrote 20% fewer tokens to the cache (111,277 against 138,715, $0.14 less) and read 11% fewer from it ($0.04 less). B's runs also wrote 28% more output (39,282 tokens against 30,583, $0.17 more). Output costs four times a cache write per token, so the two cancel.
  - **H1's premise was larger than what this scenario shows.** Cache writes were 42% of an arm-A run here, not the 80% of the 2026-12-07 turn (surprise 12). So a 40% cut needed B to remove nearly every cache write and keep its output level. It removed a fifth of them and raised its output.
  - **B was also slower:** 4.9 to 9.0 minutes against A's 4.8 to 5.2, and 16 to 29 rounds against 15 to 18.
- **B1, Opus: one `run` tool with today's prompt and guidance, and no meter. No cheaper than A.** B1 cost $1.7355 per app landed with its Dynamic Workers, 5% more than A's $1.6455 ($1.6884 for the model alone), and $0.2756 per cast run against A's $0.2412. It landed the app in 4 of 4 runs, as A and B did.
  - **The `run` tool did the same thing to the cost with either prompt.** Against A, B1 wrote 28% fewer tokens to the cache (100,406 against 138,715) and 39% more output (42,441 against 30,583), the shift B showed. So on Opus a single code tool trades cache writes for output at about even money, whatever the prompt says.
  - **B's own prompt cost more only in the cast turns.** There B spent $0.3879 a run against B1's $0.2486, and wrote twice B1's cache tokens (47,754 against 25,837 a run). B's loop contract leaves the guidance in files to read, and a turn that writes no app code read them anyway. In `shared-lists-turn` B and B1 cost within 3% of each other.
- **H2, OpenAI: B costs at most 3× DeepSeek-A per landed app. Not supported.** On GPT-6.3 Astra, B cost $1.3266 per app landed with its Dynamic Workers ($1.2585 for the model alone), 8.2 times DeepSeek-A's $0.1616, where H2's bound is $0.4848. It landed the app in 4 of 4 runs. ASTB-2 then failed the scenario on a page error that points at the platform (§ *Runs*); counted as not landed, it puts B at $1.7689 per app, 10.9 times.
  - **B cut Astra's cost by 42%, where it cut Opus's by nothing.** $1.2585 per app landed for the model alone, against arm A's $2.1730, and $0.3061 per cast run against $0.8647, 65% less. With its Dynamic Workers, B cost $1.3266 per app landed, 39% less, and $0.3611 per cast run, 58% less. So on Astra, B came within a point of the bar H1 set for Opus, a cut of at least 40% landing at least as often, and met it for the model alone.
  - **The cut came from a smaller context, not from less output.** A run's largest prompt averaged 39,014 tokens in B against 95,956 in A. A run therefore wrote 59% fewer tokens to the cache (48,916 against 119,378) and read 43% fewer from it (771,947 against 1,362,026), and its output rose only 6% (11,493 against 10,849). On Opus, B shrank the largest prompt by 30% and raised output by 28%. What Astra's scripts did differently is in § *What the model did with its freedom in arm B*.
  - **B on Astra is the cheapest condition on a flagship model so far.** With its Dynamic Workers it cost 19% less per app landed than Opus-CurrentHarness ($1.3266 against $1.6455), and landed every app, as Opus did. In the cast runs it cost 50% more than Opus-CurrentHarness ($0.3611 against $0.2412). It was slower than Astra's arm A: 4.6 to 6.5 minutes against 3.7 to 4.6.
- **Astra-CurrentHarness: lands as well as Opus, at 32% more per app.** Astra landed the app in 4 of 4 runs, as Opus did. Both cast runs passed every limb. It cost $2.1730 per app landed against Opus's $1.6455, and $0.8647 per cast run against $0.2412.
  - **Astra wrote a third of Opus's output, and its prices undid the saving.** A run wrote 10,849 output tokens to Opus's 30,583, and only 522 of them were reasoning. At twice Opus's price per token, that output cost $0.43 against $0.61. A run also wrote 14% fewer tokens to the cache and read 20% fewer from it. At twice Opus's price, those cost $1.73 against $1.03.
  - **Cache writes were 55% of an Astra run's cost.** On Opus they were 42% (surprise 12). Astra's cache write costs 25% more than its plain input. Suppose arm B moved Astra's tokens as it moved Opus's: 20% fewer cache writes, 11% fewer cache reads and 28% more output. An Astra run would then cost about 8% less. H2 needs 78%. This estimate was written before arm B ran on Astra, and it was wrong: B cut 42%, because it did not move Astra's tokens as it moved Opus's (H2 above).
  - **Astra was the fastest condition:** 3.7 to 4.6 minutes a run, against Opus's 4.8 to 5.2, though every Astra run asked first. Its building turns took 16 to 20 rounds.
- **Fable-CurrentHarness: lands as well as any condition, and costs the most per app.** Fable landed the app in 4 of 4 runs. Both cast runs passed every limb. It cost $2.8202 per app landed, 1.7 times Opus-CurrentHarness's $1.6455 and 17 times DeepSeek-CurrentHarness's $0.1616. Had every run started with a cold cache, as Opus's and Astra's did, it would have cost $3.4487 per app: 2.1 times Opus and 21 times DeepSeek (surprise 19). A cast run cost $0.4309, against Opus's $0.2412.
  - **Output was most of the cost.** A run wrote 41,348 output tokens, 35% more than Opus's 30,583, at twice Opus's price per token. That was $1.65 a run against Opus's $0.61, and 59% of a Fable run's measured cost. From a cold start its cache writes would have cost $1.51 a run against Opus's $0.69: about 9% more tokens, at twice the price.
  - **It read everything first and wrote in bulk.** Every run's first round read the three skills and five platform docs, about 114,000 tokens, so its largest prompt averaged 150,955 tokens, more than Opus's or Astra's on today's harness. It then wrote the app in one or two rounds and built once or twice.
  - **It took the fewest rounds and was still the slowest flagship.** Its turns took 10 to 13 rounds, against Opus's 15 to 18, but 6.2 to 8.8 minutes, against Opus's 4.8 to 5.2. Like Opus on today's harness it never asked first, where Astra asked in every run.
- **Fable-FreehandHarness: B cost 13% less than A from a cold start, and 5% more as measured.** From a cold start in both arms, B cost $2.9900 per app landed with its Dynamic Workers ($2.9507 for the model alone) and A $3.4487 (surprise 19). As measured, B cost $2.9750 ($2.9357 for the model alone) and A $2.8202, because A's later runs read the cache their predecessors wrote and B's barely did. B landed the app in 4 of 4 runs, as A did. FB-2 then failed the scenario on a toast its own tab code caused (§ *Runs*); counted as not landed, B cost $3.9667 per app. In the cast runs B cost 87% more than A ($0.8043 against $0.4309 a run; $0.7723 for the model alone), as it cost Opus 79% more. On Fable, B did not meet the bar H1 set for Opus, a cut of at least 40%.
  - **B cut Fable's context by a quarter, where it cut Astra's by more than half.** A run's largest prompt averaged 114,493 tokens in B against 150,955 in A, 24% smaller. From a cold start in both arms, a B run wrote 24% fewer tokens to the cache (114,492 against 150,953), and its output fell 8% (37,865 against 41,348). On Astra, B shrank the largest prompt by 59%. Fable's scripts returned whole files to the context, where Astra's returned headings and slices (§ *What the model did with its freedom in arm B*).
  - **Output stayed the larger part of the cost:** $1.51 of a B run's $2.94. A cache write costs a quarter of an output token, so B's cut in writes saved more than its cut in output.
  - **Fable on B still cost 1.8 times Opus on today's harness** ($2.9750 against $1.6455 per app landed) and 18 times DeepSeek ($0.1616).
  - **B was no faster on Fable:** 5.7 to 10.0 minutes in 14 to 25 rounds, a mean of 7.6, against A's 6.2 to 8.8 minutes in 10 to 13 rounds, a mean of 7.4.
- **H3, DeepSeek: B lands less often than A. Not supported.** Every `shared-lists-turn` run landed its app in both arms, 4 of 4. Both `cast-from-a-tab` runs in each arm passed every limb. B-c2 then failed on a page error that its own tab code caused. Four runs per arm cannot separate these rates.
  - **What did separate the arms is time and cost, not landing.** With its Dynamic Workers, B cost 2.2 times A per app landed ($0.3629 against $0.1616; $0.2109 for the model alone) and 8.4 times A per cast run ($0.1809 against $0.0216; $0.0408 for the model alone). B's turns read more before they wrote and spent 41% more output tokens. Two of B's four `shared-lists-turn` turns reached the one 840 s deadline an arm-B turn has (surprise 5). B-3's first turn landed nothing, and B-4 landed without telling the person what it built. Without B-3's cut first turn, B's model cost per app landed is $0.1647, level with A's, and its model+platform cost $0.2714, 68% more.
  - **So the landing rate held only because the deadline was generous enough.** With a shorter deadline, or a larger app, the same reading would make B land less often. The brief's H3 mechanism would then hold, for a different reason than it names: B's failures come from time spent reading, not from failed scripts. Of B's 442 `run` calls across its six runs, 2 threw and none reached its timeout.

- **Coaching, DeepSeek: no coached cell came near today's harness.** The baseline, DeepSeek-CurrentHarness, cost $0.1616 per app landed, landed 4 of 4 and took 10.4 minutes a run. The cheapest coached cell, DeepSeek-FreehandCoachedNotes, cost $0.3314 per app landed, 2.1 times the baseline, and landed 3 of 4 in 12.0 minutes. The cheapest coaching run, $0.1931, cost more than the dearest baseline run, $0.1777. In the cast runs every coached cell cost 4.3 to 5.8 times the baseline's $0.0216 a run, and most of that was the Dynamic Workers (surprise 21). Four runs a cell cannot rank the coached cells against one another, but every one of them is far from the baseline.
  - **The deadline decided landing.** Every one of the 8 coaching runs whose app did not land had reached the 840 s deadline, and 14 of the 20 reached it at least once. No baseline run did. On the `run` tool DeepSeek reads slowly, so the deadline decides whether it lands, as H3's verdict foresaw. In DeepSeek-RunToolOnlyCoached all four runs reached it, and three landed before it came.
  - **The prose made the context smaller, and nothing else improved.** A run's largest prompt averaged 75,314 to 80,459 tokens with it, against 98,107 for uncoached B and 95,266 for uncoached B1. Uncoached B1's scripts returned 6 values over 30,000 characters, and coached B1's none. Its share of scripts that returned part of a file barely moved (§ *What the coaching changed in the scripts*). The minutes did not fall, and coached B landed 2 of 4 where uncoached B landed 4 of 4.
  - **The notes saved no rounds in later turns.** In DeepSeek-FreehandCoachedNotes's cast runs, turns 2 and 3 took 11 rounds on average, and DeepSeek-FreehandCoached's took 11.5.
  - **The check refused 6 values in 519 scripts, and the model complied each time by its second try.** DeepSeek-RunToolOnlyChecked was the worst cell: 1 of 4 landed, at $2.4247 per app landed and 27.4 minutes a run. Its refusals cannot explain that. DSB1K-2 had none, and reached the deadline in both its turns.
  - **Fewer scripts cost less platform.** Coached B1 ran 156 scripts in its four `shared-lists-turn` runs, and uncoached B1 348, so its Dynamic Workers cost $0.3131 against $0.6995. Each script costs the same $0.002 however much it does.
  - **Against uncoached B1, two coached cells cost less per app landed:** DeepSeek-RunToolOnlyCoached at $0.3481 and DeepSeek-FreehandCoachedNotes at $0.3314, against $0.5372. Neither beat uncoached B, at $0.3629 with every app landed.
  - **So coaching did not make freehand or B1 competitive with today's harness on DeepSeek.** Larry set that as the condition for looking at a browser Web Worker in place of the Dynamic Worker (§ *Status*), so that is not pursued.

**What this suggested for the Opus question before the Opus runs. This was arithmetic, not a measurement, and the Opus runs did not bear it out (surprise 11).** At Opus 5.5's list prices, arm A's mean DeepSeek token counts per `shared-lists-turn` run would cost about $3.0 to $3.1: $0.90 of cached input, $0.41 to $0.52 of uncached input or cache writes, and $1.73 of output. That is about 19 times DeepSeek's $0.16, and output is 56% of it. Arm B's means would cost about $3.8 to $3.9, since its DeepSeek turns wrote more output. Opus will take a different number of rounds and tokens, so only the shape carries over: on Opus, output dominates the cost. For B to cut 40% there (H1), it would have to cut output and rounds, which on DeepSeek it increased.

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

### On Opus

From the same sources. OB-3's and OB1-3's rows are their second turns. B1 has arm A's prompt and guidance, so it shows what the `run` tool alone changed.

| Run | `run` calls | Calls with more than one handle call | Using `Promise.all` | `readSource` | `grep` | `writeSource` | `buildForTurn` | `runInTab` | Scripts using `sql` |
|---|---|---|---|---|---|---|---|---|---|
| OB-1 | 28 | 18 | 5 | 26 | 5 | 15 | 2 | 28 | 0 |
| OB-2 | 16 | 15 | 5 | 19 | 3 | 11 | 1 | 25 | 0 |
| OB-3, second turn | 23 | 15 | 3 | 26 | 3 | 13 | 2 | 20 | 0 |
| OB-4 | 24 | 17 | 5 | 25 | 5 | 15 | 3 | 26 | 0 |
| OB1-1 | 18 | 15 | 5 | 26 | 4 | 13 | 1 | 28 | 0 |
| OB1-2 | 23 | 14 | 4 | 23 | 3 | 16 | 1 | 26 | 0 |
| OB1-3, second turn | 28 | 17 | 5 | 27 | 4 | 14 | 2 | 27 | 0 |
| OB1-4 | 20 | 12 | 5 | 23 | 5 | 18 | 2 | 25 | 0 |

- **Opus batched more than DeepSeek did.** 65 of its 91 scripts made more than one handle call, against 86 of DeepSeek's 212. Its first scripts read three to eight files at once.
- **It read more in arm B than in arm A.** Arm A's turns made 11 to 15 `read_file` calls each; arm B's scripts made 19 to 26 `readSource` calls. `.platform/docs/api-reference.md` was read 3 to 5 times a run, and 3 to 7 scripts a run trimmed a read before returning it.
- **It used `grep` to search for an answer, not to list files.** Three of the four runs grepped for how to turn a member's `sub` into a name, as OB-1 did: `h.grep(".platform/**", "roster|nameOf|sub.*profile|members list|memberProfiles", {ignoreCase: true})`. OB-4 also grepped `.platform/**` for `profileId` and for `lmz.profiles[`. `api-reference.md` answers it, under `store.lmz.profiles`, and every Opus arm-B run read that file at least three times.
- **No script used `sql`**, as on DeepSeek.
- **Every build script passed `timeout_s: 300`.** Builds took 4.7 to 12.3 s. No `run` call reached its timeout.

### On GPT-6.3 Astra

From the same sources. Each row is the run's second turn; its first, which asked, made 5 `run` calls.

| Run | `run` calls | Calls with more than one handle call | Using `Promise.all` | `readSource` | `grep` | `writeSource` | `buildForTurn` | `runInTab` | Scripts using `sql` |
|---|---|---|---|---|---|---|---|---|---|
| ASTB-1, second turn | 27 | 19 | 7 | 35 | 1 | 9 | 2 | 29 | 4 |
| ASTB-2, second turn | 26 | 12 | 5 | 27 | 2 | 10 | 2 | 21 | 6 |
| ASTB-3, second turn | 32 | 15 | 12 | 23 | 2 | 11 | 2 | 38 | 8 |
| ASTB-4, second turn | 30 | 14 | 8 | 23 | 0 | 11 | 2 | 33 | 11 |

- **Astra kept tables in the facet's SQLite, which no DeepSeek or Opus script did.** Every building turn made its own: `seeds` in ASTB-1, `d` in ASTB-2, `d` and `u` in ASTB-3, `docs` and `vars` in ASTB-4. Three of the four stored whole platform docs there and printed only their headings, as ASTB-4's fourth script did:

  ```js
  // …after printing four of the app's own files whole…
  for(const p of ['access-control','resources','ontology','coding-your-ui','api-reference']){let t=await h.readSource('.platform/docs/'+p+'.md');sql.exec('create table if not exists docs(p,t)');sql.exec('insert into docs values(?,?)',p,t);console.log(p,t.match(/^##.*$/gm).join('|'))}
  ```

  Later scripts read a slice back from the table, as ASTB-4's next one did:

  ```js
  let t=sql.exec('select t from docs where p="access-control"'.replace('"access-control"',"'access-control'")).one().t;return t.slice(0,8500)
  ```

  `h.readSource` would have returned the same text, so the table saved no tokens of its own. What kept the context small is that a doc reached it as headings and slices, never whole. ASTB-1's table held the seed data it sent to each persona's tab.
- **The facet's deletion found those tables, then none.** Each building turn's tables were there before its facet was deleted, and a fresh instance found no table after. So the brief's deletion check ran here on tables the model made, not only on our probe (surprise 7).
- **ASTB-3 tried to keep a function across scripts.** It stored a helper's source in its `u` table, and the script that tried to turn it back into code threw `EvalError: Code generation from strings disallowed for this context`. That was the only script of the four turns that threw.
- **Fewer of Astra's scripts made more than one handle call than Opus's did:** 60 of 115, against 65 of 91. 32 of them used `Promise.all`.
- **It left every timeout at the default.** No script passed `timeout_s`, and builds took 5.1 to 12.0 s. No `run` call reached its 120 s timeout.
- **It barely used `grep`.** Its turns made 23 to 35 `readSource` calls and 0 to 2 `grep` calls, and 1 to 8 scripts a run trimmed a file read before returning it.

### On Fable 5.2

From the same sources. No Fable run asked first, so each row is the run's one turn.

| Run | `run` calls | Calls with more than one handle call | Using `Promise.all` | `readSource` | `grep` | `writeSource` | `buildForTurn` | `runInTab` | Scripts using `sql` |
|---|---|---|---|---|---|---|---|---|---|
| FB-1 | 20 | 17 | 5 | 36 | 9 | 16 | 2 | 33 | 0 |
| FB-2 | 26 | 23 | 5 | 35 | 6 | 20 | 4 | 38 | 0 |
| FB-3 | 15 | 13 | 4 | 29 | 6 | 15 | 2 | 23 | 0 |
| FB-4 | 15 | 13 | 3 | 29 | 1 | 13 | 1 | 36 | 0 |

- **Fable batched the most.** 66 of its 76 scripts made more than one handle call, against Opus's 65 of 91 and Astra's 60 of 115. 17 used `Promise.all`.
- **Its first scripts read whole files in a loop and returned them whole.** FB-3's first three scripts each had this shape; its second read eleven files and returned 60,861 characters:

  ```js
  const out = {};
  for (const f of ['.platform/skills/define-ontology/SKILL.md','.platform/skills/define-the-cast/SKILL.md', …,'src/main.ts']) { try { out[f] = await h.readSource(f); } catch(e) { out[f] = 'ERR '+e.message; } }
  return out;
  ```

  3 or 4 scripts a run returned more than 30,000 characters, and 4 to 7 a run trimmed a read before returning it. So the docs reached Fable's context whole, as they reach it on today's harness. Astra's reached it as headings and slices.
- **It used `grep` to search for an answer, as Opus did**, and sometimes to list files. FB-2 and FB-4 grepped `.platform/**` for how to turn a `sub` into a profile, as FB-2's `profileId|profileOf|subToProfile` did. FB-2 also grepped for `buildOrgTreeView|OrgTreeView|isPersonSub`, and FB-1 and FB-2 for `Modal`. FB-1 and FB-3 listed files, as FB-1's `h.grep('**', '.', {})` and `h.grep('src/**', '^')` did.
- **No script used `sql`, and none threw.**
- **FB-1 and FB-2 left every timeout at the default; FB-3 and FB-4 passed `timeout_s: 300`.** Builds took 6.7 to 15.7 s. No `run` call reached its timeout.

## What the coaching changed in the scripts

From each `shared-lists-turn` run's `reply.json`, which holds its last turn (`coaching.mjs`). DSB1-3 has none (surprise 23), so DeepSeek-RunToolOnly counts three runs. A script counts as returning part of a file when its code calls `indexOf`, `slice`, `substring`, `split` or `match`, or names a `##` heading. That test is loose: a script can do one of those and still return the whole file.

| Cell | Runs | Scripts that read a file | Of which returned part of it | Values over 30,000 characters | Refused |
|---|---|---|---|---|---|
| DeepSeek-FreehandHarness | 4 | 79 | 56 (71%) | 5 | – |
| DeepSeek-RunToolOnly | 3 | 112 | 84 (75%) | 6 | – |
| DeepSeek-FreehandCoached | 4 | 97 | 72 (74%) | 1 | – |
| DeepSeek-RunToolOnlyCoached | 4 | 89 | 67 (75%) | 0 | – |
| DeepSeek-FreehandCoachedNotes | 4 | 85 | 65 (76%) | 3 | – |
| DeepSeek-RunToolOnlyChecked | 4 | 129 | 106 (82%) | 0 | 4 here, 6 in every turn |

- **Without coaching DeepSeek already returned parts.** 71% to 75% of its uncoached read scripts sliced or matched the text, and with the prose 74% to 76%. What fell was the few whole files it returned: from 6 values over 30,000 characters to none on B1, and from 5 to 1 on arm B.
- **The check's refusals, from the logs of every turn.** Six values were refused: two each in DSB1K-1, DSB1K-3 and DSB1K-4. After five of them the next script's value came back under the limit, at 434 to 9,711 characters. After the sixth, in DSB1K-1, the next script returned 87,763 characters, more than the 55,157 refused, and was refused too; the one after it returned 5,743.
- **Notes were written in two of DeepSeek-FreehandCoachedNotes's four `shared-lists-turn` runs.** Every run's first script tried to read `.agents/notes.md`, as the coaching says, and found none. DSBN-1 and DSBN-2 wrote it as their last script. DSBN-3 and DSBN-4 reached the deadline before they wrote it. DSBN-1's notes, as it wrote them:

  ```
  ## Docs that answered what
  - Access control: .platform/docs/access-control.md "Worked example: sharing in a todo-list app" (Approach 1 grant on a per-list node), "What a share looks like from Bob's page" (sharedWithMe = nodes granted to me at read/write, not under my node), "Drawing the tree".
  …
  ## Data shape
  - ShoppingList { name }
  - ShoppingItem { name, done?, list: ShoppingList }  (list is a reference, stored as id)
  - No sharing fields in the ontology (grants live in the org tree).

  ## Org tree
  - App node: LISTS_NODE_ID = 6f0f2abf-… (slug 'lists'), made by onNewOntologyVersion in src/ontology/index.ts.
  …
  ```
- **In the cast runs, each later turn's first read found a file.** Turn 1's first script read a file that was not there, and turns 2 and 3's first read one that was. Each turn ended with a script that wrote a file. The Galaxy's log names no paths, so that these were the notes is inferred from the coaching, not read from the log. Turns 2 and 3 took 8 to 13 rounds, against 8 to 17 in DeepSeek-FreehandCoached's.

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

9. **Opus ran through Cloudflare AI Gateway, not `api.anthropic.com`.** The session never had `ANTHROPIC_API_KEY`, and a network secret cannot be saved for an Anthropic host. Larry bought AI Gateway credits instead, so the Opus lane now calls `https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/messages` with model `anthropic/claude-opus-5.5` and `WORKERS_AI_TOKEN`, when the boot has no `ANTHROPIC_API_KEY` (commit `e2835786`). Each call sends `cf-aig-collect-log-payload: false`, so the gateway stores no prompt or reply. The answer is the Messages API's own stream, cache usage included, so `messages-api.ts` needed no change. A two-call probe ($0.0693) showed the second call reading the 13,321 tokens the first wrote to the cache.
10. **The DeepSeek runs ran under Node 22, and the Opus runs under Node 24.** The cloud image puts `/opt/node22/bin` first on `PATH`, while `.nvmrc` pins 24. Node 22 has no global `CloseEvent`, which failed a registry sweep's `client-outcome` scenario. The Opus runs set `/opt/node24/bin` first, and `pre-alpha` now selects the pinned major at setup (`7c494507`). Both of this experiment's scenarios passed under both versions, but the two models' runs differ in it.
11. **Opus cost half what the arithmetic from DeepSeek's tokens predicted.** That arithmetic (§ *Verdicts*) gave $3.0 to $3.1 per arm-A `shared-lists-turn` run; the four runs cost $1.58 to $1.69. Opus took 15 to 18 rounds where DeepSeek took 40 to 78, and wrote 30,583 output tokens a run to DeepSeek's 86,379. It also finished in half the time: 4.8 to 5.2 minutes against 9.7 to 11.1.
12. **Cache writes were 42% of an Opus arm-A run's cost, not 80%.** H1 rests on a 2026-12-07 build turn in which about 80% of the cost was cache writes. Here they were $0.69 of $1.65: output was 37% and cache reads 21%.
13. **Astra streamed no text.** All 120 of its calls logged `contentChars: 0` and `reasoningChars: 0`. Chat Completions returns no reasoning text, and Astra wrote nothing outside its tool calls: its message to the person was `mark_complete`'s argument. So on Astra the thought panel stays empty for the whole turn, and only the turn heartbeat shows the turn is alive. In arm B the only text it streamed was ASTB-1's closing reply, 1,050 characters, which it sent in place of `mark_complete`.
14. **Astra reasoned little at medium effort.** A `shared-lists-turn` run spent 402 to 800 reasoning tokens in arm A and 781 to 1,351 in arm B, and the cast runs spent none in either arm. Its output was almost all tool-call arguments: the files it wrote and the code it sent to tabs.
15. **Astra's cache missed at the start of every turn but a run's first, and Opus's did not.** Each later Astra turn's first call read nothing from the cache and wrote its whole prompt, 6,304 to 6,550 tokens. The previous turn had sent the same guidance seconds earlier, under the same `prompt_cache_key`. In Opus's cast runs, each later turn's first call read 8,634 tokens from the cache: the stable system part, which `messages-api.ts` marks with a breakpoint before the chat history. The cause is not found.
    - **A miss costs about $0.06 at Astra's prices.** It happened once in each `shared-lists-turn` run and twice in each cast run.
    - **It explains about a fifth of the gap between the cast runs.** An Astra cast run cost $0.62 more than an Opus one, and its two misses about $0.12 of that. Astra's cast runs wrote 70,264 tokens a run to the cache against Opus's 24,566. The misses account for about 12,800 of that difference, and Astra's turns added more context besides. Every cache token also costs Astra twice what it costs Opus.
    - **Arm B makes the miss cheap.** Arm B's system prompt is the short loop contract, so each later turn's first call missed on 1,296 to 1,505 tokens, about $0.015 a miss.
16. **`tally.mjs` counted a failed run's model calls twice.** After a FAILED verdict, the harness prints the dev stack's last 400 lines again, and the tally read the `reply` lines in that reprint a second time. It now counts each debug block once, and `row.mjs` counts `run` calls the same way. Three logs were affected, and every table and the ledger now carry their corrected numbers:
    - B-c2 was $0.0398 and is $0.0365. Its rounds were 59 and are 53; its `run` calls were 62 and are 55.
    - The `cast-from-a-tab` run that failed on the logging (surprise 8) was $0.0089 and is $0.0044.
    - ASTB-2 would have read $1.2118, and is $1.0416.
    The spend estimate the Astra arm-B queue printed used the old tally, so it ran $0.17 high.
17. **Astra kept state in the facet between `run` calls, which no other model did.** Every Astra arm-B building turn made SQLite tables in its facet, most of them to hold platform docs it then read in slices (§ *What the model did with its freedom in arm B*). DeepSeek's and Opus's scripts never touched `sql`.
18. **A generated app's page found `client.claims` null in `setup`, four times, each on a persona's page.** ASTB-2's app read `client.claims.sub` into a constant when its component was set up, and on Eli's page that threw, because `claims` was null. The coaching runs then hit the same error three times: DSB1-4 and DSB1K-1 on Olivia's page, and DSBN-1 on Abby's. Each app read `client.claims.sub` into a constant in a component's `setup`, and each page was on a persona's host, such as `olivia--dev.shopping-list.…`. `api-reference.md` § *client.claims* pins `claims` as populated by then, since the bootstrap awaits `ready` before mounting. Many other apps in this experiment, on all four models, read it the same way without an error, so the error comes and goes, which points at the platform rather than the model's code. Every `shared-lists-turn` log has the stack's `Network connection lost` errors after builds, when the preview reloads. Whether the page error came in such a reload is not known: the scenario records the error, not when it fired. No run was repeated.
19. **From FA-2 on, each Fable run read its first calls from a cache the run before it wrote.** Every Fable run's first call sent the same 9,362 tokens, and from FA-2 on it read 9,358 of them from the cache. FA-2, FA-3 and FA-4 then read the same eight files in the same order, so their second calls sent the same 123,583 tokens. FA-2's wrote them to the cache at 00:12Z, and FA-3's and FA-4's read all of them, at 00:22Z and 00:28Z.
    - **Against a cold start, that saved FA-3 and FA-4 $1.21 each, and FA-2 $0.09.** It is why FA-3 and FA-4 cost $1.96 and $2.42 where FA-1 and FA-2 cost $3.34 and $3.57.
    - **It is an artifact of repeating one request on one scaffold.** Two people's apps would share the first call's system part, but not the second call, since their requests differ.
    - **Every Opus and Astra arm-A run's first call read nothing from the cache**, so their cells carry no such saving. The verdicts give Fable's cost both as measured and from a cold start.
    - **The cast cells compare as they are.** FA-c1's first call read 8,634 tokens that FA-4 wrote, and FA-c2's read 9,255 that FA-c1 wrote. OA-c2's first call likewise read 9,255 that OA-c1 wrote. The Astra cast runs' first calls read nothing.
20. **FA-4's third round reached the reply's 32,768-token limit**, the only round in this experiment to stop at `length`. Studio's `max_tokens` is 32,768 for every model, and Fable's thinking counts against it. The round had sent 14 `write_file` calls and was cut off in the arguments of a 15th, for `src/components/ShareModal.vue`. The loop refused that call as `malformed tool arguments`, and its message says a reply that reached its length limit should write a smaller file. The next round wrote `ShareModal.vue`, and the run landed.

21. **On DeepSeek, the Dynamic Workers cost nearly as much as the model.** Priced at published rates, they were 30% to 43% of a DeepSeek arm-B or B1 cell's `shared-lists-turn` cost, model and platform together, and 70% to 78% of its cast runs'. On the flagship models they were 1% to 5%, and 4% to 15% of the cast runs. Nearly all of it is the $0.002 each `run` call pays to load a Worker, so a script that returns one heading costs the platform what a build does. A DeepSeek round costs about $0.003, so each `run` call adds about two thirds of a round's price. These figures are priced from the rates, not read from a bill.
22. **The scenario passes a run whose turn built nothing.** It asserts only that the agent answered inside its time, and reports every finding. A turn that reaches the deadline answers with the deadline's message, so its run passes. All 8 coaching runs whose app did not land passed the scenario. The tables here judge success by whether the app landed, so they are unaffected, but `drive.ts all` reports each such run green.
23. **The scenario crashed in its own code before it saved DSB1-3's record.** It printed the findings, then threw `TypeError: Cannot read properties of undefined (reading 'slice')` while it printed the turn's calls, on the line that prints a `run_in_tab` call's result. That call had neither a result nor an error, probably because the deadline came while it ran, and `JSON.stringify` of nothing is `undefined`. So DSB1-3's `reply.json` and `App.vue` were not written, and its row has no `run` count. Its findings were printed before the crash, so the rest of its row is complete. The scenario was not changed during the queue.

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
| A-c1, failed on the logging (surprise 8) | $0.0044 | $1.7144 |
| A-c1 | $0.0140 | $1.7284 |
| B-c1 | $0.0450 | $1.7734 |
| A-c2 | $0.0291 | $1.8025 |
| B-c2 | $0.0365 | $1.8390 |

The Opus runs, in the order they ran:

| Run | Cost | Running total |
|---|---|---|
| probe, two calls through AI Gateway (surprise 9) | $0.0693 | $0.0693 |
| OA-1 | $1.5823 | $1.6516 |
| OB-1 | $1.8705 | $3.5221 |
| OA-2 | $1.6569 | $5.1790 |
| OB-2 | $1.2577 | $6.4367 |
| OA-3 | $1.6539 | $8.0906 |
| OB-3 | $1.9808 | $10.0714 |
| OA-4 | $1.6887 | $11.7601 |
| OB-4 | $1.4765 | $13.2366 |
| OA-c1 | $0.2777 | $13.5143 |
| OB-c1 | $0.4150 | $13.9293 |
| OA-c2 | $0.2046 | $14.1339 |
| OB-c2 | $0.3608 | $14.4947 |
| OB1-1 | $1.3663 | $15.8610 |
| OB1-2 | $1.5788 | $17.4398 |
| OB1-3 | $2.0856 | $19.5254 |
| OB1-4 | $1.7228 | $21.2482 |
| OB1-c1 | $0.2570 | $21.5052 |
| OB1-c2 | $0.2401 | $21.7453 |

The OpenAI and Fable runs, in the order they ran. The running total carries on from Opus's, since Larry asked to hear when Opus and OpenAI spend together passed $40 (with the fee).

| Run | Cost | Running total |
|---|---|---|
| Opus, above | $21.7453 | $21.7453 |
| probe, two calls to `openai/gpt-6.3-astra` through AI Gateway | $0.0265 | $21.7718 |
| six boots that failed with Docker down, before any model call | $0 | $21.7718 |
| AST-1 | $2.1137 | $23.8855 |
| AST-2 | $2.2267 | $26.1122 |
| AST-3 | $2.1163 | $28.2285 |
| AST-4 | $2.2354 | $30.4639 |
| AST-c1 | $0.8207 | $31.2846 |
| AST-c2 | $0.9087 | $32.1933 |
| ASTB-1 | $1.2426 | $33.4359 |
| ASTB-2 | $1.0416 | $34.4775 |
| ASTB-3 | $1.4238 | $35.9013 |
| ASTB-4 | $1.3260 | $37.2273 |
| ASTB-c1 | $0.3144 | $37.5417 |
| ASTB-c2 | $0.2977 | $37.8394 |
| probe, four calls to `anthropic/claude-fable-5.2` through AI Gateway | $0.1205 | $37.9599 |
| FA-1 | $3.3360 | $41.2959 |
| FA-2 | $3.5733 | $44.8692 |
| FA-3 | $1.9560 | $46.8252 |
| FA-4 | $2.4155 | $49.2407 |
| FA-c1 | $0.4595 | $49.7002 |
| FA-c2 | $0.4022 | $50.1024 |
| FB-1 | $3.2903 | $53.3927 |
| FB-2 | $3.3132 | $56.7059 |
| FB-3 | $2.5533 | $59.2592 |
| FB-4 | $2.5859 | $61.8451 |
| FB-c1 | $0.7529 | $62.5980 |
| FB-c2 | $0.7916 | $63.3896 |

Opus spend is $21.7453, OpenAI spend $16.0941 and Fable spend $25.5502, the probe included, at list prices. Unified Billing adds 5% when the credits are bought, which makes the three about $66.56. With the DeepSeek runs ($1.8390), the experiment's model spend is $65.2286, about $68.40 with the fee, against the $100 cap. The registry sweep's DeepSeek turns on `pre-alpha` are not in this ledger, since they were not experiment runs.

Larry approved arm B on Astra on an estimate of about $12 with the fee, which would have taken Opus and OpenAI spend to about $46. It cost $5.6461, about $5.93 with the fee, because B cut Astra's cost where the estimate assumed it would not. Opus and OpenAI spend is about $39.73 with the fee, under the $40 line. The Fable probe and the Fable runs took gateway spend past it; Larry topped up the credits for them. Fable-CurrentHarness was estimated at about $13 to $15 with the fee, and cost $12.1425, about $12.75. Fable-FreehandHarness cost $13.2872, about $13.95. Each Fable queue would have stopped before a run once the gateway estimate passed $80.

The coaching runs of 2026-12-19, in the order they ran, all on DeepSeek through Workers AI. The ledger counts model spend, which the cap covers; their Dynamic Workers, priced at published rates, add $3.6540.

| Run | Cost | Running total |
|---|---|---|
| DSB1-1 | $0.1444 | $0.1444 |
| DSBP-1 | $0.1303 | $0.2747 |
| DSB1P-1 | $0.1971 | $0.4718 |
| DSBN-1 | $0.1309 | $0.6027 |
| DSB1K-1 | $0.3799 | $0.9826 |
| DSB1-2 | $0.3540 | $1.3366 |
| DSBP-2 | $0.1695 | $1.5061 |
| DSB1P-2 | $0.1689 | $1.6750 |
| DSBN-2 | $0.1659 | $1.8409 |
| DSB1K-2 | $0.3283 | $2.1692 |
| DSB1-3 | $0.2113 | $2.3805 |
| DSBP-3 | $0.2945 | $2.6750 |
| DSB1P-3 | $0.1868 | $2.8618 |
| DSBN-3 | $0.1851 | $3.0469 |
| DSB1K-3 | $0.3527 | $3.3996 |
| DSB1-4 | $0.2024 | $3.6020 |
| DSBP-4 | $0.1068 | $3.7088 |
| DSB1P-4 | $0.1783 | $3.8871 |
| DSBN-4 | $0.1485 | $4.0356 |
| DSB1K-4 | $0.3238 | $4.3594 |
| DSB1-c1 | $0.0300 | $4.3894 |
| DSBP-c1 | $0.0351 | $4.4245 |
| DSB1P-c1 | $0.0279 | $4.4524 |
| DSBN-c1 | $0.0285 | $4.4809 |
| DSB1K-c1 | $0.0213 | $4.5022 |
| DSB1-c2 | $0.0217 | $4.5239 |
| DSBP-c2 | $0.0210 | $4.5449 |
| DSB1P-c2 | $0.0291 | $4.5740 |
| DSBN-c2 | $0.0281 | $4.6021 |
| DSB1K-c2 | $0.0284 | $4.6305 |

The coaching cells' model spend is $4.6305. The experiment's model spend is now $69.8591, about $73.03 with the fee, against the $100 cap. The queue would have stopped before a run once the coaching cells passed $25.

The cells of § *Evolving the baseline*, by cell:

| Cell | Model spend | Running total of these cells |
|---|---|---|
| DeepSeek-CurrentHarnessRerun, six runs | $0.8616 | $0.8616 |
| DeepSeek-Lean, six runs | $0.6136 | $1.4752 |
| DeepSeek-LowEffort, six runs | $0.6134 | $2.0886 |
| The effort probe, five small calls | $0.0100 | $2.0986 |
| DeepSeek-LeanLowEffort, six runs | $0.4215 | $2.5201 |
| An AX run stopped at 2,870 output tokens, then run again | $0.0145 | $2.5346 |
| DeepSeek-CurrentHarnessBatch2, six runs | $0.8013 | $3.3359 |
| DeepSeek-LeanLowEffortBatch2, six runs | $0.3720 | $3.7079 |
| DeepSeek-CurrentHarnessChange, four runs of two turns | $1.1833 | $4.8912 |
| DeepSeek-LeanLowEffortChange, four runs of two turns | $0.4106 | $5.3018 |

The probe is rounded up to a cent. Two queues ended at boot before any model call and cost nothing: one with Docker stopped, and one with `STUDIO_DS_EFFORT` not yet declared. The experiment's model spend is now $75.1609, about $78.58 with the fee, against the $100 cap.

## Decided with these runs

Larry's decisions of 2026-12-18 and 2026-12-19, as they bear on this file and the next round:

- **The baseline is DeepSeek-CurrentHarness.** Its platform cost is $0, so its $0.1616 per app landed is already model and platform.
- **Cost is quoted as model+platform**, with the model alone beside it where it helps, never alone.
- **Every comparison carries time and success beside cost.** Success is that the app landed, with the scenario's pass where it differs.
- **The only strict failure is a write under `src/` after the last build.** A write to `AGENTS.md`, `docs/` or `.agents/notes.md` after it is not a failure, so this file no longer reports the scenario's finding (e).
- **B1 is not wanted on Fable or Astra, and coaching is not wanted on Fable.**
- **A harder scenario of several turns comes next week.**
- **Guidance on the model's own efficiency comes first.** Checks on the app's code in `container/compiler/vapor-check.ts` wait for a later round. That round starts with `wire-a-view`'s "What not to do", and then checks that know the backend.
- **Why the checks on app code wait:** a regex replay over the 37 `App.vue` files stored before the coaching runs found little for them to catch. It found no use of `localStorage`, no optional chaining in a `v-model`, no `!x?.length` and no raw palette class. It found no `members` or `sharedWith` field in a resource's value; its 3 hits were local names worked out from grants. 4 of the 37 cast a store read to `_OrgNode`. The order of a `v-if` chain was not checked, since that needs the parser.
- **An interpreter inside a fixed Dynamic Worker is ruled out.** Dynamic Workers, facets included, are Cloudflare's way of running code safely, so the `run` tool stays on them.
- **A browser Web Worker in place of the Dynamic Worker is worth a look only if coaching makes freehand or B1 competitive with today's harness.** It did not (§ *Verdicts*), so it is not pursued. Had it been, three questions were open: a turn would need the poster's Studio open, the script must not reach the page's session, and the Galaxy would wait for the answer through a result handler.

Larry's decisions of 2026-12-19 and 2026-12-20, after the coaching cells:

- **No freehand condition is run again.**
- **The baseline is evolved in place:** targeted guidance where DeepSeek goes down the wrong road, measured beside a rerun of the baseline on the same day.

## Status

**Complete for what has run**, 2026-12-19. Every DeepSeek and Opus cell ran in full: four `shared-lists-turn` and two `cast-from-a-tab` runs for each of A and B, and on Opus for B1 too. On OpenAI, arms A and B ran in full on GPT-6.3 Astra, and so did arms A and B on Fable 5.2. On 2026-12-19 five more DeepSeek cells ran in full: B1, and four coached cells. H1 is not supported, B1 was no cheaper than A, H2 is not supported, H3 is not supported, and coaching did not make DeepSeek's freehand or B1 cells competitive with today's harness. Model spend was $69.8591 of the $100 cap: $21.7453 on Opus, $16.0941 on GPT-6.3 Astra, $25.5502 on Fable 5.2 and $6.4695 on DeepSeek, before the 5% Unified Billing fee on the gateway credits. The Dynamic Workers, priced at published rates, add about $5.67 across every arm-B and B1 run, $3.65 of it in the coaching runs.

**For the question the experiment asks**, with the Dynamic Workers counted. On Opus, neither the Freehand shape nor the `run` tool alone made it cheaper: $1.6455 per app landed on today's harness, ten times DeepSeek's $0.1616, against $1.6955 on the Freehand shape and $1.7355 on the `run` tool alone. On GPT-6.3 Astra the Freehand shape did: $1.3266 per app landed against $2.1730 on today's harness, 39% less, and every app landed. That is still 8.2 times DeepSeek, so H2's 3× bound is far off. It is also the cheapest flagship condition measured here, 19% under Opus on today's harness. Fable 5.2 on today's harness landed every app, at $2.8202 per app landed, or $3.4487 from a cold start. That makes it the most expensive condition here, 17 to 21 times DeepSeek. The Freehand shape cut Fable's cold-start cost by 13%, to $2.9900, where it cut Astra's by 39%: Fable's scripts returned whole files, so its context shrank by a quarter. Fable on the Freehand shape still cost 1.8 times Opus on today's harness, and 18 times DeepSeek. On today's harness Opus and Astra finished in about half DeepSeek's time: Opus in 4.8 to 5.2 minutes, Astra in 3.7 to 4.6, against 9.7 to 11.1. Fable took 6.2 to 8.8. Whether any of these prices is affordable as Studio's default is a product decision this file does not make.

**For DeepSeek, today's harness stays the cheapest and fastest shape measured.** Its $0.1616 per app landed is under half the best coached cell's $0.3314, and it never reached the deadline, where 14 of the 20 coaching runs did. On DeepSeek the Dynamic Workers cost nearly as much as the model (surprise 21), so any `run`-tool shape there pays about $0.002 a script before the model's own cost. Fewer, larger scripts cut that charge.

**For making today's harness cheaper on DeepSeek** (§ *Evolving the baseline*), 2026-12-20. The lean coaching with `reasoning_effort` at `low` cost $0.0959 per app landed in 5.8 minutes, with 4 of 4 apps landed, against $0.1616 and 10.4 minutes for the baseline and $0.2021 and 13.5 minutes for its rerun of the same day. Neither change alone was clear of the baseline's own spread. A second batch on 2026-12-20 repeated it: $0.0868 per app landed in 5.1 minutes, against $0.1903 and 12.5 minutes for the baseline run beside it. Across both batches the eight runs cost $0.0781 to $0.1018, and the eight baseline runs beside them cost $0.1479 to $0.2328. On a second turn that changes the app (§ *A turn that changes the app*), every change landed in both cells, at $0.0201 a change in 1.3 minutes against $0.1029 and 6.1 minutes. Both are still experiment code behind boot variables, and Studio's default is unchanged.

**Open after this session's runs:**
- How the lean coaching and low effort do on a change to an app the baseline built, and on changes other than the one measured.
- Why a baseline page shows "You cannot see part of this page." in 4 of 12 runs and a LeanLowEffort page in none.
- Why low effort did little alone and much with the coaching.
- Other open-weight models on Workers AI, which have not run. By list price only `glm-5.3-flash` is in DeepSeek's range on this workload: a run reads about 4.5 million cached tokens, and DeepSeek charges $0.006 a million for them where the others charge $0.03 to $0.26.
- Why a persona's page found `client.claims` null in `setup`, four times (surprise 18).
- Why Astra's cache missed at the start of each later turn (surprise 15).
- The scenario passes a run that built nothing, and crashes on a `run_in_tab` call with no result (surprises 22 and 23).
- The Dynamic Workers' cost, read from a bill rather than priced from the rates.
- Next week's harder scenario of several turns, and guidance on the model's own efficiency before any checks on app code.
