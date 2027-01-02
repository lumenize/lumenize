/**
 * **A coaching session, end to end: a superuser signs in, finds a user's app, and works there
 * as that user.**
 *
 * `superuser-front-door` drives the login and Home, and `impersonation-lifecycle` drives
 * impersonation. This scenario is the one place the two meet: the cookie the front door mints is
 * the session every later limb acts on, on hosts the superuser holds no membership in.
 *
 * The user here is what a pre-alpha tester is: the founder of an account and its first app, whose
 * one membership sits on the account. That placement decides where each limb runs, since an admin
 * impersonates from the page of the scope the subject's membership is in (ADR-015).
 *
 * Limbs, each with its own mutation (`live-scenarios.md`, per limb):
 *
 *  1. **Home lists the user's account.** After the ordinary login and Accept, Home's summary
 *     names an account the superuser holds no membership in. *Reds if the summary keeps to the
 *     caller's own memberships.* Deployed, the root lists only as many accounts as its budget
 *     allows, so the account may be counted there and not named. `superuser-front-door` limb 4
 *     reads the same summary and carries its mutation.
 *  2. **On the app's host the superuser reads the app, and learns who its user is.** The platform
 *     cookie mints a token there whose `aud` is the app. The chat thread and the tree both
 *     answer, and a node the user made names the user's `sub` in its record. *Reds if the host
 *     refuses a token that rests on the platform membership, or the record drops its subject.*
 *  3. **From the app's host the superuser cannot become the user.** The user's membership is on
 *     the account, above the app, and no token holds dominion above its own host. *Reds if the
 *     mint reads dominion from the membership and not from the host.*
 *  4. **From the account's host the superuser becomes the user.** The child's subject is the
 *     user, its actor the superuser, and its host the account's. *Reds if the mint refuses a
 *     caller whose membership is the platform's, or drops the actor.*
 *  5. **As the user, a change to the app's tree is recorded as the user's, with the superuser as
 *     actor.** The child calls the app's node from the account's page and makes a node there.
 *     *Reds if the record names the superuser as subject, or no actor.*
 *  6. **As the user, the superuser reads the posts of the app, and none of the app's own data.** A
 *     call to another mesh node carries no ontology version, so it answers only for the platform's
 *     types (ADR-024). A post is one, and `Chat`, which stands for any type of an app's, is not. The
 *     child lives on the account's page, so the user's Studio itself opens only under the
 *     superuser's own name, which is limb 2. *Reds if a post stops being a platform type, or if a
 *     call to another node comes to carry a version, which would be a change to ADR-024.*
 *
 * `needsContainer = false`: logins, tokens and the tree, and never a build. No model runs.
 */
import assert from 'node:assert/strict';
import { waitForEmail, extractMagicLink } from '@lumenize/email-test/client';
import { parseJwtUnsafe } from '@lumenize/crypto';
import { ROOT_NODE_ID, postsOf } from '@lumenize/resources/client';
import { StudioClient, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, superuserEmail } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { within } from '../lib/within';
import {
  acceptMembership, consumeLink, homeSummary, refreshAccessToken, refreshCookie, refreshTokenForScope, setCookieHeaders,
} from '../../test/lib/email-login';

export const needsContainer = false;

const PLATFORM = '_platform';
const SUPERUSER = superuserEmail('join-superuser@lumenize-test.dev');
export const bootVars = { AUTH_BOOTSTRAP_EMAIL: SUPERUSER };

