#!/usr/bin/env node
/**
 * Joins Workers Logs' per-invocation cpuTimeMs and wallTimeMs into a result file, in place:
 *
 *   node scripts/logs.mjs results/run-<run>.json
 *
 * Each invocation logs `{ probe: 'sketch', seq }` before it works. Workers Logs records that line
 * and the invocation's own event (type `cf-worker-event`) under one requestId, so
 * requestId → seq → the call. Adapted from experiments/org-tree-server-view. Workers Logs lags from
 * 29 s to about ten minutes, so this polls until the joined count holds, for up to MAX_WAIT_MIN.
 * Reads CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN from the root
 * .dev.vars, never printing the token.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../../../', import.meta.url);
const SERVICE = 'experiment-values-sketch';
const PAGE = 2000;
const MAX_WAIT_MIN = Number(process.env.MAX_WAIT_MIN ?? 12);

function devVar(name) {
  const line = readFileSync(new URL('.dev.vars', ROOT), 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  if (!value) throw new Error(`${name} is missing from the root .dev.vars`);
  return value;
}
const ACCOUNT = devVar('CLOUDFLARE_ACCOUNT_ID');
const TOKEN = devVar('CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function query(from, to, offset) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/observability/telemetry/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      queryId: `values-sketch-${crypto.randomUUID()}`, view: 'events', limit: PAGE, timeframe: { from, to },
      parameters: { filters: [{ key: '$metadata.service', operation: 'eq', type: 'string', value: SERVICE }] },
      ...(offset ? { offset } : {}),
    }),
  });
  const body = await res.json();
  if (!res.ok || !body.success) throw new Error(`Workers Logs answered ${res.status}: ${body.errors?.[0]?.message ?? 'no message'}`);
  return body.result?.events?.events ?? [];
}

async function allEvents(from, to) {
  const out = [];
  let offset;
  for (let page = 0; page < 500; page++) {
    const events = await query(from, to, offset);
    out.push(...events);
    if (events.length < PAGE) break;
    offset = events.at(-1)?.$metadata?.id;
    if (!offset) break;
  }
  return out;
}

function bySeq(events) {
  const seqOf = new Map();
  const timing = new Map();
  for (const e of events) {
    const requestId = e.$metadata?.requestId;
    if (!requestId) continue;
    if (e.source && typeof e.source === 'object' && e.source.probe === 'sketch') seqOf.set(requestId, e.source.seq);
    const w = e.$workers;
    if (e.$metadata?.type === 'cf-worker-event' && Number.isFinite(w?.cpuTimeMs)) {
      timing.set(requestId, { cpuMs: w.cpuTimeMs, wallMs: w.wallTimeMs, outcome: w.outcome });
    }
  }
  const out = new Map();
  for (const [requestId, seq] of seqOf) if (timing.has(requestId)) out.set(seq, timing.get(requestId));
  return out;
}

const file = process.argv[2];
if (!file) throw new Error('usage: node scripts/logs.mjs results/<file>.json');
const out = JSON.parse(readFileSync(file, 'utf8'));
const from = Date.parse(out.startedAt) - 60_000;
const to = Date.parse(out.finishedAt) + 60_000;

let joined = new Map();
const deadline = Date.now() + MAX_WAIT_MIN * 60_000;
for (let stable = 0; stable < 3 && Date.now() < deadline;) {
  const next = bySeq(await allEvents(from, Math.min(to, Date.now())));
  console.log(`${new Date().toISOString()}  ${next.size}/${out.records.length} calls joined`);
  stable = next.size > 0 && next.size === joined.size ? stable + 1 : 0;
  joined = next;
  if (next.size === out.records.length) break;
  await sleep(60_000);
}
for (const c of out.records) if (joined.has(c.seq)) c.logs = joined.get(c.seq);
out.logsJoinedAt = new Date().toISOString();
writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`joined ${out.records.filter((c) => c.logs).length}/${out.records.length}; wrote ${file}`);
