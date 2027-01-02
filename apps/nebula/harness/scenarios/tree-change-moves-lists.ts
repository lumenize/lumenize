/**
 * **A change to the org tree moves todos into and out of the lists members already hold, with no
 * write to any todo** — on a real Star, with real members.
 *
 * The owner's build lands a `Todo` type on the app's `.dev` Star, and the owner invites Alice and
 * Bob, each as `admin` of a node of their own, `user-alice` and `user-bob`. Alice keeps a shopping
 * list, a node under hers holding two todos. Each member's client is the one a generated app
 * builds, refreshing on their own cookie.
 *
 *  1. **Bob accepts Alice's offer to co-own the list, and his open list at `user-bob` gains its
 *     todos through one batch, with no reload.** The offer is her grant of `admin` on the list, which
 *     lets Bob add the edge from `user-bob` himself. *Reds if an edge change patches no list, since
 *     nothing writes a todo and his list would wait for a reload.*
 *  2. **A second tab of Bob's, asleep past the grace period across that edge, wakes and gains the
 *     todos from the batch it sends on waking, reading nothing whole again.** *Reds if a batch
 *     reads through today's tree alone, since no todo was written while it slept.*
 *  3. **Alice removes her own edge while that tab sleeps again: her list loses the todos, Bob's
 *     keeps them, and his sleeping tab wakes to the list it held.** *Reds if a subtree is compared
 *     with the removed edge still counted, or if a second path to a node is taken for none.*
 *  4. **Bob's list at a node he reads only through an edge is told it is denied when Alice removes
 *     that edge, and ends.** Nothing is written afterwards, so only the removal can tell him. Its
 *     message carries its moment alone, and the batch that starts answers the list denied. Bob's
 *     page hears every change to the tree through the tree it holds, so a Client of his that holds
 *     no tree holds the list too. *Reds if the edge change sends no message to the lists at the
 *     node it moved.*
 *  5. **Alice deletes a node holding a todo, and each open list over it loses the todo; her
 *     undelete brings it back.** *Reds if a deleted node's resources stay in a list above it, or
 *     if an undelete patches nothing.*
 *  6. **The batch that brings Bob's list the todos also gives his tree `user-bob` among the
 *     list's parents, and nothing watching both sees one without the other.** *Reds if the tree's
 *     patch and the lists' patches are applied in steps of their own.*
 *  7. **An orphan stays in every page's tree.** Alice removes a node's last edge, and the node is
 *     still at `store.resources._OrgNode` in her page and in Bob's. *Reds if the tree's query
 *     reads only what sits under its node.*
 *  8. **A relabel in a tree of 500 nodes reaches Bob's page as one batch page naming that node, and
 *     the other entries of his store are the objects they were.** *Reds if a change sends the
 *     whole tree.*
 *  9. **Alice deletes a list Bob holds a grant on, and it enters the `store.queryDeleted` of the
 *     tree that Bob's page holds, with her as its deleter, while a page that never opened that
 *     list is sent nothing of it. Bob undeletes it from that entry, and it leaves the list and
 *     enters his tree through one message and one batch page. A second delete by Alice puts it
 *     back in the list once.**
 *     *Reds if a delete reaches no deleted list, if its entry goes to tabs that do not hold it, or
 *     if an undelete leaves the list as it was, as it does when a commit tests the row it replaced
 *     as stored, whose `latest` is then 0.*
 *
 * Each limb's failure is collected by its name, and the run fails naming every one.
 *
 * `needsContainer = true` — the Todo type reaches the Star only through a build's compiled row.
 * The in-lane twins, one mutation each, are in `query-holds-its-result.test.ts` and
 * `packages/resources/test/tree-change.test.ts`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { effect, effectScope } from '@vue/reactivity';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { NebulaClient, ORG_TREE_QUERY, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources/client';
import type { OrgNodes } from '@lumenize/resources';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { NodeInviteAck, QueryDescriptor } from '@lumenize/resources';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { ownApp, servedOntologyVersion } from '../lib/own-app';
import { debugLines, loggedAfter, settleForAbsence, syncAnswers, waitForDebugLines } from '../lib/stdio';
import { acceptInviteAndLogin } from '../../test/lib/email-login';
import { pageMomentOf, recordingSocket } from '../lib/socket-stand-in';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app (`ownApp`). */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Resources.subscribers,nebula.Resources.sync' };

