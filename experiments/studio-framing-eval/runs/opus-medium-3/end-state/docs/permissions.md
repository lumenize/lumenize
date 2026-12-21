# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app names one node, `almanacs`. Every person's almanac is a node of its own beneath it, and its keeper holds `admin` there; every Entry of that almanac attaches to that node. Nobody holds anything on `almanacs` itself, so no keeper can read another's almanac. The workspace admin holds no grant and sees every almanac.

Passing an almanac down (planned, not built): each grandchild receives Grandma's entries as **copies** into their own almanac node. Each copy carries `writtenBy` and `cameFrom` in its value, which is provenance copied on purpose — it must stay true after the copy diverges, so it is not a reference.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a keeper and their own almanac | a node per almanac under `almanacs`, keeper `admin` on it | one shared node for everyone — any grant there would open every almanac |
| one keeper and another's almanac | nothing: no grant, no edge | read grants — the creator said nobody else looks in, for now |
| Grandma's almanac and a grandchild's (future) | copies of entries into the grandchild's own node, with `cameFrom` provenance | a second parent or a grant — each grandchild must own and change their copy freely, and Grandma's page must not change under them |
