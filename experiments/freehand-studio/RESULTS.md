# Freehand-shaped Studio loop: results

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

A run id ending in `-c1` or `-c2` is a `cast-from-a-tab` run; the others are `shared-lists-turn` runs.

## Run conditions

- **Branch:** `experiment-freehand-studio`, started from `pre-alpha` at `0bceb9d2`. Arm B's code is commit `e93262ce` and later.
- **Date:** 2026-12-17 to 2026-12-18, one cloud session ("Lumenize in cloud"). The Fable runs ran on 2026-12-18 between 00:05 and 01:23Z: arm A until 00:38Z, arm B from 00:46Z.
- **Venue:** local `wrangler dev` on the cloud machine, with Docker, through `drive.ts`. Nothing deployed, `HARNESS_TARGET_URL` never set.
- **Every run:** `HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1`, plus `HARNESS_LOCAL=1` (see § *Surprises*). Arm B adds `HARNESS_BOOT_VARS=STUDIO_ARM:B`. The `cast-from-a-tab` runs add three namespaces to `HARNESS_WORKER_DEBUG` (surprise 8).
- **Opus runs** add `STUDIO_ALT_MODEL_EFFORT:medium` to `HARNESS_BOOT_VARS`, and B1 runs set `STUDIO_ARM:B1`. Opus is reached through Cloudflare AI Gateway's REST API, paid from the account's Unified Billing credits, not through `api.anthropic.com` (surprise 9). Commit `e2835786` and later.
- **Astra runs** add `STUDIO_OPENAI_EFFORT:medium` to `HARNESS_BOOT_VARS`. Every model call then goes to AI Gateway's `/ai/v1/chat/completions` with model `openai/gpt-6.3-astra` and `reasoning_effort: medium`, paid from the same Unified Billing credits (commit `686add23`). Each call sends the Galaxy's session-affinity key as `prompt_cache_key`, and `cf-aig-collect-log-payload: false`.
- **Fable runs** add `STUDIO_FABLE_EFFORT:medium` to `HARNESS_BOOT_VARS`. Every model call then goes to AI Gateway's `/ai/v1/messages` with model `anthropic/claude-fable-5.2`, the way the Opus lane's calls go, paid from the same Unified Billing credits (commit `2d2a9e0a`). The calls ask for no server-side fallback, so a refusal would have ended its round as `content_filter` instead of moving the turn to another model. None of the runs' 187 Fable calls was refused: 77 in arm A and 110 in arm B.
- **Node:** the DeepSeek runs ran under Node 22.23.5, the cloud image's default, and the Opus, Astra and Fable runs under Node 24.22.3, the major `.nvmrc` pins (surprise 10).
- **Spend** is counted by `tally.mjs` from each run's `nebula.Galaxy.model` `reply` lines, each counted once (surprise 16), at the prices below.

### List prices, dollars per million tokens

| Model | Input | Cached input | Cache write | Output |
|---|---|---|---|---|
| DeepSeek V4.1 Flash 1214 (`@cf/deepseek-ai/deepseek-v4.1-flash-1214`, Workers AI) | 0.30 | 0.006 | none billed (Workers AI reports no cache writes) | 1.20 |
| Opus 5.5 (`STUDIO_ALT_MODEL`, Messages API) | 4.00 | 0.20 | 5.00 (5-minute writes, 1.25× input) | 20.00 |
| GPT-6.3 Astra (`STUDIO_OPENAI_MODEL`, Chat Completions) | 8.00 | 0.40 | 10.00 (30-minute writes) | 40.00 |
| Fable 5.2 (`anthropic/claude-fable-5.2`, Messages API) | 8.00 | 0.20 | 10.00 (5-minute writes, 1.25× input) | 40.00 |

The DeepSeek rates are Workers AI's for DeepSeek V4.1 Flash. The 1214 snapshot is assumed to bill as the model it updates. Unified Billing charges the provider's list prices and adds a 5% fee when credits are bought, so the Opus and Astra costs here leave the fee out. Astra's rates double, and its output rate rises to 60, for a request over 272,000 input tokens. `tally.mjs` prices such a request at those rates, and no Astra call here came near: the largest prompt was 96,310 tokens. Astra's reasoning tokens are billed as output and counted in it.

## What did not run, and why

- **OpenAI B1.** No `OPENAI_API_KEY`, as the brief expected. Larry chose to run GPT-6.3 Astra through AI Gateway instead, on the same Unified Billing credits as Opus: arm A first, then arm B once he had heard what it would cost. Both ran in full (Astra-CurrentHarness, Astra-FreehandHarness). B1 did not run on Astra, and no other OpenAI model ran.
- **Fable 5.2, B1.** The brief does not name Fable. Larry asked for a Fable run after the OpenAI runs, and topped up the credits for it: arm A first, then arm B. Both ran in full (Fable-CurrentHarness, Fable-FreehandHarness). B1 did not run on Fable.

The Opus cells were first listed here as not run: this session's environment had no `ANTHROPIC_API_KEY` when it started. They ran later in the same session, through AI Gateway (surprise 9).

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

