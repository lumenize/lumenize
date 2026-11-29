# A time-series query aggregates a host's resources per tick and rolls them up through today's orgTree

**Status:** Pass 1, the design intent, first draft 2026-11-29 from a design conversation with Larry that day. Not yet read by him as a file, not reviewed, no phases. Not placed on the pre-alpha plan. It builds on [nebula-org-tree-keeps-its-history.md](nebula-org-tree-keeps-its-history.md) (§ *Relationships*). Larry decided the same day that everything runs and is kept on the host (D9, D10). An experiment that day settled what holds `values` (D11). No question is open.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused: `B` is something in today's code that stands in the way, `DI` an item of design intent, `C` a claim the design rests on that someone can check, `Q` an open question, and `D` a decision Larry made. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered, and an answered question's decision says `(was Q1)`.

## Objective

**A page asks for a chart by naming a cube definition, a root node of the orgTree, a start, and optionally an end. It gets back one aggregate per tick, covering every resource attached to the root or to any node under it in the tree as it stands today.**

A cell holds a few base aggregations, and everything else a chart shows is worked out from them when asked. The values `1, 2, 7, 7, 7` make this cell:

```ts
{ count: 5, sum: 24, sumSquares: 152, min: 1, max: 7,
  values: { 1: 1, 2: 1, 7: 3 } }   // each distinct value and how many times it occurred
// average = sum / count = 4.8; a percentile reads `values`; neither is stored
```

"The tree as it stands today" is the part the old Lumenize could not do well. Say the Payments unit moved from the Retail division to the Platform division in October. Platform's chart for the year shows Payments in every month, including the months before the move, and Retail's chart shows it in none.

## Context

