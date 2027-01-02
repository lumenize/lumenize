#!/usr/bin/env node
/**
 * Runs every fill strategy and both storage layouts, and writes results/run-<time>.json:
 *
 *   FILL_KEY=<key> node scripts/measure.mjs
 *
 * A call's cost is its object invocation's cpuTimeMs in Workers Logs, joined by scripts/logs.mjs.
 */
import { writeFileSync } from 'node:fs';
import { call, OBJECTS, ticksOf, URL_ } from './lib.mjs';

const ROUNDS = Number(process.env.ROUNDS ?? 3);
const ARMS = (process.env.ARMS ?? 'sweep-pk,sweep-written,sweep-two-pass,seek').split(',');
const ONLY_FILL = Boolean(process.env.ARMS);
const TICKS = [12, 52, 365];
const out = { startedAt: new Date().toISOString(), url: URL_, records: [], plans: {}, errors: [] };

const run = async (rec, op) => {
  try { Object.assign(rec, await call(rec.object, op)); } catch (e) { rec.error = String(e); out.errors.push(rec); }
  out.records.push(rec);
};

// Plans, untimed.
for (const arm of ONLY_FILL ? ARMS : [...ARMS, 'asof']) {
  const r = await call('d100', { kind: 'fill', arm, ticks: ticksOf('d100', 2), explain: true });
  out.plans[arm] = r.plan;
}

for (let round = 0; round < ROUNDS; round++) {
  const cases = [];
  for (const object of Object.keys(OBJECTS)) {
    for (const n of TICKS) for (const arm of ARMS) cases.push({ object, n, arm });
    if (!ONLY_FILL) cases.push({ object, n: 12, arm: 'asof' });
  }
  cases.sort(() => Math.random() - 0.5);
  for (const c of cases) {
    await run({ kind: 'fill', round, ...c }, { kind: 'fill', arm: c.arm, ticks: ticksOf(c.object, c.n) });
    process.stdout.write(`\rround ${round}: ${out.records.length} calls   `);
  }
}

// Storage, once each, under a name of its own.
const stamp = Date.now();
for (const object of ONLY_FILL ? [] : Object.keys(OBJECTS)) {
  for (const [layout, n] of [['cell', 52], ['tick', 52], ['tick', 365]]) {
    await run({ kind: 'store', object, layout, n }, { kind: 'store', layout, def: `${layout}-${n}-${stamp}`, ticks: ticksOf(object, n) });
  }
}

out.finishedAt = new Date().toISOString();
const file = `results/run-${out.startedAt.replace(/[:.]/g, '-')}.json`;
writeFileSync(new URL(`../${file}`, import.meta.url), JSON.stringify(out, null, 1));
console.log(`\nwrote ${file}; ${out.errors.length} errors, ${out.records.filter((r) => r.attempts > 1).length} retried`);
