# Which structure holds a cube cell's `values`

Run 2026-11-29, deployed as `experiment-values-sketch` (workerd on Cloudflare, compatibility date 2026-10-01). It answers Q1 of [tasks/nebula-time-series-cube.md](../../tasks/nebula-time-series-cube.md). The raw run is `results/run-2026-11-29T16-22-29-980Z.json`, and every table it produces is in `results/analysis.md` (`node scripts/analyze.mjs <run>`).

## What was run

Each accuracy call generates 2,000,000 values from a seeded generator, splits them into 2,000 parts of 1,000 (or 20,000 parts of 100), builds one structure per part, and merges the parts in three orders: in sequence, shuffled, and pairwise as a rollup of rollups would. It also feeds one structure all the values with no merging. Each result is compared with the exact answer from the sorted values, at p50, p90, p95, p99, p99.9, p99.99 and p99.999. Parts are either split as generated (`iid`) or cut from the sorted values so each part covers its own slice of the range (`sorted`), which is the hardest case for a structure whose merge depends on order.

The structures, all written in `src/sketches.ts` with no dependency:

| Arm | What it is |
|---|---|
| `dd-map`, `dd-obj` | DDSketch at 1% relative error, buckets in a `Map` or a plain object |
| `dd-map-001` | DDSketch at 0.1% |
| `td-k1-200` | t-digest, arcsine scale, compression 200 |
| `td-k2-200`, `td-k2-100` | t-digest, logarithmic scale, compression 200 and 100 |
| `exact-map`, `exact-obj` | a count per distinct value |

The distributions: `lognormal` (cycle time in hours), `pareto` (a very heavy upper tail), `offset` (1000 plus or minus 1), `uniform` (0 to 100), `normal0` (centred on zero, half negative), and `points` (story points 1, 2, 3, 5, 8, 13, 21).

The REQ sketch was left out. I could not write it faithfully from memory, and a wrong one would have misled.

## Findings

### 1. DDSketch keeps its promise, and merging changes nothing

At 1%, the worst error against the true value across every distribution, both splits, both part sizes and all three merge orders was 0.97%. At 0.1% it was 0.09%. Every merge order returned the identical number to the structure fed everything, at every quantile. There is no drift to correct.

Worst error against the true value, lognormal, 2,000 parts, `iid`:

| Arm | p50 | p99 | p99.9 | p99.99 | p99.999 |
|---|---|---|---|---|---|
| `dd-map` | 0.91% | 0.16% | 0.90% | 0.52% | 0.97% |
| `dd-map-001` | 0.02% | 0.05% | 0.02% | 0% | 0.05% |
| `td-k1-200` | 0.10% | 1.1% | 6.3% | 47.3% | 91.8% |
| `td-k2-200` | 1.1% | 0.17% | 0.39% | 0.85% | 0.55% |
| `td-k2-100` | 4.0% | 1.9% | 1.2% | 2.0% | 0.54% |

### 2. t-digest's answer depends on its scale function and on merge order

The arcsine scale is unusable for far tails of heavy-tailed data: p99.99 was off by 47% on lognormal and by several hundred percent on Pareto. The logarithmic scale at compression 200 stayed within 2.6% everywhere in the tails. No t-digest arm gave the same answer in all three merge orders on continuous data. For `td-k2-200` the merged answer differed from the unmerged one by up to about 1% of the true value, and for `td-k2-100` by up to 16% at one quantile on the sorted split.

### 3. DDSketch's bad case is a spread that is narrow next to the values' size

On `offset`, the 1% sketch held every value in one bucket, so every quantile returned nearly the same number. Its value error is small (0.24% at worst) and its answer is useless: the rank of what it returns is nowhere near the rank asked for. The 0.1% sketch had six buckets and was little better. `uniform` shows the mild form: p99 is within 0.5% in value, which is half the width of the top 1%. t-digest handled both well.

This is predictable from a cell's own `min` and `max`: when `(max - min) / max` is not much larger than the error setting, the sketch cannot tell the values apart.

