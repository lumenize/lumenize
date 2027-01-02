/**
 * **One engine answers a read as of the moment it began, and a filter names any path of a row** — on
 * a running Galaxy, with a real owner.
 *
 * The owner writes the app's `Chat`s. Each title of a read that limbs 1 to 5 page through is longer
 * than half of `QUERY_PAGE_BYTES`, so each page carries one Chat. A commit's message carries its
 * moment alone, so a tab hears of a commit by the batch that message starts. The scenario reads a
 * list one page at a time through the member a Client calls, `ctn<Galaxy>().resources.queryCurrent(version,
 * query, cursor)`. Tab B is a second page of the owner's, which holds lists and sends raw calls. The
 * app is this scenario's own, so only its writes move the host's latest moment.
 *
 * Limbs 1 to 4 share one read of a list at one node, with `filter: {}`. Its Chats `a`, `u` and `d`
 * sort in that order, and `u` is written last, so its `validFrom` is the read's moment. After the
 * first page, which carries `a`, the owner updates `u`, deletes `d` and creates `n`.
 *
 *  1. **A Chat updated between two pages arrives as the read began**. The later page carries
 *     `u`'s earlier title, with `meta.validTo` at the end of time and `meta.latest` `true`.
 *     *Reds if the row as it stood keeps the stored `validTo` of the version the update closed, or if
 *     the second pass finds the version the read began with by reading only what was written
 *     before the moment, not at it.*
 *  2. **Tab B holds `u`'s new title, through the batch the update's message starts.** *Reds if the
 *     Client's batch names its query as the page gave it, without its clause, which the host
 *     refuses.*
 *  3. **A Chat deleted between two pages is in the later page, as it stood**. *Reds if the
 *     second pass skips a resource whose latest row is a tombstone.*
 *  4. **A Chat created between two pages is in no page of the read.** *Reds if a page carries a
 *     first snapshot written after the read began.*
 *  5. **A node moved out from under the query's node between two pages still answers its Chats in
 *     the later page, and a node moved in answers none**. *Reds if a later page drops a node
 *     that left the query's subtree, or reads the subtree as it stands now.*
 *  6. **A list with no filter holds every current Chat at its node**. *Reds if the entry
 *     reads an absent filter as one that matches nothing.*
 *  7. **A filter on `resourceId` answers one Chat with no `allowScan`**. It reads the table's
 *     key, `sqlite_autoindex_Snapshots_1`, which only a deployed run asks of a Durable Object. *Reds
 *     if the primary key serves no filter.*
 *  8. **A filter that names `meta.deleted` inside `$or` is refused by a `QueryError` that names
 *     `queryDeleted`**. *Reds if the entry checks only the filter's top level.*
 *  9. **A batch whose filter does not hold `'meta.latest': true` is refused, and opens no
 *     subscription.** Tab C, which holds nothing, names a Chat query with no clause and
 *     `allowScan: true`, so the index rule does not refuse it first. The next commit at its node
 *     sends C no message. *Reds if a batch drops the refusal, or registers the query's row before
 *     it refuses.*
 * 10. **A batch whose filter holds `'meta.latest': false` is refused the same way.** *Reds if the
 *     refusal tests only that the key is present.*
 * 11. **A roster opened on a list's descriptor lists tab B, which holds the list.** *Reds if the
 *     roster hashes the descriptor as the page gave it.*
 * 12. **The current and the deleted pair refuse what the other answers.** `queryCurrent` with
 *     `{ 'meta.deleted': true }` is refused by a `QueryError` naming `queryDeleted`, and `queryLatest`
 *     with that filter answers the deleted Chat. *Reds if the latest pair refuses `meta.deleted` too.*
 * 13. **The latest pair answers what `querySnapshots` answers with `'meta.latest': true` written in**,
 *     the deleted Chat's tombstone among them. *Reds if the latest pair adds `'meta.deleted': false`.*
 * 14. **A Chat deleted between two pages of `queryDeleted` is in no page of it.** *Reds if a later
 *     page carries a tombstone written after its read began.*
 * 15. **A Chat moved between two nodes answers its snapshots under each node from its own side of
 *     the move, and `{ resourceId }` with no `allowScan` answers every snapshot of it once.** Each
 *     snapshot fills a page of its own. *Reds if the engine tests a row against its resource's
 *     latest node, or if the cursor leaves out `validFrom`.*
 * 16. **Tab B, holding `subscribeLatest`, hears a delete with the tombstone's `validTo`,** through
 *     the batch the delete's message starts. *Reds if a tombstone read as its resource's latest
 *     takes the end of time as its `validTo`.*
 * 17. **A Chat undeleted between two pages of `queryDeleted` is in the later page, as its
 *     tombstone**, with `meta.validTo` at its `meta.validFrom` and `meta.latest` `true`. *Reds if the
 *     second pass skips a resource whose latest row an undelete wrote.*
 * 18. **An undeleted Chat answers three snapshots by its id**: the version it was created with,
 *     closed at the delete, the tombstone, and the undelete's version, which alone is latest. With
 *     `'meta.latest': false` added, it answers the first two. *Reds if the undelete leaves the
 *     tombstone's `latest` at 1.*
 * 19. **Each op answers a deleted or a current resource as its name says.** Each is a part of its
 *     own, with its own mutation: an `update` of a deleted Chat answers `deleted`; an `undelete` of a
 *     current one is refused; an `undelete` of a deleted tree node is refused by an error naming
 *     `orgTree.undeleteNode`; one `undelete` sent twice commits once; and `{ op: 'put' }` is refused
 *     as an op the host does not know, and writes nothing.
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import { canonicalQueryHash, END_OF_TIME, QUERY_PAGE_BYTES, ROOT_NODE_ID } from '@lumenize/resources/client';
import type { OperationDescriptor, QueryDescriptor, QueryPage, SyncPage, TransactionResult } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { recordingSocket, socketFor, type SocketLog } from '../lib/socket-stand-in';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's resources, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

const VERSION = CHAT_MESSAGE_ONTOLOGY_VERSION;
/** A title's length past half a page, so two Chats never share a page. Kept near the half so a
 *  frame carrying one stays near 1 MB. */
