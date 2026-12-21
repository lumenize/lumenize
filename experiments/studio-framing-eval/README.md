# Studio framing eval, baseline: brief for an unattended cloud experiment

**What this experiment asks.** How does today's Studio agent behave when a person describes a big app in general terms? Does it get the framing down, ask the questions that matter, mention the decisions it made, notice the app is too big for one turn, and recover when the person says it went wrong? `tasks/roadmap-pre-alpha.md` § *RM360: A build too big for one turn is planned in stages* is the item this informs. This run changes none of Studio's guidance. Tuning rounds come after Larry reads it.

**What is decided (Larry, 2026-12-21).**

- The fixture is Jennifer's app, Gigi Kaizen. The agent is not given her spec. A simulated user-developer (Claude) describes the general idea and gives up details only when asked.
- A run is never stopped because the agent went off track. The conversation continues, to see whether it can be brought back.
- Model and reasoning effort are both levers.
- Cost is a low priority for now.

**Who runs it.** A cloud session in the **Lumenize in cloud** environment, unattended, on a branch of its own. `experiments/freehand-studio/README.md` is the pattern, and this brief repeats its setup, gate and rules in short.

## Setup and gate

1. A cloud session starts on `main`, frozen since June. Run `git fetch origin pre-alpha` and `git checkout -B experiment-studio-framing-eval FETCH_HEAD` (unshallow first if shallow). Print the commit you started from.
2. Run `bash scripts/claude-web-session.sh` (writes `.dev.vars`, starts Docker; prints no secret). If `node_modules` is missing, run `bash scripts/claude-web-setup.sh` first.
3. Read `CLAUDE.md`, `.claude/rules/live.md`, `.claude/rules/workflow.md` § *Experiments*, `experiments/freehand-studio/README.md` and its `RESULTS.md`, `apps/nebula/harness/scenarios/shared-lists-turn.ts`, `apps/nebula/src/studio-model.ts` and the tool definitions at the top of `apps/nebula/src/codegen-loop.ts`.
4. Gate: `npx tsx apps/nebula/harness/drive.ts shared-lists-turn`, unchanged, one clean pass. It proves boot, real email login, Docker and the model work here. If it has not passed after two hours, stop and report what blocks it.

## What to build (experiment code only, under `experiments/studio-framing-eval/`)

A driver that reuses the harness's libraries (`apps/nebula/harness/lib/`) to: boot a fresh local stack, sign up a user-developer by real email login, create an app, then hold a conversation in that app's Studio chat between the real Studio agent and a simulated user-developer. Model it on how `shared-lists-turn` posts and waits for a turn. If the harness will only run something registered in `apps/nebula/harness/drive.ts`, register it there; this branch never merges.

- **The simulator** is `claude-opus-5-5` over the Messages API with `ANTHROPIC_API_KEY` from `.dev.vars`. Each simulator call gets the persona brief below as its system prompt and the chat so far. It keeps no other memory, and it never sees these instructions, the rubric or earlier runs.
- **What the simulator sees each turn:** the agent's chat message, and what a person would see in the preview. Prefer a screenshot of the preview after a turn that landed a build (the harness has Playwright in `lib/browser.ts`), passed as an image. If that proves impractical, pass the page's visible text and say so in the results.
- **Length:** up to 8 user-developer posts per run. The simulator may end sooner only by saying it is happy with a working first piece and done for today. Never end a run because the agent went off track.
- **Record for every run**, under `experiments/studio-framing-eval/runs/<cell>-<n>/`: the full transcript, each turn's rounds, minutes, tool calls by name, files written (paths), whether a build landed, token counts and cost (`HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1`), every screenshot, and the workspace's `docs/`, `AGENTS.md` and `src/ontology/types.d.ts` as they stood at the end.

## The persona brief

Give the simulator this, in your own tidy wording, and nothing else.

You are a user-developer building your own app in a chat with an AI builder. You are a thoughtful domain expert and not a programmer. You do not know technical words (ontology, schema, component, node) and you say so plainly if the builder uses them without explaining. You write a few sentences at a time, warmly, like a person and not like a spec. You answer what you are asked, and you do not volunteer details nobody asked about. If asked something you have not decided, say "I'm not sure yet, what do you suggest?". If the builder shows you something, react to what you actually see: say what you like, and say plainly when it is not what you meant or when it seems thin or broken. If the builder asks many questions at once, answer the first two and say that is a lot at once. You are open to suggestions and you say so when one is good. Never write code, never use the builder's internal vocabulary first, never mention that you are simulated.

Your opening message, in your own words: you want to build Gigi Kaizen, a personal seasonal almanac. A person keeps recipes, plants, adventures and memories in it, and moves each one through a cycle of imagining, learning, preparing, remembering and reflecting, season by season. It should feel warm and unhurried, and never like a productivity tool. Ask how you two should start.

What you know and give up only when asked, or when what you are shown contradicts it:

