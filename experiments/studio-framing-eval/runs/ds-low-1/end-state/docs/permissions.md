# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

**Each person has their own almanac.** The app has one node of its own, `almanacs` (id `ALMANACS_NODE_ID` in `src/ontology/index.ts`), which is a shelf and nothing more. Beneath it sits one node per person — that node *is* their almanac, and every `Entry` they write attaches to it. A person holds `admin` on their own almanac node, so nobody else can read or change it unless they are given a grant there.

Nobody shares yet. When a recipe is handed on, the page writes a copy into the recipient's own almanac (the "Write it into my almanac" button), and the copy keeps who wrote it (`writtenBy`) and where it came from (`cameFrom`), so provenance travels with it. That is a copy, not a share: the original stays in its owner's almanac, untouched.

The app's owner administers the workspace and holds no grant at all, so they read every almanac and may make one of their own.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a keeper and their own almanac | a node per person under `almanacs`, with `admin` for that person | one shared `almanac` node for the household — each person's almanac is their own, and a later hand-on is a copy into the recipient's almanac, never a shared notebook |
| a keeper and another keeper's almanac | nothing — no grant, no second parent | a grant of `read` or `write` — nobody shares yet; a second parent would give both parties `admin` over one almanac, which is not what handing a recipe on means |
| the app's owner and every almanac | no grant — the owner administers the workspace | an explicit `admin` grant on each almanac node — a workspace admin already holds effective admin everywhere and appears in no node's grants |
