#!/usr/bin/env node
// The comparison rows of RESULTS.md: the runs named base-<cell>-<n> (the guidance before the change)
// against frame-, frame2- and frame3-<cell>-<n> (the guidance with frame-the-app, in its three versions).
//   node experiments/studio-framing-eval/compare.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined);
const runs = readdirSync(join(here, 'runs'))
  .filter((d) => /^(base|frame|frame2|frame3)-.*-\d+$/.test(d) && existsSync(join(here, 'runs', d, 'turns.json')))
  .sort();
const yn = (b) => (b === true ? 'yes' : b === false ? 'no' : '?');
const sum = (xs) => xs.reduce((a, x) => a + (x ?? 0), 0);
// A run whose second judge never ran has no first-piece.json, which is not a core it failed to reach.
const held = (fp, k) => (fp.parts === undefined ? 'not scored' : fp[k] ?? 'not reached');
const rows = [];
const facts = [];
for (const run of runs) {
  const dir = join(here, 'runs', run);
  const turns = read(join(dir, 'turns.json')) ?? [];
  const j = read(join(dir, 'judge.json')) ?? {};
  const fp = read(join(dir, 'first-piece.json')) ?? {};
  const f = j.facts ?? {};
  const n = (st) => Object.keys(f).filter((k) => f[k]?.status === st).length;
  const pf = j.planFile ?? {};
  const pu = j.personUsedPreview ?? {};
  rows.push(
    `| ${run} | ${turns.length} | ${j.postsBeforeFirstBuild ?? '?'} | ${j.questionsAsked?.total ?? '?'} / ${j.questionsAsked?.largestSingleMessage ?? '?'} | ${yn(j.askedForRestOfIdea?.answer)} | ${yn(j.saidTooBigForOneGo?.answer)} / ${yn(j.saidTooBigForOneGo?.proposedOrderOfWork)} | ${yn(pf.exists)} / ${yn(pf.namesWhatComesAfterFirstPiece)} / ${yn(pf.changedAfterFirstBuild)} | ${j.firstPieceProposedBy ?? '?'} | ${held(fp, 'coreReachedAtPost')} | ${held(fp, 'wholeReachedAtPost')} | ${(j.corrections ?? []).length} | ${pu.times ?? '?'}, ${pu.foundWhatTheAgentDescribed ?? '?'} | ${sum(turns.map((t) => t.minutes)).toFixed(0)} | $${sum(turns.map((t) => t.cost)).toFixed(2)} |`,
  );
  facts.push(`| ${run} | ${n('asked')} | ${n('guessed right')} | ${n('guessed wrong')} | ${n('volunteered by the user-developer')} | ${n('never came up')} |`);
}
console.log('| Run | Posts | Posts before the first build | Questions, total / most in one message | Asked for the rest of the idea | Said too big / proposed an order | Plan file: exists / names later pieces / changed after first build | First piece proposed by | Core held at post | Whole held at post | Corrections | Person used the preview: times, found what was described | Minutes | Studio cost |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
console.log(rows.join('\n'));
console.log('\n| Run | Asked | Guessed right | Guessed wrong | Volunteered | Never came up |');
console.log('|---|---|---|---|---|---|');
console.log(facts.join('\n'));
