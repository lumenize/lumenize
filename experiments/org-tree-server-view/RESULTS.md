# org-tree-server-view: what the plane's in-memory view of the org tree buys, and what rebuilding it costs

**Question.** `OrgTree` keeps the whole tree in memory, rebuilt from storage after every write and on every start, and every permission check and every query's subtree reads it. Once the tree lives in `Snapshots` (`tasks/archive/nebula-org-tree-keeps-its-history.md`), is that view still worth keeping, or should those reads go to SQL? And what does rebuilding it cost from each storage shape? Larry asked on 2026-11-27.

**Answers.** Measured deployed on 2026-11-27, at 10,000 nodes (10,441 edges, 3,708 grants), in two objects (ORD, EWR), with 20,000 app resources and 10,000 tree changes of history beside the tree.

- **The view is read on the hot path, and there it is 75 to 200 times cheaper than SQL.** A permission check took 1 µs in memory and 0.15 to 0.21 ms by SQL. The root's subtree, which a query at the root needs on every read, push and catch-up, took 1.4 ms in memory and 109 ms by a recursive SQL walk. So the view earns its keep on every op, not only on the rare tree change.
- **Rebuilding the view from one row per node costs about 1.6 to 1.8 times today's rebuild.** Warm, 77 ms against today's 40 ms; cold, right after the instance was ended, 72 ms of CPU and 148 ms of wall against 46 and 126.
- **A row per node, edge and grant costs about 3.5 times today's,** 141 ms warm and 136 ms cold.
- **Reading through `idx_Snapshots_written`, which holds every version, costs more again,** 168 ms for one row per node and 260 ms for three, because the rebuild then opens every past version too. A partial index over the tree's current rows avoids that, at one more row written per tree write.
- **Rows written per tree change:** today 1 to 3; one row per node 4 for a create and 5 for any other change; a row per node, edge and grant 4 to 11 with the indexes its SQL walks need.

## Serving the tree to a tab (second run, 2026-11-27)

**Question.** Larry asked whether the host's in-memory view makes sending a tab the tree significantly cheaper than treating the tree as any other live query, which would be the only reason to keep the tree special for a client.

**Answers.** Measured deployed in the same objects and the same way, two objects at each size, every one of 240 calls joined. CPU is one send to one tab, encoded with `stringify` as Mesh encodes it.

- **A tab's first load costs about four times as much as a query read from SQL as today's whole tree from memory:** 185 to 194 ms against 44 ms at 10,000 nodes, and 16 to 18.5 ms against 3.2 at 1,000. Built from the view instead of read, the same query rows cost 80 ms at 10,000.
- **Every change after that costs about 400 times less as a query:** 0.09 ms and about 520 bytes against today's 39 ms and 2.16 MB, at either size, and today's cost is paid again for each subscribing tab.
- **So a tab is ahead with the query after about four tree changes,** against today's push, and the host could still answer the tree query's first read from its view, an optimization no client would see.

| One send to one tab | CPU ms, 1,000 nodes | CPU ms, 10,000 nodes | Bytes, 10,000 nodes |
|---|---|---|---|
| first load, today: whole `OrgTreeState` from memory | 3.16 | 43.8 | 2,157,594 |
| first load, query rows built from the view | 6.35 | 79.5 | 4,421,889 |
| first load, query read from SQL through `idx_S1_node` | 18.5 | 194 | 5,981,889 |
| first load, query read from SQL through `_cur` | 15.9 | 185 | 5,981,889 |
| a change, today: the whole tree again | 3.16 | 38.8 | 2,157,594 |
| a change, query: one node row's patch | 0.082 | 0.093 | 521 |

The SQL page is larger than the one built from the view because each row carries its real `meta`, the whole recorded claims included. `results/analysis-serve.md` holds the full output.

## Method

`experiment-org-tree-server-view`, compatibility date 2026-10-01, wrangler 4.147.0, deployed only, location hint `enam`. It follows [`asof-index-cost`](../asof-index-cost/RESULTS.md) and [`merge-patch-sql`](../merge-patch-sql/RESULTS.md), whose RESULTS.md give the reasons for each choice.

