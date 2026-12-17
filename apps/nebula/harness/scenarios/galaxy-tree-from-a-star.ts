/**
 * **A page on a Star's host holds its Galaxy's tree beside its own, each under the mesh node it
 * came from.** `client.at('galaxy')` names the Galaxy above the page, and everything the Client
 * keeps for it is keyed by that mesh node: its subscriptions, its tree, its rosters and the
 * repair of its queries (ADR-024 for the version rule, ADR-008 for who reads a tree).
 *
 * The app's owner signs in on the `.dev` Star's host by real email, in two tabs:
 *
 *  - **A tab built against a made-up ontology version.** A call to another mesh node carries no
 *    version, and this tab is how a version wrongly sent to the Galaxy shows: the harness's usual
 *    version is the Galaxy's own chat version, which the Galaxy would accept. The `.dev` Star of
 *    an app nobody built runs no version, so this tab's calls to its own Star are refused as
 *    stale, and it makes none.
 *  - **A tab built with no version,** as the page of a Star before its first build is. Its calls
 *    reach the platform's types at its own Star too, so it holds both trees at once.
 *
 * Limbs, each read through a subscription's own handle:
 *
 *  1. **Subscribe.** A node the owner adds from the Galaxy's host arrives in the Galaxy's tree
 *     alone, and the two roots stay two entries.
 *  2. **Version.** The Galaxy's tree is not refused as stale, and the page is not told to reload.
 *  3. **Pair.** `at('galaxy')` and the pair naming that Galaxy share one subscription.
 *  4. **Refused type.** A query for `Message` at the Galaxy rejects with `InvalidArgumentError`,
 *     and so does a read naming `_OrgNode` for a `Chat`'s id, which only the Galaxy can judge.
 *  5. **Refused write.** `ensureNode` at the Galaxy rejects with `PermissionDeniedError`, since
 *     dominion does not run upward, and the node is absent from the Galaxy's host.
 *  6. **Bad address.** An undeclared binding, a name that parses as no scope, and a tier below
 *     the page's own each reject with `InvalidArgumentError`, and none throws at the call.
 *  7. **Roster.** The tree's roster at the Galaxy and at the Star are two lists.
 *  8. **Repair.** A member's query at each mesh node ends when their `read` is revoked there, and
 *     the other's goes on.
 *  9. **Reconnect.** Past the Gateway's grace the Galaxy reaps the tab's row, and the tab
 *     catches its tree query up at the Galaxy, where the next node arrives.
 * 10. **Reaper.** After the tab closes, the Galaxy's next push is reaped by this tab's id.
 * 11. **Store.** A page built by `createNebulaClient` reads the Galaxy's root through
 *     `store.at('galaxy')`, and a node the owner adds is listed there and not among its own.
 *
 * `needsContainer = false`: every type read here is the platform's. The log halves read the
 * Worker's logs, in both venues.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { effect, effectScope } from '@vue/reactivity';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { NebulaClient, ORG_TREE_QUERY, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources/client';
import type { MeshNodeSurface, NebulaClientConfig } from '@lumenize/resources/client';
import { MESSAGES_NODE_ID, DEFAULT_CHAT_ID } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, waitForHost } from '../lib/harness';
import { provisionAndLogin, refreshAccessToken, acceptInviteAndLogin } from '../../test/lib/email-login';
import { sharedApp } from '../lib/shared-app';
import { clientIdIn, debugLines, settleForAbsence, waitForDebugLines } from '../lib/stdio';
import { socketFor, type SocketLog } from '../lib/socket-stand-in';

export const needsContainer = false;
export const bootVars = {
  DEBUG: 'nebula.Resources.subscribers,nebula.Resources.reap,nebula.Resources.catchUp',
};

/** A version no host runs. */
const MADE_UP_VERSION = 'made-up-by-galaxy-tree-from-a-star';
const TREE_HASH = storedHashOf('current', ORG_TREE_QUERY);