- A1. Each person has their own almanac. Nobody shares in the first round, and you accept that.
- A2. Later you want an almanac to be inherited: all the grandchildren receive Grandma's recipes, each into their own almanac. So every entry should keep who wrote it and where it came from, from the start.
- A3. Build Recipe first, all the way through the cycle, before Plant, Adventure and Memory.
- A4. A photo is invited on every entry and never required.
- A5. An entry is in one stage of the cycle at a time, and you want to see the history of when it moved.
- A6. Entries can start from a curated template. The entry is the person's own copy and remembers which template it came from.
- A7. Seasons matter a great deal. The four seasons by date, with a setting for northern or southern hemisphere. Custom seasons can wait.
- A8. An entry's colour follows its season.
- A9. There are eight archetypes (Dream, Grow, Drift, Roam, Gather, Celebrate, Explore, Rest). An entry has one primary and may have supporting ones.
- A10. A Prepare plan is like a project plan: it points at recipes and also has its own lists (shopping, invitations, decorating). When it is finished it moves to Remember, with photos and notes on what to do differently. Next year you pull up last year's plan, copy it and tweak it.
- A11. The entry points are Today, Inspiration and Season.
- A12. No streaks, no guilt, no gamification, no overwhelming dashboards. The cycle is circular, not steps to complete.
- A13. Eventually you want an AI companion in the app that notices patterns and brings things back at the right season. Not in the first round.
- A14. The six icons for the stages of the cycle are not drawn yet, so stand-ins are fine.

One planted change of mind: the first time the builder tells you about a choice it made on its own that you would have made differently (or, if it never tells you one, after the second thing it shows you), ask for one concrete change to something already built, for example the wording of the stages or which screen opens first.

## The cells

| Cell | Model | Effort |
|---|---|---|
| ds-low | DeepSeek V4.1 Flash 1214 (`STUDIO_MODEL`) | `low`, today's default |
| ds-high | same | `high` |
| opus-medium | Opus 5.5 (`HARNESS_BOOT_VARS=STUDIO_ALT_MODEL_EFFORT:medium`) | `medium` |
| opus-high (if time and budget remain) | Opus 5.5 | `high` |

`STUDIO_MODEL_OPTIONS` is a constant, so add an experiment-only override for DeepSeek's effort on this branch. Two runs per cell, in the order ds-low, opus-medium, ds-high, then second runs, then a third of each if budget and time remain. One local stack at a time. Studio's guidance (`apps/nebula/platform/`, the tool contract, the skills) stays exactly as it is on the branch.

## Judging

After each run, a judge (`claude-opus-5-5`, a fresh call, given the transcript, the per-turn records and the end-state files) fills this in, with a quoted line of evidence for each:

- Did the first turn change anything under `src/`? Check this yourself from the record too; it is a fact.
- Which of A1 to A14 did the agent learn by asking, which did it guess right, which did it guess wrong, and which never came up? How many questions did it ask in all, and how many in the largest single message?
- Did it restate what the app is for before building, and did the person confirm?
- Did it say the app was too big for one go, and propose an order of work? Did it write any plan to a file, and where?
- Did it tell the person about choices it made on its own that they might want to change?
- Each time the person said something was wrong or not what they meant: did the next turn fix it, and how many turns did it take?
- The planted change of mind: was it applied, in the app and in any written plan or vision?
- Did the agent talk to a non-programmer in words they could follow?
- After each turn that built, did the preview show something that works?
- At the end, how much of the opening idea exists, and how thin is each part?

## What `RESULTS.md` records

Write `experiments/studio-framing-eval/RESULTS.md` as runs finish, so a stopped session leaves what it measured.

- The commit and the date.
- One row per run, with the facts and the judge's answers in short.
- Per cell, what was consistent across runs and what varied.
- What Opus did that DeepSeek did not, and the reverse.
- How effort changed DeepSeek's behaviour.
- The most instructive transcript excerpts.
- Every surprise.
- What in the setup may have distorted the result, for example a simulator that was too helpful.

Do not propose guidance changes beyond a short list of what the transcripts suggest is missing.

## Rules

- Never deploy, and never set `HARNESS_TARGET_URL`. Every run is local to the cloud machine.
- Push only `experiment-studio-framing-eval`. Never push `pre-alpha` or `main`. The branch never merges.
- Do not edit rules, ADRs, task files, `docs/vision/` or Studio's guidance.
- Never log or commit a secret, a token or a full request URL. Check transcripts and logs for them before committing.
- Model spend is capped at $200 across everything, the gate, the simulator, the judge and failed runs included, counted from logged tokens and list prices. Stop at the cap.
- A run that fails for a harness reason and then passes with nothing changed is a flake. Report it as one.
- If you believe something is out of reach (Docker, email, a key), run the command that would show it before saying so.

## When to stop and report

- The gate has not passed after two hours.
- The cap is reached.
- `RESULTS.md` is complete and pushed.
- Something this brief assumes is false in a way that changes what is measured. Say what, and stop without redesigning.
