# Studio's defaults on Vapor: high effort beside low effort with the lean lines

Run on 2026-12-20, on the branch `experiment-vapor-effort`, cut from `pre-alpha` at `870b89cc`. The branch never merges.

**The question.** RM373 changed Studio's defaults to `reasoning_effort: 'low'` and five "Working efficiently" lines in the tool contract. Its evidence, `experiments/freehand-studio/RESULTS.md`, predates RM54, which made generated apps pure Vapor. Do the new defaults still win on Vapor?

**The answer.** Yes. On Vapor the new defaults cost under half as much and take under half as long, and both conditions landed every app in this comparison.

## The runs

Eight local runs of `shared-lists-turn` with `HARNESS_LOCAL=1`, taken in turn, the old defaults first. A boot that sets `STUDIO_BASELINE` sends `high` effort and the contract without the five lines. The two headings in the scaffold's `AGENTS.md` stay in both conditions, since the scaffold is compiled in.

An app landed when its last build had no findings, the preview refreshed, the turn did not stop at `max-depth`, and nothing under `src/` was written after the last build. Platform cost is $0 in both conditions.

| | Old defaults | New defaults |
|---|---|---|
| Model+platform per app landed | $0.1940 | $0.0911 |
| Range | $0.1655 to $0.2125 | $0.0855 to $0.1061 |
| Minutes, mean | 12.7 | 4.9 |
| Apps landed | 4/4 | 4/4 |
| Rounds, mean | 54 | 27 |
| Runs with a failed `run_in_tab` call | 2/4 | 1/4 |

| Run | Model+platform | Minutes | App landed | Rounds | Builds |
|---|---|---|---|---|---|
| VB-1 | $0.1655 | 11.0 | yes | 45 | 2 |
| VB-2 | $0.2050 | 14.2 | yes | 43 | 4 |
| VB-3 | $0.1929 | 12.3 | yes | 55 | 5 |
| VB-4 | $0.2125 | 13.3 | yes | 73 | 5 |
| VN-1 | $0.0855 | 4.1 | yes | 28 | 2 |
| VN-2 | $0.1061 | 5.8 | yes | 30 | 2 |
| VN-3 | $0.0868 | 4.5 | yes | 23 | 3 |
| VN-4 | $0.0858 | 5.1 | yes | 25 | 2 |

Every run stopped at `complete`. `sourceCheck` ran on every build and refused nothing. The scenario reported a pass on all eight.

## With the four earlier runs

Four runs at the new defaults ran on `pre-alpha` earlier the same day (V-1 to V-4). Three landed, and V-2 wrote under `src/` after its last build and stopped at `loop-detected`. Taken with those, the new defaults landed 7 of 8 on Vapor, at $0.1150 per app landed and 5.6 minutes a run. The old defaults have four runs on Vapor, so nothing here says how often they fail.

## What the scenario's limb (e) says

Limb (e) failed on all four new-defaults runs and passed on all four old-defaults runs. Each new-defaults run edited `AGENTS.md` after its last build, and (e) counts any write. That edit does not change the app, so these runs landed. The limb reads as a failure of the new defaults when it is not one.

## Spend

These eight runs cost $1.1401 at list prices. The experiment's model spend stands near $76.7 against the $100 cap.
