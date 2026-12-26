# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

This app is one person's recipe book. There is one node of the app's own, `recipes`, made by the `onNewOntologyVersion` hook, and every recipe is created under it. The person who keeps the recipes is the workspace's owner and holds no grant: whoever administers the workspace may read and change everything in it, and no node or grant takes that away. So the recipes are private to her in the sense that nobody else is granted them — and anyone she later makes an admin of the workspace can read them too. No grant sits on the root.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| the recipe keeper and her recipes | no grant: one app node `recipes`, and the owner administers the workspace | a grant on the root — it would cover every chat in the app too, and nothing needs it |
| a recipe and the person she sends its PDF to | no sharing in the app: the PDF leaves the app as a printed page | a read-only grant on the recipe — she sends a page, not access to her book |
