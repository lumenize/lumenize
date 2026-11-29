# A time-series query aggregates a host's resources per tick and rolls them up through today's orgTree

**Status:** Pass 1, the design intent, written 2026-11-29 and read by Larry that day. Q7 is open, and waits on the design for migrating Stars. `/review-task` Stage 1 ran the same day and its gate is closed: D12 to D20 came from it, and this text was rewritten to match. Next is `/review-task` Stage 1 once more, since the rewrite changed the file's shape, and then phases. No phases are written before the build running in another session finishes. It is [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md)'s Item 28.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused: `B` is something in today's code that stands in the way, `DI` an item of design intent, `C` a claim the design rests on that someone can check, `Q` an open question, and `D` a decision Larry made. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered, and an answered question's decision says `(was Q1)`.

## Objective

**A page asks for a chart by sending a cube definition, a root node of the orgTree, and the ticks it wants. It gets back, for each tick, the aggregates over every resource attached to the root or to any node under it in the tree as it stands today.**

A few words carry the design, and the example below shows each:

- **A tick** is an instant. The chart shows what was true at that instant.
- **A dimension** is a field whose values split the answer, such as a Deal's `stage`.
- **A measure** is a numeric field that is aggregated, such as a Deal's `amount`.
- **A cell** is the aggregate for one tick and one combination of dimension values: a count, and for each measure a few base aggregations.

```ts
// A cube definition says what to count and measure. It names no node and no dates.
const definition = {
  typeName: 'Deal',
  filter: {},                 // which Deals count, in the query engine's filter language
  dimensions: ['stage'],
  measures: ['amount'],
};

// A request adds the root and the ticks. Midnight in New York on the first of two months:
const request = {
  definition,
  root: platformDivisionNodeId,
  ticks: ['2026-10-01T04:00:00.000Z', '2026-11-01T04:00:00.000Z'],   // or a Timeline
};

// The answer has one entry per tick, with one cell per value of `stage`.
[
  { tick: '2026-10-01T04:00:00.000Z', cells: [
    { stage: 'open', count: 5,
      amount: { sum: 24, sumSquares: 152, min: 1, max: 7, values: { 1: 1, 2: 1, 7: 3 } } },
    // one cell for each other stage that had a Deal at this tick
  ] },
  // the same for the second tick
]
// Five open Deals with amounts 1, 2, 7, 7, 7. Their average is sum / count = 4.8, and
// a percentile reads `values`. Neither is stored.
```

The names in the example are for illustration, and the phases pin them.

"The tree as it stands today" is the part the old Lumenize could not do well. Say the Payments unit moved from the Retail division to the Platform division in October. Platform's chart for the year shows Payments in every month, including the months before the move, and Retail's chart shows it in none.

## Context

