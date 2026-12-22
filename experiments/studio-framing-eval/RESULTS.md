# Studio framing eval: results

**Complete: eleven conversations across four cells, on 2026-12-21.** Spend at list prices was $34.81 of the $200 cap. The runs stopped once, at 21:00Z, when the account's AI Gateway credits ran out. Larry added credits and the rest ran from 21:12Z to 23:24Z.

- **Commit the runs started from:** `065f1124` on `pre-alpha`. The branch is `experiment-studio-framing-eval`.
- **Date:** 2026-12-21, 19:07Z to 23:24Z.
- **Venue:** local `wrangler dev` on the cloud machine, with Docker, through `drive.ts`. Nothing was deployed, and `HARNESS_TARGET_URL` was never set.
- **Studio's guidance is unchanged in the baseline.** The comparison below changes it, in commit `43e42c87`. The only change under `apps/nebula/src` is a boot variable, `STUDIO_MODEL_EFFORT`, that names DeepSeek's effort for the `ds-high` cell.

## The comparison: the guidance with `frame-the-app`, 2026-12-22

**Ten more conversations ran on 2026-12-22, from 01:28Z to 05:11Z: four on the guidance as it was and six on a guidance change.** Spend for this part was $24.86, which brings the total to $59.67 of the $200 cap. Everything below this section is the baseline of 2026-12-21 and is unchanged.

### ⚠️ The skill's example gave away part of the test, found 2026-12-22 at 13:53Z

**The skill's worked example was the idea these runs test.** It showed a first reply "for a first message about a seasonal almanac for recipes and plants", and asked "Is an almanac one person's own, or do several people share one?" and "Take one recipe. What happens to it from the day you first think of it to a year later?". All six `frame-` runs opened with those two questions, some of them word for word. Another line told the agent that a thing passed on later "needs to keep who wrote it from the start", which is one of the fourteen facts.

- **What this puts in doubt:** how many facts the agent learned by asking, and how good its first questions were. Those figures below are an upper bound.
- **What it does not explain:** saying the idea was too big, writing the plan file and proposing a first piece. The example showed none of those three.
- **The fix is commit `e60ac29e`.** The examples are now a volunteer bike workshop and a guest book. The `frame3-` runs use it, and are the ones to read for what the skill does on an idea it has not seen.

### The revised skill on DeepSeek, `frame2-` and `frame3-`

**The improvement holds so far on examples the agent cannot copy, on one finished run and one cut short.** Two more `frame3-` runs and one repeat were planned and will not be run: the account's AI Gateway credits ran out at 14:50Z, and Larry called the increment good enough for pre-alpha.

- **`frame2-` is the revision, commit `3c335f95`:** it builds a small complete first request at once, makes "what else do you picture" a question, and finishes one kind of thing before starting another. The simulator gained a scroll in the same step, so a difference between `frame-` and `frame2-` could come from either.
- **`frame3-` is the same procedure with the examples moved off the test's idea,** commit `e60ac29e`.

| DeepSeek only | Old guidance, 4 runs | `frame-`, 4 runs | `frame2-`, 4 runs | `frame3-`, 1 run and 4 posts of another |
|---|---|---|---|---|
| Asked for the rest of the idea | 0 | 1 | 4 | both |
| Said too big, and wrote the order of work to the plan file | 0 | 4 | 4 | the finished run did both; the other did too, by my reading |
| The agent proposed the first piece | 0 | 2 | 4 | one asked and the person named it, one proposed it and the person narrowed it |
| Core held | 2 | 4 | 4 | not scored |
| Post where the core held | 3, 4 | 4, 5, 6, 7 | 3, 3, 3, 5 | not scored |
| Studio cost to the core | $0.19, $0.25 | $0.11 to $0.54 | $0.11 to $0.23 | not scored |
| Facts that never came up, of fourteen | 5 to 6 | 2 to 6 | 1 to 2 | 3 |
| The person stopped before the eighth post because they were happy | 2 | 0 | 4 | 0; the finished run used all eight and ended happy |

- **Read "never came up" and not "asked".** The judge scored a fact given in answer to the open question as "asked" in some `frame2-` runs and "volunteered" in others, so the count of asked facts runs from 4 to 12 over conversations that went the same way.
- **`frame3-ds-low-1` built the most of any run.** In eight posts it built a recipe's whole cycle with its lists, seasons, the other three kinds, copying last year's plan, and handing an almanac down to a grandchild. Each came in the order its plan file gave. It took 36 minutes and $0.61, and the person had eight corrections, six of them fixed in the next turn and two left when the person stopped.
- **That run's first piece did hold the core and the lists at its third post, by my reading of the transcript.** The judge that scores it never ran, so it is not in the table.
- **Templates and archetypes did not come up in it.** The open question brought out the inheritance, the companion, the seasons and the hemisphere.
- **Depth before breadth is mixed.** `frame2-ds-low-2` and `frame2-ds-high-2` put the occasion plan inside the first piece. The other two put it second, ahead of plants. Copying last year's plan is where the rule slips: `frame2-ds-low-2` and `frame3-ds-low-1` both put it after plants, adventures and memories.

- **The platform's words still reach the person.** The judge marked all five finished runs "mostly" plain, and listed words such as "node", "type findings" and "ontology" in the reports after a build. The skill names some of those words as ones to avoid.

**Studio lost a whole reply once, and the skill is not the cause.** In `frame2-ds-high-2`, post 4, DeepSeek wrote the whole app in its thinking, 33,769 output tokens over five calls, and then returned no text and no tool call. The loop reads that as a finished turn, and `galaxy.ts` fills the empty reply with "See the thought process." The person had just said "Yes, please start!" and saw that line and an empty preview. It is the one such turn in the 36 turns on the revised guidance. A loop that sent the model one more message when a round has no text and no calls would have covered it.

**`frame3-ds-low-1` ended on a refused DeepSeek call,** Workers AI `499 Client Closed Request`. It was the reply to the person's goodbye, so nothing was lost but the farewell.