const TODO = `
/** @title Todo */
export interface Todo {
  /** @title Title */
  title: string;
  /** @title Done */
  done?: boolean;
}
`;

/** The host node's grace period, after which a tab's rows are gone and its next connection's batch
 *  writes them again. */
const GRACE_MS = 5_000;

type Page = ReturnType<typeof createNebulaClient>;

/** Retry an op the Star answers `checking` while its first-touch pull of the ontology lands. */
async function whileInstalling<T>(op: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 20; attempt++) {
    let outcome: unknown;
    try { outcome = await op(); } catch (e) { outcome = e; }
    const checking = (outcome as Error)?.name === 'OntologyStaleError' && (outcome as { checking?: boolean }).checking;
    if (!checking) {
      if (outcome instanceof Error) throw outcome;
      return outcome as T;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('the Star never finished installing the ontology');
}

async function until(ms: number, holds: () => boolean): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (holds()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return holds();
}

const sorted = (ids: readonly string[]) => [...ids].sort();
const same = (a: readonly string[], b: readonly string[]) => sorted(a).join() === sorted(b).join();

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await ownApp(stack, 'tcml', testToken);
  const star = app.dev;
  const closers: Array<() => void | Promise<void>> = [];
  const failures: string[] = [];
  /** Run one limb's checks, and keep its failure under its name so the limbs after it still run. */
  const limb = async (name: string, checks: () => Promise<void>) => {
    try {
      await checks();
      console.error(`  ✓ ${name}`);
    } catch (e) {
      failures.push(`${name}: ${(e as Error).message}`);
      console.error(`  ✗ ${name}: ${(e as Error).message}`);
    }
  };
  let owner: Driver | undefined;
  try {
    owner = await connectDriver(stack, { scope: star, session: { accessToken: app.devToken.accessToken, sub: app.devToken.sub } });

    // The type arrives by the real path: Studio writes the ontology file and asks for a build.
    const studio = await connectDriver(stack, { scope: app.galaxy, session: app.studio });
    try {
      const galaxy = <T>(remote: unknown, timeoutMs = 30_000) =>
        studio.client.lmz.callAsync('GALAXY', app.galaxy, remote as never, { timeoutMs }) as Promise<T>;
      const seed = await galaxy<string>(studio.client.ctn<Galaxy>().readSource('src/ontology/types.d.ts'));
      await galaxy(studio.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', seed + TODO));
      await galaxy(studio.client.ctn<Galaxy>().buildNow(), 240_000);
    } finally {
      studio.dispose();
    }
    const version = await servedOntologyVersion(stack, star);
    assert.ok(version, 'the `.dev` page should carry the version the build landed');

    const userAlice = crypto.randomUUID();
    const userBob = crypto.randomUUID();
    await owner.client.orgTree.ensureNode(userAlice, ROOT_NODE_ID, 'user-alice', 'Alice');
    await owner.client.orgTree.ensureNode(userBob, ROOT_NODE_ID, 'user-bob', 'Bob');

    /** Invite a member as `admin` of one node, accept from the email that arrives, and log in. */
    const join = async (nodeId: string) => {
      const email = uniqueTestEmail();
      const browser = new Browser();
      const waiter = waitForEmail({ testToken, instance: star, to: email, timeout: 60_000 });
      closers.push(() => waiter.cleanup());
      // The first invite is the Star's first call naming the version, so it waits for the install.
      const ack = await whileInstalling(() => owner!.client.lmz.callAsync(
        'STAR', star, owner!.client.ctn<Star>().resources.invite(version, [{ email, grants: [{ nodeId, permission: 'admin' }] }]),
      ) as Promise<NodeInviteAck>);
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `node invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no magic link');
      await acceptInviteAndLogin({ baseUrl: origin, inviteLink: href.replace(/&amp;/g, '&'), scope: star, fetchImpl: browser.fetch });
      /** A tab of this member's, in a context of its own, so each holds its own tab id. */
      const open = async (frames?: string[]): Promise<Page> => {
        const ctx = browser.context(scopeUrlOf(stack, star));
        const page = createNebulaClient({
          baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
          fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
          onShouldRefreshUI: () => {},
          ...(frames ? { WebSocket: recordingSocket(frames) } : {}),
        });
        closers.push(async () => {
          try { await page.dispose(); } catch { /* already disposed */ }
          try { page.client[Symbol.dispose](); } catch { /* already disposed */ }
        });
        await page.ready;
        return page;
      };
      /** A Client of this member's that a script builds, in a tab of its own: no store, so no tree. */
      const bare = async (frames: string[]): Promise<NebulaClient> => {
        const ctx = browser.context(scopeUrlOf(stack, star));
        const client = new NebulaClient({
          baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
          fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
          WebSocket: recordingSocket(frames),
        });
        closers.push(() => { try { client[Symbol.dispose](); } catch { /* already disposed */ } });
        assert.ok(await until(30_000, () => client.connectionState === 'connected'), 'a Client that holds no tree never connected');
        return client;
      };
      return { open, bare };
    };
    const aliceLogin = await join(userAlice);
    const bobLogin = await join(userBob);
    const alice = await aliceLogin.open();
    const bobFrames: string[] = [];
    const bob = await bobLogin.open(bobFrames);
    const bobAsleep = await bobLogin.open();
    const bobSub = (bob.client.claims as { sub: string }).sub;

    const commit = async (page: Page, ops: Record<string, unknown>) => {
      const outcome = await whileInstalling(() => page.client.resources.transaction(ops as never));
      assert.equal(outcome.kind, 'committed', `a write did not commit: ${JSON.stringify(outcome)}`);
    };
    const todosAt = (nodeId: string): QueryDescriptor => ({ typeName: 'Todo', nodeId, filter: {} });
    const list = (page: Page, nodeId: string) => {
      const handle = page.client.resources.subscribeCurrent(todosAt(nodeId));
      closers.push(() => handle[Symbol.dispose]());
      return handle;
    };

    // Alice's shopping list, with two todos, and the nodes the later limbs move.
    const shopping = crypto.randomUUID();
    await alice.client.orgTree.ensureNode(shopping, userAlice, 'list-shopping', 'Shopping');
    const [milk, eggs] = [crypto.randomUUID(), crypto.randomUUID()];
    await commit(alice, {
      [milk]: { op: 'create', typeName: 'Todo', nodeId: shopping, value: { title: 'Milk' } },
      [eggs]: { op: 'create', typeName: 'Todo', nodeId: shopping, value: { title: 'Eggs' } },
    });
    // `shared` is a node of Alice's that Bob reads by a grant. Chores sits under it and under
    // `user-alice`, so Bob reads chores only through the edge from `shared`. Errands sits under it.
    const [shared, chores, errands] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await alice.client.orgTree.ensureNode(shared, userAlice, 'shared', 'Shared with Bob');
    await alice.client.orgTree.setPermission(shared, bobSub, 'read');
    await alice.client.orgTree.ensureNode(chores, shared, 'list-chores', 'Chores');
    await alice.client.orgTree.addEdge(userAlice, chores);
    await alice.client.orgTree.ensureNode(errands, shared, 'list-errands', 'Errands');
    const [dishes, post] = [crypto.randomUUID(), crypto.randomUUID()];
    await commit(alice, {
      [dishes]: { op: 'create', typeName: 'Todo', nodeId: chores, value: { title: 'Dishes' } },
      [post]: { op: 'create', typeName: 'Todo', nodeId: errands, value: { title: 'Post office' } },
    });

    const aliceList = list(alice, userAlice);
    const bobList = list(bob, userBob);
    const asleepList = list(bobAsleep, userBob);
    const bobChores = list(bob, chores);
    const bobShared = list(bob, shared);
    await Promise.all([aliceList, bobList, asleepList, bobChores, bobShared].map((handle) => handle.ready));
    assert.ok(same((aliceList.resourceIds ?? []), [milk, eggs, dishes, post]), `Alice's list must begin with her four todos: ${JSON.stringify(aliceList.resourceIds)}`);
    assert.deepEqual([bobList.resourceIds, asleepList.resourceIds], [[], []], 'Bob\'s list at his own node must begin empty in both tabs');
    assert.deepEqual([bobChores.resourceIds, bobChores.readError], [[dishes], undefined], 'Bob must read chores through the edge from the shared node');
    const asleepId = bobAsleep.client.lmz.instanceName!;
    /** One per batch the sleeping tab sent, by its first page. */
    const caughtUp = (lines: ReturnType<typeof debugLines>) => syncAnswers(lines, asleepId, { firstOnly: true });
    const distinct = (lines: ReturnType<typeof debugLines>) => caughtUp(lines).length;
    const batchCount = () => distinct(debugLines(stack.logs()));
    /** Close the sleeping tab's socket and return a wake that waits out the grace period first. */
    const sleep = async () => {
      bobAsleep.client.disconnect();
      assert.ok(await until(10_000, () => bobAsleep.client.connectionState === 'disconnected'), 'the sleeping tab never dropped its socket');
      const since = Date.now();
      return async () => {
        const answeredBefore = batchCount();
        await new Promise((r) => setTimeout(r, Math.max(0, GRACE_MS + 3_000 - (Date.now() - since))));
        bobAsleep.client.connect();
        await waitForDebugLines(stack, (lines) => distinct(lines) > answeredBefore, 'the sleeping tab\'s batch');
      };
    };

    /** The tree a page's store holds: its `_OrgNode` resources, keyed by node id. */
    const treeIn = (page: Page) => ((page.store as { resources: Record<string, unknown> }).resources._OrgNode ?? {}) as OrgNodes;
    // What anything watching Bob's page saw, at each change to his list and to his tree: whether
    // the list held the todos, and whether his tree held his edge to the shopping list.
    const bobTreeQuery = bob.client.resources.subscribeCurrent(ORG_TREE_QUERY);
    closers.push(() => bobTreeQuery[Symbol.dispose]());
    await bobTreeQuery.ready;
    const sawTogether: Array<{ todos: boolean; edge: boolean }> = [];
    const look = () => sawTogether.push({
      todos: (bobList.resourceIds ?? []).length > 0,
      edge: treeIn(bob)[shopping]?.value?.parents.includes(userBob) === true,
    });
    bobTreeQuery.onChange(look);

    // ── LIMBS 1 and 2: Bob accepts Alice's offer, in a tab that is awake and one that is not ────
    let wake = await sleep();
    const seenAtChange: string[][] = [];
    let watching = true;
    let bobChanges = 0;
    bobList.onChange(() => { look(); if (watching) seenAtChange.push([...(bobList.resourceIds ?? [])]); else bobChanges++; });
    await alice.client.orgTree.setPermission(shopping, bobSub, 'admin');
    await bob.client.orgTree.addEdge(userBob, shopping);
    await limb('limb 1 — Bob\'s edge brought the shopping list\'s todos into his open list through one batch', async () => {
      assert.ok(await until(15_000, () => (bobList.resourceIds ?? []).length > 0),
        'Bob\'s list at user-bob never gained the shopping list\'s todos; nothing wrote a todo, so only the edge change can bring them');
      await settleForAbsence();
      assert.deepEqual(seenAtChange.map(sorted), [sorted([milk, eggs])],
        `both todos must arrive in one change to the list he holds: ${JSON.stringify(seenAtChange)}`);
    });
    watching = false;
    await limb('limb 6 — the todos and the edge reached Bob\'s page together, and nothing saw one without the other', async () => {
      assert.ok(sawTogether.some((seen) => seen.todos && seen.edge), `Bob's page never held the todos and the edge together: ${JSON.stringify(sawTogether)}`);
      assert.deepEqual(sawTogether.filter((seen) => seen.todos !== seen.edge), [],
        'a change to the list or to the tree must find the other already there, since one batch brings both');
    });
    // The edge now carries Bob's own `admin` down from `user-bob`, so he revokes the offer.
    await bob.client.orgTree.revokePermission(shopping, bobSub);

    await wake();
    await limb('limb 2 — Bob\'s sleeping tab woke and gained the todos from its batch, reading nothing whole again', async () => {
      assert.ok(await until(15_000, () => same((asleepList.resourceIds ?? []), [milk, eggs])),
        `the tab asleep across the edge must wake holding the list's todos: ${JSON.stringify(asleepList.resourceIds)}`);
      await settleForAbsence();
      const lines = debugLines(stack.logs());
      // Each of the tab's queries, by its own hash: its list at `user-bob`, and the tree, which the
      // page holds as a query too.
      const hashes = [storedHashOf('current', todosAt(userBob)), storedHashOf('current', ORG_TREE_QUERY)];
      const batches = caughtUp(lines).sort((a, b) => (loggedAfter(a, b) ? 1 : -1));
      const answerIn = (l: ReturnType<typeof debugLines>[number], hash: string) => (l.data.subscriptions as Record<string, string> | undefined)?.[hash];
      assert.deepEqual(hashes.map((h) => answerIn(batches.at(-1)!, h)), ['patched', 'patched'],
        'the batch the tab sent on waking must bring its list and its tree forward');
      const reads = hashes.map((h) => batches.filter((l) => answerIn(l, h) === 'readWhole').length);
      assert.deepEqual(reads, [1, 1],
        `the tab must read its list and its tree whole once each, before it slept: ${JSON.stringify(batches.map((l) => l.data.subscriptions))}`);
    });

    // ── LIMB 3: Alice removes her own edge while the tab sleeps again ───────────────────────────
    wake = await sleep();
    bobChanges = 0;
    await alice.client.orgTree.removeEdge(userAlice, shopping);
    await limb('limb 3 — Alice removed her edge: her list lost the todos, and Bob\'s kept them in both tabs', async () => {
      assert.ok(await until(15_000, () => same((aliceList.resourceIds ?? []), [dishes, post])),
        `Alice's list must lose the shopping list's todos when she removes her edge: ${JSON.stringify(aliceList.resourceIds)}`);
      await settleForAbsence();
      assert.ok(same((bobList.resourceIds ?? []), [milk, eggs]), `Bob's list must keep them, since his own edge still holds the list: ${JSON.stringify(bobList.resourceIds)}`);
      assert.equal(bobChanges, 0, 'a change that leaves Bob\'s list as it was must send that list nothing');
      await wake();
      await settleForAbsence();
      assert.ok(same((asleepList.resourceIds ?? []), [milk, eggs]), `his sleeping tab must wake to the list it held: ${JSON.stringify(asleepList.resourceIds)}`);
    });
    if (bobAsleep.client.connectionState === 'disconnected') bobAsleep.client.connect();

    // ── LIMB 4: an edge Bob reads through is removed ────────────────────────────────────────────
    // The removal sends Bob's tab its moment alone, and the batch that starts answers his list
    // denied. The tab decides nothing from its own copy of the tree.
    // Mutation: the removal sends no message to the lists at the node it moved → Bob's Client that
    // holds no tree is sent nothing. His page is sent the moment still, since it holds the tree.
    const bareFrames: string[] = [];
    const bobBare = await bobLogin.bare(bareFrames);
    const bareChores = bobBare.resources.subscribeCurrent(todosAt(chores));
    closers.push(() => bareChores[Symbol.dispose]());
    await bareChores.ready;
    assert.deepEqual(bareChores.resourceIds, [dishes], 'Bob\'s Client that holds no tree must read chores through the edge first');
    const bareBefore = bareFrames.length;
    const framesBefore = bobFrames.length;
    const choresHash = storedHashOf('current', todosAt(chores));
    await alice.client.orgTree.removeEdge(shared, chores);
    await limb('limb 4 — Bob\'s list at chores was told it is denied, and ended, when Alice removed the edge he read it through', async () => {
      const told = () => bobFrames.slice(framesBefore).some((frame) => pageMomentOf(frame) !== undefined && frame.includes(choresHash) && frame.includes('deniedNodes'));
      assert.ok(await until(15_000, told),
        'nothing is written after the removal, so only the removal itself can start the batch that answers Bob\'s list denied');
      assert.ok(await until(15_000, () => bobChores.readError !== undefined), 'his list must then end');
      assert.deepEqual([bobChores.readError?.name, (bobChores.readError as { nodeId?: string } | undefined)?.nodeId, bobChores.resourceIds],
        ['PermissionDeniedError', chores, undefined], 'the Error must name the node his list is at, and the list holds no ids');
      assert.ok(await until(15_000, () => bareFrames.slice(bareBefore).some((frame) => frame.includes('handlePush'))),
        'only the removal\'s lookup of the lists at the node it moved can send a Client that holds no tree a message');
      assert.ok(await until(15_000, () => (bareChores.readError as { nodeId?: string } | undefined)?.nodeId === chores),
        `the chores list of Bob's Client that holds no tree must end naming chores: ${String(bareChores.readError)}`);
    });

    // ── LIMB 5: a node holding a todo is deleted, then undeleted ────────────────────────────────
    await limb('limb 5 — Alice\'s delete took the errand out of each list over it, and her undelete brought it back', async () => {
      assert.ok((aliceList.resourceIds ?? []).includes(post) && (bobShared.resourceIds ?? []).includes(post),
        `both lists must hold the errand before the delete: ${JSON.stringify([aliceList.resourceIds, bobShared.resourceIds])}`);
      await alice.client.orgTree.deleteNode(errands);
      assert.ok(await until(15_000, () => !(aliceList.resourceIds ?? []).includes(post) && !(bobShared.resourceIds ?? []).includes(post)),
        `a deleted node's todo must leave each list over it: ${JSON.stringify([aliceList.resourceIds, bobShared.resourceIds])}`);
      assert.ok((aliceList.resourceIds ?? []).includes(dishes), 'the delete must take nothing from another node');
      await alice.client.orgTree.undeleteNode(errands);
      assert.ok(await until(15_000, () => (aliceList.resourceIds ?? []).includes(post) && (bobShared.resourceIds ?? []).includes(post)),
        `the undelete must bring the errand back to each list: ${JSON.stringify([aliceList.resourceIds, bobShared.resourceIds])}`);
    });

    // ── LIMB 9: a delete enters the deleted list a page holds, and an undelete leaves it ────────
    const work = crypto.randomUUID();
    await alice.client.orgTree.ensureNode(work, userAlice, 'list-work', 'Work');
    // Bob's grant sits on the node itself, so it stays on the node's tombstone.
    await alice.client.orgTree.setPermission(work, bobSub, 'admin');
    // The tree's deleted nodes, wherever they sat, with no `allowScan`.
    const deletedNodes: QueryDescriptor = { typeName: '_OrgNode', nodeId: ROOT_NODE_ID };
    const deletedHash = storedHashOf('deleted', deletedNodes);
    const treeHash9 = storedHashOf('current', ORG_TREE_QUERY);
    // Held as a "Deleted" branch's component holds it, in a scope the limb stops as an unmount does.
    const branch = effectScope();
    closers.push(() => branch.stop());
    const bobDeleted = branch.run(() => {
      const list = bob.store.queryDeleted(deletedNodes);
      effect(() => { void list.ids; });
      return list;
    })!;
    // A page of Alice's that never opens the deleted list, whose socket's frames are kept.
    const bystanderFrames: string[] = [];
    const bystander = await aliceLogin.open(bystanderFrames);
    await bystander.client.orgTree.open();
    const timesIn = (id: string) => (bobDeleted.ids ?? []).filter((x) => x === id).length;
    await limb('limb 9 — Alice\'s delete entered Bob\'s store.queryDeleted with her as deleter, reached no page without it, Bob\'s undelete took it out, and a second delete put it back once', async () => {
      assert.ok(await until(15_000, () => bobDeleted.ids !== undefined), `Bob's deleted list never read: ${bobDeleted.readError}`);
      assert.ok(await until(15_000, () => treeIn(bystander)[work]?.value !== undefined && treeIn(bob)[work]?.value !== undefined), 'the new list never reached both pages\' trees');
      const bystanderAt = bystanderFrames.length;
      await alice.client.orgTree.deleteNode(work);
      assert.ok(await until(15_000, () => timesIn(work) === 1), `the deleted list never entered Bob's store.queryDeleted: ${JSON.stringify(bobDeleted.ids)}`);
      const tombstone = treeIn(bob)[work] as { value?: { label: string }; meta?: { deleted?: boolean; recordedClaims?: { sub: string } } };
      assert.deepEqual([tombstone.value?.label, tombstone.meta?.deleted, tombstone.meta?.recordedClaims?.sub], ['Work', true, (alice.client.claims as { sub: string }).sub],
        'Bob\'s store must hold the list\'s tombstone, with what it deleted and Alice as its deleter');
      // The barrier for the bystander's silence: the batch the delete's message started brought
      // the tree's change.
      assert.ok(await until(15_000, () => bystanderFrames.slice(bystanderAt).some((frame) => pageMomentOf(frame) !== undefined && frame.includes(treeHash9))),
        'the delete never reached the page that holds only the tree');
      await settleForAbsence();
      assert.deepEqual(bystanderFrames.slice(bystanderAt).filter((frame) => frame.includes(deletedHash)).length, 0,
        'a page that never opened the deleted list must be sent nothing of it');

      const undeleteAt = bobFrames.length;
      await bob.client.orgTree.undeleteNode(work);
      assert.ok(await until(15_000, () => timesIn(work) === 0 && treeIn(bob)[work]?.value?.label === 'Work'
        && (treeIn(bob)[work] as { meta?: { deleted?: boolean } }).meta?.deleted !== true), 'Bob\'s undelete must take the list out of the deleted list and put it back in his tree');
      // One message, the undelete's moment, starts one batch, whose one page carries both changes.
      const messages = bobFrames.slice(undeleteAt).filter((frame) => frame.includes('handlePush'));
      const together = bobFrames.slice(undeleteAt).filter((frame) => pageMomentOf(frame) !== undefined && frame.includes(deletedHash) && frame.includes(treeHash9));
      assert.deepEqual([messages.length, together.length], [1, 1],
        `one message, and one page carrying the deleted list's change and the tree's: ${messages.length} message(s), ${together.length} page(s)`);

      await alice.client.orgTree.deleteNode(work);
      assert.ok(await until(15_000, () => timesIn(work) === 1), `a second delete must put the list back in Bob's deleted list: ${JSON.stringify(bobDeleted.ids)}`);
      await settleForAbsence();
      assert.equal(timesIn(work), 1, `the list must be in Bob's deleted list once: ${JSON.stringify(bobDeleted.ids)}`);
    });

    // ── LIMB 7: an orphan stays in every page's tree ────────────────────────────────────────────
    const stray = crypto.randomUUID();
    await alice.client.orgTree.ensureNode(stray, userAlice, 'stray', 'Stray');
    await limb('limb 7 — a node whose last edge was removed stayed in Alice\'s tree and in Bob\'s', async () => {
      assert.ok(await until(15_000, () => treeIn(alice)[stray]?.value !== undefined && treeIn(bob)[stray]?.value !== undefined), 'the new node never reached both pages');
      await alice.client.orgTree.removeEdge(userAlice, stray);
      assert.ok(await until(15_000, () => treeIn(bob)[stray]?.value?.parents.length === 0 && treeIn(alice)[stray]?.value?.parents.length === 0),
        `the orphan must stay in each page's tree, with no parent: ${JSON.stringify([treeIn(alice)[stray], treeIn(bob)[stray]])}`);
      await settleForAbsence();
      assert.ok(treeIn(bob)[stray]?.value && treeIn(alice)[stray]?.value, 'the orphan left a page\'s tree after its edge was removed');
    });

    // ── LIMB 8: a relabel in a tree of 500 nodes names one node ────────────────────────────────
    const many = Array.from({ length: 500 }, () => crypto.randomUUID());
    for (let i = 0; i < many.length; i += 25) {
      await Promise.all(many.slice(i, i + 25).map((id, j) => owner!.client.orgTree.ensureNode(id, ROOT_NODE_ID, `n-${i + j}`, `Node ${i + j}`)));
    }
    await limb('limb 8 — a relabel in a tree of 500 nodes reached Bob\'s page as a batch page naming one node, the other entries untouched', async () => {
      assert.ok(await until(60_000, () => many.every((id) => treeIn(bob)[id]?.value !== undefined)), 'Bob\'s page never held the 500 nodes');
      const before = new Map(many.map((id) => [id, treeIn(bob)[id]]));
      const framesAt = bobFrames.length;
      const relabelled = many[250]!;
      await owner!.client.orgTree.relabelNode(relabelled, 'Relabelled');
      assert.ok(await until(15_000, () => treeIn(bob)[relabelled]?.value?.label === 'Relabelled'), 'the relabel never reached Bob\'s page');
      // The relabel's message carries its moment alone, and the batch it starts answers in one page.
      const carrying = bobFrames.slice(framesAt).filter((frame) => pageMomentOf(frame) !== undefined);
      assert.equal(carrying.length, 1, `one page must carry the tree's change: ${carrying.length}`);
      assert.deepEqual(many.filter((id) => carrying[0]!.includes(id)), [relabelled], 'the page must name the relabelled node and no other');
      const moved = many.filter((id) => id !== relabelled && treeIn(bob)[id] !== before.get(id));
      assert.deepEqual(moved, [], `every other entry of Bob's store must be the object it was: ${moved.length} changed`);
    });

    assert.deepEqual(failures, [], `${failures.length ? 'limbs failed' : ''}:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { await close(); } catch { /* already closed */ } }
    owner?.dispose();
  }
}
