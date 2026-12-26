/**
 * What a commit costs the host in CPU, before and after `tasks/archive/a-tab-subscribes-in-batches.md`,
 * on the deployed test target. It gates nothing; `RESULTS.md` § *CPU per commit* holds the runs.
 *
 * Cloudflare reports each Durable Object's CPU per clock minute, in microseconds
 * (`durableObjectsPeriodicGroups`), while Workers Logs rounds each invocation's CPU to a whole
 * millisecond and most of a batch's invocations read 0. So each phase here runs for two whole clock
 * minutes and then leaves one minute idle, and `cpu-join.mjs` divides each phase's minutes of host
 * CPU by the commits made in them. The phases:
 *
 *  - **bare:** the owner commits once a second and no tab holds the list.
 *  - **1 list at 1, 5 and 20 commits a second:** 50 tabs each hold the list (and the tree, as every
 *    page does), and the owner's own client commits to Chats of the list, round robin.
 *  - **20 lists at the same rates:** each tab also holds 19 more lists of one Chat each, which no
 *    commit touches, so what grows is the work for each subscription a tab holds.
 *
 * It calls only what a `NebulaClient` had on both commits, as `driver.ts` does, and the base run
 * copies it into a checkout of that commit. Run it from the repo root:
 *
 *   HARNESS_TARGET_URL=https://platform.lumenize-test.dev HARNESS_LEASE=0 npx tsx experiments/batch-cost/cpu.ts
 */
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { hostOrigin } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import { connectDriver, readDevVar, scopeUrlOf } from '../../apps/nebula/harness/lib/harness';
import type { DevStack } from '../../apps/nebula/harness/lib/harness';
import { scenarioApp } from '../../apps/nebula/harness/lib/kept-apps';
import { socketFor } from '../../apps/nebula/harness/lib/socket-stand-in';
// @ts-expect-error — plain JS with JSDoc types, as `drive.ts` imports it.
import { TEST_ORIGIN, TEST_PERSONA_MAIL_DOMAIN } from '../../apps/nebula/scripts/test-deploy-config.mjs';

const TABS = 50;
const LIST_SIZE = 20;
const EXTRA_LISTS = 19;
const RATES = [1, 5, 20];
const PHASE_MS = 120_000;

const target = process.env.HARNESS_TARGET_URL;
if (!target) throw new Error('set HARNESS_TARGET_URL to the test target');
if (process.env.HARNESS_LEASE === undefined) throw new Error('set HARNESS_LEASE to a kept app index, such as 0');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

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
const results: { commit: string; startedAt: string; target: string; galaxy?: string; phases: unknown[] } =
  { commit, startedAt: new Date().toISOString(), target, phases: [] };
/** `BATCH_CPU_ONLY=1list-5,20lists-5` runs only the phases it names, as load for a CPU profile. */
const only = process.env.BATCH_CPU_ONLY?.split(',');
const out = `experiments/batch-cost/cpu-${commit}${only ? '-profiled' : ''}.json`;
const save = () => writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);

const app = await scenarioApp(stack, 'bcpu', readDevVar('TEST_TOKEN'));
results.galaxy = app.galaxy;
console.error(`[batch-cpu] ${commit} on ${app.galaxy}`);
const owner = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail });
const closers: Array<() => void> = [() => owner.client[Symbol.dispose]()];

function tab() {
  const log = { connectedAt: [] as number[], statuses: [] as unknown[], holdMs: 0 };
  const ctx = owner.browser.context(scopeUrlOf(stack, app.galaxy));
  const A = createNebulaClient({
    baseUrl: scopeUrlOf(stack, app.galaxy), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
    fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    onShouldRefreshUI: () => {}, random: () => 0, WebSocket: socketFor(log as never),
  });
  closers.push(() => A.client[Symbol.dispose]());
  const title = (id: string): string | undefined =>
    (A.store.resources as Record<string, Record<string, { value?: { title?: string } }> | undefined>).Chat?.[id]?.value?.title;
  return { A, title };
}

