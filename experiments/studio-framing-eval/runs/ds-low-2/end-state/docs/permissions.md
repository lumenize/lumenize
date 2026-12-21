# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Gigi Kaizen is one person's notebook, so there is nothing to share and no relationship between two people to decide. The app has a single node of its own, `almanac`, made by the `onNewOntologyVersion` hook; every entry attaches to it. The one persona, `gigi`, administers the workspace itself, so she reads and writes every entry without a grant of her own.

If a second person ever joins — someone reading the almanac, or a partner adding recipes — that is a new relationship to decide here: a grant on `almanac` for a reader, or a node per person if each keeps their own. It is not decided yet.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| *the keeper and her own almanac* | no sharing: `gigi` administers the workspace and writes at `almanac` directly | a grant on `almanac` — a grant is for someone who is not the owner, and she is the owner |
