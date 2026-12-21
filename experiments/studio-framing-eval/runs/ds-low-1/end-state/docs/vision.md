# Vision

What this app is for, who uses it, and how it should feel. The master of the app's declarations: `personas.md` holds the cast and `permissions.md` the sharing decisions, and this file links to them where the story needs them.

## Purpose

**Gigi Kaizen** is a personal seasonal almanac. Someone keeps their recipes, plants, adventures and memories in it, and lets each one move gently through a cycle: imagining it, learning about it, preparing for it, remembering it, and reflecting on it — season after season. After reflecting, a thing comes round to imagining again, next season.

**Recipes come first.** The almanac is being taken all the way round the cycle with recipes before the other three notebooks get much attention, so Plants, Adventures and Memories are *tucked away* for now (`ACTIVE_KINDS` in `src/almanac.ts`). Tucked away is not deleted: anything already written in them is kept, the page says how many things are tucked away, and they come back when those notebooks are let out again.

**Each person has their own almanac.** Nobody shares one yet, but the shape is ready for handing things on: every entry remembers who wrote it and where it came from, so a grandmother's recipe can be written into a grandchild's almanac later without losing whose it was. See `permissions.md`.

## People

- `gigi` — Gigi Keeper. Keeps her own almanac: writes entries and moves them along the cycle.
- `abby` — Abby Admin. Administers the workspace, sees every almanac, and has one of her own.

The full procedure for rebuilding them is in `personas.md`.

## Tone and values

**Warm and unhurried.** It should feel like a well-loved notebook on the kitchen table, never like a productivity tool.

- **Never nag.** No streaks, no due dates, no counters that scold, no overdue badges, no "0 of 5 done". An empty stage is simply not shown.
- **No completion.** Nothing is ever "finished" — the cycle closes and begins again. The button is "Move along", never "Complete" or "Done".
- **Gentle words.** "Write something down", "Put it away" (not "Delete"), "Where it stands" (not "Status").
- **Paper, not dashboards.** Warm cream paper, soft brown ink, a serif display face; a garden's colours rather than a UI palette's.
- **Quiet emptiness.** An empty almanac is "a blank page", an invitation, not a failure.
