#!/usr/bin/env node
// One RESULTS.md row from a `shared-lists-turn` or `cast-from-a-tab` run's log and the artifacts it names.
//
//   node experiments/freehand-studio/row.mjs <n> <arm> <run.log>
//
// Reads the findings lines the scenario printed, its PASSED/FAILED verdict, the spend `tally.mjs`
// counts, and from `reply.json` the turn's `run` calls: how many, how many threw, the longest timeout.
// The last columns are the Dynamic Workers' cost at published rates (`tally.mjs`'s PLATFORM) and, for a
// shared-lists run, how many values the reads check refused.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { debugEntries, tally } from './tally.mjs';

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
let runs = '–', threw = '–', longest = '–', appLanded = '–';
if (dir && existsSync(join(dir, 'reply.json'))) {
  const reply = JSON.parse(readFileSync(join(dir, 'reply.json'), 'utf8'));
  const calls = reply.calls ?? [];
  // The app landed when (e) holds for the app's own code: no runaway stop, and the last build is
  // clean and landed with no write under src/ after it. A write to AGENTS.md or docs/ after it
  // changes nothing the preview serves.
  const names = calls.map((c) => c.name);
  const lastBuildAt = names.lastIndexOf('build');
  const lastBuild = calls[lastBuildAt]?.result;
  const srcWriteAfter = calls.slice(lastBuildAt + 1).some((c) => (c.name === 'write_file' || c.name === 'edit_file') && String(c.args?.path ?? '').startsWith('src/'));
  appLanded = lastBuildAt >= 0 && reply.codegen?.stop !== 'max-depth' && Array.isArray(lastBuild?.typeCheck?.findings)
    && lastBuild.typeCheck.findings.length === 0 && lastBuild?.preview?.refreshed === true && !srcWriteAfter ? 'yes' : 'no';
  const run = calls.filter((c) => c.name === 'run');
  if (run.length > 0 || arm !== 'A') {
    runs = String(run.length);
    threw = String(run.filter((c) => c.error !== undefined || c.result?.ok !== true).length);
    const ts = run.map((c) => c.args?.timeout_s).filter((x) => typeof x === 'number');
    longest = ts.length > 0 ? String(Math.max(...ts)) : 'default 120';
  }
}
const model = /openai|gpt/i.test(t.model) ? 'GPT-6.3 Astra' : /fable/i.test(t.model) ? 'Fable 5.2' : /claude|opus/i.test(t.model) ? 'Opus 5.5' : 'DeepSeek';
const fmt = (x) => x.toLocaleString('en-US');
if (scenario === 'cast-from-a-tab') {
  // Its limbs, each printed when it passed; the run's minutes from the files run.sh wrote; the run
  // calls of every turn, from the record each turn's `record` printed.
  const limb = (k) => (new RegExp(`✓ limb ${k} `).test(text) ? 'pass' : verdict === 'PASSED' ? '–' : 'no');
  const base = file.replace(/\.log$/, '');
  const at = (ext) => (existsSync(`${base}.${ext}`) ? Date.parse(readFileSync(`${base}.${ext}`, 'utf8').trim()) : NaN);
  const mins = ((at('end') - at('start')) / 60_000).toFixed(1);
  // Arm B's `run` calls, from the Galaxy's `freehand run` lines, across all three turns.
  const freehand = debugEntries(text).filter((e) => e.message === 'freehand run').map((e) => e.data);
  const runCalls = freehand.length;
  const runThrew = freehand.filter((d) => d.ok !== true).length;
  const runLongest = runCalls > 0 ? Math.max(...freehand.map((d) => Number(d.timeout_s))) : 0;
  // The lines between the FAILED verdict and its stack, which name what failed.
  const failure = verdict === 'FAILED' ? (/FAILED after [\d.]+s:\n([\s\S]*?)\n\s+at /.exec(text)?.[1] ?? '').replace(/\s+/g, ' ').slice(0, 200) : '';
  console.log(`| ${n} | ${arm} | ${model} | ${verdict} | ${limb(1)} | ${limb(2)} | ${limb(3)} | ${t.turnRounds} | ${mins} | ${fmt(t.input)} | ${fmt(t.cached)} | ${fmt(t.cacheWrite)} | ${fmt(t.output)} | $${t.cost.toFixed(4)} | ${arm === 'A' ? '– | – | –' : `${runCalls} | ${runThrew} | ${runLongest}`} | $${t.platform.toFixed(4)} | ${failure} |`);
  process.exit(0);
}
console.log(`| ${n} | ${scenario} | ${arm} | ${model} | ${landed} | ${appLanded} | ${['a', 'b', 'c', 'd', 'e', 'g', 'h'].map(finding).join(' | ')} | ${rounds} | ${minutes} | ${fmt(t.input)} | ${fmt(t.cached)} | ${fmt(t.cacheWrite)} | ${fmt(t.output)} | $${t.cost.toFixed(4)} | ${runs} | ${threw} | ${longest} | $${t.platform.toFixed(4)} | ${t.refused} |`);
console.error(`verdict ${verdict}; model calls ${t.calls} ${JSON.stringify(t.steps)}; artifacts ${dir ?? 'none'}`);
