#!/usr/bin/env node
// What an arm-B turn's scripts did, from a run's reply.json: per `run` call its timeout, its handle
// calls, whether it touched `sql`, and its code's length; then the shortest script of each kind.
//
//   node experiments/freehand-studio/scripts.mjs <artifacts-dir> [--code]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, flag] = process.argv.slice(2);
const calls = JSON.parse(readFileSync(join(dir, 'reply.json'), 'utf8')).calls ?? [];
const runs = calls.filter((c) => c.name === 'run');
const kinds = { grep: [], sql: [], build: [], wholeRead: [], write: [], tab: [] };
for (const [i, c] of runs.entries()) {
  const code = String(c.args?.code ?? '');
  const fns = (c.result?.calls ?? []).map((h) => h.fn);
  const usesSql = /\bsql\s*\.\s*exec\b/.test(code);
  console.log(`#${i + 1} r${c.round} t=${c.args?.timeout_s ?? '-'} ok=${c.result?.ok} ${c.result?.ms ?? '?'}ms ${code.length}ch sql=${usesSql} [${fns.join(',')}]${c.result?.ok === false ? ` ERR ${String(c.result.error).split('\n')[0].slice(0, 160)}` : ''}`);
  if (fns.includes('grep')) kinds.grep.push(code);
  if (usesSql) kinds.sql.push(code);
  if (fns.includes('buildForTurn')) kinds.build.push(code);
  if (fns.includes('readSource') && !fns.includes('grep')) kinds.wholeRead.push(code);
  if (fns.includes('writeSource')) kinds.write.push(code);
  if (fns.includes('runInTab')) kinds.tab.push(code);
}
const all = runs.flatMap((c) => c.result?.calls ?? []);
const count = (fn) => all.filter((h) => h.fn === fn).length;
console.log(`runs ${runs.length}; handle calls: readSource ${count('readSource')}, grep ${count('grep')}, writeSource ${count('writeSource')}, buildForTurn ${count('buildForTurn')}, runInTab ${count('runInTab')}, invite ${count('invite')}; scripts using sql ${kinds.sql.length}`);
const builds = runs.filter((c) => (c.result?.calls ?? []).some((h) => h.fn === 'buildForTurn'));
console.log(`build scripts' timeout_s: ${builds.map((c) => c.args?.timeout_s ?? 'default').join(', ')}; build ms: ${all.filter((h) => h.fn === 'buildForTurn').map((h) => h.ms).join(', ')}`);
if (flag === '--code') {
  for (const [k, list] of Object.entries(kinds)) {
    const s = list.slice().sort((a, b) => a.length - b.length)[0];
    if (s) console.log(`\n--- shortest ${k} script (${list.length}) ---\n${s}`);
  }
}