The Opus runs are named with an O: OA-1 is the first Opus run in arm A. They ran in the order of the table's rows, alternating arms.

- Every Opus run landed its app, and none landed by the strict finding (e). Each turn's last build landed with no type findings, and each then wrote `AGENTS.md`, `docs/personas.md`, `docs/permissions.md` or `docs/vision.md`, and nothing under `src/`.
- OB-3's first turn read for 7 rounds, wrote nothing, and asked the person to confirm a plan. The scenario answered, and the second turn built the app in 23 rounds. The row's minutes, tokens and cost are both turns'; its rounds and `run` calls are the second turn's, with the first's beside them. Its one script that threw called `h.listSources()`, which the handle does not have.
- OB-4 ended with a reply and no `mark_complete` call (stop `no-tool-calls`). The reply told the person what was built.
- OA-4 made one build and said it had picked a data model because the request named none.
- The B1 runs (OB1-1 to OB1-4) ran after the A and B runs. Every one landed its app. OB1-3 landed by the strict finding (e) too, the only Opus run that did: its last build came after its last write.
- OB1-3's first turn, like OB-3's, read for 5 rounds and asked the person to confirm a plan; the second turn built the app in 29 rounds. The row counts as OB-3's does.
- Three of the four B1 runs ended with a reply and no `mark_complete` call (stop `no-tool-calls`); each reply told the person what was built.
- The Astra runs (AST-1 to AST-4) ran after the Opus runs. Every one landed its app, and AST-1 to AST-3 landed by the strict finding (e) too. AST-4 failed it the way the Opus runs did: after its last build it edited `AGENTS.md`, and nothing under `src/`.
- Every Astra run's first turn read for 3 rounds, wrote nothing, and asked the person to confirm a plan, as OB-3's and OB1-3's did. The scenario answered, and the second turn built the app. The rows count as OB-3's does.
- Every Astra run's second turn took the same path: 16 `read_file` calls, 14 to 16 `write_file` and `edit_file` calls, 2 builds, 14 to 17 `run_in_tab` calls, none of which failed, and `mark_complete`.
- The Astra arm-B runs (ASTB-1 to ASTB-4) ran after the Astra arm-A runs. Every one landed its app, by the strict finding (e) too: each turn's last build came after its last write.
- Every ASTB run's first turn read for 6 rounds in 5 `run` calls, wrote nothing, and asked the person to confirm a plan. The rows count as OB-3's does.
- ASTB-1 ended with a reply and no `mark_complete` call (stop `no-tool-calls`). The reply told the person what was built.
- Three ASTB runs failed (c) on one `run_in_tab` call each, and each was the model's code. ASTB-1 and ASTB-3 asked the tab `me` to run code before their first build, when the page had no client yet, so the tab did not answer in 20 s. ASTB-2 named a node `'space-'+id` with a whole UUID, 42 characters, and the client refused a slug over 30.
- **ASTB-2 then failed the scenario on a page error.** Its findings held except (c), and the scenario failed on an error it does not declare: `TypeError: Cannot read properties of null (reading 'sub')` in a component's `setup`, on Eli's page, with the toast "Something on this page broke." The app reads `client.claims.sub` into a constant in its `setup`. `api-reference.md` § *client.claims* says that cannot be null in a Studio-generated app, because the bootstrap awaits `ready` before any component renders. 15 of the 29 `shared-lists-turn` apps before the Fable runs, on all three of their models, read it the same way, as did FA-3's on Fable. FB-2's read it into a module-level constant. Only ASTB-2's page found it null. So the evidence points at the platform, not the model's code. The cause is not found, and the run was not repeated (surprise 18).
- The Fable runs (FA-1 to FA-4) ran after the Astra runs. Every one landed its app, and FA-1, FA-3 and FA-4 landed by the strict finding (e) too. FA-2 failed it the way the Opus runs did: after its last build it edited `docs/personas.md`, `docs/permissions.md`, `docs/vision.md` and `AGENTS.md`, and nothing under `src/`.
- No Fable run asked first. Each built the app in one turn of 10 to 13 rounds, the fewest of any condition.
- Every Fable run's first round read the same eight files at once: the three skills and five platform docs, about 114,000 tokens. FA-1 read the app's own files in the same round, and the others in the next. Each then wrote the app in one or two rounds of up to 15 calls, and built once (FA-1, FA-4) or twice (FA-2, FA-3).
- FA-2 and FA-3 failed (c) on one `run_in_tab` call each, and each was the model's code: it asked the tab `me` to run code before its first build, as ASTB-1 and ASTB-3 did, and the tab did not answer in 20 s.
- FA-4's third round reached the reply's 32,768-token limit, and the loop refused the file it cut off (surprise 20).
- The Fable runs took 6.2 to 8.8 minutes, longer than Opus's or Astra's on today's harness, in fewer rounds. Its rounds were long: FA-1's second wrote 29,176 output tokens.
- The Fable arm-B runs (FB-1 to FB-4) ran after the Fable arm-A runs. Every one landed its app, and FB-1 to FB-3 landed by the strict finding (e) too. FB-4 failed it the way FA-2 did: after its last build it wrote `docs/personas.md`, `docs/permissions.md`, `docs/vision.md` and `AGENTS.md`, and nothing under `src/`.
- No FB run asked first. Each built the app in one turn of 14 to 25 rounds, in 5.7 to 10.0 minutes.
- FB-1 and FB-4 ended with a reply and no `mark_complete` call (stop `no-tool-calls`). Each reply told the person what was built.
- FB-1 and FB-2 failed (c), and each failure was the model's code. FB-1 failed 1 of its 33 `runInTab` calls and FB-2 2 of its 38. One in each asked the tab `me` to run code before the first build, as FA-2 and FA-3 did, and the tab did not answer in 20 s. FB-2's other one clicked "Done" in Olive's dialog, and the tab loaded afresh while the code was running.
- **FB-2 then failed the scenario on a toast it does not declare.** Its findings held except (c), and the scenario failed on the platform's toast "You cannot see part of this page.", shown twice. The model's tab code caused it. A script sent Vic to the `?list=` address of Olive's "Hardware store", a list Vic cannot read. The app showed its own refusal there, naming the list's owner, and left another refused read on the page unhandled. The platform shows that toast for a refused read the page has not handled by its next render (`refusedReadToast` in `create-nebula-client.ts`). The cells count FB-2 as landed, as they count ASTB-2; the verdict gives the number without it.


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
| OA-1 | shared-lists-turn | A | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 16 | 4.9 | 1,709,450 | 1,575,233 | 134,181 | 29,808 | $1.5823 | – | – | – |
| OB-1 | shared-lists-turn | B | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 29 | 9.0 | 1,961,089 | 1,866,863 | 94,166 | 51,302 | $1.8705 | 28 | 0 | 300 |
| OA-2 | shared-lists-turn | A | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 18 | 4.9 | 2,069,628 | 1,932,146 | 137,442 | 29,154 | $1.6569 | – | – | – |
| OB-2 | shared-lists-turn | B | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 16 | 4.9 | 1,118,239 | 1,019,426 | 98,779 | 27,991 | $1.2577 | 16 | 0 | 300 |
| OA-3 | shared-lists-turn | A | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 15 | 5.2 | 1,707,202 | 1,571,871 | 135,299 | 33,146 | $1.6539 | – | – | – |
| OB-3 | shared-lists-turn | B | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 23 (+7 asking) | 7.2 | 1,947,655 | 1,785,504 | 162,087 | 40,650 | $1.9808 | 23 (+6 asking) | 1 | 300 |
| OA-4 | shared-lists-turn | A | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 15 | 4.8 | 1,870,021 | 1,722,053 | 147,936 | 30,222 | $1.6887 | – | – | – |
| OB-4 | shared-lists-turn | B | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 23 | 7.1 | 1,501,292 | 1,411,167 | 90,077 | 37,184 | $1.4765 | 24 | 0 | 300 |
| OB1-1 | shared-lists-turn | B1 | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 19 | 5.6 | 1,311,115 | 1,220,871 | 90,204 | 33,549 | $1.3663 | 18 | 0 | 300 |
| OB1-2 | shared-lists-turn | B1 | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 24 | 6.9 | 1,766,770 | 1,677,472 | 89,248 | 39,844 | $1.5788 | 23 | 0 | 300 |
| OB1-3 | shared-lists-turn | B1 | Opus 5.5 | yes | yes | pass | pass | pass | pass | pass | pass | pass | 29 (+5 asking) | 9.5 | 2,319,654 | 2,203,368 | 116,214 | 53,178 | $2.0856 | 28 (+4 asking) | 0 | 300 |
| OB1-4 | shared-lists-turn | B1 | Opus 5.5 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 21 | 7.7 | 1,750,940 | 1,644,937 | 105,959 | 43,192 | $1.7228 | 20 | 0 | 300 |
| AST-1 | shared-lists-turn | A | GPT-6.3 Astra | yes | yes | pass | pass | pass | pass | pass | pass | pass | 16 (+3 asking) | 3.7 | 1,312,236 | 1,191,285 | 120,894 | 10,696 | $2.1137 | – | – | – |
| AST-2 | shared-lists-turn | A | GPT-6.3 Astra | yes | yes | pass | pass | pass | pass | pass | pass | pass | 20 (+3 asking) | 4.3 | 1,587,485 | 1,466,184 | 121,232 | 10,685 | $2.2267 | – | – | – |
| AST-3 | shared-lists-turn | A | GPT-6.3 Astra | yes | yes | pass | pass | pass | pass | pass | pass | pass | 19 (+3 asking) | 4.3 | 1,506,325 | 1,392,217 | 114,042 | 10,461 | $2.1163 | – | – | – |
| AST-4 | shared-lists-turn | A | GPT-6.3 Astra | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 19 (+3 asking) | 4.6 | 1,519,824 | 1,398,416 | 121,342 | 11,553 | $2.2354 | – | – | – |
| ASTB-1 | shared-lists-turn | B | GPT-6.3 Astra | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 28 (+6 asking) | 5.2 | 818,005 | 768,319 | 49,584 | 10,965 | $1.2426 | 27 (+5 asking) | 0 | default 120 |
| ASTB-2 | shared-lists-turn | B | GPT-6.3 Astra | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 27 (+6 asking) | 4.6 | 632,666 | 589,946 | 42,621 | 9,466 | $1.0416 | 26 (+5 asking) | 0 | default 120 |
| ASTB-3 | shared-lists-turn | B | GPT-6.3 Astra | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 33 (+6 asking) | 6.5 | 977,704 | 924,326 | 53,261 | 13,014 | $1.4238 | 32 (+5 asking) | 1 | default 120 |
| ASTB-4 | shared-lists-turn | B | GPT-6.3 Astra | yes | yes | pass | pass | pass | pass | pass | pass | pass | 31 (+6 asking) | 5.4 | 855,506 | 805,196 | 50,199 | 12,525 | $1.3260 | 30 (+5 asking) | 0 | default 120 |
| FA-1 | shared-lists-turn | A | Fable 5.2 | yes | yes | pass | pass | pass | pass | pass | pass | pass | 13 | 6.2 | 1,754,521 | 1,603,238 | 151,255 | 37,565 | $3.3360 | – | – | – |
| FA-2 | shared-lists-turn | A | Fable 5.2 | no | yes | pass | pass | FAIL | pass | FAIL | pass | pass | 13 | 8.8 | 1,679,306 | 1,536,938 | 142,340 | 46,058 | $3.5733 | – | – | – |
| FA-3 | shared-lists-turn | A | Fable 5.2 | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 10 | 7.1 | 1,269,181 | 1,245,332 | 23,825 | 36,712 | $1.9560 | – | – | – |
| FA-4 | shared-lists-turn | A | Fable 5.2 | yes | yes | pass | pass | pass | pass | pass | pass | pass | 12 | 7.4 | 1,601,556 | 1,571,660 | 29,870 | 45,057 | $2.4155 | – | – | – |
| FB-1 | shared-lists-turn | B | Fable 5.2 | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 19 | 8.9 | 1,774,729 | 1,653,279 | 121,410 | 43,630 | $3.2903 | 20 | 0 | default 120 |
| FB-2 | shared-lists-turn | B | Fable 5.2 | yes | yes | pass | pass | FAIL | pass | pass | pass | pass | 25 | 10.0 | 2,077,037 | 1,971,667 | 105,318 | 46,632 | $3.3132 | 26 | 0 | default 120 |
| FB-3 | shared-lists-turn | B | Fable 5.2 | yes | yes | pass | pass | pass | pass | pass | pass | pass | 14 | 5.7 | 1,201,231 | 1,090,341 | 110,860 | 30,660 | $2.5533 | 15 | 0 | 300 |
| FB-4 | shared-lists-turn | B | Fable 5.2 | no | yes | pass | pass | pass | pass | FAIL | pass | pass | 14 | 5.8 | 1,222,307 | 1,108,023 | 114,254 | 30,537 | $2.5859 | 15 | 0 | 300 |

