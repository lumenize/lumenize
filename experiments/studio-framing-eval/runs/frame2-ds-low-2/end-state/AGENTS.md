# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- No streaks, no guilt, no badges, no counts of what is unfinished, no busy dashboards. The cycle goes round and round; nothing is ever "overdue" or "complete".
- An entry's season is chosen by the person and follows the time of year the entry *belongs to*, never the date it was written. The day it was written down is kept beside it as `writtenOn`.
- Every entry remembers who wrote it and where it came from (`authorName`, `source`), from the very first day, so an almanac can one day be inherited.
- An entry's colour follows its season (`seasonTint` / `seasonDot` / `seasonText` in `src/almanac.ts`), never a raw palette colour.
- A photo is always welcome on an entry, never required.
- The learning stage holds both: a prose note, and saved versions kept side by side to compare.

## Lessons

- The occasion plan shows in Preparing *and* Remembering (`OccasionPlan` in `RecipeDetail.vue`), never only in Preparing.
- The photo box lives at the top of the entry, above the stages, so a photo is welcome at any point in the cycle.
- A pick-one-or-more picker (the "other dishes" list) shows the chosen state on the button itself — `btn-secondary` plus a ✓ — and never repeats the choices as badges underneath; two lists of the same names read as a bug.

- A form that prefills from `store.lmz.profiles[client.claims.profileId]` must `watch` the profile and fill only while the field is empty: the profile may not have arrived when the form mounts, and a one-time read at setup gets nothing.
- A detail page reached by URL must check `meta.deleted` ahead of `!value`, or a deleted record still renders its editor.
- The cast is one persona (`abby`), invited into the workspace itself with `scopeAdmin: true` — she stands for the app's owner. All recipes and occasions attach straight to `ALMANAC_NODE_ID`; nothing is shared, so no per-person node exists.
