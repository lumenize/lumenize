# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

Write this when: the `define-the-cast` skill decides a relationship's shape, or a request would change who may see or edit something.

## The model

Every person's almanac is its own node under the app's `almanacs` node, and its keeper holds `admin` on it. Their recipes attach to that node, so nobody else can read them. Nothing is shared in this first round. The app's owner administers the workspace and can see every almanac.

Later, an almanac will be handed down (Grandma's recipes into each grandchild's almanac). The plan for that is to copy each recipe into the receiver's own almanac, with `handedDownFrom` pointing at the original and `author` keeping who wrote it. That way each grandchild owns and can change their own copy. This is a copy that deliberately does not follow the original, so no grant or second parent is needed for it. It is not built yet.

## Decisions

One row per relationship: the alternative rejected and why, so nobody re-litigates it.

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a keeper and their own almanac | a node per almanac under `almanacs`, keeper holds `admin` on it | one shared node for all recipes. Every keeper would read everyone's almanac |
| one keeper and another keeper's almanac | nothing: no grant, no edge (private) | any sharing. The creator said nobody shares in this first round |
| handing an almanac down (future) | copy each recipe into the receiver's almanac, with `handedDownFrom` and `author` kept | a grant or second parent on Grandma's almanac. The grandchildren should each own and change their own copy |
