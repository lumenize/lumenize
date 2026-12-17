/**
 * **A catch-up that fails is tried again, and after three failures in a row the Client stops** —
 * on a running Galaxy, with a real owner.
 *
 * Each limb opens a tab A of the owner's, the client a generated app builds, holding a list of the
 * app's `Chat` resources on one node. Its Client sets `subscribeTimeoutMs` to 5 s, an option any
 * app may set, so a catch-up whose answer is held past that times out in seconds, and
 * `random: () => 0`, so a retry goes at once. Tab B is a second client of the owner, which writes.
 *
 * **The cause.** A reads a Chat `d` once, on a node no list of A's queries. B changes `d`, and A
 * updates `d` naming the version it read. A Chat read once always gets a catch-up, so each such update
 * starts one. **The stall.** A's socket holds what it receives from each catch-up's answer on, for
 * 6 s, one stall after another, so each catch-up times out while A is connected.
 *
 *  1. **The stop.** Three catch-ups time out in a row, and the Client stops with an
 *     `OutOfSyncError`. The config's `onStopped` hears it, the refused write and a write queued
 *     meanwhile reject with it, the socket is closed, and no socket opens in the next 10 s. No query
 *     is read after a failure. *Reds if each try resets the count, if a failure reads the run's
 *     queries again, or if the stop leaves the socket open.*
 *  2. **The count carries across a reconnect.** Two failures, then a drop inside the grace period,
 *     then one more failure stops the Client. *Reds if a reconnect resets the count.*
 *  3. **A success resets the count.** Two failures, then a catch-up answered in time. A second
 *     stale update starts the next catch-up, and two failures leave the Client running; a third stops
 *     it. *Reds if a success leaves the count.*
 *  4. **The stop adds one toast.** While a catch-up holds A's writes, A's store writes two Chats in
 *     its list. The stop leaves one toast with a reload button, and each Chat's entry holds the
 *     `OutOfSyncError` as its `writeError`. A store write after the stop sets its own entry's
 *     `writeError` and adds no toast. *Reds if the stop adds no toast, or if each waiting write
 *     adds one of its own with another sentence.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy. The
 * baseline lane's `catch-up-failures.test.ts` counts a page the host refuses, which no host of ours
 * does on demand.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { StoreEntry, TransactionOutcome } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { socketFor, stallSocket, type SocketLog, type SocketStall } from '../lib/socket-stand-in';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** How long A waits for a catch-up's answer: the option its Client sets. */
const TIMEOUT_MS = 5_000;
/** How long each stall holds a catch-up's answer, past the timeout. */
const STALL_MS = 6_000;

/** The toast a Client's stop with an `OutOfSyncError` adds. */
const OUT_OF_SYNC_TOAST = { message: 'This page lost track of the latest changes. Reload it to go on.', color: 'error', reload: true };

