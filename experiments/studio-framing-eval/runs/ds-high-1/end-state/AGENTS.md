# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- A recipe is never finished, so nothing marks one "done". Its `made` list only ever grows: one entry per time it was cooked, each with an optional day and how it came out that time. Never a count, a score or a "last made".
- A recipe's three parts stay apart: `ingredients`, `method` (how it's made) and `made[].howItCameOut` (how it came out), with `notes` left for the cook's own words. A recipe's fields show only while `kind === 'recipe'`.
- An entry handed down arrives whole — ingredients, method and the story, with `writtenBy` and `cameFrom` — and the copy is then the grandchild's own to scribble on.


- A page's whole card carries its season — a wash of colour for the paper and a deeper tone for its edge and season label — read from the day and the hemisphere, never stored. The four seasons are the app's own theme colours (`--color-spring`, `--color-autumn-edge`, …) in `src/style.css`; a page with no day keeps the plain cream.

- Warm and unhurried: no streaks, scores, progress bars or counts of what is unfinished. A stage is an invitation, never a pipeline.
- An entry's season is never stored. It is read from the entry's day (`happenedOn`) and the hemisphere the Almanac keeps, through `seasonOf` in `src/season.ts`, so a memory of last October stays an autumn memory however it is read.
- Every entry keeps `writtenBy` and `cameFrom`, because an almanac is meant to be passed down — the grandchildren each receiving Grandma's recipes into their own almanac.
- One almanac per person, keyed by `client.claims.sub`, private to them. Each person's almanac attaches to a node of their own under `ALMANACS_NODE_ID`; nobody holds a grant on `almanacs` itself.

## Lessons

- An entry rests at one `stage` at a time, and `stageHistory` is the story of how it got there: one `{ stage, on }` per move, oldest first, appended whenever the stage changes (and seeded with the starting stage when a page is written). It only ever grows — the same "never finished" rule as `made`. The circle view reads it as "Imagining in August 2024 · Preparing in October 2024", never as a count or a duration.
- The circle is a view of the same notebook, not a second one: `?view=circle` rides the URL beside `season` and `stage`, and the stage picked on the circle is the same `stageFilter` the pages view uses.
- The stage ring is sized at 34% of a box no wider than `18rem`, so the longest label ("Remembering") stays inside a phone's width. Widen the ring only after checking the widest label still fits.

- Every free-text box is a `GrowTextarea` (`src/components/GrowTextarea.vue`), never a bare `<textarea>`: it grows to show everything written in it, so a long recipe is never hidden behind a scrollbar. It refits on input, on a value change from elsewhere, and on a `ResizeObserver` of the box itself — a window `resize` listener alone misses a narrower column (the preview's size control, a phone).


- Autumn was first `oklch(91.5% 0.05 52)`, which read peach/salmon rather than russet. The wash is now `oklch(87% 0.055 58)` with the edge `oklch(46% 0.10 52)` — deeper and browner, like fallen leaves. Judge a season colour by its computed background, not by eye on a screenshot.


- A season-coloured card's own fields must be `input-ghost` / `select-ghost` / `textarea-ghost`: a bordered field paints its own background and hides the season wash behind it.
- Season class names are written out in full in a `Record<Season, string>` in `EntryCard.vue`, never built by string concatenation — Tailwind only sees class names that appear literally in the source.

- The person who opens the preview sees their own notebook (the `me` tab), not a persona's. Sample pages written only into persona tabs leave the owner's almanac saying "The notebook is open and empty", so seed the owner's almanac too.
- A profile may carry only a `nickname` and no `name` (the workspace owner's does), so a default author reads `value.name || value.nickname`.

- A page must not decide a person's node in `onMounted`: `client.resources.permissionAt` answers `undefined` until the page holds the tree, so the first read finds nothing and the page says there is no shelf. Work the node out in a `computed` and `watch` it with `{ immediate: true }`.
- The preview's tabs can report zero geometry (`window.innerWidth` is 0) on some runs, so the too-wide check in `.platform/docs/coding-your-ui.md` cannot always be run from `run_in_tab`. Keep layouts phone-first by construction: `flex-col sm:flex-row`, `min-w-0` on flex children, `flex-wrap`. When `innerWidth` is non-zero the check does work — measure `getBoundingClientRect()` on the ring's labels against its box.
- The person watching the preview cannot click in it, so a view that rides the URL is only seen if the tab is left on that URL: from `run_in_tab`, `history.pushState(null, '', url)` with the query set, then `dispatchEvent(new PopStateEvent('popstate'))` so the page's `readUrl` picks it up. It survives a reload, so the preview keeps showing it. Do this whenever asked to show a view rather than describe it.
