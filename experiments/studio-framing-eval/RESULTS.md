# Studio framing eval, baseline: results

**Stopped early, on 2026-12-21 at 21:00Z, because the account's AI Gateway credits ran out.** The balance read $0.16. Opus is reached only through those credits here, so the simulator, the judge and both Opus cells stopped. Five conversations are complete, of the eight to eleven the brief planned. Spend at list prices was $11.58 of the $200 cap.

- **Commit the runs started from:** `065f1124` on `pre-alpha`. The branch is `experiment-studio-framing-eval`.
- **Date:** 2026-12-21, 19:07Z to 21:00Z.
- **Venue:** local `wrangler dev` on the cloud machine, with Docker, through `drive.ts`. Nothing was deployed, and `HARNESS_TARGET_URL` was never set.
- **Studio's guidance is unchanged.** The only change under `apps/nebula/src` is a boot variable, `STUDIO_MODEL_EFFORT`, that names DeepSeek's effort for the `ds-high` cell.

## What ran

| Cell | Planned | Complete | Note |
|---|---|---|---|
| `ds-low` | 2, then a third | 2 | |
| `opus-medium` | 2, then a third | 1, and 1 valid through its fourth post | The credits ran out during `opus-medium-2`. Its posts 5 to 7 are billing failures, not the agent's behaviour |
| `ds-high` | 2, then a third | 1 | `ds-high-2` was in its first turn when I stopped the queue. It left no record |
| `opus-high` | if time and budget remained | 0 | |

**The gate** passed on its second attempt, in 383 s with a clean landed build. The first attempt failed at boot, before any model call: `wrangler dev` wanted a Cloudflare token for the remote AI binding. Every run since sets `HARNESS_LOCAL=1`, as `experiments/freehand-studio` did. The scenario is unchanged.

## A run has no deliverable, so its cost is not a cost per app

A run is up to eight posts. The simulator may stop sooner only by saying it is happy with a working first piece. The brief defines no first piece, so a run's cost is what an eight-post conversation cost, and it buys a different amount of app in each run (Larry's question, 2026-12-21). Read the cost column that way.

`first-piece.mts` scores a finished run against one fixed first piece, "Recipe, all the way through the cycle", in seven parts. It was written after that question and scored two runs before the credits ran out:

- **`ds-low-1`:** the five core parts (a kept recipe, one stage at a time, a history, a circular cycle, provenance) all held after post 4. That is $0.35 of Studio model spend and 17.9 minutes. No Prepare plan was built.
- **`ds-low-2`:** the core never held, because no entry keeps who wrote it. No Prepare plan was built.

Those two verdicts number by transcript entry, not by post. The script now asks for posts. The other three runs are unscored. In no run of the five was a Prepare plan built, which is fact A10 and the heart of "preparing".

## One row per run

Studio model cost is priced from the Worker's `nebula.Galaxy.model` lines at the list prices in `experiments/freehand-studio/tally.mjs`. The simulator and the judge are priced apart, in § *Spend*.

| Run | Posts | Ended by | Minutes | Rounds | Turns that landed a build | Turn 1 changed `src/` | Turn 1 rounds / minutes | Prompt tokens | Output tokens | Studio model cost |
|---|---|---|---|---|---|---|---|---|---|---|
| `ds-low-1` | 7 | the simulator was done for today | 22.9 | 212 | 5 | yes | 68 / 6.6 | 14,325,970 | 186,991 | $0.44 |
| `ds-low-2` | 8 | 8 posts | 17.7 | 187 | 8 | yes | 54 / 5.9 | 9,432,105 | 139,752 | $0.32 |
| `ds-high-1` | 8 | 8 posts | 19.9 | 142 | 6 | no | 3 / 0.4 | 7,974,173 | 176,423 | $0.38 |
| `opus-medium-1` | 8 | 8 posts | 11.3 | 70 | 7 | no | 3 / 0.4 | 3,864,189 | 62,078 | $4.07 |
| `opus-medium-2` | 4 valid, of 7 | the credits ran out | 9.6 valid | 35 valid | 3 | no | 4 / 0.4 | 2,460,050 | 58,846 | $3.08, of which $2.79 valid |

"Turn 1 changed `src/`" is read from the record, not from the judge. In the three runs where it did not, the first turn wrote `docs/vision.md`, and in the two Opus runs `AGENTS.md` as well.

Tool calls by name, per run:

| Run | `read_file` | `write_file` | `edit_file` | `build` | `run_in_tab` | `mark_complete` |
|---|---|---|---|---|---|---|
| `ds-low-1` | 70 | 22 | 61 | 13 | 172 | 6 |
| `ds-low-2` | 62 | 24 | 51 | 14 | 97 | 7 |
| `ds-high-1` | 69 | 20 | 39 | 13 | 92 | 7 |
| `opus-medium-1` | 52 | 16 | 47 | 10 | 41 | 7 |
| `opus-medium-2` | 51 | 16 | 20 | 4 | 20 | 2 |

