# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app's code names one node, `almanacs`. Each person's almanac is a node of its own beneath it, and that person holds `admin` on it; every Recipe they keep is created on their almanac node. Nobody holds a grant on `almanacs` itself, so no keeper can see another's almanac. The workspace's owner administers everything without a grant. Passing an almanac down to the grandchildren later will be a copy of recipes into each grandchild's own almanac node (keeping `writtenBy` and `cameFrom`), not a share — each grandchild then owns their copy.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| A keeper and their own almanac | a node per almanac under `almanacs`, the keeper `admin` on it | one shared node for everyone — every keeper would read every almanac, and the founder said each almanac is just for its keeper |
| Keepers and each other's almanacs | nothing: no grant, no edge (first version) | a read grant — nobody shares yet; handing down will copy recipes into the receiver's almanac |