type Outcome = { kind: string; resources: Record<string, { validFrom: string }> };
const tag = crypto.randomUUID().slice(0, 6);
const write = async (ops: Record<string, unknown>): Promise<Outcome> => {
  const outcome = await owner.client.resources.transaction(ops as never) as Outcome;
  if (outcome.kind !== 'committed') throw new Error(`a write did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
  return outcome;
};
const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });

/** Waits for the next whole clock minute, plus a second so the phase sits inside it. */
const toNextMinute = async () => { await sleep(60_000 - (Date.now() % 60_000) + 1_000); };

try {
  const listNode = crypto.randomUUID();
  await owner.client.orgTree.ensureNode(listNode, ROOT_NODE_ID, `bcpu-list-${tag}`, 'List');
  const ids = Array.from({ length: LIST_SIZE }, () => crypto.randomUUID());
  const made = await write(Object.assign({}, ...ids.map((id, i) => create(id, listNode, `c${i}-${tag}`))));
  const since = new Map(ids.map((id) => [id, made.resources[id]!.validFrom]));
  const last = new Map<string, string>();
  const extraNodes = Array.from({ length: EXTRA_LISTS }, () => crypto.randomUUID());
  for (const [i, n] of extraNodes.entries()) {
    await owner.client.orgTree.ensureNode(n, ROOT_NODE_ID, `bcpu-x${i}-${tag}`, `X${i}`);
    await write(create(crypto.randomUUID(), n, `x${i}-${tag}`));
  }

  /**
   * Commits at `rate` a second for one phase, round robin over the list's Chats, each write naming
   * the moment of that Chat's last one. A Chat whose last write is still unanswered is skipped, so
   * a slow host lowers the rate rather than drawing conflicts; the phase records the commits made.
   */
  async function phase(name: string, rate: number, tabs: Array<ReturnType<typeof tab>>) {
    if (only && !only.includes(name)) return;
    await toNextMinute();
    const start = Date.now();
    console.error(`[batch-cpu] phase ${name} started`);
    const inFlight = new Set<string>();
    const latencies: number[] = [];
    let commits = 0, skipped = 0, k = 0;
    const pending: Promise<void>[] = [];
    for (let tick = 0; Date.now() < start + PHASE_MS; tick++) {
      const id = ids[k++ % ids.length]!;
      if (inFlight.has(id)) skipped++;
      else {
        inFlight.add(id);
        const sentAt = Date.now();
        const title = `${name}-${tick}-${tag}`;
        pending.push(write({ [id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: since.get(id), value: { title } } })
          .then((o) => { since.set(id, o.resources[id]!.validFrom); last.set(id, title); commits++; latencies.push(Date.now() - sentAt); })
          .finally(() => inFlight.delete(id)));
      }
      await sleep(Math.max(0, start + ((tick + 1) * 1000) / rate - Date.now()));
    }
    await Promise.all(pending);
    const end = Date.now();
    // Every tab shows each Chat's last title: the phase's work was done, not dropped.
    let caughtUp = true;
    try {
      await until(30_000, () => tabs.every((t) => [...last].every(([id, title]) => t.title(id) === title)), `every tab to show ${name}'s last writes`);
    } catch { caughtUp = false; }
    const s = [...latencies].sort((a, b) => a - b);
    const record = {
      name, rate, tabs: tabs.length, commits, skipped, caughtUp,
      start: new Date(start).toISOString(), end: new Date(end).toISOString(),
      writeMs: { median: s[Math.floor(s.length / 2)], p95: s[Math.floor(s.length * 0.95)] },
    };
    results.phases.push(record);
    save();
    console.error(`[batch-cpu] ${JSON.stringify(record)}`);
  }

  await phase('bare', 1, []);

  const tabs = Array.from({ length: TABS }, () => tab());
  await Promise.all(tabs.map((t) => t.A.ready));
  const lists = tabs.map((t) => t.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: listNode, filter: {} }));
  for (const l of lists) closers.push(() => l[Symbol.dispose]());
  await Promise.all(lists.map((l) => l.ready));
  await until(60_000, () => tabs.every((t) => ids.every((id) => t.title(id) !== undefined)), 'every tab to hold the list');
  for (const rate of RATES) await phase(`1list-${rate}`, rate, tabs);

  const extras = tabs.flatMap((t) => extraNodes.map((n) => t.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: n, filter: {} })));
  for (const l of extras) closers.push(() => l[Symbol.dispose]());
  await Promise.all(extras.map((l) => l.ready));
  for (const rate of RATES) await phase(`20lists-${rate}`, rate, tabs);

  // One idle minute after the last phase, so its own trailing minute holds nothing else.
  await toNextMinute();
  results.phases.push({ name: 'idle-after', start: new Date().toISOString() });
  save();
} finally {
  for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
}
console.error(`[batch-cpu] wrote ${out}`);
process.exit(0);
