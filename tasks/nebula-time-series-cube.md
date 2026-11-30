# A time-series query aggregates a host's resources per tick and rolls them up through today's orgTree

**Status:** Pass 1, the design intent. `/review-task` Stage 1 ran twice on 2026-11-29, and every finding is applied, those Larry decided as D12 to D26. Q7 is open against the migration design. Phases are next, and none are written before the build in another session finishes. It is [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md)'s Item 28.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused: `B` is something in today's code that stands in the way, `DI` an item of design intent, `C` a claim the design rests on that someone can check, `Q` an open question, and `D` a decision Larry made. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered, and an answered question's decision says `(was Q1)`.

## Objective

**A page asks for a chart by sending a type, a filter, a list of metrics, a root node of the orgTree, and the ticks it wants. It gets back one row per tick with a number for each metric, computed over every resource attached to the root or to any node under it in the tree as it stands today.**

```ts
// The request. `metrics` is the old TimeSeriesCalculator's form.
const request = {
  typeName: 'Deal',
  filter: {},                              // which Deals count, in the query engine's filter language
  metrics: [
    { as: 'OpenCount', f: 'count', filterField: 'stage', filterValues: ['open'] },
    { as: 'Pipeline', field: 'amount', f: 'sum' },
    { field: 'amount', f: 'p90' },         // no `as`, so it is named amount_p90
  ],
  root: platformDivisionNodeId,
  ticks: ['2026-10-01T04:00:00.000Z', '2026-11-01T04:00:00.000Z'],  // midnight in New York
};

// The Deals. Two sit on the Platform division itself, with amounts 1 and 2. Three sit on the
// Payments unit under it, each with amount 7, and a fourth is opened there in October.
// All are open.

// What the host keeps: one cell per tick, node and value of `stage`, filled once.
// First tick
{ node: platformDivisionNodeId, stage: 'open', count: 2,
  amount: { sum: 3, sumSquares: 5, min: 1, max: 2, values: new Map([[1, 1], [2, 1]]) } }
{ node: paymentsUnitNodeId, stage: 'open', count: 3,
  amount: { sum: 21, sumSquares: 147, min: 7, max: 7, values: new Map([[7, 3]]) } }
// Second tick
{ node: platformDivisionNodeId, stage: 'open', count: 2,
  amount: { sum: 3, sumSquares: 5, min: 1, max: 2, values: new Map([[1, 1], [2, 1]]) } }
{ node: paymentsUnitNodeId, stage: 'open', count: 4,
  amount: { sum: 28, sumSquares: 196, min: 7, max: 7, values: new Map([[7, 4]]) } }

// What the host computes on each request and does not keep: the rollup. For each tick it
// merges the cells of every node under the root in today's tree.
{ tick: '2026-10-01T04:00:00.000Z', stage: 'open', count: 5,
  amount: { sum: 24, sumSquares: 152, min: 1, max: 7, values: new Map([[1, 1], [2, 1], [7, 3]]) } }
{ tick: '2026-11-01T04:00:00.000Z', stage: 'open', count: 6,
  amount: { sum: 31, sumSquares: 201, min: 1, max: 7, values: new Map([[1, 1], [2, 1], [7, 4]]) } }

// The answer, which is each metric read off the rolled-up cells.
[
  { tick: '2026-10-01T04:00:00.000Z', OpenCount: 5, Pipeline: 24, amount_p90: 7 },
  { tick: '2026-11-01T04:00:00.000Z', OpenCount: 6, Pipeline: 31, amount_p90: 7 },
]
```

The names in the example are for illustration, and the phases pin them. The words the rest of the file uses:

- **A tick** is an instant. The chart shows what was true at that instant.
- **A metric** is one named number per tick: a function `f`, such as `count`, `sum` or `p90`, over a field.
- **A measure** is a numeric field a metric aggregates. Here it is `amount`.
- **A dimension** is a field whose values split the cells, so a metric can filter or group by it. Here it is `stage`.
- **A cell** is what the host keeps for one tick, one node and one combination of dimension values: a count, and for each measure a few base aggregations.
- **The host** is the Star or Galaxy whose `Snapshots` are read. It is not the host of a URL.
- **A fill** computes a tick's cells from history. **A rollup** merges the cells of the nodes under a root into the answer.

"The tree as it stands today" is the part the old Lumenize could not do well. Say the Payments unit moved from the Retail division to the Platform division in October. Platform's chart for the year shows Payments in every month, including the months before the move, and Retail's chart shows it in none.

## Context

