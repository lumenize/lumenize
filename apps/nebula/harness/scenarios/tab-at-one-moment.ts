/**
 * **A tab moves from one moment to the next only at a batch's step** — on a running Galaxy, with a
 * real owner.
 *
 * Tab A is a page of the owner's, the client a generated app builds. A holds two lists of the app's
 * `Chat` resources, each on a node of its own. Tab B is a second client of the owner, which writes.
 * The app is this scenario's own, so only its writes move the host's latest moment. A message
 * carries only a moment, and each one later than A's moment starts a batch, sent as a `sync` frame.
 * A big Chat's title fills three eighths of `SYNC_PAGE_BYTES`, so a batch that brings three takes
 * two pages.
 *
 *  1. **A save made while a batch runs is sent after its step.** A's socket holds the answer to the
 *     batch B's message started, and A saves a Chat it holds meanwhile. The save's frame goes out
 *     once A's list shows B's Chat, and it commits. *Reds if writes are held only for a batch on a
 *     new connection.*
 *  2. **The writer's tab.** A holds a Chat by id, on a node no list of A's queries, and nothing else
 *     commits until the limb reads A's copy. After A's save, the copy A applies carries what the host
 *     stamped on the commit: its `validFrom` and the claims it recorded. It arrives through the batch
 *     A's own message started. *Reds if the host skips the writer when it sends its messages.*
 *  3. **A cut-off.** A's socket drops as the second page of a two-page batch goes out. The batch on
 *     the new connection names the moment A held before the cut batch, with no cursor and no end
 *     moment, and A's list then shows all three big Chats. *Reds if the new batch resumes from the
 *     last cursor.*
 *
 * The app's `Chat` has no field with a `@default`, so the fill of one is the baseline lane's
 * `writer-hears-its-commit.test.ts`. Each limb runs whether or not an earlier one failed, and the scenario
 * fails at the end naming every limb that did. `needsContainer = false`: the chat's types arrive
 * with the Galaxy.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import { ROOT_NODE_ID, SYNC_PAGE_BYTES } from '@lumenize/resources/client';
import type { Snapshot } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { momentsIn, socketFor, stallSocket, type SocketLog, type SocketStall } from '../lib/socket-stand-in';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;
/** How long limb 1 holds the answer to A's batch, so A saves while the batch runs. */
const BATCH_HOLD_MS = 2_000;
const BIG = Math.floor((SYNC_PAGE_BYTES * 3) / 8);
assert.ok(2 * BIG < SYNC_PAGE_BYTES && 3 * BIG > SYNC_PAGE_BYTES, 'fixture guard: two big Chats must fit a page, and three must not');
assert.ok(BIG < 1_900_000, 'fixture guard: a big Chat must stay under a Durable Object\'s 2 MB row');

