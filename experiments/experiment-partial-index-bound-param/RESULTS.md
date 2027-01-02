# A partial index and a bound parameter, in a Durable Object

**A Durable Object's SQLite uses a partial index when the query states the index's condition with a bound parameter, as long as the bound value equals the index's constant.** Measured deployed on 2026-12-16, in the Worker `experiment-partial-index-bound-param`. `results/deployed.json` is the raw answer.

## Why it was asked

A partial index is used only when the query's WHERE implies the index's WHERE. SQLite proves that by matching terms, and `latest = ?` does not match `latest = 1` as text. Since about version 3.21 the planner may look at a bound value and prepare the statement again when the value changes. Whether a Durable Object takes that path was not known, and the question had come up twice.

## The setup

`src/index.ts` builds three tables of 2000 rows. Each has one index, and the index is partial:

| Table | Index | Rows the index holds |
|---|---|---|
| `ByFlag` | `(stage) WHERE latest = 1` | 200 |
| `ByText` | `(stage) WHERE validTo = '9999-01-01T00:00:00.000Z'` | 200 |
| `ByNull` | `(note) WHERE note IS NOT NULL` | 20 |

Each arm asks for `stage = 'open'`. A statement that uses the index reads about 20 rows, and one that cannot reads all 2000. So `rowsRead` says which happened, and `EXPLAIN QUERY PLAN` says what the planner chose. Each arm ran three times, with the same answer each time.

## The result

| Arm | Condition, and what was bound | Plan | Rows read | Rows answered |
|---|---|---|---|---|
| flag, literal | `latest = 1` | index | 21 | 20 |
| flag, bound 1 | `latest = ?`, 1 | index | 21 | 20 |
| flag, bound 0 | `latest = ?`, 0 | scan | 2000 | 180 |
| flag, bound 1 after bound 0 | `latest = ?`, 1 | index | 21 | 20 |
| flag, bound `true` | `latest = ?`, `true` | scan | 2000 | 0 |
| text, literal | `validTo = '9999-…'` | index | 21 | 20 |
| text, bound | `validTo = ?`, the same text | index | 21 | 20 |
| text, bound other | `validTo = ?`, another moment | scan | 2000 | 180 |
| not null, bound | `note = ?` | index | 20 | 20 |
| no index possible | none | scan | 2000 | 200 |
| flag, literal, `INDEXED BY` | `latest = 1` | index | 21 | 20 |
| flag, bound 1, `INDEXED BY` | `latest = ?`, 1 | refused: `no query solution` | none | none |

## What it shows

- **A bound value that equals the index's constant gets the index,** for an integer and for text. The plan and the rows read are the literal's.
- **The plan follows the value at each call.** The same statement text scanned when it was bound to 0, and used the index again when it was next bound to 1. So a bound value never gets a wrong answer from the index.
- **`IS NOT NULL` needs no look at the value.** Any equality implies it.
- **A JavaScript `true` is not 1 to a bound parameter.** Bound to an INTEGER flag it matched no row, where 1 matched 20. It raised no error.
- **`INDEXED BY` naming the partial index refuses a bound condition.** The two `INDEXED BY` arms were added on 2026-12-16, after the rest, and are in `results/deployed-indexed-by.json`. SQLite plans the statement before any value is bound, and `INDEXED BY` forbids the scan it would otherwise fall back to, so it refuses with `no query solution`. Node's SQLite 3.53.3 refuses it the same way. The literal is used.
- **`sqlite_version()` is refused,** so the version this ran on is not recorded.

## What it does not show

How much a re-prepare costs when one statement's bound value alternates. Each arm here ran the same value three times.
