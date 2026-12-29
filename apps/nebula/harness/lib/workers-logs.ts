/**
 * A deployed Worker's `@lumenize/debug` lines, read from Workers Logs by API while a run goes on,
 * for the lines `wrangler tail` never delivers. `experiments/tail-abort/RESULTS.md` measured both:
 * the tail loses every line an abort ends on an object hosting live tabs, and some an abort ends
 * on an object with other work in flight; Workers Logs keeps those, loses others, and lags 29 s to
 * about ten minutes. No line was lost by both, so `lib/deployed-logs.ts` reads the tail first and
 * adds what only this has.
 *
 * Reads `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN` from
 * `.dev.vars`. The target must have Workers Logs on, as `scripts/test-deploy-config.mjs` gives
 * `test-nebula`.
 */
import { readDevVar } from './harness';

/** One of our lines from Workers Logs: its {@link debugLineKey}, and the text the tail would print. */
export interface LogsLine { key: string; text: string }

export interface LogsBackfill { stop: () => void }

/** How often a poll runs. Ingestion lag is the wait, so polling faster buys little. */
const POLL_MS = 30_000;
/** How far back each poll looks: past the longest lag measured, so a late line is still found. */
const WINDOW_MS = 15 * 60_000;
const PAGE = 2000;

/** A JSON value with object keys sorted and empty fields left out, so two copies of a line compare
 *  equal: Workers Logs reorders the keys, and drops a field that is `null`, `[]` or `{}`. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).map(([k, v]) => [k, canonical(v)]).filter(([, v]) => !['null', '[]', '{}'].includes(v))
      .sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${v}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/**
 * What identifies one logged line in either channel: its time, namespace, message and data. One
 * invocation's clock does not move, so two identical lines from it share a key; a reader counts
 * copies rather than collapsing them.
 */
export function debugLineKey(line: unknown): string | undefined {
  if (!line || typeof line !== 'object') return undefined;
  const { namespace, message, timestamp, data } = line as Record<string, unknown>;
  if (typeof namespace !== 'string' || typeof message !== 'string') return undefined;
  return `${String(timestamp)}|${namespace}|${message}|${canonical(data)}`;
}

/** A line in `@lumenize/debug`'s own key order and indent, as the tail and a local stack print it. */
function asPrinted(source: Record<string, unknown>): string {
  const { type, level, namespace, message, timestamp, data, stack, ...rest } = source;
  const line = { type, level, namespace, message, timestamp, ...rest,
    ...(data !== undefined ? { data } : {}), ...(stack !== undefined ? { stack } : {}) };
  return `${JSON.stringify(line, null, 2)}\n`;
}

interface LogsEvent {
  source?: unknown; timestamp?: number; $metadata?: { id?: string; requestId?: string };
  $workers?: { durableObjectId?: string };
}

/**
 * What tells one Workers Logs event from every other. `$metadata.id` alone does not: it is the
 * millisecond plus a count within the invocation, so three invocations of one object in one
 * millisecond each have an event `01M4Y0434M000000000000000X`, measured 2026-10-14, and about one
 * event in ten shared its id with another.
 */
function eventKey(event: LogsEvent): string | undefined {
  const { id, requestId } = event.$metadata ?? {};
  return id === undefined ? undefined : `${requestId ?? ''}|${id}`;
}

/** One page of `worker`'s events in `[from, to]`, newest first. */
async function query(account: string, token: string, worker: string, from: number, to: number): Promise<LogsEvent[]> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      queryId: `harness-${crypto.randomUUID()}`, view: 'events', limit: PAGE, timeframe: { from, to },
      // Our lines are `cf-worker` events. With traces on, spans are about nine in ten of a Worker's
      // events: a poll of a busy sweep's window that kept them pulled 52 MB in 36 s, and 2.6 MB in 4 s without.
      parameters: { filters: [
        { key: '$metadata.service', operation: 'eq', type: 'string', value: worker },
        { key: '$metadata.type', operation: 'eq', type: 'string', value: 'cf-worker' },
      ] },
    }),
  });
  const body = await res.json() as { success?: boolean; errors?: Array<{ message?: string }>; result?: { events?: { events?: LogsEvent[] } } };
  if (!res.ok || !body.success) throw new Error(`Workers Logs query answered ${res.status}: ${body.errors?.[0]?.message ?? 'no message'}`);
  return body.result?.events?.events ?? [];
}

/**
 * Every page of `worker`'s events in `[from, to]`, newest first. A full page is followed by the
 * window up to its oldest event's millisecond, which it repeats in part, so a reader drops repeats by
 * {@link eventKey}; paging by an event's id would skip events sharing it.
 */
async function* pages(account: string, token: string, worker: string, from: number, to: number): AsyncGenerator<LogsEvent[]> {
  for (let page = 0; page < 50; page++) {
    const events = await query(account, token, worker, from, to);
    yield events;
    const oldest = events.at(-1)?.timestamp;
    // A page one millisecond deep cannot be narrowed further; what it leaves out stays out.
    if (events.length < PAGE || oldest === undefined || oldest + 1 >= to) return;
    to = oldest + 1;
  }
}

/**
 * The id of the Durable Object that logged a line `matches` accepts since `sinceMs`, read off the
 * Workers Logs event that holds the line, or undefined while Workers Logs holds none. Node cannot
 * compute `idFromName`, and the capture's text carries no object ids, so this is how a scenario
 * learns which of Cloudflare's listed objects is the one its scope named.
 */
export async function objectIdOf(
  worker: string, sinceMs: number, matches: (line: Record<string, any>) => boolean,
): Promise<string | undefined> {
  const account = readDevVar('CLOUDFLARE_ACCOUNT_ID');
  const token = readDevVar('CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN');
  for await (const events of pages(account, token, worker, sinceMs, Date.now())) {
    for (const event of events) {
      const id = event.$workers?.durableObjectId;
      if (id && event.source && typeof event.source === 'object' && matches(event.source as Record<string, any>)) return id;
    }
  }
  return undefined;
}

/**
 * Poll Workers Logs for `worker`'s lines logged since `sinceMs`, handing each new one to `onLine`
 * once, and each failed poll after the first to `onNote` as a line for the capture. The first poll
 * runs before this returns and throws if the API refuses, so a missing token or permission fails the
 * run at its start rather than leaving a reader that finds nothing. The poll timer is unref'd, so a
 * reader the run forgets to stop cannot hold the process open.
 */
export async function startLogsBackfill(
  worker: string, sinceMs: number, onLine: (line: LogsLine) => void, onNote: (note: string) => void,
): Promise<LogsBackfill> {
  const account = readDevVar('CLOUDFLARE_ACCOUNT_ID');
  const token = readDevVar('CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN');
  const seen = new Set<string>();
  let polling = false;
  let stopped = false;

  const poll = async () => {
    const to = Date.now();
    if (stopped) return;
    for await (const events of pages(account, token, worker, Math.max(sinceMs, to - WINDOW_MS), to)) {
      for (const event of events) {
        const id = eventKey(event);
        if (id === undefined || seen.has(id)) continue;
        seen.add(id);
        const key = debugLineKey(event.source);
        if (key) onLine({ key, text: asPrinted(event.source as Record<string, unknown>) });
      }
      if (stopped) return;
    }
  };

  await poll();
  const timer = setInterval(() => {
    if (polling || stopped) return;
    polling = true;
    poll().catch((e: Error) => onNote(`[harness logs] a Workers Logs poll failed: ${e.message}\n`))
      .finally(() => { polling = false; });
  }, POLL_MS);
  timer.unref();
  return { stop: () => { stopped = true; clearInterval(timer); } };
}
