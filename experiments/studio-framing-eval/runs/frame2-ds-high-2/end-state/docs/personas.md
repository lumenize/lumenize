# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Looks after the workspace, and keeps an almanac of her own.
- `gigi` — Gigi Gardener. Keeps her own almanac, private to her: recipes, and the seasons they belong to.

## Building the cast

The app's own node `almanac` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts` (constant `ALMANAC_NODE_ID`), so no step creates it.

1. Create a node for `gigi`'s almanac under the app's node `almanac` — a fresh id, slug `gigi-almanac`, label "Gigi's almanac".
2. Invite `gigi` onto her own almanac node with `admin`. She holds nothing at `almanac` itself, so she sees her own almanac and nobody else's.
3. Invite `abby` into the workspace itself with `scopeAdmin: true`. She administers the workspace and holds no grant. Her tab opens on her own almanac alone — the page finds an almanac by the `admin` grant on it, and she holds none on anyone else's. She makes her own almanac from her own tab with the "Make my almanac" button. (The platform still lets a workspace admin read any node; see `docs/permissions.md`.)

## Sample data

1. As `gigi`, keep a recipe called "Grandma's plum cake": season Summer, spirit Gather, also carried by Celebrate, source "Grandma's notebook", with a little dream about the kitchen.
2. As `gigi`, open that recipe and add a plan for "Sunday lunch": the recipe, a few shopping items, and two people coming.
3. As `gigi`, write a few words of remembering on that plan — what she would do differently that time.
4. As `gigi`, copy that plan for next time, so the copy remembers the plan it came from and shows last time's remembering beside it.
