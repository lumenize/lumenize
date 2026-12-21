#!/usr/bin/env node
// Model spend so far, at list prices: `node experiments/studio-framing-eval/spend.mjs`.
// Studio's own calls come from each run's `drive.log` and the gate's logs, priced by
// `experiments/freehand-studio/tally.mjs`. The simulator's and the judge's come from `ledger.jsonl`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replies, costOf, PRICES } from '../freehand-studio/tally.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const rows = [];
const logs = [];
for (const d of ['gate', 'runs']) {
  const base = join(here, d);
  if (!existsSync(base)) continue;
  for (const f of readdirSync(base, { recursive: true })) if (String(f).endsWith('.log')) logs.push(join(base, String(f)));
}
for (const log of logs.sort()) {
  const rs = replies(readFileSync(log, 'utf8')).map((e) => e.data);
  rows.push([log.replace(here + '/', ''), rs.length, rs.reduce((a, d) => a + costOf(d), 0)]);
}
const p = PRICES.opus;
const by = {};
if (existsSync(join(here, 'ledger.jsonl'))) {
  for (const line of readFileSync(join(here, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean)) {
    const u = JSON.parse(line);
    const cost = ((u.input_tokens ?? 0) * p.input + (u.cache_read_input_tokens ?? 0) * p.cached
      + (u.cache_creation_input_tokens ?? 0) * p.write + (u.output_tokens ?? 0) * p.output) / 1e6;
    const k = `${u.purpose} calls`;
    by[k] = by[k] ?? [k, 0, 0];
    by[k][1]++;
    by[k][2] += cost;
  }
}
rows.push(...Object.values(by));
let total = 0;
for (const [name, n, cost] of rows) {
  total += cost;
  console.log(`${name.padEnd(48)} ${String(n).padStart(5)} calls  $${cost.toFixed(4)}`);
}
console.log(`${'TOTAL'.padEnd(48)} ${''.padStart(11)}  $${total.toFixed(4)}`);
