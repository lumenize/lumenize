/**
 * **A view's subscriptions reach its host as one batch, and a batch's answer is applied in one
 * step** — on a running Galaxy, with a real owner.
 *
 * Tab A is a page of the owner's, the client a generated app builds, with its store. Tab B is a
 * second client of the owner, which writes. Each limb reads the app's `Chat` resources on nodes of
 * its own. A batch is a `sync` frame A sends, and the host logs one `sync answered` line for each
 * page it answers, naming each subscription the page answered and how. A big Chat's title fills
 * three eighths of `SYNC_PAGE_BYTES`, so a batch that brings three takes two pages.
 *
 *  1. **A view opens in one batch.** In one task A opens two lists and subscribes to a Chat by id,
 *     and the host logs one first page for A before a barrier batch. *Reds if each subscribe is sent
 *     as its own batch.*
 *  2. **A batch for an added list names the held ones.** A list added later goes in a batch that
 *     also names both lists and the Chat A holds. *Reds if a batch names only what was added.*
 *  3. **A route change.** A's view reads a list through the store, closes, and opens again within
 *     the store's grace period, and no batch reads that list whole. After a close that outlasts the
 *     grace period, the return reads it whole. *Reds if the store lets go of a list at once.*
 *  4. **A batch waits for a running one.** A adds a list of three big Chats, and adds a small list
 *     as the second page's call goes out. The batch naming the small list goes out after the big
 *     list's step. *Reds if a new batch replaces the running one.*
 *  5. **One step.** When the second page's call of a two-page batch goes out, A's store holds none
 *     of the three big Chats the batch brings. *Reds if A applies each page as it lands.*
 *  6. **One refused subscription refuses only itself.** A view opens two lists and a third whose
 *     filter names a field `Chat` lacks. The two fill, and the third's `ready` rejects with the
 *     host's `QueryError`. *Reds if one refused subscription rejects the whole batch.*
 *  7. **A page answered after its socket dropped.** A holds the account's `_About`, at the
 *     Universe, through `client.at`. B's change to it starts a batch there, and A's socket drops as that
 *     batch's call goes out. B changes the `_About` again, and A reconnects inside the Gateway's grace
 *     period. The Gateway hands the first answer to the new socket, and A applies only the new
 *     connection's batch. A's next batch names that batch's end moment. The batch is at another mesh
 *     node because A's own host answers a call in the event it arrives in, before it hears the close,
 *     so that answer goes down the socket that dropped. The app's `.dev` Star installs no ontology
 *     until a build lands, so it cannot validate a write, and the limb uses the Universe. B writes
 *     from the account's page, since from the app's page the owner holds only passage into the
 *     Universe. B's last change writes back the value the limb started from, since a kept app's
 *     lease keeps its Universe.
 *     The Universe's answer and the close race to A's host, as they do in production. The host
 *     hands the answer to the new socket only when it heard the close first, and locally about half
 *     the tries go each way. So the limb drops the socket again until one answer reaches the new
 *     socket, asserts on every try that A applies only the new batch, and fails when no try of
 *     eight brings the answer to the new socket.
 *     *Reds if A applies an answer for a batch it no longer runs, or if the Gateway hands no answer
 *     to the new socket.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy.
 */
