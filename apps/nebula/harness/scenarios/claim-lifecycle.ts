/**
 * **An account is complete once its form is answered, while a tenant's Star takes nobody in until its
 * founder accepts it. A founding starts its scopes empty, and every founding, consume and acceptance
 * leaves its record.**
 *
 * One account founded by the real form carries most of the limbs, with tenants' Stars beneath its app.
 * Each limb that counts teardown markers counts only those carrying its own request's id, read from
 * that request's completion line (`live.md`).
 *
 * Limbs, each isolated (`live.md` — per limb), each refusal matched by its message:
 *
 *  1. **Nobody is invited into a tenant Star its founder has not accepted**, not by the account's
 *     owner and not by a superuser, and once the founder accepts, the same invite lands. The account
 *     itself takes a `claim-star`, an invite and another app as soon as its form is answered. *Reds if
 *     the pending-Star check leaves `issueInvites`.*
 *  2. **A founding wipes the scopes it wrote before it answers**: the universe, its galaxy and `.dev`
 *     Star by the form, a claim-star's Star alone by its founder's Accept. *Reds if the teardown is
 *     skipped, if it covers the form only, or if the Worker answers before it returns.*
 *  3. **Accepting again tears nothing down**: the form sent a second time, which a message posted in
 *     between survives, and a Star's founder pressing Accept a second time. *Reds if an
 *     already-accepted membership is torn down too.*
 *  4. **Neither the root's first Accept nor an invitee's tears anything down**, and the posts
 *     beneath each survive. *Reds if any self-created admin membership counts as founding, or any
 *     first acceptance tears down.*
 *  5. **Every acceptance leaves its record**: the credential, the address, the `sub`s accepted and
 *     the scopes handed to teardown, with no acting token. *Reds if the record goes or omits them.*
 *  6. **A founding and a consume each leave theirs**: the form's names the address, the membership it
 *     opened and every scope it wrote; `claim-star`'s names the `sub` it minted; the consume names the
 *     proved address and its sessions, with no acting token.
 *
 * Limbs 2–6 also read the Worker's logs, in both venues.
 *
 * `needsContainer = false` — auth, the Registry, the teardown hook and the resource plane only.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, superuserEmail } from '../lib/harness';
import { letterLink } from '../lib/browser';
import { testSlug } from '../lib/test-scopes';
import { loggedAfter, waitForDebugLines, type DebugLine } from '../lib/stdio';
import {
  provisionAndLogin, refreshAccessToken, requestSignupLink, requestStarClaim, requestMagicLink,
  refreshTokenForScope, setCookieHeaders, acceptMembership, submitSignup, tradeSignupLink, acceptInviteAndLogin,
} from '../../test/lib/email-login';
import { postsOf, ROOT_NODE_ID } from '@lumenize/resources/client';

export const needsContainer = false;

/** A stable address for this boot, pinned as the bootstrap identity below. */
const SUPERUSER = superuserEmail('lifecycle-superuser@lumenize-test.dev');
const PLATFORM = '_platform';

export const bootVars = {
  AUTH_BOOTSTRAP_EMAIL: SUPERUSER,
  DEBUG: [
    'nebula.scope.teardown', 'nebula-auth.worker.acceptMembership',
    'nebula-auth.Registry.identity.membershipAccepted', 'nebula-auth.Registry.foundAccount',
    'nebula-auth.Registry.claimStar', 'nebula-auth.Registry.login.established',
  ].join(','),
};

