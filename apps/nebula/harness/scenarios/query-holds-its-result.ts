/**
 * **A page's live lists hold their whole result, so a row draws from what the page holds, and a
 * commit reaches every list on the page in one message — on a running Galaxy, with real people.**
 *
 * Jennifer owns the app, and her page is the client a generated app builds, with its store. Austen
 * is a collaborator, enrolled by the real node invite. Each list is a query over the app's `Chat`
 * resources, which start no turn, under the chat's nodes.
 *
 *  1. **Every row of two lists, and a pane on a resource both hold, draws with no resource
 *     subscription opened.** The page reads each entry inside a reactive scope, as a component's
 *     render does, and the stack's logs show no resource subscribe from the page before a barrier
 *     subscribe it makes on purpose. *Reds if a read of an entry a query holds subscribes to it.*
 *  2. **A change to the shared resource reaches both lists in one message.** *Reds if each query's
 *     entry is sent in a call of its own.*
 *  3. **The resource leaving both lists keeps the pane current through a subscription the store
 *     opens then.** *Reds if the store does not subscribe when a query drops an entry a page reads.*
 *  4. **A grant removed at Austen's list's node ends his list at once, empty and naming the node,
 *     and once the grant is restored a new subscribe fills.** *Reds if a grant change re-checks
 *     nothing.*
 *  5. **A commit past 256 KiB lands in one step with what arrived behind it, and both lists match a
 *     second tab's.** The page waits the whole of its random time, 2 s, before it catches up. A Chat
 *     it holds by id, which the commit also changes, and a third list, which a later commit changes
 *     during the wait, show neither change until the step that brings the commit, and both in it.
 *     *Reds if a message past the bound loses what its lists need to read again, if its resources by
 *     id are applied before the catch-up, or if a message behind it is applied during the wait.*
 *  6. **A list's roster, held on its handle, gains Austen when he opens the list and loses him when
 *     he leaves it.** *Reds if a subscribe or a leave sends the roster no change.*
 *
 * `needsContainer = false`: the chat's types arrive with the Galaxy. The in-lane twins are in
 * `apps/nebula/test/test-apps/baseline/query-holds-its-result.test.ts`.
 */
