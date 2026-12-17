/**
 * **One engine answers a read as of the moment it began, and a filter names any path of a row** — on
 * a running Galaxy, with a real owner.
 *
 * The owner writes the app's `Chat`s. Each title of a read that limbs 1 to 5 page through is longer
 * than half of `QUERY_PAGE_BYTES`, so each page carries one Chat. A push about such a Chat passes
 * `PUSH_BYTES` and carries moments alone, so a tab hears of it by catching up. The scenario reads a
 * list one page at a time through the member a Client calls, `ctn<Galaxy>().resources.query(version,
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
 *     the second pass finds the version the read began with by a strict `#latestBefore`.*
 *  2. **Tab B holds `u`'s new title, by catching up.** *Reds if the Client's catch-up names its query
 *     as the page gave it, without its clause, which the host refuses.*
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
 *  9. **A catch-up whose filter does not hold `'meta.latest': true` is refused, and opens no
 *     subscription.** B names a Chat query with no clause and `allowScan: true`, so the index rule
 *     does not refuse it first. The next commit at its node sends B nothing under that query's hash.
 *     *Reds if `doCatchUp` drops the refusal.*
 * 10. **A catch-up whose filter holds `'meta.latest': false` is refused the same way.** *Reds if the
 *     refusal tests only that the key is present.*
 * 11. **A roster opened on a list's descriptor lists tab B, which holds the list.** *Reds if the
 *     roster hashes the descriptor as the page gave it.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy.
 */
