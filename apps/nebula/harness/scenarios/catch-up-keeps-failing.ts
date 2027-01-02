/**
 * **A batch that fails is sent again at once, and after three failures in a row the Client stops** —
 * on a running Galaxy, with a real owner.
 *
 * Each limb opens a tab A of the owner's, the client a generated app builds, holding a list of the
 * app's `Chat` resources on one node. Its Client sets `subscribeTimeoutMs` to 5 s, an option any
 * app may set, so a batch whose answer is held past that times out in seconds, and
 * `random: () => 0`, so a dropped socket reconnects at once. Tab B is a second client of the
 * owner, which writes.
 *
 * **The cause.** A reads a Chat `d` once, on a node no list of A's queries. B changes `d`, and A
 * updates `d` naming the version it read. A Chat read once is always read in a batch, so each such
 * update starts one. **The stall.** A's socket holds what it receives from each batch's answer on,
 * for 6 s, one stall after another, so each batch times out while A is connected. A batch here
 * has one page, so each `sync` frame is one batch.
 *
 *  1. **The stop.** Three batches time out in a row, and the Client stops with an
 *     `OutOfSyncError`. The config's `onStopped` hears it, the refused write and a write queued
 *     meanwhile reject with it, the socket is closed, and no socket opens in the next 10 s. No
 *     batch after a failure reads the list whole. *Reds if each try resets the count, if a failure
 *     reads the list again, or if the stop leaves the socket open.*
 *  2. **The count carries across a reconnect.** Two failures, then a drop inside the grace period,
 *     then one more failure stops the Client. A drop is no failure. The drop cut off a batch, so the
 *     store's `lmz.connection.batchesCutOff` reads 1 until the stop, which sets it back to 0.
 *     *Reds if a reconnect resets the count, or if the stop leaves the count of batches cut off.*
 *  3. **A success resets the count.** Two failures, then a batch answered in time. A second stale
 *     update starts the next batch, and two failures leave the Client running; a third stops it.
 *     *Reds if a success leaves the count.*
 *  4. **The stop adds one toast.** While a batch holds A's writes, A's store writes two Chats in
 *     its list. The stop leaves one toast with a reload button, and each Chat's entry holds the
 *     `OutOfSyncError` as its `writeError`. A store write after the stop sets its own entry's
 *     `writeError` and adds no toast. *Reds if the stop adds no toast, or if each waiting write
 *     adds one of its own with another sentence.*
 *  5. **A connection that keeps dropping is shown, and a step clears it.** A second list of A's
 *     holds three big Chats, each title three eighths of `SYNC_PAGE_BYTES`, so the batch that
 *     reads it takes two pages. A's socket drops as each of three such batches sends its second
 *     page. When the fourth goes out, the store's `lmz.connection.batchesCutOff` reads 3, one toast
 *     says the connection keeps dropping, and the Client has logged one `batch cut off again` line
 *     at `error`, for the third. The fourth lands, and the count reads 0 and the toast is gone.
 *     *Reds if a new connection sets the count back to zero, if no line is logged, or if a step
 *     leaves the count.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy. The
 * baseline lane's `batch-failures.test.ts` counts a page the host refuses, which no host of ours
 * does on demand.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { StoreEntry, TransactionOutcome } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { clearDebugSink, setDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { socketFor, stallSocket, type SocketLog, type SocketStall } from '../lib/socket-stand-in';
import { bigTitle } from '../lib/big-chats';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** How long A waits for a batch's answer: the option its Client sets. */
const TIMEOUT_MS = 5_000;
/** How long each stall holds a batch's answer, past the timeout. */
const STALL_MS = 6_000;

/** The toast a connection that keeps dropping adds. */
const CUT_OFF_TOAST = { message: 'Your connection keeps dropping. Recent changes are not saved yet.', color: 'warning', reload: false };

/** The toast a Client's stop with an `OutOfSyncError` adds. */
const OUT_OF_SYNC_TOAST = { message: 'This page lost track of the latest changes. Reload it to go on.', color: 'error', reload: true };

