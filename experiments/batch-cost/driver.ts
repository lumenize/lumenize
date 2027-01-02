/**
 * DI10's one measurement, from `tasks/archive/a-tab-subscribes-in-batches.md`: what a batch after every
 * commit costs, on the deployed test target. It gates nothing and runs once on each of two commits:
 * the one before the build, and the build's last. `RESULTS.md` beside it holds both runs.
 *
 * It holds 50 tabs of one owner on one list, as a Node process holds a scenario's tabs, and
 * measures what DI10 lists:
 *
 *  1. **A commit to its change in another tab.** Tab 0 changes one Chat of the list once a second
 *     for a minute. Each other tab's store is read every 5 ms for the new title.
 *  2. **The batches the host answers, and the rows each reads.** Counted from the frames the tabs
 *     send while (1) runs, and from the host's `sync answered` lines in Workers Logs.
 *  3. **A small list beside a large one.** A fresh tab opens a large list (three Chats of 1.5 MB,
 *     two pages at `HEAD`) and a small one in the same tick, then a second fresh tab opens the small one
 *     while the large one's first page is still on its way.
 *  4. **A second save of the same resource.** Tab 0 saves a Chat, then saves it again the moment
 *     the first save answers, twenty times.
 *  5. **A reconnect.** One tab's socket drops for 200 ms, with a save made in the gap, ten times.
 *     Then all 50 sockets drop at once.
 *
 * It calls only what a `NebulaClient` had on both commits: `subscribeCurrent`, `transaction` and
 * the store. The base run copies this file into a `git worktree` of that commit, where its relative
 * imports read that commit's harness and packages.
 *
 *   HARNESS_TARGET_URL=https://platform.lumenize-test.dev HARNESS_LEASE=0 npx tsx experiments/batch-cost/driver.ts
 *
 * Run it from the repo root, as `drive.ts` runs, with no deployed sweep running: the lease resets
 * the kept app it names.
 */
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { GatewayMessageType, hostOrigin } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import { connectDriver, readDevVar, scopeUrlOf } from '../../apps/nebula/harness/lib/harness';
import type { DevStack } from '../../apps/nebula/harness/lib/harness';
import { scenarioApp } from '../../apps/nebula/harness/lib/kept-apps';
import { socketFor } from '../../apps/nebula/harness/lib/socket-stand-in';
// @ts-expect-error — plain JS with JSDoc types, as `drive.ts` imports it.
import { TEST_ORIGIN, TEST_PERSONA_MAIL_DOMAIN } from '../../apps/nebula/scripts/test-deploy-config.mjs';

const TABS = 50;
const LIST_SIZE = 20;
const COMMITS = 60;
const BIG = 1_500_000;
const WORKER = 'test-nebula';

const target = process.env.HARNESS_TARGET_URL;
if (!target) throw new Error('set HARNESS_TARGET_URL to the test target');
if (process.env.HARNESS_LEASE === undefined) throw new Error('set HARNESS_LEASE to a kept app index, such as 0');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}
function stats(xs: number[]): { n: number; median: number; p95: number; max: number } {
  const s = [...xs].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
  return { n: s.length, median: at(0.5), p95: at(0.95), max: s.at(-1) ?? NaN };
}
function parse(text: string): Record<string, unknown> | undefined {
  try { const f = JSON.parse(text); return typeof f === 'object' && f !== null ? f : undefined; } catch { return undefined; }
}

/** A Workers Logs event, as much of it as this reads. */
interface LogsEvent { source?: unknown; timestamp?: number; $metadata?: { id?: string; requestId?: string } }

/**
 * Every page of the test target's own events logged in `[from, to]`, newest first, paged as the
 * harness's Workers Logs reader pages (`apps/nebula/harness/lib/workers-logs.ts`), whose query is not
 * exported. A page repeats the millisecond it ended on, so an event can come twice.
 */
