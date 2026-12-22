# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `kit` — Kit Keeper. Keeps one almanac of their own; nobody else reads it.
- `abby` — Abby Admin. Administers the workspace and holds no grant; her tab shows the app as its owner sees it.

## Building the cast

The app's own node, `almanacs`, is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it.

1. Create a node for `kit`'s almanac under the app's node `almanacs` (a fresh id, slug `almanac-kit`, label `Kit's almanac`), with `kit` holding `admin` on it.
2. Invite `abby` into the workspace itself with `scopeAdmin: true` — she holds no grant on any node.
3. As `kit`, set the profile name to `Kit Keeper`.
4. As `abby`, set the profile name to `Abby Admin`, then press **Open my almanac** on her first page — an admin's own notebook is one more node under `almanacs`, granted to her like anyone else's.

A real keeper opens their own almanac from the app's first page, which makes that node and its grant for them; the steps above do the same thing for the cast.

## Sample data

1. As `kit`, add an entry for a summer tomato sauce, resting in *preparing*, came from `Grandma Rose's kitchen`.
2. As `kit`, add an entry for a winter bread, resting in *learning*.
3. As `kit`, add an entry for a spring herb patch, resting in *imagining*.
