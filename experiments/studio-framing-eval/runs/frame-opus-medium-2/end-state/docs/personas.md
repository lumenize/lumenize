# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `kit` — Kit Keeper. Keeps her own almanac of recipes and moves them through the seasons. Sees only her own.
- `abby` — Abby Admin. Looks after the whole space, as the app's owner does; can open every almanac and start one of her own.

## Building the cast

The app's node `almanacs` is made by the hook in `src/ontology/index.ts`.

1. Create a node for Kit's almanac (label "Kit's almanac") under `almanacs`.
2. Invite `kit` onto Kit's almanac node with `admin`.
3. Invite `abby` into the workspace as an admin of it (scope admin).

## Sample data

1. As `kit`, create the Almanac record on her node: "Kit's almanac", southern hemisphere.
2. As `kit`, add "Grandma's plum cake" for summer of last year, written by Kit Keeper, from "Grandma's blue notebook", moved all the way to Reflect, with an occasion, tips, recipe, a shopping list, three guests, a table setting, notes on how it went and what she'd do differently.
3. As `kit`, add this year's "Grandma's plum cake" that remembers last year's, at Prepare.
4. As `kit`, add "Elderflower cordial" for spring this year, at Imagine.