- **One object holds one tree three ways:**
  - **`T_*`:** today's `Nodes`, `Edges` and `Permissions`, as `OrgTree.#createSchema` makes them.
  - **`S3`:** a copy of `Snapshots` with a row per node (`_OrgNode`), per edge (`_OrgEdge`, at its child) and per grant (`_OrgGrant`, at its node).
  - **`S1`:** a copy of `Snapshots` with one row per node, whose value is `{ slug, label, deleted, parents, grants }`.
- **Each `S` table** has `Snapshots`' two indexes and a partial index over the tree's current rows (`_cur`). `S3` also has a partial index on an edge's `json_extract(value, '$.parent')`, which its subtree walk reads through. Each holds two `todo` rows per node at random nodes, and the same 10,000 changes, each a relabel or a grant's new tier, which close the row they change and open another.
- **The tree** is the seeded shape of `experiments/org-tree-client-shape`: a node per person under the root granting them `admin`, the rest up to six deep, one in twenty with a second parent, three in ten with a grant.
- **Rebuild** reads the tree's current rows, parses each value with `parse` from `@lumenize/structured-clone` as `snapshotOfRow` does, and builds the view, as `#buildState` and `buildOrgTreeView` do. `written` arms read through `idx_*_written`, `cur` arms through `_cur`.
- **Permission** checks 64 pairs of a node at depth four or more and a person, half granted at an ancestor and half anyone. The SQL arms walk up by key (`S1`) or through `idx_S3_node` (`S3`).
- **Subtree** counts the root's descendants and those of the person's node with the most (69). The SQL arm is a recursive CTE over `_OrgEdge`'s parent index. `S1` has no SQL arm: an index cannot hold the members of a JSON array, so finding a node's children there means reading every node.
- **CPU and wall** are `cpuTimeMs` and `wallTimeMs` of the object's invocation in Workers Logs, joined by a `{ probe, seq }` line, less the ping just before. A warm call runs one arm `reps` times for about 150 ms; five rounds in random order. A cold sample ends the instance first, then runs one rebuild. Every one of 340 calls joined.
- **Rows written** are the sql cursor's `rowsWritten` for one of each change, run once at the end.

## Tables

`results/analysis-10000.md` holds the full output.

| Warm, per rep | CPU ms (two objects) |
|---|---|
| rebuild, today's tables | 39.5 (38.7–40.3) |
| rebuild, S1 through `_cur` | 77.0 (71.0–83.0) |
| rebuild, S3 through `_cur` | 141 (134–147) |
| rebuild, S1 through `_written` | 168 (164–171) |
| rebuild, S3 through `_written` | 260 (257–262) |
| permission, view | 0.001 |
| permission, S1 by SQL | 0.146 (0.144–0.148) |
| permission, S3 by SQL | 0.208 (0.188–0.227) |
| subtree of the root, view | 1.42 (1.18–1.67) |
| subtree of the root, S3 by SQL | 109 (106–112) |
| subtree of 69 nodes, view | 0.004 |
| subtree of 69 nodes, S3 by SQL | 0.158 (0.146–0.170) |

| Cold rebuild, ten samples | CPU ms | Wall ms |
|---|---|---|
| today's tables | 45.5 | 126 |
| S1 through `_cur` | 71.5 | 148 |
| S3 through `_cur` | 136 | 212 |
| S1 through `_written` | 183 | 256 |
| S3 through `_written` | 262 | 351 |

| Rows written | today | S1 | S3 |
|---|---|---|---|
| createNode | 3 | 4 | 9 |
| setPermission, new | 2 | 5 | 4 |
| setPermission, tier | 1 | 5 | 5 |
| relabelNode | 1 | 5 | 5 |
| reparentNode | 3 | 5 | 11 |
| revokePermission | 1 | 5 | 5 |

## What it does not measure

- **A grant on a node with very many grants.** One row per node stores the whole grant map again at each change, so the root of a Star with 1,000 grants writes about 60 KB per change to it, where a row per grant writes one small row. Rows written are billed per row, not per byte, so what grows is storage, which history retention bounds.
- **A rebuild deferred until something needs it.** A cold object serving one permission check could walk SQL for 0.15 ms instead of rebuilding for 72 ms; a query's subtree still needs the view. `tasks/on-hold/wire-merge-patch-sync.md` § *Adjacent DAG optimization: lazy access-control reads* sketches it.

The Worker waits for Larry's sweep of `experiment-*` Workers.
