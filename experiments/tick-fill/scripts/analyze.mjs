#!/usr/bin/env node
/** Prints the median cpuTimeMs and rows read per case, over every run in results/: node scripts/analyze.mjs */
import { readdirSync, readFileSync } from 'node:fs';
const dir = new URL('../results/', import.meta.url);
const groups = new Map();
for (const f of readdirSync(dir).filter((f) => f.startsWith('run-'))) {
  for (const r of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).records) {
    const key = [r.kind, r.object, String(r.n).padStart(3), r.arm ?? r.layout].join(' | ');
    if (!groups.has(key)) groups.set(key, { cpu: [], r });
    const g = groups.get(key);
    if (r.logs) g.cpu.push(r.logs.cpuMs);
    if (!r.error) g.r = r;
  }
}
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 'failed');
console.log('| kind | host | ticks | arm | median cpuTimeMs | samples | rowsRead | cells | rowsWritten | grew, bytes |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const key of [...groups.keys()].sort()) {
  const { cpu, r } = groups.get(key);
  console.log(`| ${key} | ${med(cpu)} | ${cpu.join(' ')} | ${r.rowsRead ?? ''} | ${r.cells ?? ''} | ${r.rowsWritten ?? ''} | ${r.grew ?? ''} |`);
}
