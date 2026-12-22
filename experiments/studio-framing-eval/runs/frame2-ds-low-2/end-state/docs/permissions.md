# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Gigi Kaizen is one person's almanac, kept for its own sake. Every recipe and occasion attaches to the app's single node, `almanac`, and nobody else holds a grant on it: a person who opens the app sees their own almanac and nobody else's. The workspace's owner administers everything and holds no grant. Sharing is imagined for much later (an almanac inherited by the grandchildren), so no relationship has a shape yet.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| *the almanac and its keeper (today)* | no grant: the one member of the workspace owns it | a grant to a second person — there is nobody to share with yet; the inheritance piece decides this properly when it comes |
