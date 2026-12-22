# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

An almanac is **one person's own, private to them**. There is nothing to share yet, so the tree is as flat as it can be: the app has one node of its own, `almanac`, made by the `onNewOntologyVersion` hook, and every recipe attaches there. The person who keeps the almanac administers the workspace, so they hold no grant and may do everything.

When a second person exists — the grandchild who receives Grandma's recipes — the tree gains a node per person beneath `almanac`, and each recipe attaches to its author's node. That is the piece *Handing an almanac down*, and it is deliberately not drawn before there is anyone to share with.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| Gigi and her own recipes (now) | no grant at all: every recipe attaches at the app's node `almanac`, and she administers the workspace | a node per person — there is one person, and a node per person exists to keep two people's recipes apart |
| Grandma and a grandchild, later | a node per person under `almanac`; a recipe handed down is copied into the grandchild's node, keeping who wrote it and where it came from | a grant of `read` on Grandma's node — a grandchild receives the recipes into their own almanac, to cook and change, not to look at |
