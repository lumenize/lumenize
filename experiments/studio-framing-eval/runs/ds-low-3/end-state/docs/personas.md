# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Administers the workspace and can see every almanac; stands for the app's owner.
- `greta` — Greta Gardener. Keeps her own almanac of recipes, and sees nobody else's.

## Building the cast

1. Invite `abby` into the workspace itself with `scopeAdmin: true` — she administers it and holds no grant.
2. Create a node for Greta's almanac under the app's node `almanacs` (its id is `ALMANACS_NODE_ID` in `src/ontology/index.ts`), slugged `almanac-greta`, labeled `Greta's almanac`.
3. Invite `greta` onto that node with `admin`, so her almanac is hers alone.

## Sample data

1. As `greta`, write three recipes into her almanac: one imagining, one preparing, one remembering — each with where it came from and who wrote it down.
2. As `greta`, move one of them a stage along, so its journey reads "imagined in spring, prepared in autumn".
