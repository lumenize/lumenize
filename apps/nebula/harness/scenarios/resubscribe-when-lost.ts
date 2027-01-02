/**
 * **Every new connection sends one batch at each host the tab holds anything at, with no wait** —
 * so a tab comes back from a blip, a freeze, a lost socket or a token rotation holding what its
 * hosts hold now.
 *
 * The limbs all run, with the verdict at the end (`live-scenarios.md`). Each drives a product path.
 * What no product path makes happen on demand happens at the edge: a debugger pause through
 * Playwright's CDP session for a tab the browser suspends, and a scenario-local socket for a
 * reconnect the network holds back. ⚠️ CDP's `Page.setWebLifecycleState: frozen` is NOT a freeze
 * here: measured 2026-10-05, a page so frozen kept answering every push over its socket, so limb 1
 * passed with no 4408 close at all. `Debugger.pause` stops the page's script until it resumes.
 *  1. **Studio, frozen past its host node's 30 s wait, is closed with 4408**, wakes inside the grace
 *     period, sends its batch, and renders the next message. Mutation: no 4408 close. Its thread
 *     comes back through that batch, with the message posted while it was frozen and no list read
 *     whole, as the host's `sync answered` lines show (1b). Mutation: answer every held list
 *     `readWhole`.
 *  2. **A token rotation's new connection sends one batch, which writes no row**, and the next write
 *     arrives. Mutation: write each named row again.
 *  3. **A reconnect held 2 s** sends one batch at each host the tab holds anything at, and the
 *     change sent in the gap is applied once. Mutation: send no batch on a new connection.
 *  4. **A reconnect held 30 s, past the 5 s grace period**: the tab's batch writes each row again
 *     and names the Chat, and it receives the next write. The reaper's receipt shows
 *     the message sent while it was away reaped its row. Mutation: send no batch on a new connection.
 *  5. **A second connection under the same name** closes the first with 4409, and the next message
 *     arrives on it. Mutation: leave the first socket open on a supersede.
 *  6. **A member promoted to admin while subscribed** keeps reading the Chat they hold by id once the
 *     grant they were first read under is revoked. The revoke's message starts a batch on the socket
 *     the refreshed token opened, under claims that admit the Chat by dominion. Mutation: check the
 *     batch's access with no dominion.
 *  7. **Accepting a broader membership in another tab** moves this tab to its new `sub`, and it keeps
 *     receiving updates. Mutation: keep the first name, and the tab loops on 403.
 *  8. **A profile comes back.** Bob renames himself while Alice's tab is away past the grace
 *     period, and the Profile's push to her fails, as its reaper receipt shows. Once she is back,
 *     her tab shows his new name. Mutation: send again only the profile subscribes still waiting.
 *     The receipt is what makes that red, since a push that reached her would bring the name with
 *     no restore.
 *  9. **A 200 ms blip inside the grace period** sends one batch at each host, each within 250 ms of
 *     the new connection. Mutation: wait on every new connection.
 * 10. **A save in flight while the socket stays down past the grace period** is sent again on the
 *     new connection and resolves once, at the version the first send committed. Mutation: skip the
 *     transactions' resend on a new connection.
 * 11. **A roster comes back.** Carol joins a list while the watching tab is away past the grace
 *     period, and Dave joins once it is back. The roster the tab watches shows both. Mutation: skip
 *     the rosters' resend on a new connection.
 *
 * Limbs 2, 6 and 7 wait for a real token to come due: `bootVars` sets the shortest supported
 * lifetime, so a call 90 s after a token's mint rotates its socket. Those tabs open first and wait
 * while the other limbs run. Real logins throughout (ADR-009 rung 1); a member arrives by a real
 * invite email. The log halves read the Worker's logs, in both venues. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail, extractMagicLink } from '@lumenize/email-test/client';
import { RECOMMENDED_MIN_TTL_SECONDS } from '@lumenize/mesh/client';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { StudioClient, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, waitForHost, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { provisionAndLogin, refreshAccessToken, acceptInviteAndLogin, foundTenantStar } from '../../test/lib/email-login';
import { sharedApp } from '../lib/shared-app';
import { testSlug } from '../lib/test-scopes';
import { clientIdIn, debugLines, loggedAfter, LOG_WAIT_MS, newestLogged, settleForAbsence, syncAnswers, waitForDebugLines } from '../lib/stdio';
import { bootStudioVite, launchChromium, instrumentedPage, captureArtifacts } from '../lib/browser';
import { GRACE_PERIOD_MS, socketFor, type SocketLog } from '../lib/socket-stand-in';

export const needsContainer = false;
export const bootVars = {
  AUTH_ACCESS_TOKEN_TTL: String(RECOMMENDED_MIN_TTL_SECONDS),
  DEBUG: 'nebula.Resources.subscribers,nebula.Resources.reap,nebula.Resources.sync,nebula.Resources.push,nebula-auth.Profile.reap,lmz.mesh.ClientGateway.socketClosed',
};

/** A tab that counts the resource updates it applies, keeps the last one, and records each title. */
class TabClient extends NebulaClient {
  pushes = 0;
  last: unknown;
  /** The title of each Chat version applied, in order. */
  titles: string[] = [];
  /** The one path a resource held by id takes into the tab, from a batch's step, and no `@mesh()`. */
  override applyResourceUpdate(resourceType: string, resourceId: string, result: any, from?: Parameters<NebulaClient['applyResourceUpdate']>[3]): void {
    this.pushes += 1;
    this.last = result;
    const title = result?.value?.title;
    if (typeof title === 'string') this.titles.push(title);
    return super.applyResourceUpdate(resourceType, resourceId, result, from);
  }