**The original Lumenize was built around time-series charts, and [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md) keeps every resource's history so that Nebula can draw them.** Larry built this before, as an OLAP cube and a set of calculators on top of it in [the old Lumenize](https://github.com/lmaccherone/Lumenize), with the ticks coming from [tzTime's Timeline](https://github.com/lmaccherone/tzTime). He decided on 2026-11-27 that reading the past in Nebula is a time-series query, with no separate "as of a moment" query.

**The old Lumenize's calculators differ in shape, and this task delivers the first** (D12). `TimeSeriesCalculator` aggregates what was true at each tick: a burn-down, or a count of Deals in each stage at each month's end. `TimeInStateCalculator` answers one row per resource, and `TransitionsCalculator` counts events inside a period. Each of those needs a design of its own, on the cells and the merge this task builds. So this is built for that one calculator and is not a general OLAP cube: it has no hierarchy within a dimension and no totals across one. The cell, its merge and what holds a measure's values are the parts a later calculator would reuse (Larry, 2026-11-29).

**The cube's design changes in the rewrite, for reasons the old one taught.**

- The old cube kept every value of a cell in an array that grew by one entry per value, and every percentile sorted it.
- It stored each derived statistic beside the values, though each can be worked out from a few base aggregations.
- It expanded the tree in memory from a path on each row, which assumed a node has one parent. Nebula's orgTree lets a node have several.
- It fixed a row's ancestors when the row was aggregated. In production about 90% of requests wanted the past seen through the current tree.

**Most charts will have under 20 ticks** (Larry, 2026-11-29). Thirteen months and the current one is typical. A chart of several years drops to quarters, and weeks for a full year are rare. Costs below are judged at that size first.

**He held the rewrite until Temporal was available, and it now is.** Cloudflare Workers has it behind the `temporal` compatibility flag, on by default from compatibility date `2026-12-01`. Our pinned toolchain is older than the workerd that added the flag (B1).

The rest of this file says what a cell holds, how cells are filled from history without stalling the host, how cells for many nodes become one chart, and what is still to be decided.

## Goals

- **A chart sees the past through today's tree.** A unit that moved brings its whole history to its new division.
- **A node reachable by two paths is counted once.**
- **A cell stays small however many values it has seen.**
- **A tick is computed once.** Nothing recalculates it when a later tick is asked for or when the tree changes.
- **The host keeps serving other requests while a chart is being filled.**
- **A high percentile is accurate when there is enough data for it.** The p90 or p99 of the `amount` of open Deals at each tick is an example this task serves.
- **What nobody reads is deleted.** A chart tried once and abandoned does not stay in the Star.

## Relationships

- **[nebula-org-tree-keeps-its-history.md](nebula-org-tree-keeps-its-history.md) comes first.** It puts each orgTree node in the host's `Snapshots` as a resource, which is what lets the host read the tree and the resources under it from one store (C1).
- **The order of the work is the toolchain bump, the Timeline port, then this task.** The bump clears B1, and Larry will do it right before the wipe. The port rewrites tzTime's `Timeline` on Temporal. It turns a granularity, a timezone, work days, holidays and work hours into ticks. It has no task file yet and gets one when it starts.
- **This file owns what a time-series query reads.** [on-hold/nebula-resource-history-r2.md](on-hold/nebula-resource-history-r2.md) § *Reading the past: queries and time series* set out the same design on 2026-11-23, and the org-tree task's § *Beyond this task* points there. Both are repointed here when this file's phases are written.
- **Anything that removes or folds old snapshots must first compute, or refuse, the ticks that read them.** That binds the R2 offload in the on-hold file above, and the backlog's rows *Compaction* and *Progressive snapshot compression*. A fill is lazy, so a tick nobody has asked for yet would otherwise change without a sign.
- **Later tasks build on this one:** time in state, transitions, and the partial last tick (D16).
- **[conditions-to-watch.md](conditions-to-watch.md) has what to watch once this runs:** W4, W5 and W7.

## Current state

Built already:

- **`Snapshots`, with a row per version** carrying `validFrom` and `validTo`, keyed by `(resourceId, validFrom)`. Its index `idx_Snapshots_written` holds every version by `(typeName, validFrom)`, and each `@index` holds only current rows. Carried over unchanged.
- **The query engine's filter language.** A cube definition's `filter` is written in it. Adapted: a fill applies the filter to past versions, where a query applies it to current rows (C5).
- **`OrgTree.requirePermission`**, the orgTree's check. A rollup calls it. Carried over unchanged.
- **The old Lumenize's cube, calculators and tests**, in CoffeeScript. Left behind as code, and kept as the reference answer (C4).
- **Experiments, each deployed.** [values-sketch](../experiments/values-sketch/RESULTS.md) chose what holds a measure's values. [asof-index-cost](../experiments/asof-index-cost/RESULTS.md) found a read as of a far-past moment slow through any index on a field. [tick-fill](../experiments/tick-fill/RESULTS.md) priced the ways to fill ticks and to store cells.

Missing:

1. A Timeline on Temporal, which is its own effort (§ *Relationships*).
2. A cell, with a merge operation.
3. What holds a measure's values: exact counts that convert to a sketch, with a floor near zero.
4. A row per cube definition, named by a digest, with a keep-until date.
5. A fill that reads history by a seek or by a sweep, and runs in bounded steps.
6. A store for cells, and a marker for each filled tick.
7. A rollup over the nodes under a root, behind the orgTree's check.
8. The statistics derived from a cell: average, variance, standard deviation and percentiles.
9. The trigger for a measure whose percentiles cannot be told apart.
10. Deleting the cells of a definition past its keep-until date.

## Design intent

**DI1. A cell stores only what cannot be derived and what merges** (D1). That is a count, and for each measure `sum`, `sumSquares`, `min`, `max` and `values`. Average, variance, standard deviation and percentiles are computed from them on request. Merging two cells adds the counts and each measure's `sum` and `sumSquares`, takes the lesser `min` and the greater `max`, and merges `values`.

**DI2. `values` is a count per bucket, and merging adds the counts of matching buckets** (D2, D11, D19).

- **While a cell has few distinct values, a bucket is one value** and the counts are exact, as in the cell above. Story points of 1, 2, 3, 5, 8, 13 and 21 stay exact for good, since there are only seven.
- **An enum's counts are always exact,** since its values are declared.
- **Past a threshold of distinct values, a numeric measure's counts convert to a DDSketch at 1%.** Its buckets are ranges whose width grows by a fixed ratio, so 41.7 hours and 42.1 hours share one, and any quantile read from it is within 1% of the true value. A value goes to the same bucket whether it arrives before or after the conversion, so a merge gives the same cell in any order. The experiment measured that for the sketch alone. The conversion is argued and is tested in a phase (C2).
- **A magnitude below a floor counts as zero.** Without one, values near zero each take buckets of their own: data centred on zero took 1,186 buckets where cycle times took 536.
- **The threshold and the floor are constants of the cube's code, one value each for every host.** Changing either deletes every stored cell (DI13). The phases set both from a measurement.

**DI3. Cells are kept per orgTree node, and a node's cells cover only the resources attached directly to it** (D4). A node with children holds nothing for them. A resource's node at a tick is the `nodeId` of the snapshot that was current then, so a Deal moved into a unit in June counts under its old node at every tick before June. No write to a resource touches a cell (D6).

**DI4. A rollup is computed when asked, over a set of nodes** (D3). The request names a root. Today's tree gives every node under it as a set, so a node reached by two paths appears once. The answer for a tick is the merge of those nodes' cells for that tick.

- **A deleted node is not in today's tree, so its cells are left out** (D5). Deleting the Payments node removes Payments from every past tick of Platform's chart, along with any node that was only reachable through it. An undelete puts the node back in the tree, and its kept cells count again.
- **A deleted resource still counts at every tick before its delete.** Its node is still in the tree.

**DI5. A cube definition is named by a digest of its type, filter, dimensions and measures** (D7, D13). Ticks arrive with each request, as a Timeline or as a plain array of instants, and both come down to a list of instants. A cell depends on its instant and not on how the instant was chosen. So a monthly chart and a quarterly one of the same definition share every tick they have in common, and the same chart read in another timezone shares none.

**DI6. A tick whose instant has passed is filled on the first request that needs it, kept, and never filled again** (D8). A request finds which of its ticks are missing and fills only those. A fill computes a tick for every node of the host at once, and marks the tick filled for that definition. Under a filled tick, a node with no cell had nothing to count. A tick whose instant has not passed is not answered by this task (D16).

**DI7. A rollup for one definition, one filled tick and one set of nodes never changes,** while no old snapshot is moved or folded (C3). A change to the tree gives a different set of nodes, not a different answer for the same set.

**DI8. Everything runs and is kept on the host, in pieces that can each move off it later** (D9, D10). No host is near a limit today, so nothing is split out now. The pieces are kept apart so that splitting one out later is a contained change:

- **Computing cells** reads snapshots through one function, given a definition and a list of ticks. That function is what changes if old snapshots ever leave the host.
- **Keeping cells** is a store with two operations: read the cells for a definition, some ticks and a set of nodes, and write the cells one fill step produced. A stored cell is never updated. A stored row holds a tick's cells together, split to stay under the 2 MB that a Durable Object's SQLite allows a row. For a 14-tick chart that wrote 14 rows where a row per cell wrote 17,639, and it rolled up a whole host fastest. Its cost is that a rollup of a few nodes reads every node's cells, 41 ms where a seek per node took 11. A companion Durable Object, Workers KV or R2 can later stand behind the same two operations.
- **A rollup** takes a set of nodes, reads their cells from the store, and merges them in code. No SQL statement joins the cells to `Snapshots` or to the tree's rows.

The JSDoc on each piece says what would make it hard to move: a join across them, or a cell updated in place. [conditions-to-watch.md](conditions-to-watch.md)'s W4 says when a host's cells are large enough to move.

**DI9. A fill runs in bounded steps, and reads history by a seek or by a sweep** (D14, D15).

- **Each step is its own invocation.** It does a bounded amount of work, stores what it finished, schedules the next step and returns. Requests that arrived meanwhile run between steps. The request that started the fill is answered by continuation when its ticks are filled ([ADR-003](../docs/adr/003-continuation-messaging.md)).
- **A step holds nothing in memory for the next one.** It reads the definition from its row (DI11) and its progress from storage.
- **When few ticks are missing, a step seeks.** For each resource of the type it reads the version at the tick through the primary key. That cost 45 to 100 ms a tick for 2,000 resources, whatever the depth of history. A chart read again a month later needs one new tick, and this is its case.
- **When many ticks are missing, the fill sweeps.** It reads every version of the type once and adds each to every tick it spans, at about 3.4 µs a row, however many ticks. A step sweeps one slice of resources and stores that slice's cells as rows of their own. Cells merge, so slices need no rewriting, and the tick is marked filled when the last slice lands.
- **The seek and the sweep crossed at about 4 ticks on a 40,000-row host and about 15 on a 400,000-row one.** The phases set the count that chooses.
- **Every fill statement names the index it reads through.** Left to choose, SQLite found current rows through the index over every version, and the same seek ran 35 to 45 times slower.

**DI10. A rollup requires `read` at its root** (D17). The host calls the orgTree's check on every request, before any cell or kept rollup is read. A grant on a node reaches everything beneath it and a lower node can only grant more, so `read` at the root covers every node the rollup merges (C6). Cells are filled and kept without regard to who asked, as an index is. Someone granted `read` at a division today sees its history from before the grant, which is today's tree and today's grants applied to the past.

**DI11. The host keeps one row per cube definition** (D18). The row holds the definition's full parameters and a keep-until date.

- **The definition arrives with the request,** so a chart is made or changed with no build.
- **The keep-until date is the read time plus twice the widest spacing between the ticks asked for.** A chart of monthly ticks is kept two months past its last read, and a weekly one two weeks.
- **A read rewrites the date only when the stored one is more than about a day behind,** so recording reads costs at most one row written per definition per day.
- **A definition past its date has its row, its cells and its tick markers deleted,** in bounded steps started from `onStart`. A later request for it fills again from history.

**DI12. The host says when a measure's percentiles cannot be told apart** (D20). Values near 1000 that vary by 1 all land in one bucket of the sketch, so every percentile returns nearly the same number. When a rolled-up cell that has become a sketch occupies only a handful of buckets, the host logs it with the definition, the measure and the cell's mean, standard deviation, `min` and `max`, and the answer marks that cell's percentiles. The check runs once per tick on the rolled-up cell. Count, sum, average, `min` and `max` are unaffected.

**DI13. Deleting every cell of a host is always safe.** Cells, tick markers and kept rollups are worked out from `Snapshots`, which D9 keeps whole, and the next request fills what it needs. So a change to the threshold, the floor or the cube's code deletes them all and needs no rule of its own for what to keep.

Claims to check:

- **C1.** Once the org-tree task lands, every resource of a host and every node of its orgTree is in that host's one `Snapshots`.
- **C2.** Merging per-node cells gives quantiles within 1% of the exact answer, in any merge order, out to p99.999 where the data supports it. Measured for the DDSketch alone, at worst 0.97% off and identical across three merge orders. A cell that converts from exact counts partway through a merge is argued and not yet run.
- **C3.** No snapshot is written with a `validFrom` earlier than an instant that has already passed. Only the server mints `validFrom`, each later than the last. The backlog's *Bulk demo-data load* row plans the one exception, a load of chosen `validFrom`s into an empty Star, which has no filled tick to contradict.
- **C4.** On the old Lumenize's own test data, the new cell and rollup functions give the same `count`, `sum`, `min` and `max`, and the same derived statistics wherever `values` is exact. This is checked on those functions directly, since no path loads past-dated snapshots into a host. A scenario that writes over real time proves the host's path.
- **C5.** The query engine's compiled filter can be applied to a past version of a resource, and not only to current rows.
- **C6.** A grant on a node applies to every node beneath it, and no lower node can hold less, as `access-control.md` states of the orgTree.

## Constraints

- **[ADR-004](../docs/adr/004-snodgrass-temporal-resources.md).** A fill reads history and writes none.
- **[ADR-003](../docs/adr/003-continuation-messaging.md).** No node holds a reply open across a hop, and a fill's answer arrives by continuation.
- **[ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md) and [ADR-008](../docs/adr/008-full-org-tree-visibility.md).** The orgTree's check is the one gate on a rollup, and nothing about the tree is hidden from a member.
- **[ADR-011](../docs/adr/011-iso-timestamps.md).** A tick is keyed by the ISO string of its instant. Temporal types stay inside the Timeline.
- **[ADR-002](../docs/adr/002-structured-clone-everywhere.md).** A cell travels and is stored whole, so `values` can be a `Map` with number keys. The experiment found no speed reason to prefer a `Map` or a plain object.
- **[ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)** does not bind: a host is per tenant, not global. A host's 10 GB still bounds what is kept on it.
- **`durable-objects.md`.** No state is held on the instance between invocations, which is why a fill step reads its progress from storage.
- **`workflow.md` § *Dependencies*.** The sketch is written here, and nothing is installed.
- **The milestone.** This is fast-follow work. Its tables are new and change no stored shape, so nothing here rides the wipe.

Blockers in today's code:

- **B1.** The installed workerd is `1.20261001.1`, where `Temporal` is not defined and the `temporal` flag does not exist (probed 2026-11-29). Clearing B1 is a bump of the vitest-plugin triple (`workflow.md` § *Toolchain bumps*), and that bump's commit also says whether Temporal comes by the flag or by a later `compatibility_date`. B1 binds the Timeline port as well.

## Beyond this task

- ⚠️ Design consideration: **the partial last tick** (D16). The host subscribes to a query of its own and keeps the running value in a resource, and the page subscribes to that resource.
- ⚠️ Design consideration: **time in state and transitions,** the other two calculators (D12). Cycle-time percentiles come from time in state.
- ⚠️ Design consideration: **a cache of whole rollups** (D21), keyed by definition, tick and a digest of the sorted node ids. DI7 says its entries never go stale. [conditions-to-watch.md](conditions-to-watch.md)'s W7 says when to build it.
- ⚠️ Design consideration: **the summary metrics and projections** the old `TimeSeriesCalculator` computed across ticks. They read this task's answer and need no new cells.
- ⚠️ Design consideration: **"the past through the window of the past."** A rollup that uses the tree as it stood at each tick is the same computation with a set of nodes per tick. The set changes only when the tree does, so the ticks from one tree change to the next share one. Built only if asked for.
- ⚠️ Design consideration: **a per-measure origin.** A cube definition could say "measure this relative to 1000", and the sketch would hold each value's distance from it. It waits for a real measure that trips DI12.
- ⚠️ Design consideration: **a size cap on a sketch.** A capped DDSketch gives up its lowest buckets first or its highest, so a cap brings a setting for which end of the distribution matters. With no cap both ends keep full accuracy. The largest sketch measured was 1,186 buckets.
- ⚠️ Design consideration: **skipping a tick when nothing changed.** One seek in `idx_Snapshots_written` says whether any version of the type was written between two ticks. If none was, the later tick's cells are the earlier one's.
- ⚠️ Design consideration: **the same charts from R2** (was Q3). If resource history ever moves to R2, that history is a fact table, and a chart could be a query over it with no cube. Larry expects it not to be cheaper.
- ⚠️ Design consideration: **guidance for the coding agent.** Prefer moving a node over moving its resources, so history follows. Prefer a state field over deleting a node for finished work, so its history stays in charts.

## Open questions

Q5, a cache of whole rollups, became D21. Q6, whether a stored row is one cell or a tick's cells together, was answered by measurement and is in DI8.

**Q7. How does a fill read a snapshot written under an older ontology version?** A snapshot records its `ontologyVersion`, and a field may have been renamed or retyped since. Larry's direction (2026-11-29) is that such a snapshot is migrated before it is aggregated, by a call to a facet and a write. Every fill strategy needs the fields of the same snapshots, those current at some requested tick, so migration does not favour one strategy. Migrating Stars is not built, so this waits on that design, in [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md)'s Item 4. Its candidate mechanism saves a migrated resource as a new snapshot and keeps the old one, so a past tick would still meet the old version.

## For the phases

Not phases. A list of what the design has already promised a phase will carry, kept here so none is lost:

- A test that a cell converting from exact counts partway through a merge gives the same cell in any order (C2).
- A check that every fill statement names its index, by its query plan (DI9).
- A narrow audit that fails on a statement naming both the cells and `Snapshots`, or an update of a stored cell (DI8).
- A scenario in which other requests are answered while a long fill runs (DI9).
- The log lines that [conditions-to-watch.md](conditions-to-watch.md)'s W4, W5 and W7 read.
- The edits to other files that § *Relationships* names: the on-hold R2 file's section, the org-tree task's pointer, and the backlog's rows *Current-state aggregations have no design*, *Compaction* and *Progressive snapshot compression*.
- A sentence in `docs/vision/strategy.md` § *The substrate, in plain English* that kept history also answers how something changed over time.

## Decisions

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A cell stores `count`, `sum`, `sumSquares`, `min`, `max` and `values`; every other statistic is derived on request (Larry, 2026-11-29). | Storing average, standard deviation and percentiles in the cell, as the old cube did: they do not merge, and they can be derived. |
| D2 | The requirement on `values`: counts per bucket, in a structure whose merge is exact. D11 names the structure. | A v-optimal histogram: its boundaries fit one batch of data, so merging drifts and needs periodic recalculation from all the data. |
| D3 | A rollup uses today's tree: the set of nodes under the root now, merged per tick. | The tree as it was at each tick, as the default: about 90% of the old system's requests wanted today's. |
| D4 | A node's cells cover only resources attached directly to it. | A node also holding its children's totals: a move in the tree would then change stored cells. |
| D5 | A deleted node's cells are left out of every rollup. | Counting them under the former parent: that needs the tree as it stood at each tick, which § *Beyond this task* holds as "the window of the past". |
| D6 | Nothing is pushed up to ancestors when a resource is written. | Each node updating its ancestors' totals on write: reads are instant, but a move forces history to be recomputed. |
| D7 | The date range is not part of a cube definition's name; it arrives with each request. D13 extends this to everything about the ticks. | A cube per chart range: two charts over different ranges would share nothing. |
| D8 | A tick whose instant has passed is filled on first request and never again. D16 sends the open tick to another task. | Recomputing a range on each request. |
| D9 | All history stays on the host, and a missing tick is always computed there (Larry, 2026-11-29; was Q4). | Moving old snapshots to R2 now, or computing every definition's ticks ahead of a move: no host is near a limit, and DI8 keeps the later split contained. |
| D10 | The host computes cells from its own `Snapshots` and keeps them in a table of its own (Larry, 2026-11-29; was Q2). | A companion Durable Object per orgTree node: each would have to be sent the rows it aggregates. Workers KV or a companion per definition as the store: deferred behind DI8's two operations until a host's size calls for it. |
| D11 | `values` is exact counts per distinct value while a cell is small, and a DDSketch at 1% past a threshold, with a floor near zero (Larry, 2026-11-29; was Q1). D19 says which fields stay exact, and D20 defers the origin per measure this row first included. | t-digest: its answer changed with merge order, by about 1% at its best setting, so a rollup would depend on the order of its nodes. The REQ sketch: not run. A sketch from the first value: a small cell is no smaller as a sketch than as its values, and exact counts agree with the old Lumenize (C4). |
| D12 | This task delivers the per-tick calculator, the old `TimeSeriesCalculator`: what was true at each tick. Time in state and transitions are later tasks on the same cells and merge (Larry, 2026-11-29). | All three calculators here: time in state returns a row per resource and transitions count events in a period, so each needs design the per-tick cube does not give. |
| D13 | Ticks arrive with each request, as a Timeline or a plain array of instants, and a cell is keyed by its instant. A cube definition's name covers the query, the measures and the dimensions (Larry, 2026-11-29). | The Timeline's granularity, timezone and work days in the name: a cell depends on its instant alone, so a daily and a weekly chart would share nothing for no reason. |
| D14 | A fill runs in bounded steps, each its own invocation that stores complete pieces, so the host serves other requests between steps (Larry, 2026-11-29). | One long synchronous fill: nothing else reaches the host until it ends. Awaiting a timer inside one invocation: it holds the host awake and its CPU limit keeps counting. |
| D15 | A fill seeks each resource's version per tick when few ticks are missing, and sweeps history once in slices when many are. Both name the index they read through (Larry, 2026-11-29). [experiments/tick-fill/RESULTS.md](../experiments/tick-fill/RESULTS.md) has the costs and where the two cross. | The sweep alone: a second or more of CPU to add one tick on a large host. A scan per tick, or an index over every version: both measured slower. |
| D16 | The partial last tick is another task. There the host subscribes to a local query and keeps the value in a resource, and the page subscribes to that resource (Larry, 2026-11-29). This task answers closed ticks only. | Computing the open tick in this task. |
| D17 | A rollup requires `read` at its root, checked through the orgTree check on every request before any cell or cached rollup is read. Cells are filled and kept without regard to who asked (Larry, 2026-11-29). | A check per node: a grant on a parent reaches every descendant and a lower node can only grant more, so `read` at the root already covers every node beneath it. |
| D18 | A cube definition arrives with the request. The host keeps one row per definition, holding its full parameters and a keep-until date: the read time plus twice the widest tick spacing asked for. A read rewrites that date only when the stored one is more than about a day behind, and a definition past its date has its cells deleted, in bounded steps from `onStart` (Larry, 2026-11-29). | Definitions declared in app source: every chart tweak would need a build. A last-read time written on every read: a row write costs about a thousand times a row read. |
| D19 | For every numeric measure the threshold of distinct values alone decides when exact counts become a sketch. An enum's counts stay exact always, since its values are declared (Larry, 2026-11-29). This revises D11, which named an integer type. | Integer fields always exact: the ontology has one numeric kind, and a wide-range integer such as cents would grow the counts without bound. |
| D20 | When a rolled-up cell that has become a sketch occupies only a handful of buckets, the host logs it with the definition, the measure and the cell's mean, standard deviation, `min` and `max`, and the answer marks that cell's percentiles as not to be trusted. The check runs once per tick on the rolled-up cell (Larry, 2026-11-29). A per-measure origin waits in § *Beyond this task* for a real measure that trips this. | A test on standard deviation over mean: variance from sum and sum of squares loses its precision in exactly this case. The origin now: its only consumer is a synthetic distribution. |
| D21 | The first version keeps no cache of whole rollups; every view merges its nodes' cells again (Larry, 2026-11-29; was Q5). | A cache keyed by definition, tick and node set: an uncached rollup of a 14-tick chart took 41 ms of CPU over 400 nodes and never more than about 110 ms, so the cache's table and writes buy little at the size most charts have. |
