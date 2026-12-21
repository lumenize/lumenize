# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app has one node of its own, `almanacs`, made by the `onNewOntologyVersion` hook. Each person's almanac is a node beneath it, and that person alone holds `admin` there — so every recipe they write lives under their own node and nobody else reads it. There is no sharing today. The one exception is the workspace's admin, who holds no grant and may act anywhere; that is the platform's own rule, not a grant this app makes.

The tree is drawn so that a later request to pass an almanac down is one grant rather than a re-modelling: a recipe already remembers who wrote it and where it came from, and an almanac is already a node of its own, so handing one to a grandchild is a grant on that node.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: that person `admin` on their own node under `almanacs` | co-ownership — nobody shares an almanac today, and a second parent would hand out full admin to someone the keeper never named |
| the workspace admin and every almanac | no grant: the admin acts through the workspace's own admin bit | a grant on `almanacs` — an admin holds no grant by design, and a grant here would be a second copy of a permission the platform already enforces |
