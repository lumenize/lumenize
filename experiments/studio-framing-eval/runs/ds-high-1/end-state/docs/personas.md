# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Almanac. Administers the workspace and keeps an almanac of her own.
- `gwen` — Gwen Gardener. Keeps an almanac of her own, private to her.

## Building the cast

The app's own node, `almanacs`, is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it.

1. Create a node for `gwen`'s almanac under the app's node `almanacs` — one node per person, so each almanac is granted on its own.
2. Invite `gwen` onto her own node with `admin`.
3. Invite `abby` into the workspace with `scopeAdmin`, so she administers it and holds no grant.

## Sample data

Each person's almanac is made on its own the first time their page loads, so no step creates it.

0. In the workspace owner's own almanac (the `me` tab, which is the notebook they open), write four entries too, so the first thing they see is lived-in rather than empty: a recipe handed down from a grandmother, a plant, an adventure and a memory.
1. As `abby`, write four entries: a recipe of her mother's from an October day, a plant she is learning about, an adventure she is imagining for the summer, and a memory from a winter.
2. As `gwen`, write three entries: a recipe from a September day, a plant in her garden, and a memory from a spring.

Each sample entry also carries a short `stageHistory` — the way it came round the circle, oldest first, so the circle view reads lived-in rather than brand new. A page written through the form gets its first move on its own (the stage it starts at, dated the day it was written), so only these seeded pages need one written in by hand.