import assert from 'node:assert/strict';
import { effectScope } from '@vue/reactivity';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { QueryDescriptor } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { readDevVar, scopeUrlOf } from '../lib/harness';
import { chatCast } from '../lib/chat-cast';
import { clientIdIn, debugLines, loggedAfter, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Resources.subscribe,nebula.Resources.push' };

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const sorted = (ids: readonly string[]) => [...ids].sort();

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'holds', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const cast = await chatCast(stack, SCOPE, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const { jennifer, austen } = cast;
  const closers: Array<() => void> = [() => cast.dispose()];
  try {
    const ctx = jennifer.browser.context(scopeUrlOf(stack, SCOPE));
    // The page waits the whole of its random time before a catch-up a shared cause sets off, so
    // limb 5 can land a commit inside that wait.
    const page = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {}, random: () => 1,
    });
    closers.push(() => page.client[Symbol.dispose]());
    await page.ready;
    const pageId = page.client.lmz.instanceName!;
    /** Whether a `push sent` line went to the page: each target is named `scope/clientId`. */
    const sentToPage = (l: DebugLine) => l.message === 'push sent'
      && ((l.data.to as string[] | undefined) ?? []).some((to) => to.split('/').pop() === pageId);
    const write = async (ops: Record<string, unknown>) => {
      const outcome = await jennifer.client.resources.transaction(ops as never);
      assert.equal(outcome.kind, 'committed', `a write did not commit: ${JSON.stringify(outcome)}`);
    };

    // Three chats under the `messages` node, two of them titled to match the second list.
    const [one, two, other] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await write({
      [one]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'keep one' } },
      [two]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'keep two' } },
      [other]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'other' } },
    });
    const all: QueryDescriptor = { typeName: 'Chat', nodeId: MESSAGES_NODE_ID, filter: {} };
    const kept: QueryDescriptor = { typeName: 'Chat', nodeId: MESSAGES_NODE_ID, filter: { 'value.title': { $startsWith: 'keep' } }, allowScan: true };
    const listAll = page.client.resources.subscribeCurrent(all);
    const listKept = page.client.resources.subscribeCurrent(kept);
    closers.push(() => listAll[Symbol.dispose](), () => listKept[Symbol.dispose]());
    await Promise.all([listAll.ready, listKept.ready]);
    assert.ok([one, two, other].every((id) => (listAll.resourceIds ?? []).includes(id)), 'the first list must hold every chat');
    assert.deepEqual(sorted((listKept.resourceIds ?? [])), sorted([one, two]), 'the second list must hold the two kept chats');

    // ── LIMB 1: rows and a pane draw from what the page holds ────────────────────────────────
    const chats = () => (page.store.resources as Record<string, Record<string, { value?: { title?: string } }>>).Chat ?? {};
    const scope = effectScope();
    closers.push(() => scope.stop());
    let pane = '';
    scope.run(() => {
      for (const id of [...(listAll.resourceIds ?? []), ...(listKept.resourceIds ?? [])]) void chats()[id]?.value?.title;
      pane = chats()[one]?.value?.title ?? '';
    });
    assert.equal(pane, 'keep one', 'the pane must draw the shared chat from what the page holds');
    const barrier = crypto.randomUUID();
    await write({ [barrier]: { op: 'create', typeName: 'Chat', nodeId: CHAT_NODE_ID, value: { title: 'barrier' } } });
    const barrierSub = page.client.resources.subscribe('Chat', barrier);
    closers.push(() => barrierSub[Symbol.dispose]());
    await barrierSub.snapshot;
    const arrivals = (lines: DebugLine[]) => lines.filter((l) => l.namespace === 'nebula.Resources.subscribe' && l.message === 'arrived'
      && l.data.kind === 'resource' && clientIdIn(l.data) === pageId);
    const seen = await waitForDebugLines(stack, (lines) => arrivals(lines).some((l) => l.data.topic === barrier), 'the barrier subscribe');
    await settleForAbsence();
    const barrierLine = arrivals(seen).find((l) => l.data.topic === barrier)!;
    const before = arrivals(debugLines(stack.logs())).filter((l) => l.data.topic !== barrier && !loggedAfter(l, barrierLine));
    assert.deepEqual(before.map((l) => l.data.topic), [], 'no row or pane read may open a resource subscription');
    console.error('  ✓ limb 1 — every row and the pane drew with no resource subscription opened');

    // ── LIMB 2: one message carries a change to both lists ───────────────────────────────────
    // Counted where the page receives them, from the page's own `push received` line: the host's
    // `push sent` line is written before the send, so it reads the same however the send is split.
    const received: Array<{ moment: string; queries: number }> = [];
    setDebugSink((e) => {
      const data = e.data as { client?: string; moment?: string; queries?: number } | undefined;
      if (e.message === 'push received' && data?.client === pageId) received.push({ moment: data.moment!, queries: data.queries! });
    });
    closers.push(() => clearDebugSink());
    const receivedBefore = received.length;
    const oneNow = await jennifer.client.resources.read('Chat', one);
    await write({ [one]: { op: 'update', typeName: 'Chat', ifUnchangedSince: oneNow!.meta.validFrom, value: { title: 'keep uno' } } });
    await until(10_000, () => chats()[one]?.value?.title === 'keep uno', 'the shared entry to change');
    const renamed = received.slice(receivedBefore).find((r) => r.queries > 0)!.moment;
    // A later commit to both lists is the barrier: one socket delivers in order, so any second
    // message for the rename has arrived once this one has.
    const twoNow = await jennifer.client.resources.read('Chat', two);
    await write({ [two]: { op: 'update', typeName: 'Chat', ifUnchangedSince: twoNow!.meta.validFrom, value: { title: 'keep dos' } } });
    await until(10_000, () => received.some((r) => r.moment > renamed), 'the barrier commit\'s message');
    assert.deepEqual(received.filter((r) => r.moment === renamed).map((r) => r.queries), [2],
      'the change must reach both lists in one message');
    console.error('  ✓ limb 2 — the rename reached both lists in one message');

    // ── LIMB 3: the resource leaves both lists, and the pane stays current ───────────────────
    const unoNow = await jennifer.client.resources.read('Chat', one);
    await write({ [one]: { op: 'move', typeName: 'Chat', ifUnchangedSince: unoNow!.meta.validFrom, nodeId: CHAT_NODE_ID } });
    await until(10_000, () => !(listAll.resourceIds ?? []).includes(one) && !(listKept.resourceIds ?? []).includes(one), 'the chat to leave both lists');
    await waitForDebugLines(stack, (lines) => arrivals(lines).some((l) => l.data.topic === one), 'the store\'s subscribe to the chat the lists let go');
    const movedNow = await jennifer.client.resources.read('Chat', one);
    await write({ [one]: { op: 'update', typeName: 'Chat', ifUnchangedSince: movedNow!.meta.validFrom, value: { title: 'still shown' } } });
    await until(10_000, () => chats()[one]?.value?.title === 'still shown', 'the pane to show the change through its own subscription');
    console.error('  ✓ limb 3 — the chat left both lists, and the pane stayed current through the subscription opened then');

    // ── LIMB 4: a grant removed and restored at Austen's list's node ─────────────────────────
    const austenList = austen.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: CHAT_NODE_ID, filter: {} });
    closers.push(() => austenList[Symbol.dispose]());
    await austenList.ready;
    assert.ok((austenList.resourceIds ?? []).includes(two), 'Austen\'s list at the chat node must hold the chats beneath it');
    const tree = jennifer.client.ctn<Galaxy>().resources.orgTree();
    await jennifer.client.lmz.callAsync('GALAXY', SCOPE, tree.revokePermission(CHAT_NODE_ID, cast.austenSub));
    await until(10_000, () => (austenList.readError as { nodeId?: string } | undefined)?.nodeId === CHAT_NODE_ID && austenList.resourceIds === undefined,
      'Austen\'s list to end, with no ids, naming the node');
    await jennifer.client.lmz.callAsync('GALAXY', SCOPE, tree.setPermission(CHAT_NODE_ID, cast.austenSub, 'read'));
    // Nothing asks again for a list a revoke ended (ADR-026): his page subscribes again.
    const austenAgain = austen.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: CHAT_NODE_ID, filter: {} });
    closers.push(() => austenAgain[Symbol.dispose]());
    await austenAgain.ready;
    assert.ok((austenAgain.resourceIds ?? []).includes(two), 'once granted again, a new subscribe must hold the chats beneath the node');
    assert.deepEqual(austenList.resourceIds, undefined, 'the ended list must hold no ids');
    console.error('  ✓ limb 4 — the revoke ended Austen\'s list at once, and after the grant a new subscribe filled');

    // ── LIMB 5: a commit past 256 KiB lands in one step with what arrived behind it ──────────
    const second = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    closers.push(() => second.client[Symbol.dispose]());
    await second.ready;
    // A Chat the page holds by id, which the big commit also changes, and a third list at `rounds`,
    // which the big commit does not touch: `messages` and `rounds` are siblings under `chat`, so a
    // list at `chat` would hold the big Chat too.
    const [big, byIdChat, thirdChat] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await write({
      [byIdChat]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'by id' } },
      [thirdChat]: { op: 'create', typeName: 'Chat', nodeId: ROUNDS_NODE_ID, value: { title: 'third' } },
    });
    const listThird = page.client.resources.subscribeCurrent({ typeName: 'Chat', nodeId: ROUNDS_NODE_ID, filter: {} });
    const byIdSub = page.client.resources.subscribe('Chat', byIdChat);
    closers.push(() => listThird[Symbol.dispose](), () => byIdSub[Symbol.dispose]());
    await Promise.all([listThird.ready, byIdSub.snapshot]);
    await until(10_000, () => (listAll.resourceIds ?? []).includes(byIdChat) && (listThird.resourceIds ?? []).includes(thirdChat), 'the page to hold both new Chats');
    const [byIdNow, thirdNow] = await Promise.all([byIdChat, thirdChat].map((id) => jennifer.client.resources.read('Chat', id)));
    // From here, in order: each message the page receives, and each change to the Chat it holds by
    // id or to its third list, with whether its first list held the big Chat by then.
    const bigIn = () => (listAll.resourceIds ?? []).includes(big);
    const order: Array<{ what: 'message' | 'by id' | 'third list'; bigIn: boolean }> = [];
    setDebugSink((e) => {
      if (e.message === 'push received' && (e.data as { client?: string } | undefined)?.client === pageId) order.push({ what: 'message', bigIn: bigIn() });
    });
    const apply = page.client.applyResourceUpdate.bind(page.client);
    page.client.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      if (resourceId === byIdChat) order.push({ what: 'by id', bigIn: bigIn() });
      apply(resourceType, resourceId, result, from);
    };
    listThird.onChange(() => order.push({ what: 'third list', bigIn: bigIn() }));
    await write({
      [big]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: `keep ${'x'.repeat(300_000)}` } },
      [byIdChat]: { op: 'update', typeName: 'Chat', ifUnchangedSince: byIdNow!.meta.validFrom, value: { title: 'by id, changed' } },
    });
    await write({ [thirdChat]: { op: 'update', typeName: 'Chat', ifUnchangedSince: thirdNow!.meta.validFrom, value: { title: 'third, changed' } } });
    const secondAll = second.client.resources.subscribeCurrent(all);
    const secondKept = second.client.resources.subscribeCurrent(kept);
    closers.push(() => secondAll[Symbol.dispose](), () => secondKept[Symbol.dispose]());
    await Promise.all([secondAll.ready, secondKept.ready]);
    await until(15_000, () => bigIn() && (listKept.resourceIds ?? []).includes(big), 'the page\'s lists to hold the big chat');
    const firstBigIn = order.some((e) => e.bigIn) ? order.findIndex((e) => e.bigIn) : order.length;
    assert.ok(order.slice(0, firstBigIn).filter((e) => e.what === 'message').length >= 2,
      `both commits must reach the page before its catch-up's step: ${JSON.stringify(order)}`);
    assert.deepEqual(order.filter((e) => e.what !== 'message' && !e.bigIn), [],
      `the Chat held by id and the third list must change only in the step that brings the big Chat: ${JSON.stringify(order)}`);
    assert.deepEqual([chats()[byIdChat]?.value?.title, chats()[thirdChat]?.value?.title], ['by id, changed', 'third, changed'],
      'once the big Chat is in, the Chat held by id and the third list must show their changes');
    assert.deepEqual(sorted((listAll.resourceIds ?? [])), sorted((secondAll.resourceIds ?? [])), 'the first list must match the second tab\'s');
    assert.deepEqual(sorted((listKept.resourceIds ?? [])), sorted((secondKept.resourceIds ?? [])), 'the second list must match the second tab\'s');
    // Waited for, since a deployed capture can bring the send's line minutes after the lists match.
    await waitForDebugLines(stack, (all) => all.some((l) => sentToPage(l) && l.data.stripped === true),
      'the commit past 256 KiB sent to the page as moments alone');
    console.error('  ✓ limb 5 — the commit past 256 KiB landed in one step with what arrived behind it, and both lists match a second tab\'s');

    // ── LIMB 6: a list's roster gains a person who opens it and loses them when they leave ───────
    const roster = page.client.subscribeCurrentSubscribers(all);
    closers.push(() => roster[Symbol.dispose]());
    await roster.ready;
    const onRoster = () => roster.subscribers.map((entry) => entry.sub);
    assert.ok(onRoster().includes(jennifer.sub), 'the roster must hold Jennifer, whose page reads the list');
    assert.ok(!onRoster().includes(cast.austenSub), 'Austen must not be on the roster before he opens the list');
    const austenAll = austen.client.resources.subscribeCurrent(all);
    await austenAll.ready;
    await until(10_000, () => onRoster().includes(cast.austenSub), 'the roster to gain Austen');
    austenAll[Symbol.dispose]();
    await until(10_000, () => !onRoster().includes(cast.austenSub), 'the roster to lose Austen');
    console.error('  ✓ limb 6 — the roster gained Austen when he opened the list, and lost him when he left it');
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
