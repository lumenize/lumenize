# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions
- An almanac opens on Today; Inspiration and Season are the other two ways in, held in `?view=` (none = Today).
- Offer a few choices (templates, seasons) as a row of buttons, not a `<select>`: the drop-down would not open for the person in the preview.
- The cycle is circular, never a progress bar: show stages as a ring (`StageWheel.vue`), no numbers, no fill-from-left; Reflect leads back to Imagine.
- An entry's colour follows its season: theme colours `--color-spring/summer/autumn/winter` in style.css, class maps in `src/season.ts`.
- Templates are curated in `src/templates.ts`; starting from one copies its text into the person's own recipe, which keeps only the template's name in `fromTemplate`.
- Tone: warm, unhurried notebook. Never nag: no deadlines, streaks, overdue warnings or "you haven't…" reminders. Moving a stage is always the person's choice.
- Seasons are the four by date, flipped by the almanac's hemisphere setting (`src/season.ts`).
- Going round again = a new Recipe for the new year with `previousYear` pointing back; never change last year's entry.
- Every entry keeps `writtenBy` and `cameFrom` as written, for handing down later.

## Lessons
- For `writtenBy`, take the name from `myDisplayName()` in `src/me.ts` (awaits `client.subscribeProfile`). Reading `store.lmz.profiles` inside a click handler finds nothing yet, which is how a recipe came out "written by Me".
- `buildOrgTreeView(store.resources._OrgNode)` fails the type check (meta shapes differ); filter `store.resources._OrgNode` directly by `value.parents`, skipping `meta.deleted`.