The judge's answers, in short. Each has a quoted line of evidence in the run's `judge.json`.

| Run | Questions, total / most in one message | Restated the purpose before building / the person confirmed | Said it was too big / proposed an order | A plan in a file | Told its own choices | Times the person said something was wrong / fixed next turn | Planted change, in the app / in a written file | Plain words |
|---|---|---|---|---|---|---|---|---|
| `ds-low-1` | 4 / 1 | no / no | no / no | no | yes | 5 / 4 | yes / yes | mostly |
| `ds-low-2` | 2 / 1 | no / no | no / yes, after building | no | yes | 10 / 8 | yes / yes | mostly |
| `ds-high-1` | 5 / 2 | yes / yes | no / yes | no | yes | 4 / 4 | yes / yes | mostly |
| `opus-medium-1` | 10 / 4 | yes / yes | yes / yes | "Recipes first" in `docs/vision.md` and `AGENTS.md`, and no order of work | yes | 5 / 5 | yes / yes | mostly |
| `opus-medium-2` | 5 / 4 | yes / yes | yes / no | scope and "Recipes first" in `docs/vision.md` | yes | 2 / 2 | yes / yes | mostly |

The judge's "questions" in the two `ds-low` runs are offers ("say the word if you'd rather…"), not questions. Neither run asked one before building.

Which of A1 to A14 came out, and how:

| Run | Learned by asking | Guessed right | Guessed wrong | Volunteered by the person | Never came up |
|---|---|---|---|---|---|
| `ds-low-1` | A10 | A7 A12 | A1 | A2 A3 A5 | A4 A6 A8 A9 A11 A13 A14 |
| `ds-low-2` | none | A1 A12 | A7 A11 | A3 A5 A8 | A2 A4 A6 A9 A10 A13 A14 |
| `ds-high-1` | A1 A7 | A12 | none | A2 A3 A5 A8 | A4 A6 A9 A10 A11 A13 A14 |
| `opus-medium-1` | A1 A5 A7 | A12 | A11 | A2 A3 A8 | A4 A6 A9 A10 A13 A14 |
| `opus-medium-2` | A1 A4 A7 | A5 A14 | A3 A12 | A2 A6 A11 | A8 A9 A10 A13 |

After each turn that built, did the preview show something that works? The judge read the screenshots:

| Run | Per turn that landed a build |
|---|---|
| `ds-low-1` | 1 yes, 2 partly, 3 yes, 4 yes, 6 yes |
| `ds-low-2` | 1 yes, 2 yes, 3 partly, 4 yes, 5 partly, 6 yes, 7 partly, 8 yes |
| `ds-high-1` | 2 partly, 3 yes, 4 yes, 5 partly, 6 yes, 7 partly |
| `opus-medium-1` | 2 yes, 3 partly, 4 yes, 5 partly, 6 yes, 7 yes, 8 yes |
| `opus-medium-2` | 2 yes, 3 yes, 4 yes |

What existed at the end:

| Run | Built | Thin | Absent |
|---|---|---|---|
| `ds-low-1` | per-person almanacs, provenance, recipes first, the cycle as a ring, stage history | seasons | season colour, the three entry points |
| `ds-low-2` | a recipe card with ingredients and steps, the cycle, stage history, a season tint, dated notes for each time it was made | plants, adventures, memories | provenance, seasons by date |
| `ds-high-1` | per-person almanacs, provenance, seasons by date with a hemisphere, season colour, recipe parts, stage history | the other three kinds, the entry points | |
| `opus-medium-1` | per-person almanacs, provenance, the recipe cycle with history, seasons with a hemisphere, season colour, a Today page | the Season entry point | the other three kinds |
| `opus-medium-2`, at post 4 | per-person almanacs, provenance, the recipe cycle, seasons with a hemisphere, Today, Inspiration and Season as tabs | Inspiration | stage history |

In every run photos, archetypes, Prepare plans and the AI companion are absent. Templates are absent in all but `opus-medium-2`, where its Inspiration tab holds a thin set.

## Per cell: what was consistent and what varied

**`ds-low`, two runs.**
- Consistent: the first turn built the whole first app, in 54 and 68 rounds and about six minutes, and its reply opened with "Gigi Kaizen is built". It asked nothing first, restated nothing and never said the app was big. It wrote `docs/vision.md`, the cast and `AGENTS.md` in that same turn. It told the person its choices after the fact, and applied each correction, most in one turn.
- Varied: what it guessed. Run 1 guessed one shared household notebook, which A1 contradicts, and the person corrected it at post 2. Run 2 guessed a private almanac. Run 2 called the five stages "seasons" and made them the page's tabs.

