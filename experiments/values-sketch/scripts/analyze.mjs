#!/usr/bin/env node
/** Prints the tables RESULTS.md is written from: node scripts/analyze.mjs results/run-<run>.json */
import { readFileSync } from 'node:fs';
const out = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const acc = out.records.filter((r) => r.phase === 'accuracy' && r.result);
const pct = (x) => (x * 100 < 0.005 ? '0' : (x * 100).toFixed(x * 100 < 1 ? 2 : 1)) + '%';
const QN = ['p50', 'p90', 'p95', 'p99', 'p99.9', 'p99.99', 'p99.999'];

for (const metric of ['relErr', 'tailRankErr']) {
  console.log(`\n## ${metric}, worst of the three merge orders\n`);
  console.log(`| dist | parts | arr | arm | ${QN.join(' | ')} |`);
  console.log(`|---|---|---|---|${QN.map(() => '---').join('|')}|`);
  for (const r of acc) {
    const worst = QN.map((_, i) => Math.max(r.result.seq[i][metric], r.result.shuffled[i][metric], r.result.tree[i][metric]));
    console.log(`| ${r.dist} | ${r.parts} | ${r.arr} | ${r.arm} | ${worst.map(pct).join(' | ')} |`);
  }
}

console.log('\n## Does merging change the answer? Largest gap between any merge order and one sketch fed everything, as a fraction of the true value\n');
console.log('| dist | parts | arr | arm | p50 | p99 | p99.9 | p99.99 | p99.999 | orders agree |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of acc) {
  const gap = (i) => Math.max(...['seq', 'shuffled', 'tree'].map((o) => Math.abs(r.result[o][i].est - r.result.single[i].est) / Math.abs(r.result.single[i].truth)));
  const agree = QN.every((_, i) => r.result.seq[i].est === r.result.shuffled[i].est && r.result.seq[i].est === r.result.tree[i].est);
  console.log(`| ${r.dist} | ${r.parts} | ${r.arr} | ${r.arm} | ${[0, 3, 4, 5, 6].map((i) => pct(gap(i))).join(' | ')} | ${agree ? 'yes' : 'no'} |`);
}

console.log('\n## Size\n');
console.log('| dist | parts | arr | arm | part units | part JSON B | part packed B | merged units | merged JSON B | merged packed B |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of acc) {
  const p = r.result.part;
  const m = r.result.merged;
  console.log(`| ${r.dist} | ${r.parts} | ${r.arr} | ${r.arm} | ${p.units.toFixed(1)} | ${p.json.toFixed(0)} | ${p.packed.toFixed(0)} | ${m.units} | ${m.json} | ${m.packed} |`);
}

const cpu = out.records.filter((r) => r.phase !== 'accuracy');
if (cpu.some((r) => r.logs)) {
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
  const of = (f) => cpu.filter((r) => r.logs && f(r)).map((r) => r.logs.cpuMs);
  console.log('\n## CPU, median cpuTimeMs from Workers Logs (2,000,000 values in 2000 parts)\n');
  console.log('| dist | arm | gen | build | merge x5 | add, ns per value | merge, µs per part | samples |');
  console.log('|---|---|---|---|---|---|---|---|');
  const seen = new Set();
  for (const r of cpu) {
    if (r.phase === 'gen') continue;
    const id = `${r.dist}|${r.arm}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const gen = med(of((x) => x.phase === 'gen' && x.dist === r.dist));
    const b = of((x) => x.phase === 'build' && x.dist === r.dist && x.arm === r.arm);
    const m = of((x) => x.phase === 'merge' && x.dist === r.dist && x.arm === r.arm);
    const build = med(b);
    const merge = med(m);
    console.log(`| ${r.dist} | ${r.arm} | ${gen} | ${build} | ${merge} | ${(((build - gen) / 2e6) * 1e6).toFixed(0)} | ${(((merge - build) / 5 / 2000) * 1000).toFixed(1)} | ${b.length}+${m.length} |`);
  }
}
