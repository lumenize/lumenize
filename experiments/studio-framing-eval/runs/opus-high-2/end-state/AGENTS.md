# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- The almanac opens on the season we're in now (no `season` in the URL), with the other seasons a tap away and "All seasons" as `season=all`. Coming in should feel like stepping into this time of year (creator, third turn).

- The cycle is a circle, never a row of steps with an end: show it going round (reflecting leads back to imagining). Dates appear only as gentle past memories ("turned to preparing in early December"), never exact dates or anything ahead (creator, second turn).

- It must never feel like a productivity tool: no deadlines, due dates, checkboxes/checkmarks, streaks, progress bars, "overdue" or "to-do" language. Warm, unhurried, notebook-like (stated by the app's creator, first turn).

- Each kind of entry (recipe, plant, adventure, memory) is its own type with its own parts. Every entry keeps who wrote it (`author`) and where it came from (`source`, `handedDownFrom`), so almanacs can be handed down later. Recipes come first, all the way round the cycle, before any other kind.
- Each person's almanac is its own node under `almanacs`, which they hold `admin` on. Their entries attach there.

## Lessons

- A resource id names one resource across every type, org nodes included: never create a record under its node's id (creating `AlmanacSettings` at the almanac node's id was refused as "already exists" and broke the page). Mint a fresh `crypto.randomUUID()` and find it by querying its node.
- Each almanac's hemisphere lives in one `AlmanacSettings` at the almanac's node; until the keeper chooses, it is guessed from the device's time zone. The current season always comes from it, never from the northern calendar alone.
- A recipe goes round again as the same entry: "Begin again next <season>" folds year, season, ingredients and pages into `rounds` and adds a turn with `again: true`. The open earlier round rides the URL as `round=<year>-<season>`.

- `buildOrgTreeView(store.resources._OrgNode)` fails the type check (store entries lack some SnapshotMeta fields). Filter `Object.entries(store.resources._OrgNode)` by `value.parents` instead.
