# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `kara` — Kara Keeper. Keeps her own almanac: her recipes and every round of making them. She administers the workspace, as the app's owner does.

## Building the cast

1. Invite `kara` into the workspace itself as an admin (scopeAdmin). The app's node `almanac` is made by the hook.
2. As `kara`, set her name to "Kara Keeper".
3. As `kara`, create her own almanac: a fresh node under `almanac` (`ALMANAC_NODE_ID`), labelled "Kara Keeper's almanac", granting her `admin`. (The app makes this node by itself the first time a keeper adds a recipe or picks a hemisphere.)

## Sample data

Everything below goes under Kara's own almanac node, the one under `almanac` where she holds `admin`.

1. As `kara`, set her almanac's hemisphere to northern (the settings record `settings-<her node id>`).
2. As `kara`, add the recipe "Grandma's plum cake", written by Grandma, from "her old handwritten card", with ingredients, method and a few tricks.
3. As `kara`, add a round of the plum cake for last autumn: the day itself set to a September date of last year, moved through every stage to reflecting, with notes in each and a shopping list and a who's-coming list.
4. As `kara`, add a fresh round made again from last year's round, sitting in imagining with a note about plums at the market.
5. As `kara`, add the recipe "Elderflower cordial", written by Kara herself, from "the hedge behind the allotment", with no rounds yet.
