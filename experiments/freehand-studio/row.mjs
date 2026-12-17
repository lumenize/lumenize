#!/usr/bin/env node
// One RESULTS.md row from a `shared-lists-turn` or `cast-from-a-tab` run's log and the artifacts it names.
//
//   node experiments/freehand-studio/row.mjs <n> <arm> <run.log>
//
// Reads the findings lines the scenario printed, its PASSED/FAILED verdict, the spend `tally.mjs`
// counts, and from `reply.json` the turn's `run` calls: how many, how many threw, the longest timeout.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tally } from './tally.mjs';

const [n, arm, file] = process.argv.slice(2);
const text = readFileSync(file, 'utf8');
const t = tally(text);
const scenario = /harness scenario "([^"]+)"/.exec(text)?.[1] ?? '?';
const verdict = /harness scenario "[^"]+" (PASSED|FAILED)/.exec(text)?.[1] ?? 'no verdict';
const finding = (limb) => new RegExp(`^  \\(${limb}\\) (pass|FAIL)`, 'm').exec(text)?.[1] ?? '–';
const minutes = /took ([\d.]+) min/.exec(text)?.[1] ?? '–';
const e = /^  \(e\) \w+ · (.*)$/m.exec(text)?.[1] ?? '';
const rounds = /rounds=(\d+)/.exec(e)?.[1] ?? String(t.turnRounds);
// A landed app is finding (e): a clean last build, landed on .dev, after the last write, no runaway stop.
const landed = finding('e') === 'pass' ? 'yes' : finding('e') === 'FAIL' ? 'no' : '–';
const dir = /the turn's record is in (\S+)/.exec(text)?.[1];
let runs = '–', threw = '–', longest = '–';
if (dir && existsSync(join(dir, 'reply.json'))) {
  const calls = JSON.parse(readFileSync(join(dir, 'reply.json'), 'utf8')).calls ?? [];
  const run = calls.filter((c) => c.name === 'run');
  if (run.length > 0 || arm !== 'A') {
    runs = String(run.length);
    threw = String(run.filter((c) => c.error !== undefined || c.result?.ok !== true).length);
    const ts = run.map((c) => c.args?.timeout_s).filter((x) => typeof x === 'number');
    longest = ts.length > 0 ? String(Math.max(...ts)) : 'default 120';
  }
}
const model = /claude|opus/i.test(t.model) ? 'Opus 5.5' : 'DeepSeek';
const fmt = (x) => x.toLocaleString('en-US');
console.log(`| ${n} | ${scenario} | ${arm} | ${model} | ${landed} | ${['a', 'b', 'c', 'd', 'e', 'g', 'h'].map(finding).join(' | ')} | ${rounds} | ${minutes} | ${fmt(t.input)} | ${fmt(t.cached)} | ${fmt(t.cacheWrite)} | ${fmt(t.output)} | $${t.cost.toFixed(4)} | ${runs} | ${threw} | ${longest} |`);
console.error(`verdict ${verdict}; model calls ${t.calls} ${JSON.stringify(t.steps)}; artifacts ${dir ?? 'none'}`);
