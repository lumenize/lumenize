#!/usr/bin/env node
/**
 * Runs the cases and writes results/<mode>-<time>.json. RESULTS.md has the question and findings.
 *
 *   BASE=https://experiment-tombstone-listing.<account>.workers.dev MODE=reads node scripts/measure.mjs
 *   node scripts/logs.mjs results/reads-<time>.json     # joins Workers Logs cpuTimeMs
 *   node scripts/tables.mjs results/reads-<time>.json   # prints the tables RESULTS.md carries
 *
 * MODE=reads: each case is first called once with EXPLAIN QUERY PLAN, which answers the plan and
 * what the sql cursor counted. It is then timed ROUNDS times: a timed call runs the case `reps`
 * times in one invocation and nothing else, and that invocation's cpuTimeMs in Workers Logs,
 * divided by `reps`, is the case's CPU. Rounds run in a new random order each, and both tables
 * sit on one object, so arms are compared on one host.
 *
 * MODE=writes: ten of each kind of write on each table, with each statement's rowsWritten. Run it
 * after the reads, since it adds rows.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LISTED, TOMBSTONES } from '../src/fixture.js';
import { BASE, call, RESULTS, TABLES, tombstones, written } from './lib.mjs';

const MODE = process.env.MODE ?? 'reads';
const TARGET_MS = Number(process.env.TARGET_MS ?? 250);
const MAX_REPS = 3000;
const ROUNDS = Number(process.env.ROUNDS ?? 5);

mkdirSync(RESULTS, { recursive: true });
const run = new Date().toISOString().replace(/[:.]/g, '-');
const file = join(RESULTS, `${MODE}-${run}.json`);
const out = { run, mode: MODE, base: BASE, startedAt: new Date().toISOString(), config: { TARGET_MS, MAX_REPS, ROUNDS }, noops: [], records: [] };
const save = () => writeFileSync(file, JSON.stringify(out, null, 1));

if (MODE === 'writes') {
  for (const table of TABLES) {
    const res = await call({ kind: 'writes', table, n: 10 });
    out.records.push({ table, tally: res.tally });
    console.log(table, JSON.stringify(res.tally));
  }
  out.finishedAt = new Date().toISOString();
  save();
  console.log(`wrote ${file}`);
  process.exit(0);
}

// ─── MODE=reads ──────────────────────────────────────────────────────
// A tombstone is a deleted row; the resource is deleted now when no row of it opened later.
const COLS = 't.resourceId, t.nodeId, t.validFrom, t.recordedClaims, t.value';
const latest = (table) => `NOT EXISTS (SELECT 1 FROM ${table} n WHERE n.resourceId = t.resourceId AND n.validFrom > t.validFrom)`;
const listing = (table, index, tail = 'ORDER BY t.resourceId') =>
  `SELECT ${COLS} FROM ${table} t${index ? ` INDEXED BY ${index}` : ''} WHERE t.typeName = ? AND t.deleted = 1 AND ${latest(table)} ${tail}`;
const sql = (text, params = ['Deal']) => ({ kind: 'sql', sql: text, params });

const cases = [
  // Both arms read S_T, which holds every index, so one table and one host serve both.
  { id: 'written', arm: 'through idx_written', op: sql(listing('S_T', written('S_T'))), timed: true },
  { id: 'tombstones', arm: 'through the tombstone index', op: sql(listing('S_T', tombstones('S_T'))), timed: true },
  // What SQLite picks when the statement names no index, on each table.
  { id: 'pick.S_Z', arm: 'no index named, no tombstone index', op: sql(listing('S_Z', null)), timed: true },
  { id: 'pick.S_T', arm: 'no index named, tombstone index there', op: sql(listing('S_T', null)), timed: false },
  // Every tombstone, without the test that the resource is still deleted: what that test costs.
  { id: 'tombstones.all', arm: 'tombstone index, every tombstone', op: sql(`SELECT ${COLS} FROM S_T t INDEXED BY ${tombstones('S_T')} WHERE t.typeName = ? AND t.deleted = 1 ORDER BY t.resourceId`), timed: true },
  // A page of the listing after a cursor, as a query's page read asks for it.
  { id: 'tombstones.page', arm: 'tombstone index, a page of 50 after a cursor', op: sql(listing('S_T', tombstones('S_T'), 'AND t.resourceId > ? ORDER BY t.resourceId LIMIT 50'), ['Deal', '80000000-0000-4000-a000-000000000000']), timed: true },
  // A type with no tombstone at all, which is nearly every listing a page opens.
  { id: 'written.none', arm: 'through idx_written, a type with none deleted', op: sql(listing('S_T', written('S_T')), ['Contact']), timed: true },
  { id: 'tombstones.none', arm: 'through the tombstone index, a type with none deleted', op: sql(listing('S_T', tombstones('S_T')), ['Contact']), timed: true },
];

/** Microseconds one rep is guessed to take, from what the first call counted. Only sizes `reps`. */
const guessUs = (first) => 50 + (first.rowsRead ?? 0) * 12;

for (let i = 0; i < 5; i++) out.noops.push(await call({ kind: 'noop' }));
// Pass 1: every case once, with its plan and counts, which also sizes its reps.
for (const c of cases) {
  const record = { ...c, isTimed: c.timed, timed: [] };
  record.first = await call({ ...c.op, explain: true, reps: 1 });
  record.reps = Math.max(1, Math.min(MAX_REPS, Math.round((TARGET_MS * 1000) / guessUs(record.first))));
  out.records.push(record);
  console.log(`${c.id}: ${record.first.rows} rows, ${record.first.rowsRead} read, check ${record.first.check}, reps ${record.reps}\n  ${record.first.plan.join('\n  ')}`);
}
// The fixture says what a right listing holds, so a wrong statement stops the run here.
const rowsOf = (id) => out.records.find((r) => r.id === id).first;
for (const id of ['written', 'tombstones', 'pick.S_Z', 'pick.S_T']) {
  if (rowsOf(id).rows !== LISTED || rowsOf(id).check !== rowsOf('written').check) throw new Error(`${id} listed ${rowsOf(id).rows}, check ${rowsOf(id).check}`);
}
if (rowsOf('tombstones.all').rows !== TOMBSTONES) throw new Error(`tombstones.all listed ${rowsOf('tombstones.all').rows}`);
if (rowsOf('written.none').rows !== 0 || rowsOf('tombstones.none').rows !== 0) throw new Error('a Contact was listed');
save();
// Pass 2: ROUNDS timed calls of each case, in a new random order each round.
const shuffle = (xs) => {
  for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; }
  return xs;
};
const timedIdx = out.records.map((r, k) => (r.isTimed ? k : -1)).filter((k) => k >= 0);
for (let round = 0; round < ROUNDS; round++) {
  for (const [n, k] of shuffle([...timedIdx]).entries()) {
    const record = out.records[k];
    const timed = await call({ ...record.op, reps: record.reps });
    record.timed.push({ seq: timed.seq, round, reps: record.reps, workerMs: timed.workerMs, workerColo: timed.workerColo });
    // A labeled no-op after each timed call anchors the join when a heavy call's own line is dropped.
    out.noops.push(await call({ kind: 'noop' }));
    process.stdout.write(`\rround ${round + 1}/${ROUNDS} ${n + 1}/${timedIdx.length}`.padEnd(60));
  }
  save();
}
out.finishedAt = new Date().toISOString();
save();
console.log(`\nwrote ${file}`);
