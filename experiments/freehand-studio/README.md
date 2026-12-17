# Freehand-shaped Studio loop: brief for an unattended cloud experiment

**What this experiment asks.** Does Studio's loop build apps better or more cheaply when the model gets one code tool, a short prompt and a meter, instead of a tool per operation? And does that make Opus 5.5 or an OpenAI model affordable enough to replace DeepSeek V4.1 Flash as Studio's default? `tasks/roadmap-agent-generalization.md` § *RM30* holds the background: what the Freehand paper measured, what it means for code mode, and the open questions. Read that section first.

**Who runs it.** A cloud session, unattended, on a branch of its own. Larry reads the result. He is not to be asked anything except at the stops named in § *When to come back*.

## Hypotheses

- **H1.** On Opus 5.5, the Freehand-shaped loop cuts the cost of a landed app by at least 40%, and lands at least as often as today's loop. The paper saw 45% on frontier models against their vendors' harnesses. About 80% of an Opus build turn's cost was cache writes of what the model read (2026-12-07), which is what a script keeps out of context.
- **H2.** On the OpenAI model, the Freehand-shaped loop costs no more than 3× DeepSeek in today's loop per landed app.
- **H3.** On DeepSeek V4.1 Flash, the Freehand-shaped loop lands less often than today's loop. The paper saw DeepSeek score 5.1 points lower in Freehand than in DeepSeek's own harness. Our harness is not DeepSeek's, so this may not hold.

A result that refutes a hypothesis is as useful as one that confirms it. Report it the same way.

## The arms

| Arm | Tools the model sees | Prompt and guidance | Meter |
|---|---|---|---|
| **A: today** | `read_file`, `write_file`, `edit_file`, `build`, `invite`, `run_in_tab`, `take_up`, `mark_complete`, unchanged | `TOOL_CONTRACT` and the guidance tree, unchanged | none |
| **B: Freehand-shaped** | `run(code, timeout_s?)`, plus `take_up` and `mark_complete` unchanged | A loop contract of about 200 words that says only how the loop works. The guidance stays, as files the model reads through the handle when it wants them, not pushed every round | one line after each round |
| **B1: one tool only** (if budget remains) | as B | as A | none |

**What `run` does in arm B.**

- The model writes the body of an async function in plain JavaScript, as `run_in_tab` takes today. The script runs in a facet on the Galaxy, loaded through `packages/ts-runtime-parser-validator/src/facet-helper.ts`'s pattern with `globalOutbound: null`.
- The Galaxy hands the script a handle with the loop's tool entries: `readSource`, `writeSource`, `buildForTurn`, `invite` and `runInTab`, as `LOOP_TOOL_ENTRIES` in `apps/nebula/src/galaxy.ts` lists them. Each call on the handle runs under the claims of the post the turn took up, exactly as the loop's tools run today. Identity never comes from the script.
- The handle also offers a grep over the workspace, so the model can find a line without reading a whole file into context. Keep it small: a path glob and a pattern, returning matching lines with their paths and line numbers.
- The facet's own SQLite is scratch space for the turn. The script may keep intermediate results there between calls. Delete the facet when the turn ends, and record in `RESULTS.md` whether its SQLite went with it (RM30 § *Not checked*).
- `timeout_s` is the model's choice. The Galaxy awaits the script up to that, and never past `GENERATION_DEADLINE_MS`. This holds a wait in memory, which ADR-003 forbids in shipped code. RM30 already says shipping code mode needs an amendment to ADR-003, and this experiment does not settle that.
- The model learns the handle from a `.d.ts` it can read in the workspace, beside the platform types the Galaxy already writes before each build.

**What the meter says.** After each round, one line appended to the round's tool results: round number, context tokens, cumulative input tokens with the cached share, cache-write tokens, output tokens, cost in dollars, and minutes elapsed. It reports state and says nothing about what to do. Compute cost from the list prices recorded in `RESULTS.md`.

**What arm B's loop contract does not contain.** No workflow, no order of steps, no instruction to build after writing, and no instruction to read a skill before a tool. Today's `run_in_tab` description tells the model to read `define-the-cast/SKILL.md` before its first run in a turn. That instruction is the kind arm B removes. It keeps what the model cannot know: what Lumenize is, where the guidance files are, and how a turn ends.

## The models

| Model | How it is called today | What the session does |
|---|---|---|
| DeepSeek V4.1 Flash 1214 | `STUDIO_MODEL` in `apps/nebula/src/studio-model.ts`, over the Workers AI REST transport with `reasoning_effort: 'high'` | nothing new |
| Opus 5.5 | `STUDIO_ALT_MODEL`, reached when the boot sets `STUDIO_ALT_MODEL_EFFORT` (`HARNESS_BOOT_VARS=STUDIO_ALT_MODEL_EFFORT:medium`). `apps/nebula/src/messages-api.ts` maps the loop's shapes to the Messages API | use `medium` |
| The newest OpenAI model | not wired | Only when the environment has `OPENAI_API_KEY`. The first run may not have it, and that is expected: skip every OpenAI cell, leave H2 untested, and say so in `RESULTS.md`. When the key is there, find the newest OpenAI model and its prices on the day, and record both. Wire it as a third lane beside the Opus one, calling `api.openai.com` with `OPENAI_API_KEY`. The loop already speaks the chat-completions shape, so this should be small |