const HALF_PAGE = QUERY_PAGE_BYTES / 2 + 100;

/** One frame tab B sent: a call, with what it calls. */
interface Sent { at: number; kind: 'sync' | 'other'; text: string }
type Settled<T> = { value: T } | { error: Error };
type ChatSnapshot = QueryPage['snapshots'][number];
type StoreEntry = { value?: { title?: string }; meta?: { deleted?: boolean; validTo?: string } };
/** A read call's member on the door a Client calls. */
type ReadMember = 'queryCurrent' | 'queryLatest' | 'queryDeleted' | 'querySnapshots';

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function settle<T>(body: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { value: await body() };
  } catch (error) {
    return { error: error as Error };
  }
}

/** A title of `HALF_PAGE` characters after its tag, so a limb names a title by its tag alone. */
const big = (tag: string): string => `${tag}:${'x'.repeat(HALF_PAGE)}`;
/** The tag a title opens with, which a failure prints in place of the title. */
const tagOf = (title: unknown): string => (typeof title === 'string' ? title.slice(0, title.indexOf(':')) : String(title));
type Uuid = ReturnType<typeof crypto.randomUUID>;
const sortedIds = (count: number): Uuid[] => Array.from({ length: count }, () => crypto.randomUUID()).sort();
const idsOf = (snapshots: ChatSnapshot[]): string[] => snapshots.map((s) => s.resourceId);

