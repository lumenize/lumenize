# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

Write this when: the `define-the-cast` skill has settled the cast, or a new kind of user appears in the conversation.

## The cast

- `abby` — Abby Admin. The app's owner. She holds the workspace and keeps an almanac of her own.

## Building the cast

The app's own node `almanacs` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it.

1. Invite `abby` into the workspace itself with the admin bit — she is the app's owner and holds no grant of her own.
2. As `abby`, press **Begin your almanac** on the page. That creates one node under `almanacs` for her, with `admin` for her on it, and every entry she writes attaches there.

## Sample data

1. As `abby`, write down Grandma's apple cake — written by Grandma, from the tin on the shelf — and give it the season autumn.
2. As `abby`, move it along the cycle: **learning**, then **preparing**, adding a moment or two in the margin as it goes ("Soaked the raisins in tea, as she did").
3. As `abby`, write down a second recipe still in **imagining** — a loaf she has only heard about — with no season, so the season filter has something to leave out.
