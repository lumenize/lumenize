/**
 * **A subscribe by id joins in a step, as a first read does** — on a running Galaxy, with a real
 * owner.
 *
 * Tab A is a page of the owner's, the client a generated app builds, with `random: () => 1`, so a
 * cause every tab shares makes it wait the whole 2 s before it catches up. A holds a list of the
 * app's `Chat` resources on one node. Tab B is a second client of the owner, which writes. The app
 * is this scenario's own, so only its writes move the host's latest moment. "With the random wait"
 * means B's transaction also writes a Chat into A's list past 256 KiB, so the message for it carries
 * moments alone and A puts off every message for 2 s.
 *
 *  1. **The join waits for the step queued before it.** While A waits, it subscribes by id to a
 *     Chat on a node no list of A's queries, and the answer arrives. A shows nothing of that Chat
 *     until the catch-up's step, and when it first shows, A's list already shows B's transaction.
 *     *Reds if the answer is applied when it arrives.*
 *  2. **The join keeps the later version, and the tab's moment never goes back.** While A waits, it
 *     subscribes by id to a Chat its list holds, and the answer names the host's latest moment.
 *     B then changes that Chat, and writes another on a node no query of A's holds. After the
 *     catch-up A's copy is B's, and A applies no older version of it. A's put naming the version
 *     its subscribe answered with sends no catch-up. *Reds if the join sets the tab's moment to
 *     its own, if it replaces a later version, or if the host answers with the Chat's `validFrom`.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome, TransactionResourceResolution } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import type { Snapshot } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, scopeUrlOf } from '../lib/harness';
import { socketFor, type SocketLog } from '../lib/socket-stand-in';
import { testSlug } from '../lib/test-scopes';

export const needsContainer = false;

const SCOPE = `${testSlug('moment')}.app`;
/** A title past the 256 KiB a message carries whole, so the message for it carries moments alone. */
const BIG_TITLE = `big ${'x'.repeat(300_000)}`;
/** How long a tab with `random: () => 1` waits after a message with moments alone. */
const SPREAD_MS = 2_000;

/** One frame the Client sent: a call, with what it calls. */
interface Sent { at: number; callId: string; kind: 'catchUp' | 'subscribe' | 'transaction' | 'other'; text: string }
/** One frame the Client received, when it reached the Client. */
interface Received { at: number; type?: string; callId?: string; text: string }
/** One version of a Chat A applied by id, with what A's list held and which step was running as it was applied. */
interface Applied { at: number; snapshot: Snapshot; listIds: string[]; step: string }
/** What a handler saw when it ran. */
interface HandlerSaw { server: Snapshot }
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

const validFromOf = (outcome: TransactionOutcome, id: string): string =>
  (outcome.resources[id] as { validFrom: string }).validFrom;

