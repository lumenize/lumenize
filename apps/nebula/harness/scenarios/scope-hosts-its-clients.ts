/**
 * **A scope's node hosts the Clients on its pages: an upgrade at `/gateway/{id}` on a scope's host
 * lands on the node that host spells, and every refusal happens before any node exists.**
 *
 * The Worker reads the scope from the hostname, so a Client names only its id: an upgrade at
 * `tenant1.crm.acme.lumenize.dev/gateway/alice.9f2c41aa` reaches the Star `acme.crm.tenant1`, which
 * holds the socket as `acme.crm.tenant1/alice.9f2c41aa`. Each tab here is a `NebulaClient`, which
 * upgrades at that URL.
 *
 * The Star `S` is one this scenario names and never claims until limb 7, so the owner's refresh on
 * its host mints a token whose `aud` is `S` while no Star of that name has been constructed. A Star
 * logs `nebula.Star.onStart` with `ctx.id.name` at construction, before any identity is stamped,
 * and that marker is the witness that a refused upgrade woke nothing.
 *
 * Seven limbs, all run, the verdict at the end (`live-scenarios.md`):
 *  1. **Five refused upgrades, one operand each, and no Star `S` starts.** A token for another
 *     host, an id that does not start with the token's `sub`, no id, two segments, and
 *     `/gateway/STAR/{S}`, the binding-and-scope form a Client may no longer write. Mutation: drop
 *     each check in turn; its upgrade connects or is refused past routing, and the marker appears.
 *  2. **The same token with its own id connects, and `S` starts.** The positive control for limb 1,
 *     with the node's accept line naming `{S}/{id}`.
 *  3. **A push from a Profile and one from the Galaxy above reach the hosted tab,** though the
 *     Star's own `onBeforeCall` would refuse both chains: a Profile's names no scope, and a chain
 *     the Galaxy starts has no passage down into a Star. Mutation: run the Star's passage check on
 *     a call addressed to a Client it hosts; neither push arrives.
 *  4. **On a persona's host the same upgrade reaches the `.dev` Star.** Manny is invited there
 *     first, since a persona's host mints only for a member. Its accept line names
 *     `{galaxy}.dev/{Manny's client id}`.
 *  5. **A tab's save runs in place on its own Star, and its read of the Galaxy is relayed; both
 *     answers arrive.** The Star's Gateway logs the save's frame with the outcome `ran in place`.
 *     Mutation: send a Client's call to its host by RPC; the outcome is `sent on`.
 *  6. **Two tabs on one Star keep their own sockets.** Alice reconnects under the same id, which
 *     closes her old socket and not Dana's, and a later push reaches both. Then Dana stops
 *     answering, as a paused tab does, and Alice reconnects again while a push to Dana waits: no
 *     frame sent to Dana ever reaches Alice. Mutation: close every socket at accept rather than
 *     those holding the tag, and Dana's socket closes too.
 *  7. **Founding `S` drops the tab without 4410, and the tab is told to re-subscribe; deleting `S`
 *     closes it with 4410.** Founding `S` tears down the object the tab is on, as any reset would,
 *     so the tab reconnects; deleting it tells the tab why. Mutation: drop the close, or send 4410
 *     whatever the cause.
 *
 * Real logins (ADR-009 rung 1): the run's shared app's owner, signed in by email, whose refresh
 * on each host mints that host's token. Limbs 1, 2, 4 and 5 read the stack's logs, and 2 and 4 read
 * theirs after every socket has closed, since a deployed capture gets an upgrade's lines only then.
 * `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Browser } from '@lumenize/testing';
import { ABOUT_ID, NebulaClient, ORG_TREE_QUERY, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources/client';
import type { PushMessage } from '@lumenize/resources';
import { personaAddress } from '@lumenize/mesh/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, inviteViaMesh, readDevVar, scopeUrlOf } from '../lib/harness';
import { provisionAndLogin, refreshAccessToken, refreshCookie, scopeOriginFrom, foundTenantStar } from '../../test/lib/email-login';
import { sharedApp } from '../lib/shared-app';
import { testSlug } from '../lib/test-scopes';
import { debugLines, LOG_WAIT_MS } from '../lib/stdio';

export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula.Star.onStart,lmz.mesh.ClientGateway.acceptUpgrade,lmz.mesh.ClientGateway.route' };

/** A push or a reconnect crosses one process boundary. Past this it is a failure, not slowness. */
const WAIT_MS = 15_000;