### `cast-from-a-tab`

Three turns on one app: O asks for the cast, O asks for a deal as Gerry, and P asks for a wipe. A limb passes when the scenario printed it. Rounds, tokens and cost are all three turns'; minutes are the whole run, boot included.

| # | Arm | Model | Verdict | Limb 1 | Limb 2 | Limb 3 | Rounds | Minutes | Input | Cached | Cache write | Output | Cost | `run` calls | threw | longest `timeout_s` | Failure |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A-c1 | A | DeepSeek | PASSED | pass | pass | pass | 23 | 1.1 | 270,510 | 250,240 | 0 | 5,380 | $0.0140 | – | – | – |  |
| B-c1 | B | DeepSeek | PASSED | pass | pass | pass | 85 | 2.8 | 1,145,281 | 1,080,256 | 0 | 15,844 | $0.0450 | 85 | 1 | 120 |  |
| A-c2 | A | DeepSeek | PASSED | pass | pass | pass | 25 | 1.3 | 582,433 | 516,992 | 0 | 5,298 | $0.0291 | – | – | – |  |
| B-c2 | B | DeepSeek | FAILED | pass | pass | pass | 53 | 2.2 | 733,119 | 673,024 | 0 | 12,026 | $0.0365 | 55 | 1 | 120 | an undeclared page error: `"PROFILE" serves nodes named by an id; the call names none` |
| OA-c1 | A | Opus 5.5 | PASSED | pass | pass | pass | 16 | 1.2 | 237,153 | 204,839 | 32,276 | 3,760 | $0.2777 | – | – | – |  |
| OB-c1 | B | Opus 5.5 | PASSED | pass | pass | pass | 23 | 1.6 | 293,426 | 240,866 | 52,508 | 5,205 | $0.4150 | 20 | 0 | 120 |  |
| OA-c2 | A | Opus 5.5 | PASSED | pass | pass | pass | 16 | 1.1 | 237,415 | 220,521 | 16,856 | 3,805 | $0.2046 | – | – | – |  |
| OB-c2 | B | Opus 5.5 | PASSED | pass | pass | pass | 25 | 3.0 | 252,128 | 209,073 | 42,999 | 5,190 | $0.3608 | 23 | 0 | 120 |  |
| OB1-c1 | B1 | Opus 5.5 | PASSED | pass | pass | pass | 17 | 1.2 | 231,047 | 204,049 | 26,958 | 4,062 | $0.2570 | 14 | 0 | 120 |  |
| OB1-c2 | B1 | Opus 5.5 | PASSED | pass | pass | pass | 16 | 1.3 | 211,097 | 186,343 | 24,716 | 3,953 | $0.2401 | 13 | 0 | 120 |  |
| AST-c1 | A | GPT-6.3 Astra | PASSED | pass | pass | pass | 16 | 1.4 | 301,751 | 234,645 | 67,058 | 1,396 | $0.8207 | – | – | – |  |
| AST-c2 | A | GPT-6.3 Astra | PASSED | pass | pass | pass | 18 | 1.4 | 349,638 | 276,115 | 73,469 | 1,579 | $0.9087 | – | – | – |  |
| ASTB-c1 | B | GPT-6.3 Astra | PASSED | pass | pass | pass | 31 | 2.0 | 126,983 | 107,477 | 19,413 | 1,913 | $0.3144 | 28 | 0 | 120 |  |
| ASTB-c2 | B | GPT-6.3 Astra | PASSED | pass | pass | pass | 30 | 1.9 | 112,327 | 94,116 | 18,121 | 1,954 | $0.2977 | 27 | 1 | 120 |  |
| FA-c1 | A | Fable 5.2 | PASSED | pass | pass | pass | 14 | 1.3 | 210,194 | 185,481 | 24,679 | 4,383 | $0.4595 | – | – | – |  |
| FA-c2 | A | Fable 5.2 | PASSED | pass | pass | pass | 15 | 1.4 | 227,957 | 210,110 | 17,811 | 4,544 | $0.4022 | – | – | – |  |
| FB-c1 | B | Fable 5.2 | PASSED | pass | pass | pass | 18 | 3.5 | 194,767 | 148,092 | 46,633 | 6,415 | $0.7529 | 15 | 0 | 120 |  |
| FB-c2 | B | Fable 5.2 | PASSED | pass | pass | pass | 20 | 1.8 | 267,143 | 213,346 | 53,751 | 5,276 | $0.7916 | 17 | 0 | 120 |  |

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

