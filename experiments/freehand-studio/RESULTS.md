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

| # | Scenario | Arm | Model | Landed | (a) | (b) | (c) | (d) | (e) | (g) | (h) | Rounds | Minutes | Input | Cached | Cache write | Output | Cost | `run` calls | threw | longest `timeout_s` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

## Per cell

| Cell | Runs | Landed | Landing rate | Spend | Cost per landed app |
|---|---|---|---|---|---|

## Verdicts

## What the model did with its freedom in arm B

## Surprises

## Spend ledger

| Run | Cost | Running total |
|---|---|---|
| gate attempts 1–3 | $0 | $0 |
| gate | $0.2203 | $0.2203 |
