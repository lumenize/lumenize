#!/usr/bin/env node
// Tallies model spend from `/live` run logs captured with HARNESS_WORKER_DEBUG=nebula.Galaxy.model.
//
//   node experiments/freehand-studio/tally.mjs <run.log> [...]   one row per log, then the total
//
// Each `nebula.Galaxy.model` `reply` line carries promptTokens, completionTokens, cachedTokens and
// cacheWriteTokens. For the Messages API lane (Opus) the Galaxy maps prompt = input + cache writes +
// cache reads and cached = cache reads; for Workers AI (DeepSeek) cacheWriteTokens is null. The OpenAI
// route (GPT-6.3 Astra) reports prompt inclusive of both, as the Messages lane maps it. Astra bills a whole
// request above 272,000 input tokens at its long-context rates, so such a call is priced at those.
// Prices are the list prices recorded in RESULTS.md, in dollars per million tokens.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export const PRICES = {
  deepseek: { input: 0.30, cached: 0.006, write: 0.30, output: 1.20 },
  opus: { input: 4.00, cached: 0.20, write: 5.00, output: 20.00 },
  fable: { input: 8.00, cached: 0.20, write: 10.00, output: 40.00 },
  openai: { input: 8.00, cached: 0.40, write: 10.00, output: 40.00 },
  openaiLong: { input: 16.00, cached: 0.80, write: 20.00, output: 60.00 },
};

/**
 * Dynamic Workers' published rates (developers.cloudflare.com/dynamic-workers/pricing/), priced, not
 * billed: the brief forbids a deploy, which is where a bill could measure them. Each `run` call loads
 * the model's code under a fresh bundle id, so each is one unique Dynamic Worker for the day, past the
 * 1,000 a month the plan includes. Each is one request, and its CPU is at most its wall time.
 */
export const PLATFORM = { perWorker: 0.002, perRequest: 0.30 / 1e6, perCpuMs: 0.02 / 1e6 };

/** The input size above which GPT-6.3 Astra bills the whole request at its long-context rates. */
export const OPENAI_LONG_CONTEXT = 272_000;

export function priceKey(model) {
  if (/openai|gpt/i.test(model ?? '')) return 'openai';
  if (/fable/i.test(model ?? '')) return 'fable';
  return /claude|opus/i.test(model ?? '') ? 'opus' : 'deepseek';
}

/**
 * Every JSON object the worker's debug stream printed, one per top-level `{ … }` block, each once.
 * A failed run prints the dev stack's last 400 lines again after its verdict, so a block already
 * streamed can appear twice; a repeat has the same text, timestamp included, and is dropped.
 */
export function debugEntries(text) {
  const out = [];
  const seen = new Set();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== '{') continue;
    let j = i + 1;
    while (j < lines.length && lines[j] !== '}') j++;
    const block = lines.slice(i, j + 1).join('\n');
    i = j;
    if (seen.has(block)) continue;
    seen.add(block);
    try { out.push(JSON.parse(block)); } catch { /* not one of ours */ }
  }
  return out;
}

export function replies(text) {
  return debugEntries(text).filter((e) => e.namespace === 'nebula.Galaxy.model' && e.message === 'reply');
}

export function costOf(d) {
  const key = priceKey(d.model);
  const p = PRICES[key === 'openai' && (d.promptTokens ?? 0) > OPENAI_LONG_CONTEXT ? 'openaiLong' : key];
  const prompt = d.promptTokens ?? 0;
  const cached = d.cachedTokens ?? 0;
  const write = d.cacheWriteTokens ?? 0;
  const out = d.completionTokens ?? 0;
  return ((prompt - cached - write) * p.input + cached * p.cached + write * p.write + out * p.output) / 1e6;
}

export function tally(text) {
  const rs = replies(text).map((e) => e.data);
  const runs = debugEntries(text).filter((e) => e.namespace === 'nebula.Galaxy.model' && e.message === 'freehand run').map((e) => e.data);
  const runMs = runs.reduce((a, d) => a + (Number(d.ms) || 0), 0);
  const sum = (f) => rs.reduce((a, d) => a + (d[f] ?? 0), 0);
  const steps = {};
  for (const d of rs) steps[d.step] = (steps[d.step] ?? 0) + 1;
  return {
    calls: rs.length,
    turnRounds: steps.turn ?? 0,
    steps,
    model: [...new Set(rs.map((d) => d.model))].join(','),
    input: sum('promptTokens'),
    cached: sum('cachedTokens'),
    cacheWrite: sum('cacheWriteTokens'),
    output: sum('completionTokens'),
    cost: rs.reduce((a, d) => a + costOf(d), 0),
    runs: runs.length,
    runMs,
    refused: runs.filter((d) => d.refused === true).length,
    // An upper bound: CPU is priced at the scripts' whole wall time.
    platform: runs.length * (PLATFORM.perWorker + PLATFORM.perRequest) + runMs * PLATFORM.perCpuMs,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let total = 0;
  for (const file of process.argv.slice(2)) {
    const t = tally(readFileSync(file, 'utf8'));
    total += t.cost;
    console.log([
      basename(file), t.model || '-', `calls ${t.calls}`, `turn rounds ${t.turnRounds}`,
      `in ${t.input}`, `cached ${t.cached}`, `write ${t.cacheWrite}`, `out ${t.output}`, `$${t.cost.toFixed(4)}`,
      `run calls ${t.runs}`, `platform $${t.platform.toFixed(4)}`,
      JSON.stringify(t.steps),
    ].join(' · '));
  }
  console.log(`total $${total.toFixed(4)}`);
}