Spend is every counted run in the cell. The gate (arm A, landed, $0.2203) and the `cast-from-a-tab` run that failed on the logging ($0.0044, surprise 8) are outside every cell. The `shared-lists-turn` cells count landing by the findings. So ASTB-2 and FB-2, whose apps landed and whose runs then failed on a page error or toast, count as landed; the H2 verdict and Fable-FreehandHarness's give the number without them.

| Cell | Runs | Landed (e) | App landed | Spend | Cost per landed app (e) | Cost per app landed |
|---|---|---|---|---|---|---|
| `shared-lists-turn` · DeepSeek-CurrentHarness | 4 | 2/4 | 4/4 | $0.6462 | $0.3231 | $0.1616 |
| `shared-lists-turn` · DeepSeek-FreehandHarness | 4 | 3/4 | 4/4 | $0.8435 | $0.2812 | $0.2109 |
| `shared-lists-turn` · Opus-CurrentHarness | 4 | 0/4 | 4/4 | $6.5818 | none landed | $1.6455 |
| `shared-lists-turn` · Opus-FreehandHarness | 4 | 0/4 | 4/4 | $6.5855 | none landed | $1.6464 |
| `shared-lists-turn` · Opus-RunToolOnly | 4 | 1/4 | 4/4 | $6.7535 | $6.7535 | $1.6884 |
| `shared-lists-turn` · Astra-CurrentHarness | 4 | 3/4 | 4/4 | $8.6921 | $2.8974 | $2.1730 |
| `shared-lists-turn` · Astra-FreehandHarness | 4 | 4/4 | 4/4 | $5.0340 | $1.2585 | $1.2585 |
| `shared-lists-turn` · Fable-CurrentHarness | 4 | 3/4 | 4/4 | $11.2808 | $3.7603 | $2.8202 |
| `shared-lists-turn` · Fable-FreehandHarness | 4 | 3/4 | 4/4 | $11.7427 | $3.9142 | $2.9357 |

