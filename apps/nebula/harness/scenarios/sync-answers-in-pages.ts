/**
 * **A batch answers what a tab holds at its host in pages, as of one end moment, and sends each
 * value only where the caller may read it** — on a running Galaxy, with a real owner and a member
 * she invited.
 *
 * Alice is the member. She holds `read` at each node a limb grants her, and none at `finance`.
 * Each limb makes nodes of its own, so a grant one limb removes changes no other limb. The owner
 * writes the app's `Chat`s. A big Chat's title fills three eighths of `SYNC_PAGE_BYTES`, so two
 * share a page and a third passes it. No Client sends a batch yet, so alice's calls are raw:
 * `ctn<Galaxy>().resources.sync(version, request)`, through her Client's `lmz.callAsync`. A
 * batch's first call takes the host's latest moment as its end moment, and each later call names
 * it with the cursor the last page handed back. A later call made here with a cursor written by
 * hand stands for a forged one.
 *
 *  1. **A batch of mixed changes.** Alice holds a list at a node and `d1` by id. `d1` changes several
 *     times, as does `d3` in the list, and three big Chats fill two pages. `d1` and `d3` each come
 *     once, as one patch, and every page names one end moment. *Reds if a resource is sent at each
 *     of its writes.*
 *  2. **A page ends among one moment's writes.** One transaction writes three big Chats, and the
 *     second page starts after the last write the first read. *Reds if the cursor hands back the
 *     moment alone.*
 *  3. **The moved part.** A node holding three big Chats moves under the list's node. They come in
 *     order of id, each whole, over two pages, and the list's entry names them entered. *Reds if a
 *     query whose moved resources pass the page is read whole.*
 *  4. **A grant removed between pages.** The page after the removal answers the list denied.
 *     *Reds if grants are checked on the first page alone.*
 *  5. **A commit between pages is not on them.** After page 1 a commit changes a Chat page 1 sent
 *     and the one page 2 sends, and a node moves under the list's node. Page 2 answers as of the
 *     end moment. *Reds if page 2 reads at the host's latest moment.*
 *  6. **A made-up end moment.** A call naming an end moment from before a removal of `read` is
 *     answered denied. *Reds if grants are checked on the first page alone, as limb 4 does.*
 *  7. **The call's bounds, one call each.** An end moment later than the host's latest is refused,
 *     as are one earlier than the tab's moment, a call with no list and a call with a version no
 *     host runs. *Each reds when its own bound goes.*
 *  8. **A version gate on a later page.** A later call with no version names the app's `Chat`, and
 *     that entry is refused while the call answers the rest. *Reds if the gate runs on the first
 *     page alone.*
 *  9. **A Chat that leaves for a node alice cannot read** comes as an id in the list's `left`, with
 *     no value. *Reds if a resource a held query held at either end is sent its net change.*
 * 10. **A held by-id Chat whose `read` is removed** is answered `deniedNodes`, with no value newer
 *     than the removal, and its row is gone. *Reds if the by-id part skips the check.*
 * 11. **A refused-write id at a node alice cannot read** is answered denied, with no value. *Reds
 *     if the check skips refused-write ids.*
 * 12. **A Chat that enters through the moved part under a node alice cannot read** is not sent.
 *     The node sat under the list's node at the end moment and has since moved to `finance`. *Reds
 *     if the moved part reads the tree at the end moment and keeps a node that has since left
 *     the list's node where alice no longer reads it.*
 * 13. **A made-up tab moment.** A call names the moment `d2` was written at `finance`, and `d2` is
 *     at a node alice reads now. `d2` comes whole, never as a patch from its `finance` version.
 *     *Reds if a patch's base is not checked.*
 * 14. **Rows.** A first call naming two Chats by id, where the host holds rows for three, leaves
 *     two. A commit to the third then sends alice no message. The barrier is a later commit to a
 *     held Chat: its message arrives with no frame for the first commit ahead of it, since one host
 *     sends on one socket in order. *Reds if the first page removes no row.*
 * 15. **A roster.** A batch that drops a list sends the owner, who watches that list's roster, the
 *     roster without alice. *Reds if the roster is not sent on a removal.*
 * 16. **A resource by id is read by key.** A batch holding only one Chat reads a handful of rows,
 *     though 1,000 Chats were written in its span, which `sync answered`'s `rowsRead` shows. *Reds
 *     if it is read from the timeline with the queries.*
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. `needsContainer = false`: the chat's types arrive with the Galaxy. It
 * invites a member, which a leased app's reset would leave behind, so it works in the run's shared
 * app, as `client-outcome` does, on nodes of its own.
 */
