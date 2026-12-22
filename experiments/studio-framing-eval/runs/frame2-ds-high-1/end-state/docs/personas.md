# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Administers the workspace and stands for the app's owner. She holds no grant and may do everything, so her tab is where the app is seen as its owner sees it.
- `gina` — Gina Gardener. Keeps her own almanac of recipes. Nobody else sees it.

## Building the cast

The app's own node `almanacs` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it. Each person's almanac hangs beneath it on a node of its own, which is what keeps one person's almanac out of another's reach.

1. Create a node for Gina's almanac under the app's node `almanacs`.
2. Invite `gina` onto that node with `admin`.
3. Invite `abby` into the workspace itself with the admin bit — she holds no grant, and administers everything.

## Sample data

1. As `gina`, write a recipe into her almanac: *Plum cake*, a few words about it, the day it belongs to in autumn, `writtenBy` "Grandma", `cameFrom` "Her handwritten card, from her kitchen in Kraków.", main archetype Gather, supporting Celebrate, and move it from imagining to learning with a note.
2. As `gina`, write a second recipe: *Spring nettle soup*, the day it belongs to in spring, main archetype Grow, left at imagining.
3. As `abby`, write a recipe into her own almanac, so the owner's tab shows the app in use too.