**The original Lumenize was built around time-series charts, and [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md) keeps every resource's history so that Nebula can draw them.** Burn-down charts, time in state, and percentiles of cycle time are each an aggregation of every resource as it stood at each tick of a timeline. Larry built this before, as an OLAP cube and a set of calculators on top of it in [the old Lumenize](https://github.com/lmaccherone/Lumenize), with the ticks coming from [tzTime's Timeline](https://github.com/lmaccherone/tzTime). He decided on 2026-11-27 that reading the past in Nebula is a time-series query that takes a Timeline, with no separate "as of a moment" query.

**He held the rewrite until Temporal was available, and it now is.** Cloudflare Workers has it behind the `temporal` compatibility flag, on by default from compatibility date `2026-12-01`. Our pinned toolchain is older than the workerd that added the flag (B1).

**The cube's design changes in the rewrite, for reasons the old one taught.** The old cube stored every value of a cell in an array, stored each derived statistic beside it, and expanded the tree in memory from a path on each row. That design assumed a tree where a node has one parent, and Nebula's orgTree lets a node have several. It also fixed each row's place in the tree when the row was aggregated, and in production about 90% of requests wanted the past seen through the current tree instead.

The rest of this file says what a cell holds, how cells for many nodes become one chart, and what is still to be decided or measured.

## Goals

- **A chart sees the past through today's tree.** The old design fixed a row's ancestors when it was aggregated, so a unit that moved took none of its history to its new division.
- **A cell stays small however many values it has seen.** The old `values` array grew by one entry per value, and every percentile sorted it.
- **A tick in the past is computed once.** Nothing recalculates it when a later tick is added or when the tree changes.
- **A node reachable by two paths is counted once.** The old expansion assumed one parent per node.
- **A high percentile is accurate when there is enough data for it.** p99, p99.9 and beyond are what people read off a cycle-time chart, usually at one end only.

## Relationships

- **[nebula-org-tree-keeps-its-history.md](nebula-org-tree-keeps-its-history.md) comes first.** It puts each orgTree node in the host's `Snapshots` as a resource, which is what lets one query read the tree and the resources under it (C1).
- **The Timeline port is separate and can start any time.** tzTime's `Timeline` rewritten on Temporal has no dependency on the cube, and this task consumes it. It has no task file yet.
- **[on-hold/nebula-resource-history-r2.md](on-hold/nebula-resource-history-r2.md) would move old snapshots off a host.** A tick can only be computed while the snapshots it reads are still there. This task keeps all history on the host (D9), so that work must say how old ticks are computed before it moves any.

## Current state

Built already:

- **Snapshots with `validFrom` and `validTo`** in each host's `Snapshots`. A tick reads the one snapshot of each resource that was current at the tick's moment. Carried over unchanged.
- **Queries with filters and indexes**, from the query upgrade. A cube definition names one. Carried over, and whether a per-tick read can use the same indexes is to be checked.
- **The old Lumenize's cube, calculators and tests**, in CoffeeScript. Left behind as code. Kept as the reference answer: for any statistic both can compute exactly, the new cube must agree with the old on the same data (C4).

Missing:

1. A Timeline on Temporal (its own effort, above).
2. A cell type holding the base aggregations, with a merge operation.
3. A `values` structure that stays small and merges without losing accuracy.
4. A cube definition, and a way to name it that leaves the date range out.
5. The per-node, per-tick computation, and somewhere to keep its results.
6. The rollup over the nodes under a root in today's tree.
7. The calculators, reading cells instead of raw rows.

## Design intent

**DI1. A cell stores only what cannot be derived and what merges.** Those are `count`, `sum`, `sumSquares`, `min`, `max` and `values` (D1). Average, variance, standard deviation and percentiles are computed from them on request. Merging two cells adds the first three, takes the lesser `min` and the greater `max`, and merges `values`.

**DI2. `values` is a count per bucket, and merging adds the counts of matching buckets** (D2, D11).

- **While a cell is small, a bucket is one distinct value**, as in the cell above, and the counts are exact. A field the ontology types as an integer or an enum stays this way however large the cell grows.
- **Past a threshold of distinct values, a continuous field's counts convert to a DDSketch at 1%.** Its buckets are ranges whose width grows by a fixed ratio, so 41.7 hours and 42.1 hours share one, and any quantile read from it is within 1% of the true value. A value goes to the same bucket whether it arrives before or after the conversion, so a merge gives the same cell in any order (C2).
- **A magnitude below a floor counts as zero.** Without one, values near zero each take buckets of their own.
- **A cube definition can declare an origin for a measure**, such as 1000 for values that sit near 1000 and vary by 1. The sketch then holds each value's distance from the origin. Without it those values share one bucket, and the cell's `min` and `max` show that its percentiles cannot be told apart.

[experiments/values-sketch/RESULTS.md](../experiments/values-sketch/RESULTS.md) measured this against t-digest, deployed. There is no periodic recalculation to correct drift, because merging a DDSketch has none.

**DI3. Cells are kept per orgTree node, and a node's cell covers only the resources attached directly to it** (D4). A node with children holds nothing for them.

**DI4. A rollup is computed when asked, over a set of nodes** (D3). The request names a root. The current tree gives every node under it, as a set, so a node reached by two paths appears once. The answer for a tick is the merge of those nodes' cells for that tick. A node that has been deleted is not in today's tree, so its cells are left out (D5).

**DI5. A cube definition's name leaves out the date range** (D7). The name is a digest of what decides a cell's contents: the query, the dimensions and measures, and the Timeline's granularity, timezone, work days and holidays, since those decide where a tick begins and ends. The start and end of a chart arrive with each request. Two charts of the same definition over different ranges share every tick they have in common.

**DI6. A closed tick is computed on the first request that needs it, kept, and never computed again** (D8). A request finds which of its ticks are missing and computes only those. The last tick, whose period is still open, is not kept; it is a live query, as it was in the old Lumenize.

**DI7. Statistics served from closed ticks can be cached, and nothing invalidates the cache.** A rollup for a given definition, tick and set of nodes never changes (C3). A change to the tree produces a different set, which is a different key.

**DI8. Everything runs and is kept on the host, in pieces that can each move off it later** (D9, D10). No host is near a limit today, so nothing is split out now. The pieces are kept apart so that splitting one out later is a contained change:

- **Computing a cell** reads snapshots through one function, given a definition, a node and a tick. That function is what changes if old snapshots ever leave the host.
- **Keeping cells** is a store with two operations: read many by key, and write one. A key is the definition, the node, the tick, and the cell's combination of dimension values, such as `state: 'In Progress'`. A stored cell is never updated. One row holds one cell, since a Durable Object's SQLite caps a row at 2 MB. A companion Durable Object, Workers KV or R2 can later stand behind the same two operations.
- **A rollup** takes a set of nodes, reads their cells from the store, and merges them in code. No SQL statement joins the cells table to `Snapshots` or to the tree's rows.

The JSDoc on each piece says what would make it hard to move: a join across them, or a cell updated in place. Someone adding either is then doing it knowingly.

Claims to check:

- **C1.** Once the org-tree task lands, every resource of a host and every node of its orgTree is in that host's one `Snapshots`, so a cell for any node and tick is a query local to the host's Durable Object.
- **C2.** Merging per-node, per-tick cells gives quantiles within 1% of the exact answer, in any merge order, out to p99.999 where the data supports it. Measured for the DDSketch alone; a cell that converts from exact counts partway through a merge is argued and not yet run, so its test is a phase criterion.
- **C3.** A snapshot current at a closed tick's moment is never changed afterwards: only the server mints `validFrom`, and each is later than the last. The backlog's compaction row would fold old snapshots together, and it must then say what a tick computed after the fold reads.
- **C4.** On the old Lumenize's own test data, the new cube gives the same `count`, `sum`, `min`, `max`, and the same derived statistics wherever `values` is exact.

## Constraints

- **[ADR-004](../docs/adr/004-snodgrass-temporal-resources.md).** A tick reads history and writes none.
- **[ADR-003](../docs/adr/003-continuation-messaging.md).** If a request crosses Durable Objects, no node holds a reply open across the hop; the pieces come back by continuation.
- **[ADR-011](../docs/adr/011-iso-timestamps.md).** A tick is keyed by the ISO string of its start. Temporal types stay inside the computation.
- **[ADR-002](../docs/adr/002-structured-clone-everywhere.md).** A cell travels and is stored whole, so `values` can be a `Map` with number keys if that measures better than an object.
- **[ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)** does not bind: a host is per tenant, not global. A host's 10 GB still bounds what is kept on it.
- **`workflow.md` § *Dependencies*.** Each candidate for `values` is small enough to write here; none is installed.
- **`workflow.md` § *Toolchain bumps*.** B1 is a bump of the vitest-plugin triple, in its own commit.

Blockers in today's code:

- **B1.** The installed workerd is `1.20261001.1`, where `Temporal` is not defined and the `temporal` flag does not exist (probed 2026-11-29). The flag arrived in a later November release.

## Beyond this task

- ⚠️ Design consideration: **"the past through the window of the past."** A rollup that uses the tree as it stood at each tick is the same computation with a node set per tick. The set changes only when the tree does, so the ticks from one tree change to the next share one. Built only if asked for.
- ⚠️ Design consideration: **a cache of whole rollups**, keyed by definition, tick, and a digest of the sorted node ids (DI7). Merging costs about 10 µs per 250-bucket cell, so a 365-tick chart over 2,000 nodes is about 7 s of CPU with large cells and under 1 s with small ones. The cache may therefore be wanted in the first version; a measurement on real cells decides.
- ⚠️ Design consideration: **the same charts from R2.** If resource history ever moves to R2, that history is a fact table, and a chart could be a query over it with no cube. Larry expects it not to be cheaper, and pricing a year of daily ticks both ways would say.
- ⚠️ Design consideration: **a size cap on `values`.** With no cap, both ends of the distribution keep full accuracy and there is no "which end matters" setting. A cap, if a real field ever needs one, brings that setting with it.

## Open questions

None open. Q1 became D11, Q2 became D10, and Q4 became D9. Q3, the same charts from R2, moved to § *Beyond this task* once D9 kept history on the host.

## Decisions

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A cell stores `count`, `sum`, `sumSquares`, `min`, `max` and `values`; every other statistic is derived on request (Larry, 2026-11-29). | Storing average, standard deviation and percentiles in the cell, as the old cube did: they do not merge, and they can be derived. |
| D2 | `values` is counts per bucket in a structure that merges exactly. | A v-optimal histogram: its boundaries fit one batch of data, so merging drifts and needs periodic recalculation from all the data. |
| D3 | A rollup uses today's tree: the set of nodes under the root now, merged per tick. | The tree as it was at each tick, as the default: about 90% of the old system's requests wanted today's. |
| D4 | A node's cells cover only resources attached directly to it. | A node also holding its children's totals: a move in the tree would then change stored cells. |
| D5 | A deleted node's cells are left out of every rollup. | Counting them under the former parent: that is "the window of the past", added later if asked for. |
| D6 | Nothing is pushed up to ancestors when a resource is written. | Each node updating its ancestors' totals on write: reads are instant, but a move forces history to be recomputed. |
| D7 | The date range is not part of a cube definition's name; it arrives with each request. | A cube per chart range: two charts over different ranges would share nothing. |
| D8 | A closed tick is computed on first request and never again; the open tick is live. | Recomputing a range on each request. |
| D9 | All history stays on the host, and a missing tick is always computed there (Larry, 2026-11-29; was Q4). | Moving old snapshots to R2 now, or computing every definition's ticks ahead of a move: no host is near a limit, and DI8 keeps the later split contained. |
| D10 | The host computes cells from its own `Snapshots` and keeps them in a table of its own (Larry, 2026-11-29; was Q2). | A companion Durable Object per orgTree node: each would have to be sent the rows it aggregates. Workers KV or a companion per definition as the store: deferred behind DI8's two operations until a host's size calls for it. |
| D11 | `values` is exact counts per distinct value while a cell is small and always for integer and enum fields, and a DDSketch at 1% past a threshold, with a floor near zero and an optional origin per measure (Larry, 2026-11-29; was Q1). | t-digest: its answer changed with merge order, by about 1% at its best setting, so a rollup would depend on the order of its nodes. The REQ sketch: not run. |
