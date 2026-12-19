#!/usr/bin/env node
// Round-trip time, measured here, of a request whose run makes N calls back. Each rep uses a
// fresh object, warmed by two n=0 requests (the second is the baseline), then one run whose
// every call WRITES, then the same run again, whose every call only reads ('exists').
//   node scripts/time.mjs [facet|entry|direct] [plain|bcw] [together]
const B = 'https://experiment-facet-callback.transformation.workers.dev';
const kind = process.argv[2] ?? 'facet';
const mode = process.argv[3] ?? 'plain';
const REPS = 7;
const gap = process.argv[4] === 'together' ? '&gap=-1' : '';
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
async function once(name, n, expect) {
  const t = performance.now();
  const r = await fetch(`${B}/${name}/${mode}?kind=${kind}&n=${n}${gap}`);
  const body = await r.json();
  const ms = performance.now() - t;
  if (body.value?.calls !== n || (n > 0 && body.value.first !== expect)) throw new Error(JSON.stringify(body));
  return ms;
}
for (const n of [1, 10, 100]) {
  const base = [], writes = [], reads = [];
  for (let i = 0; i < REPS; i++) {
    const name = `time-${Date.now()}-${kind}-${mode}-${n}-${i}`;
    await once(name, 0);
    base.push(await once(name, 0));
    writes.push(await once(name, n, 'created'));
    reads.push(await once(name, n, 'exists'));
  }
  const b = med(base), w = med(writes) - b, r = med(reads) - b;
  console.log(`${kind} ${mode}${gap ? ' together' : ''} n=${n}: baseline ${b.toFixed(0)} ms | writing run +${w.toFixed(0)} ms (${(w / n).toFixed(1)} a call, max +${(Math.max(...writes) - b).toFixed(0)}) | reading run +${r.toFixed(0)} ms (${(r / n).toFixed(2)} a call)`);
}
