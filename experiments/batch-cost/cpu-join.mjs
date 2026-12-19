#!/usr/bin/env node
/**
 * Joins the host's CPU into a `cpu.ts` result file, in place:
 *
 *   node experiments/batch-cost/cpu-join.mjs experiments/batch-cost/cpu-<commit>.json
 *
 * The host is the app's Galaxy object: the one that ran the most Galaxy invocations in Workers Logs
 * during the run. Its CPU comes from GraphQL's `durableObjectsPeriodicGroups`, per clock minute in
 * microseconds. A phase owns every minute from the one it started in up to the one the next phase
 * started in, so its idle minute, which holds the batches still draining, counts toward it. Reads
 * CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN and
 * CLOUDFLARE_WORKERS_READ_TOKEN from the root .dev.vars, never printing a token. GraphQL's figures
 * lag a few minutes behind, so run it five minutes or more after the run.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
function devVar(name) {
  const line = readFileSync(new URL('.dev.vars', ROOT), 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  if (!value) throw new Error(`${name} is missing from the root .dev.vars`);
  return value;
}
const ACCOUNT = devVar('CLOUDFLARE_ACCOUNT_ID');
const MINUTE = 60_000;

async function galaxyObject(from, to) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/observability/telemetry/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devVar('CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN')}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      queryId: `batch-cpu-${crypto.randomUUID()}`, view: 'events', limit: 2000, timeframe: { from, to },
      parameters: { filters: [
        { key: '$metadata.service', operation: 'eq', type: 'string', value: 'test-nebula' },
        { key: '$metadata.type', operation: 'eq', type: 'string', value: 'cf-worker-event' },
        { key: '$workers.entrypoint', operation: 'eq', type: 'string', value: 'Galaxy' },
      ] },
    }),
  });
  const body = await res.json();
  if (!res.ok || !body.success) throw new Error(`Workers Logs answered ${res.status}: ${body.errors?.[0]?.message ?? 'no message'}`);
  const counts = new Map();
  for (const e of body.result?.events?.events ?? []) {
    const id = e.$workers?.durableObjectId;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (!top) throw new Error('no Galaxy invocation in the window');
  return top[0];
}

async function perMinute(objectId, from, to) {
  const query = `query($a: string!, $s: Time!, $e: Time!, $o: string!) { viewer { accounts(filter: {accountTag: $a}) {
    durableObjectsPeriodicGroups(limit: 1000, filter: {datetimeMinute_geq: $s, datetimeMinute_lt: $e, objectId: $o}, orderBy: [datetimeMinute_ASC]) {
      dimensions { datetimeMinute } sum { cpuTime }
    } } } }`;
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${devVar('CLOUDFLARE_WORKERS_READ_TOKEN')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { a: ACCOUNT, s: new Date(from).toISOString(), e: new Date(to).toISOString(), o: objectId } }),
  });
  const body = await res.json();
  if (body.errors?.length) throw new Error(`GraphQL: ${body.errors.map((e) => e.message).join('; ')}`);
  return new Map(body.data.viewer.accounts[0].durableObjectsPeriodicGroups.map((g) => [Date.parse(g.dimensions.datetimeMinute), g.sum.cpuTime]));
}

const file = process.argv[2];
if (!file) throw new Error('usage: node experiments/batch-cost/cpu-join.mjs experiments/batch-cost/cpu-<commit>.json');
const run = JSON.parse(readFileSync(file, 'utf8'));
const phases = run.phases;
const loaded = phases.find((p) => p.tabs > 0);
const objectId = await galaxyObject(Date.parse(loaded.start), Date.parse(loaded.end));
const floor = (iso) => Math.floor(Date.parse(iso) / MINUTE) * MINUTE;
const first = floor(phases[0].start);
const lastMinute = floor(phases.at(-1).start) + MINUTE;
const cpu = await perMinute(objectId, first, lastMinute);
run.host = { objectId, minutes: Object.fromEntries([...cpu].map(([m, us]) => [new Date(m).toISOString(), us])) };
for (const [i, p] of phases.entries()) {
  if (p.commits === undefined) continue;
  const from = floor(p.start), to = floor(phases[i + 1].start);
  let us = 0;
  for (let m = from; m < to; m += MINUTE) us += cpu.get(m) ?? 0;
  p.hostCpuMs = +(us / 1000).toFixed(1);
  p.cpuMsPerCommit = +(us / 1000 / p.commits).toFixed(2);
  p.minutes = (to - from) / MINUTE;
}
run.joinedAt = new Date().toISOString();
writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`);
console.log(`host ${objectId.slice(0, 12)}…`);
for (const p of phases) if (p.cpuMsPerCommit !== undefined) {
  console.log(`${p.name.padEnd(12)} commits ${String(p.commits).padStart(5)}  host CPU ${String(p.hostCpuMs).padStart(8)} ms over ${p.minutes} min  ${p.cpuMsPerCommit} ms/commit  caughtUp ${p.caughtUp}`);
}
