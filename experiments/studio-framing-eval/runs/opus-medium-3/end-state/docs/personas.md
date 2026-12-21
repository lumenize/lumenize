# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Owns the app and administers the whole workspace; can open every almanac.
- `kit` — Kit Keeper. Keeps their own almanac of recipes, plants, adventures and memories.
- `kelly` — Kelly Keeper. Keeps a separate almanac of her own; there to show that one keeper cannot look into another's.

## Building the cast

The app's node `almanacs` (`ALMANACS_NODE_ID` in `src/ontology/index.ts`) is made by the hook.

1. Invite `abby` into the workspace as a workspace admin.
2. Create a node for Kit's almanac under `almanacs`, labelled "Kit's almanac".
3. Create a node for Kelly's almanac under `almanacs`, labelled "Kelly's almanac".
4. Invite `kit` onto Kit's almanac node with `admin`, and `kelly` onto Kelly's almanac node with `admin`. Neither is invited onto `almanacs` itself.
5. Set each persona's profile name from their own tab.

## Sample data

1. As `kit`, in Kit's almanac: "Grandma's plum cake" (recipe) with two turns — Autumn of last year, marked imagining → preparing → remembering → reflecting with notes, then the next autumn still to come at imagining (the next time autumn comes round after today, never one already past). Its recipe is filled in (makes "One 9-inch cake, serves 8", ingredients one per line, method one step per line), and last year's turn has a photo (a Photo on Kit's almanac node, its id in that turn's `photo`). This year's turn has none.
2. As `kit`: "Tomatoes along the south fence" (plant), this season, moved imagining → learning → preparing, with notes.
3. As `kit`: "Sunrise walk up Beacon Hill" (adventure), this season, imagining.
4. As `kit`: "Grandma's apple butter" (recipe), passed down — `cameFrom` "Grandma Rose's almanac", written by Grandma Rose — last season, at remembering.
5. As `kelly`, in Kelly's almanac: "First frost by the pond" (memory), this season, remembering.
