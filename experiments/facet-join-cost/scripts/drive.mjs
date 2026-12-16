#!/usr/bin/env node
// Drives the deployed Worker: seeds a fresh object, prints the query plans, then times every arm on
// every batch. Each request is timed inside Cloudflare by the Worker (src/index.js). Arms run
// interleaved, rep by rep, so drift spreads over all of them. Every join arm on a batch must
// produce the same checksum, or the script stops.
//   node scripts/drive.mjs [baseUrl]            raw figures go to results/run-<time>.json
//   REPS=9 LOOPS_SCALE=2 to change the reps, or the runs a request. Node's fetch needs
//   NODE_USE_ENV_PROXY=1 behind a proxy.
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'https://experiment-facet-join-cost.transformation.workers.dev';
const REPS = Number(process.env.REPS ?? 9);
const BATCHES = { b10: 10, b100: 100, b300: 300 };
// Each request runs its arm this many times, so a fast arm still spans many milliseconds.
const SCALE = Number(process.env.LOOPS_SCALE ?? 1);
const LOOPS = { b10: 20 * SCALE, b100: 5 * SCALE, b300: 2 * SCALE };
const ARMS = [
  'noop',
  'direct:include', 'direct:n1', 'direct:n1parallel',
  'facet:noop', 'facet:include', 'facet:n1', 'facet:n1parallel', 'facet:ping', 'facet:pingtogether',
  'entry:noop', 'entry:include', 'entry:n1',
];
const name = `run-${Date.now()}`;

async function get(path, params = {}) {
  const query = new URLSearchParams({ name, ...params });
  const response = await fetch(`${BASE}/${path}?${query}`);
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} ${JSON.stringify(params)}: ${response.status} ${text.slice(0, 500)}`);
  return JSON.parse(text);
}
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

console.log('seed', JSON.stringify(await get('seed')));
console.log('plan', JSON.stringify(await get('plan'), null, 1));

// Warm every arm once on every batch: the loaded module, the facet and the object's caches.
const sums = {};
for (const batch of Object.keys(BATCHES)) {
  for (const arm of ARMS) {
    const { result } = await get('measure', { arm, batch, loops: '1', reps: '1' });
    if (result?.orders !== undefined) {
      const key = JSON.stringify(result);
      sums[batch] ??= key;
      if (sums[batch] !== key) throw new Error(`${arm} on ${batch} joined ${key}, other arms ${sums[batch]}`);
    }
  }
  console.log(`warm ${batch}: every join arm gave ${sums[batch]}`);
}

const times = {};
for (let rep = 0; rep < REPS; rep++) {
  for (const batch of Object.keys(BATCHES)) {
    for (const arm of ARMS) {
      const { times: [ms] } = await get('measure', { arm, batch, loops: String(LOOPS[batch]), reps: '1' });
      ((times[batch] ??= {})[arm] ??= []).push(ms);
    }
  }
  process.stdout.write(`rep ${rep + 1}/${REPS} `);
}
console.log();

mkdirSync(new URL('../results/', import.meta.url), { recursive: true });
const file = new URL(`../results/${name}.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ base: BASE, reps: REPS, loops: LOOPS, sums, times }, null, 1));
console.log(`raw: results/${name}.json`);

// Per run of an arm: the median request less the median noop request, over the loops.
for (const [batch, orders] of Object.entries(BATCHES)) {
  const t = times[batch];
  const base = median(t.noop);
  const per = (arm) => (median(t[arm]) - base) / LOOPS[batch];
  console.log(`\n## ${batch}: ${orders} orders, ${orders * 5} line items, ${LOOPS[batch]} runs a request, noop request ${base} ms`);
  console.log('| Arm | ms a run | spread of requests (ms) |');
  console.log('|---|---|---|');
  for (const arm of ARMS.slice(1)) {
    console.log(`| ${arm} | ${per(arm).toFixed(2)} | ${Math.min(...t[arm])} to ${Math.max(...t[arm])} |`);
  }
  const crossing = per('facet:noop');
  const pingEach = (per('facet:ping') - crossing) / orders;
  const pingTogether = (per('facet:pingtogether') - crossing) / orders;
  const queryFacet = (per('facet:n1') - per('facet:include')) / orders;
  const queryDirect = (per('direct:n1') - per('direct:include')) / orders;
  console.log(`- one call from the object into the facet and back: ${crossing.toFixed(2)} ms`);
  console.log(`- one empty call from the facet back to the object, awaited: ${pingEach.toFixed(3)} ms; sent together: ${pingTogether.toFixed(3)} ms`);
  console.log(`- one more query of N+1 over the include: in the object ${queryDirect.toFixed(3)} ms, from the facet ${queryFacet.toFixed(3)} ms`);
}