## The scenarios

- **`shared-lists-turn`** is the primary measure. One post asks the real model for an app whose lists a user shares with others. It asserts only that the turn answers in time, and reports findings (a) to (h), including whether the last build was clean and landed. It needs Docker.
- **`cast-from-a-tab`** is the secondary measure. It reports what the model's `run_in_tab` code did from the asker's and a persona's tabs. It needs Docker.

Token counts appear in the Worker's log only with `HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1`. Set both on every run.

**Samples.** Four runs of `shared-lists-turn` per arm and model, for arms A and B. Two runs of `cast-from-a-tab` per cell. Run B1 on Opus only, and only if the budget allows. Four runs cannot detect a difference of a few points of quality: the paper says its own 63-task sets could not reliably. What four runs can show is cost, rounds, minutes and whether the build lands.

## Setup, and the gate before any arm runs

1. **Check out `pre-alpha`.** A cloud session clones `main`, which was frozen on 2026-06-29. Run `git fetch origin pre-alpha` and `git checkout -B experiment-freehand-studio FETCH_HEAD`, unshallowing first if the clone is shallow. Print the commit you started from.
2. **Run the setup yourself.** `bash scripts/claude-web-setup.sh` installs, writes `.dev.vars` through `scripts/ci-write-dev-vars.mjs`, and starts Docker when `WORKERS_AI_TOKEN` is set. An environment's setup field runs before its variables are set, so the field cannot do this.
3. **Add the keys `ci-write-dev-vars.mjs` does not write.** Append `ANTHROPIC_API_KEY`, and `OPENAI_API_KEY` when the environment has it, to `.dev.vars`, then rerun `bash scripts/setup-symlinks.sh` if the symlinks need refreshing. Never print a value (`critical.md`).
4. **Pass the gate: run `npx tsx apps/nebula/harness/drive.ts shared-lists-turn` unchanged, on DeepSeek, and get one clean pass.** This proves that boot, real email login, Docker and the model all work in the cloud. If the gate has not passed after two hours of trying, stop and report what blocks it.

## Rules for the session

- **The branch never merges.** `workflow.md` allows an isolated branch only for an experiment whose code never comes back. The arm-B loop is a spike. If the results hold, RM30 is built properly through `/write-task`.
- **Push only the experiment branch.** Push it so Larry can read `RESULTS.md`. Never push to `pre-alpha` or `main`.
- **Never deploy, and never set `HARNESS_TARGET_URL`.** A deployed run would share `test-nebula` and the Let's Encrypt limit of 50 certificates a week on `lumenize-test.dev` with Larry's own deployed passes. Every run in this experiment is local to the cloud machine.
- **Model spend is capped at $100.** Count it from the logged tokens and list prices, across every run, the gate and failed runs included. Stop at the cap.
- **A run that fails and then passes with nothing changed is a flake.** Report it as one (`live.md`). Never let the pass cancel the failure.
- **Do not edit standing guidance.** The rules, ADRs, task files and `docs/vision/` stay as they are on the branch. Arm B's loop contract and the handle's `.d.ts` are experiment code.

## What `RESULTS.md` records

Write `experiments/freehand-studio/RESULTS.md` on the branch, as runs finish, so a stopped session leaves what it measured.

- **The commit and the date**, and the list prices used for each model.
- **One row per run:** scenario, arm, model, whether the build landed, findings (a) to (h), rounds, minutes, input tokens, cached tokens, cache-write tokens, output tokens and cost. For arm B also: the number of `run` calls, how many threw, and the longest `timeout_s` the model chose.
- **Per cell:** landing rate and cost per landed app.
- **A verdict on H1, H2 and H3**, each with the numbers it rests on.
- **What the model did with its freedom in arm B.** Did it grep instead of reading whole files? Did it use the facet's SQLite? How long did it choose to wait on a build? Quote a short script that shows each.
- **Every surprise**, and anything that turned out not to work the way RM30 assumes. Include whether deleting a facet removes its SQLite.

## When to come back to Larry

- The setup gate has not passed after two hours.
- The $100 cap is reached.
- `RESULTS.md` is complete.
- Something the brief assumes is false in a way that changes what the experiment measures. Say what, and stop rather than redesign.

## What the environment needs (Larry)

- **Variables:** `RESEND_API_KEY`, `TEST_TOKEN`, `WORKERS_AI_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ANTHROPIC_API_KEY`, all copied from `.dev.vars` with their quotes removed. `OPENAI_API_KEY` comes later, for the OpenAI cells. The first four are what `scripts/claude-web-setup.sh` documents for its hosted lane.
- **No setup script in the environment's field.** The session runs it, as step 2 says.
