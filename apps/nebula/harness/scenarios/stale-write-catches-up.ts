/**
 * **A write refused as stale brings its tab to the refusal's moment before its handler runs** — on
 * a running Galaxy, with a real owner.
 *
 * Tab A is a page of the owner's, the client a generated app builds, with `random: () => 1`, so a
 * cause every tab shares makes it wait the whole 2 s before it catches up. A holds a list of the
 * app's `Chat` resources on one node. Tab B is a second client of the owner, which writes. The app
 * is this scenario's own, so only its writes move the host's latest moment. A Chat that A reads
 * once, or subscribes to by id apart from the list, sits on a node no list of A's queries. "With
 * the random wait" means B's transaction also writes a Chat into A's list past 256 KiB, so the
 * message for it carries moments alone and A puts off every message for 2 s.
 *
 *  1. **The catch-up comes before the handler.** A's socket holds what it receives from just
 *     before B's transaction until A sends its update, so the refusal arrives during A's wait. When
 *     the handler runs, A's list shows B's transaction and the server's copy carries B's moment.
 *     *Reds if the handler runs when the refusal arrives, or the refusal carries a snapshot.*
 *  2. **The skip.** A already shows B's change, so its update sends no catch-up. *Reds if the skip is
 *     dropped, or the server's copy is not taken from what the tab holds.*
 *  3. **A Chat read once.** A catch-up reads it once, the handler sees B's version, and nothing
 *     writes A's copy afterward. *Reds if the skip reads only the tab's moment, or a version the
 *     tab's own commit wrote, or a row is written for it.*
 *  4. **The tab's own commit.** A's update after its own commit sends no catch-up, and the handler's
 *     server copy is A's own. *Reds if the commit writes nothing to what the tab holds.*
 *  5. **A deleted Chat.** The refusal carries no tombstone, and the Error does. *Reds if the
 *     refusal carries one, or the op ends with none.*
 *  6. *(No limb.)* It wrote over a Chat while A waited, so its own commit landed while a message
 *     was put off. Limb 10 shows such a write now waits for the catch-up's step, and
 *     `tab-at-one-moment` limb 2 reds the version check this limb drove.
 *  7. **A first read under way during a catch-up.** The catch-up does not name the list, and the
 *     list shows B's change made meanwhile. *Reds if a message put off is dropped whole.*
 *  8. **A catch-up slower than the queue's timeout.** The handler still runs. *Reds if the catch-up
 *     is awaited inside the send.*
 *  9. **A Chat held only by a list it leaves.** The catch-up moves it out of the list, and one more
 *     reads it once for the handler. *Reds if the refusal ends after the first catch-up.*
 * 10. **Transactions made while A waits are held, then decided.** A sends none until the catch-up's
 *     step. A transaction the tab can see is stale goes down the conflict path unsent, as a whole,
 *     and carries the catch-up's moment. One with an op on a Chat A only read once is sent. *Reds if
 *     a write leaves during the wait, if every held write is sent, if each op is decided alone, if a
 *     Chat A does not hold is decided, or if a decided transaction carries no moment.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy. The
 * in-lane twins are in `query-holds-its-result.test.ts` § *a catch-up names each resource the tab
 * holds by id*, and `client-outcome` drives a conflict from a tab that holds nothing.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome, TransactionResourceResolution } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import type { Snapshot } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { socketFor, stallSocket, type SocketLog } from '../lib/socket-stand-in';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** A title past the 256 KiB a message carries whole, so the message for it carries moments alone. */
const BIG_TITLE = `big ${'x'.repeat(300_000)}`;
/** How long a tab with `random: () => 1` waits after a message with moments alone. */
const SPREAD_MS = 2_000;
/** How long the queue waits for a send's answer before it ends the op as `timeout`. */
const QUEUE_TIMEOUT_MS = 10_000;

