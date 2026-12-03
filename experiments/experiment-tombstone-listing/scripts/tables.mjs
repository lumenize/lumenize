#!/usr/bin/env node
/** Prints a reads result file as a Markdown table: node scripts/tables.mjs results/reads-<time>.json */
import { readFileSync } from 'node:fs';

const out = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const fmt = (ms) => (Number.isNaN(ms) ? 'n/a' : ms >= 10 ? `${ms.toFixed(0)} ms` : ms >= 1 ? `${ms.toFixed(1)} ms` : `${(ms * 1000).toFixed(0)} µs`);
const cpu = (r) => {
  const per = r.timed.filter((t) => t.logs).map((t) => t.logs.cpuMs / t.reps);
  return { med: median(per), min: Math.min(...per), max: Math.max(...per), n: per.length };
};
const noops = (out.noops ?? []).filter((n) => n.logs).map((n) => n.logs.cpuMs);
console.log(`Empty invocations: ${noops.length} joined, median ${median(noops)} ms, max ${Math.max(...noops)} ms\n`);
console.log('| Case | Results | rowsRead | CPU (median) | min – max | reps | joined |');
console.log('|---|---|---|---|---|---|---|');
for (const r of out.records) {
  const c = r.isTimed ? cpu(r) : null;
  console.log(`| ${r.arm} | ${r.first.rows} | ${r.first.rowsRead} | ${c ? fmt(c.med) : 'plan only'} | ${c ? `${fmt(c.min)} – ${fmt(c.max)}` : ''} | ${r.reps} | ${c ? `${c.n}/${r.timed.length}` : ''} |`);
}
console.log('\n### Plans\n');
for (const r of out.records) console.log(`- \`${r.id}\`: ${JSON.stringify(r.first.plan)}`);
