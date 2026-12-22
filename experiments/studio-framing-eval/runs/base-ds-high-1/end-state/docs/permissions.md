# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

One app node, `almanacs`, holds one node per keeper, and every entry attaches to that keeper's node. A keeper holds `admin` on their own node and nothing else, so their notebook is theirs alone: no one else reads it, and no one else writes in it. A person who administers the workspace holds no grant at all and reaches every node, which is how the app's owner sees it; when they open an almanac of their own, that is one more node under `almanacs` like anyone else's. Passing an almanac down to a grandchild later is a grant on one entry's node, which is why an entry keeps who wrote it and where it came from.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a keeper and their own almanac | a grant: keeper `admin` on a node of their own beneath `almanacs` | co-ownership — nothing is shared in this first round, and a second parent would let the other party act on the whole notebook |
| the workspace admin and every almanac | no grant: the admin holds scope admin and reaches every node | a grant — an admin who holds a grant appears in the tree's grant table and can be demoted out of their own workspace |
| a keeper and another keeper's almanac | nothing: separate nodes under `almanacs`, neither granted to the other | a shared node — a grant there would reach every notebook beneath it |