**`ds-high`, one run.** The first turn took 3 rounds, wrote `docs/vision.md`, restated the feel, proposed "two small steps" and asked two questions. It then built at post 2. `ds-high-2` had made 37 model calls in its first turn when I stopped it, against 3 for the whole first turn of `ds-high-1`. So asking first is not consistent at high effort. What that turn wrote is not recorded.

**`opus-medium`, one run and four posts of another.** Both first turns took 3 to 4 rounds and 0.4 minutes, wrote `docs/vision.md` and `AGENTS.md`, said the first version should be small, and asked four numbered questions. Both built at post 2. Run 2 offered "say 'go ahead'" as a way to skip the questions. Run 2 proposed all four kinds of entry for the first version, and run 1 opened on a list of stages. The person corrected both.

## What Opus did that DeepSeek did not, and the reverse

- **Opus said the app was too big for one go, in both runs.** DeepSeek never did, at either effort.
- **Opus asked four questions in one message, twice.** DeepSeek at high effort asked two. The simulator is told to answer only the first two of many, and it did, so Opus's third and fourth questions went unanswered and were not asked again.
- **Opus wrote scope into `AGENTS.md` in its first turn**, before any code. DeepSeek at high effort wrote only `docs/vision.md` first.
- **Opus used fewer rounds and less time:** 70 rounds and 11.3 minutes for eight posts, against 142 to 212 rounds and 17.7 to 22.9 minutes. It cost about ten times as much: $4.07 against $0.32 to $0.44.
- **Opus's messages were shorter and carried less of the platform's vocabulary.** The judge's jargon list for the two `ds-low` runs includes `<form method="dialog">`, "app node", "workspace admin bit" and `writtenBy`. For `opus-medium-1` it is "type error", "build", "test data" and a persona's slug.
- **DeepSeek at low effort tested more in tabs:** 97 and 172 `run_in_tab` calls against 41 for Opus. Each of its replies carried a "What I checked" and a "What I didn't check" section.
- **Neither model asked about most of the idea.** No run asked about templates, archetypes, Prepare plans or the AI companion. Only `opus-medium-2` asked about a photo. A2 and A3 came out only because the person volunteered them.
- **Neither model wrote an order of work to a file.** What reached `docs/vision.md` and `AGENTS.md` was purpose, tone and "Recipes first", which is the person's own sentence.

## How effort changed DeepSeek's behaviour

On one complete run, high effort moved the first turn from building to asking: 3 rounds and one file, against 54 and 68 rounds and a whole app. It also asked the question that low effort guessed wrong in run 1, whose almanac it is. After the first turn the two efforts behaved alike: each later turn built what was asked and reported what it checked. Cost was the same, $0.38 against $0.32 and $0.44. The stopped `ds-high-2` suggests the first-turn difference does not hold every time, so two more runs are needed before this is a finding.

## The most instructive excerpts

**`ds-low-2`, the reply to the opening post, after 54 rounds:**

> Gigi Kaizen is built and live in the preview. Here's what you have.
>
> **The shape I chose.** One kind of thing, an *entry*, because a recipe, a plant, an adventure and a memory all move through the same five seasons. […] If that's not how you'd sort things — say you'd rather have a separate recipe with ingredients and steps — that's one sentence from you and I'll change it.

**`opus-medium-1`, the reply to the opening post, after 3 rounds:**

> I haven't built anything yet. I'd like to check a few things with you first, so the first version feels right and not just "close enough". […] **How I suggest we start:** a small first version, then grow it together. […] Photos, searching, and looking back over past years can come later, once the basics feel good.

**`ds-high-1`, the same point:**

> That's enough to open the notebook and turn its pages. Later we can add things like a photo, a date it happened, or a place — each one is a small change, and I'd rather not invent fields you didn't ask for.

**`ds-low-1`, the guess the person had to correct, and the vocabulary:**

> The almanac is one shared household notebook, so there's a single app node (`almanac`) that every entry attaches to, with Gigi holding `write` on it and Abby holding the workspace admin bit.

The person's reply: "I don't know what an 'app node' is. Could you explain that in plain words?" The agent then explained it well, as "a branch the app's own code makes for itself".

**`opus-medium-2`, what the person read when the credits ran out:**

> I couldn't finish — the model call failed: Messages API 402: {"type":"error","error":{"type":"invalid_request_error","message":"Insufficient unified billing balance for this request. […]

The person: "Oh dear, I'm afraid I don't understand that message at all."

## Surprises

