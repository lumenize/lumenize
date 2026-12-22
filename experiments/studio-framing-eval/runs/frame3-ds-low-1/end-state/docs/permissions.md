# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

One app node, `almanacs` (`ALMANACS_NODE_ID`), made by the `onNewOntologyVersion` hook. Each person's almanac is a node of its own beneath it, granted `admin` to that one person, and every entry they write attaches to their almanac's node. A grant reaches everything beneath its node, so one grant per person covers their whole almanac and nothing of anyone else's.

Passing an almanac down is a **grant**, not a second parent: Grandma keeps her almanac, and a grandchild is granted `read` on it. The grandchild sees Grandma's entries on their front page, read-only, opens one, and presses "Take it into my almanac" — which creates a NEW entry of their own in their own almanac, holding the recipe itself (what was learned) and who wrote it, in Learning, with their own empty lists under Preparing. The original is untouched, and the copy's `from` points back at it and `handedDown` is true. Nothing of Grandma's almanac is ever written by the grandchild, so a `read` grant is exactly the permission the relationship needs.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: that person `admin` on their own almanac node, under `almanacs` | co-ownership — there is no second party yet; nothing is shared between people |
| the app's owner and every almanac | no grant at all: an admin of the workspace holds effective admin everywhere and appears in no node's `grants` | a grant per almanac — it would have to be kept in step with every new almanac, and the host already lets an admin act anywhere |
| a grandchild and Grandma's almanac | a grant: the grandchild `read` on Grandma's almanac node, and `admin` on their own | a second parent — the grandchild would co-own Grandma's almanac and could edit or delete her entries; a `write` grant — the grandchild never edits Grandma's almanac, only takes a copy into their own |