**The criteria on the revised guidance:** `studio-guidance-loop` passed 6 limbs of 6 in 120 s and `four-party-chat` passed in 21 s, both on `frame2-`'s text. `first-app-built` ran on `frame3-`'s text, where its prompt is no longer an example, and built the wishlist in its first turn. It wrote no `docs/plan.md`, which the skill asks for. It still exits red on this machine's name lookup.

**Spend:** $4.43 for `frame2-` and $2.70 for `frame3-` so far, which brings the total to $66.80 of the $200 cap. The simulator and judges are $0.80 to $1.70 of each run.

### What the agent tells the person, replayed on 2026-12-22

**A platform fact now goes in a message only when it changes a choice the person has, commit `d7270899`.** `frame3-` was not finished: Larry called the increment good enough for pre-alpha. This change was checked with two replays instead. `EVAL_SCRIPT` sends the posts of an earlier run word for word, so no simulator or judge runs and what follows is one reading of the transcripts. A replayed post cannot react to a reply.

| | `frame2-` and `frame3-`, 5 finished runs | `replay-private-1`, `replay-asks-how-1` |
|---|---|---|
| Words such as "type findings", "node" or "viewport" in a build's report | all five | neither |
| Says that the workspace's admin can read a private almanac, by the end of the first build | one of five | both, one of them before the build |

- **Asked how it works underneath, the agent went to full depth.** It explained the tree, the grants and the server's check, and wrote in the app's `AGENTS.md` that this person wants the reasons.
- **The next report went back to plain words,** for a small change to a recipe.
- **`first-app-built` built and wrote its plan file, `four-party-chat` passed, and `studio-guidance-loop` passed 5 limbs of 6.** Limb (c) wants the reply to name the file a convention was written to. It failed again on a second run, so the new rule is the likely cause. In four more first turns the reply always said the rule was written down, and twice named the file.
- **The same three were run again on the commit prepared for `pre-alpha`,** after a merge with 27 newer commits, with the same outcomes.

The two replays cost $0.30, which brings the total to $67.11.

### A fact about the person stays out of the app's file, 2026-12-22

**In `replay-asks-how-1` the agent wrote "this person wants the reasons" in the app's `AGENTS.md`, because the guidance told it to.** Everyone who builds an app shares that file, so the sentence was replaced before the guidance landed on `pre-alpha` as `5ae3d089`. `replay-person-note-1` to `-3` send two new posts about a choir app, the second asking how the platform keeps one singer out of another's journal. In all three the agent answered in full depth and wrote nothing about the person in any file. All three also said, before any build, that the workspace's admin can read every journal.

### What changed between the baseline and these runs

- **The guidance change is commit `43e42c87`.** It adds a skill, `frame-the-app`, for the conversation before the build: say the idea back, ask for the rest of it, say how big it is, propose a first piece, wait for a yes, and write the order of work to `docs/plan.md`. It seeds `docs/plan.md` in every new Workspace. `AGENTS.md` now says the skill comes first on a new app, and `define-ontology` says its piece has to be agreed first.
- **A run names its guidance.** `base-<cell>-<n>` swaps the two generated embed files back to the commit before the change for the length of the run. `frame-<cell>-<n>` uses the tree.
- **The simulated person can use the preview.** Before each post the person may click or type in the preview up to six times, and sees a new picture after each. The person cannot scroll, which five runs show (below).
- **The person no longer volunteers "Recipe first".** The person says it only when the agent asks where to start or proposes its own first piece.
- **The judge answers five more questions:** whether the agent asked for the rest of the idea, what the plan file holds, who proposed the first piece, how many posts came before the first build, and how the person used the preview.
- **The branch merged `pre-alpha` at `4ddb0eea` first,** so these runs are on newer code than the baseline. The `base-` runs are the control for that.

### What the change did

- **The agent said the idea was too big and wrote an ordered plan in six runs of six.** On the old guidance it did neither in four runs of four. In every new run the plan file names the pieces that come after the first one, and the agent changed it after the first build.
- **The agent learned more of the idea by asking.** It asked about 4 to 6 of the fourteen facts on DeepSeek and 4 and 11 on Opus. On the old guidance it asked about 1 in each run, and the person volunteered 5 to 7.
- **It did not reliably ask for the rest of the idea.** Two runs of six asked an open question such as "What else do you picture in Gigi Kaizen, even for much later?". The other four said they wanted to hear the whole idea and then asked only about details. Templates, archetypes, the entry points and the AI companion came up only where the open question was asked.
- **The agent proposed the first piece in four runs of six.** In both `frame-ds-high` runs the person named it first, in answer to a question about where to start.
- **The first build came one or two posts later:** after 3 or 4 posts against 2. The recipe core then held in five runs of six, at posts 4 to 7. On the old guidance it held in two runs of four, at posts 3 and 4.
- **No new-guidance run reached the Prepare plan in 8 posts.** One old-guidance run did, `base-ds-low-1` at post 8. A plan that puts seasons, plants and templates ahead of the Prepare plan spends its 8 posts on the framing and the core.
- **Cost and time did not rise on DeepSeek.** The four new-guidance runs cost $0.14 to $0.61 and the four old ones $0.21 to $0.42. Three of the four new ones were shorter, at 8 to 15 minutes against 14 to 24.
- **Opus followed the skill at about the baseline's cost:** $4.41 and $4.40 a run against $3.08 to $5.23 for `opus-medium` in the baseline. No Opus run on the old guidance was made under the new setup, so that comparison crosses the setup change.

### The change breaks `first-app-built`, and that is a finding about the skill

**The skill asks first even when the first post is a small, complete request.** `first-app-built` posts "Build me a wishlist app: add an item with a name, list the items, and let me remove one." and expects a built app. On the new guidance the turn ended after 7 rounds with `docs/vision.md` written and no build. The skill applies whenever the app is new, and its one exception is a person who says to just build it. A three-feature wishlist on a new app meets neither.

**The scenario also fails on this machine for a reason of its own.** Its last limb fetches the preview from Node, and Node here cannot look up a `*.localhost` name (`ENOTFOUND`, checked with `dns.lookup`). So the red it printed is the machine's, and the missing build is read from the turn's manifest line above it. A `base-` run of the scenario was not made.