### 4. Values near zero inflate a DDSketch

`normal0` needed 1,186 buckets at 1% and 9,408 at 0.1%, against 536 and 4,727 for lognormal. A magnitude of 0.000001 gets buckets of its own, as does every decade up from it. A floor below which a magnitude counts as zero bounds this.

### 5. A small cell is no smaller as a sketch than as its values

| Per part | `dd-map` | `td-k2-200` | Raw values at 8 bytes |
|---|---|---|---|
| 1,000 lognormal values | 258 buckets, 2.1 KB JSON, 1.6 KB packed | 87 centroids, 1.9 KB JSON, 1.1 KB packed | 8.0 KB |
| 100 lognormal values | 80 buckets, 709 B JSON, 514 B packed | 71 centroids, 1.5 KB JSON, 876 B packed | 800 B |

Merged, the 1% sketch of all 2,000,000 lognormal values is 536 buckets and 5.5 KB of JSON, and that size is set by the range of the values, not their number. "Packed" is 6 bytes per bucket or 12 per centroid, and is an estimate, not a format that was written.

For `points`, a count per distinct value is 7 entries and about 100 bytes, exact, and merges exactly. A DDSketch of the same data returns 4.97 where the answer is 5.

### 6. CPU: adding is tens of nanoseconds, and a merge is microseconds per part

Median `cpuTimeMs` from Workers Logs over five calls each. A `gen` call only generates the values, `build` adds building the 2,000 parts, and `merge` adds merging them all five times.

| Dist | Arm | gen | build | merge x5 | Add, ns per value | Merge, µs per part |
|---|---|---|---|---|---|---|
| lognormal | `dd-map` | 182 | 319 | 428 | 69 | 11 |
| lognormal | `dd-obj` | 182 | 284 | 375 | 51 | 9 |
| lognormal | `td-k1-200` | 182 | 813 | 1266 | 316 | 45 |
| lognormal | `td-k2-200` | 182 | 749 | 915 | 284 | 17 |
| points | `exact-map` | 108 | 161 | 169 | 27 | 0.8 |
| points | `exact-obj` | 108 | 129 | 143 | 11 | 1.4 |

Read these as orders of magnitude. Each figure is a difference of two medians of five samples, the samples spread by 10 to 20% with one outlier in most groups, and `dd-map-001`'s build samples split into two clusters (about 337 and 557 ms), so its per-value figure is left out. What holds: t-digest costs about four to five times as much per added value as DDSketch, a plain object adds a little faster than a `Map` (a difference of about 35 ms over 2,000,000 values), and a merge costs about 10 µs for a 250-bucket part and about 1 µs for a 7-entry one.

That merge cost matters for a rollup. A chart of 365 ticks over 2,000 nodes is 730,000 merges: about 7 s of CPU if every cell holds 250 buckets, and under 1 s if cells are small.

## What this says for the cube

- **DDSketch at 1% for continuous numbers.** It is the only candidate whose merge is exact, which is what lets a rollup be the same in any order and lets a cached rollup be keyed by a set of nodes.
- **A count per distinct value while a cell is small, and for every field the ontology types as an integer or an enum.** Past a threshold of distinct values, the counts convert to buckets. The conversion gives the same buckets the values would have gone to directly, so merges stay independent of order.
- **A floor near zero**, set from the field where the ontology can give one.
- **A field whose spread is narrow next to its size needs a declared origin.** A cube definition that says "measure this relative to 1000" keeps the merge exact, since every cell of the definition shares it. Without one, the cell's `min` and `max` show when its percentiles cannot be trusted.
- **`Map` or object** is not decided by speed. The difference is small either way.

## What was not measured

- The REQ sketch.
- The hybrid above (exact counts converting to buckets). Its parts were measured separately, and its order-independence is argued, not run.
- Parts that differ from one another the way real nodes do, short of the `sorted` split, which is harsher.
- A size cap on the sketch. None was hit: the largest 1% sketch was 1,186 buckets.
- Storage cost in a Durable Object's SQLite, and the cost of reading a quantile.