import assert from 'node:assert/strict';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { canonicalQueryHash, ROOT_NODE_ID, storedFormOf, SYNC_PAGE_BYTES } from '@lumenize/resources/client';
import type { QueryDescriptor, SyncPage, SyncRequest, SyncSubscription } from '@lumenize/resources/client';
import type { TransactionOutcome } from '@lumenize/resources/frontend';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { sharedApp } from '../lib/shared-app';
import { acceptInviteAndLogin, refreshAccessToken } from '../../test/lib/email-login';
import { recordingSocket } from '../lib/socket-stand-in';
import { clientIdIn, debugLines, waitForDebugLines } from '../lib/stdio';

export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula.Resources.sync' };

const VERSION = CHAT_MESSAGE_ONTOLOGY_VERSION;
/** A title three eighths of a page long, so two big Chats share a page and a third passes it. */
const BIG = Math.floor((SYNC_PAGE_BYTES * 3) / 8);
assert.ok(2 * BIG < SYNC_PAGE_BYTES && 3 * BIG > SYNC_PAGE_BYTES, 'fixture guard: two big Chats must fit a page, and three must not');
assert.ok(BIG < 1_900_000, 'fixture guard: a big Chat must stay under a Durable Object\'s 2 MB row');
/** A cursor written by hand, which a later call carries in place of one a page handed back. */
const FORGED_CURSOR = JSON.stringify({ page: 1, part: 'byId' });
/** A moment no host has reached. */
const FAR_FUTURE = '9998-01-01T00:00:00.000Z';

type Uuid = ReturnType<typeof crypto.randomUUID>;
type Entry = SyncPage['resources'][string];
type QueryEntry = SyncPage['queries'][string];

/** A title of `BIG` characters after its tag, so a failure prints the tag alone. */
const big = (tag: string): string => `${tag}:${'x'.repeat(BIG)}`;
const tagOf = (title: unknown): string => (typeof title === 'string' && title.includes(':') ? title.slice(0, title.indexOf(':')) : String(title));
const sortedIds = (count: number): Uuid[] => Array.from({ length: count }, () => crypto.randomUUID()).sort();
/** What a failure prints of a page, with each value's title cut to its tag. */
const brief = (page: SyncPage): string => JSON.stringify(page, (key, value) => (key === 'title' ? tagOf(value) : value)).slice(0, 600);

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The list a tab holds of the Chats at `nodeId`, in the form its subscription stores it. */
const list = (nodeId: string): QueryDescriptor => storedFormOf('current', { typeName: 'Chat', nodeId, filter: {} });
const hashOf = (nodeId: string): string => canonicalQueryHash(list(nodeId));

