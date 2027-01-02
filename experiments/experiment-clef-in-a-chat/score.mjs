/** Reads `results.json` and prints how each wording did on one set: `node score.mjs first|hard|check [wording to list]`. */
import { readFileSync } from 'node:fs';
import { CASES, CHECK_CASES, HARD_CASES } from './cases.mjs';

const set = process.argv[2] ?? 'first';
const rows = JSON.parse(readFileSync(new URL('./results.json', import.meta.url), 'utf8')).filter((r) => typeof r.p === 'number' && r.set === set);
const nth = {}; const half = ({ first: CASES, hard: HARD_CASES, check: CHECK_CASES })[set].map((c) => ((nth[c.want] = (nth[c.want] ?? 0) + 1) % 2 ? 'odd' : 'even'));
const by = (w, want, h) => rows.filter((r) => r.wording === w && r.want === want && (!h || half[r.case] === h));
/** The chance that a post for the agent scores above a post between people: 1 is a perfect order. */
const order = (yes, no) => { let n = 0; for (const a of yes) for (const b of no) n += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0; return n / (yes.length * no.length); };
const pct = (n, d) => `${n}/${d}`;
const wordings = [...new Set(rows.map((r) => r.wording))];
const THRESHOLDS = [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];

console.log('order, on the odd cases then the even ones');
for (const w of wordings) console.log(' ', w.padEnd(6), order(by(w, 'agent', 'odd'), by(w, 'people', 'odd')).toFixed(3), order(by(w, 'agent', 'even'), by(w, 'people', 'even')).toFixed(3));
console.log('\nat each threshold: posts for the agent it would miss, then posts between people it would answer');
for (const w of wordings) console.log(' ', w.padEnd(6), THRESHOLDS.map((t) => `${t}: ${pct(by(w, 'agent').filter((r) => r.p < t).length, by(w, 'agent').length)} ${pct(by(w, 'people').filter((r) => r.p >= t).length, by(w, 'people').length)}`).join(' | '));
const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
console.log('\ncall time ms: p50', ms[ms.length >> 1], 'p95', ms[Math.floor(ms.length * 0.95)], 'max', ms.at(-1));
const tokens = rows.map((r) => r.usage?.prompt_tokens ?? r.usage?.input_tokens ?? r.usage?.total_tokens).filter(Boolean).sort((a, b) => a - b);
console.log('input tokens: median', tokens[tokens.length >> 1], 'max', tokens.at(-1));
const spread = {}; for (const r of rows) (spread[`${r.wording}|${r.case}`] ??= []).push(r.p);
console.log('largest change between repeats of one question', Math.max(...Object.values(spread).map((v) => Math.max(...v) - Math.min(...v))).toFixed(4));

const show = process.argv[3];
if (show) for (const want of ['agent', 'people', 'either']) {
  console.log(`\n${want}, under "${show}"`);
  for (const r of by(show, want).filter((r) => r.repeat === 0).sort((a, b) => a.p - b.p)) console.log(' ', r.p.toFixed(2), half[r.case].padEnd(4), JSON.stringify(r.last));
}
