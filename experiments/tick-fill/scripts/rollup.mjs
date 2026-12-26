#!/usr/bin/env node
/**
 * Stores a 14-tick chart's cells both ways, then reads them back and rolls them up over a set of
 * nodes, and writes results/rollup-<time>.json:
 *
 *   FILL_KEY=<key> node scripts/rollup.mjs
 *
 * `groups` folds the fixture's 400 nodes into fewer, so a node holds more Deals: 400 leaves about
 * 5 Deals a node, 20 gives about 100. A call's cost is its invocation's cpuTimeMs in Workers Logs.
 */
import { writeFileSync } from 'node:fs';
import { uuid } from '../src/fixture.js';
import { call, ticksOf, URL_ } from './lib.mjs';

const OBJECT = 'd100';
const TICKS = 14;
const REPS = 5;
const ROUNDS = 3;
const stamp = Date.now();
const out = { startedAt: new Date().toISOString(), url: URL_, records: [] };
const ticks = ticksOf(OBJECT, TICKS);
const run = async (rec, op) => { try { Object.assign(rec, await call(OBJECT, op)); } catch (e) { rec.error = String(e); } out.records.push(rec); };

// A first fill at this size, both ways.
for (let round = 0; round < ROUNDS; round++) {
  for (const arm of ['seek-current', 'sweep-pk']) await run({ kind: 'fill', object: OBJECT, n: TICKS, arm, round }, { kind: 'fill', arm, ticks });
}

const defs = {};
for (const groups of [400, 20]) {
  for (const layout of ['cell', 'tick']) {
    const def = `${layout}-g${groups}-${TICKS}-${stamp}`;
    defs[`${layout}|${groups}`] = def;
    await run({ kind: 'store', object: OBJECT, n: TICKS, layout, groups }, { kind: 'store', layout, def, ticks, groups: groups === 400 ? undefined : groups });
  }
}

for (let round = 0; round < ROUNDS; round++) {
  const cases = [];
  for (const groups of [400, 20]) {
    const all = Array.from({ length: groups }, (_, k) => (groups === 400 ? uuid(1, k) : `g${k}`));
    for (const [share, nodes] of [['all', all], ['tenth', all.slice(0, groups / 10)]]) {
      cases.push({ layout: 'cell', via: 'range', groups, share, nodes });
      cases.push({ layout: 'cell', via: 'in', groups, share, nodes });
      cases.push({ layout: 'tick', via: 'range', groups, share, nodes });
    }
  }
  cases.sort(() => Math.random() - 0.5);
  for (const c of cases) {
    const { nodes, ...rec } = c;
    await run({ kind: 'rollup', object: OBJECT, n: TICKS, reps: REPS, round, nodeCount: nodes.length, ...rec },
      { kind: 'rollup', layout: c.layout, via: c.via, def: defs[`${c.layout}|${c.groups}`], ticks, nodes, reps: REPS });
  }
  process.stdout.write(`\rround ${round} done   `);
}

out.finishedAt = new Date().toISOString();
const file = `results/rollup-${out.startedAt.replace(/[:.]/g, '-')}.json`;
writeFileSync(new URL(`../${file}`, import.meta.url), JSON.stringify(out, null, 1));
console.log(`\nwrote ${file}; ${out.records.filter((r) => r.error).length} errors`);
