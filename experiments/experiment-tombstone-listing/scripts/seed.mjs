#!/usr/bin/env node
/**
 * Builds the object: each table and its indexes, then the writes in order.
 *
 *   BASE=https://experiment-tombstone-listing.<account>.workers.dev node scripts/seed.mjs
 *
 * Indexes go on before the data, so each row is written as a live host would write it. A batch is
 * one transaction and names where it starts, so a rerun resumes where the last one stopped, and a
 * retried batch that had landed is skipped.
 */
import { WRITES } from '../src/fixture.js';
import { call, ddlOf, TABLES } from './lib.mjs';

const BATCH = Number(process.env.BATCH ?? 5000);
await call({ kind: 'ddl', sql: TABLES.flatMap(ddlOf) });
const info = await call({ kind: 'info', tables: TABLES });
for (const table of TABLES) {
  let seeded = info.seeded[table];
  let rowsWritten = 0;
  while (seeded < WRITES) {
    const out = await call({ kind: 'seed', table, from: seeded, count: Math.min(BATCH, WRITES - seeded) });
    seeded = out.seeded;
    if (out.skipped) continue;
    rowsWritten += out.rowsWritten;
    process.stdout.write(`\r${table}: ${seeded}/${WRITES} writes, ${out.workerMs} ms last batch   `);
  }
  console.log(`\n${table}: ${rowsWritten} rows written this run`);
}
const after = await call({ kind: 'info', tables: TABLES });
console.log(`${(after.databaseSize / 1e6).toFixed(1)} MB`);
for (const index of after.indexes) console.log(`  ${index.sql.replace(/\s+/g, ' ')}`);