| Cell | Runs | Passed | Every limb passed | Spend | Cost per passed run | Cost per run with every limb |
|---|---|---|---|---|---|---|
| `cast-from-a-tab` · DeepSeek-CurrentHarness | 2 | 2/2 | 2/2 | $0.0431 | $0.0216 | $0.0216 |
| `cast-from-a-tab` · DeepSeek-FreehandHarness | 2 | 1/2 | 2/2 | $0.0815 | $0.0815 | $0.0408 |
| `cast-from-a-tab` · Opus-CurrentHarness | 2 | 2/2 | 2/2 | $0.4823 | $0.2412 | $0.2412 |
| `cast-from-a-tab` · Opus-FreehandHarness | 2 | 2/2 | 2/2 | $0.7758 | $0.3879 | $0.3879 |
| `cast-from-a-tab` · Opus-RunToolOnly | 2 | 2/2 | 2/2 | $0.4971 | $0.2486 | $0.2486 |
| `cast-from-a-tab` · Astra-CurrentHarness | 2 | 2/2 | 2/2 | $1.7294 | $0.8647 | $0.8647 |
| `cast-from-a-tab` · Astra-FreehandHarness | 2 | 2/2 | 2/2 | $0.6121 | $0.3061 | $0.3061 |
| `cast-from-a-tab` · Fable-CurrentHarness | 2 | 2/2 | 2/2 | $0.8617 | $0.4309 | $0.4309 |
| `cast-from-a-tab` · Fable-FreehandHarness | 2 | 2/2 | 2/2 | $1.5445 | $0.7723 | $0.7723 |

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

