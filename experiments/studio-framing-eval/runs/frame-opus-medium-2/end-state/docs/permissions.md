# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every almanac is a node of its own under the app's `almanacs` node. Its keeper holds `admin` on it, and the Almanac record (settings such as hemisphere) and every Recipe entry hang on that node. Nobody else holds anything there in the first piece. The workspace's admin reaches every almanac by their admin token, not by a grant. Passing an almanac down later will make new entries in each grandchild's own almanac, so no sharing is needed for it either.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| A keeper and their own almanac | a node per almanac, keeper `admin` on it | one shared node for everyone — each almanac must be private |
| Keepers and each other's almanacs | nothing shared in the first piece | a grant or co-ownership — the person asked for no sharing yet |
