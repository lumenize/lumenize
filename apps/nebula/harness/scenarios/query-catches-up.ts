/**
 * **A tab that missed writes catches up through the batch its return sends, and reads nothing whole again**
 * — on a running Galaxy, with a real owner.
 *
 * The owner's page is the client a generated app builds, holding two lists of the app's `Chat`
 * resources under the chat's `messages` node, as `query-holds-its-result` builds them. A second
 * page of the owner holds the same lists and stays connected.
 *
 *  1. **The first page's socket closes past the grace period while the owner writes a few Chats,
 *     one of them moved out of both lists and one renamed.** On its return it is told to subscribe
 *     again, and its lists match the second page's. *Reds if a batch loses a write.*
 *  2. **The host's `sync answered` line for the batch its return sends brings both lists forward,
 *     and no batch after the one that added a list reads it whole.** *Reds if every held list is
 *     answered `readWhole`.*
 *  3. **The first page also holds by id a Chat outside both lists, which the owner changes while it
 *     is away, and an id nothing holds yet.** The change arrives through the return's batch, which
 *     names both ids. A create of the empty id after the return reaches the page. *Reds if the
 *     batch leaves out a resource the host answered null, whose row the host dropped.*
 *
 * `needsContainer = false`. The in-lane twins are in `query-holds-its-result.test.ts`.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { QueryDescriptor } from '@lumenize/resources';
import { storedHashOf } from '@lumenize/resources/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_NODE_ID, MESSAGES_NODE_ID, StudioClient } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { debugLines, newestLogged, settleForAbsence, syncAnswers, waitForDebugLines } from '../lib/stdio';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Resources.subscribers,nebula.Resources.sync' };

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** The host node's grace period, after which a tab that comes back is told to subscribe again. */
const GRACE_MS = 5_000;

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const sorted = (ids: readonly string[]) => [...ids].sort();