function parse(text: string): Record<string, unknown> | undefined {
  try {
    const frame = JSON.parse(text);
    return typeof frame === 'object' && frame !== null ? frame : undefined;
  } catch {
    return undefined;   // a heartbeat is not JSON
  }
}

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'engine', readDevVar('TEST_TOKEN'));
  const SCOPE = app.galaxy;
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

    // ── Tab B, on a socket that records every frame ──────────────────────────────────────────
    const log: SocketLog = { connectedAt: [], holdMs: 0 };
    const sent: Sent[] = [];
    log.onSend = (text) => {
      const frame = parse(text);
      if (frame?.type !== GatewayMessageType.CALL) return;
      sent.push({ at: Date.now(), kind: JSON.stringify(frame.chain).includes('"sync"') ? 'sync' : 'other', text });
    };
    const ctx = owner.browser.context(scopeUrlOf(stack, SCOPE));
    const B = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {}, WebSocket: socketFor(log),
    });
    closers.push(() => B.client[Symbol.dispose]());
    await B.ready;
    const bChats = () => ((B.store.resources as Record<string, Record<string, StoreEntry> | undefined>).Chat ?? {});

    // ── What each limb uses ──────────────────────────────────────────────────────────────────
    const commit = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of the owner's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const validFromOf = (outcome: TransactionOutcome, id: string): string => (outcome.resources[id] as { validFrom: string }).validFrom;
    const create = async (id: string, nodeId: string, title: string): Promise<string> =>
      validFromOf(await commit({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } }), id);
    /** A Chat created and then deleted at `nodeId`, with the moments of its create and its tombstone. */
    const deletedChat = async (nodeId: string, title: string, id: string = crypto.randomUUID()): Promise<{ id: string; made: string; tombstone: string }> => {
      const made = await create(id, nodeId, title);
      return { id, made, tombstone: validFromOf(await commit({ [id]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: made } }), id) };
    };
    const node = async (label: string, parent: string = ROOT_NODE_ID, id: Uuid = crypto.randomUUID()): Promise<string> => {
      await owner.client.orgTree.ensureNode(id, parent, `engine-${label}-${tag}`, label);
      return id;
    };
    /** One page of a read, through the member a Client calls. */
    const pageOf = (member: ReadMember, query: QueryDescriptor, cursor?: string): Promise<QueryPage> =>
      owner.client.lmz.callAsync('GALAXY', SCOPE, owner.client.ctn<Galaxy>().resources[member](VERSION, query, cursor)) as Promise<QueryPage>;
    /** Every page of a read, running `between` after the first. */
    const readPages = async (member: ReadMember, query: QueryDescriptor, between?: () => Promise<void>): Promise<QueryPage[]> => {
      const pages = [await pageOf(member, query)];
      await between?.();
      while (pages.at(-1)!.cursor !== undefined) {
        assert.ok(pages.length < 20, 'a read did not end within 20 pages');
        pages.push(await pageOf(member, query, pages.at(-1)!.cursor));
      }
      return pages;
    };
    /**
     * Tab C, another page of the owner's on a socket that records what it receives, made once and
     * holding nothing. It sends raw batches: a batch drops every row of its tab that it does not
     * name, so one sent from B would end B's lists at the host while B's store still held them.
     */
    let tabC: { client: ReturnType<typeof createNebulaClient>['client']; frames: string[] } | undefined;
    const C = async () => {
      if (tabC) return tabC;
      const frames: string[] = [];
      const cCtx = owner.browser.context(scopeUrlOf(stack, SCOPE));
      const made = createNebulaClient({
        baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: VERSION,
        fetch: cCtx.fetch, sessionStorage: cCtx.sessionStorage, BroadcastChannel: cCtx.BroadcastChannel,
        onShouldRefreshUI: () => {}, WebSocket: recordingSocket(frames),
      });
      closers.push(() => made.client[Symbol.dispose]());
      await made.ready;
      return (tabC = { client: made.client, frames });
    };
    /** C's raw batch of one query, from `moment`, through the member its Client calls. */
    const syncOne = async (query: QueryDescriptor, moment: string): Promise<SyncPage> => {
      const { client } = await C();
      return client.lmz.callAsync('GALAXY', SCOPE, client.ctn<Galaxy>().resources.sync(VERSION, { moment, subscriptions: [{ query }] })) as Promise<SyncPage>;
    };
    /** A node holding two small Chats, for a limb that reads no page boundary. */
    const twoSmall = async (label: string): Promise<{ nodeId: string; ids: string[]; moment: string }> => {
      const nodeId = await node(label);
      const ids = sortedIds(2);
      await create(ids[0], nodeId, `${label}-0-${tag}`);
      return { nodeId, ids, moment: await create(ids[1], nodeId, `${label}-1-${tag}`) };
    };
    const refusalOf = (answer: SyncPage, hash: string): Error | undefined => {
      const entry = answer.queries[hash];
      return entry && 'refused' in entry ? entry.refused : undefined;
    };

    // ── The read limbs 1 to 4 share ──────────────────────────────────────────────────────────
    const [a, u, d, n] = sortedIds(4);
    const shared = await settle(async () => {
      const listNode = await node('list');
      await create(a, listNode, big(`a-${tag}`));
      const vd = await create(d, listNode, big(`d-${tag}`));
      const vu = await create(u, listNode, big(`u-${tag}`));
      const list = { typeName: 'Chat', nodeId: listNode, filter: {} };
      const bList = B.client.resources.subscribeCurrent(list);
      closers.push(() => bList[Symbol.dispose]());
      await bList.ready;
      let updatedAt = 0;
      const pages = await readPages('queryCurrent', list, async () => {
        updatedAt = Date.now();
        await commit({ [u]: { op: 'update', typeName: 'Chat', ifUnchangedSince: vu, value: { title: big(`u2-${tag}`) } } });
        await commit({ [d]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: vd } });
        // B's batch runs before `n` is written, so no batch of B's carries two big Chats.
        await until(15_000, () => tagOf(bChats()[u]?.value?.title) === `u2-${tag}`, "tab B to hold u's new title").catch(() => {});
        await create(n, listNode, big(`n-${tag}`));
      });
      return {
        pages, vu,
        later: pages.slice(1).flatMap((p) => p.snapshots),
        bHeld: tagOf(bChats()[u]?.value?.title),
        bBatches: sent.filter((s) => s.kind === 'sync' && s.at >= updatedAt).length,
      };
    });
    const read = () => {
      if ('error' in shared) throw new Error(`the read limbs 1 to 4 share failed: ${shared.error.message}`);
      const r = shared.value;
      assert.deepEqual(idsOf(r.pages[0].snapshots), [a], `fixture guard: the first page must carry a alone, and carried ${idsOf(r.pages[0].snapshots).length}`);
      assert.equal(r.pages[0].moment, r.vu, "fixture guard: the read's moment must be u's validFrom");
      return r;
    };

    // ── LIMB 1: an update between two pages arrives as the read began ────────────────────────
    // Mutation: the row as it stood keeps the stored validTo of the version an update closed.
    // Mutation: `#asLatest` reads `validFrom < ?`, not `<=`, so the version the read began with is missed.
    await limb('limb 1 — a Chat updated between two pages arrives as the read began', async () => {
      const r = read();
      const got = r.later.filter((s) => s.resourceId === u);
      assert.equal(got.length, 1, `the later pages must carry u once, and carried it ${got.length} times`);
      assert.equal(tagOf(got[0].value.title), `u-${tag}`, `the later page must carry u's earlier title, and carried ${tagOf(got[0].value.title)}`);
      assert.equal(got[0].meta.validFrom, r.vu, 'u must arrive at the version the read began with');
      assert.equal(got[0].meta.validTo, END_OF_TIME, `u's validTo must be the end of time as the read began, and is ${got[0].meta.validTo}`);
      assert.equal(got[0].meta.latest, true, `u must arrive as the latest snapshot as the read began, and arrived with latest ${got[0].meta.latest}`);
    });

    // ── LIMB 2: a second tab's batch brings the update ───────────────────────────────────────
    // Mutation: the Client's batch names the query as the page gave it, without its clause.
    await limb('limb 2 — tab B holds the updated title, through its batch', async () => {
      const r = read();
      assert.ok(r.bBatches > 0, 'fixture guard: B must send a batch after the update');
      assert.equal(r.bHeld, `u2-${tag}`, `B must hold u's new title after its batch, and holds ${r.bHeld}`);
    });

    // ── LIMB 3: a delete between two pages leaves the resource in the later page ─────────────
    // Mutation: the second pass skips a resource whose latest row is a tombstone.
    await limb('limb 3 — a Chat deleted between two pages is in the later page, as it stood', async () => {
      const got = read().later.filter((s) => s.resourceId === d);
      assert.equal(got.length, 1, `the later pages must carry d once, and carried it ${got.length} times`);
      assert.equal(tagOf(got[0].value.title), `d-${tag}`, `the later page must carry d's title, and carried ${tagOf(got[0].value.title)}`);
      assert.equal(got[0].meta.deleted, false, 'd must arrive undeleted, as it stood when the read began');
    });

    // ── LIMB 4: a create between two pages is in no page ─────────────────────────────────────
    // Mutation: a page carries a first snapshot written after the read began.
    await limb('limb 4 — a Chat created between two pages is in no page of the read', async () => {
      const carried = read().pages.flatMap((p) => p.snapshots).filter((s) => s.resourceId === n).length;
      assert.equal(carried, 0, `no page may carry n, created after the read began, and ${carried} did`);
    });

    // ── LIMB 5: every page reads the subtree as it stood when the read began ─────────────────
    // Mutation: a later page drops a node that has left the query's subtree.
    // Mutation: a later page reads the query's subtree as it stands now.
    await limb('limb 5 — a node moved out between two pages still answers, and a node moved in does not', async () => {
      // The page's order is by node, then id, so the query's node sorts first, the child second,
      // and the node moved in last, where a page that read it would carry its Chat.
      const [top, child, moved] = sortedIds(3);
      await node('top', ROOT_NODE_ID, top);
      await node('child', top, child);
      await node('moved', ROOT_NODE_ID, moved);
      const [x1, x2, x3] = sortedIds(3);
      await create(x1, top, big(`x1-${tag}`));
      await create(x2, child, big(`x2-${tag}`));
      await create(x3, moved, big(`x3-${tag}`));
      const pages = await readPages('queryCurrent', { typeName: 'Chat', nodeId: top, filter: {} }, async () => {
        await owner.client.orgTree.reparentNode(child, top, ROOT_NODE_ID);
        await owner.client.orgTree.reparentNode(moved, ROOT_NODE_ID, top);
      });
      assert.deepEqual(idsOf(pages[0].snapshots), [x1], 'fixture guard: the first page must carry the Chat at the query\'s node alone');
      const later = idsOf(pages.slice(1).flatMap((p) => p.snapshots));
      assert.ok(!later.includes(x3), 'no page may carry the Chat at the node moved in after the read began');
      assert.ok(later.includes(x2), `a later page must carry the Chat at the node moved out, and the later pages carried ${later.length} Chats`);
    });

    // ── LIMB 6: a list with no filter ────────────────────────────────────────────────────────
    // Mutation: the entry reads an absent filter as one that matches nothing.
    await limb('limb 6 — a list with no filter holds every current Chat at its node', async () => {
      const { nodeId, ids } = await twoSmall('nofilter');
      const list = B.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId });
      closers.push(() => list[Symbol.dispose]());
      const ready = await settle(() => list.ready);
      assert.ok(!('error' in ready), `a list with no filter must be answered, and was refused: ${'error' in ready ? ready.error.message : ''}`);
      assert.deepEqual([...(list.resourceIds ?? [])].sort(), ids, `a list with no filter must hold both Chats, and holds ${(list.resourceIds ?? []).length}`);
    });

    // ── LIMB 7: a filter on resourceId reads the table's key ─────────────────────────────────
    // Mutation: the primary key serves no filter.
    await limb('limb 7 — a filter on resourceId answers one Chat with no allowScan', async () => {
      const { nodeId, ids } = await twoSmall('byid');
      const answer = await settle(() => pageOf('queryCurrent', { typeName: 'Chat', nodeId, filter: { resourceId: ids[1] } }));
      assert.ok(!('error' in answer), `a filter on resourceId must be answered, and was refused: ${'error' in answer ? answer.error.message : ''}`);
      assert.deepEqual(idsOf(answer.value.snapshots), [ids[1]], 'a filter on resourceId must answer the one Chat it names');
    });

    // ── LIMB 8: a clause key anywhere in the filter is refused ───────────────────────────────
    // Mutation: the entry checks only the filter's top level.
    await limb("limb 8 — 'meta.deleted' inside $or is refused, naming queryDeleted", async () => {
      const { nodeId } = await twoSmall('or');
      const answer = await settle(() => pageOf('queryCurrent', { typeName: 'Chat', nodeId, filter: { $or: [{ 'meta.deleted': true }, { 'value.title': 'x' }] } } as never));
      assert.ok('error' in answer, `a filter naming meta.deleted inside $or must be refused, and was answered with ${'value' in answer ? answer.value.snapshots.length : 0} Chats`);
      assert.equal(answer.error.name, 'QueryError', `the refusal must be a QueryError, and is ${answer.error.name}: ${answer.error.message}`);
      assert.match(answer.error.message, /queryDeleted/, `the refusal must name queryDeleted: ${answer.error.message}`);
    });

    // ── LIMB 9: a batch names its query as its subscription stored it ────────────────────────
    // Mutations: a batch drops the refusal. A batch registers the query's row before it refuses →
    // the commit sends C a message.
    // Limbs 9 and 10 hash the query as sent, not its stored form: a batch keys its answer, and any
    // row it would register, by `canonicalQueryHash` of what it was handed.
    await limb("limb 9 — a batch without 'meta.latest': true is refused, and opens no subscription", async () => {
      const { nodeId, moment } = await twoSmall('noclause');
      const held = { typeName: 'Chat', nodeId, filter: {} };
      const list = B.client.resources.subscribeCurrent(held);
      closers.push(() => list[Symbol.dispose]());
      await list.ready;
      const raw = { typeName: 'Chat', nodeId, filter: {}, allowScan: true };
      const refusal = refusalOf(await syncOne(raw, moment), canonicalQueryHash(raw));
      assert.ok(refusal, 'a batch naming a query with no clause must be refused');
      assert.match(refusal.message, /'meta\.latest': true/, `the refusal must say the filter holds the clause: ${refusal.message}`);
      const cFrames = (await C()).frames;
      // Counted by position in C's log, not by time: the batch's own answer can be recorded in the
      // same millisecond the commit starts.
      const from = cFrames.length;
      const id = crypto.randomUUID();
      await create(id, nodeId, `noclause-2-${tag}`);
      // B's batch for its own list at the node is the barrier: the commit sends its message to
      // B and to C together, and B's batch answers only after B's message arrived.
      await until(10_000, () => bChats()[id] !== undefined, "tab B's batch to bring the commit's Chat");
      await new Promise((r) => setTimeout(r, 500));
      const messages = cFrames.slice(from).filter((frame) => frame.includes('handlePush')).length;
      assert.equal(messages, 0, `the commit must send C, which holds nothing, no message, and sent ${messages}`);
    });

    // ── LIMB 10: the clause must hold the value true ─────────────────────────────────────────
    // Mutation: the refusal tests only that the key is present.
    await limb("limb 10 — a batch whose filter holds 'meta.latest': false is refused the same way", async () => {
      const { nodeId, moment } = await twoSmall('latestfalse');
      const raw = { typeName: 'Chat', nodeId, filter: { 'meta.latest': false }, allowScan: true };
      const refusal = refusalOf(await syncOne(raw, moment), canonicalQueryHash(raw));
      assert.ok(refusal, "a batch naming 'meta.latest': false must be refused");
      assert.match(refusal.message, /'meta\.latest': true/, `the refusal must say the filter holds the clause: ${refusal.message}`);
    });

    // ── LIMB 11: the roster names the list's subscribers ─────────────────────────────────────
    // Mutation: the roster hashes the descriptor as the page gave it.
    await limb("limb 11 — a roster opened on a list's descriptor lists tab B", async () => {
      const { nodeId } = await twoSmall('roster');
      const query = { typeName: 'Chat', nodeId, filter: {} };
      const list = B.client.resources.subscribeCurrent(query);
      closers.push(() => list[Symbol.dispose]());
      await list.ready;
      const roster = owner.client.subscribeCurrentSubscribers(query);
      closers.push(() => roster[Symbol.dispose]());
      // No wait on `ready`: a roster keyed by a hash the Client does not hold never settles it.
      await until(10_000, () => roster.subscribers.some((s) => s.sub === owner.sub), "the roster to list B's owner").catch(() => {});
      assert.ok(roster.subscribers.some((s) => s.sub === owner.sub), `the roster must list B, which holds the list, and lists ${roster.subscribers.length} subscribers`);
    });

    /** A node holding a Chat updated once and a Chat deleted, for the pairs' limbs. */
    const keptAndGone = async (label: string): Promise<{ nodeId: string; kept: string; gone: string }> => {
      const nodeId = await node(label);
      const [kept, gone] = sortedIds(2);
      const vk = await create(kept, nodeId, `${label}-kept-${tag}`);
      await commit({ [kept]: { op: 'update', typeName: 'Chat', ifUnchangedSince: vk, value: { title: `${label}-kept2-${tag}` } } });
      await deletedChat(nodeId, `${label}-gone-${tag}`, gone);
      return { nodeId, kept, gone };
    };

    // ── LIMB 12: the current and the deleted pair refuse what the other answers ──────────────
    // Mutation: the latest pair's entry refuses `meta.deleted` too.
    await limb("limb 12 — queryCurrent with 'meta.deleted': true is refused naming queryDeleted, and queryLatest answers it", async () => {
      const { nodeId, gone } = await keptAndGone('pairs');
      const asked = { typeName: 'Chat', nodeId, filter: { 'meta.deleted': true } };
      const refused = await settle(() => pageOf('queryCurrent', asked));
      assert.ok('error' in refused, "queryCurrent naming 'meta.deleted' must be refused");
      assert.equal(refused.error.name, 'QueryError', `the refusal must be a QueryError, and is ${refused.error.name}: ${refused.error.message}`);
      assert.match(refused.error.message, /queryDeleted/, `the refusal must name queryDeleted: ${refused.error.message}`);
      const answered = await settle(() => pageOf('queryLatest', asked));
      assert.ok(!('error' in answered), `queryLatest naming 'meta.deleted' must be answered, and was refused: ${'error' in answered ? answered.error.message : ''}`);
      assert.deepEqual(idsOf(answered.value.snapshots), [gone], 'queryLatest with meta.deleted true must answer the deleted Chat alone');
    });

    // ── LIMB 13: the latest pair is querySnapshots with its clause written in ────────────────
    // Mutation: the latest pair's entry adds `'meta.deleted': false`.
    await limb("limb 13 — queryLatest answered what querySnapshots answers with 'meta.latest': true", async () => {
      const { nodeId, gone } = await keptAndGone('latest');
      const rows = (p: QueryPage) => p.snapshots.map((s) => `${s.resourceId}@${s.meta.validFrom}`).sort();
      const latest = await pageOf('queryLatest', { typeName: 'Chat', nodeId });
      const snapshots = await pageOf('querySnapshots', { typeName: 'Chat', nodeId, filter: { 'meta.latest': true } });
      assert.ok(idsOf(snapshots.snapshots).includes(gone), "fixture guard: querySnapshots with 'meta.latest': true must hold the tombstone");
      assert.deepEqual(rows(latest), rows(snapshots), "queryLatest must answer what querySnapshots answers with 'meta.latest': true, tombstone included");
    });

    // ── LIMB 14: a delete between two pages of queryDeleted ──────────────────────────────────
    // Mutation: a later page carries a tombstone written after its read began.
    await limb('limb 14 — a Chat deleted between two pages of queryDeleted is in no page of it', async () => {
      const nodeId = await node('deleted');
      // The page's order is by id, so `late` sorts last, where a later page that read it would carry it.
      const [g1, g2, late] = sortedIds(3);
      for (const id of [g1, g2]) await deletedChat(nodeId, big(`${id.slice(0, 4)}-${tag}`), id);
      const vl = await create(late, nodeId, big(`late-${tag}`));
      const pages = await readPages('queryDeleted', { typeName: 'Chat', nodeId }, async () => {
        await commit({ [late]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: vl } });
      });
      assert.deepEqual(idsOf(pages[0].snapshots), [g1], 'fixture guard: the first page must carry the first tombstone alone');
      const all = pages.flatMap((p) => idsOf(p.snapshots));
      assert.ok(all.includes(g2), 'fixture guard: a later page must carry the second tombstone');
      assert.ok(!all.includes(late), 'no page may carry a tombstone written after the read began');
    });

    // ── LIMB 15: a moved Chat's snapshots under each node, and every snapshot by its id ──────
    // Mutation: the engine tests a row against its resource's latest node.
    // Mutation: the cursor leaves out `validFrom`.
    await limb("limb 15 — a moved Chat answered its snapshots from each side of the move, and { resourceId } answered all four once", async () => {
      const top = await node('movetop');
      const from = await node('movefrom', top);
      const to = await node('moveto', top);
      const moved = crypto.randomUUID();
      // Each version's title passes half a page, so each snapshot fills a page of its own.
      const v1 = await create(moved, from, big(`m1-${tag}`));
      const v2 = validFromOf(await commit({ [moved]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v1, value: { title: big(`m2-${tag}`) } } }), moved);
      const v3 = validFromOf(await commit({ [moved]: { op: 'move', typeName: 'Chat', ifUnchangedSince: v2, nodeId: to } }), moved);
      await commit({ [moved]: { op: 'update', typeName: 'Chat', ifUnchangedSince: v3, value: { title: big(`m4-${tag}`) } } });
      const titles = (pages: QueryPage[]) => pages.flatMap((p) => p.snapshots).map((s) => tagOf(s.value.title));
      const byId = (nodeId: string) => readPages('querySnapshots', { typeName: 'Chat', nodeId, filter: { resourceId: moved } });
      const all = await byId(top);
      // The guard reads the first page alone, since a cursor that loses snapshots also shortens the read.
      assert.equal(all[0].snapshots.length, 1, `fixture guard: each snapshot must fill a page of its own, and the first page held ${all[0].snapshots.length}`);
      assert.deepEqual(titles(all).sort(), [`m1-${tag}`, `m2-${tag}`, `m2-${tag}`, `m4-${tag}`].sort(),
        `{ resourceId } must answer each of the four snapshots once: ${JSON.stringify(titles(all))}`);
      assert.deepEqual(titles(await byId(from)).sort(), [`m1-${tag}`, `m2-${tag}`].sort(), 'the node it left must answer the two snapshots written there');
      assert.deepEqual(titles(await byId(to)).sort(), [`m2-${tag}`, `m4-${tag}`].sort(), 'the node it went to must answer the move and the version after it');
    });

    // ── LIMB 16: a tab's latest list hears a delete with the tombstone's validTo ─────────────
    // Mutation: a tombstone read as its resource's latest takes the end of time as its validTo.
    await limb("limb 16 — tab B's subscribeLatest heard a delete with the tombstone's validTo", async () => {
      const { nodeId, ids, moment: created } = await twoSmall('validto');
      const list = B.client.resources.subscribeLatest({ typeName: 'Chat', nodeId });
      closers.push(() => list[Symbol.dispose]());
      await list.ready;
      const before = bChats()[ids[1]];
      assert.equal(before?.meta?.validTo, END_OF_TIME, `fixture guard: B must hold the Chat as current first: ${JSON.stringify(before?.meta)}`);
      const deletedAt = Date.now();
      const moment = validFromOf(await commit({ [ids[1]]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: created } }), ids[1]);
      await until(15_000, () => bChats()[ids[1]]?.meta?.deleted === true, "tab B to hold the Chat's tombstone");
      assert.ok(sent.filter((s) => s.kind === 'sync' && s.at >= deletedAt).length > 0, 'fixture guard: B must hear the delete through a batch');
      assert.equal(bChats()[ids[1]]?.meta?.validTo, moment, `B's copy must carry the tombstone's validTo, the delete's moment, and carries ${bChats()[ids[1]]?.meta?.validTo}`);
    });

    /** A transaction through the member a Client calls, so its answer is the host's own. */
    const raw = (ops: Record<string, unknown>): Promise<TransactionResult> =>
      owner.client.lmz.callAsync('GALAXY', SCOPE, owner.client.ctn<Galaxy>().resources.transaction(VERSION, ops as Record<string, OperationDescriptor>)) as Promise<TransactionResult>;
    /** Asserts that `what` was refused with an `InvalidArgumentError` whose message matches `says`. */
    const refusedWith = (settled: Settled<TransactionResult>, what: string, says: RegExp): void => {
      assert.ok('error' in settled, `${what} must be refused, and was answered ${JSON.stringify('value' in settled ? settled.value : '')}`);
      assert.equal(settled.error.name, 'InvalidArgumentError', `the refusal of ${what} must be an InvalidArgumentError, and is ${settled.error.name}: ${settled.error.message}`);
      assert.match(settled.error.message, says, `the refusal of ${what} must match ${says}: ${settled.error.message}`);
    };
    /** Every snapshot of one Chat, oldest first, read by its id. */
    const historyOf = (nodeId: string, id: string, filter: Record<string, unknown> = {}): Promise<QueryPage> =>
      pageOf('querySnapshots', { typeName: 'Chat', nodeId, filter: { resourceId: id, ...filter } });

    // ── LIMB 17: an undelete between two pages of queryDeleted ───────────────────────────────
    // Mutation: the second pass skips a resource whose latest row an undelete wrote.
    await limb('limb 17 — a Chat undeleted between two pages of queryDeleted is in the later page, as its tombstone', async () => {
      const nodeId = await node('undeleted');
      // The page's order is by id, so the Chat undeleted between the pages sorts last.
      const [first, back] = sortedIds(2);
      await deletedChat(nodeId, big(`${first.slice(0, 4)}-${tag}`), first);
      const { tombstone } = await deletedChat(nodeId, big(`${back.slice(0, 4)}-${tag}`), back);
      const pages = await readPages('queryDeleted', { typeName: 'Chat', nodeId }, async () => {
        await commit({ [back]: { op: 'undelete', typeName: 'Chat', ifUnchangedSince: tombstone } });
      });
      assert.deepEqual(idsOf(pages[0].snapshots), [first], 'fixture guard: the first page must carry the first tombstone alone');
      const got = pages.slice(1).flatMap((p) => p.snapshots).filter((s) => s.resourceId === back);
      assert.equal(got.length, 1, `the later pages must carry the undeleted Chat once, and carried it ${got.length} times`);
      assert.deepEqual([got[0].meta.validFrom, got[0].meta.validTo, got[0].meta.deleted, got[0].meta.latest], [tombstone, tombstone, true, true],
        `the later page must carry the tombstone as it stood when the read began: ${JSON.stringify(got[0].meta)}`);
    });

    // ── LIMB 18: an undeleted Chat's snapshots ───────────────────────────────────────────────
    // Mutation: the undelete leaves the tombstone's `latest` at 1.
    await limb("limb 18 — an undeleted Chat answered three snapshots by its id, and the first two with 'meta.latest': false", async () => {
      const nodeId = await node('history');
      const { id, made, tombstone: gone } = await deletedChat(nodeId, `history-${tag}`);
      const back = validFromOf(await commit({ [id]: { op: 'undelete', typeName: 'Chat', ifUnchangedSince: gone, value: { title: `history-back-${tag}` } } }), id);
      const rows = (page: QueryPage) => page.snapshots.map((s) => [s.meta.validFrom, s.meta.validTo, s.meta.deleted, s.meta.latest]);
      const all = rows(await historyOf(nodeId, id));
      assert.deepEqual(all, [[made, gone, false, false], [gone, gone, true, false], [back, END_OF_TIME, false, true]],
        `the three snapshots must carry validFrom, validTo, deleted and latest as the table gives: ${JSON.stringify(all)}`);
      const past = rows(await historyOf(nodeId, id, { 'meta.latest': false }));
      assert.deepEqual(past, all.slice(0, 2), `with 'meta.latest': false the read must answer the first two: ${JSON.stringify(past)}`);
    });

    // ── LIMB 19: each op answers a deleted or a current resource as its name says ────────────
    const opsNode = await node('ops');
    // Mutation: `update` skips the test of a deleted resource → the update commits.
    await limb('limb 19 — an update of a deleted Chat answered deleted', async () => {
      const { id, tombstone } = await deletedChat(opsNode, `ops-update-${tag}`);
      const answer = await raw({ [id]: { op: 'update', ifUnchangedSince: tombstone, value: { title: `ops-update2-${tag}` } } });
      assert.deepEqual((answer as { errors?: unknown }).errors, { [id]: { type: 'deleted' } }, `an update of a deleted Chat must answer deleted: ${JSON.stringify(answer)}`);
    });
    // Mutation: `undelete` skips the test of a current resource → the undelete commits.
    await limb('limb 19 — an undelete of a current Chat was refused', async () => {
      const id = crypto.randomUUID();
      const made = await create(id, opsNode, `ops-current-${tag}`);
      refusedWith(await settle(() => raw({ [id]: { op: 'undelete', ifUnchangedSince: made } })), 'an undelete of a current Chat', /is not deleted/);
    });
    // Mutation: `#refusePlatformTypes` lets an undelete of `_OrgNode` through.
    await limb('limb 19 — an undelete of a deleted tree node was refused, naming orgTree.undeleteNode', async () => {
      const doomed = await node('doomed', opsNode);
      await owner.client.orgTree.deleteNode(doomed);
      const tombstone = await owner.client.resources.read('_OrgNode', doomed);
      assert.equal(tombstone?.meta.deleted, true, `fixture guard: the node must be deleted: ${JSON.stringify(tombstone?.meta)}`);
      refusedWith(await settle(() => raw({ [doomed]: { op: 'undelete', ifUnchangedSince: tombstone!.meta.validFrom } })),
        'an undelete of a tree node', /orgTree\.undeleteNode/);
    });
    // Mutation: `#successorOf` stops at the gap → the repeat is refused as a conflict.
    await limb('limb 19 — one undelete sent twice committed once', async () => {
      const { id, tombstone } = await deletedChat(opsNode, `ops-twice-${tag}`);
      const undelete = { [id]: { op: 'undelete', ifUnchangedSince: tombstone } };
      const first = await raw(undelete);
      assert.equal(first.ok, true, `fixture guard: the first undelete must commit: ${JSON.stringify(first)}`);
      const second = await raw(structuredClone(undelete));
      assert.deepEqual(second, first, `the repeat must be answered as its first attempt was: ${JSON.stringify(second)}`);
      const written = (await historyOf(opsNode, id)).snapshots.length;
      assert.equal(written, 3, `the two sends must write one undelete, so the Chat holds three snapshots, and holds ${written}`);
    });
    // Mutation: `assertOpFields` keeps `put` as a second name for `update`.
    await limb("limb 19 — { op: 'put' } was refused as an op the host does not know, and wrote nothing", async () => {
      const id = crypto.randomUUID();
      const made = await create(id, opsNode, `ops-put-${tag}`);
      refusedWith(await settle(() => raw({ [id]: { op: 'put', ifUnchangedSince: made, value: { title: `ops-put2-${tag}` } } })),
        "{ op: 'put' }", /^Unknown op 'put'/);
      const written = (await historyOf(opsNode, id)).snapshots.length;
      assert.equal(written, 1, `the refused put must write nothing, and the Chat holds ${written} snapshots`);
    });

    if (failures.length > 0) throw new Error(`one-engine-answers-every-call failed:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