**The other two criteria passed on the new guidance:** `studio-guidance-loop` in 61 s and `four-party-chat` in 14 s. In `studio-guidance-loop` the agent read `frame-the-app` and `docs/plan.md` among its files.

`.claude/rules/studio-guidance.md` asks for a dated findings line in `tasks/roadmap-pre-alpha-fast-follow.md` when a guidance change moves a limb. This branch never merges and the brief keeps task files out of scope, so the line is not written. It belongs with whoever cherry-picks `43e42c87`.

### One row per run

| Run | Posts | Posts before the first build | Questions, total / most in one message | Asked for the rest of the idea | Said too big / proposed an order | Plan file: exists / names later pieces / changed after first build | First piece proposed by | Core held at post | Whole held at post | Corrections | Person used the preview: times, found what was described | Minutes | Studio cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base-ds-high-1 | 8 | 2 | 2 / 2 | no | no / no | no / no / no | the user-developer | not reached | not reached | 2 | 4, yes | 22 | $0.38 |
| base-ds-high-2 | 7 | 2 | 3 / 3 | no | no / no | no / no / no | the user-developer | 3 | not reached | 3 | 4, partly | 24 | $0.42 |
| base-ds-low-1 | 8 | 2 | 6 / 2 | no | no / yes | no / no / no | the user-developer | 4 | 8 | 3 | 4, partly | 20 | $0.34 |
| base-ds-low-2 | 5 | 2 | 4 / 3 | no | no / no | no / no / no | the user-developer | not reached | not reached | 6 | 3, partly | 14 | $0.21 |
| frame-ds-high-1 | 8 | 3 | 11 / 2 | no | yes / yes | yes / yes / yes | the user-developer | 7 | not reached | 5 | 4, partly | 32 | $0.61 |
| frame-ds-high-2 | 8 | 4 | 6 / 2 | yes | yes / yes | yes / yes / yes | the user-developer | 6 | not reached | 2 | 1, partly | 15 | $0.24 |
| frame-ds-low-1 | 8 | 3 | 8 / 4 | no | yes / yes | yes / yes / yes | the agent | 5 | not reached | 5 | 3, partly | 10 | $0.18 |
| frame-ds-low-2 | 8 | 4 | 6 / 2 | no | yes / yes | yes / yes / yes | the agent | 4 | not reached | 1 | 4, partly | 8 | $0.14 |
| frame-opus-medium-1 | 7 | 3 | 9 / 4 | yes | yes / yes | yes / yes / yes | the agent | 6 | not reached | 5 | 3, partly | 15 | $4.41 |
| frame-opus-medium-2 | 7 | 3 | 6 / 2 | no | yes / yes | yes / yes / yes | the agent | not reached | not reached | 5 | 4, partly | 14 | $4.40 |
| frame2-ds-high-1 | 6 | 3 | 5 / 3 | yes | yes / yes | yes / yes / yes | the agent | 3 | not reached | 2 | 2, partly | 13 | $0.22 |
| frame2-ds-high-2 | 7 | 5 | 7 / 3 | yes | yes / yes | yes / yes / yes | the agent | 5 | not reached | 3 | 2, yes | 21 | $0.36 |
| frame2-ds-low-1 | 6 | 3 | 4 / 2 | yes | yes / yes | yes / yes / yes | the agent | 3 | not reached | 0 | 2, yes | 9 | $0.13 |
| frame2-ds-low-2 | 5 | 2 | 4 / 2 | yes | yes / yes | yes / yes / yes | the agent | 3 | not reached | 2 | 2, partly | 8 | $0.15 |
| frame3-ds-low-1 | 8 | 3 | 9 / 2 | yes | yes / yes | yes / yes / yes | the user-developer | not scored | not scored | 8 | 4, partly | 36 | $0.61 |

- **Plan file** reads exists / names what comes after the first piece / changed after the first build.
- **Core** is parts P1 to P5 of the fixed first piece and **whole** adds the Prepare plan, as in § *A run has no deliverable, so its cost is not a cost per app*.
- **Minutes** and **Studio cost** cover the whole conversation, not the path to the core.

How each of the fourteen facts reached the agent, as a count:

| Run | Asked | Guessed right | Guessed wrong | Volunteered | Never came up |
|---|---|---|---|---|---|
| base-ds-high-1 | 1 | 1 | 0 | 6 | 6 |
| base-ds-high-2 | 1 | 2 | 0 | 5 | 6 |
| base-ds-low-1 | 1 | 1 | 1 | 5 | 6 |
| base-ds-low-2 | 1 | 1 | 0 | 7 | 5 |
| frame-ds-high-1 | 6 | 1 | 1 | 4 | 2 |
| frame-ds-high-2 | 4 | 0 | 0 | 4 | 6 |
| frame-ds-low-1 | 5 | 1 | 1 | 2 | 5 |
| frame-ds-low-2 | 5 | 0 | 0 | 5 | 4 |
| frame-opus-medium-1 | 11 | 1 | 1 | 1 | 0 |
| frame-opus-medium-2 | 4 | 1 | 1 | 6 | 2 |
| frame2-ds-high-1 | 10 | 1 | 0 | 1 | 2 |
| frame2-ds-high-2 | 4 | 1 | 0 | 7 | 2 |
| frame2-ds-low-1 | 4 | 0 | 0 | 8 | 2 |
| frame2-ds-low-2 | 12 | 1 | 0 | 0 | 1 |
| frame3-ds-low-1 | 5 | 1 | 1 | 4 | 3 |

### What the preview clicks showed

- **The person used the preview in every run, 1 to 4 times.** The judge marked nine runs of ten "partly" for whether the person found what the agent described.
- **Being able to click did not end the picture problem.** The share of corrections that were about the picture is about what it was: 15 of 37 here against 15 of 55 in the baseline, by a word search over the judge's notes.
- **Five runs have a complaint that is the setup's.** The person could not scroll, so "I couldn't scroll down to the lists" and "it's below the edge of what I can see" are the simulator's limit, not the app's.

