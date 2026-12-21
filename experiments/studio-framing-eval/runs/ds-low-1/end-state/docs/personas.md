# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `gigi` — Gigi Keeper. Keeps her own almanac: writes entries and moves them along the cycle.
- `abby` — Abby Admin. Administers the workspace, sees every almanac, and has one of her own.

The preview also has a tab called `me` — the person who owns the workspace and asked for the app (not a third persona). Like Abby, they administer the workspace, so they hold no grant, read every almanac, and see "You haven't got an almanac of your own yet" until they make one. Abby is the cast's stand-in for that person; `me` is only where the cast is built and wiped.

## Building the cast

The app has one node of its own, `almanacs`, made by the `onNewOntologyVersion` hook in `src/ontology/index.ts` (id `ALMANACS_NODE_ID`). It is a shelf, not a notebook: every person's almanac is a node of its own beneath it, and that node is what their entries attach to.

1. Create a node under `almanacs` for Gigi's almanac, with a fresh id, slug `almanac-gigi`, label `Gigi's almanac`.
2. Invite `gigi` onto that node with `admin`, so her almanac is hers alone.
3. Invite `abby` into the workspace itself with the admin bit (`scopeAdmin`), since she administers the whole workspace and holds no grant. She sees every almanac; she makes her own from the page's "Make my almanac" button, which creates a node under `almanacs` with her `admin` grant on it.

## Sample data

Recipes are the notebook being taken all the way round the cycle first, so the sample data is recipes — one at each stage, so the ring on the cards shows every place in the cycle. Plants, adventures and memories are tucked away for now (`ACTIVE_KINDS` in `src/almanac.ts`) and the page does not show them.

1. As `gigi`, write down a recipe in `imagining` for the current season, with a few notes. Every entry records who wrote it (`writtenBy`) from the start.
2. As `gigi`, write down a recipe in `learning`.
3. As `gigi`, write down a recipe in `preparing`.
4. As `gigi`, write down a recipe in `remembering`.
5. As `gigi`, write down a recipe in `reflecting`.

Entries of the tucked-away kinds that were written before the notebooks were tucked away are kept, and still open with their own kind in their Kind menu.
