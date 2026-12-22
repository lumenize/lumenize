# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Tone is warm and unhurried, like a well-loved notebook on the kitchen table: no pressure, no ticking boxes, no streaks, counters or completion tallies.
- Every entry moves through the five-stage cycle (imagining, learning, preparing, remembering, reflecting) and is browsed by season; never treat a stage as a checkbox to finish.
- An entry is only ever in one stage at a time, and the history of when it moved is kept. The cycle is a circle, not a staircase: nothing is ever "finished".
- Every entry remembers who wrote it and where it came from — an almanac may be handed down later (Grandma's recipes into each grandchild's own almanac).

## Lessons

- The new-recipe form's save bar is `sticky bottom-0` so "Write it down" is always in view; the form invites a photo too, and the photo is only uploaded when the recipe is saved (nothing left behind if they walk away).

- An entry's `season` is the season the thing belongs to (plums are late summer), never the season it happens to be now. The almanac's `hemisphere` setting only turns the calendar's season for the line that says what season it is where the person lives.
- The four seasons go by the calendar and each entry's colour follows its season: the season colours are `--color-spring/summer/autumn/winter` in `src/style.css`'s `@theme`, used through `SEASON_BG` in `src/almanac.ts`. Never hard-code a season colour in a component.
- Each person's almanac is one `Almanac` resource keyed by `client.claims.sub`, holding `entries: Recipe[]` (ids). It is created on first arrival, under a node of its own beneath `ALMANACS_NODE_ID`.
- The open recipe rides the URL as `?recipe=<id>`, so a shared link lands on it and Back closes it.
