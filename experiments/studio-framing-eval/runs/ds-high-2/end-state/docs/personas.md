# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `kira` — Kira Keeper. Keeps her own seasonal almanac, and sees nobody else's.
- `abby` — Abby Admin. Administers the workspace, and keeps an almanac of her own too.

## Building the cast

The app's own node, `almanacs`, is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`. Every person's almanac is a node of its own beneath it, and every entry that person keeps attaches to their almanac's node — so a grant on one person's node reaches their entries and nothing else.

1. From `me`, create a node under the app's node `almanacs` for Kira's almanac, and invite `kira` onto that node with `admin`.
2. From `me`, invite `abby` into the workspace itself with the admin bit (`scopeAdmin: true`). She holds no grant on any node, as the app's owner does.
3. From `abby`'s own tab, press **Start my almanac** — the page makes her a node under `almanacs` and grants her `admin` on it. Nobody else can see it.
4. From `me` — the person whose page the preview's picture shows, who is **not** Abby — make an almanac the same way: a node under `almanacs` with an `admin` grant for `me`. Without this the picture shows the empty "Start my almanac" card, whatever the cast's tabs hold.

## Sample data

1. As `kira`, add an entry: a recipe called "Sourdough starter", filed under autumn, resting in Prepare, with a note about feeding it on the windowsill.
2. As `kira`, add an entry: a plant called "The fig tree by the wall", filed under summer, resting in Learn.
3. As `kira`, add an entry: an adventure called "The walk along the ridge", filed under spring, resting in Remember, and move it on to Reflect so its trail has two steps.
4. As `kira`, add an entry: a recipe called "A jar of preserved lemons", filed under spring, resting in Imagine.
5. As `abby`, add one entry of her own — a memory called "Grandmother's kitchen", filed under winter, resting in Imagine.
6. As `abby`, add a recipe called "Winter minestrone", filed under winter and resting in Reflect, with a spark and where she first met it, two kitchen-diary notes, and a reflection with what she'd keep and let go. Its trail runs Imagine → Learn → Prepare → Remember → Reflect.
7. As `abby`, add a recipe called "A loaf for Sunday", filed under autumn and resting in Learn, with a spark and one diary note.
8. As `abby`, add a plant called "The rosemary pot by the door", filed under spring and resting in Learn, and an adventure called "A morning at the market", filed under summer and resting in Remember.
9. As `abby`, press **Plan an occasion** and make a plan called "New Year's Eve supper", filed under winter and resting in Prepare, pointing at "Winter minestrone" and "A loaf for Sunday", with three lists — Shopping (a parmesan rind, ticked; dried beans; flour for the loaf), Invitations (ask everyone what they can bring) and Decorating (empty).
10. As `kira`, press **Plan an occasion** and make a plan called "Christmas dinner", filed under winter, resting in Prepare. Open it, point it at the recipe "Sourdough starter", and give it three lists — Shopping (a bag of strong flour; preserved lemons), Invitations (ask everyone what they can bring) and Decorating (empty).
11. As `me`, make the same set again so the picture shows a full page: the five entries of step 6–8 (Winter minestrone all the way round the cycle, A loaf for Sunday, The rosemary pot by the door, A morning at the market, Grandmother's kitchen) and the "New Year's Eve supper" plan of step 9, all attached to `me`'s own almanac node. Build them from the `me` tab so the records name `me`.