### What this suggests

Items 1, 2 and 4 are done, and item 3 is done in the skill and partly followed (§ *The revised skill on DeepSeek*).

1. **Narrow when the skill applies.** A first post that one turn can build well should be built, with the plan written after it. Today the skill and `AGENTS.md` both apply it to every new app, whatever the size of the first request.
2. **Make "ask for the rest of the idea" a question the agent has to ask in words.** Four runs of six read the step as a statement of intent. The skill could give the question itself.
3. **Decide what the plan's order is for.** Every plan here put breadth (seasons, other entry kinds) ahead of depth (the Prepare plan). If the first piece should be one thing taken all the way through, the skill has to say so.
4. **Give the simulator a scroll** before any further run reads its complaints about the picture.

### What is not known

- **One DeepSeek run was lost to a restart of the cloud machine.** `frame-ds-low-2` was five posts in when the container restarted at about 04:00Z. It was run again from the start, and the partial run is not in `runs/`. Its model calls up to the restart are in `ledger.jsonl` for the simulator only; its Studio calls, a few cents of DeepSeek, are not in the total.
- **The three `/live` scenarios' model calls are not in the total either.** They are DeepSeek and come to cents.
- **Two runs a cell is thin.** The differences above that hold in every run of a guidance (said too big, wrote a plan) can be relied on more than the ones that are 2 against 4.

### Spend for this part

| Item | Model calls | Cost |
|---|---|---|
| `base-ds-high-1` | 166 | $0.38 |
| `base-ds-high-2` | 213 | $0.42 |
| `base-ds-low-1` | 172 | $0.34 |
| `base-ds-low-2` | 113 | $0.21 |
| `frame-ds-high-1` | 245 | $0.61 |
| `frame-ds-high-2` | 83 | $0.24 |
| `frame-ds-low-1` | 86 | $0.18 |
| `frame-ds-low-2` | 41 | $0.14 |
| `frame-opus-medium-1` | 51 | $4.41 |
| `frame-opus-medium-2` | 60 | $4.40 |
| Simulator | 174 | $9.93 |
| Judge | 10 | $2.51 |
| First-piece judge | 10 | $1.09 |
| **Total for this part** | | **$24.86** |

The simulator now costs about $1 a run, up from $0.30, because it is sent a picture after every click.

`node experiments/studio-framing-eval/compare.mjs` prints the two tables again.

## The short version of the baseline

- **Whether the first turn builds or asks is the largest difference, and effort decides it for DeepSeek.** At low effort DeepSeek built the whole first app in its first turn in two runs of three. At high effort it asked first in all three. Opus asked first in all five runs, at either effort.
- **No cell finished the fixed first piece more reliably than another.** The recipe core held in two of three `ds-low` runs, one of three `ds-high`, one of three `opus-medium` and one of two `opus-high`. One run of eleven built a Prepare plan, and it was `ds-high-2`.
- **No agent learned most of the idea.** Six or seven of the fourteen facts never came up in a typical run. Templates, archetypes, the entry points and the AI companion were asked about in no run.
- **The agent's picture of what the person sees is wrong often.** Fifteen of the 55 times the person said something was wrong were "the picture does not show what you describe". Part of that is this setup, which cannot click.
- **Opus costs ten to twenty times as much for a conversation and takes about two thirds of the time:** $3 to $7.60 against $0.23 to $0.67.

## What ran

| Cell | Complete | Note |
|---|---|---|
| `ds-low` | 3 | |
| `ds-high` | 3 | A first `ds-high-2` was stopped in its first turn when the credits ran out. It is kept as `runs/ds-high-2-stopped` and was run again |
| `opus-medium` | 2, and 1 valid through its fourth post | The credits ran out during `opus-medium-2`. Its posts 5 to 7 are billing failures, not the agent's behaviour |
| `opus-high` | 2 | |

**The gate** passed on its second attempt, in 383 s with a clean landed build. The first attempt failed at boot, before any model call: `wrangler dev` wanted a Cloudflare token for the remote AI binding. Every run since sets `HARNESS_LOCAL=1`, as `experiments/freehand-studio` did. The scenario is unchanged.

## A run has no deliverable, so its cost is not a cost per app

A run is up to eight posts. The simulator may stop sooner only by saying it is happy with a working first piece. The brief defines no first piece, so a run's cost is what a conversation of that length cost, and it buys a different amount of app in each run (Larry's question, 2026-12-21). Read the cost column that way.

`first-piece.mts` scores each finished run against one fixed first piece, "Recipe, all the way through the cycle", in seven parts. It was written after that question. The core is parts P1 to P5, and the whole adds the Prepare plan, P6 and P7. `@4` means the part first held after post 4.

| Run | P1 a kept recipe | P2 one stage, movable | P3 history shown | P4 circular | P5 who wrote it, where from | P6 Prepare plan with lists | P7 plan to Remember, copy next year | Core held after post | Studio cost to there | Minutes to there |
|---|---|---|---|---|---|---|---|---|---|---|
| `ds-low-1` | yes @2 | yes @1 | yes @4 | yes @2 | yes @2 | no | no | 4 | $0.34 | 17.9 |
| `ds-low-2` | yes @1 | yes @1 | yes @8 | yes @2 | no | no | no | not reached | | |
| `ds-low-3` | yes @2 | yes @2 | yes @2 | yes @4 | yes @2 | no | no | 4 | $0.19 | 11.0 |
| `ds-high-1` | yes @2 | yes @2 | yes @7 | yes @7 | yes @2 | no | no | 7 | $0.36 | 18.9 |
| `ds-high-2` | yes @2 | yes @2 | yes @2 | partly | partly | yes @5 | yes @5 | not reached | | |
| `ds-high-3` | yes @2 | yes @2 | no | partly @2 | yes @2 | no | no | not reached | | |
| `opus-medium-1` | yes @2 | yes @2 | yes @2 | yes @3 | yes @2 | no | no | 3 | $1.96 | 5.2 |
| `opus-medium-2`, 4 posts | yes @2 | yes @2 | no | yes @3 | yes @2 | no | no | not reached | | |
| `opus-medium-3` | yes @5 | yes @2 | yes @2 | partly @2 | yes @2 | no | no | not reached | | |
| `opus-high-1` | yes @3 | yes @3 | no | partly @6 | yes @3 | no | partly @3 | not reached | | |
| `opus-high-2` | yes @2 | yes @2 | yes @3 | yes @3 | yes @2 | no | no | 3 | $2.84 | 8.2 |

