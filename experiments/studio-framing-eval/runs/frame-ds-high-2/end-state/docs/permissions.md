# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every almanac is a node of its own beneath the app's node `almanac`, and every recipe a person writes attaches to their own almanac's node. A person holds `admin` on their own almanac and nothing on anyone else's, so nobody reads another person's recipes. Someone who administers the workspace holds no grant at all and reaches every almanac through their token; their page offers every almanac in the workspace, and can make one of their own.

Handing an almanac down is not built yet. When it is, it will be a grant on the almanac's node — the grandchild's own node becomes a second parent of Grandma's almanac, or a `read` grant on it — and the recipes' `writtenBy` and `cameFrom` fields are what keep the provenance intact either way.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person `admin` on a node of their own beneath `almanac` | co-ownership — there is nobody to co-own it with yet, and each person's almanac is theirs alone |
| two people and one almanac (handing down, not built yet) | a grant on the almanac's node | co-ownership — a grandchild receiving Grandma's recipes must not be able to change what Grandma wrote |
| the workspace admin and every almanac | no grant: the admin bit on the workspace reaches every node | a grant per almanac — an admin holds no grant and must see every almanac without one |
