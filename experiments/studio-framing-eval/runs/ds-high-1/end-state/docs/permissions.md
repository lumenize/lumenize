# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

One node per person sits under the app's node `almanacs`, and that person holds `admin` on their own node alone. Their almanac and every entry in it attach to that node, so a grant on it reaches the whole notebook and nothing of anyone else's. Nobody holds a grant on `almanacs` itself: a grant there would cascade into every person's almanac. Someone who administers the workspace holds no grant and reads everything, as the platform gives them; their own almanac attaches to `almanacs` directly, since they need no node of their own.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person `admin` on a node of their own under `almanacs` | attaching every almanac to `almanacs` itself — a grant there would hand one person every other person's notebook |
| one person's almanac and another person's | no grant at all: each notebook is private to its keeper | a grant or a second parent — the request said nobody shares for now, and handing an almanac down is a later feature that will copy entries, not open a notebook |