/** The refusal MESSAGE, or `null` if the call succeeded — a refusal is matched by what it says. */
async function refusal(op: Promise<unknown>): Promise<string | null> {
  try { await op; return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const universe = testSlug('cl');
  const galaxy = `${universe}.crm`;
  const drivers: Driver[] = [];

  const mailTo = (to: string, send: () => Promise<unknown>) => letterLink(testToken, to, send);
  /** Press an emailed link's button and come back with the cookie it set for `scope`. A Star claim's or an
   *  invite's button is its consent screen's Accept, and a plain login's accepts nothing. */
  const clickFor = async (inviteLink: string, scope: string): Promise<string> =>
    (await acceptInviteAndLogin({ baseUrl: origin, inviteLink, scope })).refreshToken;
  const driver = async (scope: string, session: { accessToken: string; sub: string }) => {
    const d = await connectDriver(stack, { scope, session, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION });
    drivers.push(d);
    return d;
  };
  /**
   * The completion line of the acceptance at `scope` whose outcome is `outcome`, and its markers.
   * A limb expecting markers names how many, so the read waits for them too and the ORDER is what
   * its assertion decides, rather than when the stdio happened to arrive.
   */
  const acceptanceAt = async (scope: string, outcome: string, markersExpected = 0) => {
    const isDone = (l: DebugLine) => l.namespace === 'nebula-auth.worker.acceptMembership' && l.message === 'accepted'
      && l.data.scope === scope && l.data.outcome === outcome;
    const markersOf = (a: DebugLine[], op: unknown) => a.filter((l) => l.namespace === 'nebula.scope.teardown'
      && l.message === 'tearing down' && l.data.operationId === op);
    const all = await waitForDebugLines(stack, (a) => {
      const done = a.find(isDone);
      return !!done && markersOf(a, done.data.operationId).length >= markersExpected;
    }, `the acceptance at ${scope} answering ${outcome}, with ${markersExpected} markers`);
    const done = all.find(isDone)!;
    return { all, done, markers: markersOf(all, done.data.operationId) };
  };
  /** One post at an orgTree node of its own, which starts no turn of the agent's, and a read that
   *  lists the posts there. */
  const postMessage = async (d: Driver, content: string) => {
    const nodeId = crypto.randomUUID();
    await d.client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, `posts-${nodeId.slice(0, 8)}`, 'Posts');
    const messageId = crypto.randomUUID();
    const posted = await d.client.resources.transaction({
      [messageId]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content } },
    });
    assert.equal(posted.kind, 'committed', `the post must commit, got ${posted.kind}`);
    const read = async () => {
      using sub = d.client.resources.subscribeCurrent(postsOf(nodeId));
      await sub.ready;
      return sub.resourceIds;
    };
    return { messageId, read };
  };

  try {
    // ── Another account, with a post in its app, before the root's first Accept (limb 4) ────
    const other = await provisionAndLogin({ baseUrl: origin, scope: `${universe}o.app`, testToken });
    const otherPosts = await postMessage(await driver(`${universe}o.app`, other), 'another account');

    // ── The superuser: the root's first Accept, on Home ─────────────────────────────────────────
    const rootCookie = await clickFor(await mailTo(SUPERUSER, () => requestMagicLink({ baseUrl: origin, email: SUPERUSER })), PLATFORM);
    await acceptMembership(origin, rootCookie, PLATFORM);

    // ── The account, by its form ───────────────────────────────────────────────────────────────
    const founder = uniqueTestEmail();
    const proved = await tradeSignupLink(await mailTo(founder, () => requestSignupLink({ baseUrl: origin, email: founder })));
    const sendForm = () => submitSignup(origin, proved, { email: founder, slug: universe, appSlug: 'crm' });
    const signedUp = await sendForm();
    assert.equal(signedUp.status, 200, 'the form must found the account');
    const founderCookie = refreshTokenForScope(setCookieHeaders(signedUp), universe)!;
    const founderAt = (scope: string) => refreshAccessToken(origin, { refreshToken: founderCookie, authScope: universe }, scope);
    const atUniverse = await driver(universe, await founderAt(universe));
    // No page sits at the root, so the superuser drives from the account's page.
    const atRoot = await driver(universe, await refreshAccessToken(origin, { refreshToken: rootCookie, authScope: PLATFORM }, universe));

    // ── 1. Nobody is invited into a tenant Star its founder has not accepted ────────────────────
    const tenant = `${galaxy}.t1`;
    const tenantFounder = uniqueTestEmail();
    const tenantLink = await mailTo(tenantFounder, async () => {
      assert.notEqual(await requestStarClaim({ baseUrl: origin, universeGalaxyStarId: tenant, email: tenantFounder }), null,
        'a claim-star beneath a new account must succeed at once');
    });
    const guest = uniqueTestEmail();
    for (const [who, d] of [['the account\'s owner', atUniverse], ['a superuser', atRoot]] as const) {
      assert.equal(await refusal(d.client.invite(tenant, [{ email: guest }])),
        `Cannot invite into "${tenant}": its founder has not accepted it yet`, `an invite by ${who}`);
    }
    const tenantCookie = await clickFor(tenantLink, tenant);
    const welcomed = await atUniverse.client.invite(tenant, [{ email: guest }]);
    assert.equal(welcomed.results[0]?.outcome, 'invited',
      `the same invite must land once the founder accepts: ${JSON.stringify(welcomed)}`);
    // The account waits for nobody: it takes an invite and another app too.
    const invitee = uniqueTestEmail();
    const inviteLink = await mailTo(invitee, async () => {
      const summary = await atUniverse.client.invite(galaxy, [{ email: invitee }]);
      assert.equal(summary.results[0]?.outcome, 'invited', `an invite into the new app must land: ${JSON.stringify(summary)}`);
    });
    assert.deepEqual(await atUniverse.client.scopes.createGalaxy(universe, 'web'), { instanceName: `${universe}.web` });
    console.error('  ✓ limb 1 — nobody entered a pending Star, and the account took everyone at once');

    // ── 2. A founding wipes the scopes it wrote, before it answers ──────────────────────────────
    {
      const { done, markers } = await acceptanceAt(universe, 'accepted', 3);
      assert.deepEqual(markers.map((m) => [m.data.instanceName, m.data.binding, m.data.cause]).sort(),
        [[universe, 'UNIVERSE', 'creation'], [galaxy, 'GALAXY', 'creation'], [`${galaxy}.dev`, 'STAR', 'creation']].sort(),
        'the form must tear down the universe, its galaxy and its .dev Star');
      assert.ok(markers.every((m) => loggedAfter(done, m)), "the founding's completion must follow every marker it caused");
    }
    {
      const { markers } = await acceptanceAt(tenant, 'accepted', 1);
      assert.deepEqual(markers.map((m) => [m.data.instanceName, m.data.binding]), [[tenant, 'STAR']],
        "a claim-star's first Accept must tear down its Star alone");
    }
    console.error('  ✓ limb 2 — the form and the Accept each wiped the scopes their founding wrote, before answering');

    // ── 3. Accepting again tears nothing down, and a message posted between survives ───────────
    const founderPosts = await postMessage(await driver(galaxy, await founderAt(galaxy)), 'before the form is sent again');
    const atTenant = await refreshAccessToken(origin, { refreshToken: tenantCookie, authScope: tenant }, tenant);
    assert.equal((await sendForm()).status, 200, 'the form sent again must answer 200');
    await acceptMembership(origin, tenantCookie, tenant);
    for (const scope of [universe, tenant]) {
      const { markers } = await acceptanceAt(scope, 'already-accepted');
      assert.equal(markers.length, 0, `accepting ${scope} again must tear nothing down`);
    }
    assert.deepEqual(await founderPosts.read(), [founderPosts.messageId], 'the message must survive the second form');
    console.error('  ✓ limb 3 — the form sent again and a second Accept tore nothing down; the message survived');

    // ── 4. Neither the root's first Accept nor an invitee's tears anything down ─────────────────
    {
      // A deployed target's root is a standing account whose membership was accepted long ago, so its
      // Accept here is not its first: that half holds only of a fresh local stack.
      const deployedRoot = process.env.HARNESS_TARGET_URL !== undefined;
      assert.equal((await acceptanceAt(PLATFORM, deployedRoot ? 'already-accepted' : 'accepted')).markers.length, 0,
        deployedRoot ? "the root's Accept must tear nothing down" : "the root's first Accept must tear nothing down");
      if (deployedRoot) console.error("  · limb 4 — the root's FIRST Accept: a fresh local stack only, whose root is new");
    }
    assert.deepEqual(await otherPosts.read(), [otherPosts.messageId], "another account's post must survive the root's Accept");
    await clickFor(inviteLink, galaxy);
    assert.equal((await acceptanceAt(galaxy, 'accepted')).markers.length, 0,
      "an invitee's first Accept must tear nothing down");
    assert.deepEqual(await founderPosts.read(), [founderPosts.messageId], "the invited app's post must survive the invitee's Accept");
    console.error("  ✓ limb 4 — the root's and an invitee's first Accept tore nothing down; both posts survived");

    // ── 5. Every acceptance leaves its record ──────────────────────────────────────────────────
    for (const [scope, credential, email, sub, teardown] of [
      [universe, 'signup-ticket', founder, atUniverse.sub, [universe, galaxy, `${galaxy}.dev`]],
      [tenant, 'link', tenantFounder, atTenant.sub, [tenant]],
    ] as const) {
      const { all, done } = await acceptanceAt(scope, 'accepted');
      const record = all.find((l) => l.namespace === 'nebula-auth.Registry.identity.membershipAccepted'
        && l.data.operationId === done.data.operationId);
      assert.ok(record, `the acceptance at ${scope} left no record`);
      assert.equal(record.data.credential, credential, 'the acceptance record must name its credential');
      assert.equal(record.data.email, email, 'the acceptance record must name the address');
      assert.deepEqual(record.data.accepted, [sub], 'the acceptance record must name the sub accepted');
      assert.deepEqual([...record.data.teardown].sort(), [...teardown].sort(),
        'the acceptance record must name the scopes it handed to teardown');
      assert.ok(!('recordedClaims' in record.data), 'an acceptance presents no token, so its record names no actor');
    }
    console.error('  ✓ limb 5 — each acceptance recorded credential, address, sub and teardown, with no actor');

    // ── 6. A founding and a consume each leave their record ────────────────────────────────────
    {
      const isConsume = (l: DebugLine) => l.namespace === 'nebula-auth.Registry.login.established' && l.data.email === tenantFounder;
      const all = await waitForDebugLines(stack, (a) => a.some(isConsume), "the tenant founder's consume record");
      const founding = all.find((l) => l.namespace === 'nebula-auth.Registry.foundAccount' && l.data.universe === universe);
      assert.equal(founding?.data.email, founder, "the form's record must name the address");
      assert.equal(founding?.data.sub, atUniverse.sub, "the form's record must name the membership it opened");
      assert.deepEqual([founding?.data.universe, founding?.data.galaxy, founding?.data.devStar], [universe, galaxy, `${galaxy}.dev`],
        "the form's record must name all three scopes");
      const starClaim = all.find((l) => l.namespace === 'nebula-auth.Registry.claimStar' && l.data.star === tenant);
      assert.equal(starClaim?.data.email, tenantFounder, 'the claim-star record must name the address and the Star');
      assert.equal(starClaim?.data.sub, atTenant.sub, 'the claim-star record must name the sub it minted');
      const consume = all.find(isConsume)!;
      assert.ok(consume.data.sessions.some((l: { sub: string }) => l.sub === atTenant.sub), 'the consume record must name the sessions it opened');
      assert.ok(!('recordedClaims' in consume.data), 'a consume presents no token, so its record names no actor');
    }
    console.error('  ✓ limb 6 — the form, the claim-star and the consume each left its record');
  } finally {
    for (const d of drivers) d.dispose();
  }
}
