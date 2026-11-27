#!/usr/bin/env node
/**
 * Tables from result files scripts/logs.mjs has joined:
 *
 *   node scripts/analyze.mjs results/run-<run>.json [more files…]
 *
 * Warm, per rep: (the timed call's cpuTimeMs − the ping's just before it) / reps, the median over
 * rounds on each object, then the median across objects, with the objects' min–max beside it.
 * Cold: one rebuild right after the instance was ended, less the ping that followed it, the median
 * over every sample. Wall time the same way, from wallTimeMs.
 */
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (!files.length) throw new Error('usage: node scripts/analyze.mjs results/run-<run>.json …');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const fmt = (ms) => (ms === undefined || Number.isNaN(ms) ? '—' : ms >= 100 ? ms.toFixed(0) : ms >= 10 ? ms.toFixed(1) : ms >= 1 ? ms.toFixed(2) : ms.toFixed(3));

const warm = new Map(); const cold = new Map(); const objects = []; let unjoined = 0;
for (const f of files) {
  const out = JSON.parse(readFileSync(f, 'utf8'));
  objects.push(...out.objects);
  for (const r of out.records) {
    if (!r.run.logs || !r.ping.logs) { unjoined++; continue; }
    const key = `${r.n}|${r.what}|${r.arm}`;
    const per = warm.get(key) ?? new Map(); warm.set(key, per);
    const list = per.get(r.object) ?? []; per.set(r.object, list);
    list.push({ cpu: (r.run.logs.cpuMs - r.ping.logs.cpuMs) / r.reps, wall: (r.run.logs.wallMs - r.ping.logs.wallMs) / r.reps });
  }
  for (const c of out.cold ?? []) {
    if (!c.run.logs || !c.ping.logs) { unjoined++; continue; }
    const key = `${c.n}|${c.arm}`;
    const list = cold.get(key) ?? []; cold.set(key, list);
    list.push({ cpu: c.run.logs.cpuMs - c.ping.logs.cpuMs, wall: c.run.logs.wallMs - c.ping.logs.wallMs });
  }
}

console.log(`objects: ${objects.map((o) => `${o.instance} (${o.colo})`).join(', ')}; unjoined calls: ${unjoined}\n`);
console.log('| n | what | arm | cpu ms per rep | across objects | wall ms per rep |');
console.log('|---|---|---|---|---|---|');
for (const [key, per] of warm) {
  const [n, what, arm] = key.split('|');
  const cpus = [...per.values()].map((l) => median(l.map((x) => x.cpu)));
  const walls = [...per.values()].map((l) => median(l.map((x) => x.wall)));
  console.log(`| ${n} | ${what} | ${arm} | ${fmt(median(cpus))} | ${fmt(Math.min(...cpus))}–${fmt(Math.max(...cpus))} | ${fmt(median(walls))} |`);
}
console.log('\n| n | rebuild, cold | cpu ms | wall ms | samples |');
console.log('|---|---|---|---|---|');
for (const [key, list] of cold) {
  const [n, arm] = key.split('|');
  console.log(`| ${n} | ${arm} | ${fmt(median(list.map((x) => x.cpu)))} | ${fmt(median(list.map((x) => x.wall)))} | ${list.length} |`);
}
for (const o of objects) if (o.writes) console.log(`\nrows written, ${o.instance}: ${JSON.stringify(o.writes)}`);
