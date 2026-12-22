# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Keeps her own almanac, and owns the workspace. There is one kind of user in Gigi Kaizen: a person with an almanac of their own, who sees nobody else's.

## Building the cast

1. Invite `abby` into the workspace itself with the admin bit (`scopeAdmin: true`), since she stands for the app's owner.

The app's own node, `almanac` (`ALMANAC_NODE_ID` in `src/ontology/index.ts`), is made by the `onNewOntologyVersion` hook, so no step creates it. Every recipe and occasion attaches straight to it: an almanac is one person's own, and nothing in it is shared.

## Sample data

1. As `abby`, write down the recipe "Plum galette" — season summer, main archetype gather, supporting celebrate, written down today, from "a magazine".
2. As `abby`, write down a second recipe, "Roast potatoes" — season autumn, main archetype gather — so the galette's occasion has another dish to point at.
3. As `abby`, move "Plum galette" to learning, save a version "All butter", then move it to preparing and plan an occasion: "A family supper", with roast potatoes as the other dish, a short shopping list, two guests and a line about the table.
