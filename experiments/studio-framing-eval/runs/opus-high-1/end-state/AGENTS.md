# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Every Entry has one main `archetype` (Dream, Grow, Drift, Roam, Gather, Celebrate, Explore, Rest) and optional `supporting` ones, never repeating the main; shown as "Gather, with a little Celebrate" via `spiritLine`. Kinds: get Recipe working well through the whole cycle before giving plant/adventure/memory their own details (user-developer, sixth turn).

- Every entry records who wrote it and where it came from, from the very first version, so almanacs can later be passed down (e.g. Grandma's recipes to each grandchild). Almanacs are private per person for now (user-developer, second turn).

- Tone first: warm, unhurried, notebook-like. Never nag or make the person feel behind — no overdue states, streaks, warning colours for "late" items, countdowns or guilt prompts (asked for by the user-developer, first turn).

## Lessons

- Recipe details live in `Entry.recipe` (serves, source, ingredients, steps, photo), all optional and shown only on recipe pages. The photo is a small JPEG data URL shrunk in the page (`src/photo.ts`), since a page may load pictures only from its own host. "Bring it round again" carries the recipe but never the photo. Write `recipe` by replacing the whole object, so the first write creates it.

- Seasons follow each almanac's hemisphere (`AlmanacSettings`, one per almanac, found by querying the almanac's node; absent means northern). Always pass the hemisphere to `currentSeason`/`seasonTitle`/`seasonKey`/`stepSeason`. The season holding December spans two years.
- A resource id equal to a node id reads as that `_OrgNode`, so never key a resource by its node's id; query the node instead.
- A `Modal`'s `<form method="dialog">` button did not fire `@close` here; give Done a plain `@click` that emits close.
- The person who administers the workspace but keeps no almanac lands on the welcome card, which now also lists every almanac they can open.

- Each Entry is one season's page; "Bring it round again" makes a new Entry with `grewFrom` pointing back, never edits the old one. Each person's almanac is a node under `ALMANACS_NODE_ID`; find it by `permissionAt`/their `admin` grant, never by slug.
- `buildOrgTreeView(store.resources._OrgNode)` fails the type check (store meta lacks `validTo`/`latest`); walk `Object.entries(store.resources._OrgNode)` by `value.parents` and skip `meta.deleted` instead.
