#!/usr/bin/env node
/**
 * Driver for experiment-org-tree-server-view. RESULTS.md has the question, the arms and the findings.
 *
 *   BASE=https://experiment-org-tree-server-view.<account>.workers.dev node scripts/probe.mjs
 *   node scripts/logs.mjs results/run-<run>.json      # joins Workers Logs cpuTimeMs/wallTimeMs
 *   node scripts/analyze.mjs results/run-<run>.json
 *
 * Per object: set up the tree in steps, check that every arm agrees, calibrate each warm arm to about
 * TARGET_MS of work, time ROUNDS shuffled rounds of it, then time each rebuild arm COLD times right
 * after the instance is ended, so memory and SQLite's page cache start empty. Then count the rows
 * each tree change writes, and wipe. The token is BENCH_TOKEN in this experiment's .dev.vars.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('..', import.meta.url));
const BASE = process.env.BASE?.replace(/\/$/, '');
if (!BASE || /localhost|127\.0\.0\.1/.test(BASE)) throw new Error('set BASE to the deployed URL: this experiment runs deployed only');
const TOKEN = /^BENCH_TOKEN=(.+)$/m.exec(readFileSync(join(DIR, '.dev.vars'), 'utf8'))?.[1].trim();
const num = (k, d) => Number(process.env[k] ?? d);
const NS = (process.env.NS ?? '10000').split(',').map(Number);
const OBJECTS = num('OBJECTS', 2);
const ROUNDS = num('ROUNDS', 5);
const COLD = num('COLD', 5);
const TARGET_MS = num('TARGET_MS', 150);
const FILLER_STEPS = num('FILLER_STEPS', 4);

const ARMS = {
  rebuild: ['tables', 's3written', 's3cur', 's1written', 's1cur'],
  perm: ['view', 's3sql', 's1sql'],
  subtree: ['view-root', 's3sql-root', 'view-mid', 's3sql-mid'],
  serve: ['first-memory', 'first-memrows', 'first-query-node', 'first-query-cur', 'change-memory', 'change-query'],
};
const WHATS = (process.env.WHATS ?? Object.keys(ARMS).join(',')).split(',');

const run = new Date().toISOString().replace(/[:.]/g, '-');
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let seq = Date.now() * 1000;
async function op(instance, params) {
  const s = ++seq;
  const qs = new URLSearchParams({ ...params, seq: String(s) });
  const res = await fetch(`${BASE}/op/${instance}?${qs}`, { headers: { 'x-bench-token': TOKEN } });
  const body = await res.text();
  if (!res.ok) return { seq: s, error: `${res.status} ${body.slice(0, 300)}` };
  return { seq: s, ...JSON.parse(body) };
}
const pick = (r) => ({ seq: r.seq, workerMs: r.workerMs, workerColo: r.workerColo, reps: r.reps, check: r.check, error: r.error });

const out = { run, base: BASE, startedAt: new Date().toISOString(), config: { NS, OBJECTS, ROUNDS, COLD, TARGET_MS }, objects: [], skipped: [], records: [], cold: [] };
const save = () => { mkdirSync(join(DIR, 'results'), { recursive: true }); const f = join(DIR, 'results', `run-${run}.json`); writeFileSync(f, JSON.stringify(out, null, 1)); return f; };

async function calibrate(instance, n, what, arm) {
  let reps = 1;
  for (let step = 0; step < 8; step++) {
    const ping = await op(instance, { op: 'ping', n });
    const r = await op(instance, { op: 'run', what, arm, reps, n });
    if (r.error) return { error: r.error };
    const work = r.workerMs - ping.workerMs;
    if (work < 40) { reps *= 8; continue; }
    return { reps: Math.max(1, Math.min(reps * 8, Math.round((reps * TARGET_MS) / work))) };
  }
  return { reps };
}

try {
  for (const n of NS) {
    for (let o = 0; o < OBJECTS; o++) {
      const instance = `${run}-${n}-${o}`;
      const tree = await op(instance, { op: 'setup', n, step: 'tree' });
      if (tree.error) throw new Error(`setup tree: ${tree.error}`);
      for (let k = 0; k < FILLER_STEPS; k++) {
        const f = await op(instance, { op: 'setup', n, step: `filler:${k}/${FILLER_STEPS}` });
        if (f.error) throw new Error(`setup filler: ${f.error}`);
      }
      const history = await op(instance, { op: 'setup', n, step: 'history' });
      if (history.error) throw new Error(`setup history: ${history.error}`);
      const verify = await op(instance, { op: 'verify', n });
      if (verify.error) throw new Error(`verify: ${verify.error}`);
      const wrong = Object.entries(verify).filter(([, v]) => v === false);
      if (wrong.length) throw new Error(`verify: ${wrong.map(([k]) => k).join(', ')} disagree`);
      const where = await op(instance, { op: 'colo' });
      out.objects.push({ instance, n, object: o, colo: where.colo, tree, history, verify });
      console.log(`${instance}: ${JSON.stringify(tree)} ${JSON.stringify(history)} root ${verify.rootSize} mid ${verify.midSize} colo ${where.colo}`);

      const conds = Object.entries(ARMS).filter(([what]) => WHATS.includes(what)).flatMap(([what, arms]) => arms.map((arm) => ({ what, arm })));
      const reps = new Map();
      for (const c of conds) {
        const cal = await calibrate(instance, n, c.what, c.arm);
        if (cal.error) { out.skipped.push({ n, object: o, ...c, reason: cal.error }); console.log(`  skip ${c.what}/${c.arm}: ${cal.error}`); }
        else reps.set(`${c.what}/${c.arm}`, cal.reps);
      }
      for (let round = 0; round < ROUNDS; round++) {
        for (const c of shuffle(conds)) {
          const r = reps.get(`${c.what}/${c.arm}`);
          if (!r) continue;
          await op(instance, { op: 'run', what: c.what, arm: c.arm, reps: 1, n });
          const ping = await op(instance, { op: 'ping', n });
          const timed = await op(instance, { op: 'run', what: c.what, arm: c.arm, reps: r, n });
          out.records.push({ n, object: o, round, ...c, reps: r, ping: pick(ping), run: pick(timed) });
        }
        console.log(`  round ${round} done`);
      }
      for (let k = 0; k < (WHATS.includes('rebuild') ? COLD : 0); k++) {
        for (const arm of shuffle(ARMS.rebuild)) {
          await op(instance, { op: 'abort' });
          const timed = await op(instance, { op: 'run', what: 'rebuild', arm, reps: 1, n });
          const ping = await op(instance, { op: 'ping' });
          out.cold.push({ n, object: o, k, arm, run: pick(timed), ping: pick(ping) });
        }
      }
      console.log('  cold done');
      const writes = await op(instance, { op: 'writes', n });
      out.objects.at(-1).writes = writes;
      console.log(`  writes ${JSON.stringify(writes)}`);
      await op(instance, { op: 'wipe' });
      save();
    }
  }
} finally {
  out.finishedAt = new Date().toISOString();
  const file = save();
  console.log(`wrote ${file}\nthen: node scripts/logs.mjs ${file}`);
}