## Verdicts

- **H1, Opus: B cuts cost per landed app by at least 40% and lands at least as often. Not supported.** B cost $1.6464 per app landed and A $1.6455: no cut at all. Both arms landed the app in 4 of 4 runs, and in 0 of 4 by the strict finding (e), each for a write to `AGENTS.md` or `docs/` after the last build. Every `cast-from-a-tab` run in both arms passed every limb, and B cost 61% more there ($0.3879 against $0.2412 per run).
  - **B saved what H1 predicted it would save, and spent more on output.** B's scripts kept file contents out of context, so a run wrote 20% fewer tokens to the cache (111,277 against 138,715, $0.14 less) and read 11% fewer from it ($0.04 less). B's runs also wrote 28% more output (39,282 tokens against 30,583, $0.17 more). Output costs four times a cache write per token, so the two cancel.
  - **H1's premise was larger than what this scenario shows.** Cache writes were 42% of an arm-A run here, not the 80% of the 2026-12-07 turn (surprise 12). So a 40% cut needed B to remove nearly every cache write and keep its output level. It removed a fifth of them and raised its output.
  - **B was also slower:** 4.9 to 9.0 minutes against A's 4.8 to 5.2, and 16 to 29 rounds against 15 to 18.
- **B1, Opus: one `run` tool with today's prompt and guidance, and no meter. No cheaper than A.** B1 cost $1.6884 per app landed, 3% more than A's $1.6455, and $0.2486 per cast run against A's $0.2412. It landed the app in 4 of 4 runs, and in 1 of 4 by the strict finding (e), where A and B landed none.
  - **The `run` tool did the same thing to the cost with either prompt.** Against A, B1 wrote 28% fewer tokens to the cache (100,406 against 138,715) and 39% more output (42,441 against 30,583), the shift B showed. So on Opus a single code tool trades cache writes for output at about even money, whatever the prompt says.
  - **B's own prompt cost more only in the cast turns.** There B spent $0.3879 a run against B1's $0.2486, and wrote twice B1's cache tokens (47,754 against 25,837 a run). B's loop contract leaves the guidance in files to read, and a turn that writes no app code read them anyway. In `shared-lists-turn` B and B1 cost within 3% of each other.
- **H2, OpenAI: B costs at most 3× DeepSeek-A per landed app. Not supported.** On GPT-6.3 Astra, B cost $1.2585 per app landed, 7.8 times DeepSeek-A's $0.1616, where H2's bound is $0.4848. It landed the app in 4 of 4 runs, by the strict finding (e) too. ASTB-2 then failed the scenario on a page error that points at the platform (§ *Runs*); counted as not landed, it puts B at $1.6780 per app, 10.4 times.
  - **B cut Astra's cost by 42%, where it cut Opus's by nothing.** $1.2585 per app landed against arm A's $2.1730, and $0.3061 per cast run against $0.8647, 65% less. On Astra, B met the bar H1 set for Opus: a cut of at least 40%, landing at least as often.
  - **The cut came from a smaller context, not from less output.** A run's largest prompt averaged 39,014 tokens in B against 95,956 in A. A run therefore wrote 59% fewer tokens to the cache (48,916 against 119,378) and read 43% fewer from it (771,947 against 1,362,026), and its output rose only 6% (11,493 against 10,849). On Opus, B shrank the largest prompt by 30% and raised output by 28%. What Astra's scripts did differently is in § *What the model did with its freedom in arm B*.
  - **B on Astra is the cheapest condition on a flagship model so far.** It cost 24% less per app landed than Opus-CurrentHarness ($1.2585 against $1.6455), and landed every app by the strict finding, where Opus landed none. In the cast runs it cost 27% more than Opus-CurrentHarness ($0.3061 against $0.2412). It was slower than Astra's arm A: 4.6 to 6.5 minutes against 3.7 to 4.6.
