#!/usr/bin/env node
/**
 * Drives the deployed Worker and writes results/run-<time>.json:
 *
 *   SKETCH_KEY=<key> node scripts/run.mjs
 *
 * Accuracy calls return their numbers. CPU calls return a checksum only; their cost is the
 * invocation's cpuTimeMs in Workers Logs, joined afterwards by scripts/logs.mjs.
 */
import { writeFileSync } from 'node:fs';

const URL_ = process.env.SKETCH_URL ?? 'https://experiment-values-sketch.transformation.workers.dev';
const KEY = process.env.SKETCH_KEY;
if (!KEY) throw new Error('SKETCH_KEY is not set');
const REPS = Number(process.env.REPS ?? 5);

const calls = [];
let seq = 0;
const add = (params) => calls.push({ seq: ++seq, ...params });

const SKETCHES = ['dd-map', 'dd-map-001', 'td-k1-200', 'td-k2-200', 'td-k2-100'];
for (const dist of ['lognormal', 'pareto', 'offset', 'uniform', 'normal0', 'points']) {
  for (const arr of ['iid', 'sorted']) for (const arm of SKETCHES) add({ phase: 'accuracy', dist, arm, arr, parts: 2000 });
}
// Many tiny parts: 100 values each.
for (const arm of SKETCHES) add({ phase: 'accuracy', dist: 'lognormal', arm, arr: 'iid', parts: 20000 });
add({ phase: 'accuracy', dist: 'points', arm: 'exact-map', arr: 'iid', parts: 2000 });
add({ phase: 'accuracy', dist: 'points', arm: 'exact-obj', arr: 'iid', parts: 2000 });

const CPU = [
  ...['dd-map', 'dd-obj', 'dd-map-001', 'td-k1-200', 'td-k2-200', 'td-k2-100'].map((arm) => ({ dist: 'lognormal', arm })),
  ...['exact-map', 'exact-obj', 'dd-map', 'dd-obj'].map((arm) => ({ dist: 'points', arm })),
];
for (let rep = 0; rep < REPS; rep++) {
  for (const dist of ['lognormal', 'points']) add({ phase: 'gen', dist, arm: 'dd-map', arr: 'iid', parts: 2000, rep });
  for (const c of CPU) for (const phase of ['build', 'merge']) add({ phase, ...c, arr: 'iid', parts: 2000, k: 5, rep });
}

async function call(c) {
  const qs = new URLSearchParams(Object.entries(c).map(([k, v]) => [k, String(v)]));
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${URL_}/?${qs}`, { headers: { 'x-key': KEY } });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      c.result = (await res.json()).result;
      c.attempts = attempt;
      return;
    } catch (e) {
      if (attempt >= 4) { c.error = String(e); return; }
    }
  }
}

const out = { startedAt: new Date().toISOString(), url: URL_, records: calls };
const queue = [...calls];
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let c; (c = queue.shift());) { await call(c); if (c.seq % 20 === 0) console.log(`${c.seq}/${calls.length}`); }
}));
out.finishedAt = new Date().toISOString();
const file = `results/run-${out.startedAt.replace(/[:.]/g, '-')}.json`;
writeFileSync(new URL(`../${file}`, import.meta.url), JSON.stringify(out, null, 1));
console.log(`wrote ${file}; ${calls.filter((c) => c.error).length} errors, ${calls.filter((c) => c.attempts > 1).length} retried`);