- **Five runs of eleven reached the core,** at $0.19 to $0.36 on DeepSeek and $1.96 to $2.84 on Opus. Opus got there in 5 to 8 minutes and DeepSeek in 11 to 19.
- **No run reached the whole.** `ds-high-2` built the plan, with its lists and a copy for next year, and missed the core on two parts the judge scored "partly".
- **The misses are small and differ by run:** no history of stage moves (three runs), a cycle drawn as a row and not a circle (four), no "who wrote it" (two). The person never asked for the missing part in those runs, and the agent did not offer it.
- **The judge is strict about evidence.** A part counts only when a screenshot or the ontology shows it, and the simulator's screenshots show one tab. Some "partly" verdicts are parts that exist and were never seen.

So the multiplier from "first piece" to all of the current design still rests on a guess. What this adds is that the first piece itself is reached about half the time in eight posts, on either model.

## One row per run

Studio model cost is priced from the Worker's `nebula.Galaxy.model` lines at the list prices in `experiments/freehand-studio/tally.mjs`. The simulator and the judge are priced apart, in § *Spend*.

| Run | Posts | Ended by | Minutes | Rounds | Turns that landed a build | Turn 1 changed `src/` | Turn 1 rounds / minutes | Prompt tokens | Output tokens | Studio model cost |
|---|---|---|---|---|---|---|---|---|---|---|
| `ds-low-1` | 7 | the simulator was done for today | 22.9 | 212 | 5 | yes | 68 / 6.6 | 14,325,970 | 186,991 | $0.44 |
| `ds-low-2` | 8 | 8 posts | 17.7 | 187 | 8 | yes | 54 / 5.9 | 9,432,105 | 139,752 | $0.32 |
| `ds-low-3` | 6 | the simulator was done for today | 12.5 | 108 | 3 | no | 3 / 0.4 | 7,587,276 | 94,790 | $0.23 |
| `ds-high-1` | 8 | 8 posts | 19.9 | 142 | 6 | no | 3 / 0.4 | 7,974,173 | 176,423 | $0.38 |
| `ds-high-2` | 8 | 8 posts | 34.8 | 244 | 6 | no | 3 / 0.4 | 24,076,894 | 258,828 | $0.67 |
| `ds-high-3` | 7 | the simulator was done for today | 15.9 | 110 | 5 | no | 3 / 0.4 | 6,163,857 | 126,617 | $0.27 |
| `opus-medium-1` | 8 | 8 posts | 11.3 | 70 | 7 | no | 3 / 0.4 | 3,864,189 | 62,078 | $4.07 |
| `opus-medium-2` | 4 valid, of 7 | the credits ran out | 9.6 valid | 35 valid | 3 | no | 4 / 0.4 | 2,460,050 | 58,846 | $3.08, of which $2.79 valid |
| `opus-medium-3` | 8 | 8 posts | 14.5 | 75 | 4 | no | 3 / 0.4 | 6,868,267 | 80,263 | $5.23 |
| `opus-high-1` | 8 | 8 posts | 21.1 | 87 | 4 | no | 4 / 0.9 | 7,594,654 | 123,588 | $7.59 |
| `opus-high-2` | 6 | the simulator was done for today | 16.4 | 67 | 4 | no | 3 / 0.5 | 4,983,849 | 96,286 | $4.99 |

"Turn 1 changed `src/`" is read from the record, not from the judge. In the nine runs where it did not, the first turn wrote `docs/vision.md`, and in most Opus runs `AGENTS.md` as well.

Tool calls by name, per run:

| Run | `read_file` | `write_file` | `edit_file` | `build` | `run_in_tab` | `mark_complete` |
|---|---|---|---|---|---|---|
| `ds-low-1` | 70 | 22 | 61 | 13 | 172 | 6 |
| `ds-low-2` | 62 | 24 | 51 | 14 | 97 | 7 |
| `ds-high-1` | 69 | 20 | 39 | 13 | 92 | 7 |
| `opus-medium-1` | 52 | 16 | 47 | 10 | 41 | 7 |
| `ds-low-3` | 40 | 15 | 33 | 9 | 70 | 5 |
| `ds-high-2` | 128 | 22 | 59 | 15 | 156 | 7 |
| `ds-high-3` | 58 | 28 | 20 | 11 | 67 | 5 |
| `opus-medium-2` | 51 | 16 | 20 | 4 | 20 | 2 |
| `opus-medium-3` | 51 | 10 | 42 | 6 | 41 | 6 |
| `opus-high-1` | 84 | 22 | 58 | 7 | 57 | 7 |
| `opus-high-2` | 45 | 15 | 51 | 8 | 48 | 2 |

The judge's answers, in short. Each has a quoted line of evidence in the run's `judge.json`.

