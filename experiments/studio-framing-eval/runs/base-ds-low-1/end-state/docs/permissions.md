# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every person's almanac is one node beneath the app's `almanacs` node, and that person holds `admin` on it alone. Every entry attaches to its writer's own almanac node, so an entry is readable and writable by exactly one person. Nobody holds a grant on `almanacs` itself, since a grant there cascades to every almanac beneath it. The workspace's admin holds no grant and may act anywhere; that is the platform's own rule, not a grant this app makes.

The one thing this app will want later — passing an almanac down, so that all the grandchildren receive Grandma's recipes, each into their own almanac — is a *copy* into each grandchild's own node, not a share of Grandma's. Each entry already records `writtenBy` and `cameFrom` so a copied page keeps its provenance.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person holds `admin` on their own almanac node, under the app's `almanacs` node | co-ownership — nobody shares an almanac in the beginning |
| two people and one almanac (not yet asked for) | none yet — an almanac is one person's alone | a `read` grant to a relative — not asked for; when passing down is wanted it will be a copy into the recipient's own almanac, so their copy is theirs to edit |
| the workspace admin and every almanac | no grant: an admin of the workspace holds `admin` at every node by the platform's own rule | an `admin` grant on `almanacs` — it would be a second copy of a permission the platform already gives, and it would appear in the tree as if it were a share |
| a plan and the recipes it points at | no permission of its own: a plan holds the ids of recipes in the same almanac, and both sit at that one node | a shared node per plan — a plan is one person's occasion, and it points at their own recipes |
| a plan copied for next year | a copy into the same almanac: the new plan is a `Plan` of its own, with `cameFromPlan` naming the old one, and the old one is left as it stands | a link or a share of one plan across years — the old plan is a record of what happened, and editing next year's must not change it |