- **Astra-CurrentHarness: lands as well as Opus and better by the strict finding, at 32% more per app.** Astra landed the app in 4 of 4 runs, and in 3 of 4 by the strict finding (e), where Opus-CurrentHarness landed none. Both cast runs passed every limb. It cost $2.1730 per app landed against Opus's $1.6455, and $0.8647 per cast run against $0.2412.
  - **Astra wrote a third of Opus's output, and its prices undid the saving.** A run wrote 10,849 output tokens to Opus's 30,583, and only 522 of them were reasoning. At twice Opus's price per token, that output cost $0.43 against $0.61. A run also wrote 14% fewer tokens to the cache and read 20% fewer from it. At twice Opus's price, those cost $1.73 against $1.03.
  - **Cache writes were 55% of an Astra run's cost.** On Opus they were 42% (surprise 12). Astra's cache write costs 25% more than its plain input. Suppose arm B moved Astra's tokens as it moved Opus's: 20% fewer cache writes, 11% fewer cache reads and 28% more output. An Astra run would then cost about 8% less. H2 needs 78%. This estimate was written before arm B ran on Astra, and it was wrong: B cut 42%, because it did not move Astra's tokens as it moved Opus's (H2 above).
  - **Astra was the fastest condition:** 3.7 to 4.6 minutes a run, against Opus's 4.8 to 5.2, though every Astra run asked first. Its building turns took 16 to 20 rounds.
- **Fable-CurrentHarness: lands as well as any condition, and costs the most per app.** Fable landed the app in 4 of 4 runs, and in 3 of 4 by the strict finding (e), as Astra-CurrentHarness did. Both cast runs passed every limb. It cost $2.8202 per app landed, 1.7 times Opus-CurrentHarness's $1.6455 and 17 times DeepSeek-CurrentHarness's $0.1616. Had every run started with a cold cache, as Opus's and Astra's did, it would have cost $3.4487 per app: 2.1 times Opus and 21 times DeepSeek (surprise 19). A cast run cost $0.4309, against Opus's $0.2412.
  - **Output was most of the cost.** A run wrote 41,348 output tokens, 35% more than Opus's 30,583, at twice Opus's price per token. That was $1.65 a run against Opus's $0.61, and 59% of a Fable run's measured cost. From a cold start its cache writes would have cost $1.51 a run against Opus's $0.69: about 9% more tokens, at twice the price.
  - **It read everything first and wrote in bulk.** Every run's first round read the three skills and five platform docs, about 114,000 tokens, so its largest prompt averaged 150,955 tokens, more than Opus's or Astra's on today's harness. It then wrote the app in one or two rounds and built once or twice.
  - **It took the fewest rounds and was still the slowest flagship.** Its turns took 10 to 13 rounds, against Opus's 15 to 18, but 6.2 to 8.8 minutes, against Opus's 4.8 to 5.2. Like Opus on today's harness it never asked first, where Astra asked in every run.
- **Fable-FreehandHarness: B cost 14% less than A from a cold start, and 4% more as measured.** From a cold start in both arms, B cost $2.9507 per app landed and A $3.4487 (surprise 19). As measured, B cost $2.9357 and A $2.8202, because A's later runs read the cache their predecessors wrote and B's barely did. B landed the app in 4 of 4 runs, and in 3 of 4 by the strict finding (e), as A did. FB-2 then failed the scenario on a toast its own tab code caused (§ *Runs*); counted as not landed, B cost $3.9142 per app. In the cast runs B cost 79% more than A ($0.7723 against $0.4309 a run), as it cost Opus 61% more. On Fable, B did not meet the bar H1 set for Opus, a cut of at least 40%.
  - **B cut Fable's context by a quarter, where it cut Astra's by more than half.** A run's largest prompt averaged 114,493 tokens in B against 150,955 in A, 24% smaller. From a cold start in both arms, a B run wrote 24% fewer tokens to the cache (114,492 against 150,953), and its output fell 8% (37,865 against 41,348). On Astra, B shrank the largest prompt by 59%. Fable's scripts returned whole files to the context, where Astra's returned headings and slices (§ *What the model did with its freedom in arm B*).
  - **Output stayed the larger part of the cost:** $1.51 of a B run's $2.94. A cache write costs a quarter of an output token, so B's cut in writes saved more than its cut in output.
  - **Fable on B still cost 1.8 times Opus on today's harness** ($2.9357 against $1.6455 per app landed) and 18 times DeepSeek ($0.1616).
  - **B was no faster on Fable:** 5.7 to 10.0 minutes in 14 to 25 rounds, a mean of 7.6, against A's 6.2 to 8.8 minutes in 10 to 13 rounds, a mean of 7.4.
