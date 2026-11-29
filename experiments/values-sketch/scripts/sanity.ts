// A small run under Node, to catch a wrong sketch before deploying: npx tsx scripts/sanity.ts
import { accuracy } from '../src/core';
for (const dist of ['lognormal', 'offset', 'normal0', 'points']) {
  for (const arm of ['dd-map', 'dd-obj', 'td-k1-200', 'td-k2-200', 'exact-map', 'exact-obj']) {
    if (arm === 'dd-obj' && dist === 'normal0') continue;
    if (arm.startsWith('exact') && dist !== 'points') continue;
    const r = accuracy({ dist, arm, n: 200_000, parts: 200, arr: 'iid', k: 1 });
    const f = (rows: typeof r.seq) => rows.map((x) => x.relErr.toExponential(1)).join(' ');
    console.log(dist.padEnd(10), arm.padEnd(10), 'units', String(r.merged.units).padStart(5), '| single', f(r.single), '| seq', f(r.seq));
  }
}
