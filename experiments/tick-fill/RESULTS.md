# What it costs to fill a chart's closed ticks from a host's history

Run 2026-11-29, deployed as `experiment-tick-fill` (compatibility date 2026-10-01). It informs how a missing tick is computed in [tasks/nebula-time-series-cube.md](../../tasks/nebula-time-series-cube.md). The raw runs are in `results/`, and `results/analysis.md` has every case (`node scripts/analyze.mjs`).

## What was run

Two Durable Objects each hold a table that is `Snapshots` as `packages/resources/src/snapshots.ts` creates it, with its two indexes and one `@index` on a Deal's `stage`. The data is the fixture of [asof-index-cost](../asof-index-cost/RESULTS.md): 4,000 resources, of which 2,000 are Deals, spread over 400 nodes, written at random so each has about 10 versions (`d10`, 40,000 rows, 35.6 MB) or about 100 (`d100`, 400,000 rows, 330.6 MB). A row is about 0.8 kB.

A fill computes, for 12, 52 or 365 ticks spread evenly over the history, one cell per tick, node and `stage` over every Deal as it stood at that tick. A cell holds count, sum, sum of squares, min, max and a 1% DDSketch of `amount`. Every strategy feeds the same `add`, and every strategy gave the same checksum over its cells for the same ticks.

| Strategy | How it reads |
|---|---|
| `sweep-pk` | One statement over every version of a Deal, in primary-key order. Each version is added to every tick it spans. |
| `sweep-written` | The same through `idx_S_written`, which is `(typeName, validFrom)` over every version. |
| `sweep-two-pass` | Pass one reads only `validFrom` and `validTo`. Pass two reads the fields of the versions that span a tick, one statement each. |
| `seek-current` | Per tick: for each current Deal, found through the index that holds only current Deals, seek its version at the tick by primary key. |
| `seek` | The same statement with no index named. The planner finds current Deals through `idx_S_written`, which holds every version. |
| `asof` | Per tick: scan the table for what stood at the tick. Run at 12 ticks only. |

CPU is the object invocation's `cpuTimeMs` in Workers Logs, three rounds in random order, median shown.

## Fill cost

Median CPU in ms, and rows read.

| Host | Ticks | `sweep-pk` | `sweep-written` | `sweep-two-pass` | `seek-current` | `seek` | `asof` |
|---|---|---|---|---|---|---|---|
| `d10` | 12 | 189 | 368 | 582 | 543 | 2,089 | 538 |
| `d10` | 52 | 394 | 501 | 817 | 2,170 | 10,744 | |
| `d10` | 365 | 1,985 | 2,259 | 2,901 | 16,813 | 71,193 | |
| `d100` | 12 | 1,428 | 4,921 | 1,804 | 1,217 | 42,461 | 5,012 |
| `d100` | 52 | 1,753 | 5,268 | 4,821 | 4,200 | 188,555 | |
| `d100` | 365 | 4,168 | 7,892 | 13,120 | 29,468 | failed | |

| Rows read | `sweep-pk` | `sweep-written` | `seek-current` | `seek` | `asof` |
|---|---|---|---|---|---|
| `d10`, any tick count | 40,000 | 20,178 | 6,000 per tick | about 24,000 per tick | 40,000 per tick |
| `d100`, any tick count | 400,000 | 200,454 | 6,000 per tick | about 204,000 per tick | 400,000 per tick |

What the numbers say:

- **A sweep in primary-key order is the cheapest way to fill many ticks.** On `d100` it filled 365 ticks in 4.2 s, against 29 s for the best seek. Its read is about 3.4 µs a row and does not grow with the tick count.
- **A seek per tick costs the same per tick whatever the history's depth in rows read, and about twice the CPU on the larger table:** 45 ms a tick on `d10` and 81 to 100 ms on `d100`, for 2,000 Deals. That is 20 to 40 µs per resource per tick.
- **The two cross at about 4 ticks on `d10` and about 15 on `d100`.** Below that a seek is cheaper, above it the sweep is.
- **The same seek statement with no index named is 4 to 5 times slower on `d10` and 35 to 45 times slower on `d100`.** The planner takes `idx_S_written` for any statement that holds `typeName` to a value, as the comment on `Snapshots`' schema warns. At 365 ticks on `d100` it ran past the 300 s CPU limit and failed, three times of three.
- **Reading through `idx_S_written` halves the rows read and costs more CPU than the plain scan,** since each entry is followed by a seek to its row.
- **Reading fields in a second pass loses** once many versions span a tick. It helps only when few do.
- **A scan per tick costs about 420 ms a tick on `d100`,** in line with what asof-index-cost measured.

## Aggregation is most of a large fill, because nearly every cell holds one Deal

