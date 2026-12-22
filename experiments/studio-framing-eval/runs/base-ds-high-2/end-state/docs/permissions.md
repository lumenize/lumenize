# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every person keeps their own almanac and nobody shares in this first round. The app has one node of its own, `almanacs` (`ALMANACS_NODE_ID`), made by the `onNewOntologyVersion` hook. Each person's almanac is a node of its own beneath it, granted `admin` to that person alone, and every Entry they keep attaches to their almanac's node. A grant on a person's almanac node reaches everything beneath it, so one grant is the whole of their access — and a second person's almanac sits beside it, not inside it, so no grant ever reaches across.

Whoever administers the workspace holds no grant and may do everything; the page offers them the **Make my almanac** button, since an admin has no node of their own.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: `admin` to that person on the node made for their almanac, under `almanacs` | a shared `almanacs` node with everyone granted on it — that would let each person read every other person's almanac |
| the app's owner and everyone's almanacs | no grant: the owner administers the workspace and reaches every node through the admin bit | an `admin` grant on `almanacs` — a scope admin needs no grant, and a grant written for them would outlive the admin bit |
| passing an almanac down (not built yet) | not decided — nothing shares in this round | — |