import assert from 'node:assert/strict';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import { canonicalQueryHash, END_OF_TIME, PUSH_BYTES, QUERY_PAGE_BYTES, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources/client';
import type { CatchUpPage, QueryDescriptor, QueryPage } from '@lumenize/resources/client';
import { GatewayMessageType } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { socketFor, type SocketLog } from '../lib/socket-stand-in';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's resources, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

const VERSION = CHAT_MESSAGE_ONTOLOGY_VERSION;
/** A title's length past half a page, so two Chats never share a page. Kept near the half so a
 *  frame carrying one stays near 1 MB. */
const HALF_PAGE = QUERY_PAGE_BYTES / 2 + 100;
assert.ok(HALF_PAGE > PUSH_BYTES, 'fixture guard: a push about a big Chat must carry moments alone');

/** One frame tab B sent: a call, with what it calls. */
interface Sent { at: number; kind: 'catchUp' | 'other'; text: string }
/** One frame tab B received, when it reached the Client. */
interface Received { at: number; text: string }
type Settled<T> = { value: T } | { error: Error };
type ChatSnapshot = QueryPage['snapshots'][number];
type StoreEntry = { value?: { title?: string } };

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
    const log: SocketLog = { statuses: [], holdMs: 0 };
    const sent: Sent[] = [];
    const received: Received[] = [];
    log.onSend = (text) => {
      const frame = parse(text);
      if (frame?.type !== GatewayMessageType.CALL) return;
      sent.push({ at: Date.now(), kind: JSON.stringify(frame.chain).includes('"catchUp"') ? 'catchUp' : 'other', text });
    };
    log.onReceive = (text) => { received.push({ at: Date.now(), text }); };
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
    const create = async (id: string, nodeId: string, title: string): Promise<string> =>
      ((await commit({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } })).resources[id] as { validFrom: string }).validFrom;
    const node = async (label: string, parent: string = ROOT_NODE_ID, id: Uuid = crypto.randomUUID()): Promise<string> => {
      await owner.client.orgTree.ensureNode(id, parent, `engine-${label}-${tag}`, label);
      return id;
    };
    /** One page of a read, through the member a Client calls. */
    const page = (query: QueryDescriptor, cursor?: string): Promise<QueryPage> =>
      owner.client.lmz.callAsync('GALAXY', SCOPE, owner.client.ctn<Galaxy>().resources.query(VERSION, query, cursor)) as Promise<QueryPage>;
    /** Every page of a read, running `between` after the first. */
    const readPages = async (query: QueryDescriptor, between?: () => Promise<void>): Promise<QueryPage[]> => {
      const pages = [await page(query)];
      await between?.();
      while (pages.at(-1)!.cursor !== undefined) {
        assert.ok(pages.length < 20, 'a read did not end within 20 pages');
        pages.push(await page(query, pages.at(-1)!.cursor));
      }
      return pages;
    };
    /** B's raw catch-up, through the member its Client calls. */
    const catchUp = (query: QueryDescriptor, moment?: string): Promise<CatchUpPage> =>
      B.client.lmz.callAsync('GALAXY', SCOPE, B.client.ctn<Galaxy>().resources.catchUp(VERSION, [{ query, ...(moment ? { moment } : {}) }])) as Promise<CatchUpPage>;
    /** A node holding two small Chats, for a limb that reads no page boundary. */
    const twoSmall = async (label: string): Promise<{ nodeId: string; ids: string[]; moment: string }> => {
      const nodeId = await node(label);
      const ids = sortedIds(2);
      await create(ids[0], nodeId, `${label}-0-${tag}`);
      return { nodeId, ids, moment: await create(ids[1], nodeId, `${label}-1-${tag}`) };
    };
    const refusalOf = (answer: CatchUpPage, hash: string): Error | undefined => {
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
      const bList = B.client.resources.subscribeQuery(list);
      closers.push(() => bList[Symbol.dispose]());
      await bList.ready;
      let updatedAt = 0;
      const pages = await readPages(list, async () => {
        updatedAt = Date.now();
        await commit({ [u]: { op: 'put', typeName: 'Chat', ifUnchangedSince: vu, value: { title: big(`u2-${tag}`) } } });
        await commit({ [d]: { op: 'delete', typeName: 'Chat', ifUnchangedSince: vd } });
        // B catches up before `n` is written, so no catch-up of B's carries two big Chats.
        await until(15_000, () => tagOf(bChats()[u]?.value?.title) === `u2-${tag}`, "tab B to hold u's new title").catch(() => {});
        await create(n, listNode, big(`n-${tag}`));
      });
      return {
        pages, vu,
        later: pages.slice(1).flatMap((p) => p.snapshots),
        bHeld: tagOf(bChats()[u]?.value?.title),
        bCatchUps: sent.filter((s) => s.kind === 'catchUp' && s.at >= updatedAt).length,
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
    // Mutation: the second pass calls `#latestBefore` without `through`.
    await limb('limb 1 — a Chat updated between two pages arrives as the read began', async () => {
      const r = read();
      const got = r.later.filter((s) => s.resourceId === u);
      assert.equal(got.length, 1, `the later pages must carry u once, and carried it ${got.length} times`);
      assert.equal(tagOf(got[0].value.title), `u-${tag}`, `the later page must carry u's earlier title, and carried ${tagOf(got[0].value.title)}`);
      assert.equal(got[0].meta.validFrom, r.vu, 'u must arrive at the version the read began with');
      assert.equal(got[0].meta.validTo, END_OF_TIME, `u's validTo must be the end of time as the read began, and is ${got[0].meta.validTo}`);
      assert.equal(got[0].meta.latest, true, `u must arrive as the latest snapshot as the read began, and arrived with latest ${got[0].meta.latest}`);
    });

    // ── LIMB 2: a second tab catches up to the update ────────────────────────────────────────
    // Mutation: the Client's catch-up names the query as the page gave it, without its clause.
    await limb('limb 2 — tab B holds the updated title, by catching up', async () => {
      const r = read();
      assert.ok(r.bCatchUps > 0, "fixture guard: B must catch up after the update, whose push carries moments alone");
      assert.equal(r.bHeld, `u2-${tag}`, `B must hold u's new title after catching up, and holds ${r.bHeld}`);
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
      const pages = await readPages({ typeName: 'Chat', nodeId: top, filter: {} }, async () => {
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
      const list = B.client.resources.subscribeQuery({ typeName: 'Chat', nodeId });
      closers.push(() => list[Symbol.dispose]());
      const ready = await settle(() => list.ready);
      assert.ok(!('error' in ready), `a list with no filter must be answered, and was refused: ${'error' in ready ? ready.error.message : ''}`);
      assert.deepEqual([...(list.resourceIds ?? [])].sort(), ids, `a list with no filter must hold both Chats, and holds ${(list.resourceIds ?? []).length}`);
    });

    // ── LIMB 7: a filter on resourceId reads the table's key ─────────────────────────────────
    // Mutation: the primary key serves no filter.
    await limb('limb 7 — a filter on resourceId answers one Chat with no allowScan', async () => {
      const { nodeId, ids } = await twoSmall('byid');
      const answer = await settle(() => page({ typeName: 'Chat', nodeId, filter: { resourceId: ids[1] } }));
      assert.ok(!('error' in answer), `a filter on resourceId must be answered, and was refused: ${'error' in answer ? answer.error.message : ''}`);
      assert.deepEqual(idsOf(answer.value.snapshots), [ids[1]], 'a filter on resourceId must answer the one Chat it names');
    });

    // ── LIMB 8: a clause key anywhere in the filter is refused ───────────────────────────────
    // Mutation: the entry checks only the filter's top level.
    await limb("limb 8 — 'meta.deleted' inside $or is refused, naming queryDeleted", async () => {
      const { nodeId } = await twoSmall('or');
      const answer = await settle(() => page({ typeName: 'Chat', nodeId, filter: { $or: [{ 'meta.deleted': true }, { 'value.title': 'x' }] } } as never));
      assert.ok('error' in answer, `a filter naming meta.deleted inside $or must be refused, and was answered with ${'value' in answer ? answer.value.snapshots.length : 0} Chats`);
      assert.equal(answer.error.name, 'QueryError', `the refusal must be a QueryError, and is ${answer.error.name}: ${answer.error.message}`);
      assert.match(answer.error.message, /queryDeleted/, `the refusal must name queryDeleted: ${answer.error.message}`);
    });

    // ── LIMB 9: a catch-up names its query as its subscription stored it ─────────────────────
    // Mutation: `doCatchUp` drops the refusal.
    await limb("limb 9 — a catch-up without 'meta.latest': true is refused, and opens no subscription", async () => {
      const { nodeId, moment } = await twoSmall('noclause');
      const held = { typeName: 'Chat', nodeId, filter: {} };
      const list = B.client.resources.subscribeQuery(held);
      closers.push(() => list[Symbol.dispose]());
      await list.ready;
      const raw = { typeName: 'Chat', nodeId, filter: {}, allowScan: true };
      const rawHash = canonicalQueryHash(raw);
      const storedHash = storedHashOf('current', held);
      const refusal = refusalOf(await catchUp(raw, moment), rawHash);
      assert.ok(refusal, 'a catch-up naming a query with no clause must be refused');
      assert.match(refusal.message, /'meta\.latest': true/, `the refusal must say the filter holds the clause: ${refusal.message}`);
      // Counted by position in B's log, not by time: the catch-up's own answer, which names the
      // refused hash, can be recorded in the same millisecond the commit starts.
      const from = received.length;
      await create(crypto.randomUUID(), nodeId, `noclause-2-${tag}`);
      // The push to B's own list at the node is the barrier: once it arrives, a push under the
      // raw query's hash would have come with it.
      await until(10_000, () => received.slice(from).some((r) => r.text.includes('handlePush') && r.text.includes(storedHash)), "the push to B's list for the commit");
      await new Promise((r) => setTimeout(r, 500));
      const underRaw = received.slice(from).filter((r) => r.text.includes(rawHash)).length;
      assert.equal(underRaw, 0, `the commit must send B nothing under the refused query's hash, and sent ${underRaw} frames`);
    });

    // ── LIMB 10: the clause must hold the value true ─────────────────────────────────────────
    // Mutation: the refusal tests only that the key is present.
    await limb("limb 10 — a catch-up whose filter holds 'meta.latest': false is refused the same way", async () => {
      const { nodeId, moment } = await twoSmall('latestfalse');
      const raw = { typeName: 'Chat', nodeId, filter: { 'meta.latest': false }, allowScan: true };
      const refusal = refusalOf(await catchUp(raw, moment), canonicalQueryHash(raw));
      assert.ok(refusal, "a catch-up naming 'meta.latest': false must be refused");
      assert.match(refusal.message, /'meta\.latest': true/, `the refusal must say the filter holds the clause: ${refusal.message}`);
    });

    // ── LIMB 11: the roster names the list's subscribers ─────────────────────────────────────
    // Mutation: the roster hashes the descriptor as the page gave it.
    await limb("limb 11 — a roster opened on a list's descriptor lists tab B", async () => {
      const { nodeId } = await twoSmall('roster');
      const query = { typeName: 'Chat', nodeId, filter: {} };
      const list = B.client.resources.subscribeQuery(query);
      closers.push(() => list[Symbol.dispose]());
      await list.ready;
      const roster = owner.client.subscribeQuerySubscribers(query);
      closers.push(() => roster[Symbol.dispose]());
      // No wait on `ready`: a roster keyed by a hash the Client does not hold never settles it.
      await until(10_000, () => roster.subscribers.some((s) => s.sub === owner.sub), "the roster to list B's owner").catch(() => {});
      assert.ok(roster.subscribers.some((s) => s.sub === owner.sub), `the roster must list B, which holds the list, and lists ${roster.subscribers.length} subscribers`);
    });

    if (failures.length > 0) throw new Error(`one-engine-answers-every-call failed:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
