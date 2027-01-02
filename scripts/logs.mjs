#!/usr/bin/env node
// What one Worker logged around a moment, oldest first, from Workers Logs. It is the step after
// scripts/issues.mjs: an issue names the error, and this shows what led to it.
//
//   node scripts/logs.mjs --worker nebula --at 2027-01-02T14:06:19Z             # a minute either side
//   node scripts/logs.mjs --worker nebula --at 1798898779018 --trace <traceId>  # one request's lines
//
// --at takes an ISO time or epoch milliseconds, which is an occurrence's `timestamp`.
// --trace takes an occurrence's `invocation.traceId`, and keeps only that request's lines.
// --seconds is how far either side of --at it reads, 60 unless given.
//
// It prints at most 500 lines and says so when it stops there. Cloudflare keeps seven days, and a
// line can take ten minutes to arrive. The Worker's name decides which account it reads
// (cloudflare-account.mjs). It never prints the token.

import { accountOf } from './cloudflare-account.mjs';

const LIMIT = 500;

function parseArgs(argv) {
  const args = { seconds: '60' };
  for (let i = 0; i < argv.length; i += 2) {
    const name = /^--(worker|at|trace|seconds)$/.exec(argv[i])?.[1];
    if (!name || argv[i + 1] === undefined) throw new Error(`unknown argument, or no value for it: ${argv[i]}`);
    args[name] = argv[i + 1];
  }
  if (!args.worker || !args.at) throw new Error('--worker and --at are required');
  const at = /^\d+$/.test(args.at) ? Number(args.at) : Date.parse(args.at);
  const around = Number(args.seconds) * 1000;
  if (Number.isNaN(at)) throw new Error(`--at ${args.at} is not an ISO time or epoch ms`);
  if (!(around > 0)) throw new Error(`--seconds ${args.seconds} is not a number above 0`);
  return { ...args, from: at - around, to: at + around };
}

// A bad argument or a missing key is the caller's to fix, so it gets one line, not a stack.
let args, label, account, headers, redact;
try {
  args = parseArgs(process.argv.slice(2));
  ({ label, account, headers, redact } = accountOf(args.worker));
} catch (e) {
  console.error(`logs.mjs: ${e.message}`);
  process.exit(2);
}

const eq = (key, value) => ({ key, operation: 'eq', type: 'string', value });
const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`, {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({
    queryId: `logs-${crypto.randomUUID()}`, view: 'events', limit: LIMIT, timeframe: { from: args.from, to: args.to },
    // `cf-worker` events are our lines. The rest are trace spans, about nine in ten of a Worker's events.
    parameters: { filters: [eq('$metadata.service', args.worker), eq('$metadata.type', 'cf-worker'),
      ...(args.trace ? [eq('$metadata.traceId', args.trace)] : [])] },
  }),
});
const body = await response.json();
if (!response.ok || !body.success) {
  console.error(`logs.mjs: Cloudflare answered ${response.status}: ${redact(JSON.stringify(body.errors ?? body))}`);
  process.exit(1);
}

const events = (body.result?.events?.events ?? []).sort((a, b) => a.timestamp - b.timestamp);
const iso = (ms) => new Date(ms).toISOString();
console.log(`${args.worker} (${label} account): ${events.length} line(s) from ${iso(args.from)} to ${iso(args.to)}`
  + (events.length === LIMIT ? `, and it stopped at ${LIMIT}: narrow it with --seconds or --trace` : ''));
for (const { timestamp, source } of events) {
  const line = source && typeof source === 'object' ? source : { message: source };
  console.log([iso(timestamp), line.level, line.namespace, line.message, line.data && JSON.stringify(line.data), line.stack]
    .filter(Boolean).join(' '));
}
