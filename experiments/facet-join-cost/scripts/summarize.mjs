#!/usr/bin/env node
// Prints one table from every results/run-*.json: per run of an arm, the median request less the
// median noop request, over the runs a request.   node scripts/summarize.mjs
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../results/', import.meta.url);
const runs = readdirSync(dir).filter((f) => f.startsWith('run-')).sort().map((f) => ({ f, ...JSON.parse(readFileSync(new URL(f, dir))) }));
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const ORDERS = { b10: 10, b100: 100, b300: 300 };
const fmt = (n) => (Math.abs(n) < 1 ? n.toFixed(3) : n.toFixed(1));

for (const batch of Object.keys(ORDERS)) {
  const rows = runs.map(({ f, times, loops }) => {
    const t = times[batch];
    const base = median(t.noop);
    const per = (arm) => (median(t[arm]) - base) / loops[batch];
    const n = ORDERS[batch];
    return {
      run: f.replace('.json', ''),
      'direct include': per('direct:include'),
      'direct N+1': per('direct:n1'),
      'facet include': per('facet:include'),
      'facet N+1': per('facet:n1'),
      'facet N+1 together': per('facet:n1parallel'),
      'entry N+1': per('entry:n1'),
      'empty call from facet': (per('facet:ping') - per('facet:noop')) / n,
      'query in object': (per('direct:n1') - per('direct:include')) / n,
      'query from facet': (per('facet:n1') - per('facet:include')) / n,
    };
  });
  const cols = Object.keys(rows[0]);
  console.log(`\n### ${batch}: ${ORDERS[batch]} orders`);
  console.log(`| ${cols.join(' | ')} |`);
  console.log(`|${cols.map(() => '---').join('|')}|`);
  for (const row of rows) console.log(`| ${cols.map((c) => (typeof row[c] === 'number' ? fmt(row[c]) : row[c])).join(' | ')} |`);
}
