# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. The app's owner: administers the workspace, sees every almanac, and can make one for herself.
- `gwen` — Gwen Gardener. Keeps her own almanac of recipes, plants, adventures and memories.
- `gina` — Gina Grandchild. Keeps her own almanac, and reads Grandma's (Gwen's) almanac to take a recipe into her own.

## Building the cast

1. Create the node `almanac-gwen` under the app's node `almanacs` (`ALMANACS_NODE_ID` in `src/ontology/index.ts`).
2. Invite `gwen` onto `almanac-gwen` with `admin` — her own almanac, and nothing else.
3. Invite `abby` into the workspace itself with the admin bit, so she administers it and holds no grant.
4. As `abby`, press "Start my almanac" on her tab, so she has an almanac of her own.
5. Create the node `almanac-gina` under `almanacs`, and invite `gina` onto it with `admin` — her own almanac.
6. Invite `gina` onto `almanac-gwen` with `read` — Grandma's almanac, read-only, so she can take a recipe from it into her own.

## Sample data

1. As `gwen`, jot down Grandma's apple cake (a recipe, for autumn), with where it came from, and take it through all five stages: what she found out, a little plan with shopping, invitations and decorating, how it went, and what she would do differently. Add a photo under Remembering — drawn on a canvas in the tab and uploaded through `client.resources.files.upload`, so it is a real picture and not a placeholder.
2. As `gwen`, jot down **Plum jam** — a recipe she dreamed up in December, with its season set to **summer**, because that is when the plums are on the tree. It stays in imagining.
3. As `gwen`, jot down **Sweet peas by the fence** — a plant, for spring, in preparing, with its own lists: seeds & plants, pots & soil, a spot for it.
4. As `gwen`, jot down **A day at the coast** — an adventure, for summer, in learning.
5. As `gwen`, jot down **The first frost morning** — a memory, for winter, in remembering.
6. As `gwen`, open **Grandma's apple cake** and press "Take it round again", so this year's copy sits in preparing with the plan, the lists and what she learned carried over, and rename it **Grandma's apple cake, this year**.
7. As `abby`, jot down **A sourdough starter** — a recipe, for winter, in imagining, so her almanac shows one stage only.
8. As `gina`, open **Grandma's apple cake** from Gwen's almanac (shown read-only on her front page) and press "Take it into my almanac", so the copy lands in her own almanac in Learning, carrying the recipe and who wrote it, with her own empty lists under Preparing.
