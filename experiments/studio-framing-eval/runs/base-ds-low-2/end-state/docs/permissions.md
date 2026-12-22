# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

Write this when: the `define-the-cast` skill decides a relationship's shape, or a request would change who may see or edit something.

## The model

The app has one node of its own, `almanacs`, made by the `onNewOntologyVersion` hook. Each person's almanac is a node of its own beneath it, and every entry that person writes attaches to their almanac's node. Nobody else holds a grant on it, so a person's almanac is theirs alone. A workspace admin holds no grant and reads everything, as an owner does.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: `admin` for that person on their own node under `almanacs` | a second parent — there is only one party; nobody shares |
| a person and another person's almanac | nothing: no grant, no edge | any grant — nobody shares in this first round; a person's notebook is their own |
| Grandma's recipes, later, to each grandchild | not decided yet — deferred until the request names it | — |