/** One frame the Client sent. */
interface Sent { at: number; callId: string; kind: 'catchUp' | 'queryRead' | 'transaction' | 'other'; text: string }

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
    // A Chat in A's list, so A holds a query whose read a failure must not start again.
    await bWrite(create(crypto.randomUUID(), listNode, `in-list-${tag}`));

    /**
     * A fresh tab A, on a socket that records every frame and stalls the answer to each catch-up it
     * sends while `stalling` is above zero, one stall after another. The catch-up numbered `dropAt`
     * gets no stall: the connection is lost as it goes out, before any answer can arrive.
     */
    const tab = async () => {
      const log: SocketLog = { statuses: [], holdMs: 0 };
      const sent: Sent[] = [];
      const stalls: SocketStall[] = [];
      const stopped: Error[] = [];
      const plan: { stalling: number; dropAt?: number } = { stalling: Infinity };
      let socketsMade = 0;
      /** Each close the Client asked of a socket. */
      const closes: Array<{ code?: number; reason?: string }> = [];
      log.onSend = (text) => {
        const frame = parse(text);
        if (frame?.type !== GatewayMessageType.CALL) return;
        const chain = JSON.stringify(frame.chain);
        // A query's first page is a subscribe, and each later page a query. A catch-up's own
        // requests name a `query` too, so it is told apart first.
        const kind = chain.includes('"catchUp"') ? 'catchUp'
          : ['"subscribeCurrent"', '"subscribeLatest"', '"subscribeDeleted"', '"queryCurrent"', '"queryLatest"', '"queryDeleted"', '"querySnapshots"']
            .some((key) => chain.includes(key)) ? 'queryRead'
            : chain.includes('"transaction"') ? 'transaction' : 'other';
        const callId = frame.callId as string;
        sent.push({ at: Date.now(), callId, kind, text });
        if (kind !== 'catchUp') return;
        if (sent.filter((s) => s.kind === 'catchUp').length === plan.dropAt) {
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
      const catchUps = (from = 0) => sent.filter((s) => s.kind === 'catchUp' && s.at >= from);
      /** A Chat on `aside`, read once by A, then changed by B: an update of A's naming `read` is stale. */
      const staleChat = async () => {
        const d = crypto.randomUUID();
        const v0 = validFromOf(await bWrite(create(d, aside, `d-${tag}`)), d);
        const read = await A.client.resources.read('Chat', d);
        assert.equal(read?.meta.validFrom, v0, 'fixture guard: A reads d at the version B created');
        const vB = validFromOf(await bWrite({ [d]: update(v0, 'B') }), d);
        return { d, v0, vB };
      };
      /** Each stall let go on its timer, after holding the catch-up's answer at least the timeout. */
      const stallsHeld = async (n: number) => {
        await until(STALL_MS + 2_000, () => stalls.slice(0, n).every((s) => s.releasedBy !== undefined), 'each stall to let go');
        stalls.slice(0, n).forEach((s, i) => {
          assert.ok(s.held > 0, `stall ${i + 1} must hold the catch-up's answer: held ${s.held}`);
          assert.equal(s.releasedBy, 'timeout', `stall ${i + 1} must let go on its timer`);
          assert.ok((s.heldMs ?? 0) >= TIMEOUT_MS, `stall ${i + 1} must hold past the timeout: held ${s.heldMs} ms`);
        });
      };
      const chats = () => ((A.store.resources as Record<string, Record<string, StoreEntry<{ title: string }>> | undefined>).Chat ?? {});
      return { A, log, sent, stalls, stopped, plan, closes, list, chats, catchUps, staleChat, stallsHeld, socketsMade: () => socketsMade };
    };

    // ── LIMB 1: the stop ────────────────────────────────────────────────────────────────────
    // Mutation: reset the count on each try → the Client never stops.
    // Mutation: read the run's queries again on a failure, as the fallback did → a query read is sent.
    // Mutation: `stop` calls #stopWith alone → A's socket stays open.
    await limb('limb 1 — three catch-ups that time out in a row stop the Client', async () => {
      const t = await tab();
      const { d, v0 } = await t.staleChat();
      const from = Date.now();
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's update of d");
      await until(10_000, () => t.catchUps(from).length >= 1, 'A to send its first catch-up');
      // Made while the catch-up runs, so the tab holds it.
      const e = crypto.randomUUID();
      const queued = rejectionOf(t.A.client.resources.transaction(create(e, aside, `e-${tag}`) as never), "A's queued create of e");
      await until(4 * TIMEOUT_MS + 5_000, () => t.stopped.length > 0 || t.catchUps(from).length > 3, 'the Client to stop');
      const stoppedAt = Date.now();
      assert.ok(t.stopped.length > 0, `three failed catch-ups must stop the Client: A sent ${t.catchUps(from).length} and runs on`);
      assert.equal(t.stopped[0]!.name, 'OutOfSyncError', `onStopped must hear an OutOfSyncError: ${t.stopped[0]!.name}: ${t.stopped[0]!.message}`);
      assert.equal(t.catchUps(from).length, 3, `A must send three catch-ups before it stops: sent ${t.catchUps(from).length}`);
      assert.equal((await refused).name, 'OutOfSyncError', "the refused update must reject with the stop's Error");
      assert.equal((await queued).name, 'OutOfSyncError', "the queued create must reject with the stop's Error");
      assert.ok(!t.sent.some((s) => s.kind === 'transaction' && s.text.includes(e)), 'the queued create must never be sent');
      const queryReads = t.sent.filter((s) => s.kind === 'queryRead' && s.at >= from);
      assert.equal(queryReads.length, 0, `A must read no query after a failure: read ${queryReads.length}`);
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
    // Mutation: reset the count on a reconnect → A sends three catch-ups after the drop.
    await limb('limb 2 — the count carries across a reconnect', async () => {
      const t = await tab();
      const { d, v0 } = await t.staleChat();
      // Two failures, then the connection lost as the third catch-up goes out: a wait a disconnect
      // ends is no failure.
      t.plan.dropAt = 3;
      const from = Date.now();
      const statuses = t.log.statuses.length;
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's update of d");
      await until(2 * TIMEOUT_MS + 5_000, () => t.catchUps(from).length >= 3, "A's third catch-up");
      const dropped = t.catchUps(from)[2]!.at + 1;
      await until(5_000, () => t.log.statuses.length > statuses, 'A to connect again');
      assert.equal(t.log.statuses.at(-1), false, 'fixture guard: the reconnect must come inside the grace period, reported as no loss');
      await until(4 * TIMEOUT_MS, () => t.stopped.length > 0, 'the Client to stop');
      assert.equal(t.stopped[0]!.name, 'OutOfSyncError', `onStopped must hear an OutOfSyncError: ${t.stopped[0]!.name}`);
      const after = t.catchUps(dropped).length;
      assert.equal(after, 1, `one catch-up after the reconnect must stop the Client, the count carried: A sent ${after}`);
      assert.equal((await refused).name, 'OutOfSyncError', "the refused update must reject with the stop's Error");
      await t.stallsHeld(3);
    });

    // ── LIMB 3: a success resets the count ──────────────────────────────────────────────────
    // Mutation: leave the count after a success → the second update's first failure stops the Client.
    await limb('limb 3 — a catch-up that succeeds resets the count', async () => {
      const t = await tab();
      t.plan.stalling = 2;
      const { d, v0, vB } = await t.staleChat();
      const from = Date.now();
      const first = await rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's first update of d");
      assert.equal(first.name, 'TransactionRefusedError', `the first update must end as a conflict once a catch-up succeeds: ${first.name}: ${first.message}`);
      assert.equal(t.catchUps(from).length, 3, `fixture guard: two failures, then one answered: sent ${t.catchUps(from).length}`);
      await t.stallsHeld(2);
      t.plan.stalling = Infinity;
      await bWrite({ [d]: update(vB, 'B again') });
      const second = Date.now();
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A again') }), "A's second update of d");
      await until(10_000, () => t.catchUps(second).length >= 1, 'A to send a catch-up for its second update');
      await until(2 * TIMEOUT_MS + 5_000, () => t.catchUps(second).length >= 3 || t.stopped.length > 0, 'two more failures');
      assert.equal(t.stopped.length, 0, `two failures after a success must leave the Client running: it stopped with ${t.stopped[0]?.name}`);
      assert.equal(t.A.client.connectionState, 'connected');
      await until(TIMEOUT_MS + 5_000, () => t.stopped.length > 0, 'the third failure to stop the Client');
      assert.equal(t.stopped[0]!.name, 'OutOfSyncError');
      assert.equal(t.catchUps(second).length, 3, `A must send three catch-ups for its second update: sent ${t.catchUps(second).length}`);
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
      const from = Date.now();
      const refused = rejectionOf(t.A.client.resources.transaction({ [d]: update(v0, 'A') }), "A's update of d");
      await until(10_000, () => t.catchUps(from).length >= 1, 'A to send its first catch-up');
      // Store writes, as a `v-model` field makes them, held while the catch-up runs.
      t.chats()[c1]!.value!.title = `c1-edit-${tag}`;
      t.chats()[c2]!.value!.title = `c2-edit-${tag}`;
      await until(4 * TIMEOUT_MS + 5_000, () => t.stopped.length > 0, 'the Client to stop');
      assert.equal((await refused).name, 'OutOfSyncError', 'fixture guard: the stop is an OutOfSyncError');
      const toasts = () => (t.A.store.lmz.toasts as Array<{ message: string; color: string; reload?: boolean }>)
        .map(({ message, color, reload }) => ({ message, color, reload }));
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
  } finally {
    for (const close of closers.reverse()) {
      try { close(); } catch { /* already closed */ }
    }
  }
  if (failures.length > 0) throw new Error(`${failures.length} limb(s) failed:\n${failures.join('\n')}`);
}
