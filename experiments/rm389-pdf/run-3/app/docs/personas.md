# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. The one person who keeps the recipes: she adds them, cooks from them, fixes them and prints them. She runs the workspace, so she holds no grant and may do everything.

## Building the cast

1. Invite `abby` into the workspace itself with the admin bit (`client.invite(client.claims.aud, [{ email: await client.personaAddress('abby'), scopeAdmin: true }])`). She is the app's owner, so she holds no grant on any node and needs none.
2. As `abby`, set her name to "Abby Admin".

The app's own node `recipes` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it. Every recipe is created under it.

## Sample data

1. As `abby`, add a recipe called "Grandma's apple cake": its ingredients, its steps, a note, a reflection, the people she cooked it with and the place.
2. As `abby`, add a second recipe called "Sunday tomato sauce", with its ingredients and steps and no notes, so the print preview can be seen with the personal parts absent.
