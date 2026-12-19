#!/usr/bin/env node
// The spin arm: start a facet that never returns, handed to ctx.waitUntil, then ping the object
// that loaded it every 250 ms for 15 s. Each ping's round trip says whether the object answered
// during the spin, its `life` says whether the object was reset, and its `spin` field says when
// and how the run settled.
//   node scripts/spin.mjs [cpuMs|none] [reps] [windowMs]
const B = 'https://experiment-facet-callback.transformation.workers.dev';
const arm = process.argv[2] ?? '1000';
const reps = Number(process.argv[3] ?? '3');
const windowMs = Number(process.argv[4] ?? '15000');
const qs = arm === 'none' ? '' : `?cpuMs=${arm}`;
for (let rep = 0; rep < reps; rep++) {
  const name = `spin-${Date.now()}-${arm}-${rep}`;
  // Warm the object first, so the first ping is not a cold start.
  await fetch(`${B}/${name}/ping`).then((r) => r.json());
  const t0 = performance.now();
  const started = await fetch(`${B}/${name}/spin${qs}`).then((r) => r.json());
  const startMs = Math.round(performance.now() - t0);
  const pings = [];
  let settled = null;
  while (performance.now() - t0 < windowMs) {
    const t = performance.now();
    try {
      const body = await fetch(`${B}/${name}/ping`).then((r) => r.json());
      pings.push({ at: Math.round(t - t0), ms: Math.round(performance.now() - t), life: body.life });
      if (body.spin && !settled) settled = { atMs: Math.round(t - t0), ...body.spin };
    } catch (e) {
      pings.push({ at: Math.round(t - t0), ms: Math.round(performance.now() - t), error: e.message });
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  const lives = [...new Set(pings.map((p) => p.life).filter(Boolean))];
  const ok = pings.filter((p) => !p.error);
  const max = Math.max(...ok.map((p) => p.ms));
  const slow = ok.filter((p) => p.ms > 1000).map((p) => `${p.at}ms:+${p.ms}`);
  console.log(JSON.stringify({
    arm, rep, startMs, startLife: started.life, lives: lives.length, lifeChanged: lives.some((l) => l !== started.life),
    pings: pings.length, errors: pings.filter((p) => p.error).length, maxPingMs: max, slowPings: slow, settled,
  }));
}
