# experiment-facet-join-cost — results

**Run 2026-12-16, deployed as `test-facet-join-cost`, compatibility date 2026-10-01.** The source now names the Worker `experiment-facet-join-cost`, as `.claude/rules/workflow.md` § *Experiments* asks, so a rerun deploys under that name. It asks what a query costs when a facet makes it, against the same query made in the Durable Object that loaded the facet. It then asks what that cost does to a join written in a facet, as a stored procedure would write it. [facet-callback](../facet-callback/RESULTS.md) priced a call back that writes. This experiment prices one that reads.

## The setup

One Durable Object, `Store`, holds 410 orders and 2,050 line items in the resources engine's `Snapshots` table. Each type has a partial index on the field a query looks up, written as the engine writes its indexes. `plan` shows SQLite searching by those indexes for every query below.

A query is a stand-in for the engine: equality or `$in` on one field of a type's current rows, with values bound and each row decoded. A `$in` longer than 100 values is read in chunks of 100, because the engine refuses a filter that binds more (`MAX_BOUND_PARAMS` in `packages/resources/src/query/where.ts`).

Each batch of orders is joined to its line items, five to an order, in three ways:

- **include:** one query for the orders, then one `$in` query for their items, chunked.
- **N+1:** one query for the orders, then one query for each order's items, each awaited.
- **N+1 together:** the same queries, every item query sent before any is awaited.

Each join runs in one of three places, and all three run the very same function:

- **direct:** in the object.
- **facet:** in a facet loaded through the Worker Loader, reading through an `RpcTarget` the object hands it.
- **entry:** in a plain loaded entrypoint, reading the same way.

The Worker times each request to the object from inside Cloudflare, so the internet between the caller and the Worker is in no figure. A Worker's clock moves when I/O completes, and the object's answer is I/O, so each request's figure is the object's wall time plus one hop. That hop was about 10 ms, so the object sat in another location from the Worker. Every figure below has the median hop subtracted and is divided by the runs in a request.

Two runs, each on a fresh object, timed every arm 9 times, interleaved. Every join arm on a batch produced the same orders, items and total, or the driver would have stopped. Raw figures are in `results/`.

## What it found

**A query made from the facet costs about 0.06 to 0.24 ms. Made in the object, it costs too little to measure.** So N+1 is no longer free across the boundary, but each extra query costs a fraction of a millisecond.

| | Run 1 | Run 2 |
|---|---|---|
| One more query of the N+1, made in the object | under 0.025 ms | within 0.005 ms of zero |
| One more query of the N+1, made from the facet | 0.18 to 0.24 ms | 0.06 to 0.09 ms |
| One call from the facet to the object that does nothing | 0.12 to 0.15 ms | 0.04 to 0.06 ms |

A query from the facet costs an empty call plus its rows. Run 2 was about twice as fast as run 1 in every arm, the object's own arms included. So the absolute figures moved with the machine, and the ratios held.

**A join of 100 or 300 orders, in milliseconds a join:**

| Orders | Run | direct include | direct N+1 | facet include | facet N+1 | facet N+1 together | entry N+1 |
|---|---|---|---|---|---|---|---|
| 100 | 1 | 3.8 | 6.0 | 13.2 | 37.0 | 34.4 | 32.6 |
| 100 | 2 | 3.0 | 2.9 | 7.1 | 13.3 | 17.4 | 13.1 |
| 300 | 1 | 15.5 | 15.0 | 30.5 | 101.5 | 95.0 | 97.5 |
| 300 | 2 | 7.5 | 8.8 | 15.3 | 41.3 | 51.3 | 42.5 |

- **In the object, the include and N+1 cost about the same** at every batch size. The largest gap was 3.8 ms against 6.0 ms, at 100 orders in run 1.
- **From the facet, N+1 costs 4.5 to 7 times the same N+1 in the object.**
- **From the facet, the include costs 2 to 3.5 times the include in the object.** It makes two calls, so what it adds is mostly the rows it carries. At 100 orders, 600 rows come into the facet as query results. They go back to the object as the joined result, as a procedure's result would.
- **Sending the queries together does not help.** It costs the same as awaiting each, or more. The cost is work done for each call, not time spent waiting for one. Writes behave otherwise: [facet-callback](../facet-callback/RESULTS.md) found an awaited write waits about 20 ms on its confirmation, and sending writes together removes that wait.
- **An entrypoint costs what a facet costs.**

The 10-order batch shows the same pattern at a smaller scale; `scripts/summarize.mjs` prints it.

## What it means for joins

- **A procedure in a facet should read in batches,** with `$in`. Written that way, a join of 100 orders cost 7 to 13 ms, against 3 to 4 ms in the object.
- **An engine-side include would save a facet little over a `$in` it writes itself.** Its one call would still carry the same rows across. The measured facet include is close to what it would cost.
- **So the case for a declarative join is not the facet's cost.** A procedure already answers a client in one round trip. What a procedure does not give is a join a page can subscribe to, or one a client can ask for when nobody wrote a procedure.

## What this does not cover

- **The stand-in decodes each row with `JSON.parse`.** The engine uses structured-clone's `parse`, which costs more for each row. That cost falls on the object in every arm, so it adds the same to each.
- **The stand-in does no work for each query beyond SQL.** The engine compiles a filter and checks access for each query, and that is paid in the object even from a facet. It would make an N+1 in the object cost more, and narrow the ratio between the arms.
- **The table holds current rows only,** with no history beside them. The partial indexes hold current rows only either way.
- **A cold facet is not in any figure.** Each arm was warmed first. [facet-callback](../facet-callback/RESULTS.md) measured a first request that loads the module at 380 to 530 ms.
- **Billing is not measured.** Whether a call between an object and its facet is billed as a request is not known here.
- **One location for each run.** The two runs differed by a factor of two, so a third may land anywhere near that range.

## How to run it

```sh
npm run deploy                                    # as test-facet-join-cost
node scripts/drive.mjs [base-url]                 # behind a proxy, set NODE_USE_ENV_PROXY=1 and NODE_EXTRA_CA_CERTS
LOOPS_SCALE=2 node scripts/drive.mjs              # twice the runs a request, as run 2
node scripts/summarize.mjs                        # one table from every results/run-*.json
```

Run 1 is `results/run-1797454919659.json`, with 20, 5 and 2 runs a request for 10, 100 and 300 orders. Run 2 is `results/run-1797454987154.json`, with twice those.