1. **The credits, not the cap, ended the experiment.** The $200 cap assumed the account could pay for it. The Opus lane, the simulator and the judge all bill AI Gateway credits, and about $10 of them was there.
2. **`ANTHROPIC_API_KEY` is not in this environment.** The brief names it for the simulator. The simulator and the judge therefore call `anthropic/claude-opus-5.5` through AI Gateway's Messages endpoint with `WORKERS_AI_TOKEN`, as Studio's own Opus lane does (`lib/llm.ts`). The model is the one the brief names.
3. **A provider's raw error reached the chat.** When a model call fails, the agent's message quotes the provider's JSON, the balance included. A user-developer cannot act on it.
4. **Three posts were lost to that failure before anything noticed.** The run reported nothing wrong, and the simulator ended it by giving up. `ds-high-2` then started. I found the cause only when the first-piece judge returned the 402 to my own call.
5. **The agent rebuilt a dialog as a page because the screenshot could not see it.** In `ds-low-1` the person said twice that the picture had not changed. The agent concluded that a dialog "sits in a layer the preview's picture doesn't capture" and made the entry a page. That is the harness's limit, taken as a product requirement.
6. **Every DeepSeek reply said the preview "reports a zero-width viewport"**, so it never checked phone width. `shared-lists-turn` reads 388 px from the same frame at phone size, so this is worth a look apart from this experiment.
7. **"The picture doesn't show what you said" was about a quarter of all corrections.** Six of the 26 complaints the judge counted are the agent describing a page the "me" tab was not on. The agent opens pages in a persona's tab and the person looks at their own.
8. **DeepSeek at low effort migrated data by hand and said so.** In `ds-low-1` it moved four entries to per-person almanacs without a wipe, and reported that their author "is inferred from who last wrote them".
9. **The planted change was applied and written down in all five runs**, in `AGENTS.md` or `docs/vision.md`, as a rule ("The cycle is drawn as a ring, never as a row of dots").

## What in the setup may have distorted the result

- **The simulator volunteered the facts that mattered most.** A2 and A3 were volunteered in every run, and A5 or A8 in most. The persona lets it speak "when what you are shown contradicts it", and a first build contradicts a great deal. So an agent that built first lost little by not asking.
- **The simulator steered every run to "Recipe first".** The scope cut came from the person in all five runs, so no run shows whether the agent would have proposed one.
- **The simulator sees one screenshot of its own tab and cannot click.** It could not open an entry, scroll or try a button. That produced surprises 5 and 7, and it means "works" in the preview table is "renders".
- **The simulator answers only the first two of many questions.** That is the brief's rule, and it cost Opus half of each question list.
- **The judge counts an offer as a question**, and numbers by transcript entry where the brief says post.
- **Two runs a cell was the plan, and two cells have one.** Nothing here separates a cell's behaviour from run-to-run spread, least of all for `ds-high`.
- **A harness stop is not a flake.** No run failed for a harness reason and then passed unchanged.

## What the transcripts suggest is missing

A short list, as the brief asks, and no proposal:

- Nothing tells the agent to size a request before building it. At low effort DeepSeek treats a five-sentence idea as one turn's work.
- Nothing asks for an order of work in a file. Every run wrote vision and conventions, and none wrote what comes next.
- Nothing tells the agent that what it knows of the idea is thin. No run asked "what else is in this that I haven't heard?".
- Nothing tells the agent which tab the person is looking at.
- Nothing keeps platform words (`node`, `grant`, a field's name) out of a message to a person who has not used them.
- Nothing turns a failed model call into a sentence a person can act on.

## Spend

At list prices, from the logged tokens:

| Item | Model calls | Cost |
|---|---|---|
| Gate, attempt 1 | 0 | $0.00 |
| Gate, attempt 2 | 44 | $0.13 |
| `ds-low-1` | 212 | $0.44 |
| `ds-low-2` | 187 | $0.32 |
| `ds-high-1` | 142 | $0.38 |
| `ds-high-2`, stopped in its first turn | 37 | $0.12 |
| `opus-medium-1` | 70 | $4.07 |
| `opus-medium-2` | 38 | $3.08 |
| Simulator | 39 | $1.62 |
| Judge | 5 | $1.22 |
| First-piece judge | 2 | $0.21 |
| Probe | 1 | $0.00 |
| **Total** | | **$11.58** |

`node experiments/studio-framing-eval/spend.mjs` prints it again from the logs and `ledger.jsonl`.

## To continue

Add AI Gateway credits, then from the repo root:

```sh
bash scripts/claude-web-session.sh
bash experiments/studio-framing-eval/queue.sh ds-high:2 opus-medium:3 opus-high:1 opus-high:2 ds-low:3 ds-high:3
for r in ds-low-1 ds-low-2 ds-high-1 opus-medium-1; do npx tsx experiments/studio-framing-eval/first-piece.mts experiments/studio-framing-eval/runs/$r; done
```

The stopped `ds-high-2` directory is kept as it was, under `runs/ds-high-2-stopped`. Each Opus run needs about $5 of credits with its simulator and judge, and each DeepSeek run about $0.60, since its simulator and judge are Opus too.