/** The status a WebSocket upgrade answers: 101 when the socket opens, else the HTTP status. */
function upgradeStatus(url: string, token: string): Promise<number> {
  const target = new URL(url);
  const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = request(target, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64'),
        'Sec-WebSocket-Protocol': `lmz.2, lmz.access-token.${token}`,
      },
    });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode ?? 101); });
    req.on('response', (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    req.on('error', reject);
    req.end();
  });
}

/** Poll `check` until it holds or `WAIT_MS` passes; answers whether it held. */
async function eventually(check: () => boolean, ms = WAIT_MS): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  return true;
}

/** A tab that records what reaches it: profile and tree pushes, re-subscribe reports, close codes. */
class HostedTab extends NebulaClient {
  nicknames: Array<string | undefined> = [];
  treePushes = 0;
  subscriptionRequired = 0;

  override handleProfileUpdate(profileId: string, result: any): void {
    if (result && !(result instanceof Error)) this.nicknames.push(result.value?.nickname);
    return super.handleProfileUpdate(profileId, result);
  }

  override handlePush(message: PushMessage): void {
    if (message.pushes[storedHashOf('current', ORG_TREE_QUERY)] !== undefined) this.treePushes += 1;
    return super.handlePush(message);
  }

  override onSubscriptionRequired(): void {
    this.subscriptionRequired += 1;
    super.onSubscriptionRequired();
  }
}

/**
 * ⚠️ **An override is a NEW function, and `@mesh()` decorates the function value — so it does not
 * inherit.** Production spells the decorator; this file runs under `tsx`, which does not transform
 * TC39 decorators, so it sets the same flag the decorator sets on the two push handlers.
 */
for (const name of ['handleProfileUpdate', 'handlePush'] as const) {
  (HostedTab.prototype[name] as any)[Symbol.for('lumenize.mesh.callable')] = true;
}

/**
 * What a tab's socket saw: the code of every close, so a test can tell 4410 from a drop, and the
 * `callId` of every call a node sent down it. While `paused`, the tab runs each call and never
 * answers, which is all its host node can see of a frozen tab.
 */
interface SocketLog { codes: number[]; callIds: string[]; paused: boolean }
const socketLog = (): SocketLog => ({ codes: [], callIds: [], paused: false });

/** A frame's JSON, or `undefined` for the heartbeat's plain `lmz:ping` / `lmz:pong`. */
function frameOf(data: unknown): Record<string, unknown> | undefined {
  if (typeof data !== 'string' || !data.startsWith('{')) return undefined;
  return JSON.parse(data) as Record<string, unknown>;
}