On `d10`, going from 12 ticks to 365 added 706,000 values and 1,796 ms to `sweep-pk` with no change in what was read: about 2.5 µs a value. The values-sketch experiment measured 50 to 70 ns to add a value to an existing sketch. The difference is that this fill makes a new cell, with its own bucket map, for almost every value: 365 ticks made 461,995 cells from 730,000 values. The fixture has about 5 Deals per node and five stages, so a cell for one tick, node and stage usually holds a single Deal.

## Storing the cells

Each call filled the ticks and then wrote every cell in one transaction.

| Host | Layout | Ticks | Cells | Rows written | JSON bytes | Storage growth | CPU, ms |
|---|---|---|---|---|---|---|---|
| `d10` | one row per cell | 52 | 65,796 | 65,796 | 4.6 MB | 12.8 MB | 2,967 |
| `d10` | one row per tick | 52 | 65,796 | 52 | 7.9 MB | 8.0 MB | 477 |
| `d10` | one row per tick | 365 | 461,995 | 365 | 55.6 MB | 56.4 MB | 4,324 |
| `d100` | one row per cell | 52 | 65,593 | 65,593 | 4.6 MB | 12.8 MB | 4,827 |
| `d100` | one row per tick | 52 | 65,593 | 52 | 7.9 MB | 8.0 MB | 1,823 |
| `d100` | one row per tick | 365 | 459,885 | 365 | 55.4 MB | 56.1 MB | 8,475 |

The CPU column includes the fill itself (`sweep-pk`), and each is one sample.

- **One chart definition's cells for a year of daily ticks took 56 MB, on a host whose whole history of every type is 35.6 MB at depth 10.** With cells this small, cells per node are close to a copy of each Deal's value at each tick, at about 120 bytes of JSON each.
- **One row per tick writes about a thousandth of the rows** of one row per cell, and grows storage by less, since a cell's key columns are not repeated in a primary key.

## A 14-tick chart: filling it, storing it, and rolling it up

A second run, the same day, at the size most charts will have. It is `results/rollup-2026-11-29T20-47-08-828Z.json`, from `scripts/rollup.mjs`, on `d100`. Each case ran three rounds, and the median is shown.

`groups` folds the fixture's 400 nodes into fewer, so a node holds more Deals: 400 nodes hold about 5 Deals each, and 20 hold about 100 each.

**Filling 14 ticks** took 1,080 ms of CPU by seek and 1,459 ms by sweep. The first round of each ran about twice as long in wall time as the others (4.7 s and 3.3 s), on storage not yet read.

**Storing them:**

| Nodes | Layout | Cells | Rows written | JSON bytes | Storage growth |
|---|---|---|---|---|---|
| 400 | one row per cell | 17,639 | 17,639 | 1.2 MB | 3.6 MB |
| 400 | one row per tick | 17,639 | 14 | 2.1 MB | 2.2 MB |
| 20 | one row per cell | 1,400 | 1,400 | 0.29 MB | 0.48 MB |
| 20 | one row per tick | 1,400 | 14 | 0.31 MB | 0.35 MB |

**Rolling them up.** A rollup reads the stored cells of all 14 ticks for a set of nodes and merges them into one cell per tick and stage. Each call did that five times, and the figures below are CPU for one rollup. `seek` reads a node set's cells with one seek per node, and `range` reads every cell of a tick and keeps the set's in code.

| Nodes | Set | Row per cell, `seek` | Row per cell, `range` | Row per tick |
|---|---|---|---|---|
| 400 | all 400 | 84 ms, 34,410 rows read | 106 ms, 17,652 | 41 ms, 27 |
| 400 | 40 of them | 11 ms, 3,434 | 67 ms, 17,652 | 41 ms, 27 |
| 20 | all 20 | 11 ms, 2,240 | 19 ms, 1,414 | 11 ms, 28 |
| 20 | 2 of them | 2 ms, 224 | 4 ms, 1,414 | 9 ms, 28 |

- **No rollup of a 14-tick chart took more than about 110 ms of CPU,** with nothing cached.
- **One row per tick is the cheapest to write by three orders of magnitude, and the fastest to roll up a whole host.** It always reads and parses every node's cells, so a rollup of a small part of a host costs what a rollup of all of it does: 41 ms here against 11 ms by seek.
- **Every case gave the same checksum for the same set of nodes, in every layout.** Rolling up all 400 nodes gave the same cells as rolling up the 20 they fold into, so the merge gives the same answer however the resources are grouped.

## What was not measured

- A fill split into bounded steps, which a live host needs so other requests are served in between.
- Skipping a tick when nothing of the type was written since the tick before it.
- Stepping forward from one tick to the next by the versions written between them.
- A snapshot on an older ontology version, which needs migrating before it is aggregated. Every strategy needs the fields of the same snapshots, those that stood at some requested tick: at most 730,000 reads for 365 ticks here, of fewer distinct versions.
- Nodes that hold thousands of resources each, and hosts with thousands of nodes.
- A compact form for a cell that holds one value.
