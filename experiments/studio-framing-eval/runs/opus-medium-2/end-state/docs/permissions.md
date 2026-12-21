# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app's code names one node, `almanacs`. Each person's almanac is a node of its own beneath it, and its keeper holds `admin` there; the Almanac record (name, hemisphere) and every Recipe attach to that node. Nobody holds a grant on `almanacs` itself, so no keeper can see another's almanac. The workspace admin holds no grant and can open every almanac. Passing an almanac down later (Grandma's recipes to each grandchild) will copy recipes into each grandchild's own almanac, each copy keeping its `author`, `origin` and `passedDownFrom`, so no sharing shape is needed for it yet.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| A keeper and their own almanac | a node per almanac under `almanacs`, keeper `admin` on it | one shared node for everyone — every keeper would read every almanac, and the creator asked for private almanacs |
| Two keepers | no relationship: neither holds anything on the other's node | any grant — no sharing in the first round, by the creator's choice |
