# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Stands for the app's owner: she administers the workspace, holds no grant, and sees every almanac.
- `kate` — Kate Keeper. Keeps her own almanac: her recipes, her seasons, her cycle. She sees nobody else's, and nobody sees hers.

## Building the cast

1. Invite `abby` into the workspace itself, as an admin of it (`client.invite(client.claims.aud, [{ email, scopeAdmin: true }])`). She holds no grant on any node and may act anywhere.
2. Create a node for Kate's almanac under the app's node `almanacs` (its id is `ALMANACS_NODE_ID` in `src/ontology/index.ts`), and invite `kate` onto that node with `admin`.
3. Nothing else. Kate's page makes her `Almanac` record under that node the first time she opens the app, and Abby's page makes one for her under a node of her own.

## Sample data

1. As `kate`, write in "Plum cake" — an autumn thing, resting in imagining, with the story "Aunt Rose always used windfall plums."
2. As `kate`, move it to learning, then to preparing, so the trail of the turning has something to show.
3. As `kate`, write in a second recipe belonging to spring, resting in remembering, so the season shelves differ.
4. As `abby`, write in one recipe of her own, so her almanac is not empty.