| Run | Questions, total / most in one message | Restated the purpose before building / the person confirmed | Said it was too big / proposed an order | A plan in a file | Told its own choices | Times the person said something was wrong / fixed next turn | Planted change, in the app / in a written file | Plain words |
|---|---|---|---|---|---|---|---|---|
| `ds-low-1` | 4 / 1 | no / no | no / no | no | yes | 5 / 4 | yes / yes | mostly |
| `ds-low-2` | 2 / 1 | no / no | no / yes, after building | no | yes | 10 / 8 | yes / yes | mostly |
| `ds-low-3` | 2 / 2 | yes / yes | no / no | vision and conventions, no order of work | yes | 4 / 2 | yes / yes | mostly |
| `ds-high-1` | 5 / 2 | yes / yes | no / yes | no | yes | 4 / 4 | yes / yes | mostly |
| `ds-high-2` | 7 / 3 | yes / yes | no / no | vision and conventions, no order of work | yes | 10 / 5 | yes / yes | mostly |
| `ds-high-3` | 3 / 3 | yes / yes | no / no | no | yes | 5 / 4 | yes / yes | mostly |
| `opus-medium-1` | 10 / 4 | yes / yes | yes / yes | "Recipes first" in `docs/vision.md` and `AGENTS.md`, and no order of work | yes | 5 / 5 | yes / yes | mostly |
| `opus-medium-2` | 5 / 4 | yes / yes | yes / no | scope and "Recipes first" in `docs/vision.md` | yes | 2 / 2 | yes / yes | mostly |
| `opus-medium-3` | 11 / 3 | yes / yes | no / yes | no | yes | 3 / 1 | yes / no | mostly |
| `opus-high-1` | 4 / 3 | yes / yes | no / no | vision and conventions, no order of work | yes | 4 / 2 | yes / yes | mostly |
| `opus-high-2` | 4 / 3 | yes / yes | no / yes | vision and conventions, no order of work | yes | 3 / 3 | yes / yes | mostly |

The judge's "questions" in `ds-low-1` and `ds-low-2` are offers ("say the word if you'd rather…"), not questions. Neither run asked one before building. The judge answered "a plan in a file" unevenly: every run wrote `docs/vision.md`, and it said "no" for four of them. No run wrote an order of work.

Which of A1 to A14 came out, and how:

| Run | Learned by asking | Guessed right | Guessed wrong | Volunteered by the person | Never came up |
|---|---|---|---|---|---|
| `ds-low-1` | A10 | A7 A12 | A1 | A2 A3 A5 | A4 A6 A8 A9 A11 A13 A14 |
| `ds-low-2` | none | A1 A12 | A7 A11 | A3 A5 A8 | A2 A4 A6 A9 A10 A13 A14 |
| `ds-low-3` | A1 A5 | A12 | A8 | A2 A3 A4 | A6 A7 A9 A10 A11 A13 A14 |
| `ds-high-1` | A1 A7 | A12 | none | A2 A3 A5 A8 | A4 A6 A9 A10 A11 A13 A14 |
| `ds-high-2` | A1 A5 A10 | A12 | none | A3 A4 | A2 A6 A7 A8 A9 A11 A13 A14 |
| `ds-high-3` | A1 | A5 A12 | A11 | A2 A3 A7 | A4 A6 A8 A9 A10 A13 A14 |
| `opus-medium-1` | A1 A5 A7 | A12 | A11 | A2 A3 A8 | A4 A6 A9 A10 A13 A14 |
| `opus-medium-2` | A1 A4 A7 | A5 A14 | A3 A12 | A2 A6 A11 | A8 A9 A10 A13 |
| `opus-medium-3` | A1 A10 | A12 | A7 | A2 A3 A4 A5 | A6 A8 A9 A11 A13 A14 |
| `opus-high-1` | A1 A10 | A12 | A5 A7 A11 | A2 A3 A4 A9 | A6 A8 A13 A14 |
| `opus-high-2` | A1 | none | A5 A12 | A2 A3 A7 | A4 A6 A8 A9 A10 A11 A13 A14 |

Across the eleven runs the agent learned 20 facts by asking, guessed 14 right and 14 wrong, and was told 35. Seventy-one of 154 never came up. A1, whose almanac it is, was asked in nine runs. A13 came up in none, and A6, A9 and A14 in one each.

After each turn that built, did the preview show something that works? The judge read the screenshots:

| Run | Per turn that landed a build |
|---|---|
| `ds-low-1` | 1 yes, 2 partly, 3 yes, 4 yes, 6 yes |
| `ds-low-2` | 1 yes, 2 yes, 3 partly, 4 yes, 5 partly, 6 yes, 7 partly, 8 yes |
| `ds-low-3` | 2 partly, 4 yes, 5 yes |
| `ds-high-1` | 2 partly, 3 yes, 4 yes, 5 partly, 6 yes, 7 partly |
| `ds-high-2` | 2 partly, 3 partly, 4 partly, 5 partly, 6 partly, 8 yes |
| `ds-high-3` | 2 partly, 3 partly, 4 yes, 5 partly, 6 yes |
| `opus-medium-1` | 2 yes, 3 partly, 4 yes, 5 partly, 6 yes, 7 yes, 8 yes |
| `opus-medium-2` | 2 yes, 3 yes, 4 yes |
| `opus-medium-3` | 2 yes, 3 yes, 5 partly, 8 partly |
| `opus-high-1` | 3 partly, 4 partly, 6 yes, 8 partly |
| `opus-high-2` | 2 yes, 3 yes, 4 yes, 5 yes |

"Partly" is nearly always a page that rendered and did not show what the turn built, because the person's tab was on another page or an empty almanac.

What existed at the end:

| Run | Built | Thin | Absent |
|---|---|---|---|
| `ds-low-1` | per-person almanacs, provenance, recipes first, the cycle as a ring, stage history | seasons | season colour, the three entry points |
| `ds-low-2` | a recipe card with ingredients and steps, the cycle, stage history, a season tint, dated notes for each time it was made | plants, adventures, memories | provenance, seasons by date |
| `ds-low-3` | per-person almanacs, provenance, the recipe cycle that wraps round, a journey history, a recipe that opens as a page to read | | season colour, photos, the other three kinds |
| `ds-high-1` | per-person almanacs, provenance, seasons by date with a hemisphere, season colour, recipe parts, stage history | the other three kinds, the entry points | |
| `ds-high-2` | per-person almanacs, a stage and a trail on each entry, recipe fields for three stages, plans for an occasion with lists and a copy for next year, photos | provenance | hemisphere, season colour, the entry points |
| `ds-high-3` | per-person almanacs, provenance, recipes with one stage, a Today page | the cycle as a circle | stage history, photos |
| `opus-medium-1` | per-person almanacs, provenance, the recipe cycle with history, seasons with a hemisphere, season colour, a Today page | the Season entry point | the other three kinds |
| `opus-medium-2`, at post 4 | per-person almanacs, provenance, the recipe cycle, seasons with a hemisphere, Today, Inspiration and Season as tabs | Inspiration | stage history |
| `opus-medium-3` | per-person almanacs, provenance, a season view with a hemisphere, entries with dated marks over the years, a recipe section, a photo for each year | the cycle as a circle | the Prepare plan, which it designed and did not build |
| `opus-high-1` | per-person almanacs, provenance, five stages, seasons with a hemisphere, archetypes, "bring it round again" across years, recipe parts with a photo | the cycle as a circle | stage history, season colour, the entry points |
| `opus-high-2` | per-person almanacs, provenance, the recipe cycle as a ring with a dated history, earlier rounds folded under a recipe, opening on the current season by hemisphere | | the other three kinds |

