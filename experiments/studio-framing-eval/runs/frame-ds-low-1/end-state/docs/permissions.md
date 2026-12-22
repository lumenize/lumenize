# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every almanac is one person's own, and nobody shares in it. So each person gets a node of their own beneath the app's `almanacs` node, with a grant of `admin` to that one person, and their `Almanac` record and every `Recipe` they write hang under it. A grant cascades downward only, so one person's node reaches nothing of another's. The app's owner administers the workspace and holds no grant, so they read every almanac and make one of their own.

Handing an almanac down (piece 4 of the plan) will be a grant of `read` on one almanac's node to a grandchild — a limited share, not a second parent, since the almanac stays Grandma's and the grandchild receives a copy into their own.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: that person `admin` on a node of their own under `almanacs` | a shared `almanacs` node with `write` for everyone — a grant cascades down, so every keeper would read every other keeper's recipes |
| the app's owner and every almanac | none: the owner administers the workspace and holds no grant | a grant of `admin` on `almanacs` — it would be written into the tree as though it were a share, and it would have to be re-made at every ontology version |
| a keeper and another keeper's almanac | nothing: no grant, no edge | co-ownership — nobody shares an almanac in the beginning |
