# org-tree-client-shape: what a tab is sent for the org tree, and what it costs the tab to use it

**Question.** `tasks/archive/nebula-org-tree-keeps-its-history.md` makes each node, edge and grant a resource in `Snapshots`. Should a tab then keep receiving the whole tree as one object, as today, or hold the tree as live queries of those resources and build the tree it crawls itself? Larry asked on 2026-11-27, weighting reuse of the query machinery above the cost of rare tree changes.

**Answers.** Measured in Node 24 on 2026-11-27, with `@lumenize/structured-clone`'s `stringify` and `diff`, the encoding and the patch the wire uses. Byte figures are raw / `deflateRaw` of one message, the lower bound of what `permessage-deflate` saves.

- **Every change costs a few hundred bytes as a query push, where today it resends the whole tree.** At 10,000 nodes today's push is 2.16 MB (758 KB deflated) for any change. One live query of nodes sends 350 to 650 bytes (200 to 380 deflated).
- **A hand-built diff of the whole tree (fast-follow Item 14) is smaller still, about 100 to 230 bytes,** but it is a mechanism of its own, and needs the order column that item considers. A query push is two to five times its size and needs nothing new.
- **A tab applies a query push in about 10 µs, where today it rebuilds its view of the tree in about 19 ms,** on every change at 10,000 nodes.
- **The first load costs more.** At 10,000 nodes: today 2.16 MB (758 KB deflated); one query of nodes 5.1 MB (1.06 MB deflated); three queries 11.1 MB (2.29 MB deflated). Each row carries the `meta` every snapshot carries, which is most of the difference.
- **One row per node, with its parents and grants in its value, beats a row per node, edge and grant on every measure but one.** Half the first load, about two thirds the build time, and the same or smaller pushes. A revoke is the exception: under three queries it is a `null` of about 220 bytes, under one it is a patch of the node of about 390.

## Method

`scripts/sizes.ts`, run with `npx tsx experiments/org-tree-client-shape/scripts/sizes.ts`. It imports `@lumenize/structured-clone` and `packages/resources/src/org-ops.ts` from the checkout, so it needs no install and is not a workspace.

- **The trees** are built from a seed: a node per person under the root granting them `admin` (one person per ten nodes), the rest under any node up to six deep, one in twenty with a second parent created before it, and three in ten with a grant to a random person. At 10,000 nodes that is 10,429 edges and 3,784 grants.
- **The shapes:**
  - **T, today:** `{ value: OrgTreeState }`, its Maps in primary-key order, as `#buildState` reads them.
  - **Tdiff:** `diff` of `OrgTreeState`, with the Maps in creation order so a new node appends.
  - **Q3:** three live queries, `_OrgNode`, `_OrgEdge` and `_OrgGrant`, each row a snapshot `{ value, meta }` with the `meta` every resource carries, `ontologyVersion` the fixed value `platform`.
  - **Q1:** one live query, `_OrgNode`, whose value is `{ slug, label, deleted, parents: string[], grants: { [sub]: tier } }`.
- **A push** is a `PushMessage` as `query-hash.ts` defines it: per query, each row that entered whole, each that changed as `diff`'s patches over its snapshot's encoding, `null` for one that left, and `previousValidFrom`.
- **A first load** is one `QueryPage` per query holding every row; real pages split at about 2 MB, which changes no total.
- **Build time** is the median of nine runs of parsing what arrived and building `buildOrgTreeView`'s view. **Apply time** is the median of 31 runs of applying one Q1 push to a held tree: patch the snapshot, put the node's parents and grants back, and move the view's two indexes for that node alone.

## Bytes per change, raw / deflated

At 10,000 nodes. The 100- and 1,000-node tables are in `results/sizes.log`; the push columns barely move with size, while T grows with the tree.

| Change | T, today | Tdiff | Q3 | Q1 |
|---|---|---|---|---|
| createNode | 2162398 / 757809 | 231 / 146 | 1141 / 423 | 645 / 383 |
| relabelNode | 2162231 / 757748 | 104 / 96 | 469 / 286 | 469 / 286 |
| setPermission, new | 2162336 / 757761 | 155 / 123 | 634 / 379 | 499 / 296 |
| setPermission, tier | 2162223 / 757719 | 140 / 111 | 457 / 274 | 499 / 301 |
| revokePermission | 2162111 / 757659 | 98 / 92 | 218 / 164 | 394 / 232 |
| addEdge, second parent | 2162302 / 757741 | 114 / 97 | 622 / 372 | 532 / 322 |
| reparentNode | 2162224 / 757715 | 207 / 137 | 678 / 409 | 493 / 296 |
| deleteNode | 2162223 / 757725 | 92 / 83 | 457 / 273 | 457 / 273 |

## First load and build

| Nodes | T, today | Q3 | Q1 | Build T / Q3 / Q1 (ms) |
|---|---|---|---|---|
| 100 | 20550 / 3972 | 107128 / 13628 | 50547 / 5238 | 0.20 / 0.46 / 0.32 |
| 1,000 | 215221 / 66062 | 1111584 / 186621 | 510663 / 83343 | 2.63 / 6.31 / 3.65 |
| 10,000 | 2162224 / 757718 | 11083571 / 2287805 | 5121895 / 1055615 | 18.7 / 42.2 / 26.7 |

## What it does not measure

- **A browser's reactivity.** Today `store.lmz.orgTree.value` is replaced whole on every change, so every `computed` over it runs again. A query's entries change one at a time. Not measured here.
- **`permessage-deflate` with its context kept across messages,** which compresses a stream of similar pushes further than one message alone.
- **The `meta` a snapshot carries on the wire.** `validTo` is always the end of time on a current row, and `typeName` is the query's own; leaving them off would shrink every list's first load, not only the tree's. That is a change to the query wire for every type, not tried here.
