# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Recipes first: take `kind: 'recipe'` all the way round the cycle (its own fields, its own feel in every stage) before touching plant, adventure or memory. Passing an almanac down waits until recipes feel finished.

- Never nag: no counts, no badges, no "overdue", no streaks, no reminders. The app says less than it could. (From the vision: a notebook, not a productivity tool.)
- The five stages are a cycle, not a ladder: moving an entry back a stage is always allowed and never remarked on. They are drawn as a ring (`StageRing.vue`, positions from `stageRingPosition`), never as a straight row.
- One resource type, `Entry`, with a `kind` — split a kind out only when it needs fields the others do not.
- Each person's almanac node id is derived from their `sub` (`almanacNodeId` in `src/almanac.ts`), so a page finds its own person's node with no lookup, and a workspace admin (who holds no grant) still has an almanac of their own.

## Lessons

- A `Plan` is a thing of its own beside `Entry` — an occasion that points at recipes (`recipes?: Entry[]`, ids) and carries its own `lists`. It moves round the same ring and is shown on the same shelf (the shelf merges `Entry` and `Plan` into one sorted list). A recipe never grows a "this is part of…" line: that felt too small for Thanksgiving.
- Copying a plan for next year is a `create` of a new `Plan` with `cameFromPlan` naming the old one, the stage back at `imagining`, the year +1, and the recipes and lists carried across — the old plan is never touched. The copy's page shows "Grown from <title>, <season> <year>" as a link to the source.
- The URL carries `?plan=<id>` beside `?entry=<id>`, `?new=1` and `?newplan=1`; opening one closes the other, so only one modal is ever mounted.

- A stage move is written in one transaction that sets `stage` AND appends to `stageHistory` — never a bare `entry.stage = s`, which would leave the history silent about the move.
- Each season's colour is a class set in `SEASON_THEME` (`src/almanac.ts`) drawn from the theme's own colours, so cards, badges and the detail page all follow the season and restyling the theme restyles everything.
- Photos are an optional `photos?: _File[]` on `Entry`, uploaded with `client.resources.files.upload(file, { nodeId: entry.meta.nodeId })` and shown with `FileImage`; the first one is the card's cover.
- `momentLabel(iso)` in `src/almanac.ts` returns null for anything that is not a date — templates fall back rather than throw.
- A modal box must stay opaque: never put a season `card` tint (`bg-primary/10`) on a `modal-box`, or the shelf shows through and the words overlap. The season reaches the open page through `SEASON_THEME[s].panel` (`bg-base-100` plus a coloured border).
- A button in the middle of `StageRing` overlaps its neighbours at compact size — keep the centre empty or put the control below the ring.
- A recipe's own fields live on `Entry`, optional, and are only ever rendered for `kind === 'recipe'` (`RecipeFields.vue`, mounted by `EntryDetail` under that test). A plant must never see empty ingredient boxes.
- A recipe's method is ONE long-form field, never a list of steps — a list starts to read as a checklist. `serves` and `takes` are strings, not numbers, so "a crowd" and "an hour and a half" fit.
- Each stage offers a recipe a different invitation (`RECIPE_INVITATION` in `src/almanac.ts`), never an instruction. The fields are the same wherever the page sits; only what the page offers changes.
- `StageRing`'s compact size (15rem) is the floor: at 13rem Preparing and Remembering touch, at 12rem they overlap. The open page wraps the compact ring in a `max-w-[15rem]` holder rather than shrinking it further.
