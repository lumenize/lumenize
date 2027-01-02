// Reads a run's window from Workers Logs again, for each `sync answered` line's rowsRead and rowsWritten.
// Run from the repo root: node experiments/batch-cost/rows-written.mjs <commit>, as in run-<commit>.json.
import { readFileSync } from 'node:fs';
const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const vars = Object.fromEntries(readFileSync(`${root}/.dev.vars`, 'utf8').split('\n').map((l) => l.match(/^([A-Z_0-9]+)\s*=\s*"?([^"]*)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const run = JSON.parse(readFileSync(`${root}/experiments/batch-cost/run-${process.argv[2]}.json`, 'utf8'));
let from = Date.parse(run.window.start), to = Date.parse(run.window.end);
const seen = new Set(); const read = [], written = [];
for (let page = 0; page < 200; page++) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${vars.CLOUDFLARE_ACCOUNT_ID}/workers/observability/telemetry/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${vars.CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ queryId: `batch-cost-${crypto.randomUUID()}`, view: 'events', limit: 2000, timeframe: { from, to },
      parameters: { filters: [
        { key: '$metadata.service', operation: 'eq', type: 'string', value: 'test-nebula' },
        { key: '$metadata.type', operation: 'eq', type: 'string', value: 'cf-worker' } ] } }) });
  const body = await res.json();
  if (!res.ok || !body.success) throw new Error(`${res.status} ${JSON.stringify(body.errors)}`);
  const events = body.result?.events?.events ?? [];
  for (const e of events) {
    const key = `${e.$metadata?.requestId}|${e.$metadata?.id}`; if (seen.has(key)) continue; seen.add(key);
    const s = e.source; if (!s || s.message !== 'sync answered') continue;
    if (!JSON.stringify(s.data ?? {}).includes(run.galaxy)) continue;
    read.push(s.data.rowsRead); written.push(s.data.rowsWritten);
  }
  const oldest = events.at(-1)?.timestamp;
  if (events.length < 2000 || oldest === undefined || oldest + 1 >= to) break;
  to = oldest + 1;
}
const stats = (a) => { const s = [...a].sort((x, y) => x - y); return { n: s.length, min: s[0], median: s[Math.floor(s.length / 2)], max: s.at(-1) }; };
console.log(JSON.stringify({ rowsRead: stats(read), rowsWritten: stats(written), written: Object.entries(written.reduce((m, w) => (m[w] = (m[w] ?? 0) + 1, m), {})) }));
