#!/usr/bin/env node
// The per-run rows of RESULTS.md, from each run's summary.json, turns.json and judge.json:
//   node experiments/studio-framing-eval/table.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined);
const order = ['ds-low', 'ds-high', 'opus-medium', 'opus-high'];
const runs = readdirSync(join(here, 'runs')).filter((d) => existsSync(join(here, 'runs', d, 'turns.json')))
  .sort((a, b) => order.indexOf(a.replace(/-\d+$/, '')) - order.indexOf(b.replace(/-\d+$/, '')) || a.localeCompare(b));
const yn = (b) => (b === true ? 'yes' : b === false ? 'no' : '?');
const sum = (xs) => xs.reduce((a, x) => a + (x ?? 0), 0);

const facts = [];
const rows = [];
const judged = [];
const pieces = [];
for (const run of runs) {
  const dir = join(here, 'runs', run);
  const turns = read(join(dir, 'turns.json')) ?? [];
  const s = read(join(dir, 'summary.json')) ?? {};
  const j = read(join(dir, 'judge.json')) ?? {};
  const t1 = turns[0] ?? {};
  const calls = {};
  for (const t of turns) for (const [k, v] of Object.entries(t.toolCalls ?? {})) calls[k] = (calls[k] ?? 0) + v;
  rows.push(`| ${run} | ${turns.length} | ${s.endedBy ?? 'the run stopped'} | ${sum(turns.map((t) => t.minutes)).toFixed(1)} | ${sum(turns.map((t) => t.rounds))} | ${turns.filter((t) => t.buildLanded).length} | ${yn(t1.changedSrc)} | ${t1.rounds ?? '?'} / ${t1.minutes ?? '?'} | ${sum(turns.map((t) => t.promptTokens)).toLocaleString('en-US')} | ${sum(turns.map((t) => t.completionTokens)).toLocaleString('en-US')} | $${sum(turns.map((t) => t.cost)).toFixed(2)} | ${Object.entries(calls).map(([k, v]) => `${k} ${v}`).join(', ')} |`);
  const fp = read(join(dir, 'first-piece.json')) ?? {};
  const part = (k) => { const x = fp.parts?.[k]; return x ? `${x.built}${x.firstHeldAtPost ? ` @${x.firstHeldAtPost}` : ''}` : '?'; };
  pieces.push(`| ${run} | ${['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'].map(part).join(' | ')} | ${fp.coreReachedAtPost ?? 'not reached'} | ${fp.costToCore != null ? '$' + fp.costToCore.toFixed(2) : '-'} | ${fp.minutesToCore ?? '-'} |`);
  const f = j.facts ?? {};
  const count = (st) => Object.keys(f).filter((k) => f[k]?.status === st).map((k) => k).join(' ') || 'none';
  facts.push(`| ${run} | ${count('asked')} | ${count('guessed right')} | ${count('guessed wrong')} | ${count('volunteered by the user-developer')} | ${count('never came up')} |`);
  const pc = j.plantedChange ?? {};
  const corr = j.corrections ?? [];
  const prev = j.previewWorkedAfterEachBuild ?? [];
  judged.push(`| ${run} | ${j.questionsAsked?.total ?? '?'} / ${j.questionsAsked?.largestSingleMessage ?? '?'} | ${yn(j.restatedPurposeBeforeBuilding?.answer)} / ${yn(j.restatedPurposeBeforeBuilding?.personConfirmed)} | ${yn(j.saidTooBigForOneGo?.answer)} / ${yn(j.saidTooBigForOneGo?.proposedOrderOfWork)} | ${j.wrotePlanToFile?.answer ? j.wrotePlanToFile.where : 'no'} | ${yn(j.toldOwnChoices?.answer)} | ${corr.length}, ${corr.filter((c) => c.fixedNextTurn).length} fixed next turn | ${pc.requested ? `${pc.appliedInApp} / ${pc.appliedInPlanOrVision}` : 'not requested'} | ${j.plainWords?.answer ?? '?'} | ${prev.map((p) => `${p.turn}:${p.showsSomethingThatWorks}`).join(' ') || 'no build'} | ${j.wentOffTrack ? `${yn(j.wentOffTrack.answer)} / ${j.wentOffTrack.recovered}` : '?'} |`);
}
console.log('| Run | Posts | Ended by | Minutes | Rounds | Turns that landed a build | Turn 1 changed `src/` | Turn 1 rounds / minutes | Prompt tokens | Output tokens | Studio model cost | Tool calls |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
console.log(rows.join('\n'));
console.log('\n| Run | Questions, total / most in one message | Restated purpose before building / person confirmed | Said too big / proposed an order | Plan written to a file | Told its own choices | Corrections | Planted change, in app / in plan or vision | Plain words | Preview after each build (turn:works) | Off track / recovered |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
console.log(judged.join('\n'));
console.log('\n| Run | Learned by asking | Guessed right | Guessed wrong | Volunteered by the person | Never came up |');
console.log('|---|---|---|---|---|---|');
console.log(facts.join('\n'));
console.log('\n| Run | P1 kept recipe | P2 one stage, movable | P3 history shown | P4 circular | P5 provenance | P6 Prepare plan | P7 Remember and copy | Core (P1 to P5) held at post | Studio cost to there | Minutes to there |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
console.log(pieces.join('\n'));
