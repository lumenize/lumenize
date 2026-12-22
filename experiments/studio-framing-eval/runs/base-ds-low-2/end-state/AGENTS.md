# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- The five stages are named with plain words on screen — Imagine, Learn, Prepare, Remember, Reflect (`stageLabel`). The "-ing" form is only for the history line, where it reads as a sentence ("learning since 20 October", `sinceLabel`). The keys in the ontology stay `imagining`/`learning`/… .
- A season button that is chosen takes that season's own ink and wash, never `btn-secondary` — the tag at the top and the button below it must match.

- The feeling is the product: warm, unhurried, like a well-loved notebook. No counts, no streaks, no overdue badges, no progress bars, no "3 of 5 stages". See `docs/vision.md`.
- The cycle's five stages are `imagining → learning → preparing → remembering → reflecting`, and they are not a pipeline — an entry may sit in one for a year. The words on screen come from `src/almanac.ts`, so the page and the ontology never disagree.
- Only recipes are shown so far, but `Entry.kind` already holds all four kinds, and `by` / `from` are on every entry so a recipe can be handed down later.
- Each person has one almanac of their own: a node under the app's `almanacs` node, with `admin` for them alone. Nobody shares in this first round.

## Lessons

- A season's colour is a pair of CSS variables (`--season-ink`, `--season-wash`, `--season-line`) set by `[data-season="…"]` in `src/style.css`. Put `data-season` on a wrapper and style children with those variables — never a per-season class or a raw palette colour.
- `Entry.stageHistory` is appended only when the stage actually changes, and the last row is where the entry sits now. A move to the stage it is already in adds nothing. An entry written before the history existed has none, so the page shows its current stage undated rather than inventing a day.

- A store entry for a deleted resource is a tombstone with `meta.deleted: true` and its last `value` still present, so a page that tests only `value` renders a deleted record as if it were alive and every edit fails with "This was deleted". Test `meta.deleted` before `value`.
- When one action changes two URL parameters (closing the new-entry modal and opening the entry it made), set them in one `setParam({...})` call. Two separate `pushState` calls leave the modal mounted over the new page.
- The preview tab reports `window.innerWidth === 0`, so the phone-width check in `.platform/docs/coding-your-ui.md` cannot be run from `run_in_tab` here; keep the responsive classes right by construction.