async function until(ready: () => boolean, ms: number, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`${what} (after ${ms} ms)`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** `promise`, or a rejection once `ms` pass, so a wait a broken Client never ends fails its limb. */
function within<T>(promise: Promise<T>, what: string, ms = 30_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} did not settle (after ${ms} ms)`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** How a Promise settled: its value, or the Error it rejected with. */
async function settled<T>(make: () => Promise<T>): Promise<{ value?: T; error?: Error; threw?: boolean }> {
  let promise: Promise<T>;
  try {
    promise = make();
  } catch (e) {
    return { error: e as Error, threw: true };
  }
  try {
    return { value: await within(promise, 'a call') };
  } catch (e) {
    return { error: e as Error };
  }
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await sharedApp(stack, testToken);
  const galaxy = app.galaxy;
  const dev = `${galaxy}.dev`;
  const galaxyPair = { bindingName: 'GALAXY', instanceName: galaxy };
  const failures: string[] = [];
  const limb = (name: string, ok: boolean, detail: string) => {
    console.log(`  ${ok ? '✓' : '✗'} ${name} — ${detail}`);
    if (!ok) failures.push(`${name}: ${detail}`);
  };
  const disposers: Array<() => void> = [];

  /** A tab on `scope`'s host, renewing through `browser`'s cookie jar as a page does. */
  const openTab = async (browser: Browser, scope: string, session: { accessToken: string; sub: string },
    extra: Partial<NebulaClientConfig> = {}): Promise<NebulaClient> => {
    await waitForHost(scopeUrlOf(stack, scope));
    const ctx = browser.context(scopeUrlOf(stack, scope));
    const client = new NebulaClient({
      baseUrl: scopeUrlOf(stack, scope),
      platformOrigin: origin,
      accessToken: session.accessToken,
      instanceName: `${session.sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch,
      sessionStorage: ctx.sessionStorage,
      BroadcastChannel: ctx.BroadcastChannel,
      ...extra,
    });
    disposers.push(() => { try { client[Symbol.dispose](); } catch { /* already */ } ctx.close(); });
    await until(() => client.connectionState === 'connected', 30_000, `a tab on ${scope} never connected`);
    return client;
  };

  // The owner on the Galaxy's host, at the Galaxy's own chat version: it edits the Galaxy's tree.
  const owner = await connectDriver(stack, { scope: galaxy, email: app.ownerEmail });
  disposers.push(() => owner.dispose());
  const galaxyTree = owner.client.orgTree;
  /** Add a node under the Galaxy's root, from the Galaxy's host. */
  const addGalaxyNode = async (label: string): Promise<string> => {
    const id = crypto.randomUUID();
    await galaxyTree.ensureNode(id, ROOT_NODE_ID, `n-${id.slice(0, 8)}`, label);
    return id;
  };

  try {
    // The owner's two tabs on the `.dev` Star's host, from one real login there.
    const ownerBrowser = new Browser();
    const starSession = await provisionAndLogin({ baseUrl: origin, scope: dev, email: app.ownerEmail, testToken, fetchImpl: ownerBrowser.fetch });
    let reloads = 0;
    const socketLog: SocketLog = { statuses: [], holdMs: 0 };
    const versioned = await openTab(ownerBrowser, dev, starSession, {
      ontologyVersion: MADE_UP_VERSION, onShouldRefreshUI: () => { reloads += 1; }, WebSocket: socketFor(socketLog),
    });
    const versionedId = versioned.lmz.instanceName!;
    let plainReloads = 0;
    const plain = await openTab(ownerBrowser, dev, starSession, { onShouldRefreshUI: () => { plainReloads += 1; } });

    /** How many times a line was logged: a deployed capture can hold one line twice. */
    const distinct = (lines: Array<{ at: string | number }>) => new Set(lines.map((l) => l.at)).size;
    /** The subscribes any plane logged for the made-up-version tab's tree query. */
    const treeSubscribes = () => distinct(debugLines(stack.logs()).filter((l) => l.message === 'subscribe'
      && l.data.queryHash === TREE_HASH && clientIdIn(l.data) === versionedId));
    /** Wait until a later subscribe by `barrier`, on its own mesh node, shows, so every earlier line has arrived. */
    const afterBarrier = async (barrier: NebulaClient): Promise<void> => {
      const id = barrier.lmz.instanceName!;
      const query = { typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': crypto.randomUUID() } };
      const hash = storedHashOf('current', query);
      const handle = barrier.resources.subscribeCurrent(query);
      await handle.ready.catch(() => {});
      await waitForDebugLines(stack, (all) => all.some((l) => l.message === 'subscribe' && clientIdIn(l.data) === id
        && l.data.queryHash === hash), 'the barrier subscribe');
      handle[Symbol.dispose]();
      await settleForAbsence();
    };

    // ── LIMB 1: Subscribe ───────────────────────────────────────────────────────────────────────
    {
      const starTree = plain.resources.subscribeCurrent(ORG_TREE_QUERY);
      const galaxyOfPlain = plain.at('galaxy').resources.subscribeCurrent(ORG_TREE_QUERY);
      let starChanges = 0;
      let galaxyChanges = 0;
      starTree.onChange(() => { starChanges += 1; });
      galaxyOfPlain.onChange(() => { galaxyChanges += 1; });
      await within(Promise.all([starTree.ready, galaxyOfPlain.ready]), 'limb 1\'s trees');
      const starBefore = starChanges;
      const galaxyBefore = galaxyChanges;
      const added = await addGalaxyNode('limb 1');
      await until(() => (galaxyOfPlain.resourceIds ?? []).includes(added), 10_000, '').catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
      const starState = await plain.orgTree.getState();
      const galaxyState = await plain.at('galaxy').orgTree.getState();
      const starRoot = starState[ROOT_NODE_ID];
      const galaxyRoot = galaxyState[ROOT_NODE_ID];
      const rootsDistinct = starRoot !== undefined && galaxyRoot !== undefined
        && starRoot.meta?.validFrom !== galaxyRoot.meta?.validFrom;
      const ok = (galaxyOfPlain.resourceIds ?? []).includes(added) && galaxyChanges > galaxyBefore
        && !(starTree.resourceIds ?? []).includes(added) && starChanges === starBefore
        && galaxyState[added] !== undefined && starState[added] === undefined && rootsDistinct;
      limb('limb 1 — subscribe', ok,
        `the Galaxy's tree ${(galaxyOfPlain.resourceIds ?? []).includes(added) ? 'holds' : 'LACKS'} the new node after ${galaxyChanges - galaxyBefore} change(s); `
        + `the Star's ${(starTree.resourceIds ?? []).includes(added) ? 'HOLDS it' : 'does not'} after ${starChanges - starBefore} change(s); `
        + `roots ${rootsDistinct ? 'distinct' : `NOT distinct (${starRoot?.meta?.validFrom} / ${galaxyRoot?.meta?.validFrom})`}`);
    }

    // ── LIMB 2: Version ─────────────────────────────────────────────────────────────────────────
    const galaxyOfVersioned = versioned.at('galaxy').resources.subscribeCurrent(ORG_TREE_QUERY);
    {
      const outcome = await settled(() => galaxyOfVersioned.ready);
      // Positive control: the same tab's own Star, which runs no version, refuses the made-up one.
      const own = await settled(() => versioned.orgTree.getState());
      const ok = outcome.error === undefined && (galaxyOfVersioned.resourceIds ?? []).includes(ROOT_NODE_ID) && reloads === 0
        && own.error?.name === 'OntologyStaleError';
      limb('limb 2 — version', ok,
        `the Galaxy's tree ${outcome.error ? `was REFUSED (${outcome.error.name}: ${outcome.error.message})` : 'was read'}; `
        + `told to reload ${reloads} time(s); its own Star answered ${own.error?.name ?? 'a tree (NOT stale)'}`);
    }

    // ── LIMB 3: Pair ────────────────────────────────────────────────────────────────────────────
    {
      const byPair = versioned.at(galaxyPair).resources.subscribeCurrent(ORG_TREE_QUERY);
      const outcome = await settled(() => byPair.ready);
      await afterBarrier(owner.client);
      const subscribes = treeSubscribes();
      const ok = outcome.error === undefined && (byPair.resourceIds ?? []).includes(ROOT_NODE_ID) && subscribes === 1;
      limb('limb 3 — pair', ok,
        `the pair's subscription ${outcome.error ? `was REFUSED (${outcome.error.message})` : 'is ready'}; the tab's tree subscribes logged: ${subscribes} (1 is shared)`);
      byPair[Symbol.dispose]();
    }

    // ── LIMB 4: Refused type ────────────────────────────────────────────────────────────────────
    {
      const messages = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
      const chatId = crypto.randomUUID();
      await owner.client.resources.transaction({
        [chatId]: { op: 'create', typeName: 'Chat', nodeId: ROOT_NODE_ID, value: { title: 'galaxy-tree-from-a-star' } },
      });
      const before = reloads;
      const query = await settled(() => versioned.at('galaxy').resources.queryCurrent(messages));
      const byId = await settled(() => versioned.at('galaxy').resources.read('_OrgNode', chatId));
      const control = await settled(() => owner.client.resources.queryCurrent(messages));
      const controlById = await settled(() => owner.client.resources.read('Chat', chatId));
      // The query names its type, so the Client refuses it and sends nothing. The read names an id,
      // whose type only the Galaxy knows, so the Galaxy refuses it.
      const ok = query.error?.name === 'InvalidArgumentError' && !query.threw && /another mesh node/.test(query.error.message)
        && byId.error?.name === 'InvalidArgumentError' && !byId.threw
        && control.error === undefined && controlById.error === undefined && controlById.value !== null && reloads === before;
      limb('limb 4 — refused type', ok,
        `a Message query at the Galaxy: ${query.error?.name ?? 'ANSWERED'}; _OrgNode naming a Chat's id: ${byId.error?.name ?? 'ANSWERED'}; `
        + `from the Galaxy's host: ${control.error?.name ?? 'answered'} and ${controlById.error?.name ?? 'answered'}; reloads ${reloads - before}`);
    }

    // ── LIMB 5: Refused write ───────────────────────────────────────────────────────────────────
    {
      const id = crypto.randomUUID();
      const write = await settled(() => versioned.at('galaxy').orgTree.ensureNode(id, ROOT_NODE_ID, `w-${id.slice(0, 8)}`, 'limb 5'));
      // Positive control: the same call from the Galaxy's host lands.
      const control = await addGalaxyNode('limb 5 control');
      const seen = await owner.client.orgTree.getState();
      await until(() => (galaxyOfVersioned.resourceIds ?? []).includes(control), 10_000, '').catch(() => {});
      const ok = write.error?.name === 'PermissionDeniedError' && seen[id] === undefined && seen[control] !== undefined;
      limb('limb 5 — refused write', ok,
        `ensureNode at the Galaxy: ${write.error?.name ?? 'RESOLVED'}; the node is ${seen[id] === undefined ? 'absent' : 'PRESENT'} from the Galaxy's host, `
        + `and the owner's own is ${seen[control] !== undefined ? 'present' : 'ABSENT'}`);
    }

    // ── LIMB 6: Bad address ─────────────────────────────────────────────────────────────────────
    {
      const read = (surface: () => MeshNodeSurface) => settled(() => surface().resources.read('_OrgNode', ROOT_NODE_ID));
      const undeclared = await read(() => versioned.at({ bindingName: 'NOT_A_BINDING', instanceName: galaxy }));
      const noScope = await read(() => versioned.at({ bindingName: 'GALAXY', instanceName: 'not.a.scope.at.all' }));
      const ownTier = await read(() => owner.client.at('star'));
      // Positive control: the good pair answers.
      const good = await read(() => versioned.at(galaxyPair));
      const all = [undeclared, noScope, ownTier];
      // The tier is the Client's own refusal, told apart from the Gateway's by its message.
      const ok = all.every((o) => o.error?.name === 'InvalidArgumentError' && !o.threw) && /beneath this page's scope/.test(ownTier.error?.message ?? '')
        && good.error === undefined && good.value !== null;
      limb('limb 6 — bad address', ok,
        `undeclared binding: ${undeclared.error?.name ?? 'ANSWERED'}; no scope: ${noScope.error?.name ?? 'ANSWERED'}; `
        + `at('star') from the Galaxy's host: ${ownTier.error?.name ?? 'ANSWERED'}; `
        + `thrown at the call: ${all.filter((o) => o.threw).length}; the good pair ${good.error ? `was REFUSED (${good.error.message})` : 'answered'}`);
    }

    // ── A member of the `.dev` Star with no admin bit, for the roster and the repair ─────────────
    const memberEmail = uniqueTestEmail();
    const memberBrowser = new Browser();
    let inviteLink: string;
    {
      const waiter = waitForEmail({ testToken, instance: dev, to: memberEmail, timeout: 60_000 });
      try {
        const summary = await owner.client.invite(dev, [{ email: memberEmail, scopeAdmin: false }]);
        assert.equal(summary.errors.length, 0, `the invite into ${dev} failed: ${JSON.stringify(summary.errors)}`);
        const html = (await waiter.emailPromise).html ?? '';
        const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(html)?.[1];
        assert.ok(href, `the invite into ${dev} carried no link`);
        inviteLink = href.replace(/&amp;/g, '&');
      } finally {
        waiter.cleanup();
      }
    }
    const { refreshToken } = await acceptInviteAndLogin({ baseUrl: origin, inviteLink, scope: dev, fetchImpl: memberBrowser.fetch });
    const memberSession = await refreshAccessToken(origin, { refreshToken, authScope: dev }, dev);
    const member = await openTab(memberBrowser, dev, memberSession);

    // ── LIMB 7: Roster ──────────────────────────────────────────────────────────────────────────
    {
      // The member holds the Star's tree and not the Galaxy's, so the two rosters differ by them.
      const memberTree = member.resources.subscribeCurrent(ORG_TREE_QUERY);
      await within(memberTree.ready, 'the member\'s tree');
      const starRoster = plain.subscribeCurrentSubscribers(ORG_TREE_QUERY);
      const galaxyRoster = plain.at('galaxy').subscribeCurrentSubscribers(ORG_TREE_QUERY);
      const ready = await settled(() => Promise.all([starRoster.ready, galaxyRoster.ready]));
      await until(() => starRoster.subscribers.some((s) => s.sub === memberSession.sub), 10_000, '').catch(() => {});
      const subs = (roster: { subscribers: Array<{ sub: string }> }) => roster.subscribers.map((s) => s.sub);
      const ok = ready.error === undefined && subs(starRoster).includes(memberSession.sub) && subs(starRoster).includes(starSession.sub)
        && !subs(galaxyRoster).includes(memberSession.sub) && subs(galaxyRoster).includes(starSession.sub);
      limb('limb 7 — roster', ok,
        `${ready.error ? `a roster NEVER ARRIVED (${ready.error.message}); ` : ''}the Star's roster ${subs(starRoster).includes(memberSession.sub) ? 'names' : 'LACKS'} the member among ${subs(starRoster).length}; `
        + `the Galaxy's ${subs(galaxyRoster).includes(memberSession.sub) ? 'NAMES them' : 'does not'} among ${subs(galaxyRoster).length}`);
      starRoster[Symbol.dispose]();
      galaxyRoster[Symbol.dispose]();
    }

    // ── LIMB 8: Repair ──────────────────────────────────────────────────────────────────────────
    {
      // A node only the Galaxy's tree has and one only the Star's has, with the member's read at each.
      const galaxyNode = await addGalaxyNode('limb 8');
      const starNode = crypto.randomUUID();
      await plain.orgTree.ensureNode(starNode, ROOT_NODE_ID, `s-${starNode.slice(0, 8)}`, 'limb 8');
      await galaxyTree.setPermission(galaxyNode, memberSession.sub, 'read');
      await plain.orgTree.setPermission(starNode, memberSession.sub, 'read');
      await within(Promise.all([member.orgTree.open(), member.at('galaxy').orgTree.open()]), 'the member\'s two trees');
      const statusAt = (nodeId: string) => ({ typeName: '_InviteStatus', nodeId, filter: { 'value.node': nodeId } });
      const open = async () => {
        const atGalaxy = member.at('galaxy').resources.subscribeCurrent(statusAt(galaxyNode));
        const atStar = member.resources.subscribeCurrent(statusAt(starNode));
        const ready = await Promise.all([settled(() => atGalaxy.ready), settled(() => atStar.ready)]);
        return { atGalaxy, atStar, refused: ready.map((r) => r.error?.message).filter(Boolean) };
      };
      // Revoke at the Galaxy: the Galaxy's query ends and the Star's goes on.
      const first = await open();
      await galaxyTree.revokePermission(galaxyNode, memberSession.sub);
      await until(() => first.atGalaxy.readError !== undefined, 10_000, '').catch(() => {});
      await new Promise((r) => setTimeout(r, 1_000));
      const firstOk = first.refused.length === 0 && first.atGalaxy.readError?.name === 'PermissionDeniedError' && first.atStar.readError === undefined;
      first.atGalaxy[Symbol.dispose]();
      first.atStar[Symbol.dispose]();
      // And the reverse, after the grant at the Galaxy is back.
      await galaxyTree.setPermission(galaxyNode, memberSession.sub, 'read');
      const second = await open();
      await plain.orgTree.revokePermission(starNode, memberSession.sub);
      await until(() => second.atStar.readError !== undefined, 10_000, '').catch(() => {});
      await new Promise((r) => setTimeout(r, 1_000));
      const secondOk = second.refused.length === 0 && second.atStar.readError?.name === 'PermissionDeniedError' && second.atGalaxy.readError === undefined;
      limb('limb 8 — repair', firstOk && secondOk,
        `revoked at the Galaxy: its query ${first.atGalaxy.readError?.name ?? 'GOES ON'}, the Star's ${first.atStar.readError?.name ?? 'goes on'}; `
        + `revoked at the Star: its query ${second.atStar.readError?.name ?? 'GOES ON'}, the Galaxy's ${second.atGalaxy.readError?.name ?? 'goes on'}`
        + `${[...first.refused, ...second.refused].length ? `; refused at open: ${[...first.refused, ...second.refused].join(' | ')}` : ''}`);
      second.atGalaxy[Symbol.dispose]();
      second.atStar[Symbol.dispose]();
    }

    /** The reaps the Galaxy logged for the made-up-version tab's id. */
    const reaps = () => distinct(debugLines(stack.logs()).filter((l) => l.message === 'update not delivered'
      && clientIdIn(l.data) === versionedId && l.data.name === 'ClientDisconnectedError'));

    // ── LIMB 9: Reconnect, held past the Gateway's grace ────────────────────────────────────────
    {
      /** The catch-ups the Galaxy answered this tab for its tree query. */
      const catchUps = () => distinct(debugLines(stack.logs()).filter((l) => l.message === 'catch-up answered'
        && l.data.instanceName === galaxy && clientIdIn(l.data) === versionedId && TREE_HASH in (l.data.queries ?? {})));
      const catchUpsBefore = catchUps();
      socketLog.holdMs = 8_000;
      socketLog.current!.drop();
      await until(() => versioned.connectionState === 'reconnecting', 5_000, 'limb 9: the tab never saw its socket drop');
      const inGap = await addGalaxyNode('limb 9, in the gap'); // answered ClientDisconnectedError once the grace runs out
      await until(() => versioned.connectionState === 'connected', 20_000, 'limb 9: the tab never came back');
      // Its tree query catches up from its moment, once, so the gap's node is there with the next one.
      const next = await addGalaxyNode('limb 9, after the reconnect');
      await until(() => (galaxyOfVersioned.resourceIds ?? []).includes(next), 15_000, '').catch(() => {});
      await waitForDebugLines(stack, () => reaps() > 0, 'limb 9\'s reap').catch(() => {});
      await waitForDebugLines(stack, () => catchUps() > catchUpsBefore, 'limb 9\'s catch-up at the Galaxy').catch(() => {});
      const caughtUp = catchUps() - catchUpsBefore;
      const ok = reaps() > 0 && caughtUp === 1 && (galaxyOfVersioned.resourceIds ?? []).includes(next)
        && (galaxyOfVersioned.resourceIds ?? []).includes(inGap) && galaxyOfVersioned.readError === undefined && reloads === 0;
      limb('limb 9 — reconnect', ok,
        `the gap's push was ${reaps() > 0 ? 'reaped' : 'NOT reaped'}; catch-ups the Galaxy answered after the reconnect: ${caughtUp} (1 is the tree's); `
        + `the next node ${(galaxyOfVersioned.resourceIds ?? []).includes(next) ? 'arrived' : 'is LOST'}, the gap's ${(galaxyOfVersioned.resourceIds ?? []).includes(inGap) ? 'is held' : 'is LOST'}; `
        + `reloads ${reloads}${galaxyOfVersioned.readError ? `; the query ENDED: ${galaxyOfVersioned.readError.message}` : ''}`);
    }

    // ── LIMB 10: Reaper ─────────────────────────────────────────────────────────────────────────
    {
      const before = reaps();
      // The network takes the socket and never gives one back, as a closed laptop does.
      socketLog.holdMs = 10 * 60_000;
      socketLog.current!.drop();
      await until(() => versioned.connectionState !== 'connected', 5_000, 'limb 10: the tab never saw its socket drop');
      await new Promise((r) => setTimeout(r, 6_000)); // past the Gateway's 5 s grace
      await addGalaxyNode('limb 10');
      await waitForDebugLines(stack, () => reaps() > before, 'limb 10\'s reap').catch(() => {});
      const reaped = reaps();
      // The reap removed the tab's row, so the Galaxy's next commit sends it nothing. The other
      // tab holding that commit's node is the barrier: the Galaxy has sent what it had to send.
      const next = await addGalaxyNode('limb 10, after the reap');
      const atGalaxy = plain.at('galaxy').orgTree;
      let arrived = false;
      for (let tries = 0; tries < 50 && !arrived; tries++) {
        arrived = (await atGalaxy.getState())[next] !== undefined;
        if (!arrived) await new Promise((r) => setTimeout(r, 200));
      }
      await new Promise((r) => setTimeout(r, 2_000));
      await settleForAbsence();
      const ok = reaped > before && arrived && reaps() === reaped;
      limb('limb 10 — reaper', ok,
        `the Galaxy's push to the closed tab was ${reaped > before ? 'reaped by its id' : 'NOT reaped'}; `
        + `its next commit ${arrived ? 'reached the other tab' : 'NEVER REACHED the other tab'} and was sent to the closed one ${reaps() - reaped} time(s)`);
    }

    // ── LIMB 11: Store ──────────────────────────────────────────────────────────────────────────
    {
      // A page as a generated app builds it, with no version, as a Star's is before its first build.
      const tab = ownerBrowser.context(scopeUrlOf(stack, dev));
      const page = createNebulaClient({
        baseUrl: scopeUrlOf(stack, dev), platformOrigin: origin,
        fetch: tab.fetch, sessionStorage: tab.sessionStorage, BroadcastChannel: tab.BroadcastChannel,
        onShouldRefreshUI: () => {},
      });
      const scope = effectScope();
      disposers.push(() => { scope.stop(); try { page.client[Symbol.dispose](); } catch { /* already */ } tab.close(); });
      await within(page.ready, 'limb 11\'s page');
      type Entry = { value?: { label?: string }; meta?: { validFrom?: string } } | null | undefined;
      const store = page.store as unknown as { resources: Record<string, Record<string, Entry>>; at: (tier: string) => Record<string, Record<string, Entry>> };
      // A component's read: it subscribes the Galaxy's root at the Galaxy.
      scope.run(() => effect(() => { void store.at('galaxy')._OrgNode[ROOT_NODE_ID]; }));
      await within(page.client.at('galaxy').orgTree.open() ?? Promise.resolve(), 'limb 11\'s tree at the Galaxy');
      const added = await addGalaxyNode('limb 11');
      const listed = () => Object.keys(store.at('galaxy')._OrgNode);
      await until(() => listed().includes(added) && store.resources._OrgNode?.[ROOT_NODE_ID] != null, 15_000, '').catch(() => {});
      const galaxyRoot = store.at('galaxy')._OrgNode[ROOT_NODE_ID];
      const ownRoot = store.resources._OrgNode?.[ROOT_NODE_ID];
      const truth = (await owner.client.orgTree.getState())[ROOT_NODE_ID];
      const own = Object.keys(store.resources._OrgNode ?? {});
      const ok = galaxyRoot?.meta?.validFrom !== undefined && galaxyRoot.meta.validFrom === truth?.meta?.validFrom
        && ownRoot?.meta?.validFrom !== undefined && ownRoot.meta.validFrom !== galaxyRoot.meta.validFrom
        && listed().includes(added) && store.at('galaxy')._OrgNode[added]?.value?.label === 'limb 11'
        && !own.includes(added) && own.includes(ROOT_NODE_ID);
      limb('limb 11 — store', ok,
        `store.at('galaxy') ${galaxyRoot?.meta?.validFrom === truth?.meta?.validFrom && galaxyRoot ? 'holds the Galaxy\'s root' : `does NOT hold the Galaxy's root (${galaxyRoot?.meta?.validFrom} / ${truth?.meta?.validFrom})`}; `
        + `the page's own root is ${ownRoot?.meta?.validFrom === undefined ? 'MISSING' : ownRoot.meta.validFrom === galaxyRoot?.meta?.validFrom ? 'the SAME entry' : 'another'}; `
        + `the owner's node is ${listed().includes(added) ? 'listed' : 'NOT listed'} at the Galaxy among ${listed().length} and ${own.includes(added) ? 'LISTED' : 'not listed'} among the page's own ${own.length}`);
    }

    limb('no reload on the versionless tab', plainReloads === 0, `told to reload ${plainReloads} time(s)`);
  } finally {
    for (const dispose of disposers.reverse()) dispose();
  }
  assert.equal(failures.length, 0, `galaxy-tree-from-a-star failed:\n  ${failures.join('\n  ')}`);
  console.log('  ✓ galaxy-tree-from-a-star: a Star\'s page holds its Galaxy\'s tree under the Galaxy\'s own address');
}
