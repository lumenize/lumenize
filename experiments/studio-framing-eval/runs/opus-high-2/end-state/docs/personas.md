# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

Write this when: the `define-the-cast` skill has settled the cast, or a new kind of user appears in the conversation.

## The cast

- `abby` — Abby Admin. Owns the app and administers the whole workspace; sees every almanac.
- `kit` — Kit Keeper. Keeps their own almanac of recipes, moving each through the cycle.
- `kai` — Kai Keeper. A second keeper with an almanac of their own, there to show that one person's almanac is private from another's.

## Building the cast

The app's node `almanacs` (`ALMANACS_NODE_ID` in `src/ontology/index.ts`) is made by the hook. Each person's almanac is a node of its own beneath it.

1. Invite `abby` into the workspace as a workspace admin.
2. Create a node for Kit's almanac under `almanacs`, labelled "Kit's almanac".
3. Create a node for Kai's almanac under `almanacs`, labelled "Kai's almanac".
4. Invite `kit` onto Kit's almanac node with `admin`.
5. Invite `kai` onto Kai's almanac node with `admin`.
6. As each persona, set their profile name (Abby Admin, Kit Keeper, Kai Keeper).

## Sample data

1. As `kit`, in Kit's almanac, add "Grandma Rose's plum cake" (autumn), written by Grandma Rose, from "a card in Grandma's biscuit tin", with a few ingredients, on its remembering page, with notes on the imagining, learning, preparing and remembering pages.
2. As `kit`, add "Wild garlic pesto" (spring), written by Kit Keeper, on its imagining page, with a line on that page.
3. As `kit`, add "Elderflower cordial" (summer), written by Kit Keeper, from a neighbour, on its learning page.
4. As `kai`, in Kai's almanac, add "Mulled cider" (winter), written by Kai Keeper, on its preparing page.
5. Give each recipe a story of page turns in the past that fits its page: the plum cake began imagining in late August, turned to learning in mid September, preparing in early October, and remembering in late October; the cordial began in early May and turned to learning in early June; the pesto began in mid March; the cider began in late October, turned to learning in mid November and preparing in early December.
6. As `kit`, give the plum cake one earlier round, folded underneath: Autumn 2025, with bigger supermarket plums and 200 g sugar, and five pages that end in Dad saying "Hers had the plums standing up, like soldiers" and a reflection to ask Aunt Mae and stand the plums in rows. Its story begins with that round's turns (early September to mid November 2025), and this year's first turn (late August) becomes "came round again to imagining".
7. As `kai`, set Kai's almanac to the northern hemisphere at the foot of the almanac page (an `AlmanacSettings` record at Kai's almanac node). Kit's almanac keeps no setting, so it follows the guess from the device's time zone.