import assert from 'node:assert/strict';
import { effectScope } from '@vue/reactivity';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import type { QueryDescriptor } from '@lumenize/resources';
import { ABOUT_ID, ROOT_NODE_ID, storedHashOf, SYNC_PAGE_BYTES } from '@lumenize/resources/client';
import type { Snapshot } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { debugLines, loggedAfter, newestLogged, settleForAbsence, syncAnswers, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { momentsIn, pageMomentOf, socketFor, type SocketLog } from '../lib/socket-stand-in';
import { scenarioApp } from '../lib/kept-apps';
import { within } from '../lib/within';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Resources.sync' };

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** The store's grace period before it lets go of a list nothing reads, the factory's default. */
const GRACE_MS = 2_000;
const BIG = Math.floor((SYNC_PAGE_BYTES * 3) / 8);
assert.ok(2 * BIG < SYNC_PAGE_BYTES && 3 * BIG > SYNC_PAGE_BYTES, 'fixture guard: two big Chats must fit a page, and three must not');
assert.ok(BIG < 1_900_000, 'fixture guard: a big Chat must stay under a Durable Object\'s 2 MB row');

/** One frame the Client sent: a call, with what it calls, and what the limb noted as it went. */
interface Sent { at: number; callId: string; kind: 'sync' | 'other'; text: string; note?: string }
/** One frame the Client received, when it reached the Client. */
interface Received { at: number; type?: string; callId?: string; text: string }
type StoreEntry = { value?: { title?: string }; meta?: { validFrom: string } };

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

function parse(text: string): Record<string, unknown> | undefined {
  try {
    const frame = JSON.parse(text);
    return typeof frame === 'object' && frame !== null ? frame : undefined;
  } catch {
    return undefined;   // a heartbeat is not JSON
  }
}

const listOf = (nodeId: string, filter: Record<string, unknown> = {}): QueryDescriptor => ({ typeName: 'Chat', nodeId, filter });
const hashOf = (query: QueryDescriptor): string => storedHashOf('current', query);
const validFromOf = (outcome: TransactionOutcome, id: string): string =>
  (outcome.resources[id] as { validFrom: string }).validFrom;

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'view', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const owner = await connectDriver(stack, { scope: SCOPE, email: app.ownerEmail });
  const closers: Array<() => void> = [() => owner.client[Symbol.dispose]()];
  const failures: string[] = [];
  /** A limb's hook, told of each batch frame A sends as it goes out. */
  let onSync: ((frame: Sent) => void) | undefined;
  /** What a limb records about the tab as each frame goes out. */
  let noteOnSend: (() => string) | undefined;
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.error(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.error(`  ✗ ${name}: ${(err as Error).message}`);
    } finally {
      onSync = undefined;
      noteOnSend = undefined;
    }
  };
  try {
    const tag = crypto.randomUUID().slice(0, 6);
    const node = async (label: string) => {
      const id = crypto.randomUUID();
      await owner.client.orgTree.ensureNode(id, ROOT_NODE_ID, `view-${label}-${tag}`, label);
      return id;
    };
    const bWrite = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of B's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });
    /** Three big Chats B writes at `nodeId`, in one transaction. */
    const threeBig = async (nodeId: string) => {
      const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      await bWrite(Object.assign({}, ...ids.map((id, i) => create(id, nodeId, `big${i}-${tag}:${'x'.repeat(BIG)}`))));
      return ids;
    };

    // ── Tab A, on a socket that records every frame and can drop ─────────────────────────────
    const log: SocketLog = { connectedAt: [], holdMs: 0 };
    const sent: Sent[] = [];
    const received: Received[] = [];
    log.onSend = (text) => {
      const frame = parse(text);
      if (frame?.type !== GatewayMessageType.CALL) return;
      const kind = JSON.stringify(frame.chain).includes('"sync"') ? 'sync' : 'other';
      const one: Sent = { at: Date.now(), callId: frame.callId as string, kind, text, note: noteOnSend?.() };
      sent.push(one);
      if (kind === 'sync') onSync?.(one);
    };
    log.onReceive = (text) => {
      const frame = parse(text);
      received.push({ at: Date.now(), type: frame?.type as string | undefined, callId: frame?.callId as string | undefined, text });
    };
    const ctx = owner.browser.context(scopeUrlOf(stack, SCOPE));
    const A = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {}, unsubscribeGraceMs: GRACE_MS, WebSocket: socketFor(log),
    });
    closers.push(() => A.client[Symbol.dispose]());
    await A.ready;
    const aId = A.client.lmz.instanceName!;
    const chats = () => ((A.store.resources as Record<string, Record<string, StoreEntry> | undefined>).Chat ?? {});
    /** A's first pages, as the host logged them: one for each batch. */
    const firstPages = (lines: DebugLine[]) => syncAnswers(lines, aId, { firstOnly: true });
    const answersIn = (l: DebugLine) => (l.data.subscriptions as Record<string, string> | undefined) ?? {};
    /** A's newest first page, by when it was logged. */
    const newest = (lines: DebugLine[]) => newestLogged(firstPages(lines));
    // Every version of a resource A applies by id, recorded as it is applied. One held at another
    // mesh node is recorded under that node's instance name too, `acme/<id>`.
    const applied = new Map<string, Snapshot[]>();
    const apply = A.client.applyResourceUpdate.bind(A.client);
    A.client.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (result && typeof result === 'object' && 'meta' in result) {
        const key = from ? `${from.instanceName}/${resourceId}` : resourceId;
        applied.set(key, [...(applied.get(key) ?? []), result as Snapshot]);
      }
      apply(resourceType, resourceId, result, from);
    };

    // ── LIMB 1: a view opens in one batch ────────────────────────────────────────────────────
    // ── LIMB 2: a batch for an added list names the held ones ────────────────────────────────
    const [n1, n2, n3, nById] = [await node('one'), await node('two'), await node('three'), await node('byid')];
    const held = crypto.randomUUID();
    await bWrite({ ...create(crypto.randomUUID(), n1, `in one-${tag}`), ...create(crypto.randomUUID(), n2, `in two-${tag}`), ...create(held, nById, `held-${tag}`) });
    const [h1, h2, h3] = [hashOf(listOf(n1)), hashOf(listOf(n2)), hashOf(listOf(n3))];
    // Mutation: send each subscribe as its own batch → three first pages before the barrier.
    await limb('limb 1 — a view that opens two lists and a Chat by id sends one batch', async () => {
      const prior = newest(debugLines(stack.logs()));
      const one = A.client.resources.subscribeCurrent(listOf(n1));
      const two = A.client.resources.subscribeCurrent(listOf(n2));
      const byId = A.client.resources.subscribe('Chat', held);
      closers.push(() => one[Symbol.dispose](), () => two[Symbol.dispose](), () => byId[Symbol.dispose]());
      await Promise.all([one.ready, two.ready, byId.snapshot]);
      // The barrier: a write into the first list starts one more batch, logged after the view's.
      const barrierId = crypto.randomUUID();
      await bWrite(create(barrierId, n1, `barrier-${tag}`));
      const since = (lines: DebugLine[]) => firstPages(lines).filter((l) => !prior || loggedAfter(l, prior));
      // The barrier's batch reads nothing whole; each batch the view sent reads something whole.
      const isBarrier = (l: DebugLine) => [h1, h2, held].every((k) => answersIn(l)[k] === 'patched');
      await waitForDebugLines(stack, (all) => since(all).some(isBarrier), 'the barrier\'s batch');
      await settleForAbsence();
      const view = since(debugLines(stack.logs())).filter((l) => Object.values(answersIn(l)).includes('readWhole'));
      assert.equal(view.length, 1, `the view must open in one batch, and the host logged ${view.length} first pages that read for it`);
      assert.deepEqual([h1, h2, held].map((k) => answersIn(view[0]!)[k]), ['readWhole', 'readWhole', 'readWhole'],
        'the view\'s one batch must read both lists and the Chat by id whole');
    });
    // Mutation: name only what was added → the added list's batch names neither held list.
    await limb('limb 2 — a batch for an added list names the held ones', async () => {
      const prior = newest(debugLines(stack.logs()));
      const three = A.client.resources.subscribeCurrent(listOf(n3));
      closers.push(() => three[Symbol.dispose]());
      await within(three.ready, 'the view\'s lists to be ready', 15_000);
      const lines = await waitForDebugLines(stack, (all) => firstPages(all).some((l) => (!prior || loggedAfter(l, prior)) && answersIn(l)[h3] !== undefined),
        'the added list\'s batch');
      const added = firstPages(lines).find((l) => (!prior || loggedAfter(l, prior)) && answersIn(l)[h3] !== undefined)!;
      assert.deepEqual([h1, h2, held, h3].map((k) => answersIn(added)[k]), ['patched', 'patched', 'patched', 'readWhole'],
        'the added list\'s batch must name the lists and the Chat A holds, reading only the added list whole');
    });

    // ── LIMB 3: a route change ───────────────────────────────────────────────────────────────
    // Mutation: the store lets go of a list at once → the return within the grace period reads it whole.
    await limb('limb 3 — a view closed and opened within the grace period reads nothing whole, and one after it does', async () => {
      const deals = await node('deals');
      const query = listOf(deals);
      const hash = hashOf(query);
      await bWrite(create(crypto.randomUUID(), deals, `deal-${tag}`));
      const open = () => {
        const scope = effectScope();
        let view: { ids?: readonly string[] } | undefined;
        scope.run(() => { view = A.store.queryCurrent(query); void view.ids; });
        closers.push(() => scope.stop());
        return { scope, view: view! };
      };
      const first = open();
      await until(10_000, () => (first.view.ids ?? []).length === 1, 'the view to show its list');
      const answersFor = (lines: DebugLine[]) => firstPages(lines).map((l) => answersIn(l)[hash]).filter((a) => a !== undefined);
      await waitForDebugLines(stack, (all) => answersFor(all).includes('readWhole'), 'the view\'s first read of its list');
      const wholeBefore = answersFor(debugLines(stack.logs())).filter((a) => a === 'readWhole').length;
      // Within the grace period: the view closes, and the next route opens it again.
      first.scope.stop();
      await new Promise((r) => setTimeout(r, GRACE_MS / 4));
      const back = open();
      assert.equal((back.view.ids ?? []).length, 1, 'the return within the grace period must show the list at once');
      // A write into the list starts a batch, which names the list as held.
      const prior = newest(debugLines(stack.logs()));
      await bWrite(create(crypto.randomUUID(), deals, `deal 2-${tag}`));
      await until(10_000, () => (back.view.ids ?? []).length === 2, 'the view to show the second deal');
      await waitForDebugLines(stack, (all) => firstPages(all).some((l) => (!prior || loggedAfter(l, prior)) && answersIn(l)[hash] !== undefined),
        'the batch the second deal started');
      await settleForAbsence();
      assert.equal(answersFor(debugLines(stack.logs())).filter((a) => a === 'readWhole').length, wholeBefore,
        'no batch may read the list whole when the view opens again within the grace period');
      // Past the grace period: the list leaves, and the return reads it whole.
      back.scope.stop();
      await new Promise((r) => setTimeout(r, GRACE_MS + 1_000));
      const later = open();
      await until(10_000, () => (later.view.ids ?? []).length === 2, 'the view to show its list after the wait');
      await waitForDebugLines(stack, (all) => answersFor(all).filter((a) => a === 'readWhole').length > wholeBefore,
        'the return after the grace period to read the list whole');
    });

    // ── LIMB 4: a batch waits for a running one ──────────────────────────────────────────────
    // Mutation: a new batch replaces the running one → the small list's batch goes out before the big list's step.
    await limb('limb 4 — a list added during a batch\'s pages goes in the next batch, after the step', async () => {
      const [bigNode, smallNode] = [await node('big'), await node('small')];
      const bigs = await threeBig(bigNode);
      await bWrite(create(crypto.randomUUID(), smallNode, `small-${tag}`));
      const big = A.client.resources.subscribeCurrent(listOf(bigNode));
      closers.push(() => big[Symbol.dispose]());
      const stepped = () => bigs.every((id) => (big.resourceIds ?? []).includes(id));
      noteOnSend = () => (stepped() ? 'after the step' : 'before the step');
      let small: ReturnType<typeof A.client.resources.subscribeCurrent> | undefined;
      onSync = (frame) => {
        if (!frame.text.includes('cursor')) return;
        onSync = undefined;
        small = A.client.resources.subscribeCurrent(listOf(smallNode));
        closers.push(() => small![Symbol.dispose]());
      };
      await within(big.ready, 'the big list to be ready', 15_000);
      await until(30_000, () => small !== undefined, 'fixture guard: the big list\'s batch to take a second page');
      await small!.ready;
      assert.equal((small!.resourceIds ?? []).length, 1, 'the small list must show its Chat');
      const naming = sent.filter((s) => s.kind === 'sync' && s.text.includes(smallNode));
      assert.ok(naming.length > 0, 'a batch must name the small list');
      assert.equal(naming[0]!.note, 'after the step', 'the small list\'s batch must go out after the big list\'s step');
    });

    // ── LIMB 5: one step ─────────────────────────────────────────────────────────────────────
    // Mutation: apply each page as it lands → A's store holds two big Chats as the second page's call goes out.
    await limb('limb 5 — A\'s store shows nothing of a two-page batch until its last page lands', async () => {
      const bigNode = await node('step');
      const bigs = await threeBig(bigNode);
      let heldAtSecond: number | undefined;
      onSync = (frame) => {
        if (!frame.text.includes('cursor')) return;
        onSync = undefined;
        heldAtSecond = bigs.filter((id) => chats()[id] !== undefined).length;
      };
      const list = A.client.resources.subscribeCurrent(listOf(bigNode));
      closers.push(() => list[Symbol.dispose]());
      await within(list.ready, 'the two-page list to be ready', 15_000);
      assert.ok(heldAtSecond !== undefined, 'fixture guard: the batch must take a second page');
      assert.equal(heldAtSecond, 0, 'A\'s store must hold none of the big Chats until the last page lands');
      assert.equal(bigs.filter((id) => chats()[id] !== undefined).length, 3, 'A\'s store must hold all three once the batch is applied');
    });

    // ── LIMB 6: one refused subscription refuses only itself ─────────────────────────────────
    // Mutation: one refused subscription rejects the whole batch → the two good lists' `ready` reject.
    await limb('limb 6 — one refused subscription refuses only itself', async () => {
      const [good1, good2, badNode] = [await node('good1'), await node('good2'), await node('bad')];
      await bWrite({ ...create(crypto.randomUUID(), good1, `good one-${tag}`), ...create(crypto.randomUUID(), good2, `good two-${tag}`) });
      const one = A.client.resources.subscribeCurrent(listOf(good1));
      const two = A.client.resources.subscribeCurrent(listOf(good2));
      const bad = A.client.resources.subscribeCurrent(listOf(badNode, { 'value.nope': 'x' }));
      closers.push(() => one[Symbol.dispose](), () => two[Symbol.dispose](), () => bad[Symbol.dispose]());
      const outcomes = await within(Promise.allSettled([one.ready, two.ready, bad.ready]), 'the three lists to settle', 15_000);
      assert.deepEqual(outcomes.map((o) => o.status), ['fulfilled', 'fulfilled', 'rejected'], 'only the list the host refuses may reject');
      const err = (outcomes[2] as PromiseRejectedResult).reason as Error;
      assert.equal(err.name, 'QueryError', `the refusal must be the host's QueryError, and is ${err.name}: ${err.message}`);
      assert.match(err.message, /nope/, 'the refusal must name the field');
      assert.deepEqual([one.resourceIds?.length, two.resourceIds?.length], [1, 1], 'both good lists must show their Chat');
    });

    // ── LIMB 7: a page answered after its socket dropped ─────────────────────────────────────
    // Mutation: A applies an answer for a batch it no longer runs → A applies the first change too.
    await limb('limb 7 — a page answered after its socket dropped is handed to the new socket, and A applies only its new batch', async () => {
      // A's own host answers in the event the call arrives in, so the batch is at the Universe.
      const universe = { bindingName: 'UNIVERSE', instanceName: SCOPE.split('.')[0] };
      const atUniverse = (frame: Sent) => parse(frame.text)?.instance === universe.instanceName;
      const key = `${universe.instanceName}/${ABOUT_ID}`;
      // B on the account's page, where the owner holds dominion over the Universe.
      const account = await connectDriver(stack, { scope: universe.instanceName, email: app.ownerEmail });
      closers.push(() => account.dispose());
      const bUpdate = async (ifUnchangedSince: string, value: unknown): Promise<string> => {
        const outcome = await account.client.resources.transaction({
          [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince, value },
        } as never);
        assert.equal(outcome.kind, 'committed', `B's update of the _About did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
        return validFromOf(outcome, ABOUT_ID);
      };
      const current = await account.client.resources.read('_About', ABOUT_ID);
      assert.ok(current, 'fixture guard: the Universe must hold its _About');
      const v0 = current.meta.validFrom;
      const handle = A.client.at(universe).resources.subscribe('_About', ABOUT_ID);
      closers.push(() => handle[Symbol.dispose]());
      await handle.snapshot;
      await until(10_000, () => applied.get(key)?.at(-1)?.meta.validFrom === v0, 'A to hold the _About');
      // The answer reaches the new socket only when A's host heard the close before the answer,
      // which the network decides, so the limb tries again until one does.
      const TRIES = 8;
      let held = v0;
      let freshMoment: string | undefined;
      for (let attempt = 1; freshMoment === undefined; attempt++) {
        let cut: Sent | undefined;
        onSync = (frame) => {
          if (!atUniverse(frame)) return;
          onSync = undefined;
          cut = frame;
          // The next socket opens late, inside the Gateway's grace period.
          log.holdMs = 2_000;
          queueMicrotask(() => log.current!.drop());
        };
        const appliedBefore = applied.get(key)!.length;
        const v1 = await bUpdate(held, { name: `x${attempt}a-${tag}` });
        await until(10_000, () => cut !== undefined, 'the batch B\'s change started');
        const dropped = Date.now();
        // Time for the Universe to answer the cut batch before B's second change.
        await new Promise((r) => setTimeout(r, 500));
        const v2 = await bUpdate(v1, { name: `x${attempt}b-${tag}` });
        await until(15_000, () => applied.get(key)?.at(-1)?.meta.validFrom === v2, 'A to apply the second change');
        held = v2;
        assert.deepEqual(applied.get(key)!.slice(appliedBefore).map((s) => s.meta.validFrom), [v2],
          'A must apply only the new connection\'s batch, which brings the second change');
        const late = received.find((r) => r.type === GatewayMessageType.RESPONSE && r.callId === cut!.callId);
        if (!late) {
          assert.ok(attempt < TRIES, `the Gateway must hand a cut batch's answer to the new socket, and none of ${TRIES} tries did`);
          continue;
        }
        console.error(`    limb 7: try ${attempt} brought the cut batch's answer to the new socket`);
        assert.ok(late.at > dropped + 1_000, 'the cut batch\'s answer must arrive on the new socket');
        const lateMoment = pageMomentOf(late.text);
        assert.ok(lateMoment !== undefined && lateMoment >= v1 && lateMoment < v2,
          `fixture guard: the cut batch's answer must end between B's two changes: ${lateMoment}`);
        const fresh = sent.find((s) => s.kind === 'sync' && atUniverse(s) && s.at > dropped + 1_000);
        const freshAnswer = fresh && received.find((r) => r.type === GatewayMessageType.RESPONSE && r.callId === fresh.callId);
        freshMoment = freshAnswer && pageMomentOf(freshAnswer.text);
        assert.ok(freshMoment !== undefined && freshMoment >= v2, `fixture guard: the new connection's batch must end at or after the second change: ${freshMoment}`);
      }
      // A's next batch at the Universe names the moment A holds there. B's change writes back the
      // value the limb started from.
      const from = Date.now();
      await bUpdate(held, current.value);
      await until(10_000, () => sent.some((s) => s.kind === 'sync' && atUniverse(s) && s.at >= from), 'A\'s next batch at the Universe');
      const next = sent.find((s) => s.kind === 'sync' && atUniverse(s) && s.at >= from)!;
      assert.deepEqual(momentsIn(next.text), [freshMoment], 'A\'s next batch must name the new connection\'s batch\'s end moment');
    });
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
  assert.equal(failures.length, 0, `${failures.length} limb(s) failed:\n${failures.join('\n')}`);
}
