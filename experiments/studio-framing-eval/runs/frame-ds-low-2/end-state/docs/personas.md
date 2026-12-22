# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Almanac-keeper. Keeps her own almanac, and administers the workspace.

One kind of person uses Gigi Kaizen: someone keeping their own almanac. Nobody shares one for now, so the cast is that one persona, who also stands for the app's owner.

## Building the cast

1. Invite `abby` into the workspace itself with the admin bit, so she administers it and holds no grant.

The app's own node `almanacs` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it. Each person's own almanac node is made by the app itself the first time they open it: a fresh node under `almanacs`, with the almanac resource attached to it.

## Sample data

1. As `abby`, open the app (which makes her almanac) and write down one recipe: *Plum cake*, written by Abby, from "my grandmother's kitchen notebook", in late summer, with its ingredients and method.
