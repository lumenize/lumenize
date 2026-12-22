# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Nobody shares yet: the owner's words are "for now each person has their own almanac and nobody shares". So the tree has one node for the app, `almanac`, and beneath it one node per person, holding that person's recipes. A person is granted `admin` on their own almanac node and on nothing else, so no one reads another's recipes. The workspace's admin holds no grant and may read everything, as the platform's admins do; they make their own almanac node the first time their page loads.

A recipe attaches to its owner's almanac node. It is never given a node of its own, because there is nothing to share yet — when passing an almanac down arrives (piece 5), a recipe that must be shared on its own will need one.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person holds `admin` on their own almanac node, beneath `almanac` | a `write` grant at `almanac` so anyone could make their own node — a grant cascades, so every member would read every other member's recipes |
| a person and another person's almanac | no grant at all: nobody shares yet | a `read` grant — the owner asked for nobody sharing for now; passing an almanac down is piece 5 |
| the workspace admin and every almanac | no grant: the admin holds admin over the workspace and reads everything | a grant on `almanac` — an admin's access comes from the workspace, not from the tree |