/** One frame the Client sent: a call, with what it calls, and what the limb noted as it went. */
interface Sent { at: number; callId: string; kind: 'sync' | 'transaction' | 'other'; text: string; note?: string }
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
  const app = await scenarioApp(stack, 'moment', readDevVar('TEST_TOKEN'));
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
    // ── The nodes: A's list, the node of its second list, which limb 3 fills, and one no list queries
    const tag = crypto.randomUUID().slice(0, 6);
    const [listNode, pagesNode, aside] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await owner.client.orgTree.ensureNode(listNode, ROOT_NODE_ID, `tom-list-${tag}`, 'List');
    await owner.client.orgTree.ensureNode(pagesNode, ROOT_NODE_ID, `tom-pages-${tag}`, 'Pages');
    await owner.client.orgTree.ensureNode(aside, ROOT_NODE_ID, `tom-aside-${tag}`, 'Aside');

    // ── Tab A, on a socket that records every frame, can stall and can drop ──────────────────
    const log: SocketLog = { connectedAt: [], holdMs: 0 };
    const sent: Sent[] = [];
    log.onSend = (text) => {
      const frame = parse(text);
      if (frame?.type !== GatewayMessageType.CALL) return;
      const chain = JSON.stringify(frame.chain);
      const kind = chain.includes('"sync"') ? 'sync' : chain.includes('"transaction"') ? 'transaction' : 'other';
      const one: Sent = { at: Date.now(), callId: frame.callId as string, kind, text, note: noteOnSend?.() };
      sent.push(one);
      if (kind === 'sync') onSync?.(one);
    };
    const ctx = owner.browser.context(scopeUrlOf(stack, SCOPE));
    const A = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {}, WebSocket: socketFor(log),
    });
    closers.push(() => A.client[Symbol.dispose]());
    await A.ready;
    const chats = () => ((A.store.resources as Record<string, Record<string, StoreEntry> | undefined>).Chat ?? {});
    const list = A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: listNode, filter: {} });
    const pages = A.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: pagesNode, filter: {} });
    closers.push(() => list[Symbol.dispose](), () => pages[Symbol.dispose]());
    await Promise.all([list.ready, pages.ready]);
    // Every version of a Chat A applies by id, recorded as it is applied.
    const applied = new Map<string, Snapshot[]>();
    const apply = A.client.applyResourceUpdate.bind(A.client);
    A.client.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (result && typeof result === 'object' && 'meta' in result) {
        applied.set(resourceId, [...(applied.get(resourceId) ?? []), result as Snapshot]);
      }
      apply(resourceType, resourceId, result, from);
    };

    const bWrite = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of B's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const create = (id: string, nodeId: string, title: string) => ({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } });

    // ── LIMB 1: a save made while a batch runs is sent after its step ────────────────────────
    // Mutation: hold writes only for a batch on a new connection → the save's frame goes out before the step.
    await limb('limb 1 — a save made while a batch runs is sent after its step', async () => {
      const own = crypto.randomUUID();
      const created = await A.client.resources.transaction(create(own, listNode, `own-${tag}`) as never);
      assert.equal(created.kind, 'committed', 'fixture guard: A\'s create must commit');
      const vOwn = validFromOf(created, own);
      // A's own commit reaches A as a message, and the batch it starts brings A the host's version.
      await until(10_000, () => chats()[own]?.meta?.validFrom === vOwn, 'A to hold its own Chat at the version it committed');
      const added = crypto.randomUUID();
      noteOnSend = () => ((list.resourceIds ?? []).includes(added) ? 'after the step' : 'before the step');
      const held: { stall?: SocketStall } = {};
      onSync = (frame) => {
        onSync = undefined;
        held.stall = stallSocket(log, {
          direction: 'in',
          startOn: (text) => { const f = parse(text); return f?.type === GatewayMessageType.RESPONSE && f.callId === frame.callId; },
          releaseAfterMs: BATCH_HOLD_MS,
        });
      };
      const from = Date.now();
      await bWrite(create(added, listNode, `added-${tag}`));
      await until(10_000, () => (held.stall?.held ?? 0) > 0, 'the answer to the batch B\'s message started to be held');
      const hold = held.stall!;
      const made = Date.now();
      const saved = await A.client.resources.transaction({
        [own]: { op: 'update', typeName: 'Chat', ifUnchangedSince: vOwn, value: { title: `own, saved-${tag}` } },
      } as never);
      assert.equal(saved.kind, 'committed', `A's save must commit: ${JSON.stringify(saved).slice(0, 300)}`);
      assert.equal(hold.releasedBy, 'timeout', 'fixture guard: the hold must let go on its timer');
      assert.ok((hold.heldMs ?? 0) >= BATCH_HOLD_MS - 100, `fixture guard: the hold must last its time: held ${hold.heldMs} ms`);
      const batch = sent.find((s) => s.kind === 'sync' && s.at >= from);
      assert.ok(batch && batch.at <= made, 'fixture guard: A must save while the batch B\'s message started runs');
      const frames = sent.filter((s) => s.kind === 'transaction' && s.at >= made && s.text.includes(own));
      assert.deepEqual(frames.map((f) => f.note), ['after the step'], 'A\'s save must go out once, after the batch\'s step');
    });

    // ── LIMB 2: the writer's tab ─────────────────────────────────────────────────────────────
    // Mutation: leave the writer's tab out of the commit's message → A applies no version of its own save.
    await limb('limb 2 — the writer\'s tab applies the host\'s version of its own save, through its own batch', async () => {
      const mine = crypto.randomUUID();
      const vMine = validFromOf(await bWrite(create(mine, aside, `mine-${tag}`)), mine);
      const handle = A.client.resources.subscribe('Chat', mine);
      closers.push(() => handle[Symbol.dispose]());
      await handle.snapshot;
      await until(10_000, () => applied.get(mine)?.at(-1)?.meta.validFrom === vMine, 'A to hold the Chat B created');
      assert.ok(!(list.resourceIds ?? []).includes(mine) && !(pages.resourceIds ?? []).includes(mine), 'fixture guard: no list of A\'s holds the Chat');
      const from = Date.now();
      const saved = await A.client.resources.transaction({
        [mine]: { op: 'update', typeName: 'Chat', ifUnchangedSince: vMine, value: { title: `mine, saved-${tag}` } },
      } as never);
      assert.equal(saved.kind, 'committed', `A's save must commit: ${JSON.stringify(saved).slice(0, 300)}`);
      const vSaved = validFromOf(saved, mine);
      await until(10_000, () => applied.get(mine)?.at(-1)?.meta.validFrom === vSaved, 'A to apply the host\'s version of its save');
      const copy = applied.get(mine)!.at(-1)!;
      assert.equal(copy.value.title, `mine, saved-${tag}`, 'A\'s copy must be the version it saved');
      assert.ok(copy.meta.recordedClaims?.sub, `A's copy must carry the claims the host recorded: ${JSON.stringify(copy.meta).slice(0, 300)}`);
      assert.ok(sent.some((s) => s.kind === 'sync' && s.at >= from), 'A\'s copy must arrive through a batch A sent after its save');
    });

    // ── LIMB 3: a cut-off ────────────────────────────────────────────────────────────────────
    // Mutation: resume from the last cursor → the new connection's batch carries a cursor.
    await limb('limb 3 — a batch cut off by a drop is sent again from the tab\'s moment', async () => {
      const bigs = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      const from = Date.now();
      let cut: Sent | undefined;
      onSync = (frame) => {
        if (!frame.text.includes('cursor')) return;
        onSync = undefined;
        cut = frame;
        // After the Client's own send returns, as a network loses a connection.
        queueMicrotask(() => log.current!.drop());
      };
      await bWrite(Object.assign({}, ...bigs.map((id, i) => create(id, pagesNode, `big${i}-${tag}:${'x'.repeat(BIG)}`))));
      await until(30_000, () => bigs.every((id) => (pages.resourceIds ?? []).includes(id)), 'A\'s second list to show the three big Chats');
      assert.ok(cut, 'fixture guard: the batch must take a second page, on which the socket dropped');
      const batches = sent.filter((s) => s.kind === 'sync' && s.at >= from);
      const cutFirst = batches.filter((s) => s.at < cut!.at && !s.text.includes('cursor')).at(-1);
      assert.ok(cutFirst, 'fixture guard: the cut batch\'s first page must be recorded');
      const next = batches.find((s) => s.at > cut!.at);
      assert.ok(next, 'A must send a batch on its new connection');
      assert.ok(!next.text.includes('cursor') && !next.text.includes('endMoment'),
        `the new connection's batch must start afresh, with no cursor and no end moment: ${next.text.slice(0, 300)}`);
      assert.deepEqual(momentsIn(next.text), momentsIn(cutFirst.text),
        'the new connection\'s batch must name the moment A held before the cut batch');
    });
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
  assert.equal(failures.length, 0, `${failures.length} limb(s) failed:\n${failures.join('\n')}`);
}
