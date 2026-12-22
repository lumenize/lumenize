# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Never a productivity tool: no to-do lists, reminders, streaks, overdue states, completion counts, or badges for finishing. The five parts of the cycle (imagining, learning, preparing, remembering, reflecting) are resting places, not stages to complete.
- Warm, unhurried tone in every label and empty state — a well-loved notebook on the kitchen table, not an app that nags.
- The year's turning (the season) is the clock, not the day or the hour.
- The five parts of the cycle are shown as a ring (`src/components/StageCircle.vue`), never a straight row of steps — reflecting leads back round to imagining.

## Lessons

- "Who wrote it down" fills in with the person's own name on its own (`store.lmz.profiles[client.claims.profileId].value.name`), in the new-recipe form and as the placeholder on the open recipe, and a recipe is never saved with it blank. It stays editable — a recipe copied out of Aunt Rose's book is written down by whoever copies it. "Where did it come from" may stay blank.

- A preview tab keeps its own URL, so a shelf or open recipe left in it stays open across reloads and rebuilds — a persona tab that "remembers" Everything is holding `?season=all`, not a bug. Clear it by navigating the tab to the bare app URL.
- The line at the top says "so the almanac opens on that shelf" only while the shelf open IS the current season; on Everything or another season it just says which season it is.

- Each person's almanac is a node of their own under the app's `almanacs` node (`ALMANACS_NODE_ID`), granted `admin` to that one person; their `Almanac` record and every `Recipe` hang under it. A person with no node (the app's owner, who holds no grant) gets one made by `ensureAlmanac()` in `src/lib/almanac.ts` the first time they open the app.
- The season's colour is a theme token (`--color-spring`/`summer`/`autumn`/`winter` in `src/style.css`), reached through `seasonTint`/`seasonDot`/`seasonText` in `src/lib/season.ts` — never a raw palette class.
- The cycle's trail is `Recipe.trail`, an array of `{ stage, at }` appended on every move; `Recipe.stage` is always the last entry. Nothing in the UI counts or completes anything.
- The shelf the almanac opens on is the season the person is living in now: no `season` in the URL means that shelf, `season=all` means Everything, `season=<season>` means that one. So the season you are in greets you, and flipping hemisphere flips the shelf with it.
