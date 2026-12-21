# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every almanac is a node of its own beneath the app's `almanacs` node, and its recipes attach to that node. One person holds `admin` on their own almanac node and nobody else holds anything there, so each person's almanac is theirs alone: no grant is ever made on the `almanacs` node itself, since a grant there would cascade into every almanac beneath it. A person who administers the workspace holds no grant and reaches every almanac, which is how the app's owner sees the whole notebook.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a keeper and their own almanac | a grant: the keeper holds `admin` on their own almanac node | co-ownership — an almanac belongs to one person; there is nobody to share it with in this round |
| two keepers and each other's almanacs | no grant at all: each almanac is its own node, granted to its keeper alone | a grant on the shared `almanacs` node — it would cascade and let every keeper read every almanac |
| passing an almanac down to grandchildren (later) | not built yet; when it comes it is a grant of `read` (or a copy) on one almanac node, which the per-almanac node already allows | co-ownership — a grandchild receiving a recipe must not gain the right to edit or delete the original |