async function* logsPages(from: number, to: number): AsyncGenerator<Array<LogsEvent>> {
  const account = readDevVar('CLOUDFLARE_ACCOUNT_ID');
  const token = readDevVar('CLOUDFLARE_NOTIFICATIONS_AND_OBSERVABILITY_TOKEN');
  for (let page = 0; page < 200; page++) {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        queryId: `batch-cost-${crypto.randomUUID()}`, view: 'events', limit: 2000, timeframe: { from, to },
        parameters: { filters: [
          { key: '$metadata.service', operation: 'eq', type: 'string', value: WORKER },
          { key: '$metadata.type', operation: 'eq', type: 'string', value: 'cf-worker' },
        ] },
      }),
    });
    const body = await res.json() as { success?: boolean; errors?: Array<{ message?: string }>; result?: { events?: { events?: LogsEvent[] } } };
    if (!res.ok || !body.success) throw new Error(`Workers Logs answered ${res.status}: ${body.errors?.[0]?.message ?? 'no message'}`);
    const events = body.result?.events?.events ?? [];
    yield events;
    const oldest = events.at(-1)?.timestamp;
    if (events.length < 2000 || oldest === undefined || oldest + 1 >= to) return;
    to = oldest + 1;
  }
}

/** One frame a tab sent: when, its call id, and the method its chain names. */
interface Sent { at: number; callId: string; method: string; cursor: boolean }

const stack: DevStack = {
  id: `deployed:${TEST_ORIGIN}`,
  baseUrl: hostOrigin({ kind: 'platform' }, TEST_ORIGIN, target),
  origin: TEST_ORIGIN,
  personaMailDomain: TEST_PERSONA_MAIL_DOMAIN,
  signingKey: readDevVar('JWT_PRIVATE_KEY_BLUE'),
  activeKey: 'BLUE',
  cleanup: async () => {},
  logs: () => '',
};

const commit = execSync('git rev-parse --short HEAD').toString().trim();
const startedAt = Date.now();
const results: Record<string, unknown> = { commit, startedAt: new Date(startedAt).toISOString(), target };
const out = `experiments/batch-cost/run-${commit}.json`;
const save = () => writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);

const app = await scenarioApp(stack, 'bcost', readDevVar('TEST_TOKEN'));
results.galaxy = app.galaxy;
console.error(`[batch-cost] ${commit} on ${app.galaxy}`);
const owner = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail });
const closers: Array<() => void> = [() => owner.client[Symbol.dispose]()];

const methodOf = (frame: Record<string, unknown>): string => {
  const chain = JSON.stringify(frame.chain ?? '');
  for (const m of ['sync', 'transaction', 'catchUp', 'subscribeCurrent', 'subscribe', 'read']) {
    if (chain.includes(`"${m}"`)) return m;
  }
  return 'other';
};

/** A tab of the owner's on a socket that records what it sends and when each call is answered. */
function tab() {
  // `SocketLog` records each connection in `connectedAt` on the build's commit and in `statuses`
  // on the one before it, so the log carries both and `connections()` counts whichever grows.
  const log = { connectedAt: [] as number[], statuses: [] as unknown[], holdMs: 0 } as {
    connectedAt: number[]; statuses: unknown[]; holdMs: number; current?: { drop(): void };
    onSend?: (text: string) => void; onReceive?: (text: string) => void;
  };
  const connections = () => log.connectedAt.length + log.statuses.length;
  const sent: Sent[] = [];
  const answered = new Map<string, number>();
  log.onSend = (text: string) => {
    const f = parse(text);
    if (f?.type !== GatewayMessageType.CALL) return;
    sent.push({ at: Date.now(), callId: f.callId as string, method: methodOf(f), cursor: text.includes('cursor') });
  };
  log.onReceive = (text: string) => {
    const f = parse(text);
    if (f?.type === GatewayMessageType.RESPONSE && typeof f.callId === 'string') answered.set(f.callId, Date.now());
  };
  const ctx = owner.browser.context(scopeUrlOf(stack, app.galaxy));
  const A = createNebulaClient({
    baseUrl: scopeUrlOf(stack, app.galaxy), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
    fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    onShouldRefreshUI: () => {}, random: () => 0, WebSocket: socketFor(log as never),
  });
  closers.push(() => A.client[Symbol.dispose]());
  const title = (id: string): string | undefined =>
    (A.store.resources as Record<string, Record<string, { value?: { title?: string } }> | undefined>).Chat?.[id]?.value?.title;
  return { A, log, sent, answered, title, connections };
}
type Tab = ReturnType<typeof tab>;

