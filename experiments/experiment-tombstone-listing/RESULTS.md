# tombstone-listing: what it costs to list the resources of a type whose latest snapshot is a tombstone

**Question.** `tasks/archive/nebula-org-tree-keeps-its-history.md` adds a snapshots read that lists the deleted resources of a type: each resource whose latest snapshot is a tombstone, as that tombstone. No index names `deleted`, and `idx_Snapshots_written` holds every version of the type. Does the listing need a partial index over tombstones, and what does that index cost a write? The task file left this unmeasured as its claim C34.

**Answers.** Measured on a deployed Worker, 2026-11-29, in one object holding 10,000 `Deal` and 10,000 `Contact` resources, 10,000 changes of history on each type, and 100 Deals deleted.

- **Through `idx_Snapshots_written` the listing reads every version of the type: 20,375 rows and 104 ms of CPU for 100 results.** A type with nothing deleted costs the same, 20,002 rows and 106 ms, and that is nearly every listing a page opens.
- **Through a partial index over tombstones it reads 250 rows and takes 0.40 ms,** about 260 times less CPU. A type with nothing deleted reads no row and takes 28 µs.
- **The index adds one row written to a delete, and nothing to any other write.** A delete writes 3 rows without it and 4 with it. A create, an update and an undelete write the same with it as without.
- **SQLite picks the tombstone index by itself when it is there,** and falls back to `idx_Snapshots_written` when it is not.

So the snapshots read takes the partial index, `Snapshots(typeName, resourceId) WHERE deleted = 1`.

The sections below give the method, the two arms, what a write costs, what the listing costs with its plans, and what was not measured.

## Method

`experiment-tombstone-listing`, compatibility date 2026-10-01, wrangler 4.147.0, deployed only. It follows [`asof-index-cost`](../asof-index-cost/RESULTS.md), whose RESULTS.md has the reasons for each choice.

- **Each table is a copy of `Snapshots`** as `packages/resources/src/snapshots.ts` creates it, `WITHOUT ROWID` with primary key `(resourceId, validFrom)`, with the plane's own `idx_…_node` and `idx_…_written`, less the foreign key to `Nodes` that the org-tree build removes. `S_T` also carries the tombstone index, and `S_Z` does not. Indexes go on before the data.
- **Both tables sit in one object,** so both read arms run on one host. Both read arms read `S_T`, each naming its index, so they also read one table.
- **The data** is 20,000 resources, a `Deal` when its number is even and a `Contact` when odd. The first 20,000 writes create them, the next 20,000 each update one picked at random, alternating types, and 150 more delete and undelete Deals. A row is about 0.8 kB, and the object is 72.5 MB.
- **A delete writes a tombstone covering no time,** as the task file's design has it: the current row is closed at the delete's moment, and a row is inserted whose `validFrom` and `validTo` are both that moment, with `deleted` set and the value it deleted. An undelete inserts a row at a later moment and leaves the tombstone as it is.
- **The fixture makes a wrong listing show.** 120 Deals are deleted, 25 of those are undeleted, and 5 of the 25 are deleted again. So 100 Deals end deleted, 20 end undeleted, and the table holds 125 tombstones. A statement that lists every tombstone returns 125, and one that lists the first tombstone of each resource returns 120. The driver stops unless each listing returns 100 and all of them return the same rows.
- **CPU** is `cpuTimeMs` of the object's invocation in Workers Logs, joined by a `{ probe, seq }` line. A timed call runs one case `reps` times and nothing else, sized for about 250 ms. Each case ran five rounds in a new random order, and the table gives the median with the lowest and highest round. Every timed call joined, 30 of 30.

## The arms

The listing, for a type:

```sql
SELECT t.resourceId, t.nodeId, t.validFrom, t.recordedClaims, t.value
FROM S_T t INDEXED BY <the arm's index>
WHERE t.typeName = ? AND t.deleted = 1
  AND NOT EXISTS (SELECT 1 FROM S_T n WHERE n.resourceId = t.resourceId AND n.validFrom > t.validFrom)
ORDER BY t.resourceId
```