export async function run(stack: DevStack): Promise<void> {
  const owner = await connectDriver(stack, { scope: SCOPE });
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
    // ── The nodes: A's list, and one no list of A's queries ──────────────────────────────────
    const tag = crypto.randomUUID().slice(0, 6);
    const [listNode, aside] = [crypto.randomUUID(), crypto.randomUUID()];
    await owner.client.orgTree.ensureNode(listNode, ROOT_NODE_ID, `tom-list-${tag}`, 'List');
    await owner.client.orgTree.ensureNode(aside, ROOT_NODE_ID, `tom-aside-${tag}`, 'Aside');

    // ── Tab A, on a socket that records every frame ──────────────────────────────────────────
    const log: SocketLog = { statuses: [], holdMs: 0 };
    const sent: Sent[] = [];
    const received: Received[] = [];
    log.onSend = (text) => {
      const frame = parse(text);
      if (frame?.type !== GatewayMessageType.CALL) return;
      const chain = JSON.stringify(frame.chain);
      const kind = chain.includes('"catchUp"') ? 'catchUp' : chain.includes('"subscribe"') ? 'subscribe'
        : chain.includes('"transaction"') ? 'transaction' : 'other';
      sent.push({ at: Date.now(), callId: frame.callId as string, kind, text });
    };
    log.onReceive = (text) => {
      const frame = parse(text);
      received.push({ at: Date.now(), type: frame?.type as string | undefined, callId: frame?.callId as string | undefined, text });
    };
    const ctx = owner.browser.context(scopeUrlOf(stack, SCOPE));
    const A = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {}, random: () => 1, WebSocket: socketFor(log),
    });
    closers.push(() => A.client[Symbol.dispose]());
    await A.ready;
    const chats = () => ((A.store.resources as Record<string, Record<string, StoreEntry> | undefined>).Chat ?? {});
    const list = A.client.resources.subscribeQuery({ typeName: 'Chat', nodeId: listNode, filter: {} });
    closers.push(() => list[Symbol.dispose]());
    await list.ready;
    // Every version of a Chat A applies by id, recorded as it is applied, with A's list as it stood
    // and the step a limb marked as running then.
    const applied = new Map<string, Applied[]>();
    let step = '';
    const apply = A.client.applyResourceUpdate.bind(A.client);
    A.client.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (result && typeof result === 'object' && 'meta' in result) {
        applied.set(resourceId, [...(applied.get(resourceId) ?? []), { at: Date.now(), snapshot: result as Snapshot, listIds: [...list.resourceIds], step }]);
      }
      apply(resourceType, resourceId, result, from);
    };

    // ── What each limb uses ──────────────────────────────────────────────────────────────────
    const bWrite = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of B's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });
    const put = (ifUnchangedSince: string, title: string) => ({ op: 'put' as const, typeName: 'Chat', ifUnchangedSince, value: { title } });
    /** B's write of a Chat into A's list past 256 KiB, which sets A's random wait going. Answers its moment. */
    const bigInList = async () => {
      const id = crypto.randomUUID();
      return { id, moment: validFromOf(await bWrite(create(id, listNode, BIG_TITLE)), id) };
    };
    /** Whether A has received a message from its host since `from`. */
    const messageSince = (from: number) => received.some((r) => r.at >= from && r.text.includes('handlePush'));
    const catchUpsBetween = (from: number, to = Infinity) => sent.filter((s) => s.kind === 'catchUp' && s.at >= from && s.at <= to);
    /** The answer to the last subscribe A sent naming `id` since `from`, once it has arrived. */
    const answerToSubscribe = (id: string, from: number) => {
      const call = sent.filter((s) => s.kind === 'subscribe' && s.at >= from && s.text.includes(id)).at(-1);
      return call && received.find((r) => r.type === GatewayMessageType.RESPONSE && r.callId === call.callId);
    };

    // ── LIMB 1: the join waits for the step queued before it ─────────────────────────────────
    // Mutation: apply the subscribe's answer when it arrives → A shows x during its wait.
    // Mutation: join the answer in the step after the catch-up's → x is applied once that step is over.
    await limb('limb 1 — a subscribe answered during a wait joins in the catch-up\'s step', async () => {
      const x = crypto.randomUUID();
      const vx = validFromOf(await bWrite(create(x, aside, `x-${tag}`)), x);
      const from = Date.now();
      const { id: bigId } = await bigInList();
      // The step that first shows B's transaction in A's list runs synchronously, so it is over at
      // the first microtask after its listener.
      list.onChange(() => {
        if (step !== '' || !list.resourceIds.includes(bigId)) return;
        step = 'catch-up';
        queueMicrotask(() => { step = 'after the catch-up'; });
      });
      await until(SPREAD_MS, () => messageSince(from), "the message for B's transaction");
      const byId = A.client.resources.subscribe('Chat', x);
      closers.push(() => byId[Symbol.dispose]());
      await until(SPREAD_MS, () => answerToSubscribe(x, from) !== undefined, "the answer to A's subscribe of x");
      const answer = answerToSubscribe(x, from)!;
      // Polled, so the Client has handled the answer's frame by now.
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(chats()[x]?.meta, undefined, 'A must show no version of x while it waits');
      assert.equal((await byId.snapshot)?.meta.validFrom, vx, "A's subscribe of x must resolve with the version B created");
      const catchUp = catchUpsBetween(from)[0];
      assert.ok(catchUp, 'A must send a catch-up after the message for B\'s transaction');
      assert.ok(answer.at < catchUp.at, 'fixture guard: the answer must arrive during A\'s wait');
      const first = applied.get(x)?.[0];
      assert.ok(first, 'A must apply x');
      assert.ok(first.at >= catchUp.at, `A must apply x only after it sends its catch-up: ${catchUp.at - first.at} ms before`);
      assert.ok(first.listIds.includes(bigId), "when x first shows, A's list must show B's transaction");
      assert.equal(first.step, 'catch-up', "x must be applied in the step that brings A's list to B's transaction");
    });

    // ── LIMB 2: the join keeps the later version, and the tab's moment never goes back ────────
    // Mutation: let the join set the tab's moment to its own → A's put sends a catch-up.
    // Mutation: let the join replace a later version → A's y goes back to the version it subscribed at.
    // Mutation: answer the subscribe with the resource's `validFrom` → the answer does not name B's moment.
    await limb('limb 2 — the join keeps the later version, and the tab\'s moment never goes back', async () => {
      const y = crypto.randomUUID();
      const vy = validFromOf(await bWrite(create(y, listNode, `y-${tag}`)), y);
      await until(10_000, () => list.resourceIds.includes(y), "A's list to hold y");
      const from = Date.now();
      const { moment: mB } = await bigInList();
      await until(SPREAD_MS, () => messageSince(from), "the message for B's transaction");
      const byId = A.client.resources.subscribe('Chat', y);
      closers.push(() => byId[Symbol.dispose]());
      await until(SPREAD_MS, () => answerToSubscribe(y, from) !== undefined, "the answer to A's subscribe of y");
      const answer = answerToSubscribe(y, from)!;
      const vB = validFromOf(await bWrite({ [y]: put(vy, `y2-${tag}`) }), y);
      const z = crypto.randomUUID();
      await bWrite(create(z, aside, `z-${tag}`));
      const wroteAt = Date.now();
      await byId.snapshot;
      const catchUp = catchUpsBetween(from)[0];
      assert.ok(catchUp, 'A must send a catch-up after the message for B\'s transaction');
      assert.ok(answer.at < catchUp.at && wroteAt <= catchUp.at, 'fixture guard: the answer and B\'s writes must come during A\'s wait');
      assert.ok(answer.text.includes(mB), "the subscribe's answer must name the host's latest moment, B's transaction's");
      assert.equal(chats()[y]?.meta?.validFrom, vB, "after the catch-up, A's y must be at B's version");
      const older = (applied.get(y) ?? []).filter((a) => a.at >= catchUp.at && a.snapshot.meta.validFrom < vB);
      assert.equal(older.length, 0, `A must apply no version of y older than B's from its catch-up on: ${older.map((a) => a.snapshot.meta.validFrom).join(', ')}`);
      const putFrom = Date.now();
      const saw: HandlerSaw[] = [];
      const err = await A.client.resources.transaction({ [y]: put(vy, 'mine') }, {
        onTransactionResourceResolution: {
          [y]: (_rid: string, res: TransactionResourceResolution) => {
            if (res.kind === 'conflict-pending') saw.push({ server: res.server as unknown as Snapshot });
            return undefined;
          },
        },
      }).then((v) => { throw new Error(`A's put of y resolved, and should have rejected: ${JSON.stringify(v).slice(0, 300)}`); }, (e: Error) => e);
      assert.equal(err.name, 'TransactionRefusedError', `A's put of y rejected with ${err.name}: ${err.message}`);
      assert.equal(catchUpsBetween(putFrom).length, 0, `A's put naming the version its subscribe answered with must send no catch-up: sent ${catchUpsBetween(putFrom).length}`);
      assert.equal(saw[0]?.server.meta.validFrom, vB, "the handler's server copy must be at B's version");
    });

    if (failures.length > 0) throw new Error(`tab-at-one-moment failed:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