const tag = crypto.randomUUID().slice(0, 6);
const write = async (ops: Record<string, unknown>) => {
  const outcome = await owner.client.resources.transaction(ops as never) as { kind: string; resources: Record<string, { validFrom: string }> };
  if (outcome.kind !== 'committed') throw new Error(`a write did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
  return outcome;
};
const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });

try {
  const [listNode, bigNode, smallNode] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await owner.client.orgTree.ensureNode(listNode, ROOT_NODE_ID, `bc-list-${tag}`, 'List');
  await owner.client.orgTree.ensureNode(bigNode, ROOT_NODE_ID, `bc-big-${tag}`, 'Big');
  await owner.client.orgTree.ensureNode(smallNode, ROOT_NODE_ID, `bc-small-${tag}`, 'Small');
  const ids = Array.from({ length: LIST_SIZE }, () => crypto.randomUUID());
  const made = await write(Object.assign({}, ...ids.map((id, i) => create(id, listNode, `c${i}-${tag}`))));
  for (let i = 0; i < 3; i++) await write(create(crypto.randomUUID(), bigNode, `big${i}-${tag}:${'x'.repeat(BIG)}`));
  await write(create(crypto.randomUUID(), smallNode, `small-${tag}`));

  // ── The 50 tabs, each holding the list ─────────────────────────────────────────────────────
  const tabs: Tab[] = [];
  for (let i = 0; i < TABS; i++) tabs.push(tab());
  await Promise.all(tabs.map((t) => t.A.ready));
  const lists = tabs.map((t) => t.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: listNode, filter: {} }));
  for (const l of lists) closers.push(() => l[Symbol.dispose]());
  await Promise.all(lists.map((l) => l.ready));
  await until(30_000, () => tabs.every((t) => ids.every((id) => t.title(id) !== undefined)), 'every tab to hold the list');
  console.error(`[batch-cost] ${TABS} tabs hold the list`);

  // ── 1 and 2: a commit a second, seen by 49 tabs ────────────────────────────────────────────
  const [writer, ...readers] = tabs;
  const target1 = ids[0]!;
  let since = made.resources[target1]!.validFrom;
  const fromSend: number[] = [];
  const fromAnswer: number[] = [];
  const sentBefore = tabs.map((t) => t.sent.length);
  const windowStart = Date.now();
  for (let i = 0; i < COMMITS; i++) {
    const next = `m${i}-${tag}`;
    const sentAt = Date.now();
    const pending = new Set(readers);
    const outcome = await writer!.A.client.resources.transaction(
      { [target1]: { op: 'update', typeName: 'Chat', ifUnchangedSince: since, value: { title: next } } } as never) as { kind: string; resources: Record<string, { validFrom: string }> };
    const answeredAt = Date.now();
    if (outcome.kind !== 'committed') throw new Error(`commit ${i} did not commit: ${JSON.stringify(outcome).slice(0, 200)}`);
    since = outcome.resources[target1]!.validFrom;
    const deadline = sentAt + 10_000;
    while (pending.size > 0 && Date.now() < deadline) {
      for (const t of [...pending]) {
        if (t.title(target1) === next) { const now = Date.now(); fromSend.push(now - sentAt); fromAnswer.push(now - answeredAt); pending.delete(t); }
      }
      await sleep(5);
    }
    if (pending.size > 0) console.error(`[batch-cost] commit ${i}: ${pending.size} tabs never showed it`);
    await sleep(Math.max(0, 1000 - (Date.now() - sentAt)));
  }
  const windowEnd = Date.now();
  const framesInWindow = tabs.flatMap((t, i) => t.sent.slice(sentBefore[i]));
  const byMethod: Record<string, number> = {};
  for (const f of framesInWindow) byMethod[f.method] = (byMethod[f.method] ?? 0) + 1;
  const seconds = (windowEnd - windowStart) / 1000;
  results.commitToView = { fromSend: stats(fromSend), fromAnswer: stats(fromAnswer), missed: COMMITS * readers.length - fromSend.length };
  results.framesPerSecond = Object.fromEntries(Object.entries(byMethod).map(([m, n]) => [m, +(n / seconds).toFixed(1)]));
  results.window = { start: new Date(windowStart).toISOString(), end: new Date(windowEnd).toISOString() };
  save();
  console.error(`[batch-cost] commit to view ${JSON.stringify(results.commitToView)}`);

  // ── 3: a small list beside a large one ─────────────────────────────────────────────────────
  {
    const t = tab();
    await t.A.ready;
    const at = Date.now();
    const big = t.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: bigNode, filter: {} });
    const small = t.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: smallNode, filter: {} });
    closers.push(() => big[Symbol.dispose](), () => small[Symbol.dispose]());
    let smallMs = 0, bigMs = 0;
    await Promise.all([small.ready.then(() => { smallMs = Date.now() - at; }), big.ready.then(() => { bigMs = Date.now() - at; })]);
    const u = tab();
    await u.A.ready;
    const at2 = Date.now();
    const big2 = u.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: bigNode, filter: {} });
    closers.push(() => big2[Symbol.dispose]());
    await until(10_000, () => u.sent.some((s) => s.at >= at2 && s.method !== 'other'), 'the large list\'s first call');
    await sleep(20);
    const at3 = Date.now();
    const small2 = u.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: smallNode, filter: {} });
    closers.push(() => small2[Symbol.dispose]());
    let small2Ms = 0, big2Ms = 0;
    await Promise.all([small2.ready.then(() => { small2Ms = Date.now() - at3; }), big2.ready.then(() => { big2Ms = Date.now() - at2; })]);
    results.smallBesideLarge = {
      sameTick: { smallMs, largeMs: bigMs },
      whileLargeArrives: { smallMs: small2Ms, largeMs: big2Ms, smallAskedAfterMs: at3 - at2 },
    };
    save();
    console.error(`[batch-cost] small beside large ${JSON.stringify(results.smallBesideLarge)}`);
  }

  // ── 4: a second save of the same resource ──────────────────────────────────────────────────
  {
    const target4 = ids[1]!;
    let v = made.resources[target4]!.validFrom;
    const second: number[] = [];
    const first: number[] = [];
    for (let i = 0; i < 20; i++) {
      const a = Date.now();
      const o1 = await writer!.A.client.resources.transaction({ [target4]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v, value: { title: `s${i}a-${tag}` } } } as never) as { resources: Record<string, { validFrom: string }> };
      const b = Date.now();
      v = o1.resources[target4]!.validFrom;
      const o2 = await writer!.A.client.resources.transaction({ [target4]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v, value: { title: `s${i}b-${tag}` } } } as never) as { resources: Record<string, { validFrom: string }> };
      const c = Date.now();
      v = o2.resources[target4]!.validFrom;
      first.push(b - a);
      second.push(c - b);
      await sleep(500);
    }
    results.secondSave = { first: stats(first), second: stats(second) };
    save();
    console.error(`[batch-cost] second save ${JSON.stringify(results.secondSave)}`);
  }

  // ── 5: a reconnect ─────────────────────────────────────────────────────────────────────────
  {
    const t = readers[0]!;
    const target5 = ids[2]!;
    let v = made.resources[target5]!.validFrom;
    const saves: number[] = [];
    const callsAfter: Array<Record<string, number>> = [];
    for (let i = 0; i < 10; i++) {
      const connections = t.connections();
      const from = t.sent.length;
      t.log.holdMs = 200;
      t.log.current!.drop();
      const a = Date.now();
      const o = await t.A.client.resources.transaction({ [target5]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v, value: { title: `r${i}-${tag}` } } } as never) as { resources: Record<string, { validFrom: string }> };
      saves.push(Date.now() - a);
      v = o.resources[target5]!.validFrom;
      await until(10_000, () => t.connections() > connections, 'the tab to connect again');
      await sleep(1000);
      const counts: Record<string, number> = {};
      for (const s of t.sent.slice(from)) counts[s.method] = (counts[s.method] ?? 0) + 1;
      callsAfter.push(counts);
    }
    results.blip = { saveDuringBlip: stats(saves), callsPerBlip: callsAfter };
    save();
    console.error(`[batch-cost] blip ${JSON.stringify(results.blip)}`);

    // All 50 at once: from the drop to each tab's first call after it answered.
    const marks = tabs.map((x) => ({ from: x.sent.length, connections: x.connections() }));
    const dropAt = Date.now();
    for (const x of tabs) x.log.current!.drop();
    await until(60_000, () => tabs.every((x, i) => x.connections() > marks[i]!.connections), 'every tab to connect again');
    const waits: number[] = [];
    await until(60_000, () => tabs.every((x, i) => x.sent.slice(marks[i]!.from).some((s) => s.method !== 'other' && x.answered.has(s.callId))), 'every tab\'s first call to be answered')
      .catch((e: Error) => console.error(`[batch-cost] ${e.message}`));
    const firstCalls: Record<string, number> = {};
    for (const [i, x] of tabs.entries()) {
      const call = x.sent.slice(marks[i]!.from).find((s) => s.method !== 'other');
      if (call) firstCalls[call.method] = (firstCalls[call.method] ?? 0) + 1;
      const at = call && x.answered.get(call.callId);
      if (at) waits.push(at - dropAt);
    }
    results.allDrop = { firstCallAnswered: stats(waits), firstCallMethods: firstCalls, tabs: TABS };
    save();
    console.error(`[batch-cost] all drop ${JSON.stringify(results.allDrop)}`);
  }

  // ── 2, from the host: what it logged in (1)'s window, read once Workers Logs holds it ──────
  // Read once, after the wait, rather than through the harness's backfill: its poll reads the
  // whole window again every 30 s, and the test target logs every Gateway frame (`lmz.mesh`).
  console.error('[batch-cost] waiting 6 minutes for Workers Logs to hold the window');
  await sleep(6 * 60_000);
  const kinds: Record<string, number> = {};
  const rows: number[] = [];
  let events = 0;
  const seen = new Set<string>();
  for await (const page of logsPages(windowStart, windowEnd)) {
    for (const event of page) {
      const key = `${event.$metadata?.requestId ?? ''}|${event.$metadata?.id ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const source = event.source as Record<string, unknown> | undefined;
      if (!source || typeof source !== 'object') continue;
      events++;
      const data = source.data as Record<string, unknown> | undefined;
      const mine = JSON.stringify(data ?? {}).includes(app.galaxy);
      if (!mine) continue;
      const kind = `${source.namespace} ${source.message}`;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      if (source.message === 'sync answered' && typeof data?.rowsRead === 'number') rows.push(data.rowsRead);
    }
  }
  results.hostLines = {
    eventsInWindow: events,
    perSecond: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, +(n / seconds).toFixed(2)])),
    syncRowsRead: rows.length ? stats(rows) : undefined,
  };
  save();
  console.error(`[batch-cost] host lines ${JSON.stringify(results.hostLines)}`);
} finally {
  for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  save();
  console.error(`[batch-cost] wrote ${out}`);
}
process.exit(0);