  /**
   * The moment of each message a host sent this tab, whether its store holds anything or not. A
   * tab whose row another tab of its name made hears that row's messages here.
   */
  messaged: string[] = [];
  override applyPush(...[message, from]: Parameters<NebulaClient['applyPush']>): void {
    this.messaged.push(message.moment);
    return super.applyPush(message, from);
  }
}

/** Every batch's first page a tab's socket sent, with the host it named. */
function batchFrames(log: SocketLog & { sentFrames?: Array<{ at: number; text: string }> }) {
  return (from = 0) => (log.sentFrames ?? []).filter((f) => f.at >= from && f.text.includes('"sync"') && !f.text.includes('cursor'))
    .map((f) => ({ at: f.at, host: (JSON.parse(f.text) as { instance?: string }).instance }));
}

/** A socket log that records each frame the tab sends. */
function recordingLog(): SocketLog & { sentFrames: Array<{ at: number; text: string }> } {
  const log: SocketLog & { sentFrames: Array<{ at: number; text: string }> } = { connectedAt: [], holdMs: 0, sentFrames: [] };
  log.onSend = (text) => { if (text.startsWith('{')) log.sentFrames.push({ at: Date.now(), text }); };
  return log;
}

async function until(ready: () => boolean, ms: number, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`${what} (after ${ms} ms)`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await sharedApp(stack, testToken);
  const galaxy = app.galaxy;
  const failures: string[] = [];
  const limb = (name: string, ok: boolean, detail: string) => {
    console.log(`  ${ok ? '✓' : '✗'} ${name} — ${detail}`);
    if (!ok) failures.push(`${name}: ${detail}`);
  };
  const disposers: Array<() => void> = [];

  /** A tab on `scope`'s host, renewing through `browser`'s cookie jar as a page does. */
  const openTab = async (browser: Browser, scope: string, session: { accessToken: string; sub: string },
    extra: { WebSocket?: typeof WebSocket; instanceName?: string; onProfile?: () => void } = {}): Promise<TabClient> => {
    await waitForHost(scopeUrlOf(stack, scope));
    const ctx = browser.context(scopeUrlOf(stack, scope));
    const client = new TabClient({
      baseUrl: scopeUrlOf(stack, scope),
      platformOrigin: origin,
      ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      accessToken: session.accessToken,
      instanceName: extra.instanceName ?? `${session.sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch,
      sessionStorage: ctx.sessionStorage,
      BroadcastChannel: ctx.BroadcastChannel,
      ...(extra.WebSocket ? { WebSocket: extra.WebSocket } : {}),
    });
    if (extra.onProfile) client.onProfileUpdate(extra.onProfile);
    disposers.push(() => { try { client[Symbol.dispose](); } catch { /* already */ } ctx.close(); });
    await until(() => client.connectionState === 'connected', 30_000, `a tab on ${scope} never connected`);
    return client;
  };

  /** A member of `scope`, invited by the owner and accepted through `browser`, so its jar renews. */
  const invitedMember = async (owner: Driver, browser: Browser, scope: string, email: string, scopeAdmin = false) => {
    const waiter = waitForEmail({ testToken, instance: scope, to: email, timeout: 60_000 });
    let link: string;
    try {
      const summary = await owner.client.invite(scope, [{ email, scopeAdmin }]);
      assert.equal(summary.errors.length, 0, `invite into ${scope} failed: ${JSON.stringify(summary.errors)}`);
      const html = (await waiter.emailPromise).html ?? '';
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(html)?.[1];
      assert.ok(href, `the invite into ${scope} carried no link`);
      link = href.replace(/&amp;/g, '&');
    } finally {
      waiter.cleanup();
    }
    const { refreshToken } = await acceptInviteAndLogin({ baseUrl: origin, inviteLink: link, scope, fetchImpl: browser.fetch });
    return refreshAccessToken(origin, { refreshToken, authScope: scope }, scope);
  };

  /** Each `sync answered` line the hosts logged for the client `clientId`. */
  const syncLines = (clientId: string) => syncAnswers(debugLines(stack.logs()), clientId);

  /** A tab of the app's owner, signed in through its own cookie jar, so it renews past the
   *  scenario's short token lifetime as a page does. */
  const ownerTab = async (extra: Parameters<typeof openTab>[3] = {}) => {
    const browser = new Browser();
    const session = await provisionAndLogin({ baseUrl: origin, scope: galaxy, email: app.ownerEmail, testToken, fetchImpl: browser.fetch });
    return openTab(browser, galaxy, session, extra);
  };

  // The owner invites and edits the tree; signed in without a session, so it renews too.
  const owner = await connectDriver(stack, { scope: galaxy, email: app.ownerEmail });
  disposers.push(() => owner.dispose());
  try {
    // ── The Chat every galaxy limb watches, renamed by a seeder that is subscribed to it ──────────
    const seeder = await ownerTab();
    const chatId = crypto.randomUUID();
    await seeder.resources.transaction({
      [chatId]: { op: 'create', typeName: 'Chat', nodeId: ROOT_NODE_ID, value: { title: 'resub-0' } },
    });
    await seeder.resources.subscribe('Chat', chatId).snapshot;
    let renames = 0;
    /** Rename the Chat, answering the commit's moment. */
    const rename = async (): Promise<string> => {
      renames += 1;
      const outcome = await seeder.resources.transaction({ [chatId]: { op: 'update', typeName: 'Chat', value: { title: `resub-${renames}` } } as any });
      return (outcome.resources[chatId] as { validFrom: string }).validFrom;
    };

    // ── Tabs for the limbs that wait on a token coming due, opened first ─────────────────────────
    // Limb 2: the owner, renewing through its own jar, recording when each connection came.
    const log2 = recordingLog();
    const tab2 = await ownerTab({ WebSocket: socketFor(log2) });
    await tab2.resources.subscribe('Chat', chatId).snapshot;
    // A list too, so the rotation's batch has a query row to leave alone as well as a resource row.
    await tab2.resources.subscribeCurrent({ typeName: 'Chat', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true }).ready;

    // Limb 6: a plain member reading a Chat by a grant at its node, which the owner revokes after
    // the member is promoted. The host keeps the verdict it subscribed under on the row.
    const browser6 = new Browser();
    const email6 = uniqueTestEmail();
    const member6 = await invitedMember(owner, browser6, galaxy, email6);
    const tab6 = await openTab(browser6, galaxy, member6);
    const grantedNode = crypto.randomUUID();
    await owner.client.orgTree.ensureNode(grantedNode, ROOT_NODE_ID, testSlug('granted'), 'Granted');
    await owner.client.orgTree.setPermission(grantedNode, member6.sub, 'read');
    const grantedChat = crypto.randomUUID();
    await owner.client.resources.transaction({
      [grantedChat]: { op: 'create', typeName: 'Chat', nodeId: grantedNode, value: { title: 'read by a grant' } },
    });
    const sub6 = tab6.resources.subscribe('Chat', grantedChat);
    await sub6.snapshot;

    // Limb 7: a plain member of a tenant Star, on the Star's host, watching their own Profile. The
    // Star has installed no version, so it pushes a tab nothing of its own, and a Profile's push
    // reaches a tab through its host's socket. It is written first, since a Profile nobody has
    // written keeps no subscriber.
    const star = `${galaxy}.${testSlug('resub')}`;
    assert.notEqual(await foundTenantStar({ baseUrl: origin, star, testToken }), null, `claim-star found ${star} already claimed`);
    const browser7 = new Browser();
    const email7 = uniqueTestEmail();
    const member7 = await invitedMember(owner, browser7, star, email7);
    let heard7 = 0;
    const tab7 = await openTab(browser7, star, member7, { onProfile: () => { heard7 += 1; } });
    await tab7.patchMyProfile({ nickname: 'before the move' });
    const profile7 = tab7.subscribeProfile(tab7.claims.profileId);
    disposers.push(() => { try { profile7[Symbol.dispose](); } catch { /* already */ } });
    await profile7.snapshot;
    await until(() => heard7 > 0, 15_000, 'the tenant tab never received its Profile');

    // The changes limbs 6 and 7 wait to see: a promotion, and a broader membership accepted in
    // another tab of the same browser.
    await owner.client.invite(galaxy, [{ email: email6, scopeAdmin: true }]);
    await invitedMember(owner, browser7, galaxy, email7, true);

    /** A tab of the owner's on a recording socket, holding the Chat by id, a list, and the Universe's tree. */
    const twoHostTab = async () => {
      const log = recordingLog();
      const tab = await ownerTab({ WebSocket: socketFor(log) });
      await tab.resources.subscribe('Chat', chatId).snapshot;
      const list = tab.resources.subscribeCurrent({ typeName: 'Chat', nodeId: ROOT_NODE_ID, filter: {}, allowScan: true });
      await list.ready;
      await tab.at('universe').orgTree.getState();
      return { tab, log, batches: batchFrames(log) };
    };

    // ── LIMB 3: a reconnect held 2 s, inside the grace period ────────────────────────────────────
    {
      const { tab, log, batches } = await twoHostTab();
      log.holdMs = 2_000;
      const dropped = Date.now();
      log.current!.drop();
      await until(() => tab.connectionState === 'reconnecting', 5_000, 'limb 3: the tab never saw its socket drop');
      await rename(); // sent while the tab is away, inside the grace period
      const title = `resub-${renames}`;
      await until(() => tab.connectionState === 'connected', 15_000, 'limb 3: the tab never came back');
      await until(() => tab.titles.includes(title), 10_000, '').catch(() => {});
      // Past the time a second batch for the gap's message would take.
      await new Promise((r) => setTimeout(r, 1_500));
      const hosts = batches(dropped).map((b) => b.host);
      const applied = tab.titles.filter((t) => t === title).length;
      const away = log.connectedAt.at(-1)! - dropped;
      const ok = away >= 2_000 && away < GRACE_PERIOD_MS && applied === 1 && hosts.length === 2 && new Set(hosts).size === 2;
      limb('limb 3 — a reconnect held 2 s', ok, `away ${away} ms, inside the ${GRACE_PERIOD_MS} ms grace period; `
        + `the change sent in the gap was applied ${applied} time(s); batches after the reconnect at ${JSON.stringify(hosts)}`);
    }

    /**
     * Wait, up to 20 s, for the host to log that it saw `id`'s socket close. A push sent while the
     * host still holds the socket open waits as a call and is sent again on the next socket, so it
     * would reap nothing. Deployed, a tab notices its drop before the host does, and the host's line
     * can arrive after the bound, so this only orders the two: each limb's reap decides it. A limb
     * calling it holds its socket 30 s, so the push's 5 s grace runs out before the tab comes back.
     */
    const hostSawDrop = (id: string, what: string): Promise<boolean> => waitForDebugLines(stack, (all) => all.some((l) =>
      l.message === 'grace period started' && typeof l.data.instanceName === 'string' && l.data.instanceName.endsWith(`/${id}`)),
    `${what}: the host closing the tab's socket`, 20_000).then(() => true, () => false);

    // ── LIMB 4: a reconnect held 30 s, past the 5 s grace period ─────────────────────────────────
    {
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      const tab = await ownerTab({ WebSocket: socketFor(log) });
      await tab.resources.subscribe('Chat', chatId).snapshot;
      const id = tab.lmz.instanceName!;
      await waitForDebugLines(stack, () => syncLines(id).length > 0, "limb 4: the tab's first batch");
      log.holdMs = 30_000;
      log.current!.drop();
      await until(() => tab.connectionState === 'reconnecting', 5_000, 'limb 4: the tab never saw its socket drop');
      await hostSawDrop(id, 'limb 4');
      await rename(); // answered ClientDisconnectedError once the grace period runs out
      await until(() => tab.connectionState === 'connected', 45_000, 'limb 4: the tab never came back');
      // Its batch writes the row again; the next write must arrive on it.
      await new Promise((r) => setTimeout(r, 1_000));
      const pushesBefore = tab.pushes;
      await rename();
      await until(() => tab.pushes > pushesBefore, 10_000, '').catch(() => {});
      await waitForDebugLines(stack, (all) => all.some((l) => l.message === 'update not delivered' && clientIdIn(l.data) === id), 'limb 4\'s reap')
        .catch(() => {});
      const reap = debugLines(stack.logs()).find((l) => l.message === 'update not delivered' && clientIdIn(l.data) === id
        && l.data.name === 'ClientDisconnectedError');
      // The batch after the reap: it names the Chat, and writes the row the reap removed.
      const rewrote = reap !== undefined && syncLines(id).some((l) => loggedAfter(l, reap)
        && (l.data.subscriptions as Record<string, string> | undefined)?.[chatId] !== undefined && Number(l.data.rowsWritten) > 0);
      const ok = tab.pushes > pushesBefore && reap !== undefined && rewrote;
      limb('limb 4 — a reconnect held 30 s, past the grace period', ok,
        `next write ${tab.pushes > pushesBefore ? 'arrived' : 'LOST'}; the gap's message reaped the row: ${reap !== undefined}; `
          + `a batch after the reap named the Chat and wrote its row: ${rewrote}`);
    }

    // ── LIMB 5: a second connection under the same name ──────────────────────────────────────────
    {
      const first = await ownerTab();
      await first.resources.subscribe('Chat', chatId).snapshot;
      const second = await ownerTab({ instanceName: first.lmz.instanceName! });
      // The first was closed with 4409; dispose it before its reconnect supersedes the second.
      const superseded = await until(() => first.connectionState === 'reconnecting', 5_000, '').then(() => true, () => false);
      first[Symbol.dispose]();
      // The second holds nothing itself: the row its message comes for is the first tab's.
      const heardBefore = second.messaged.length;
      const renamed = await rename();
      const heard = () => second.messaged.slice(heardBefore).includes(renamed);
      await until(heard, 10_000, '').catch(() => {});
      limb('limb 5 — a second connection under the same name', superseded && heard(),
        `the first ${superseded ? 'was closed' : 'stayed open'}; the next message ${heard() ? 'arrived on the second' : 'never arrived'}`);
    }

    // ── LIMB 8: a profile comes back ───────────────────────────────────────────────────────────
    // Alice watches Bob's profile from a tab held away past the grace period while Bob renames
    // himself, so the Profile's push to her fails and its reaper drops her row. Her next connection
    // subscribes the profile again, which brings the new name.
    {
      const browser8 = new Browser();
      const bob = await invitedMember(owner, browser8, galaxy, uniqueTestEmail());
      const bobTab = await openTab(browser8, galaxy, bob);
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      const alice = await ownerTab({ WebSocket: socketFor(log) });
      const profileId = bobTab.claims.profileId;
      const heard: string[] = [];
      alice.onProfileUpdate((id, snapshot) => {
        if (id === profileId) heard.push((snapshot?.value as { nickname?: string } | undefined)?.nickname ?? '');
      });
      // Written first: a Profile nobody has written registers no subscriber, so its push could not fail.
      await bobTab.patchMyProfile({ nickname: 'before' });
      await alice.subscribeProfile(profileId).snapshot;
      const id = alice.lmz.instanceName!;
      log.holdMs = 30_000;
      log.current!.drop();
      await until(() => alice.connectionState === 'reconnecting', 5_000, 'limb 8: the tab never saw its socket drop');
      await hostSawDrop(id, 'limb 8');
      await bobTab.patchMyProfile({ nickname: 'renamed-while-away' }); // its push to Alice fails once the grace period runs out
      await until(() => alice.connectionState === 'connected', 45_000, 'limb 8: the tab never came back');
      const isReap = (l: { namespace: string; message: string; data: Record<string, any> }) => l.namespace === 'nebula-auth.Profile.reap'
        && l.message === 'update not delivered' && clientIdIn(l.data) === id && l.data.name === 'ClientDisconnectedError';
      await waitForDebugLines(stack, (all) => all.some(isReap), 'limb 8\'s reap').catch(() => {});
      const reaped = debugLines(stack.logs()).some(isReap);
      await until(() => heard.includes('renamed-while-away'), 10_000, '').catch(() => {});
      limb('limb 8 — a profile comes back', heard.includes('renamed-while-away') && reaped,
        `Alice's tab heard ${JSON.stringify(heard)}; the away rename's push reaped her row: ${reaped}`);
    }

    // ── LIMB 9: a 200 ms blip inside the grace period ────────────────────────────────────────────
    {
      const { tab, log, batches } = await twoHostTab();
      let lastIn = Date.now();
      const connectedBefore = log.connectedAt.length;
      const onReceive = log.onReceive;
      log.onReceive = (text) => { lastIn = Date.now(); onReceive?.(text); };
      // A message landing just after the reconnect starts a batch of its own, which would pass for
      // the new connection's. So the socket is dropped only once it has gone quiet.
      await until(() => Date.now() - lastIn > 500, 10_000, 'limb 9: the tab never went quiet');
      log.holdMs = 200;
      const dropped = Date.now();
      log.current!.drop();
      await until(() => log.connectedAt.length > connectedBefore && tab.connectionState === 'connected', 10_000, 'limb 9: the tab never came back');
      await until(() => batches(dropped).length >= 2, 5_000, '').catch(() => {});
      // Past any wait a second batch at one host would take.
      await new Promise((r) => setTimeout(r, 1_000));
      const sent = batches(dropped);
      const reconnectedAt = log.connectedAt.slice(connectedBefore);
      const lags = sent.map((b) => b.at - reconnectedAt[0]!);
      const ok = sent.length === 2 && new Set(sent.map((b) => b.host)).size === 2 && lags.every((ms) => ms >= 0 && ms < 250);
      limb('limb 9 — a 200 ms blip', ok,
        `batches after the blip at ${JSON.stringify(sent.map((b) => b.host))}, sent ${JSON.stringify(lags)} ms after the new connection; statuses at ${JSON.stringify(reconnectedAt.map((t) => t - dropped))} and batches at ${JSON.stringify(sent.map((b) => b.at - dropped))} ms after the drop`);
    }

    // ── LIMB 10: a save in flight while the socket stays down past the grace period ──────────────
    {
      const log = recordingLog();
      const tab = await ownerTab({ WebSocket: socketFor(log) });
      const id = crypto.randomUUID();
      let sends = 0;
      let armed = true;
      let dropped = 0;
      const record = log.onSend!;
      log.onSend = (text) => {
        record(text);
        if (!text.includes('"transaction"') || !text.includes(id)) return;
        sends += 1;
        if (!armed) return;
        armed = false;
        // After the frame left, and before any answer can arrive on this socket.
        log.holdMs = 8_000;
        queueMicrotask(() => { dropped = Date.now(); log.current!.drop(); });
      };
      const saved = tab.resources.transaction({ [id]: { op: 'create', typeName: 'Chat', nodeId: ROOT_NODE_ID, value: { title: 'saved while away' } } } as any)
        .then((outcome) => outcome, (err: Error) => err);
      const outcome = await Promise.race([saved, new Promise<'pending'>((r) => setTimeout(() => r('pending'), 25_000))]);
      const committed = outcome !== 'pending' && !(outcome instanceof Error) && outcome.kind === 'committed';
      const read = committed ? await owner.client.resources.read('Chat', id) : undefined;
      const once = committed && read?.meta.validFrom === (outcome.resources[id] as { validFrom?: string }).validFrom;
      const away = log.connectedAt.at(-1)! - dropped;
      limb('limb 10 — a save in flight past the grace period', away > GRACE_PERIOD_MS && committed && sends === 2 && once,
        `away ${away} ms, past the ${GRACE_PERIOD_MS} ms grace period; the save ${outcome === 'pending' ? 'never settled' : outcome instanceof Error ? `rejected with ${outcome.name}` : outcome.kind}; `
          + `sent ${sends} time(s); it answered the version the host holds: ${once}`);
    }

    // ── LIMB 11: a roster comes back ─────────────────────────────────────────────────────────────
    {
      const rosterNode = crypto.randomUUID();
      await owner.client.orgTree.ensureNode(rosterNode, ROOT_NODE_ID, testSlug('roster'), 'Roster');
      const query = { typeName: 'Chat', nodeId: rosterNode, filter: {} };
      const join = async () => {
        const browser = new Browser();
        const member = await invitedMember(owner, browser, galaxy, uniqueTestEmail());
        await owner.client.orgTree.setPermission(rosterNode, member.sub, 'read');
        const tab = await openTab(browser, galaxy, member);
        return { sub: member.sub, tab };
      };
      const carol = await join();
      const dave = await join();
      const log: SocketLog = { connectedAt: [], holdMs: 0 };
      const alice = await ownerTab({ WebSocket: socketFor(log) });
      const roster = alice.subscribeCurrentSubscribers(query);
      disposers.push(() => { try { roster[Symbol.dispose](); } catch { /* already */ } });
      await roster.ready;
      const id = alice.lmz.instanceName!;
      log.holdMs = 30_000;
      log.current!.drop();
      await until(() => alice.connectionState === 'reconnecting', 5_000, 'limb 11: the tab never saw its socket drop');
      const sawDrop = await hostSawDrop(id, 'limb 11');
      await carol.tab.resources.subscribeCurrent(query).ready; // its roster goes to Alice while she is away
      await until(() => alice.connectionState === 'connected', 45_000, 'limb 11: the tab never came back');
      const isReap = (l: { message: string; data: Record<string, any> }) => l.message === 'update not delivered' && clientIdIn(l.data) === id;
      const reaped = await waitForDebugLines(stack, (all) => all.some(isReap), 'limb 11\'s reap').then(() => true, () => false);
      await new Promise((r) => setTimeout(r, 1_000));
      await dave.tab.resources.subscribeCurrent(query).ready;
      const shows = () => [carol.sub, dave.sub].every((sub) => roster.subscribers.some((e) => e.sub === sub));
      await until(shows, 10_000, '').catch(() => {});
      limb('limb 11 — a roster comes back', reaped && shows(),
        `the host's close line seen within 20 s: ${sawDrop}; the away roster's push reaped the row: ${reaped}; the roster shows ${JSON.stringify(roster.subscribers.map((e) => e.sub))}`);
    }

    // ── LIMB 1: Studio, frozen past its host node's 30 s wait ──────────────────────────────────────
    await (async () => {
      const universe = testSlug('resub');
      const scope = `${universe}.app`;
      const email = uniqueTestEmail();
      const session = await provisionAndLogin({ baseUrl: origin, scope, email, testToken });
      const writer = await connectDriver(stack, { scope, session, Client: StudioClient });
      disposers.push(() => writer.dispose());
      // A message before Studio opens, so each list it opens holds a moment the host can bring it
      // forward from. A list opened on a host nothing has written holds none, and reads again whole.
      const before = `before-${Date.now()}`;
      await writer.client.postUserMessage(before);
      const { viteBaseUrl, scopeUrl, close: closeVite } = await bootStudioVite(stack.baseUrl);
      const browser = await launchChromium();
      try {
        const inst = await instrumentedPage(browser);
        const { page } = inst;
        await page.goto(`${viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
        const waiter = waitForEmail({ testToken, instance: '_scopeless', to: email, timeout: 120_000 });
        let link: string;
        try {
          await page.getByPlaceholder('you@example.com').fill(email);
          await page.getByRole('button', { name: /Email me a link/ }).click();
          link = extractMagicLink(await waiter.emailPromise);
        } finally {
          waiter.cleanup();
        }
        await page.goto(link, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('link-continue').click();
        await page.waitForURL((u) => u.origin === scopeUrl(scope), { timeout: NEW_HOST_TIMEOUT_MS });
        await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 30_000 });
        // The page holds its thread once that message shows. Deployed, the composer shows before the
        // thread's lists are sent, and a page paused then opens them new when it wakes.
        await page.getByText(before).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 30_000 });

        // The page keeps its tab id under `lmz_tab`, so its reap is told from any other client's on a
        // shared target by the client id the line names.
        const studioTab = await page.evaluate(() => sessionStorage.getItem('lmz_tab'));
        assert.ok(studioTab, 'the Studio page holds no tab id');
        // Paused: the page runs no script, so the push for the first message is never answered.
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Debugger.enable');
        await cdp.send('Debugger.pause');
        const first = `frozen-${Date.now()}`;
        // Resumed as soon as the host node gives up on the page, seen as the reap of its row, so it
        // reconnects inside the grace period, and its new connection's batch brings it back.
        // The reap comes after the host's 30 s wait; deployed its line can take longer to arrive.
        const isReap = (l: { message: string; data: Record<string, unknown> }) => l.message === 'update not delivered'
          && l.data.name === 'ClientDisconnectedError' && clientIdIn(l.data)?.endsWith(`.${studioTab}`) === true;
        const reapsBefore = debugLines(stack.logs()).filter(isReap).length;
        await writer.client.postUserMessage(first);
        await waitForDebugLines(stack, (all) => all.filter(isReap).length > reapsBefore, 'the paused page\'s reap',
          Math.max(45_000, LOG_WAIT_MS));
        await cdp.send('Debugger.resume');
        await cdp.send('Debugger.disable');

        // Awake: the 4408 close makes it reconnect, and the new connection sends a batch, so the
        // next message renders.
        await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 30_000 });
        await new Promise((r) => setTimeout(r, 3_000));
        const second = `awake-${Date.now()}`;
        await writer.client.postUserMessage(second);
        let rendered = true;
        try {
          await page.getByText(second).first().waitFor({ state: 'visible', timeout: 20_000 });
        } catch {
          rendered = false;
          await captureArtifacts(inst, 'resubscribe-studio-after-freeze');
        }
        limb('limb 1 — Studio, frozen past the 30 s wait', rendered,
          rendered ? 'it sent its batch when it woke and rendered the next message' : 'the next message never rendered');
        // Its thread came back through a batch from the moment it held, with the message posted
        // while it was frozen, and no list read whole once it woke.
        const reap = debugLines(stack.logs()).filter(isReap).at(-1)!;
        const studio = String(clientIdIn(reap.data));
        await waitForDebugLines(stack, (all) => syncAnswers(all, studio).some((l) => loggedAfter(l, reap)),
          'the woken page\'s batch').catch(() => {});
        // Visible text only: a hidden transcript can quote the message.
        const frozenShown = await page.getByText(first).filter({ visible: true }).first()
          .waitFor({ state: 'visible', timeout: 20_000 }).then(() => true, () => false);
        // The barrier for the absent read: a push to the woken page of a write made once its thread
        // shows. A whole read is answered before the thread can show, so its `sync answered` line is
        // logged before this push's.
        const pushesToStudio = (all: ReturnType<typeof debugLines>) => all.filter((l) => l.message === 'push sent'
          && ((l.data.to as string[] | undefined) ?? []).some((to) => to.split('/').pop() === studio)).length;
        const pushesBefore = pushesToStudio(debugLines(stack.logs()));
        await writer.client.postUserMessage(`barrier-${Date.now()}`);
        await waitForDebugLines(stack, (all) => pushesToStudio(all) > pushesBefore,
          'a push to the woken page of a write made once its thread showed').catch(() => {});
        await settleForAbsence();
        const since = syncLines(studio).filter((l) => loggedAfter(l, reap));
        const readWhole = since.flatMap((l) => Object.values((l.data.subscriptions as Record<string, string> | undefined) ?? {}))
          .filter((a) => a === 'readWhole').length;
        limb('limb 1b — the woken Studio brought its thread back in a batch', since.length > 0 && readWhole === 0 && frozenShown,
          `batches after the wake ${since.length}; subscriptions read whole ${readWhole}; `
            + `the message posted while frozen ${frozenShown ? 'shows' : 'is MISSING'}`);
      } finally {
        await browser.close().catch(() => {});
        await closeVite();
      }
    })();

    // ── LIMBS 2, 6, 7: the tabs whose tokens have been coming due all this while ────────────────
    const dueAt = (client: NebulaClient) => ((client.claims as { exp?: number } | null)?.exp ?? 0) - 30;
    const waitDue = async (client: NebulaClient) => {
      const ms = (dueAt(client) + 1) * 1000 - Date.now();
      if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    };

    // LIMB 2: the rotation's new connection sends one batch, which writes no row.
    {
      await waitDue(tab2);
      const id = tab2.lmz.instanceName!;
      const connectedBefore = log2.connectedAt.length;
      const lastBefore = newestLogged(syncLines(id));
      const since = () => syncLines(id).filter((l) => !lastBefore || loggedAfter(l, lastBefore));
      const rotated = Date.now();
      await tab2.lmz.callAsync('GALAXY', galaxy, (tab2.ctn() as any).resources.orgTree().getState());
      await until(() => tab2.connectionState === 'connected' && log2.connectedAt.length > connectedBefore, 15_000,
        'limb 2: the rotated tab never reconnected');
      await waitForDebugLines(stack, () => since().length > 0, "limb 2: the rotation's batch").catch(() => {});
      const sent = batchFrames(log2)(rotated).length;
      const line = since().sort((a, b) => (loggedAfter(a, b) ? 1 : -1))[0];
      const written = line === undefined ? undefined : Number(line.data.rowsWritten);
      const pushesBefore = tab2.pushes;
      await rename();
      await until(() => tab2.pushes > pushesBefore, 10_000, '').catch(() => {});
      limb('limb 2 — a token rotation', sent === 1 && written === 0 && tab2.pushes > pushesBefore,
        `batches after the rotation ${sent}; rows its batch wrote ${written}; `
          + `the next write ${tab2.pushes > pushesBefore ? 'arrived' : 'never arrived'}`);
    }

    // LIMB 6: the promoted member keeps reading once the grant they were first read under is revoked,
    // since the revoke's message starts a batch under the refreshed token's claims.
    {
      await waitDue(tab6);
      const id6 = tab6.lmz.instanceName!;
      await tab6.lmz.callAsync('GALAXY', galaxy, (tab6.ctn() as any).resources.orgTree().getState());
      await until(() => tab6.connectionState === 'connected', 15_000, 'limb 6: the refreshed tab never reconnected');
      const lastBefore = newestLogged(syncLines(id6));
      await owner.client.orgTree.revokePermission(grantedNode, member6.sub);
      await owner.client.resources.transaction({ [grantedChat]: { op: 'update', typeName: 'Chat', value: { title: 'after the revoke' } } } as any);
      const seen = () => (tab6.last as { value?: { title?: string } } | null)?.value?.title === 'after the revoke';
      await until(() => seen() || sub6.readError !== undefined, 15_000, '').catch(() => {});
      // Deployed, the batch's line can arrive minutes after the tab heard the Chat.
      await waitForDebugLines(stack, (all) => syncAnswers(all, id6).some((l) => (!lastBefore || loggedAfter(l, lastBefore))
        && (l.data.subscriptions as Record<string, string> | undefined)?.[grantedChat] !== undefined), 'limb 6: a batch after the revoke')
        .catch(() => {});
      // Each batch after the revoke answered the Chat as patched, never denied.
      const after = syncLines(id6).filter((l) => !lastBefore || loggedAfter(l, lastBefore));
      const answers = after.map((l) => (l.data.subscriptions as Record<string, string> | undefined)?.[grantedChat]).filter(Boolean);
      const admitted = answers.length > 0 && answers.every((a) => a === 'patched');
      limb('limb 6 — a member promoted while subscribed', admitted && seen() && sub6.readError === undefined,
        `batches after the revoke answered the Chat ${JSON.stringify(answers)}; after the revoke the Chat ${seen() ? 'still arrived' : 'stopped arriving'}`
          + (sub6.readError ? `, and the subscription ended with ${sub6.readError.name}` : ''));
    }

    // LIMB 7: the tenant tab moves to its new sub, and keeps receiving updates.
    {
      const before = tab7.lmz.instanceName!;
      await waitDue(tab7);
      await tab7.lmz.callAsync('STAR', star, (tab7.ctn() as any).resources.orgTree().getState()).catch(() => {});
      await until(() => tab7.connectionState === 'connected' && tab7.lmz.instanceName !== before, 20_000, '').catch(() => {});
      const moved = tab7.lmz.instanceName !== before;
      const heardBefore = heard7;
      await tab7.patchMyProfile({ nickname: 'after the move' });
      await until(() => heard7 > heardBefore, 15_000, '').catch(() => {});
      limb('limb 7 — a broader membership accepted in another tab', moved && heard7 > heardBefore,
        `the tab ${moved ? `moved to ${tab7.lmz.instanceName}` : 'kept its first name'}; the next Profile change ${heard7 > heardBefore ? 'arrived' : 'never arrived'}`);
    }
  } finally {
    for (const dispose of disposers.reverse()) { try { dispose(); } catch { /* already */ } }
  }
  assert.equal(failures.length, 0, failures.join('\n'));
}