**The original Lumenize was built around time-series charts, and [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md) keeps every resource's history so that Nebula can draw them.** Larry built this before, as an OLAP cube and a set of calculators on top of it in [the old Lumenize](https://github.com/lmaccherone/Lumenize), with the ticks coming from [tzTime's Timeline](https://github.com/lmaccherone/tzTime). He decided on 2026-11-27 that reading the past in Nebula is a time-series query, with no separate "as of a moment" query.

**The old Lumenize's calculators differ in shape, and this task delivers the first** (D12). `TimeSeriesCalculator` aggregates what was true at each tick: a burn-down, or a count of Deals in each stage at each month's end. It served about 90% of the old system's uses, and time in state nearly all the rest (Larry, 2026-11-29). `TimeInStateCalculator` answers one row per resource, and `TransitionsCalculator` counts events inside a period. So this is built for that one calculator and is not a general OLAP cube: it has no hierarchy within a dimension and stores no totals across one. The cell, its merge and what holds a measure's values are the parts a later calculator would reuse.

**The cube's design changes in the rewrite, for reasons the old one taught.**

- The old cube kept every value of a cell in an array that grew by one entry per value. A cell here holds counts per bucket and stays small (DI2).
- It stored each derived statistic beside the values. A cell here stores only what cannot be derived (DI1).
- It expanded the tree in memory from a path on each row, which assumed a node has one parent. A rollup here merges a set of nodes, so a node with several parents counts once (DI4).
- It fixed a row's ancestors when the row was aggregated, and in production about 90% of requests wanted the past seen through the current tree. Cells here are kept per node, and the tree is applied when the chart is asked for (DI3, DI4).

**Most charts will have under 20 ticks** (Larry, 2026-11-29). Thirteen months and the current one is typical. A chart of several years drops to quarters, and weeks for a full year are rare. Costs below are judged at that size first.

The rest of this file says what a page asks for, what a cell holds, how cells are filled from history without stalling the host, how cells for many nodes become one answer, and what is still to be decided.

## Goals

- **A chart sees the past through today's tree.** A unit that moved brings its whole history to its new division.
- **A node reachable by two paths is counted once.**
- **A cell stays small however many values it has seen.**
- **A tick is computed once for as long as its cells are kept.** A later tick, or a change to the tree, recalculates nothing.
- **The host keeps serving other requests while a chart is being filled.**
- **A high percentile is accurate when there is enough data for it.** The p90 or p99 of the `amount` of open Deals at each tick is an example this task serves.
- **What nobody reads is deleted.** A chart tried once and abandoned does not stay in the Star.

## Relationships

- **[nebula-org-tree-keeps-its-history.md](nebula-org-tree-keeps-its-history.md) comes first, for what it does to deletes.** After it, a delete writes a tombstone that covers no instant, so a read of what stood at a tick needs no condition on `deleted` (C1). A deleted node leaves today's tree and an undelete brings it back, where today `nodesAtOrBelow` still lists a deleted node (C7).
- **The order of the work is Larry's: the toolchain bump, the Timeline port, migrations, then this task.** Nothing this task builds touches Temporal, since its host is sent instants. The port rewrites tzTime's `Timeline` on Temporal, to turn a granularity, a timezone, work days, holidays and work hours into instants. The port is written and parked in `packages/timeline/` until the bump lets it join Resources, and DI17 says how a request uses it. Migrations ship before this task (D25).
- **This file owns the per-tick aggregate, and only that.** [on-hold/nebula-resource-history-r2.md](on-hold/nebula-resource-history-r2.md) § *Reading the past: queries and time series* set out the aggregate's design on 2026-11-23, and the org-tree task's § *Beyond this task* points there. Its bullets on today's tree, a moved resource, the timeline and what a tick reads move here. Its retention rule and its rule that a filter never names `validTo` stay, since other files cite them by that section's name. A read of the past that returns rows has no owner yet (§ *Beyond this task*).
- **Anything that removes or folds old snapshots must first compute, or refuse, the ticks that read them.** That binds the R2 offload in the on-hold file above, and the backlog's rows *Compaction* and *Progressive snapshot compression*. A fill is lazy, so a tick nobody has asked for yet would otherwise change without a sign.
- **The backlog's row *Current-state aggregations have no design* splits.** Its historical half is answered here, on the host and not on R2. Its live half goes to the task for the partial last tick (D16).
- **The backlog's row *Bulk demo-data load* is what makes a chart demonstrable.** A new or wiped `.dev` Star has nothing to count before its first write, so a thirteen-month chart there is empty.
- **Later tasks build on this one:** time in state, and transitions if asked for (D12).
- **[conditions-to-watch.md](conditions-to-watch.md) has what to watch once this runs:** W4, W5 and W7.

## Current state

Built already:

- **`Snapshots`, with a row per version** carrying `validFrom` and `validTo`, keyed by `(resourceId, validFrom)`. Its index `idx_Snapshots_written` holds every version by `(typeName, validFrom)`, and each `@index` holds only current rows. Carried over unchanged.
- **The query engine's filter language.** A request's `filter` is written in it. Adapted: a fill applies the filter to past versions, where a query applies it to current rows (C5).
- **`OrgTree.requirePermission` and `nodesAtOrBelow`.** A rollup calls the first for its check and the second for the nodes under a root. Carried over unchanged.
- **`Resources.#wipe()`,** which drops the tables named in `PLANE_TABLES`. Adapted: the cube's tables join that list (DI13).
- **The old Lumenize's cube, calculators and tests**, in CoffeeScript. Left behind as code, and kept as the reference answer (C4). Its `metrics` form is carried over (DI15).
- **The Timeline port**, in `packages/timeline/`, with tzTime's tests ported. Adapted: it moves into Resources after the toolchain bump, and a request may name its ticks through it (DI17).
- **Experiments, each deployed.** [values-sketch](../experiments/values-sketch/RESULTS.md) chose what holds a measure's values. [asof-index-cost](../experiments/asof-index-cost/RESULTS.md) found a read as of a far-past moment slow through any index on a field. [tick-fill](../experiments/tick-fill/RESULTS.md) priced the ways to fill ticks, to store cells and to roll them up.

Missing:

1. The client call and its answer (DI14).
2. The `metrics` form and what the host derives from it (DI15).
3. A cell and its merge (DI1), and what holds a measure's values (DI2).
4. A row per cube definition, with its keep-until date (DI5, DI11).
5. A fill, by seek or by sweep, in bounded steps (DI6, DI9).
6. A store for cells and tick markers (DI8).
7. A rollup behind the orgTree's check (DI4, DI10).
8. The trigger for percentiles that cannot be told apart (DI12).
9. The docs and guidance that teach a page to ask for a chart (§ *For the phases*).

## Design intent

**DI1. A cell stores only what cannot be derived and what merges** (D1). That is a count, and for each measure `sum`, `sumSquares`, `min`, `max` and `values`. Average, variance, standard deviation and percentiles are computed from them when a metric asks. Merging two cells adds the counts and each measure's `sum` and `sumSquares`, takes the lesser `min` and the greater `max`, and merges `values`.

**DI2. `values` is a count per bucket, and merging adds the counts of matching buckets** (D2, D11, D19).

- **While a cell has few distinct values, a bucket is one value** and the counts are exact, as in the cell above. Story points of 1, 2, 3, 5, 8, 13 and 21 stay exact for good.
- **Past a threshold of distinct values, the counts convert to a DDSketch at 1%.** Its buckets are ranges whose width grows by a fixed ratio, so 41.7 hours and 42.1 hours share one, and any quantile read from it is within 1% of the true value. A value goes to the same bucket whether it arrives before or after the conversion, so a merge gives the same cell in any order. The experiment measured that for the sketch alone. The conversion is argued and is tested in a phase (C2).
- **A magnitude below a floor counts as zero.** With a floor of 0.001, a value of 0.0004 counts as 0. Without a floor, values near zero each take buckets of their own: data centred on zero took 1,186 buckets where cycle times took 536.
- **The threshold and the floor are constants of the cube's code, one value each for every host.** Changing either deletes every stored cell (DI13). The phases set both from a measurement.

**DI3. Cells are kept per orgTree node, and a node's cells cover only the resources attached directly to it** (D4). A node with children holds nothing for them. A resource's node at a tick is the `nodeId` of the snapshot that was current then, so a Deal moved into a unit in June counts under its old node at every tick before June. No write to a resource touches a cell (D6).

**DI4. A rollup is computed when asked, over a set of nodes** (D3). The request names a root. `nodesAtOrBelow` gives every node under it in today's tree as a set, so a node reached by two paths appears once. The answer for a tick is worked out from the merge of those nodes' cells for that tick.

- **A deleted node is not in today's tree, so its cells are left out, and the answer does not say so** (D5, D26). Deleting the Payments node removes Payments from every past tick of Platform's chart, along with any node that was only reachable through it. Where a tree is made of people, teams and divisions, that is what "through today's tree" should show. Where it is made of types, deleting a node is a larger mistake than a changed chart. An undelete puts the node back, and its kept cells count again.
- **A deleted resource still counts at every tick before its delete.** Its node is still in the tree.

**DI5. A cube definition is what decides a cell's contents, and it is named by a digest** (D7, D13, D23). The digest covers the type, the filter, and the measures and dimensions the host derives from the metrics (DI15). It covers nothing about the ticks, and nothing about a metric's name or function. So `p90` and `p99` of `amount` read the same cells, and a monthly chart and a quarterly one share every tick they have in common. The same monthly chart drawn at another timezone's midnights shares none, since its instants differ.

**DI6. A tick whose instant has passed is filled on the first request that needs it and kept** (D8). A request finds which of its ticks are missing and fills only those. A fill computes a tick for every node of the host, and writes the tick's marker, a row of the definition's digest and the tick, when all of it is stored. Under a marker, a node with no cell had nothing to count. The tick is not filled again while its definition's cells are kept, and a refill after they are deleted gives the same cells (DI7). A tick whose instant has not passed is not answered by this task (D16).

**DI7. A rollup for one definition, one filled tick and one set of nodes never changes,** while no old snapshot is moved or folded (C3). A change to the tree gives a different set of nodes, not a different answer for the same set.

**DI8. Everything runs and is kept on the host, in pieces that can each move off it later** (D9, D10). No host is near a limit today, so nothing is split out now. The pieces are kept apart so that splitting one out later is a contained change:

- **Computing cells** reads snapshots through one function, given a definition and a list of ticks. That function is what changes if old snapshots ever leave the host.
- **Keeping cells** is a store with two operations: read the cells for a definition, some ticks and a set of nodes, and write the cells one fill step produced. A stored cell is never updated. A companion Durable Object, Workers KV or R2 can later stand behind the same two operations.
- **A stored row holds a tick's cells together** (D27), split to stay under the 2 MB that a Durable Object's SQLite allows a row. For a 14-tick chart that wrote 14 rows where a row per cell wrote 17,639, and it rolled up a whole host fastest. A rollup of a few nodes still reads every node's cells for the tick, which took 41 ms where a seek per node took 11.
- **A rollup** takes a set of nodes, reads their cells from the store, and merges them in code. No SQL statement joins the cells to `Snapshots` or to the tree's rows.

The JSDoc on each piece says what would make it hard to move: a join across them, or a cell updated in place. [conditions-to-watch.md](conditions-to-watch.md)'s W4 says when a host's cells are large enough to move.

**DI9. A fill runs in bounded steps, and reads history by a seek or by a sweep** (D14, D15).

- **Each step is its own invocation.** It does a bounded amount of work, stores what it finished, schedules the next step and returns. Requests that arrived meanwhile run between steps (C9).
- **A step holds nothing in memory for the next one.** It reads the definition from its row (DI11) and its progress from storage.
- **When few ticks are missing, a step seeks.** For each resource of the type it reads the version at the tick through the primary key. That cost 45 ms a tick for 2,000 resources on a 40,000-row host and 81 to 100 ms on a 400,000-row one, with the same rows read. A chart read again a month later needs one new tick, and this is its case.
- **When many ticks are missing, the fill sweeps.** It reads every version of the type once and adds each to every tick it spans. The read cost about 3.4 µs a row however many ticks, and building cells added about 2.5 µs for each value at each tick. A step sweeps one slice of resources and stores that slice's cells as rows of their own. Cells merge, so slices need no rewriting.
- **A seek and a sweep give the same cells** (C8). A seek therefore finds every resource of the type that stood at the tick, including one deleted since, which has no current row. The measured seek found resources through their current rows, on data with no deletes, so its cost above is a floor.
- **The seek and the sweep crossed at about 4 ticks on the smaller host and about 15 on the larger.** The phases set the count that chooses.
- **Every fill statement names the index it reads through.** Left to choose, SQLite found current rows through the index over every version, and the same seek ran 4 to 5 times slower on the smaller host and 35 to 45 times slower on the larger.

**DI10. A rollup requires `read` at its root** (D17). The host calls `OrgTree.requirePermission` on every request, before any cell is read. A grant on a node reaches everything beneath it and a lower node can only grant more, so `read` at the root covers every node the rollup merges (C6). Cells are filled and kept without regard to who asked, as an index is. Someone granted `read` at a division today sees its history from before the grant, which is today's tree and today's grants applied to the past.

**DI11. The host keeps one row per cube definition** (D18). The row holds the definition's full parameters, a keep-until date, and any fill in progress.

- **The definition arrives with the request,** so a chart is made or changed with no build.
- **The keep-until date is the read time plus twice the widest spacing between the ticks that request asked for.** A chart of monthly ticks is kept two months past its last read, and a weekly one two weeks. A floor covers a request of one tick or of hourly ticks, and a ceiling covers a request with one gap of years. Both are named constants the phases set.
- **A read only moves the date later, and rewrites it only when the stored one is more than about a day behind.** Recording reads then costs at most one row written per definition per day.
- **A definition past its date has its row, its cells and its tick markers deleted,** in bounded steps started from `onStart`. A later request for it fills again from history. A definition's daily ticks ride the lifetime of the widest chart that reads it, which is accepted, and W4 watches the size.

**DI12. The host says when a metric's percentiles cannot be told apart** (D20). Values near 1000 that vary by 1 all land in one bucket of the sketch, so every percentile returns nearly the same number. When a rolled-up cell that has become a sketch occupies only a handful of buckets, the host logs it with the definition, the measure and the cell's mean, standard deviation, `min` and `max`. The answer's row for that tick lists the metrics affected, as `lowResolution: ['amount_p90']`. The check runs once per tick on the rolled-up cell, and the phases set how few buckets trips it. Count, sum, average, `min` and `max` are unaffected.

**DI13. Deleting every cell of a host is always safe.** Cells, tick markers and definition rows are worked out from `Snapshots`, which D9 keeps whole, and the next request fills what it needs. So each of these deletes them all, and needs no rule of its own for what to keep:

- a change to the threshold, the floor or the cube's code;
- a wipe of a `.dev` Star, which drops `Snapshots` itself, so the cube's tables are in `PLANE_TABLES`;
- a bulk load of past-dated snapshots, which would contradict ticks already filled (C3).

**DI14. A page asks through one client call, and awaits its answer** (D24). The call sits beside `subscribeQuery` on the client's `resources`. It takes the request and resolves with one row per tick. When ticks are missing, the host fills them in steps and answers by continuation when the last one lands ([ADR-003](../docs/adr/003-continuation-messaging.md)), so the page waits on one promise the whole time. Drawing the chart is the page's own work.

**DI15. A request names its statistics as `metrics`, in the old `TimeSeriesCalculator`'s form** (D22, D23).

- **A metric is `{ as, field, f }`.** `f` is one of `count`, `sum`, `min`, `max`, `average`, `variance`, `standardDeviation`, `median`, or `p` and a number such as `p90` or `p99.9`. `count` takes no `field`. With no `as`, the metric is named `<field>_<f>`.
- **`filterField` with `filterValues` narrows a metric** to the resources whose field holds one of those values, as the old `filteredCount` and `filteredSum` did.
- **`groupByCount` and `groupBySum` give one metric per value,** with `groupByField`, `allowedValues` and `prefix`, as the old ones did.
- **The host derives the rest.** Each `field` is a measure, and each `filterField` or `groupByField` is a dimension. A filtered or grouped metric is answered by merging the cells whose dimension value matches. That works for a percentile as well as for a sum, where the old calculator's way worked only for a sum or a count.
- **A dimension with very many values makes about one cell per resource.** A group-by on an owner's id is the usual way to do it. The host logs a warning that names the field, and proceeds.

**DI16. Paths that touch the same cells apply in a stated order.**

- **A request for a tick that is being filled starts no second fill.** It is answered when the fill in progress finishes.
- **A reader treats a tick as missing until its marker is written.** Slices stored before the marker are not read.
- **Deleting a definition past its date skips one with a fill in progress.**
- **A delete of every cell (DI13) ends any fill in progress.** Its stored slices go with the cells, and the requests waiting on it fill again.
- **A fill cut off by a restart resumes from its stored progress** when the host next starts.

Claims to check:

- **C1.** Once the org-tree task lands, a deleted resource's tombstone has a `validFrom` equal to its `validTo`, so a read of what stood at a tick finds no tombstone and needs no condition on `deleted`.
- **C2.** Merging per-node cells gives quantiles within 1% of the exact answer, in any merge order, out to p99.999 where the data supports it. Measured for the DDSketch alone, at worst 0.97% off and identical across the merge orders tried. A cell that converts from exact counts partway through a merge is argued and not yet run.
- **C3.** No snapshot is written with a `validFrom` earlier than an instant that has already passed. Only the server mints `validFrom`, each later than the last. The backlog's *Bulk demo-data load* row plans the one exception, and such a load first deletes every cell, marker and definition row (DI13).
- **C4.** On the old Lumenize's own test data, the new cell, rollup and metric functions give the same `count`, `sum`, `min` and `max`, and the same derived statistics wherever `values` is exact. This is checked on those functions directly, since no path loads past-dated snapshots into a host. A scenario that writes over real time proves the host's path.
- **C5.** The query engine's compiled filter can be applied to a past version of a resource, and not only to current rows.
- **C6.** A grant on a node applies to every node beneath it, and no lower node can hold less, as `access-control.md` states of the orgTree.
- **C7.** Once the org-tree task lands, `nodesAtOrBelow` leaves out a deleted node and lists it again after an undelete.
- **C8.** A seek and a sweep give the same cells for the same ticks on a host with deleted and moved resources. The experiment showed it only on data with neither.
- **C9.** A fill step's CPU stays under a bound on the 400,000-row test host. The phases set the bound from a measurement. Bounded steps have not been measured.

**DI17. A request may name its ticks as a Timeline, and the answer then carries each tick's label** (D28, D29). This is a sketch, added after the second review pass and not yet reviewed.

A Timeline turns a granularity, work days, holidays and a timezone into periods. Each period has a label and the instant it ends. The old calculator read its data at that instant and showed the label, so the row labelled October says what was true once October was over. The request below asks for the same two ticks as the one in § *Objective*:

```ts
const request = {
  typeName: 'Deal',
  filter: {},
  metrics: [{ as: 'Pipeline', field: 'amount', f: 'sum' }],
  root: platformDivisionNodeId,
  timeline: { startOn: '2026-09', endBefore: '2026-11', tz: 'America/New_York' },
};

// The periods the Timeline gives for it.
[
  { label: '2026-09', startOn: '2026-09-01T04:00:00.000Z', endBefore: '2026-10-01T04:00:00.000Z' },
  { label: '2026-10', startOn: '2026-10-01T04:00:00.000Z', endBefore: '2026-11-01T04:00:00.000Z' },
]

// The ticks the host fills and rolls up are each period's `endBefore`. The answer adds the label.
[
  { tick: '2026-10-01T04:00:00.000Z', label: '2026-09', Pipeline: 24 },
  { tick: '2026-11-01T04:00:00.000Z', label: '2026-10', Pipeline: 31 },
]
```

- **A request carries `ticks` or `timeline`, never both.** `ticks` is the plain array of instants, and its answer has no labels. `timeline` is a Timeline's configuration and a `tz`.
- **The host turns the Timeline into instants, before anything else reads the request.** A page sends the configuration and needs no Temporal of its own. From there the request is the same as one that sent those instants: a cell is keyed by its instant (DI5), and the definition's digest covers nothing about the Timeline. A monthly chart and a quarterly one share the cells of the instants they have in common.
- **A period that has not ended is left out of the answer** (D16). A Timeline that runs through the current month returns the months before it.
- **Work days and holidays choose which days are ticks.** They do not change what is counted at a tick.
- **The Timeline is the port in `packages/timeline/`,** which moves into Resources after the toolchain bump. Its `periods(tz)` returns the labels and instants above.

## Constraints

- **[ADR-004](../docs/adr/004-snodgrass-temporal-resources.md).** A fill reads history and writes none.
- **[ADR-003](../docs/adr/003-continuation-messaging.md)** binds DI9 and DI14.
- **[ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md) and [ADR-008](../docs/adr/008-full-org-tree-visibility.md).** The orgTree's check is the one gate on a rollup, and nothing about the tree is hidden from a member.
- **[ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md).** A `.dev` Star is wiped only when a person agrees, and its charts may be wrong between an ontology change and that wipe (D25).
- **[ADR-011](../docs/adr/011-iso-timestamps.md).** A tick is keyed by the ISO string of its instant.
- **[ADR-002](../docs/adr/002-structured-clone-everywhere.md).** A cell is stored whole, with `values` as a `Map` keyed by number. The experiment found no speed reason to prefer a plain object.
- **[ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)** does not bind: a host is per tenant, not global. A host's 10 GB still bounds what is kept on it.
- **`durable-objects.md`** binds DI9: nothing is held on the instance between invocations.
- **`workflow.md` § *Dependencies*.** The sketch is written here, and nothing is installed.
- **The milestone.** This is fast-follow work. Its tables are new and change no stored shape, so nothing here rides the wipe.

Blockers in today's code:

- **B1.** The installed workerd is `1.20261001.1`, where `Temporal` is not defined and the `temporal` flag does not exist (probed 2026-11-29). It blocks the Timeline port and none of this task's own items. Clearing B1 is a bump of the vitest-plugin triple (`workflow.md` § *Toolchain bumps*).

## Beyond this task

- ⚠️ Design consideration: **the chart as a subscription, with the current period filling in** (Larry, 2026-11-29; D16). The call that retrieves a chart can also subscribe to it, as one object.
  - **The first answer holds the ticks already calculated.** Patches then add each missing tick as its fill finishes, so a page draws what exists and watches the rest arrive. This is the same wait as DI14's, told to the page as it goes.
  - **The current period is optional, and labelled as itself.** In November a monthly chart's last finished row is labelled `2026-10`, read at the instant November began. With the option on, a further row is labelled `2026-11`, holds what is true now, and is marked `partial: true`. The old calculator did this with its "to date" cell and no mark, and gave every later period a row of nulls. A chart library needs the mark to draw that point differently.
  - **The partial row follows the data.** The host holds a subscription of its own to the request's filter over current rows, recomputes the current period's cells when a matching resource changes, and patches the row. Current rows are indexed, so this never reads history.
  - **When the period ends, the partial row becomes a filled tick** and the next period becomes the partial one. Something has to fire at that instant, or the change waits for the next read or write.
  - **Patches are merge patches, so the chart is keyed by tick, not an array of rows.** A merge patch replaces an array whole, which would resend every row for one changed number. A patch does not keep key order ([ADR-002](../docs/adr/002-structured-clone-everywhere.md)), and the keys are instants, which sort as strings.
  - **The chart is not stored as a resource.** A resource keeps a snapshot per change, and a chart changes with every matching write. It is derived from cells that are already stored, as a query's result is derived from rows.
  - **The check of DI10 runs before every push,** as a query subscription's does. [conditions-to-watch.md](conditions-to-watch.md)'s W6 applies to a chart many people watch.
- ⚠️ Design consideration: **time in state and transitions,** the other calculators (D12). Cycle-time percentiles come from time in state.
- ⚠️ Design consideration: **a read of the past that returns rows.** Listing the Deals behind a cell, and undoing a bad turn's writes, both read past versions as rows, which this task does not. Whatever builds it can share DI8's one function that reads snapshots.
- ⚠️ Design consideration: **missing values** (Larry, 2026-11-29). A huge problem in the old Lumenize. Rally handled it by going over every row before it was aggregated and either dropping the row or filling in the missing field. The fill was a fixed value, often zero, or the mean or the median of the rows that had one. That code was Rally's and never reached the open-source project, so this bullet is the only record of it here.
- ⚠️ Design consideration: **functions the page supplies.** The old calculator took a callback as a metric's `f`, and `deriveFieldsOnInput` computed a new field for each row. A function does not cross the wire, so each needs the user-developer's code run in a sandbox on the host.
- ⚠️ Design consideration: **the old functions not carried over.** `values` and `uniqueValues` need the raw values, which a sketch no longer has. `firstValue` and `lastValue` depend on order, which a merge does not keep. `product` and `sumCubes` need base aggregations a cell does not store. A sum of cubes would give skewness, and merges by addition as the others do.
- ⚠️ Design consideration: **the summary metrics, derived fields and projections** the old calculator computed across ticks, as `summaryMetricsConfig`, `deriveFieldsAfterSummary` and `projectionsConfig`. They read this task's answer and need nothing more from the host.
- ⚠️ Design consideration: **a chart library that takes the answer as it is.** After Rally, Larry used one whose configuration mapped the calculator's output fields to series and axes with no code between, where Highcharts needed a translation step. It was probably amCharts, whose older serial chart takes an array of rows and names a `categoryField` and a `valueField` per graph. Larry has not confirmed the name. Its free tier puts a logo on every chart.
- **A demo in amCharts, once the subscription exists** (Larry, 2026-11-29): a chart that draws the finished ticks, shows the current period as a partial point, and moves as data comes in.
- **Test the answer with amCharts.** Draw a chart from the client call's answer in amCharts 5, the current version, with no code that reshapes the rows, and note what it still needed. Every version takes an array of row objects and names which field feeds each series and axis, so the answer should fit. What changed is how a chart is configured: version 3 was one JSON object and is deprecated, and versions 4 and 5 build the chart in code, with a JSON config as an option. In version 5 each series is handed the rows itself, so check that every series can take the same array. These version details are from memory and are unchecked against today's docs, so the test starts by reading them.
- ⚠️ Design consideration: **"the past through the window of the past."** A rollup that uses the tree as it stood at each tick is the same computation with a set of nodes per tick, and a node deleted since would count at the ticks before its delete. It reads the tree's history, which the org-tree task puts in `Snapshots`. Built only if asked for.
- ⚠️ Design consideration: **a cache of whole rollups** (D21), keyed by definition, tick and a digest of the sorted node ids. DI7 says its entries never go stale, and the check of DI10 still comes before any read of it. [conditions-to-watch.md](conditions-to-watch.md)'s W7 says when to build it.
- ⚠️ Design consideration: **a per-measure origin.** A request could say "measure this relative to 1000", and the sketch would hold each value's distance from it. It waits for a real measure that trips DI12.
- ⚠️ Design consideration: **a size cap on a sketch.** A capped DDSketch gives up its lowest buckets first or its highest, so a cap brings a setting for which end of the distribution matters. With no cap both ends keep full accuracy. The largest sketch measured was 1,186 buckets.
- ⚠️ Design consideration: **skipping a tick when nothing changed.** One seek in `idx_Snapshots_written` says whether any version of the type was written between two ticks. If none was, the later tick's cells are the earlier one's.
- ⚠️ Design consideration: **the same charts from R2** (was Q3). If resource history ever moves to R2, that history is a fact table, and a chart could be a query over it with no cube. Larry expects it not to be cheaper.

## Open questions

**Q7. How does a fill read a snapshot written under an older ontology version?** A snapshot records its `ontologyVersion`, and a field may have been renamed or retyped since. Migrations ship before this task (D25), so the answer belongs to their design, in [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md)'s Item 4. That design should know:

- **Its candidate mechanism saves a migrated resource as a new snapshot and keeps the old one,** so a tick before the migration still meets the old version.
- **Larry's direction (2026-11-29) is a call to a facet and a write** before such a snapshot is aggregated. Every way of filling needs the fields of the same snapshots, those current at some requested tick, so the cost does not favour a seek or a sweep.

## For the phases

Not phases. A list of what the design has already promised a phase will carry, kept here so none is lost.

Tests and checks:

- A cell converting from exact counts partway through a merge gives the same cell in any order (C2).
- A seek and a sweep give the same cells on a host with deleted and moved resources (C8).
- Other requests are answered while a long fill runs, and a step stays under its bound (C9).
- Each order in DI16, including a fill cut off by a restart.
- Every fill statement names its index, checked by its query plan (DI9).
- A narrow audit that fails on a statement naming both the cells and `Snapshots`, or an update of a stored cell (DI8).
- The cube's tables in `PLANE_TABLES`, with the wipe's test (DI13).
- The log lines that [conditions-to-watch.md](conditions-to-watch.md)'s W4, W5 and W7 read.

Docs and guidance, shipping with the call:

- `website/docs/nebula/api-reference.md`, for the call and the `metrics` form.
- `website/docs/nebula/coding-your-ui.md`, including its sentence that time-series analytics needs a future capability, which this task makes false.
- `website/docs/nebula/access-control.md` § *Drawing the tree: a node for each audience*: prefer moving a node over moving its resources, so history follows, and prefer a state field over deleting a node for finished work, so its history stays in charts.
- The platform layer the model reads every turn, placed as `studio-guidance.md` sets out. It says to group by an enum field, and that a chart on a new `.dev` Star is empty before its first write.
- **amCharts' own skill, so Studio's agent can draw the chart** (Larry, 2026-11-29): [amcharts/amcharts5-skill](https://github.com/amcharts/amcharts5-skill), MIT-licensed, read on 2026-11-29.
  - **The agent has no tool that fetches a URL,** so a link is not enough. It reads `.platform/skills/<name>/SKILL.md` with `read_file`, so the skill's files are copied into `apps/nebula/platform/skills/`, with an entry in `ATTRIBUTIONS.md`.
  - **It is large.** Its `SKILL.md` is about 121 KB, with a reference file per chart family beside it, where the whole platform layer today is about 31 KB. The agent reads a skill only when a request calls for it, so the size costs the bundle and not each turn. Copy `SKILL.md` and the references a time-series chart needs, `xy.md` first, and leave the rest until asked for.
  - **A short skill of our own sits in front of it.** It says how the chart call's answer feeds a chart: the rows in tick order, `label` as the category, one series per metric, and the `partial` row drawn differently once that exists.
  - **The library itself is a dependency of the generated app,** `@amcharts/amcharts5`, which the scaffold does not have. It ships with the free version, which puts amCharts' logo on every chart. Hiding the logo breaks the free licence.
  - **The licence is not settled for our case** (Larry, 2026-11-29). amCharts licenses by developer seat. Larry is one developer, each user-developer is a developer of sorts, and only some of their apps will have charts. Larry will ask amCharts, starting with whether we can be paid a share when a user-developer upgrades. Until that is answered we use the version with the logo. If no arrangement fits, we find a different library, and the short skill of our own is what keeps that change small.

Edits to other files:

- [on-hold/nebula-resource-history-r2.md](on-hold/nebula-resource-history-r2.md) § *Reading the past: queries and time series*, and the org-tree task's pointer to it, as § *Relationships* says.
- The backlog's rows *Current-state aggregations have no design*, *Compaction*, *Progressive snapshot compression* and *Bulk demo-data load*, as § *Relationships* says.
- The backlog's row *Derived / denormalized-field invariants*, narrowed to aggregates stored on a current resource.
- The backlog's row *Undo a bad turn's writes*, and `docs/vision/_ai-security.md`'s row that nothing reads a past snapshot, each pointed at the row-level read in § *Beyond this task*.
- `docs/vision/strategy.md` § *The substrate, in plain English*: kept history also answers how something changed over time, seen through today's org tree.
- [nebula-pre-alpha.md](nebula-pre-alpha.md) § *⑥ The wipe*: the toolchain bump that comes right before it.

## Decisions

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A cell stores `count`, `sum`, `sumSquares`, `min`, `max` and `values`; every other statistic is derived on request (Larry, 2026-11-29). | Storing average, standard deviation and percentiles in the cell, as the old cube did: they do not merge, and they can be derived. |
| D2 | The requirement on `values`: counts per bucket, in a structure whose merge is exact. D11 names the structure. | A v-optimal histogram: its boundaries fit one batch of data, so merging drifts and needs periodic recalculation from all the data. |
| D3 | A rollup uses today's tree: the set of nodes under the root now, merged per tick. | The tree as it was at each tick, as the default: about 90% of the old system's requests wanted today's. |
| D4 | A node's cells cover only resources attached directly to it. | A node also holding its children's totals: a move in the tree would then change stored cells. |
| D5 | A deleted node's cells are left out of every rollup. | Counting them under the former parent: a resource at a deleted node can no longer be read, so merging its cells would show what a read refuses. |
| D6 | Nothing is pushed up to ancestors when a resource is written. | Each node updating its ancestors' totals on write: reads are instant, but a move forces history to be recomputed. |
| D7 | The date range is not part of a cube definition's name; it arrives with each request. | A cube per chart range: two charts over different ranges would share nothing. |
| D8 | A tick whose instant has passed is filled on first request and kept, and is not filled again while its definition's cells are kept. | Recomputing a range on each request. |
| D9 | All history stays on the host, and a missing tick is always computed there (Larry, 2026-11-29; was Q4). | Moving old snapshots to R2 now, or computing every definition's ticks ahead of a move: no host is near a limit, and DI8 keeps the later split contained. |
| D10 | The host computes cells from its own `Snapshots` and keeps them in a table of its own (Larry, 2026-11-29; was Q2). | A companion Durable Object per orgTree node: each would have to be sent the rows it aggregates. Workers KV or a companion per definition as the store: deferred behind DI8's two operations until a host's size calls for it. |
| D11 | `values` is exact counts per distinct value while a cell is small, and a DDSketch at 1% past a threshold, with a floor near zero (Larry, 2026-11-29; was Q1). | t-digest: its answer changed with merge order, by about 1% at its best setting, so a rollup would depend on the order of its nodes. The REQ sketch: not run. A sketch from the first value: a small cell is no smaller as a sketch than as its values, and exact counts agree with the old Lumenize (C4). |
| D12 | This task delivers the per-tick calculator, the old `TimeSeriesCalculator`: what was true at each tick. Time in state and transitions are later tasks on the same cells and merge (Larry, 2026-11-29). | All three calculators here: time in state returns a row per resource and transitions count events in a period, so each needs design the per-tick cube does not give. |
| D13 | Ticks arrive with each request, as a Timeline or a plain array of instants, and a cell is keyed by its instant. A cube definition's name covers nothing about them (Larry, 2026-11-29). | The Timeline's granularity, timezone and work days in the name: a cell depends on its instant alone, so a daily and a weekly chart would share nothing for no reason. |
| D14 | A fill runs in bounded steps, each its own invocation that stores complete pieces, so the host serves other requests between steps (Larry, 2026-11-29). | One long synchronous fill: nothing else reaches the host until it ends. Awaiting a timer inside one invocation: it holds the host awake and its CPU limit keeps counting. |
| D15 | A fill seeks each resource's version per tick when few ticks are missing, and sweeps history once in slices when many are. Both name the index they read through (Larry, 2026-11-29). [experiments/tick-fill/RESULTS.md](../experiments/tick-fill/RESULTS.md) has the costs and where the two cross. | The sweep alone: a second or more of CPU to add one tick on a large host. A scan per tick, or an index over every version: both measured slower. |
| D16 | The partial last tick is another task, and this one answers only ticks whose instant has passed (Larry, 2026-11-29). § *Beyond this task* has its design. | Computing the open tick in this task. |
| D17 | A rollup requires `read` at its root, checked through the orgTree check on every request before any cell is read. Cells are filled and kept without regard to who asked (Larry, 2026-11-29). | A check per node: a grant on a parent reaches every descendant and a lower node can only grant more, so `read` at the root already covers every node beneath it. |
| D18 | A cube definition arrives with the request. The host keeps one row per definition, holding its full parameters and a keep-until date: the read time plus twice the widest tick spacing asked for. A read rewrites that date only when the stored one is more than about a day behind, and a definition past its date has its cells deleted, in bounded steps from `onStart` (Larry, 2026-11-29). | Definitions declared in app source: every chart tweak would need a build. A last-read time written on every read: a row write costs about a thousand times a row read. |
| D19 | For every numeric measure the threshold of distinct values alone decides when exact counts become a sketch (Larry, 2026-11-29). | An integer type whose counts stay exact: the ontology has one numeric kind, and a wide-range integer such as cents would grow the counts without bound. |
| D20 | When a rolled-up cell that has become a sketch occupies only a handful of buckets, the host logs it with the definition, the measure and the cell's mean, standard deviation, `min` and `max`, and the answer marks that cell's percentiles as not to be trusted. The check runs once per tick on the rolled-up cell (Larry, 2026-11-29). A per-measure origin waits in § *Beyond this task* for a real measure that trips this. | A test on standard deviation over mean: variance from sum and sum of squares loses its precision in exactly this case. The origin now: its only consumer is a synthetic distribution. |
| D21 | The first version keeps no cache of whole rollups; every view merges its nodes' cells again (Larry, 2026-11-29; was Q5). | A cache keyed by definition, tick and node set: an uncached rollup of a 14-tick chart took 41 ms of CPU over 400 nodes and never more than about 110 ms, so the cache's table and writes buy little at the size most charts have. |
| D22 | The request names the statistics it wants, in the old `TimeSeriesCalculator`'s `metrics` form: `{ as, field, f }`, with `f` a name such as `count`, `sum`, `average`, `standardDeviation`, `median` or `p90`, and `filterField` with `filterValues`, or `groupByField`, over a dimension. The host computes them from rolled-up cells and answers one row per tick with a number per metric. Raw cells stay on the host (Larry, 2026-11-29). | Raw cells on the wire, read by one exported function: once a cell is a sketch its `values` are bucket numbers, which a page the agent writes would misread. |
| D23 | The page writes only `metrics`, and the host derives the rest: each `field` is a measure, and each `filterField` or `groupByField` is a dimension. A filtered or grouped metric is answered by merging the cells whose dimension value matches (Larry, 2026-11-29). | The page declaring dimensions and measures as well: a second list the agent could get wrong. The old calculator's way, a derived field that is the value or zero: it works for a sum or a count and not for a percentile. |
| D24 | This task ends when a client call returns the calculator's output to the page: one row per tick, a number per metric. Drawing the chart is left to the agent (Larry, 2026-11-29). | A chart component in the generated app's scaffold: design work on a second surface, while design guidance is deferred. A subscription to the answer: later. |
| D25 | Migrations ship before this task does, so how a fill reads a snapshot from an older ontology version is the migration design's to answer, and Q7 stays open against it. A `.dev` Star is wiped only when a person agrees, and until then its charts may be wrong after an ontology change, which is accepted (Larry, 2026-11-29). | A rule in this task for mixed versions, such as reading fields as stored and deleting all cells on a version change: moot once migrations exist. |
| D26 | The answer does not name the deleted nodes it left out (Larry, 2026-11-29). | Listing them, as a subscription lists `deniedNodes`: in a tree of people and divisions, leaving a deleted node out is what "through today's tree" should show, and in a tree of types, deleting a node is a larger mistake than a changed chart. The other reading is "the window of the past". |
| D27 | A stored row holds a tick's cells together, split to stay under the row limit (settled by measurement on 2026-11-29 and put to Larry that day; was Q6). | A row per cell: 17,639 rows written where this wrote 14. A seek per node is faster for a few nodes, 11 ms against 41, and slower for a whole host. |
| D28 | A tick's label comes from a Timeline, as the old calculator's did: the period's own string, with the data read at the instant the period ends. Cells and the definition's digest know nothing of labels or Timelines (Larry, 2026-11-29). | A label format of the cube's own; and reading at the instant a period starts, which would label October with what was true before it began. |
| D29 | The host turns a request's Timeline into instants and labels the rows (Larry, 2026-11-29; was Q8). | The page building the Timeline and matching labels to rows: it needs Temporal in every browser a tenant's users have, and it is more code for an agent to write per chart. |
