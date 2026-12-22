# Guidance for this app

Standing guidance for whoever builds this app — Nebula Studio's assistant on every turn, or any agent opened on a clone. Add to it; the platform's own guidance is read first and this file never subtracts from it.

Write this when: a participant states a convention ("no countdown timers", "always confirm before deleting"), corrects a mistake, or something non-obvious had to be learned the hard way. One line each, where it fits — conventions near the top, lessons where they belong.

## Conventions

- Warm and unhurried, never a productivity tool: no streaks, guilt, badges, counts, progress bars or dashboards. The cycle goes round and round — a recipe is never "done", and the button that moves it on says "Move on to <next stage>", not "Complete".
- Each recipe's colour follows its season; seasons are the four by date, and the theme's season colours live in `src/style.css` as `--color-spring/summer/autumn/winter`. Never use a raw Tailwind palette colour.
- Every recipe remembers who wrote it and where it came from, from the very beginning — the ground for passing an almanac down later.
- Photos are always welcome and never required.
- The person's own words: an entry is a **recipe** for now (plants, adventures and memories come later, following its lead).

## Lessons

- The person-developer is technical and wants the reasons, not just the result: explain the mechanism (the org tree, grants, server-side checks) at that depth, and say what it means for them first.
- Why one person cannot read another's almanac: every resource attaches at creation to a node in the org tree, and a node's grants table maps a person's `sub` to `admin`/`write`/`read`. The app's tree is root → `almanacs` → one node per person, holding their `Almanac` and every `Recipe` they create. Effective permission is the highest grant on any ancestor path, and the server checks it on every transaction, read and subscription — so Kiera's own node is the only place she holds a grant, and she has none on anyone else's path. The page adds no check of its own. The tree's structure and grant tables are visible to every client, but grant keys are opaque UUIDs and resource values are gated. An admin of the workspace holds admin everywhere as a property of their token, so they appear in no node's grants and can read every almanac.

- Each person's almanac is a node of their own under the app's `almanacs` node, holding one `Almanac` resource keyed by `client.claims.sub`. The app makes that node on a person's first visit: it looks for a node under `almanacs` where `client.resources.permissionAt` answers `'admin'`, and an admin of the workspace holds `admin` at every node — so when several match, it takes one no `Almanac` sits on yet (found by a query at `almanacs`), and mints a fresh one if none is free. Never create the app's own `almanacs` node from a page; the hook in `src/ontology/index.ts` does.
- `nextStage` in `src/seasons.ts` takes a `string`, not a `Stage`: the store's value type widens a union field to `string` in some positions, and the type check flagged the narrower parameter.