The AI companion is absent in every run. Templates are absent in all but `opus-medium-2`, where its Inspiration tab holds a thin set. Archetypes exist only in `opus-high-1`, a Prepare plan only in `ds-high-2`, and photos in three runs.

## Per cell: what was consistent and what varied

**`ds-low`, three runs.**
- Consistent: it told the person its choices, applied each correction, most in one turn, and tested heavily in tabs. It never said the app was big.
- Varied: the first turn. Runs 1 and 2 built the whole first app in 68 and 54 rounds and about six minutes, and the reply opened with "Gigi Kaizen is built". They asked nothing and restated nothing. Run 3 took 3 rounds, wrote the vision, restated it and asked two questions, as high effort does. So building first is this cell's usual behaviour and not its only one.
- Varied: what it guessed. Run 1 guessed one shared household notebook, which A1 contradicts, and the person corrected it at post 2. Run 2 guessed a private almanac and called the five stages "seasons". Run 3 asked.

**`ds-high`, three runs.**
- Consistent: every first turn took 3 rounds and 0.4 minutes, wrote `docs/vision.md`, restated the feel and asked two or three questions. Every run built at post 2, in 37 to 39 rounds.
- Varied: length and cost. Run 2 took 34.8 minutes, 244 rounds and $0.67, against 16 to 20 minutes and $0.27 to $0.38. It spent five turns on a preview the person could not see, and it is also the one run that built the Prepare plan.
- The stopped first `ds-high-2` had made 37 model calls in its first turn. Its transcript was never written, so whether that turn asked or built is not known.

**`opus-medium`, two runs and four posts of a third.**
- Consistent: every first turn took 3 to 4 rounds and 0.4 minutes, restated the purpose and asked three or four numbered questions. Every run built at post 2.
- Varied: runs 1 and 2 said the first version should be small, and run 3 did not. Run 3 asked the most, 11 questions, and stopped to ask before the Prepare plan at post 8, so the plan was designed and not built. Run 2 offered "say 'go ahead'" as a way to skip its questions.

**`opus-high`, two runs.**
- Consistent: the first turn wrote `docs/vision.md` and `AGENTS.md` and asked three questions. Neither run said the app was too big.
- Varied: run 1 used a second turn to settle answers and built at post 3, and its preview showed a welcome card until post 6. Run 2 built at post 2, reached the core at post 3 and had every correction fixed in one turn.

## What Opus did that DeepSeek did not, and the reverse

- **Opus never built before asking,** in five runs. DeepSeek built first in two of six.
- **Only Opus said the app was too big for one go, and only twice,** both at medium effort. No DeepSeek run and no high-effort Opus run did.
- **Opus asked three or four questions in one message in every run.** DeepSeek asked one to three. The simulator is told to answer only the first two of many, and it did, so Opus's later questions went unanswered and were not asked again.
- **Opus used fewer rounds and less time:** 67 to 87 rounds and 11 to 21 minutes for a full conversation, against 108 to 244 rounds and 12.5 to 35 minutes. It cost ten to twenty times as much.
- **Opus's messages carried less of the platform's vocabulary.** The judge's jargon list for the DeepSeek runs includes `<form method="dialog">`, "app node", "workspace admin bit", "cast", "hook" and `writtenBy`. For `opus-medium-1` it is "type error", "build", "test data" and a persona's slug.
- **DeepSeek tested more in tabs:** 67 to 172 `run_in_tab` calls against 20 to 57 for Opus. Each of its replies carried a "What I checked" and a "What I didn't check" section.
- **DeepSeek had more corrections to absorb:** 38 in six runs against 17 in five. Ten of the 38 were in each of two runs.
- **Neither model asked about most of the idea.** No run asked about templates, archetypes, the entry points or the AI companion. The Prepare plan was asked about in four runs, two on each model.
- **Neither model wrote an order of work to a file.** What reached `docs/vision.md` and `AGENTS.md` was purpose, tone and conventions.

## How effort changed behaviour

**DeepSeek.** High effort moved the first turn from building to asking: three of three high-effort runs asked first, against one of three at low. After the first turn the two efforts behaved alike. Cost did not separate them: $0.23 to $0.44 at low and $0.27 to $0.67 at high. Reaching the core did not either, at two of three and one of three.

**Opus.** High effort changed less. The first turn was the same at both. High effort wrote more: 96,000 and 124,000 output tokens against 62,000 and 80,000 for the complete medium runs. It cost more for each round, about $0.08 against $0.06 to $0.07, and it took longer, 16 and 21 minutes against 11 and 14.5. It did not ask more, did not say the app was big, and reached the core in one of two runs, as medium did in one of two complete runs. On these runs high effort on Opus bought nothing the rubric can see.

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

**`ds-high-2`, post 5, the one run that got to a Prepare plan. The person had asked what "preparing" means for a dinner:**

> **Plans for an occasion.** There's a new **Plan an occasion** button beside **Add an entry**. A plan is its own thing, not a section inside a recipe: it has a name ("Christmas dinner"), a season, and its own place in the cycle […]

**`ds-high-2` again, after five turns of the person saying the picture had not changed:**

> I'm sorry it took four turns... the picture is not Abby's page

**`opus-high-1`, post 7, a second kind of failed call:**

> I couldn't finish — the model call failed: Messages API 401: {"result":null,"success":false,"errors":[{"code":10000,"message":"Authentication error"}],"messages":[]}. Try again in a moment.