/** A `WebSocket` that records what each connect was told: whether to subscribe again. */
function recordingSocket(told: boolean[]): typeof WebSocket {
  return class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('message', (e) => {
        try {
          const frame = JSON.parse(String(e.data));
          if (frame.type === 'connection_status') told.push(frame.subscriptionRequired);
        } catch { /* a heartbeat pong is not JSON */ }
      });
    }
  };
}

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'catchup', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const owner = await connectDriver(stack, { scope: SCOPE, email: app.ownerEmail, Client: StudioClient });
  const closers: Array<() => void> = [() => owner.client[Symbol.dispose]()];
  try {
    /** A page of the owner's, in a context of its own, so each holds its own tab id. */
    const open = async (told?: boolean[]) => {
      const ctx = owner.browser.context(scopeUrlOf(stack, SCOPE));
      const page = createNebulaClient({
        baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
        fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
        onShouldRefreshUI: () => {},
        ...(told ? { WebSocket: recordingSocket(told) } : {}),
      });
      closers.push(() => page.client[Symbol.dispose]());
      await page.ready;
      return page;
    };
    const write = async (ops: Record<string, unknown>) => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write did not commit: ${JSON.stringify(outcome)}`);
    };

    // `held` sits outside both lists, so only a subscription by id brings it to a page.
    const [one, two, held, empty] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await write({
      [one]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'keep one' } },
      [two]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'keep two' } },
      [held]: { op: 'create', typeName: 'Chat', nodeId: CHAT_NODE_ID, value: { title: 'held' } },
    });
    const all: QueryDescriptor = { typeName: 'Chat', nodeId: MESSAGES_NODE_ID, filter: {} };
    const kept: QueryDescriptor = { typeName: 'Chat', nodeId: MESSAGES_NODE_ID, filter: { 'value.title': { $startsWith: 'keep' } }, allowScan: true };
    const told: boolean[] = [];
    const away = await open(told);
    const steady = await open();
    const [awayAll, awayKept, steadyAll, steadyKept] = [away, away, steady, steady].map((page, i) =>
      page.client.resources.subscribeCurrent(i % 2 === 0 ? all : kept));
    for (const list of [awayAll, awayKept, steadyAll, steadyKept]) closers.push(() => list![Symbol.dispose]());
    await Promise.all([awayAll, awayKept, steadyAll, steadyKept].map((list) => list!.ready));
    const awayId = away.client.lmz.instanceName!;
    const [awayHeld, awayEmpty] = [held, empty].map((id) => away.client.resources.subscribe('Chat', id));
    closers.push(() => awayHeld![Symbol.dispose](), () => awayEmpty![Symbol.dispose]());
    assert.equal(await awayEmpty!.snapshot, null, 'an id nothing holds must answer null');
    await awayHeld!.snapshot;
    const awayChats = () => (away.store.resources as Record<string, Record<string, { value?: { title?: string } }> | undefined>).Chat ?? {};

    // ── LIMB 1: one page away past the grace period while the owner writes ──────────────────────
    away.client.disconnect();
    await until(10_000, () => away.client.connectionState === 'disconnected', 'the page to drop its socket');
    const [three, four] = [crypto.randomUUID(), crypto.randomUUID()];
    await write({
      [three]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'keep three' } },
      [four]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'other four' } },
    });
    const oneNow = await owner.client.resources.read('Chat', one);
    await write({ [one]: { op: 'move', typeName: 'Chat', ifUnchangedSince: oneNow!.meta.validFrom, nodeId: CHAT_NODE_ID } });
    const twoNow = await owner.client.resources.read('Chat', two);
    await write({ [two]: { op: 'update', typeName: 'Chat', ifUnchangedSince: twoNow!.meta.validFrom, value: { title: 'keep two, renamed' } } });
    const heldNow = await owner.client.resources.read('Chat', held);
    await write({ [held]: { op: 'update', typeName: 'Chat', ifUnchangedSince: heldNow!.meta.validFrom, value: { title: 'held, changed' } } });
    await until(15_000, () => sorted((steadyAll!.resourceIds ?? [])).join() === sorted([two, three, four]).join(), 'the connected page to hold the writes');
    await new Promise((r) => setTimeout(r, GRACE_MS + 3_000));
    away.client.connect();
    // Each batch's first page: the one that names and answers every subscription the page holds.
    const firstPages = (lines: ReturnType<typeof debugLines>) => syncAnswers(lines, awayId, { firstOnly: true });
    const sentBefore = firstPages(debugLines(stack.logs())).length;
    await until(15_000, () => told.length > 1, 'the returning page\'s connection status');
    assert.equal(told.at(-1), true, `the page back past the grace period must be told to subscribe again: told ${JSON.stringify(told)}`);
    await waitForDebugLines(stack, (lines) => firstPages(lines).length > sentBefore, 'the returning page\'s batch');
    await until(15_000, () => sorted((awayAll!.resourceIds ?? [])).join() === sorted((steadyAll!.resourceIds ?? [])).join()
      && sorted((awayKept!.resourceIds ?? [])).join() === sorted((steadyKept!.resourceIds ?? [])).join(), 'the returning page\'s lists to match');
    assert.deepEqual(sorted((awayKept!.resourceIds ?? [])), sorted([two, three]), 'the kept list must hold the renamed Chat and the new one');
    console.error('  ✓ limb 1 — the page came back past the grace period, and its lists match the connected page\'s');

    // ── LIMB 2: the return's batch brings both lists forward, and no later batch reads one whole ──
    await settleForAbsence();
    const lines = debugLines(stack.logs());
    const answer = (l: ReturnType<typeof debugLines>[number], key: string) => (l.data.subscriptions as Record<string, string> | undefined)?.[key];
    // The page's own lists, by their hashes: it also holds the tree, a query of its own.
    const listHashes = [storedHashOf('current', all), storedHashOf('current', kept)];
    // Nothing sends the page a message between its return and here, so the last batch it sent, by
    // when it was logged, is the return's.
    const returned = [newestLogged(firstPages(lines))!];
    assert.deepEqual(listHashes.map((h) => answer(returned[0]!, h)), ['patched', 'patched'],
      'the return\'s batch must bring each list forward from the moment the page held');
    const wholeReads = listHashes.map((h) => firstPages(lines).filter((l) => answer(l, h) === 'readWhole').length);
    assert.deepEqual(wholeReads, [1, 1], 'the page must read each list whole once, in the batch that added it');
    console.error('  ✓ limb 2 — the return\'s batch brought both lists forward, and nothing was read whole again');

    // ── LIMB 3: what it held by id comes back through the return's batch ─────────────────────────
    assert.deepEqual([held, empty].map((id) => answer(returned[0]!, id) !== undefined), [true, true],
      `the return's batch must name both ids the page holds: ${JSON.stringify(returned[0]!.data.subscriptions)}`);
    assert.equal(awayChats()[held]?.value?.title, 'held, changed', 'the page must show the change to the Chat it holds by id');
    await write({ [empty]: { op: 'create', typeName: 'Chat', nodeId: CHAT_NODE_ID, value: { title: 'made after the return' } } });
    await until(15_000, () => awayChats()[empty]?.value?.title === 'made after the return', 'the create of the empty id to reach the page');
    console.error('  ✓ limb 3 — the Chats held by id came back through the return\'s batch');
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