The `NOT EXISTS` is what makes a tombstone the resource's latest snapshot: no row of the resource opened after it. It is one read by primary key for each tombstone.

| Arm | Index the listing reads through |
|---|---|
| `idx_written` | `CREATE INDEX idx_S_T_written ON S_T(typeName, validFrom)`, the plane's own, which holds every version |
| tombstone index | `CREATE INDEX idx_S_T_tombstones ON S_T(typeName, resourceId) WHERE deleted = 1` |

The tombstone index orders a type's tombstones by resource id, the order a query's pages take, so a page after a cursor is a seek and the listing needs no sort.

## What a write costs

Rows written by each statement, ten of each write on each table, on a Deal and on a Contact. An update and a delete are shown as close + insert. All ten agreed in every cell, and the two types agreed.

| Write | Without the tombstone index (`S_Z`) | With it (`S_T`) |
|---|---|---|
| Create | 3 | 3 |
| Update | 1 + 3 | 1 + 3 |
| Delete | 1 + 2 | 1 + 3 |
| Undelete | 3 | 3 |
| A second delete | 1 + 2 | 1 + 3 |

- **A delete's insert writes 2 rows without the index:** the tombstone and its entry in `idx_…_written`. The tombstone's `validTo` is a moment, so it enters no index that is partial on current rows, which is one row fewer than a create or an update writes. That confirms the task file's C20.
- **With the index the tombstone's insert writes 3,** the one more row.

## What the listing costs

| Case | Results | rowsRead | CPU (median) | min – max |
|---|---|---|---|---|
| Deals, through `idx_written` | 100 | 20,375 | 104 ms | 99 – 108 ms |
| Deals, through the tombstone index | 100 | 250 | 402 µs | 354 – 512 µs |
| Deals, no index named, on the table without the tombstone index | 100 | 20,375 | 108 ms | 99 – 111 ms |
| Deals, tombstone index, every tombstone, without the `NOT EXISTS` | 125 | 125 | 379 µs | 292 – 441 µs |
| Deals, tombstone index, a page of 50 after a cursor | 50 | 116 | 231 µs | 220 – 434 µs |
| Contacts, none deleted, through `idx_written` | 0 | 20,002 | 106 ms | 104 – 122 ms |
| Contacts, none deleted, through the tombstone index | 0 | 0 | 28 µs | 27 – 52 µs |

An empty invocation's `cpuTimeMs` was 0 ms at the median over 40 calls.

- **Through `idx_written` the cost is the type's history, whatever is deleted.** The walk opens the row behind every version of the type to read `deleted`, about 5 µs a row here, so a type with 100 deleted and a type with none cost the same.
- **Through the tombstone index the cost is the tombstones.** 250 rows read for 100 results is the 125 index entries and a read by key for each.
- **The test that a resource is still deleted is cheap.** Listing every tombstone without it took 379 µs for 125 rows, and listing with it took 402 µs for 100.

Plans:

- **Through `idx_written`:** `SEARCH t USING INDEX idx_S_T_written (typeName=?)`, the correlated `SEARCH n USING PRIMARY KEY (resourceId=? AND validFrom>?)`, and `USE TEMP B-TREE FOR ORDER BY`.
- **Through the tombstone index:** `SEARCH t USING INDEX idx_S_T_tombstones (typeName=?)` and the same correlated search, with no sort.
- **A page after a cursor:** `SEARCH t USING INDEX idx_S_T_tombstones (typeName=? AND resourceId>?)`.
- **No index named:** SQLite picked the tombstone index on `S_T` and `idx_S_Z_written` on `S_Z`.

## Not measured

- **A listing under a node.** The read lists a deleted resource where the node it was deleted from is beneath the query's node. That test reads `nodeId` from the tombstone's row, which the listing opens anyway to return its value, so it adds no row read.
- **Many tombstones of one resource.** A resource deleted and undeleted many times has a tombstone for each delete, and the listing reads all of them by key. The fixture has at most two.
- **The size of the index.** It holds one entry per tombstone, 125 here.

## The Worker

`experiment-tombstone-listing` stays deployed and waits for the periodic sweep of `experiment-*` Workers. Raw results are in `results/`.
