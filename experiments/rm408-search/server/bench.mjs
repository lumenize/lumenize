/**
 * Boots `worker.js` locally, fills one object per arm with the same entries as the page's
 * experiment, and times it from outside, over loopback HTTP. Writes `../raw/server.<set>.json`.
 *
 *   node experiments/rm408-search/server/bench.mjs 5000x2k     (or 20000x2k, 1000x2k)
 *
 * The Worker's own log goes to a file in the temporary folder, whose name it prints first.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { makeEntries, SETS, holding } from '../entries.mjs';

const set = process.argv[2] ?? '5000x2k';
const config = SETS[set] ?? { '20000x2k': { count: 20000, bytes: 2000, seed: 411 } }[set];
const ARMS = ['scan', 'copy', 'words', 'wordsLean', 'inside', 'index1', 'index2'];
const WORDS = ['p', 'pe', 'pea', 'peach', 'butter', 'berries', 'title', 'xylophone'];
const SEARCHES = config.count > 5000 ? 8 : 20, SAVES = 500, AUDITED = 128, RESTARTS = 5;
const PORT = 8940;

const kept = mkdtempSync(`${tmpdir()}/rm408-server-`);
const log = `${tmpdir()}/rm408-server-${process.pid}.log`;
console.log('log', log);
const dev = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--persist-to', kept, '--log-level', 'error', '--show-interactive-dev-session=false'],
  { cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: ['ignore', openSync(log, 'a'), openSync(log, 'a')], detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const stop = () => { try { process.kill(-dev.pid, 'SIGTERM'); } catch {} rmSync(kept, { recursive: true, force: true, maxRetries: 5 }); };
process.on('SIGINT', () => { stop(); process.exit(1); });

async function ask(arm, body, object = arm) {
  const start = performance.now();
  const response = await fetch(`http://127.0.0.1:${PORT}/${object}`, { method: 'POST', body: JSON.stringify({ arm, ...body }) });
  const text = await response.text();
  const ms = performance.now() - start;
  assert.ok(response.ok, `${arm} ${body.op}: ${response.status} ${text.slice(0, 400)}`);
  return { ms, bytes: text.length, written: +response.headers.get('written'), read: +response.headers.get('read'), ...JSON.parse(text) };
}
const round = (n) => Math.round(n * 10) / 10;
const spread = (list) => { const s = [...list].sort((a, b) => a - b); return { middle: round(s[Math.floor(s.length / 2)]), slowest: round(s.at(-1)) }; };
const mean = (list) => round(list.reduce((n, x) => n + x, 0) / list.length);

try {
  for (let i = 0; ; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/ready`, { method: 'POST', body: '{}' }); break; } catch { assert.ok(i < 120, 'the Worker never came up'); await new Promise((r) => setTimeout(r, 500)); }
  }
  const entries = makeEntries(config);
  const ids = entries.map(() => crypto.randomUUID());
  const at = new Map(ids.map((id, i) => [id, i]));
  const spare = makeEntries({ count: SAVES + AUDITED, bytes: 300, seed: 412 }).map((e) => e.steps.at(-1));
  let clock = Date.parse('2026-12-26T00:00:00.000Z');
  const moment = () => new Date(clock += 1000).toISOString();
  const result = { set, searches: SEARCHES, saves: SAVES, arms: {} };

  for (const arm of ARMS) {
    await ask(arm, { op: 'create' });
    const fill = { ms: 0, written: 0 };
    for (let i = 0; i < entries.length; i += 100) {
      const r = await ask(arm, { op: 'fill', moment: moment(), entries: entries.slice(i, i + 100).map((value, j) => ({ id: ids[i + j], value })) });
      fill.ms += r.ms; fill.written += r.written; fill.size = r.size;
    }
    result.arms[arm] = { rowsPerCreate: round(fill.written / entries.length), fillMs: Math.round(fill.ms), sizeMB: round(fill.size / 1e6) };
    console.log(arm, result.arms[arm]);
  }

  /** Every way to search, on the object it needs. */
  const WAYS = [['scan', 'scan'], ['scan', 'scanRough'], ['copy', 'copy'], ['words', 'words'], ['wordsLean', 'wordsLean'], ['inside', 'inside']];
  const searchAll = async () => {
    const out = {};
    // The ways take turns, so a slow moment of this machine falls on all of them.
    const runs = Object.fromEntries(WAYS.map(([, how]) => [how, Object.fromEntries(WORDS.map((w) => [w, []]))]));
    const echo = [];
    for (let n = 0; n < SEARCHES; n++) for (const [arm, how] of WAYS) {
      echo.push((await ask(arm, { op: 'none' })).ms);
      for (const q of WORDS) runs[how][q].push(await ask(arm, { op: 'search', q, how }));
    }
    for (const [, how] of WAYS) out[how] = Object.fromEntries(WORDS.map((q) => {
      const list = runs[how][q], found = new Set(list[0].ids.map((id) => at.get(id))), wanted = holding(entries, q);
      return [q, { ms: spread(list.map((r) => r.ms)), found: found.size, wanted: wanted.length,
        missed: wanted.filter((i) => !found.has(i)).length, extra: [...found].filter((i) => !wanted.includes(i)).length,
        rowsRead: list[0].read, answerKB: round(list[0].bytes / 1e3) }];
    }));
    return { echo: spread(echo), ways: out };
  };
  result.search = await searchAll();
  console.log(JSON.stringify(result.search.echo));
  for (const [how, by] of Object.entries(result.search.ways)) console.log(how, Object.entries(by).map(([q, r]) => `${q} ${r.ms.middle}/${r.ms.slowest}ms ${r.found}of${r.wanted} -${r.missed}+${r.extra} read${r.rowsRead} ${r.answerKB}KB`).join(' | '));

  // The first search of an object that was not running.
  for (const [arm, how] of WAYS) {
    const times = [];
    for (let n = 0; n < RESTARTS; n++) {
      await ask(arm, { op: 'restart' }).catch(() => {});
      times.push((await ask(arm, { op: 'search', q: 'peach', how })).ms);
    }
    result.search.ways[how].afterRestart = spread(times);
  }
  console.log('after restart', Object.fromEntries(WAYS.map(([, how]) => [how, result.search.ways[how].afterRestart])));

  // One entry edited at a time, each a sentence longer. The arms take turns here too.
  const saves = Object.fromEntries(ARMS.map((arm) => [arm, []]));
  const save = (arm, n, id, when) => ask(arm, { op: 'save', id, add: spare[n], moment: when });
  for (let n = 0; n < SAVES; n++) {
    const id = ids[(n * 7919) % ids.length], when = moment();
    for (const arm of ARMS) saves[arm].push(await save(arm, n, id, when));
  }
  for (const arm of ARMS) {
    const s = saves[arm];
    Object.assign(result.arms[arm], { save: { ms: spread(s.map((r) => r.ms)), rowsMean: mean(s.map((r) => r.written)), rowsMost: Math.max(...s.map((r) => r.written)) }, sizeAfterSavesMB: round(s.at(-1).size / 1e6) });
  }
  // What a save changes inside the full-text index, counted from its own tables.
  if (config.count <= 5000) for (const arm of ['words', 'wordsLean', 'inside']) {
    const rows = [];
    await ask(arm, { op: 'audit' });
    for (let n = 0; n < AUDITED; n++) {
      await save(arm, SAVES + n, ids[((SAVES + n) * 7919) % ids.length], moment());
      rows.push((await ask(arm, { op: 'audit' })).rows);
    }
    result.arms[arm].indexRowsChanged = { mean: mean(rows), ...spread(rows) };
  }
  for (const arm of ARMS) console.log(arm, JSON.stringify(result.arms[arm]));

  // Which of a few odd texts each way finds, in objects of their own.
  const ODD = [['CRÈME BRÛLÉE', 'crème'], ['CRÈME BRÛLÉE', 'creme'], ['a 9" pan', '9" pan'], ['a peach', 'each'], ['peach and basil cobbler', 'peach cobbler'], ['two peaches', 'peach'], ['桃のタルト', 'タルト']];
  result.odd = {};
  for (const [arm, how] of WAYS) {
    const object = `odd-${how}`;
    await ask(arm, { op: 'create' }, object);
    await ask(arm, { op: 'fill', moment: moment(), entries: ODD.map(([text], i) => ({ id: String(i), value: { title: 'x', note: text } })) }, object);
    result.odd[how] = {};
    for (const [i, [text, q]] of ODD.entries()) result.odd[how][`"${q}" in "${text}"`] = (await ask(arm, { op: 'search', q, how }, object)).ids.includes(String(i));
  }
  console.log(JSON.stringify(result.odd));
  writeFileSync(new URL(`../raw/server.${set}.json`, import.meta.url), `${JSON.stringify(result, null, 1)}\n`);
} finally { stop(); }