type Refusal = Error & { resources?: Record<string, TransactionResourceResolution> };
/** One frame the Client sent: a call, with what it calls. */
interface Sent { at: number; callId: string; kind: 'catchUp' | 'transaction' | 'other'; text: string; note?: string }
/** One frame the Client received, when it reached the Client. */
interface Received { at: number; type?: string; callId?: string; text: string }
/** What a handler saw when it ran. */
interface HandlerSaw { at: number; listIds: string[]; server: Snapshot }
type StoreEntry = { value?: { title?: string }; meta?: { validFrom: string; deleted?: boolean } };

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** What `p` rejects with; a resolve fails the limb. */
async function rejectionOf(p: Promise<unknown>, what: string): Promise<Refusal> {
  return p.then(
    (value) => { throw new Error(`${what} resolved, and should have rejected: ${JSON.stringify(value).slice(0, 300)}`); },
    (err: Refusal) => err,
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

/** The moment of the catch-up page an answer frame carries: the object holding `queries` beside it. */
function pageMomentOf(text: string): string | undefined {
  const find = (value: unknown): string | undefined => {
    if (typeof value === 'string') {
      if (!value.startsWith('{') && !value.startsWith('[')) return undefined;
      try { return find(JSON.parse(value)); } catch { return undefined; }
    }
    if (Array.isArray(value)) {
      for (const item of value) { const found = find(item); if (found) return found; }
      return undefined;
    }
    if (value && typeof value === 'object') {
      const o = value as Record<string, unknown>;
      if (typeof o.moment === 'string' && 'queries' in o) return o.moment;
      for (const item of Object.values(o)) { const found = find(item); if (found) return found; }
    }
    return undefined;
  };
  return find(text);
}

const validFromOf = (outcome: TransactionOutcome, id: string): string =>
  (outcome.resources[id] as { validFrom: string }).validFrom;

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'stale', readDevVar('TEST_TOKEN'));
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
    // ── The nodes: A's list, one no list of A's queries, and one for limb 7's second list ────────
    const tag = crypto.randomUUID().slice(0, 6);
    const [listNode, aside, third] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await owner.client.orgTree.ensureNode(listNode, ROOT_NODE_ID, `swc-list-${tag}`, 'List');
    await owner.client.orgTree.ensureNode(aside, ROOT_NODE_ID, `swc-aside-${tag}`, 'Aside');
    await owner.client.orgTree.ensureNode(third, ROOT_NODE_ID, `swc-third-${tag}`, 'Third');

    // ── Tab A, on a socket that records every frame and can stall ────────────────────────────
    const log: SocketLog = { statuses: [], holdMs: 0 };
    const sent: Sent[] = [];
    /** What a limb records about the tab at the moment each frame goes out. */
    let noteOnSend: (() => string) | undefined;
    const received: Received[] = [];
    log.onSend = (text) => {
      const frame = parse(text);
      if (frame?.type !== GatewayMessageType.CALL) return;
      const chain = JSON.stringify(frame.chain);
      const kind = chain.includes('"catchUp"') ? 'catchUp' : chain.includes('"transaction"') ? 'transaction' : 'other';
      sent.push({ at: Date.now(), callId: frame.callId as string, kind, text, note: noteOnSend?.() });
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
    // Every version of a Chat A applies by id, recorded as it is applied.
    const applied = new Map<string, Snapshot[]>();
    const apply = A.client.applyResourceUpdate.bind(A.client);
    A.client.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (result && typeof result === 'object' && 'meta' in result) {
        applied.set(resourceId, [...(applied.get(resourceId) ?? []), result as Snapshot]);
      }
      apply(resourceType, resourceId, result, from);
    };
    const lastApplied = (id: string) => applied.get(id)?.at(-1);
    const chats = () => ((A.store.resources as Record<string, Record<string, StoreEntry> | undefined>).Chat ?? {});
    const list = A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: listNode, filter: {} });
    closers.push(() => list[Symbol.dispose]());
    await list.ready;

    // ── What each limb uses ──────────────────────────────────────────────────────────────────
    const bWrite = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of B's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });
    const update = (ifUnchangedSince: string, title: string) => ({ op: 'update' as const, typeName: 'Chat', ifUnchangedSince, value: { title } });
    const move = (ifUnchangedSince: string, nodeId: string) => ({ op: 'move' as const, typeName: 'Chat', ifUnchangedSince, nodeId });
    /** B's write of a Chat into A's list past 256 KiB, which sets A's random wait going. */
    const bigInList = () => create(crypto.randomUUID(), listNode, BIG_TITLE);
    /** Two Chats B creates, with the version of each. */
    const twoChats = async (nodeA: string, nodeB: string) => {
      const [x, y] = [crypto.randomUUID(), crypto.randomUUID()];
      const out = await bWrite({ ...create(x, nodeA, `x-${tag}`), ...create(y, nodeB, `y-${tag}`) });
      return { x, y, vx: validFromOf(out, x), vy: validFromOf(out, y) };
    };
    /** A per-call handler for `id` that records what it saw and gives no verdict, so the op ends `use-server`. */
    const recordingHandler = (id: string, saw: HandlerSaw[]) => ({
      onTransactionResourceResolution: {
        [id]: (_rid: string, res: TransactionResourceResolution) => {
          if (res.kind === 'conflict-pending') saw.push({ at: Date.now(), listIds: [...(list.resourceIds ?? [])], server: res.server as unknown as Snapshot });
          return undefined;
        },
      },
    });
    const isTransactionOf = (id: string) => (text: string) => {
      const frame = parse(text);
      return frame?.type === GatewayMessageType.CALL && JSON.stringify(frame.chain).includes('"transaction"') && text.includes(id);
    };
    const catchUpsBetween = (from: number, to = Infinity) => sent.filter((s) => s.kind === 'catchUp' && s.at >= from && s.at <= to);
    /** The answer to the last transaction A sent naming `id`. */
    const answerToUpdate = (id: string, from: number) => {
      const call = sent.filter((s) => s.kind === 'transaction' && s.at >= from && s.text.includes(id)).at(-1);
      assert.ok(call, `A sent no transaction naming ${id}`);
      const answer = received.find((r) => r.type === GatewayMessageType.RESPONSE && r.callId === call.callId);
      assert.ok(answer, `A received no answer to its update of ${id}`);
      return answer;
    };

    // ── LIMB 1: the catch-up comes before the handler ────────────────────────────────────────
    // Mutation: run the handler when the refusal arrives, as before → the list still holds a and b.
    // Mutation: keep `currentSnapshot` on the refusal → the refusal's frame carries the snapshot.
    await limb('limb 1 — the catch-up comes before the handler', async () => {
      const { x: a, y: b, vx: va, vy: vb } = await twoChats(listNode, listNode);
      const byId = A.client.resources.subscribe('Chat', a);
      closers.push(() => byId[Symbol.dispose]());
      assert.equal((await byId.snapshot)?.meta.validFrom, va, 'fixture guard: A holds a by id at the version B created');
      await until(10_000, () => (list.resourceIds ?? []).includes(a) && (list.resourceIds ?? []).includes(b), "A's list to hold a and b");
      const stall = stallSocket(log, { direction: 'in', releaseOn: isTransactionOf(a) });
      const big = bigInList();
      const bigId = Object.keys(big)[0]!;
      const mB = validFromOf(await bWrite({ [a]: move(va, aside), [b]: move(vb, aside), ...big }), a);
      await until(10_000, () => stall.held > 0, "B's message to reach A's socket");
      const from = Date.now();
      const saw: HandlerSaw[] = [];
      const err = await rejectionOf(A.client.resources.transaction({ [a]: update(va, 'mine') }, recordingHandler(a, saw)), "A's update of a");
      assert.equal(err.name, 'TransactionRefusedError', `the update rejected with ${err.name}: ${err.message}`);
      assert.ok(stall.held > 0, `the stall must hold the message for B's transaction: held ${stall.held}`);
      assert.equal(stall.releasedBy, 'frame', "A's update must release the stall");
      const releasedAt = stall.startedAt! + stall.heldMs!;
      assert.equal(saw.length, 1, `the handler must run once: ran ${saw.length} times`);
      assert.ok(!saw[0]!.listIds.includes(a) && !saw[0]!.listIds.includes(b),
        `when the handler runs, A's list must hold neither a nor b: ${JSON.stringify(saw[0]!.listIds)}`);
      assert.ok(saw[0]!.listIds.includes(bigId), "when the handler runs, A's list must show B's transaction");
      assert.equal(saw[0]!.server.meta.validFrom, mB, "the handler's server copy must carry B's moment");
      const catchUps = catchUpsBetween(from, saw[0]!.at);
      assert.equal(catchUps.length, 1, `A must send one catch-up before its handler runs: sent ${catchUps.length}`);
      assert.ok(catchUps[0]!.at - releasedAt >= SPREAD_MS - 100,
        `A's catch-up must wait out its random wait: sent ${catchUps[0]!.at - releasedAt} ms after the message`);
      assert.ok(catchUps[0]!.text.includes(listNode) && catchUps[0]!.text.includes(a), "A's catch-up must name the list and a");
      const refusal = answerToUpdate(a, from);
      assert.ok(refusal.at < catchUps[0]!.at, "fixture guard: the refusal must arrive during A's wait");
      assert.ok(refusal.text.includes('latestMoment'), "the refusal's frame must carry latestMoment");
      assert.ok(!refusal.text.includes('currentSnapshot') && !refusal.text.includes(aside),
        "the refusal's frame must carry no snapshot");
    });

    // ── LIMB 2: the skip ─────────────────────────────────────────────────────────────────────
    // Mutation: drop the skip → A sends a catch-up.
    // Mutation: take the server's copy from the engine's held fanouts alone → the handler is given none.
    await limb('limb 2 — a tab already at the refusal sends no catch-up', async () => {
      const { x: a2, y: b2, vx: va, vy: vb } = await twoChats(listNode, listNode);
      const byId = A.client.resources.subscribe('Chat', a2);
      closers.push(() => byId[Symbol.dispose]());
      await byId.snapshot;
      await until(10_000, () => (list.resourceIds ?? []).includes(a2) && (list.resourceIds ?? []).includes(b2), "A's list to hold a2 and b2");
      const mB = validFromOf(await bWrite({ [a2]: move(va, aside), [b2]: move(vb, aside) }), a2);
      await until(10_000, () => !(list.resourceIds ?? []).includes(a2) && lastApplied(a2)?.meta.validFrom === mB, "A to apply B's change");
      const from = Date.now();
      const saw: HandlerSaw[] = [];
      // Naming the version A read before B's change, as a form opened earlier does.
      await rejectionOf(A.client.resources.transaction({ [a2]: update(va, 'mine') }, recordingHandler(a2, saw)), "A's update of a2");
      assert.equal(saw.length, 1, `the handler must run once, given the server's copy: ran ${saw.length} times`);
      assert.ok(!saw[0]!.listIds.includes(a2), "the handler must see A's list without a2");
      assert.equal(saw[0]!.server.meta.validFrom, mB, "the handler's server copy must be at B's version");
      const catchUps = catchUpsBetween(from);
      assert.equal(catchUps.length, 0, `A must send no catch-up when it already shows B's change: sent ${catchUps.length}`);
    });

    // ── LIMB 3: a Chat read once ─────────────────────────────────────────────────────────────
    // Mutation: skip on the tab's moment alone → A sends no catch-up.
    // Mutation: skip on the version A's own commit wrote → the handler is given A's own version.
    // Mutation: write a row for a member read once → A's d moves when B changes it again.
    await limb('limb 3 — a Chat read once is read by the catch-up and nothing writes it after', async () => {
      const { x: d, y: b3, vy: vb3 } = await twoChats(aside, listNode);
      await until(10_000, () => (list.resourceIds ?? []).includes(b3), "A's list to hold b3");
      assert.ok(!(list.resourceIds ?? []).includes(d), 'fixture guard: d is in none of A\'s lists');
      const read = await A.client.resources.read('Chat', d);
      assert.ok(read, 'A must read d');
      const v0 = read.meta.validFrom;
      const vA = validFromOf(await A.client.resources.transaction({ [d]: update(v0, 'A own') }), d);
      const m1 = validFromOf(await bWrite({ [d]: update(vA, 'B first') }), d);
      const m2 = validFromOf(await bWrite({ [b3]: update(vb3, 'b3 second') }), b3);
      await until(10_000, () => chats()[b3]?.meta?.validFrom === m2, 'A to apply the message for b3');
      const from = Date.now();
      const saw: HandlerSaw[] = [];
      // Naming the version before A's own commit, as a form opened earlier does.
      await rejectionOf(A.client.resources.transaction({ [d]: update(v0, 'A again') }, recordingHandler(d, saw)), "A's update of d");
      const catchUps = catchUpsBetween(from);
      assert.equal(catchUps.length, 1, `A must send one catch-up for a Chat it reads once: sent ${catchUps.length}`);
      assert.ok(catchUps[0]!.text.includes('readOnce') && catchUps[0]!.text.includes(d), "A's catch-up must name d to be read once");
      assert.equal(saw.length, 1, `the handler must run once: ran ${saw.length} times`);
      assert.equal(saw[0]!.server.meta.validFrom, m1, "the handler must see d at B's version");
      const m3 = validFromOf(await bWrite({ [d]: update(m1, 'B second') }), d);
      const m4 = validFromOf(await bWrite({ [b3]: update(m2, 'b3 third') }), b3);
      await until(10_000, () => chats()[b3]?.meta?.validFrom === m4, 'A to apply the second message for b3');
      assert.ok(!(applied.get(d) ?? []).some((s) => s.meta.validFrom === m3), "A must apply no later version of d");
      assert.equal(chats()[d]?.meta?.validFrom, m1, "A's d must stay at B's first version");
    });

    // ── LIMB 4: the tab's own commit ─────────────────────────────────────────────────────────
    // Mutation: write nothing to what the tab holds for its own commit → A sends a catch-up.
    await limb('limb 4 — after its own commit a tab sends no catch-up', async () => {
      const c = crypto.randomUUID();
      const vc = validFromOf(await bWrite(create(c, aside, `c-${tag}`)), c);
      const byId = A.client.resources.subscribe('Chat', c);
      closers.push(() => byId[Symbol.dispose]());
      await byId.snapshot;
      assert.ok(!(list.resourceIds ?? []).includes(c), 'fixture guard: c is in none of A\'s lists');
      const e = crypto.randomUUID();
      const mA = validFromOf(await A.client.resources.transaction({ [c]: update(vc, 'mine4'), ...create(e, listNode, `e-${tag}`) } as never), c);
      await until(10_000, () => (list.resourceIds ?? []).includes(e), "A's list to show A's own commit");
      const from = Date.now();
      const saw: HandlerSaw[] = [];
      await rejectionOf(A.client.resources.transaction({ [c]: update(vc, 'again') }, recordingHandler(c, saw)), "A's update of c");
      const catchUps = catchUpsBetween(from);
      assert.equal(catchUps.length, 0, `A must send no catch-up after its own commit: sent ${catchUps.length}`);
      assert.equal(saw.length, 1, `the handler must run once: ran ${saw.length} times`);
      assert.equal(saw[0]!.server.meta.validFrom, mA, "the handler's server copy must be at A's own commit");
      assert.equal((saw[0]!.server.value as { title?: string }).title, 'mine4', "the handler's server copy must carry A's own value");
    });

    // ── LIMB 5: a deleted Chat ───────────────────────────────────────────────────────────────
    // Mutation: keep the tombstone on the refusal → the refusal's frame carries it.
    // Mutation: end the op `deleted` with no tombstone → the Error's resolution has none.
    await limb('limb 5 — an update of a deleted Chat ends with the tombstone the catch-up brought', async () => {
      const f = crypto.randomUUID();
      const vf = validFromOf(await bWrite(create(f, listNode, `f-${tag}`)), f);
      const byId = A.client.resources.subscribe('Chat', f);
      closers.push(() => byId[Symbol.dispose]());
      await byId.snapshot;
      await until(10_000, () => (list.resourceIds ?? []).includes(f), "A's list to hold f");
      const stall = stallSocket(log, { direction: 'in', releaseOn: isTransactionOf(f) });
      const mDel = validFromOf(await bWrite({ [f]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: vf }, ...bigInList() }), f);
      await until(10_000, () => stall.held > 0, "B's message to reach A's socket");
      const from = Date.now();
      const err = await rejectionOf(A.client.resources.transaction({ [f]: update(vf, 'mine') }), "A's update of f");
      assert.ok(stall.held > 0, `the stall must hold the message for B's delete: held ${stall.held}`);
      assert.equal(stall.releasedBy, 'frame', "A's update must release the stall");
      const refusal = answerToUpdate(f, from);
      assert.ok(refusal.text.includes('latestMoment') && !refusal.text.includes('tombstone'),
        "the refusal's frame must carry latestMoment and no tombstone");
      const fate = err.resources?.[f] as { kind: string; tombstone?: Snapshot } | undefined;
      assert.equal(fate?.kind, 'deleted', `the update must end deleted: ${JSON.stringify(fate)?.slice(0, 200)}`);
      assert.equal(fate?.tombstone?.meta.validFrom, mDel, "the Error's resolution must carry the tombstone's validFrom");
      assert.ok(!(list.resourceIds ?? []).includes(f), "A's list must no longer hold f");
      const last = lastApplied(f);
      assert.ok(last?.meta.deleted === true && last.meta.validFrom === mDel, "A's f must be the tombstone");
    });

    // ── LIMB 7: a first read under way during a catch-up ─────────────────────────────────────
    // Mutation: drop whole a message put off when its moment is not later than the catch-up's →
    // the second list never shows B's change.
    await limb('limb 7 — a list joining during a catch-up shows the change made meanwhile', async () => {
      const h = crypto.randomUUID();
      const vh = validFromOf(await bWrite(create(h, third, `h-${tag}`)), h);
      const big = bigInList();
      const mBig = validFromOf(await bWrite(big), Object.keys(big)[0]!);
      // B's answer and A's message race, deployed above all. A's catch-up starts its wait when the
      // message arrives, so the second list subscribes only after it, or its read is not under way
      // during the catch-up and may join first.
      const isBigMessage = (r: (typeof received)[number]) => r.type === GatewayMessageType.INCOMING_CALL && r.text.includes(mBig);
      await until(10_000, () => received.some(isBigMessage), "B's message to reach A's socket");
      const from = Date.now();
      const second = A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: third, filter: {} });
      closers.push(() => second[Symbol.dispose]());
      await until(10_000, () => received.some((r) => r.at >= from && r.type === GatewayMessageType.RESPONSE && r.text.includes(h)),
        "the second list's first read to be answered");
      const readAnswered = Date.now();
      const mh = validFromOf(await bWrite({ [h]: update(vh, 'h changed') }), h);
      const bDone = Date.now();
      await until(10_000, () => catchUpsBetween(from).length > 0, "A's catch-up");
      const catchUp = catchUpsBetween(from)[0]!;
      assert.ok(readAnswered < catchUp.at && bDone < catchUp.at,
        "fixture guard: the first read's answer and B's change must both come before A's catch-up");
      assert.ok(!catchUp.text.includes(third), "A's catch-up must not name the second list, whose first read is joining");
      // B writes nothing after, so only the message put off can bring the change.
      await until(10_000, () => chats()[h]?.meta?.validFrom === mh && (second.resourceIds ?? []).includes(h),
        "the second list to show B's change");
    });

    // ── LIMB 8: a catch-up slower than the queue's timeout ───────────────────────────────────
    // Mutation: await the catch-up inside the send → the queue's timeout ends the op first.
    await limb('limb 8 — a catch-up slower than the queue\'s timeout still runs the handler', async () => {
      const { x: a8, y: b8, vx: va, vy: vb } = await twoChats(listNode, listNode);
      const byId = A.client.resources.subscribe('Chat', a8);
      closers.push(() => byId[Symbol.dispose]());
      await byId.snapshot;
      await until(10_000, () => (list.resourceIds ?? []).includes(a8) && (list.resourceIds ?? []).includes(b8), "A's list to hold a8 and b8");
      const first = stallSocket(log, { direction: 'in', releaseOn: isTransactionOf(a8) });
      const mB = validFromOf(await bWrite({ [a8]: move(va, aside), [b8]: move(vb, aside), ...bigInList() }), a8);
      await until(10_000, () => first.held > 0, "B's message to reach A's socket");
      const saw: HandlerSaw[] = [];
      const updateDone = rejectionOf(A.client.resources.transaction({ [a8]: update(va, 'mine') }, recordingHandler(a8, saw)), "A's update of a8");
      await until(10_000, () => first.releasedBy !== undefined, 'the first stall to let go');
      const armed = Date.now();
      // Holds everything A receives from the catch-up's answer on, for longer than the queue waits.
      const second = stallSocket(log, {
        direction: 'in',
        startOn: (text) => {
          const frame = parse(text);
          return frame?.type === GatewayMessageType.RESPONSE
            && sent.some((s) => s.kind === 'catchUp' && s.at >= armed && s.callId === frame.callId);
        },
        releaseAfterMs: QUEUE_TIMEOUT_MS + 2_000,
      });
      const err = await updateDone;
      assert.ok(first.held > 0 && first.releasedBy === 'frame', "fixture guard: the first stall held B's message until A's update");
      assert.ok(second.held > 0, `the second stall must hold the catch-up's answer: held ${second.held}`);
      assert.equal(err.resources?.[a8]?.kind, 'use-server', `the update must not end as a timeout: ${err.name}, ${err.resources?.[a8]?.kind}: ${err.message}`);
      assert.equal(err.name, 'TransactionRefusedError', `the update must reject with TransactionRefusedError: ${err.name}: ${err.message}`);
      assert.equal(second.releasedBy, 'timeout', 'the second stall must let go on its timer');
      assert.ok((second.heldMs ?? 0) >= QUEUE_TIMEOUT_MS, `the second stall must hold past the queue's timeout: held ${second.heldMs} ms`);
      assert.equal(saw.length, 1, `the handler must still run: ran ${saw.length} times`);
      assert.equal(saw[0]!.server.meta.validFrom, mB, "the handler's server copy must carry B's moment");
    });

    // ── LIMB 9: a Chat that leaves its list in the catch-up ──────────────────────────────────
    // A has a copy of x only while the list holds it, so the catch-up that moves x out of the list
    // leaves A with none, and one more catch-up reads x once.
    // Mutation: return after the first catch-up → the op ends with no server copy.
    await limb('limb 9 — a Chat held only by a list it leaves in the catch-up is read once after', async () => {
      const { x, y, vx } = await twoChats(listNode, listNode);
      await until(10_000, () => (list.resourceIds ?? []).includes(x) && (list.resourceIds ?? []).includes(y), "A's list to hold x and y");
      const stall = stallSocket(log, { direction: 'in', releaseOn: isTransactionOf(x) });
      const mB = validFromOf(await bWrite({ [x]: move(vx, aside), ...bigInList() }), x);
      await until(10_000, () => stall.held > 0, "B's message to reach A's socket");
      const from = Date.now();
      const saw: HandlerSaw[] = [];
      const err = await rejectionOf(A.client.resources.transaction({ [x]: update(vx, 'mine9') }, recordingHandler(x, saw)), "A's update of x");
      assert.ok(stall.held > 0 && stall.releasedBy === 'frame', "fixture guard: the stall held B's message until A's update");
      assert.equal(err.resources?.[x]?.kind, 'use-server', `the update of a Chat that left its list must end use-server: ${err.resources?.[x]?.kind}: ${err.message}`);
      assert.equal(saw.length, 1, `the handler must run once: ran ${saw.length} times`);
      assert.ok(!saw[0]!.listIds.includes(x), "when the handler runs, A's list must no longer hold x");
      assert.equal(saw[0]!.server.meta.validFrom, mB, "the handler's server copy must carry B's move");
      const catchUps = catchUpsBetween(from, saw[0]!.at);
      assert.equal(catchUps.length, 2, `A must send a catch-up and then one reading x once: sent ${catchUps.length}`);
      assert.ok(catchUps[1]!.text.includes('readOnce') && catchUps[1]!.text.includes(x), "A's second catch-up must name x to be read once");
    });

    // ── LIMB 10: transactions made while A waits are held, then decided ─────────────────────
    // Mutation: send queued writes during the wait → a transaction frame goes out before the catch-up's step.
    // Mutation: send every queued write after the step → a frame names h alone.
    // Mutation: decide each op on its own → the transaction of h and e is sent, and a frame names it.
    // Mutation: decide a transaction with an op the tab does not hold → no frame names k.
    // Mutation: a decided transaction carries no latestMoment → the update of h ends with none.
    await limb('limb 10 — transactions made while A waits are held, then decided', async () => {
      const { x: h, y: e, vx: vh, vy: ve } = await twoChats(listNode, listNode);
      const k = crypto.randomUUID();
      await bWrite(create(k, aside, `k-${tag}`));
      const readK = await A.client.resources.read('Chat', k);
      assert.ok(readK, 'A must read k');
      const vk = readK.meta.validFrom;
      await until(10_000, () => (list.resourceIds ?? []).includes(h) && (list.resourceIds ?? []).includes(e), "A's list to hold h and e");
      assert.ok(!(list.resourceIds ?? []).includes(k), "fixture guard: k is in none of A's lists");
      // B's big Chat shows in A's list only once the catch-up's step is applied, since its message
      // carries moments alone. A's own edits of h keep the store's copy of h from showing the step.
      const big = bigInList();
      const bigId = Object.keys(big)[0]!;
      noteOnSend = () => ((list.resourceIds ?? []).includes(bigId) ? 'after the step' : 'before the step');
      try {
        const from = Date.now();
        const mB = validFromOf(await bWrite({ [h]: update(vh, 'h by B'), ...big }), h);
        // A is waiting once B's message has reached it, and the catch-up goes out 2 s after.
        await until(10_000, () => received.some((r) => r.at >= from && r.type === GatewayMessageType.INCOMING_CALL), "B's message to reach A");
        const made = Date.now();
        const sawH: HandlerSaw[] = [];
        const sawHE: HandlerSaw[] = [];
        const sawHK: HandlerSaw[] = [];
        const updateH = rejectionOf(A.client.resources.transaction({ [h]: update(vh, 'mine h') }, recordingHandler(h, sawH)), "A's update of h");
        const updateE = A.client.resources.transaction({ [e]: update(ve, 'mine e') });
        const updateHE = rejectionOf(A.client.resources.transaction({ [h]: update(vh, 'mine he'), [e]: update(ve, 'mine he') }, recordingHandler(h, sawHE)), "A's update of h and e");
        const updateHK = rejectionOf(A.client.resources.transaction({ [h]: update(vh, 'mine hk'), [k]: update(vk, 'mine hk') }, recordingHandler(h, sawHK)), "A's update of h and k");
        const [errH, outE, errHE, errHK] = await Promise.all([updateH, updateE, updateHE, updateHK]);

        const catchUp = catchUpsBetween(from)[0];
        assert.ok(catchUp && catchUp.at - made >= SPREAD_MS - 500, "fixture guard: A's transactions must be made while it waits");
        const answer = received.find((r) => r.type === GatewayMessageType.RESPONSE && r.callId === catchUp.callId);
        assert.ok(answer, "A received no answer to its catch-up");
        const pageMoment = pageMomentOf(answer.text);
        assert.ok(pageMoment !== undefined && pageMoment >= mB, `fixture guard: the catch-up's page must carry a moment at or after B's: ${pageMoment}`);
        const frames = sent.filter((s) => s.kind === 'transaction' && s.at >= made);
        const naming = (...ids: string[]) => (f: Sent) => ids.every((id) => f.text.includes(id));
        const notNaming = (...ids: string[]) => (f: Sent) => ids.every((id) => !f.text.includes(id));
        assert.ok(frames.length > 0 && frames.every((f) => f.at >= answer.at && f.note === 'after the step'),
          `A must send no transaction until the catch-up's step: ${JSON.stringify(frames.map((f) => ({ after: f.at - answer.at, at: f.note })))}`);

        // The update of h: stale in the tab, so decided unsent.
        assert.equal(frames.filter((f) => naming(h)(f) && notNaming(e, k)(f)).length, 0, 'no transaction frame may name h alone');
        assert.equal(errH.resources?.[h]?.kind, 'use-server', `the update of h must go down the conflict path: ${errH.resources?.[h]?.kind}: ${errH.message}`);
        assert.equal(sawH.length, 1, `the update of h's handler must run once: ran ${sawH.length} times`);
        assert.equal(sawH[0]!.server.meta.validFrom, mB, "the update of h's handler must be given B's version");
        assert.equal((errH as { latestMoment?: string }).latestMoment, pageMoment, "the decided update of h must carry the catch-up's moment");
        // The update of e: unchanged, so sent.
        assert.equal(outE.kind, 'committed', `the update of e must commit: ${JSON.stringify(outE).slice(0, 200)}`);
        assert.equal(frames.filter((f) => naming(e)(f) && notNaming(h)(f)).length, 1, 'one transaction frame must name e alone');
        // h and e: decided whole.
        assert.equal(frames.filter(naming(h, e)).length, 0, 'no transaction frame may name h and e');
        assert.equal(errHE.resources?.[h]?.kind, 'use-server', `h must end down the conflict path: ${errHE.resources?.[h]?.kind}`);
        assert.equal(errHE.resources?.[e]?.kind, 'sibling-refused', `e must end sibling-refused: ${errHE.resources?.[e]?.kind}`);
        assert.equal((errHE as { latestMoment?: string }).latestMoment, pageMoment, "the decided transaction of h and e must carry the catch-up's moment");
        // h and k: A does not hold k, so the host decides. k waits for h's key with its transaction,
        // since sent alone it would commit and leave the transaction stale.
        assert.equal(frames.filter((f) => naming(k)(f) && notNaming(h)(f)).length, 0, 'no transaction frame may name k alone');
        assert.equal(frames.filter(naming(h, k)).length, 1, 'one transaction frame must name h and k');
        const refusal = answerToUpdate(k, made);
        assert.ok(refusal.text.includes('latestMoment'), 'the host must refuse the transaction of h and k as stale');
        assert.equal(errHK.resources?.[h]?.kind, 'use-server', `h must end down the conflict path: ${errHK.resources?.[h]?.kind}`);
        assert.equal(errHK.resources?.[k]?.kind, 'sibling-refused', `k must end sibling-refused: ${errHK.resources?.[k]?.kind}`);
      } finally {
        noteOnSend = undefined;
      }
    });

    if (failures.length > 0) throw new Error(`stale-write-catches-up failed:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
