# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Almanac. Administers the workspace and keeps her own almanac of recipes.
- `gina` — Gina Gatherer. Keeps her own almanac of recipes; holds nothing outside it.

## Building the cast

The app's own node is `almanac` (`ALMANAC_NODE_ID` in `src/ontology/index.ts`), made by the `onNewOntologyVersion` hook. Every person's almanac is a node of its own beneath it, so that one person's recipes are never readable by another.

1. Create a node `almanac-gina` under the app's node `almanac`.
2. Invite `abby` into the workspace as an admin (`scopeAdmin`).
3. Invite `gina` onto `almanac-gina` with `admin`.

Abby's own almanac node is not a step: the app makes one for an admin who has none, the first time her page loads.

## Sample data

1. As `abby`, write down "Autumn apple tart" — season autumn, archetype Gather, written down by "Grandma Rose", from "the little café in Lyon", with a note about the first time she made it.
2. As `abby`, write down "Spring nettle soup" — season spring, archetype Grow, in the learning stage.
3. As `gina`, write down "Plum cake" — season summer, archetype Celebrate, in the preparing stage.
