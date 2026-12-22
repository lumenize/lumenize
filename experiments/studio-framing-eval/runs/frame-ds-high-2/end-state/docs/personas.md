# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `gigi` — Gigi Gardener. Keeps her own almanac: her recipes, going round the circle, season by season.
- `abby` — Abby Admin. Looks after the whole workspace; holds no grant of her own, and sees every almanac in it.

## Building the cast

The app's own node, `almanac` (`ALMANAC_NODE_ID` in `src/ontology/index.ts`), is made by the `onNewOntologyVersion` hook, so no step creates it.

1. Create a node for Gigi's almanac under the app's node `almanac`, slugged `almanac-gigi`, labelled `Gigi's almanac`.
2. Invite `gigi` onto that node with `admin`.
3. Invite `abby` into the workspace itself with `scopeAdmin` — she administers everything and holds no grant.

## Sample data

1. As `gigi`, write down a recipe called "Pumpkin soup", in the season autumn, came from "Aunt Rosa", with notes on where the idea came from.
2. As `gigi`, move Pumpkin soup from imagining to learning, and add what she learned.
3. As `gigi`, move it on to preparing, then remembering, then reflecting, so its history shows the whole circle.