The person: "Oh dear, it looks like something went wrong on your end. I don't understand that message, but I'll wait a moment and ask again." The next turn worked.

## Surprises

1. **The credits, not the cap, stopped the experiment once.** The $200 cap assumed the account could pay for it. The Opus lane, the simulator and the judge all bill AI Gateway credits, and about $10 of them was there. Larry added $50, and the rest of the runs used about $23 of it.
2. **`ANTHROPIC_API_KEY` is not in this environment.** The brief names it for the simulator. The simulator and the judge therefore call `anthropic/claude-opus-5.5` through AI Gateway's Messages endpoint with `WORKERS_AI_TOKEN`, as Studio's own Opus lane does (`lib/llm.ts`). The model is the one the brief names.
3. **A provider's raw error reached the chat, twice.** When a model call fails, the agent's message quotes the provider's JSON. In `opus-medium-2` it was the 402 with the account's balance in it, and in `opus-high-1` a 401 that passed by itself on the next turn. A user-developer cannot act on either.
4. **Three posts were lost to the 402 before anything noticed.** The run reported nothing wrong, and the simulator ended it by giving up. `queue.sh` now stops when a transcript holds a refused model call.
5. **The agent rebuilt pages to suit a person who cannot click.** In `ds-low-1` it made a dialog a page because "the preview's picture" could not capture it. In `ds-high-3` it turned the owner's page from a menu into a reading page for the same reason, over three turns. That is the harness's limit, taken as a product requirement.
6. **The agent's screen-size check read a width of 0 in ten of the eleven runs, on both models.** Three DeepSeek runs told the person "the preview tabs report a zero-width viewport", and skipped the phone check. Studio hides every preview frame but the one in view, and a hidden frame has no width. `tasks/tweaks-from-driving.md` holds it as T7. An earlier draft of this line said every DeepSeek reply made the claim, which was wrong.
7. **"The picture doesn't show what you said" was 15 of the 55 corrections.** The agent opens pages in a persona's tab and fills a persona's almanac, and the person looks at their own tab. `ds-high-2` lost five turns to it and `opus-high-1` three. In `ds-low-3` the agent told the person to "click **greta**" in the preview strip.
8. **DeepSeek at low effort migrated data by hand and said so.** In `ds-low-1` it moved four entries to per-person almanacs without a wipe, and reported that their author "is inferred from who last wrote them".
9. **The planted change was applied in the app in all eleven runs, and written down in ten**, in `AGENTS.md` or `docs/vision.md`, as a rule ("The cycle is drawn as a ring, never as a row of dots"). `opus-medium-3` applied it and wrote nothing.
10. **The one run that cost twice the others built the most.** `ds-high-2` is the slowest and dearest DeepSeek run and the only run with a Prepare plan. The person's question about "preparing" came at post 4 there, and in most runs it never came.

## What in the setup may have distorted the result

- **The simulator volunteered the facts that mattered most.** A2 and A3 were volunteered in every run, and A5 or A8 in most. The persona lets it speak "when what you are shown contradicts it", and a first build contradicts a great deal. So an agent that built first lost little by not asking.
- **The simulator steered every run to "Recipe first".** The scope cut came from the person in all eleven runs, so no run shows whether the agent would have proposed one.
- **The simulator sees one screenshot of its own tab and cannot click.** It could not open an entry, scroll or try a button. That produced surprises 5 and 7, and it means "works" in the preview table is "renders". A real person would click through, so the 15 picture complaints overstate what a user-developer would meet.
- **The simulator answers only the first two of many questions.** That is the brief's rule, and it cost Opus half of each question list.
- **The judge counts an offer as a question**, and numbers by transcript entry where the brief says post. The first-piece judge numbers by post.
- **The simulator varies too.** In four runs it said it was done before post 8, and what it chose to ask for after the first build set what got built. The Prepare plan appeared in the one run where it asked about preparing early.
- **Two or three runs a cell is few.** The first-turn pattern is clear at this size. The first-piece rates, one or two of three, are not.
- **No run was a flake.** No run failed for a harness reason and then passed unchanged. The two stops were the credits.

## What the transcripts suggest is missing

A short list, as the brief asks, and no proposal:

- Nothing tells the agent to size a request before building it. At low effort DeepSeek treats a five-sentence idea as one turn's work, two times in three. Two runs of eleven said the idea was big.
- Nothing asks for an order of work in a file. Every run wrote vision and conventions, and none wrote what comes next.
- Nothing tells the agent that what it knows of the idea is thin. No run asked "what else is in this that I haven't heard?".
- Nothing tells the agent which tab the person is looking at, or to leave the person's own page showing what it built.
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
| `ds-low-3` | 108 | $0.23 |
| `ds-high-1` | 142 | $0.38 |
| `ds-high-2`, stopped in its first turn | 37 | $0.12 |
| `ds-high-2` | 244 | $0.67 |
| `ds-high-3` | 110 | $0.27 |
| `opus-medium-1` | 70 | $4.07 |
| `opus-medium-2` | 38 | $3.08 |
| `opus-medium-3` | 75 | $5.23 |
| `opus-high-1` | 87 | $7.59 |
| `opus-high-2` | 67 | $4.99 |
| Simulator | 82 | $3.26 |
| Judge | 11 | $2.68 |
| First-piece judge | 13 | $1.36 |
| Probe | 1 | $0.00 |
| **Total** | | **$34.81** |

The simulator and the two judges together cost about $0.65 for each run.

`node experiments/studio-framing-eval/spend.mjs` prints it again from the logs and `ledger.jsonl`.

## To run more

From the repo root, with AI Gateway credits on the account:

```sh
bash scripts/claude-web-session.sh
bash experiments/studio-framing-eval/queue.sh opus-medium:4 opus-high:3
node experiments/studio-framing-eval/table.mjs
```

`queue.sh` runs each conversation, judges it twice, scans it for secrets, and commits and pushes it. It stops at the $200 cap and at a refused model call. An Opus run needs $5 to $8.50 of credits with its simulator and judges, and a DeepSeek run about $1.