/** Each page's entry for one resource, with the index of its page. */
function resourceEntries(pages: SyncPage[], resourceId: string): Array<{ page: number; entry: Entry }> {
  return pages.flatMap((p, page) => (resourceId in p.resources ? [{ page, entry: p.resources[resourceId]! }] : []));
}
/** The ids a list's entries name entered or left, over every page, in order. */
function named(pages: SyncPage[], queryHash: string, key: 'entered' | 'left'): string[] {
  return pages.flatMap((p) => ((p.queries[queryHash] as { entered?: string[]; left?: string[] } | undefined)?.[key] ?? []));
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await sharedApp(stack, testToken);
  const SCOPE = app.galaxy;
  const owner = await connectDriver(stack, { scope: SCOPE, email: app.ownerEmail });
  let alice: Driver | undefined;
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

    // ── What each limb uses ──────────────────────────────────────────────────────────────────
    const commit = async (ops: Record<string, unknown>): Promise<TransactionOutcome> => {
      const outcome = await owner.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write of the owner's did not commit: ${JSON.stringify(outcome).slice(0, 300)}`);
      return outcome;
    };
    const validFromOf = (outcome: TransactionOutcome, id: string): string => (outcome.resources[id] as { validFrom: string }).validFrom;
    const create = async (id: string, nodeId: string, title: string): Promise<string> =>
      validFromOf(await commit({ [id]: { op: 'create', typeName: 'Chat', nodeId, value: { title } } }), id);
    const update = async (id: string, since: string, title: string): Promise<string> =>
      validFromOf(await commit({ [id]: { op: 'update', typeName: 'Chat', ifUnchangedSince: since, value: { title } } }), id);
    const move = async (id: string, since: string, nodeId: string): Promise<string> =>
      validFromOf(await commit({ [id]: { op: 'move', typeName: 'Chat', nodeId, ifUnchangedSince: since } }), id);
    /** A moment the host wrote just now, from a Chat of its own at `finance`. */
    const aMoment = async (): Promise<string> => create(crypto.randomUUID(), finance, 'a moment');
    const node = async (label: string, parent: string = ROOT_NODE_ID, id: Uuid = crypto.randomUUID()): Promise<string> => {
      await owner.client.orgTree.ensureNode(id, parent, `sync-${label}-${tag}`, label);
      return id;
    };

    // ── Setup: `finance`, which alice cannot read, and alice, invited with `read` at `sales` ───
    const sales = await node('sales');
    const finance = await node('finance');
    const aliceEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, instance: SCOPE, to: aliceEmail, timeout: 60_000 });
    const received: string[] = [];
    try {
      const ack = await owner.client.resources.invite([{ email: aliceEmail, grants: [{ nodeId: sales, permission: 'read' }] }]);
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no accept link');
      const { refreshToken } = await acceptInviteAndLogin({ baseUrl: stack.baseUrl, inviteLink: href.replace(/&amp;/g, '&'), scope: SCOPE });
      const session = await refreshAccessToken(stack.baseUrl, { refreshToken, authScope: SCOPE }, SCOPE);
      alice = await connectDriver(stack, { scope: SCOPE, session, WebSocket: recordingSocket(received) });
    } finally {
      waiter.cleanup();
    }
    const A = alice;
    const aliceSub = A.sub;
    const aliceId = A.client.lmz.instanceName!;
    /** A node of the limb's own, where alice holds `read`. */
    const readable = async (label: string, parent: string = ROOT_NODE_ID): Promise<string> => {
      const id = await node(label, parent);
      await owner.client.orgTree.setPermission(id, aliceSub, 'read');
      return id;
    };

    /** One call of a batch, as alice's tab makes it, at `version`, or with no version for `null`. */
    const sync = (request: SyncRequest, version: string | null = VERSION): Promise<SyncPage> =>
      A.client.lmz.callAsync('GALAXY', SCOPE, A.client.ctn<Galaxy>().resources.sync(version ?? undefined, request)) as Promise<SyncPage>;
    /** What a later call names: what the first page admitted, with `whole` on each it read whole. */
    const admitted = (subscriptions: SyncSubscription[], first: SyncPage): SyncSubscription[] => subscriptions.flatMap((s) => {
      const entry: QueryEntry | Entry | undefined = 'query' in s ? first.queries[canonicalQueryHash(s.query)] : first.resources[s.resourceId];
      if (entry && ('deniedNodes' in entry || 'refused' in entry)) return [];
      return [entry && 'readWhole' in entry && entry.readWhole ? { ...s, whole: true as const } : s];
    });
    /** Every page of a batch, running `between` after each page but the last. */
    const batch = async (
      moment: string | undefined, subscriptions: SyncSubscription[], between?: () => Promise<void>,
    ): Promise<SyncPage[]> => {
      const pages = [await sync({ ...(moment ? { moment } : {}), subscriptions })];
      const later = admitted(subscriptions, pages[0]!);
      while (pages.at(-1)!.cursor !== undefined) {
        assert.ok(pages.length < 20, 'a batch ran past 20 pages');
        await between?.();
        pages.push(await sync({
          ...(moment ? { moment } : {}), subscriptions: later, endMoment: pages[0]!.endMoment, cursor: pages.at(-1)!.cursor,
        }));
      }
      return pages;
    };
    /** The end moment of a first batch naming `subscriptions`: the moment the tab then holds. */
    const holding = async (subscriptions: SyncSubscription[]): Promise<string> => {
      const pages = await batch(undefined, subscriptions);
      const end = pages[0]!.endMoment;
      assert.ok(end, 'a first batch answered no end moment');
      return end;
    };
    /** Whether a frame alice received after `mark` holds `text`. */
    const heard = (mark: number, text: string): boolean => received.slice(mark).some((frame) => frame.includes(text));

    // Mutation: send a resource at each of its writes, not at its first → d3 comes on both pages.
    await limb('1: a batch sends each changed resource once, as one patch, at one end moment', async () => {
      const at = await readable('worked');
      const [d1, d3] = [crypto.randomUUID(), crypto.randomUUID()];
      const d1Made = await create(d1, at, 'd1 v0');
      let d3At = await create(d3, at, 'd3 v0');
      const tab = await holding([{ query: list(at) }, { resourceId: d1 }]);
      let d1At = d1Made;
      for (const v of [1, 2, 3]) d1At = await update(d1, d1At, `d1 v${v}`);
      const bigs = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      d3At = await update(d3, d3At, 'd3 v1');
      await create(bigs[0]!, at, big('big1'));
      await create(bigs[1]!, at, big('big2'));
      d3At = await update(d3, d3At, 'd3 v2');
      await create(bigs[2]!, at, big('big3'));
      await update(d3, d3At, 'd3 v3');
      const pages = await batch(tab, [{ query: list(at) }, { resourceId: d1 }]);
      assert.equal(pages.length, 2, `fixture guard: three big Chats must fill two pages, and took ${pages.length}`);
      assert.deepEqual(new Set(pages.map((p) => p.endMoment)).size, 1, 'every page of a batch must name one end moment');
      const d1s = resourceEntries(pages, d1);
      assert.equal(d1s.length, 1, `d1 must come once, and came ${d1s.length} times`);
      assert.ok('patch' in d1s[0]!.entry, `d1 must come as a patch: ${JSON.stringify(d1s[0]!.entry)}`);
      assert.equal((d1s[0]!.entry as { previousValidFrom: string }).previousValidFrom, d1Made, 'd1\'s patch must start from the version the tab held');
      const d3s = resourceEntries(pages, d3);
      assert.equal(d3s.length, 1, `d3 must come once, and came on pages ${d3s.map((e) => e.page).join(', ')}`);
      assert.ok('patch' in d3s[0]!.entry, `d3 must come as a patch: ${JSON.stringify(d3s[0]!.entry)}`);
      for (const id of bigs) {
        const entries = resourceEntries(pages, id);
        assert.equal(entries.length, 1, `each big Chat must come once, and ${id} came ${entries.length} times`);
        assert.ok('snapshot' in entries[0]!.entry, 'a Chat that entered the list must come whole');
      }
      assert.deepEqual(named(pages, hashOf(at), 'entered').sort(), [...bigs].sort(), 'the list\'s entry must name the big Chats entered');
    });

    // Mutation: hand back the write's moment alone in the cursor → page 2 skips or repeats.
    await limb('2: a page that ends among one moment\'s writes hands the next page the write after its last', async () => {
      const at = await readable('one-moment');
      const tab = await holding([{ query: list(at) }]);
      const ids = sortedIds(3);
      await commit(Object.fromEntries(ids.map((id, i) => [id, { op: 'create', typeName: 'Chat', nodeId: at, value: { title: big(`s${i + 1}`) } }])));
      const pages = await batch(tab, [{ query: list(at) }]);
      const carried = pages.map((p) => ids.filter((id) => id in p.resources));
      assert.deepEqual(carried, [ids.slice(0, 2), ids.slice(2)], `pages must carry s1 and s2, then s3: ${JSON.stringify(carried)}`);
    });

    // Mutation: put back the whole read of a query whose moved resources pass the budget → the
    // list is answered `readWhole`.
    await limb('3: a node moved under the list\'s node sends its Chats in order of id, whole, over two pages', async () => {
      const at = await readable('moved-to');
      const west = await node('west');
      const ids = sortedIds(3);
      for (const [i, id] of ids.entries()) await create(id, west, big(`w${i + 1}`));
      const tab = await holding([{ query: list(at) }]);
      await owner.client.orgTree.reparentNode(west, ROOT_NODE_ID, at);
      const pages = await batch(tab, [{ query: list(at) }]);
      const carried = pages.map((p) => ids.filter((id) => id in p.resources));
      assert.deepEqual(carried, [ids.slice(0, 2), ids.slice(2)], `pages must carry w1 and w2, then w3: ${JSON.stringify(carried)}`);
      for (const id of ids) assert.ok('snapshot' in resourceEntries(pages, id)[0]!.entry, 'a moved Chat must come whole');
      assert.deepEqual(named(pages, hashOf(at), 'entered').sort(), ids, 'the list\'s entry must name the moved Chats entered');
      assert.ok(pages.every((p) => !(p.queries[hashOf(at)] as { readWhole?: true } | undefined)?.readWhole), 'the list must not be read whole');
    });

    // Mutation: check grants on the first page alone → page 2 answers the list.
    await limb('4: a grant removed between pages answers the list denied on the next page', async () => {
      const at = await readable('revoked');
      const tab = await holding([{ query: list(at) }]);
      for (const i of [1, 2, 3]) await create(crypto.randomUUID(), at, big(`r${i}`));
      const pages = await batch(tab, [{ query: list(at) }], async () => { await owner.client.orgTree.revokePermission(at, aliceSub); });
      assert.equal(pages.length, 2, `fixture guard: three big Chats must fill two pages, and took ${pages.length}`);
      assert.deepEqual(pages[1]!.queries[hashOf(at)], { deniedNodes: [at] }, `page 2 must answer the list denied: ${brief(pages[1]!)}`);
      assert.deepEqual(Object.keys(pages[1]!.resources), [], 'page 2 must carry no Chat of the list');
    });

    // Mutation: read page 2 at the host's latest moment → b3 comes with its new title, and y1 enters.
    await limb('5: a commit between pages is on neither page', async () => {
      const at = await readable('between');
      const yard = await node('yard');
      const y1 = crypto.randomUUID();
      await create(y1, yard, 'y1');
      const tab = await holding([{ query: list(at) }]);
      const [b1, b2, b3] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      const made = { [b1]: await create(b1, at, big('b1')), [b2]: await create(b2, at, big('b2')), [b3]: await create(b3, at, big('b3')) };
      const pages = await batch(tab, [{ query: list(at) }], async () => {
        await update(b1, made[b1]!, 'b1 changed');
        await update(b3, made[b3]!, 'b3 changed');
        await owner.client.orgTree.reparentNode(yard, ROOT_NODE_ID, at);
      });
      assert.equal(pages.length, 2, `fixture guard: three big Chats must fill two pages, and took ${pages.length}`);
      const b3s = resourceEntries(pages, b3);
      assert.deepEqual(b3s.map((e) => e.page), [1], 'b3 must come on page 2 alone');
      const snapshot = (b3s[0]!.entry as { snapshot: { value: { title: string }; meta: { validFrom: string } } }).snapshot;
      assert.deepEqual([tagOf(snapshot.value.title), snapshot.meta.validFrom], ['b3', made[b3]], 'page 2 must send b3 as it stood at the end moment');
      assert.deepEqual(resourceEntries(pages, b1).map((e) => e.page), [0], 'b1 must come on page 1 alone');
      assert.ok(!(y1 in pages[1]!.resources) && !named(pages, hashOf(at), 'entered').includes(y1), 'a node moved after the end moment must send nothing');
    });

    // Mutation: check grants on the first page alone → the list is answered, as in limb 4.
    await limb('6: a later call naming an end moment from before a removal of `read` is answered denied', async () => {
      const at = await readable('made-up-end');
      await create(crypto.randomUUID(), at, 'f1');
      const tab = await holding([{ query: list(at) }]);
      const end = await aMoment();
      await owner.client.orgTree.revokePermission(at, aliceSub);
      const page = await sync({ moment: tab, subscriptions: [{ query: list(at) }], endMoment: end, cursor: FORGED_CURSOR });
      assert.deepEqual(page.queries[hashOf(at)], { deniedNodes: [at] }, `the list must be answered denied: ${brief(page)}`);
    });

    // Each bound has a mutation of its own: drop the one check, and its call is answered.
    const refusalOf = (p: Promise<unknown>): Promise<Error> => p.then(
      (value) => { throw new Error(`the call was answered, and should have been refused: ${JSON.stringify(value).slice(0, 200)}`); },
      (err: Error) => err,
    );
    await limb('7a: an end moment later than the host\'s latest is refused', async () => {
      const err = await refusalOf(sync({ subscriptions: [], endMoment: FAR_FUTURE, cursor: FORGED_CURSOR }));
      assert.deepEqual([err.name, /later than this host's latest/.test(err.message)], ['InvalidArgumentError', true], err.message);
    });
    await limb('7b: an end moment earlier than the tab\'s moment is refused', async () => {
      const earlier = await aMoment();
      const later = await aMoment();
      const err = await refusalOf(sync({ moment: later, subscriptions: [], endMoment: earlier, cursor: FORGED_CURSOR }));
      assert.deepEqual([err.name, /earlier than its tab's moment/.test(err.message)], ['InvalidArgumentError', true], err.message);
    });
    await limb('7c: a call with no list is refused', async () => {
      const err = await refusalOf(sync({ moment: await aMoment() } as SyncRequest));
      assert.deepEqual([err.name, /as the list `subscriptions`/.test(err.message)], ['InvalidArgumentError', true], err.message);
    });
    await limb('7d: a call with a version no host runs is refused', async () => {
      const err = await refusalOf(sync({ subscriptions: [] }, 'made-up-by-sync-answers-in-pages'));
      assert.equal(err.name, 'OntologyStaleError', err.message);
    });
    await limb('7: a call inside every bound is answered (positive control)', async () => {
      const page = await sync({ subscriptions: [] });
      assert.ok(page.endMoment, 'an empty first call must answer the host\'s latest moment');
    });

    // Mutation: gate each subscription on the first page alone → the Chat list is answered.
    await limb('8: a later call with no version refuses the entry naming an app\'s type, and answers the rest', async () => {
      const at = await readable('no-version');
      const end = await aMoment();
      const page = await sync({ subscriptions: [{ query: list(at) }, { resourceId: at }], endMoment: end, cursor: FORGED_CURSOR }, null);
      const entry = page.queries[hashOf(at)] as { refused?: Error } | undefined;
      assert.equal(entry?.refused?.name, 'InvalidArgumentError', `the Chat list must be refused: ${brief(page)}`);
      const node = page.resources[at] as { snapshot?: { resourceId?: string } | null } | undefined;
      assert.ok(node && 'snapshot' in node && node.snapshot, `the node, a platform type, must be answered: ${brief(page)}`);
    });

    // Mutation: send the net change of every resource a held query held at either end → d7 comes.
    await limb('9: a Chat that leaves for a node alice cannot read comes as an id in `left`, with no value', async () => {
      const at = await readable('leaving');
      const d7 = crypto.randomUUID();
      let d7At = await create(d7, at, 'd7 v0');
      const tab = await holding([{ query: list(at) }]);
      d7At = await move(d7, d7At, finance);
      await update(d7, d7At, 'd7 at finance');
      const pages = await batch(tab, [{ query: list(at) }]);
      assert.deepEqual(named(pages, hashOf(at), 'left'), [d7], `the list's entry must name d7 left: ${brief(pages[0]!)}`);
      assert.deepEqual(resourceEntries(pages, d7), [], 'd7 must come with no value');
    });

    // Mutation: skip the check in the by-id part → r1 comes as a patch holding 'r1 newer'.
    await limb('10: a held Chat by id whose `read` is removed is answered denied, with no newer value, and loses its row', async () => {
      const [k1, k2] = [await readable('by-id-revoked'), await readable('by-id-kept')];
      const [r1, r2] = [crypto.randomUUID(), crypto.randomUUID()];
      let r1At = await create(r1, k1, 'r1 v0');
      let r2At = await create(r2, k2, 'r2 v0');
      const tab = await holding([{ resourceId: r1 }, { resourceId: r2 }]);
      r1At = await update(r1, r1At, 'r1 newer');
      await owner.client.orgTree.revokePermission(k1, aliceSub);
      const pages = await batch(tab, [{ resourceId: r1 }, { resourceId: r2 }]);
      assert.deepEqual(resourceEntries(pages, r1).map((e) => e.entry), [{ deniedNodes: [k1] }], `r1 must be answered denied: ${brief(pages[0]!)}`);
      const mark = received.length;
      const r1Later = await update(r1, r1At, 'r1 after the batch');
      r2At = await update(r2, r2At, 'r2 barrier');
      await until(15_000, () => heard(mark, r2At), 'the message for the held Chat r2');
      assert.ok(!heard(mark, r1Later), 'a commit to r1, whose row the batch removed, must send alice nothing');
    });

    // Mutation: skip the check for refused-write ids → f1 comes whole.
    await limb('11: a refused-write id at a node alice cannot read is answered denied, with no value', async () => {
      const f1 = crypto.randomUUID();
      await create(f1, finance, 'f1');
      const page = await sync({ subscriptions: [{ resourceId: f1, readOnce: true }] });
      assert.deepEqual(page.resources[f1], { deniedNodes: [finance] }, `f1 must be answered denied: ${brief(page)}`);
    });

    // Mutation: read the moved part's subtree at the end moment without the rule that a node since
    // moved away stays only where alice reads it now → h1 enters.
    await limb('12: a Chat that enters by a node now under one alice cannot read is not sent', async () => {
      const at = await readable('moved-away');
      const hidden = await node('hidden');
      const h1 = crypto.randomUUID();
      await create(h1, hidden, 'h1');
      const tab = await holding([{ query: list(at) }]);
      await owner.client.orgTree.reparentNode(hidden, ROOT_NODE_ID, at);
      const end = await aMoment();
      await owner.client.orgTree.reparentNode(hidden, at, finance);
      const page = await sync({ moment: tab, subscriptions: [{ query: list(at) }], endMoment: end, cursor: FORGED_CURSOR });
      assert.ok(!(h1 in page.resources) && !named([page], hashOf(at), 'entered').includes(h1), `h1 must not be sent: ${brief(page)}`);
    });

    // Mutation: skip the check on a patch's base → d2 comes as a patch from its `finance` version.
    await limb('13: a made-up tab moment when a Chat sat at `finance` sends it whole, never as a patch', async () => {
      const at = await readable('made-up-moment');
      const d2 = crypto.randomUUID();
      const atFinance = await create(d2, finance, 'd2 at finance');
      const moved = await move(d2, atFinance, at);
      await update(d2, moved, 'd2 back where alice reads');
      const page = await sync({ moment: atFinance, subscriptions: [{ resourceId: d2 }] });
      const entry = page.resources[d2] as { snapshot?: { value: { title: string } } } | undefined;
      assert.equal(entry?.snapshot?.value.title, 'd2 back where alice reads', `d2 must come whole: ${brief(page)}`);
    });

    // Mutation: skip the first page's removal of an unnamed row → c3's commit sends alice a message.
    await limb('14: a first call naming two of three held Chats leaves two rows', async () => {
      const at = await readable('rows');
      const [c1, c2, c3] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      let c1At = await create(c1, at, 'c1');
      await create(c2, at, 'c2');
      const c3At = await create(c3, at, 'c3');
      const tab = await holding([{ resourceId: c1 }, { resourceId: c2 }, { resourceId: c3 }]);
      await batch(tab, [{ resourceId: c1 }, { resourceId: c2 }]);
      const mark = received.length;
      const dropped = await update(c3, c3At, 'c3 after its row went');
      c1At = await update(c1, c1At, 'c1 barrier');
      await until(15_000, () => heard(mark, c1At), 'the message for the held Chat c1');
      assert.ok(!heard(mark, dropped), 'a commit to c3, whose row the first call removed, must send alice nothing');
    });

    // Mutation: skip the roster on a row's removal → the owner's roster keeps alice.
    await limb('15: a batch that drops a list sends its roster without alice', async () => {
      const at = await readable('roster');
      const roster = owner.client.subscribeCurrentSubscribers({ typeName: 'Chat', nodeId: at, filter: {} });
      try {
        await roster.ready;
        const holdsAlice = () => roster.subscribers.some((s) => s.sub === aliceSub);
        await holding([{ query: list(at) }]);
        await until(15_000, holdsAlice, 'the roster to gain alice');
        await holding([]);
        await until(15_000, () => !holdsAlice(), 'the roster to lose alice');
      } finally {
        roster[Symbol.dispose]();
      }
    });

    // Mutation: read a resource by id from the timeline with the queries → `rowsRead` passes 1,000.
    await limb('16: a batch holding one Chat by id reads it by key, whatever was written in its span', async () => {
      const at = await readable('by-key');
      const d1 = crypto.randomUUID();
      const made = await create(d1, at, 'd1 v0');
      const tab = await holding([{ resourceId: d1 }]);
      for (let round = 0; round < 4; round++) {
        await commit(Object.fromEntries(Array.from({ length: 250 }, (_, i) => [crypto.randomUUID(),
          { op: 'create', typeName: 'Chat', nodeId: at, value: { title: `filler ${round}.${i}` } }])));
      }
      await update(d1, made, 'd1 v1');
      const [page] = await batch(tab, [{ resourceId: d1 }]);
      assert.ok('patch' in (page!.resources[d1] ?? {}), `d1 must come as a patch: ${brief(page!)}`);
      const answered = (all: ReturnType<typeof debugLines>) => all.filter((l) => l.message === 'sync answered'
        && clientIdIn(l.data) === aliceId && l.data.endMoment === page!.endMoment);
      const lines = answered(await waitForDebugLines(stack, (all) => answered(all).length > 0, 'the batch\'s `sync answered` line'));
      const { rowsRead, parts } = lines[0]!.data as { rowsRead: number; parts: Record<string, number> };
      assert.ok(rowsRead <= 5 && !('written' in parts), `the batch must read d1 by key, and read ${rowsRead} rows: ${JSON.stringify(parts)}`);
    });
  } finally {
    alice?.dispose();
    owner.dispose();
  }
  if (failures.length > 0) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