function recordingWebSocket(log: SocketLog): typeof WebSocket {
  return class RecordingWebSocket extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('close', (event) => log.codes.push((event as CloseEvent).code));
      this.addEventListener('message', (event) => {
        const frame = frameOf((event as MessageEvent).data);
        if (frame?.type === 'incoming_call') log.callIds.push(frame.callId as string);
      });
    }

    override send(data: Parameters<WebSocket['send']>[0]): void {
      if (log.paused && frameOf(data)?.type === 'incoming_call_response') return;
      super.send(data);
    }
  };
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await sharedApp(stack, testToken);
  const star = `${app.galaxy}.${testSlug('host')}`;
  const owner = await provisionAndLogin({ baseUrl: origin, scope: app.galaxy, email: app.ownerEmail, testToken });
  // The owner's universe cookie, refreshed on S's host: a token whose `aud` is S, which exists
  // while no Star S has been constructed.
  const onStar = await refreshAccessToken(origin, owner.session, star);
  const starHost = scopeUrlOf(stack, star).replace(/\/$/, '');

  const failures: string[] = [];
  const limb = (name: string, ok: boolean, detail: string) => {
    console.log(`  ${ok ? '✓' : '✗'} ${name}${ok ? '' : ` — ${detail}`}`);
    if (!ok) failures.push(`${name}: ${detail}`);
  };
  const stdio = (): string | undefined => stack.logs();
  // Each debug entry prints as a multi-line JSON block, so a line-by-line match never sees its
  // namespace beside its data: read the parsed entries.
  const entries = () => debugLines(stdio() ?? '');
  /** Whether S started, at or before `until` when given. */
  const starStarted = (until?: string): boolean => entries().some((e) =>
    e.namespace === 'nebula.Star.onStart' && e.data.name === star && (until === undefined || e.at <= until));
  const accepted = (instanceName: string): boolean => entries().some((e) =>
    e.namespace === 'lmz.mesh.ClientGateway.acceptUpgrade' && e.data.instanceName === instanceName);

  const drivers: Driver[] = [];
  const tabs: HostedTab[] = [];
  // An upgrade's own lines, the node's start and its accept, reach a deployed capture only when
  // the upgrade ends, which is when its socket closes (`experiments/tail-abort/RESULTS.md`). So the
  // limbs that read them run after every tab has closed, in both venues.
  const afterClose: Array<() => Promise<void>> = [];
  let beforeSave = '';
  /** A hosted tab on `pageUrl`, as `sub`, recording into `log`, under `instanceName` when given. */
  async function hostedTab(
    pageUrl: string, scope: string, accessToken: string, sub: string, log: SocketLog, instanceName?: string,
  ): Promise<HostedTab> {
    const browser = new Browser();
    const ctx = browser.context(pageUrl);
    const tab = new HostedTab({
      baseUrl: pageUrl,
      platformOrigin: origin,
      // The chat version on a Galaxy's page, which runs it, and none on a Star's, which has installed none.
      ontologyVersion: scope.split('.').length === 2 ? CHAT_MESSAGE_ONTOLOGY_VERSION : undefined,
      accessToken,
      instanceName: instanceName ?? `${sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch,
      sessionStorage: ctx.sessionStorage,
      BroadcastChannel: ctx.BroadcastChannel,
      WebSocket: recordingWebSocket(log),
    });
    tabs.push(tab);
    assert.ok(await eventually(() => tab.connectionState === 'connected'),
      `a hosted tab on ${new URL(pageUrl).hostname} never connected (state=${tab.connectionState})`);
    return tab;
  }

  try {
    // ── LIMB 1: four refused upgrades, one operand each, and no Star S starts ───────────────────
    const refusals: Array<{ name: string; path: string; token: string; status: number }> = [
      { name: 'a token for another host', path: `/gateway/${onStar.sub}.t1`, token: owner.accessToken, status: 403 },
      { name: 'an id that is not the token\'s', path: `/gateway/${crypto.randomUUID()}.t1`, token: onStar.accessToken, status: 403 },
      { name: 'no id', path: '/gateway/', token: onStar.accessToken, status: 400 },
      { name: 'two segments', path: `/gateway/${onStar.sub}.t1/extra`, token: onStar.accessToken, status: 400 },
      { name: 'the binding-and-scope form', path: `/gateway/STAR/${star}`, token: onStar.accessToken, status: 400 },
    ];
    for (const r of refusals) {
      const status = await upgradeStatus(`${starHost}${r.path}`, r.token);
      limb(`limb 1 — ${r.name} is refused with ${r.status}`, status === r.status, `answered ${status}`);
    }
    {
      // wrangler logs each request after the Worker's own output, so once the last refusal's
      // request line is here, a Star start it caused would be too.
      const last = refusals.at(-1)!.path;
      assert.ok(await eventually(() => (stdio() ?? '').includes(last), LOG_WAIT_MS), `"${last}" never reached the captured stdio`);
      limb('limb 1 — no refused upgrade started the Star', !starStarted(), `a Star named ${star} started`);
    }

    // ── LIMB 2: the same token with its own id connects, and S starts ──────────────────────────
    const alice = socketLog();
    const tab = await hostedTab(starHost, star, onStar.accessToken, onStar.sub, alice);
    const tabName = `${star}/${tab.lmz.instanceName}`;
    // Limb 5's save is the next call to reach S, so a start logged before it is the upgrade's.
    afterClose.push(async () => {
      limb('limb 2 — the upgrade starts the Star', await eventually(() => starStarted(beforeSave), LOG_WAIT_MS),
        `no start was logged for ${star} before limb 5's save`);
      limb('limb 2 — the Star holds the socket under {S}/{id}', await eventually(() => accepted(tabName), LOG_WAIT_MS),
        `no accept line names ${tabName}`);
    });

    // ── LIMB 3: a push from a Profile and one from the Galaxy above reach the hosted tab ───────
    const profileId = tab.claims.profileId;
    // Written first, so the subscribe stores a row and the next write reaches the tab as the Profile's
    // fan-out to it, not as the answer to a re-sent subscribe: a Profile nobody has written stores none.
    await tab.patchMyProfile({ nickname: 'hosted-first' });
    using profile = tab.subscribeProfile(profileId);
    assert.equal((await profile.snapshot).meta.eTag === '00000000000000000000000000', false,
      'the tab\'s own profile still answered never-written after its first write');
    const nickname = `hosted-${crypto.randomUUID().slice(0, 6)}`;
    await tab.patchMyProfile({ nickname });
    limb('limb 3 — a Profile\'s push reaches the hosted tab', await eventually(() => tab.nicknames.includes(nickname)),
      `the tab heard ${JSON.stringify(tab.nicknames)}`);

    // The tab holds the Galaxy's tree, a query of its nodes at the Galaxy's own chat version.
    await tab.lmz.callAsync('GALAXY', app.galaxy, tab.ctn<Galaxy>().resources.subscribeCurrent(CHAT_MESSAGE_ONTOLOGY_VERSION, ORG_TREE_QUERY));
    const before = tab.treePushes;
    const galaxyOwner = await connectDriver(stack, { scope: app.galaxy, session: { accessToken: owner.accessToken, sub: owner.sub } });
    drivers.push(galaxyOwner);
    await galaxyOwner.client.orgTree.ensureNode(crypto.randomUUID(), '00000000-0000-4000-8000-000000000000', testSlug('n'), 'Pushed');
    limb('limb 3 — the Galaxy\'s push reaches the hosted tab', await eventually(() => tab.treePushes > before),
      `the tab heard ${tab.treePushes - before} tree push(es) after the change`);

    // ── LIMB 4: on a persona's host the same upgrade reaches the `.dev` Star ───────────────────
    const devOrigin = scopeOriginFrom(origin, `${app.galaxy}.dev`);
    const personaUrl = devOrigin.replace('//dev.', '//manny--dev.');
    // Manny is a member of the `.dev` Star, invited at the address his host spells. The Worker's
    // mail handler accepts the invite, so his host's refresh answers once that mail has arrived.
    const dev = `${app.galaxy}.dev`;
    const atDev = await refreshAccessToken(origin, owner.session, dev);
    const invited = await inviteViaMesh(stack, atDev, dev, [{ email: await personaAddress({ persona: 'manny', scope: dev }, stack.personaMailDomain) }]);
    assert.equal(invited.errors.length, 0, `Manny's invite failed: ${JSON.stringify(invited.errors)}`);
    const refreshAsManny = () => fetch(`${origin}/auth/refresh-token`, {
      method: 'POST',
      headers: { Origin: personaUrl, Cookie: refreshCookie(owner.session.authScope, owner.session.refreshToken), 'Sec-Fetch-Site': 'same-site' },
    });
    let personaRefresh = await refreshAsManny();
    for (const deadline = Date.now() + 90_000; personaRefresh.status === 401 && Date.now() < deadline;) {
      await new Promise((r) => setTimeout(r, 1_000));
      personaRefresh = await refreshAsManny();
    }
    assert.equal(personaRefresh.status, 200, `the persona's refresh answered ${personaRefresh.status}`);
    const persona = await personaRefresh.json() as { access_token: string; sub: string };
    const personaTab = await hostedTab(personaUrl, `${app.galaxy}.dev`, persona.access_token, persona.sub, socketLog());
    const personaName = `${app.galaxy}.dev/${personaTab.lmz.instanceName}`;
    // A host builds its Clients' addresses from its own name, so a push reaches the tab wherever it
    // is held: only the accept line says which node holds it.
    afterClose.push(async () => {
      limb('limb 4 — a persona\'s tab is held by the .dev Star', await eventually(() => accepted(personaName), LOG_WAIT_MS),
        `no accept line names ${personaName}`);
    });

    // ── LIMB 5: a save runs in place on the tab's own Star; its read of the Galaxy is relayed ──
    beforeSave = new Date().toISOString();
    await tab.orgTree.ensureNode(crypto.randomUUID(), ROOT_NODE_ID, testSlug('n'), 'Saved in place');
    const about = await tab.lmz.callAsync('GALAXY', app.galaxy, tab.ctn<Galaxy>().resources.read(undefined, ABOUT_ID));
    limb('limb 5 — the save and the Galaxy read both answer', about?.meta.typeName === '_About',
      `the Galaxy answered ${JSON.stringify(about)}`);
    limb('limb 5 — the save ran in place on the Star', await eventually(() => entries().some((e) =>
      e.namespace === 'lmz.mesh.ClientGateway.route' && e.data.outcome === 'ran in place' && e.data.instance === star), LOG_WAIT_MS),
    `no frame line with the outcome \`ran in place\` names ${star}`);

    // ── LIMB 6: two tabs on one Star keep their own sockets ───────────────────────────────────
    const danaLog = socketLog();
    const dana = await hostedTab(starHost, star, onStar.accessToken, onStar.sub, danaLog);
    const aliceId = `${onStar.sub}.alice-${crypto.randomUUID().slice(0, 6)}`;
    const alice1 = await hostedTab(starHost, star, onStar.accessToken, onStar.sub, socketLog(), aliceId);
    // This Star has installed no version, so nothing of its own is pushed to a tab. Each tab
    // watches the person's Profile instead, whose push reaches a tab through its host's socket.
    const heard = (t: HostedTab) => t.nicknames.length;
    for (const t of [dana, alice1]) await t.subscribeProfile(profileId).snapshot;
    // Alice reloads: her page's client goes, and a new one comes back under the same id.
    alice1[Symbol.dispose]();
    const alice2Log = socketLog();
    const alice2 = await hostedTab(starHost, star, onStar.accessToken, onStar.sub, alice2Log, aliceId);
    await alice2.subscribeProfile(profileId).snapshot;
    const [danaBefore, aliceBefore] = [heard(dana), heard(alice2)];
    await tab.patchMyProfile({ nickname: `after-a-reload-${crypto.randomUUID().slice(0, 6)}` });
    const bothHeard = await eventually(() => heard(dana) > danaBefore && heard(alice2) > aliceBefore);
    limb('limb 6 — a reload under one tab\'s id leaves the other tab\'s socket open, and both hear the next push',
      bothHeard && danaLog.codes.length === 0,
      `Dana's socket closed with ${JSON.stringify(danaLog.codes)}; pushes after the reload: Dana ${heard(dana) - danaBefore}, Alice ${heard(alice2) - aliceBefore}`);

    // Dana stops answering, and Alice comes back again while a push to Dana waits for its answer.
    danaLog.paused = true;
    const danaSeen = danaLog.callIds.length;
    await tab.patchMyProfile({ nickname: `while-dana-is-paused-${crypto.randomUUID().slice(0, 6)}` });
    assert.ok(await eventually(() => danaLog.callIds.length > danaSeen), 'the push never reached the paused tab');
    const waitingOnDana = danaLog.callIds.slice(danaSeen);
    const alice3Log = socketLog();
    const alice3 = await hostedTab(starHost, star, onStar.accessToken, onStar.sub, alice3Log, aliceId);
    alice2[Symbol.dispose]();
    // The host resends what waits for a socket's own name as it accepts it, so anything misrouted
    // would already be in flight; the stdio-free half second covers the frame's trip.
    await new Promise((r) => setTimeout(r, 500));
    const leaked = waitingOnDana.filter((id) => alice3Log.callIds.includes(id));
    limb('limb 6 — a push waiting on a paused tab never reaches the tab that reconnected beside it',
      alice3.connectionState === 'connected' && leaked.length === 0 && danaLog.codes.length === 0,
      `Alice received ${leaked.length} of Dana's ${waitingOnDana.length} waiting call(s); Dana's socket closed with ${JSON.stringify(danaLog.codes)}`);
    danaLog.paused = false;

    // ── LIMB 7: founding S drops the tab without 4410; deleting S closes it with 4410 ──────────
    const codes = alice.codes;
    const required = tab.subscriptionRequired;
    const closes = codes.length;
    assert.notEqual(await foundTenantStar({ baseUrl: origin, star, testToken }), null, `${star} was already claimed`);
    const dropped = await eventually(() => codes.length > closes);
    limb('limb 7 — founding the Star drops the tab, without 4410', dropped && !codes.slice(closes).includes(4410),
      dropped ? `closed with ${JSON.stringify(codes.slice(closes))}` : 'the socket was never closed');
    limb('limb 7 — the tab reconnects and is told to re-subscribe',
      await eventually(() => tab.subscriptionRequired > required && tab.connectionState === 'connected'),
      `state=${tab.connectionState}, re-subscribe reports ${tab.subscriptionRequired - required}`);

    const beforeDelete = codes.length;
    await galaxyOwner.client.scopes.delete(star);
    const gone = await eventually(() => codes.slice(beforeDelete).includes(4410));
    limb('limb 7 — deleting the Star closes the tab with 4410', gone, `closed with ${JSON.stringify(codes.slice(beforeDelete))}`);

    // ── LIMBS 2 and 4, read now that every socket has closed ──────────────────────────────────
    for (const t of tabs) { try { t[Symbol.dispose](); } catch { /* already disposed */ } }
    for (const check of afterClose) await check();
  } finally {
    for (const t of tabs) { try { t[Symbol.dispose](); } catch { /* already disposed */ } }
    for (const d of drivers) d.dispose();
  }
  assert.equal(failures.length, 0, failures.join('\n'));
}
