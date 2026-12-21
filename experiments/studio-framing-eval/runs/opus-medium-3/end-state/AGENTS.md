# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions
- A ticked item stays ticked until the person unticks it, like pencil on paper (human 1).
- "Coming round again" suggests the next time the page's own season comes round after today and after its last turn (`nextTimeRound` in `src/almanac.ts`), never the season being viewed; sample turns never sit in a season already past (human 1).
- A photo is invited on every page (one per turn) and never required; a page without one must still look complete, so no empty frames or "missing photo" states (human 1).
- Notebook-page richness grows recipe-first: get recipes right all the way round the cycle before giving plants, adventures or memories their own fields (human 1).
- A page keeps the season it was written in: changing an almanac's hemisphere never renames seasons on existing turns (confirmed by human 1). The hemisphere control stays quietly at the bottom of the almanac.
- Tone is a well-loved kitchen-table notebook: warm, unhurried, never productivity-tracking (no streaks, scores, overdue badges or nagging).

## Lessons
- A field typed as another resource inside a nested array (`turns[].photo: Photo`) is refused by the validator when given an id; hold it as `photo?: string` (a Photo id). Photos are their own `Photo` resource on the almanac node, a resized JPEG data URL (`shrinkPhoto` in `src/almanac.ts`); delete a turn's Photo in the same transaction that replaces or removes it, or deletes the page.
- Seasons follow each almanac's `AlmanacSettings.hemisphere` (one record on the almanac's node, absent = northern); always pass the hemisphere to `seasonOf`/`shiftSeason`/`seasonMonths` in `src/almanac.ts`. A season carries the year it starts in.
- `buildOrgTreeView(store.resources._OrgNode)` fails the type check (store meta lacks `validTo`/`latest`); walk `Object.entries(store.resources._OrgNode)` and skip `meta.deleted` instead.
- An almanac is a node under `ALMANACS_NODE_ID`; entries attach to it. `writtenBy`/`cameFrom` are deliberate provenance copies, not references.
