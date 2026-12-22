# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Each person's almanac is their own and nobody shares one for now. The app's node `almanacs` sits under the root, and the first time a person opens the app it makes a node of its own beneath `almanacs` and attaches their almanac — and every recipe in it — to that node. Nothing is granted to anyone else: the person reaches their almanac through their own node, and an admin of the workspace reaches every almanac without holding a grant.

Handing an almanac down is wanted later (Grandma's recipes into each grandchild's own almanac). That will be a copy into the grandchild's almanac, not a share of Grandma's, so no grant is decided for it yet.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | the almanac attaches to a node made for that person beneath `almanacs`, and no one else is granted anything on it | a grant to another person — nobody shares an almanac for now |