/** One frame the Client sent. */
interface Sent { at: number; callId: string; kind: 'sync' | 'transaction' | 'other'; text: string }

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What `p` rejects with; a resolve fails the limb. */
async function rejectionOf(p: Promise<unknown>, what: string): Promise<Error> {
  return p.then(
    (value) => { throw new Error(`${what} resolved, and should have rejected: ${JSON.stringify(value).slice(0, 300)}`); },
    (err: Error) => err,
  );
}

function parse(text: string): Record<string, unknown> | undefined {
  try {
    const frame = JSON.parse(text);
    return typeof frame === 'object' && frame !== null ? frame : undefined;
  } catch {
    return undefined;   // a heartbeat is not JSON
  }
}

const validFromOf = (outcome: TransactionOutcome, id: string): string =>
  (outcome.resources[id] as { validFrom: string }).validFrom;

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'cukf', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const owner = await connectDriver(stack, { scope: SCOPE, email: app.ownerEmail });
  const closers: Array<() => void> = [() => owner.client[Symbol.dispose]()];
  const failures: string[] = [];
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.error(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.error(`  ✗ ${name}: ${(err as Error).message}`);
    }
  };
  try {
    const tag = crypto.randomUUID().slice(0, 6);
    const [listNode, aside] = [crypto.randomUUID(), crypto.randomUUID()];
    await owner.client.orgTree.ensureNode(listNode, ROOT_NODE_ID, `cukf-list-${tag}`, 'List');
    await owner.client.orgTree.ensureNode(aside, ROOT_NODE_ID, `cukf-aside-${tag}`, 'Aside');

    const bWrite = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of B's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });
    const update = (ifUnchangedSince: string, title: string) => ({ op: 'update' as const, typeName: 'Chat', ifUnchangedSince, value: { title } });
    // A Chat in A's list, so A holds a query that a batch after a failure must not read whole.
    await bWrite(create(crypto.randomUUID(), listNode, `in-list-${tag}`));

    /**
     * A fresh tab A, on a socket that records every frame. Once `arm` is called it stalls the
     * answer to each batch it sends while `stalling` is above zero, one stall after another, and
     * the batch numbered `dropAt` from the arming gets no stall: the connection is lost as it goes
     * out, before any answer can arrive. A tab's own subscribes and reads are batches too, so the
     * plan is armed only once the limb's setup has read what it needs. While `dropAtCursor` is
     * above zero, the connection is lost as each batch's second page goes out, and `atNextBatch`
     * runs as the first page of the batch after the last such drop goes out.
     */
    const tab = async () => {
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      const sent: Sent[] = [];
      const stalls: SocketStall[] = [];
      const stopped: Error[] = [];
      const plan: { stalling: number; dropAt?: number; seen: number; dropAtCursor: number; atNextBatch?: () => void } =
        { stalling: 0, seen: 0, dropAtCursor: 0 };
      const arm = (stalling: number, dropAt?: number) => Object.assign(plan, { stalling, dropAt, seen: 0 });
      let socketsMade = 0;
      /** Each close the Client asked of a socket. */
      const closes: Array<{ code?: number; reason?: string }> = [];
      log.onSend = (text) => {
        const frame = parse(text);
        if (frame?.type !== GatewayMessageType.CALL) return;
        const chain = JSON.stringify(frame.chain);
        const kind = chain.includes('"sync"') ? 'sync' : chain.includes('"transaction"') ? 'transaction' : 'other';
        const callId = frame.callId as string;
        sent.push({ at: Date.now(), callId, kind, text });
        // A batch's later page carries the cursor the page before handed back; its first carries none.
        const laterPage = kind === 'sync' && text.includes('cursor');
        if (laterPage && plan.dropAtCursor > 0) {
          plan.dropAtCursor--;
          queueMicrotask(() => log.current!.drop());
          return;
        }
        if (kind === 'sync' && !laterPage && plan.dropAtCursor === 0 && plan.atNextBatch) {
          plan.atNextBatch();
          plan.atNextBatch = undefined;
        }
        if (kind !== 'sync' || (plan.stalling <= 0 && plan.dropAt === undefined)) return;
        if (++plan.seen === plan.dropAt) {
          // A microtask runs before any frame the socket receives, so no answer gets through. A
          // stall that never starts takes the place of one still holding, so it holds only what
          // the old socket received, and the new socket's frames pass.
          stallSocket(log, { direction: 'in', startOn: () => false });
          queueMicrotask(() => log.current!.drop());
          return;
        }
        if (plan.stalling <= 0) return;
        plan.stalling--;
        // Sent after the frame went out, so its answer cannot pass before the stall is armed. A
        // stall still holding an earlier answer lets it go on its own timer.
        stalls.push(stallSocket(log, {
          direction: 'in',
          startOn: (answer) => { const a = parse(answer); return a?.type === GatewayMessageType.RESPONSE && a.callId === callId; },
          releaseAfterMs: STALL_MS,
        }));
      };
      const Base = socketFor(log);
      class Counting extends Base {
        constructor(...args: ConstructorParameters<typeof WebSocket>) {
          super(...args);
          socketsMade++;
        }
        override close(code?: number, reason?: string): void {
          closes.push({ code, reason });
          super.close(code, reason);
        }
      }
      const ctx = owner.browser.context(scopeUrlOf(stack, SCOPE));
      const A = createNebulaClient({
        baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
        fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
        onShouldRefreshUI: () => {}, random: () => 0, subscribeTimeoutMs: TIMEOUT_MS, WebSocket: Counting,
        onStopped: (error) => { stopped.push(error); },
      });
      closers.push(() => A.client[Symbol.dispose]());
      await A.ready;
      const list = A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: listNode, filter: {} });
      closers.push(() => list[Symbol.dispose]());
      await list.ready;
      const batches = (from = 0) => sent.filter((s) => s.kind === 'sync' && s.at >= from);
      /** A Chat on `aside`, read once by A, then changed by B: an update of A's naming `read` is stale. */
      const staleChat = async () => {
        const d = crypto.randomUUID();
        const v0 = validFromOf(await bWrite(create(d, aside, `d-${tag}`)), d);
        const read = await A.client.resources.read('Chat', d);
        assert.equal(read?.meta.validFrom, v0, 'fixture guard: A reads d at the version B created');
        const vB = validFromOf(await bWrite({ [d]: update(v0, 'B') }), d);
        return { d, v0, vB };
      };
      /** Each stall let go on its timer, after holding the batch's answer at least the timeout. */
      const stallsHeld = async (n: number) => {
        await until(STALL_MS + 2_000, () => stalls.slice(0, n).every((s) => s.releasedBy !== undefined), 'each stall to let go');
        stalls.slice(0, n).forEach((s, i) => {
          assert.ok(s.held > 0, `stall ${i + 1} must hold the batch's answer: held ${s.held}`);
          assert.equal(s.releasedBy, 'timeout', `stall ${i + 1} must let go on its timer`);
          assert.ok((s.heldMs ?? 0) >= TIMEOUT_MS, `stall ${i + 1} must hold past the timeout: held ${s.heldMs} ms`);
        });
      };
      const chats = () => ((A.store.resources as Record<string, Record<string, StoreEntry<{ title: string }>> | undefined>).Chat ?? {});
      /** A's toasts, each with `reload` as a boolean. */
      const toasts = () => A.store.lmz.toasts.map(({ message, color, reload }) => ({ message, color, reload: reload ?? false }));
      return { A, log, sent, stalls, stopped, plan, arm, closes, list, chats, toasts, batches, staleChat, stallsHeld, socketsMade: () => socketsMade };
    };

    // ── LIMB 1: the stop ────────────────────────────────────────────────────────────────────
    // Mutation: reset the count on each try → the Client never stops.
    // Mutation: name every list whole in a batch sent after a failure → a batch reads the list.
    // Mutation: `stop` calls #stopWith alone → A's socket stays open.
    await limb('limb 1 — three batches that time out in a row stop the Client', async () => {
      const t = await tab();
      const { d, v0 } = await t.staleChat();
      t.arm(Infinity);
      const from = Date.now();
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's update of d");
      await until(10_000, () => t.batches(from).length >= 1, 'A to send its first batch');
      // Made while the batch runs, so the tab holds it.
      const e = crypto.randomUUID();
      const queued = rejectionOf(t.A.client.resources.transaction(create(e, aside, `e-${tag}`) as never), "A's queued create of e");
      await until(4 * TIMEOUT_MS + 5_000, () => t.stopped.length > 0 || t.batches(from).length > 3, 'the Client to stop');
      const stoppedAt = Date.now();
      assert.ok(t.stopped.length > 0, `three failed batches must stop the Client: A sent ${t.batches(from).length} and runs on`);
      assert.equal(t.stopped[0]!.name, 'OutOfSyncError', `onStopped must hear an OutOfSyncError: ${t.stopped[0]!.name}: ${t.stopped[0]!.message}`);
      assert.equal(t.batches(from).length, 3, `A must send three batches before it stops: sent ${t.batches(from).length}`);
      assert.equal((await refused).name, 'OutOfSyncError', "the refused update must reject with the stop's Error");
      assert.equal((await queued).name, 'OutOfSyncError', "the queued create must reject with the stop's Error");
      assert.ok(!t.sent.some((s) => s.kind === 'transaction' && s.text.includes(e)), 'the queued create must never be sent');
      // The batch that read the list first named it `whole`, and no batch after names anything so.
      assert.ok(t.sent.some((s) => s.kind === 'sync' && s.at < from && s.text.includes('"whole"')), "fixture guard: the list's first batch named it whole");
      const wholeReads = t.batches(from).filter((s) => s.text.includes('"whole"'));
      assert.equal(wholeReads.length, 0, `A must read no list whole after a failure: read ${wholeReads.length}`);
      // The Client's own close, which is what a stop owes. The host does not answer a close frame
      // today, so the real socket's close event never comes and is not waited for.
      assert.deepEqual(t.closes, [{ code: 1000, reason: 'OutOfSyncError' }], `the stop must close A's socket, naming its Error: ${JSON.stringify(t.closes)}`);
      const made = t.socketsMade();
      await sleep(10_000 - (Date.now() - stoppedAt));
      assert.equal(t.socketsMade(), made, 'no socket may open in the 10 s after the stop');
      assert.equal(t.A.client.connectionState, 'disconnected');
      await t.stallsHeld(3);
    });

    // ── LIMB 2: the count carries across a reconnect ────────────────────────────────────────
    // Mutation: reset the count on a reconnect → A sends three batches after the drop.
    // Mutation: leave the count of batches cut off at a stop → it still reads 1.
    await limb('limb 2 — the count carries across a reconnect', async () => {
      const t = await tab();
      const { d, v0 } = await t.staleChat();
      // Two failures, then the connection lost as the third batch goes out: a wait a disconnect
      // ends is no failure.
      t.arm(Infinity, 3);
      const from = Date.now();
      const connections = t.log.connectedAt.length;
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's update of d");
      await until(2 * TIMEOUT_MS + 5_000, () => t.batches(from).length >= 3, "A's third batch");
      const dropped = t.batches(from)[2]!.at + 1;
      // The 5 s bound is the grace period's: past it, a reap and a 4408 close would add a batch.
      await until(5_000, () => t.log.connectedAt.length > connections, 'A to connect again inside the grace period');
      const cutOff = t.A.store.lmz.connection.batchesCutOff;
      assert.equal(cutOff, 1, `fixture guard: the drop must cut off A's third batch: the count reads ${cutOff}`);
      await until(4 * TIMEOUT_MS, () => t.stopped.length > 0, 'the Client to stop');
      assert.equal(t.stopped[0]!.name, 'OutOfSyncError', `onStopped must hear an OutOfSyncError: ${t.stopped[0]!.name}`);
      const afterStop = t.A.store.lmz.connection.batchesCutOff;
      assert.equal(afterStop, 0, `the stop must set the count of batches cut off back to 0: it reads ${afterStop}`);
      const after = t.batches(dropped).length;
      assert.equal(after, 1, `one batch after the reconnect must stop the Client, the count carried: A sent ${after}`);
      assert.equal((await refused).name, 'OutOfSyncError', "the refused update must reject with the stop's Error");
      await t.stallsHeld(3);
    });

    // ── LIMB 3: a success resets the count ──────────────────────────────────────────────────
    // Mutation: leave the count after a success → the second update's first failure stops the Client.
    await limb('limb 3 — a batch that succeeds resets the count', async () => {
      const t = await tab();
      const { d, v0, vB } = await t.staleChat();
      t.arm(2);
      const from = Date.now();
      const first = await rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's first update of d");
      assert.equal(first.name, 'TransactionRefusedError', `the first update must end as a conflict once a batch succeeds: ${first.name}: ${first.message}`);
      assert.equal(t.batches(from).length, 3, `fixture guard: two failures, then one answered: sent ${t.batches(from).length}`);
      await t.stallsHeld(2);
      t.plan.stalling = Infinity;
      await bWrite({ [d]: update(vB, 'B again') });
      const second = Date.now();
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A again') }), "A's second update of d");
      await until(10_000, () => t.batches(second).length >= 1, 'A to send a batch for its second update');
      await until(2 * TIMEOUT_MS + 5_000, () => t.batches(second).length >= 3 || t.stopped.length > 0, 'two more failures');
      assert.equal(t.stopped.length, 0, `two failures after a success must leave the Client running: it stopped with ${t.stopped[0]?.name}`);
      assert.equal(t.A.client.connectionState, 'connected');
      await until(TIMEOUT_MS + 5_000, () => t.stopped.length > 0, 'the third failure to stop the Client');
      assert.equal(t.stopped[0]!.name, 'OutOfSyncError');
      assert.equal(t.batches(second).length, 3, `A must send three batches for its second update: sent ${t.batches(second).length}`);
      assert.equal((await refused).name, 'OutOfSyncError', "the second update must reject with the stop's Error");
      await t.stallsHeld(5);
    });

    // ── LIMB 4: the stop adds one toast ─────────────────────────────────────────────────────
    // Mutation: drop the stop's toast in writeStoppedWith → the toasts are empty.
    // Mutation: let a stop's Error through onWriteRefused → two more toasts, worded for a send.
    await limb('limb 4 — the stop adds one toast, and each waiting store write holds its Error', async () => {
      const [c1, c2, c3] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      await bWrite({ ...create(c1, listNode, `c1-${tag}`), ...create(c2, listNode, `c2-${tag}`), ...create(c3, listNode, `c3-${tag}`) });
      const t = await tab();
      await until(10_000, () => [c1, c2, c3].every((id) => t.chats()[id]?.value), "A's list to hold the three Chats");
      const { d, v0 } = await t.staleChat();
      t.arm(Infinity);
      const from = Date.now();
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's update of d");
      await until(10_000, () => t.batches(from).length >= 1, 'A to send its first batch');
      // Store writes, as a `v-model` field makes them, held while the batch runs.
      t.chats()[c1]!.value!.title = `c1-edit-${tag}`;
      t.chats()[c2]!.value!.title = `c2-edit-${tag}`;
      await until(4 * TIMEOUT_MS + 5_000, () => t.stopped.length > 0, 'the Client to stop');
      assert.equal((await refused).name, 'OutOfSyncError', 'fixture guard: the stop is an OutOfSyncError');
      const toasts = t.toasts;
      await until(2_000, () => [c1, c2].every((id) => t.chats()[id]?.writeError), "both Chats' writeError");
      assert.deepEqual(toasts(), [OUT_OF_SYNC_TOAST], `the stop must add one toast with a reload button: ${JSON.stringify(toasts())}`);
      for (const id of [c1, c2]) {
        assert.equal(t.chats()[id]!.writeError?.name, 'OutOfSyncError', `a waiting store write's entry must hold the stop's Error: ${t.chats()[id]!.writeError?.name}`);
      }
      assert.ok(!t.sent.some((s) => s.kind === 'transaction' && (s.text.includes(c1) || s.text.includes(c2))), 'fixture guard: the store writes waited, and were never sent');
      assert.equal(t.chats()[c3]!.writeError, undefined, 'fixture guard: c3 has no writeError before its write');
      t.chats()[c3]!.value!.title = `c3-edit-${tag}`;
      await until(2_000, () => t.chats()[c3]?.writeError !== undefined, "c3's writeError after the stop");
      assert.equal(t.chats()[c3]!.writeError!.name, 'OutOfSyncError', `a store write after the stop must hold the stop's Error: ${t.chats()[c3]!.writeError!.name}`);
      assert.deepEqual(toasts(), [OUT_OF_SYNC_TOAST], `a store write after the stop must add no toast: ${JSON.stringify(toasts())}`);
      await t.stallsHeld(3);
    });

    // ── LIMB 5: a connection that keeps dropping is shown, and a step clears it ──────────────
    // Mutation: set the count back to zero on each new connection → no toast appears.
    // Mutation: log nothing for a cut-off → the log holds no line.
    // Mutation: leave the count at a batch's step → it still reads 3.
    await limb('limb 5 — three batches in a row cut off by a drop are logged and shown, and a step clears them', async () => {
      const bigNode = crypto.randomUUID();
      await owner.client.orgTree.ensureNode(bigNode, ROOT_NODE_ID, `cukf-big-${tag}`, 'Big');
      const bigs = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      await bWrite(Object.assign({}, ...bigs.map((id, i) => create(id, bigNode, bigTitle(`big${i}-${tag}`)))));
      const t = await tab();
      const lines: DebugLogOutput[] = [];
      setDebugSink((e) => { if (e.namespace === 'lumenize.nebula-client') lines.push(e); });
      const toasts = t.toasts;
      try {
        let atFourth: { count: unknown; toasts: unknown } | undefined;
        t.plan.dropAtCursor = 3;
        t.plan.atNextBatch = () => {
          atFourth = { count: t.A.store.lmz.connection.batchesCutOff, toasts: toasts() };
        };
        const connections = t.log.connectedAt.length;
        const big = t.A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: bigNode, filter: {} });
        closers.push(() => big[Symbol.dispose]());
        await big.ready;
        assert.equal(t.plan.dropAtCursor, 0, `fixture guard: three batches must send a second page, and ${t.plan.dropAtCursor} did not`);
        assert.ok(t.log.connectedAt.length >= connections + 3, `fixture guard: A must connect again after each drop: ${t.log.connectedAt.length - connections}`);
        assert.ok(atFourth, 'fixture guard: the batch after the third drop must be recorded as it goes out');
        assert.deepEqual(atFourth.toasts, [CUT_OFF_TOAST], `three cut-offs in a row must add one toast: ${JSON.stringify(atFourth.toasts)}`);
        assert.equal(atFourth.count, 3, `the count must read 3 as the fourth batch goes out: ${atFourth.count}`);
        const cutOff = lines.filter((l) => l.message === 'batch cut off again');
        assert.equal(cutOff.length, 1, `the third cut-off, and only it, must be logged: ${cutOff.length} lines`);
        assert.equal(cutOff[0]!.level, 'error', `the line must be logged at error: ${cutOff[0]!.level}`);
        const data = cutOff[0]!.data as { host?: { instanceName?: string }; count?: number; pagesDiscarded?: number };
        assert.deepEqual([data.host?.instanceName, data.count, data.pagesDiscarded], [SCOPE, 3, 1],
          `the line must name the host, the count and the one page discarded: ${JSON.stringify(data)}`);
        assert.equal(t.A.store.lmz.connection.batchesCutOff, 0, `a batch's step must set the count back to zero: ${t.A.store.lmz.connection.batchesCutOff}`);
        assert.deepEqual(toasts(), [], `a batch's step must take the toast away: ${JSON.stringify(toasts())}`);
        assert.deepEqual([...(big.resourceIds ?? [])].sort(), [...bigs].sort(), 'fixture guard: the list holds the three big Chats');
      } finally {
        clearDebugSink();
      }
    });
  } finally {
    for (const close of closers.reverse()) {
      try { close(); } catch { /* already closed */ }
    }
  }
  if (failures.length > 0) throw new Error(`${failures.length} limb(s) failed:\n${failures.join('\n')}`);
}
