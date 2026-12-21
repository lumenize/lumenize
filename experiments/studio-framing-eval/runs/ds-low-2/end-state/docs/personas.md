# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `gigi` — Gigi Gardener. Keeps her own almanac: the recipes, plants, adventures and memories she is tending, the stage of the cycle each one is in, and the season it belongs to. She owns the workspace.

## Building the cast

The app's own node `almanac` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it.

1. Invite `gigi` into the workspace itself with the admin bit, so she administers the whole workspace and may write anywhere in it.

## Sample data

1. As `gigi`, add a recipe in *Preparing* — "Sourdough, the slow way", in autumn — with a note about feeding the starter, and its ingredients and steps: 400 g rye flour, 100 g starter, a good pinch of salt; feed the starter the night before, mix and leave it overnight, bake in a hot oven. Give it two makings (21 September 2025, the cold-kitchen second rise; 12 October 2025, the spoonful of rye) and a journey of three moves: Imagining 2 June 2025, Learning 15 July 2025, Preparing 5 September 2025.
2. As `gigi`, add a plant in *Learning* — "The fig tree by the back wall", in summer — with a note on what she is reading about pruning.
3. As `gigi`, add an adventure in *Imagining* — "The walk to the lighthouse", in spring.
4. As `gigi`, add a memory in *Remembering* — "The first frost morning", in winter — with a note of how the garden looked.