- **H3, DeepSeek: B lands less often than A. Not supported.** Every `shared-lists-turn` run landed its app in both arms, 4 of 4. By the strict finding (e), B landed 3 of 4 and A 2 of 4, and every strict failure in either arm was an edit to `AGENTS.md` or `docs/` after the last build. Both `cast-from-a-tab` runs in each arm passed every limb. B-c2 then failed on a page error that its own tab code caused. Four runs per arm cannot separate these rates.
  - **What did separate the arms is time and cost, not landing.** B cost 31% more per app landed ($0.2109 against $0.1616) and nearly twice as much per cast run with every limb passed ($0.0408 against $0.0216). B's turns read more before they wrote and spent 41% more output tokens. Two of B's four `shared-lists-turn` turns reached the one 840 s deadline an arm-B turn has (surprise 5). B-3's first turn landed nothing, and B-4 landed without telling the person what it built. Without B-3's cut first turn ($0.1847), B's cost per app landed is $0.1647, level with A's.
  - **So the landing rate held only because the deadline was generous enough.** With a shorter deadline, or a larger app, the same reading would make B land less often. The brief's H3 mechanism would then hold, for a different reason than it names: B's failures come from time spent reading, not from failed scripts. Of B's 442 `run` calls across its six runs, 2 threw and none reached its timeout.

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
18. **A generated app's page found `client.claims` null in `setup`.** ASTB-2's app read `client.claims.sub` into a constant when its component was set up, and on Eli's page that threw, because `claims` was null. `api-reference.md` § *client.claims* pins it as populated by then, since the bootstrap awaits `ready` before mounting, and 15 other apps in this experiment, on all four models, read it the same way without an error. FB-2's read it into a module-level constant, also without an error. Every `shared-lists-turn` log has the stack's `Network connection lost` errors, and in ASTB-2's they follow each of its two builds, when the preview reloads. Whether the page error came in such a reload is not known: the scenario records the error, not when it fired. The run was not repeated.
19. **From FA-2 on, each Fable run read its first calls from a cache the run before it wrote.** Every Fable run's first call sent the same 9,362 tokens, and from FA-2 on it read 9,358 of them from the cache. FA-2, FA-3 and FA-4 then read the same eight files in the same order, so their second calls sent the same 123,583 tokens. FA-2's wrote them to the cache at 00:12Z, and FA-3's and FA-4's read all of them, at 00:22Z and 00:28Z.
    - **Against a cold start, that saved FA-3 and FA-4 $1.21 each, and FA-2 $0.09.** It is why FA-3 and FA-4 cost $1.96 and $2.42 where FA-1 and FA-2 cost $3.34 and $3.57.
    - **It is an artifact of repeating one request on one scaffold.** Two people's apps would share the first call's system part, but not the second call, since their requests differ.
    - **Every Opus and Astra arm-A run's first call read nothing from the cache**, so their cells carry no such saving. The verdicts give Fable's cost both as measured and from a cold start.
    - **The cast cells compare as they are.** FA-c1's first call read 8,634 tokens that FA-4 wrote, and FA-c2's read 9,255 that FA-c1 wrote. OA-c2's first call likewise read 9,255 that OA-c1 wrote. The Astra cast runs' first calls read nothing.
20. **FA-4's third round reached the reply's 32,768-token limit**, the only round in this experiment to stop at `length`. Studio's `max_tokens` is 32,768 for every model, and Fable's thinking counts against it. The round had sent 14 `write_file` calls and was cut off in the arguments of a 15th, for `src/components/ShareModal.vue`. The loop refused that call as `malformed tool arguments`, and its message says a reply that reached its length limit should write a smaller file. The next round wrote `ShareModal.vue`, and the run landed.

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

## Status

**Complete for what has run**, 2026-12-18. Every DeepSeek and Opus cell ran in full: four `shared-lists-turn` and two `cast-from-a-tab` runs for each of A and B, and on Opus for B1 too. On OpenAI, arms A and B ran in full on GPT-6.3 Astra, and so did arms A and B on Fable 5.2. H1 is not supported, B1 was no cheaper than A, H2 is not supported, and H3 is not supported. Model spend was $65.2286 of the $100 cap: $21.7453 on Opus, $16.0941 on GPT-6.3 Astra, $25.5502 on Fable 5.2 and $1.8390 on DeepSeek, before the 5% Unified Billing fee on the gateway credits.

**For the question the experiment asks:** on Opus, neither the Freehand shape nor the `run` tool alone made it cheaper: $1.6455 per app landed on today's harness, ten times DeepSeek's $0.1616. On GPT-6.3 Astra the Freehand shape did: $1.2585 per app landed against $2.1730 on today's harness, 42% less, and every app landed by the strict finding. That is still 7.8 times DeepSeek, so H2's 3× bound is far off. It is also the cheapest flagship condition measured here, 24% under Opus on today's harness. Fable 5.2 on today's harness landed every app, three of them by the strict finding, at $2.8202 per app landed, or $3.4487 from a cold start. That makes it the most expensive condition here, 17 to 21 times DeepSeek. The Freehand shape cut Fable's cold-start cost by 14%, to $2.9507, where it cut Astra's by 42%: Fable's scripts returned whole files, so its context shrank by a quarter. Fable on the Freehand shape still cost 1.8 times Opus on today's harness, and 18 times DeepSeek. On today's harness Opus and Astra finished in about half DeepSeek's time: Opus in 4.8 to 5.2 minutes, Astra in 3.7 to 4.6, against 9.7 to 11.1. Fable took 6.2 to 8.8. Whether any of these prices is affordable as Studio's default is a product decision this file does not make.

**Open after this session's runs:**
- B1 on Fable 5.2 and on GPT-6.3 Astra, which did not run. On Opus, B1 cost what A did.
- Why ASTB-2's page found `client.claims` null in `setup` (surprise 18).
- Why Astra's cache missed at the start of each later turn (surprise 15).