/** A call's rejection as `Name: message`, or `resolved` when it did not reject. */
const refusal = (p: Promise<unknown>): Promise<string> =>
  within(p, 'the call', 30_000).then(() => 'resolved', (e: unknown) => `${(e as Error).name}: ${(e as Error).message}`);

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const account = testSlug('coached');
  const app = `${account}.app`;
  const drivers: Driver[] = [];

  try {
    // The user: a real signup for an account and its first app, then a node of their own in the
    // app's tree, which is what later names them to the superuser.
    const user = await connectDriver(stack, { scope: app, Client: StudioClient });
    drivers.push(user);
    const usersNode = crypto.randomUUID();
    await within(user.client.orgTree.ensureNode(usersNode, ROOT_NODE_ID, 'plans', 'Plans'), "the user's node", 30_000);

    // ── LIMB 1: the front door, then Home ────────────────────────────────────────────────────
    const waiter = waitForEmail({ testToken, instance: '_scopeless', to: SUPERUSER, timeout: 60_000 });
    let link: string;
    try {
      const requested = await fetch(`${origin}/auth/email-magic-link`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: SUPERUSER }),
      });
      assert.equal(requested.status, 200, `the scope-less request was refused (${requested.status})`);
      link = extractMagicLink(await waiter.emailPromise);
    } finally {
      waiter.cleanup();
    }
    const clicked = await consumeLink(link);
    assert.equal(clicked.status, 200, `the link page's Continue was refused (${clicked.status})`);
    const cookie = refreshTokenForScope(setCookieHeaders(clicked), PLATFORM);
    assert.ok(cookie, 'the ordinary front door set no platform cookie');
    await acceptMembership(origin, cookie, PLATFORM);
    const session = { refreshToken: cookie, authScope: PLATFORM };

    const summary = await homeSummary(origin, refreshCookie(PLATFORM, cookie));
    assert.equal(summary.status, 200, `Home's summary refused the superuser (${summary.status})`);
    type Node = { scope: string; children?: Node[]; childCount?: number };
    const { groups } = await summary.json() as { groups: { summary: { emails: { memberships: Node[] }[] } }[] };
    const walk = (n: Node): Node[] => [n, ...(n.children ?? []).flatMap(walk)];
    const nodes = groups.flatMap((g) => g.summary.emails.flatMap((e) => e.memberships.flatMap(walk)));
    const root = nodes.find((n) => n.scope === PLATFORM);
    const listed = (root?.children ?? []).map((c) => c.scope);
    const named = listed.includes(account);
    const countedPast = (root?.childCount ?? 0) > listed.length && listed.length > 0 && account > listed[listed.length - 1]!;
    if (process.env.HARNESS_TARGET_URL === undefined) {
      assert.ok(named, `Home must name the user's account "${account}" on a fresh stack: ${listed.join(', ')}`);
    } else {
      assert.ok(named || countedPast, `Home neither named "${account}" nor counted it past its budget (${listed.length} of ${root?.childCount})`);
    }
    console.error(`  ✓ limb 1 — the superuser signed in at the front door, and Home ${named ? 'named' : 'counted'} an account they hold no membership in`);

    // ── LIMB 2: on the app's host, under the superuser's own name ────────────────────────────
    const onApp = await refreshAccessToken(origin, session, app);
    const appClaims = parseJwtUnsafe(onApp.accessToken)!.payload as unknown as { aud: string; access: { authScope: string; scopeAdmin: boolean } };
    assert.deepEqual({ aud: appClaims.aud, ...appClaims.access }, { aud: app, authScope: PLATFORM, scopeAdmin: true },
      "the superuser's token on the app's host must name the app as its host and the platform as its membership");
    const coachOnApp = await connectDriver(stack, { scope: app, Client: StudioClient, session: onApp });
    drivers.push(coachOnApp);
    assert.notEqual(coachOnApp.sub, user.sub, 'the superuser and the user must be two people');
    const thread = await within(coachOnApp.client.resources.queryCurrent(postsOf(MESSAGES_NODE_ID)), 'the thread', 30_000);
    assert.deepEqual(thread.snapshots, [], 'the chat thread must answer the superuser, and nobody has posted');
    const seen = await within(coachOnApp.client.resources.read('_OrgNode', usersNode), "the user's node", 30_000);
    assert.equal((seen?.value as { slug?: string } | undefined)?.slug, 'plans', "the superuser must read the user's node");
    const userSub = seen!.meta.recordedClaims.sub;
    assert.equal(userSub, user.sub, "the node's record must name the user who made it");
    console.error("  ✓ limb 2 — on the app's host the superuser read the thread and the tree, and a node's record named its user");

    // ── LIMB 3: no becoming the user from the app's host ─────────────────────────────────────
    const fromApp = await refusal(coachOnApp.client.impersonate(userSub));
    assert.equal(fromApp, `ImpersonationMintError: The calling host's scope "${app}" does not administer this subject`,
      "the mint must refuse on the caller's host, which sits below the user's membership");
    console.error("  ✓ limb 3 — from the app's host the mint refused: that host does not administer a member of the account");

    // ── LIMB 4: from the account's host ──────────────────────────────────────────────────────
    const onAccount = await refreshAccessToken(origin, session, account);
    const coachOnAccount = await connectDriver(stack, { scope: account, session: onAccount });
    drivers.push(coachOnAccount);
    const asUser = await within(coachOnAccount.client.impersonate(userSub), 'the mint', 30_000);
    assert.equal(asUser.claims.sub, user.sub, 'the child must be the user');
    assert.equal(asUser.claims.act?.sub, coachOnAccount.sub, 'the superuser must be the actor');
    assert.equal(asUser.claims.act?.act, undefined, 'nobody stands behind the superuser');
    assert.deepEqual({ aud: asUser.claims.aud, ...asUser.claims.access }, { aud: account, authScope: account, scopeAdmin: true },
      "the child's host and membership must be the user's account, with the user's own admin bit");
    console.error("  ✓ limb 4 — from the account's host the superuser became the user, with themselves as actor");

    // ── LIMB 5: a change made as the user ────────────────────────────────────────────────────
    const galaxy = asUser.at({ bindingName: 'GALAXY', instanceName: app });
    const coachedNode = crypto.randomUUID();
    assert.equal(await refusal(galaxy.orgTree.ensureNode(coachedNode, ROOT_NODE_ID, 'coached', 'Coached')), 'resolved',
      "as the user, a tree write at the app must land: the user's dominion runs down from the account");
    const record = (await within(coachOnApp.client.resources.read('_OrgNode', coachedNode), 'the coached node', 30_000))?.meta.recordedClaims;
    assert.equal(record?.sub, user.sub, "the node's record must name the user as its subject");
    assert.equal(record?.act?.sub, coachOnAccount.sub, "the node's record must name the superuser as the actor");
    assert.equal(record?.aud, account, "the node's record must name the page the change came from");
    console.error("  ✓ limb 5 — a node made as the user at the app is recorded as the user's, with the superuser as actor");

    // ── LIMB 6: posts and the app's own data, as the user ────────────────────────────────────
    // On the user's own node, where a post starts no turn.
    const post = crypto.randomUUID();
    await within(user.client.resources.transaction({
      [post]: { op: 'create', typeName: '_ChatMessage', nodeId: usersNode, value: { content: 'Where do my plans go?' } },
    }), "the user's post", 30_000);
    const posts = await within(galaxy.resources.queryCurrent(postsOf(usersNode)), 'the posts, as the user', 30_000);
    assert.deepEqual(posts.snapshots.map(({ resourceId }) => resourceId), [post], "as the user, the posts at the app must answer: a post is one of the platform's types");
    assert.equal(await refusal(galaxy.resources.queryCurrent({ typeName: 'Chat', nodeId: usersNode, filter: {} })),
      "InvalidArgumentError: queryCurrent names a type of an app's, and a call to another mesh node reaches only the platform's types, since it carries no ontology version",
      "the child lives on the account's page, so the app's own data must not answer it");
    console.error("  ✓ limb 6 — as the user, the app's posts answered from the account's page, and its own data did not");
  } finally {
    for (const d of drivers.reverse()) d.dispose();
  }
}
