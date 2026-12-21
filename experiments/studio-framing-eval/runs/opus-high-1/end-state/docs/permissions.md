# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app's node `almanacs` sits under the root, and each person's almanac is a node of its own beneath it, holding that person's `admin` grant. Every Entry attaches to its almanac's node, so a person reads and writes only their own pages. Nobody holds a grant on `almanacs` itself, so nobody reaches another person's almanac — except whoever administers the workspace (Abby, standing in for the owner), who holds no grant and may open every almanac. When passing things down arrives, it will copy pages from one almanac node into another, each copy remembering where it came from; no grant on someone else's almanac is needed for that.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| A keeper and their own almanac | a node per almanac under `almanacs`, the keeper `admin` on it | one shared node for everyone — every keeper would read every almanac, and almanacs are private |
| One keeper and another keeper's almanac | nothing: no grant, no edge | a `read` grant — nobody shares in this first round |
| The app's owner (Abby) and every almanac | scope admin, no grant | an `admin` grant on `almanacs` — the owner already administers the workspace, and a grant would be a second record of the same thing |
| Passing an almanac down (later) | copies into the receiver's own almanac, each recording who wrote it and where it came from | a second parent — the grandchild would co-own Grandma's pages and could change them |
