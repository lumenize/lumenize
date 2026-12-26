/**
 * The invite facade — the mesh-speaking guarded entry (`NebulaAuthFacade.invite`, reached by a
 * client `lmz.callAsync('AUTH_FACADE', undefined, …)` through its host node; a service
 * binding with no instance name routes as a MeshWorker).
 *
 * The rule under test, enforced once, at this facade:
 *   eligibility = dominion over the target scope, or exact-scope membership anywhere but an app
 *   (only dominion invites into an app, which `waiting-posts.test.ts` drives);
 *   the minted bit never exceeds the inviter's dominion verdict.
 *
 * ADR-009 rung 2 throughout (the whole baseline lane): real founding, real invites, real
 * server-issued logins; test-mode `links` only as the URL carrier, with every persisted-bit
 * assertion made on a real-login JWT, never the invite summary alone. Every test here ALSO proves
 * the § *One Registry primitive* verify-anyway: a client `lmz` call reaches a WORKER binding
 * through its host node — nothing in this file talks HTTP to `/invite`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { hasDominionOver, type InviteSummary, type AuthClaims } from '@lumenize/mesh/auth';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import type { NebulaClient } from '@lumenize/resources';
import { NebulaClientTest, type StarTest } from './index';
import {
  universeAdminClient, adminClientAt, createInvitedClient, createSubject, createPlatformAdminClient,
  browserLogin, refreshToken, uniqueStar, universeOf, acceptMembershipVia,
} from '../../test-helpers';
import { consumeLink } from '../../lib/email-login';

function em(tag: string): string { return `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`; }

/** Drive the facade the way production does: client → its host node → Worker binding. */
function facadeInvite(
  client: NebulaClient, targetScope: string, invitees: unknown,
): Promise<InviteSummary> {
  return client.lmz.callAsync(
    'AUTH_FACADE', undefined,
    client.ctn<AuthFacade>().invite(targetScope, invitees as any),
  );
}

/** Accept a facade-minted invite on its link's page, followed as sent, and refresh on `page` —
 *  the real-login path every persisted-bit assertion rides (ADR-009). The page's Accept consumes
 *  the link and takes the invitation up in one click, so the cookie it sets mints at once; Home's
 *  Accept after it is a no-op that also proves the cookie names the scope. `page` defaults to the
 *  scope; the platform root has no page, so its token is minted on a scope's. */
async function acceptInvite(link: string, scope: string, page = scope): Promise<AuthClaims> {
  const browser = new Browser();
  // AS SENT: the facade mints against the origin the inviter connected on, and the invite's page
  // is its consent screen, whose Accept consumes and accepts.
  await consumeLink(link, browser.fetch);
  await acceptMembershipVia(browser, scope);
  const { payload } = await refreshToken(browser, page);
  return payload;
}

describe('invite facade — eligibility and the cap', () => {
  it('a NON-admin member invites a peer into exactly their own scope — and the peer request caps to 0', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const { accessToken: adminToken } = await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    const memberEmail = em('member');
    await createSubject(browser, star, adminToken, memberEmail);
    const { client: member, payload: memberPayload } = await createInvitedClient(
      NebulaClientTest, new Browser(), star, star, memberEmail,
    );
    // Fixture guard: the inviter really is a non-admin whose own scope IS the target.
    expect(memberPayload.access.scopeAdmin).toBeUndefined();
    expect(memberPayload.access.authScope).toBe(star);

    try {
      // Limb 1: the peer invite SUCCEEDS — refusing this caller re-enforces the retired admin-only
      // model (mutation: re-add a dominion requirement to the facade → this reds).
      const peerEmail = em('peer');
      const summary = await facadeInvite(member, star, [{ email: peerEmail, scopeAdmin: true }]);
      expect(summary.results).toHaveLength(1);
      expect(summary.results[0].outcome).toBe('invited');

      // Limb 2: HOWEVER the request asks, a peer inviter's bit caps to 0 — asserted on the
      // invitee's real-login JWT (mutation: honor the requested bit without the verdict → reds).
      const peerPayload = await acceptInvite(summary.links![peerEmail]!, star);
      expect(peerPayload.access.authScope).toBe(star);
      expect(peerPayload.access.scopeAdmin).toBeUndefined();
    } finally {
      member.disconnect();
    }
  });

  it('the caller-received summary carries per-invitee results and NOTHING the sender needs (no URL fields)', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const { client: admin } = await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    try {
      const invitee = em('strip');
      const wrongTyped = em('wrongtyped');
      const summary = await facadeInvite(admin, star, [
        { email: invitee },
        // The ADR-001 boundary is THIS method now, and the facade re-emits the literal bit — so a
        // wrong-typed `"false"` must never mint an admin even under a DOMINION caller, where the
        // registry's own `=== true` re-check cannot save it (the facade would have re-emitted
        // `true`). Reds against relaxing the facade's `=== true` to truthiness.
        { email: wrongTyped, scopeAdmin: 'false' },
      ]);
      // Test mode's `links` map is the ONE carrier of the URL; the per-invitee results are the
      // projected summary rows exactly — no `inviteUrl`, no `accepted`. Reds against passing the
      // mint result through unfiltered (which would add both keys to every row).
      // An invite is a magic link, on the page its letter opens.
      expect(summary.links![invitee]).toContain('/auth/magic-link?token=');
      expect(Object.keys(summary.results[0]).sort()).toEqual(['email', 'outcome', 'profileId', 'sub']);
      const wrongTypedPayload = await acceptInvite(summary.links![wrongTyped]!, star);
      expect(wrongTypedPayload.access.scopeAdmin).toBeUndefined();
    } finally {
      admin.disconnect();
    }
  });
});

describe('createSubject drives the mesh invite', () => {
  it('wires the scopeAdmin option through to the minted membership', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const { accessToken: adminToken } = await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    const adminee = em('made-admin');
    // The option rides the per-invitee entry through client.invite → facade → registry — reds
    // against dropping it from the forwarded entry (the invitee would mint as a plain member).
    await createSubject(new Browser(), star, adminToken, adminee, { scopeAdmin: true });
    const { payload } = await browserLogin(new Browser(), star, adminee);
    expect(payload.access.scopeAdmin).toBe(true);
    expect(payload.access.authScope).toBe(star);
  });
});

describe('invite facade — negatives, message-asserted and distinguishable', () => {
  it('(a) neither membership nor dominion; (b) an admin whose scope does not cover a sibling — different messages', async () => {
    const star = uniqueStar();
    const universe = universeOf(star);
    const browser = new Browser();
    const { accessToken: adminToken } = await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    const memberEmail = em('member');
    await createSubject(browser, star, adminToken, memberEmail);
    const { client: member, payload: memberPayload } = await createInvitedClient(
      NebulaClientTest, new Browser(), star, star, memberEmail,
    );

    // A real star-scoped ADMIN for limb (b): their scopeAdmin is true, but a sibling galaxy sits
    // outside their scope. (universeAdminClient's identity would pass — its scope covers
    // everything beneath the universe — so the admin limb needs an admin BELOW the sibling.)
    // Their own fresh universe: `foundStarAndLogin` provisions universe + galaxy + star under ONE
    // email, so it cannot ride a universe someone else's email already founded.
    const adminStar = uniqueStar();
    const { client: starAdmin, payload: starAdminPayload } =
      await adminClientAt(NebulaClientTest, new Browser(), adminStar, adminStar, em('staradm'));
    expect(starAdminPayload.access.scopeAdmin).toBe(true);
    expect(starAdminPayload.access.authScope).toBe(adminStar);

    try {
      // (a) A plain member of `star` inviting into the UNIVERSE above: upward passage is free but
      // this caller has neither exact membership there nor dominion — the forbidden shape is
      // unrepresentable. Message names the membership rule.
      await expect(facadeInvite(member, universe, [{ email: em('x') }]))
        .rejects.toThrow(`Inviting into "${universe}" needs a membership there or dominion over it, and the calling host's scope is "${star}"`);

      // (b) An ADMIN whose scope does not cover the target (a sibling galaxy): the dominion rule
      // fails, and the message says so — distinguishable from (a) (mutation: collapse the two
      // refusals into one message → both limbs red).
      const siblingGalaxy = `${universeOf(adminStar)}.other`;
      await expect(facadeInvite(starAdmin, siblingGalaxy, [{ email: em('x') }]))
        .rejects.toThrow(`Inviting into "${siblingGalaxy}" needs dominion over it, and the calling host's scope is "${adminStar}"`);
    } finally {
      member.disconnect();
      starAdmin.disconnect();
    }
  });

  // A node's FRESH chain carries no client's claims — the live producer of a claims-less call, and
  // one no page can produce, since the host node stamps `originAuth` on every client call. In-lane for
  // that reason. Every facade method meets the one gate.
  // Mutation: drop the facade's `onBeforeCall` gate → the call reaches the method, whose first read
  // of `originAuth!.claims` throws a TypeError rather than this message → reds.
  it.each([
    ['invite', [uniqueStar(), [{ email: 'x@example.com' }]]],
    ['expandScope', []],
    ['createGalaxy', ['fresh.chain']],
    ['planScopeDeletion', ['fresh']],
    ['executeScopeDeletion', ['fresh']],
    ['impersonate', ['some-sub']],
  ] as const)('a node\'s fresh-chain call to %s is refused for want of a verified identity', async (method, args) => {
    const star = uniqueStar();
    const browser = new Browser();
    const { client: admin } = await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    try {
      admin.lmz.call('STAR', star, admin.ctn<StarTest>().callFacadeFreshChain(method, ...args),
        admin.ctn<NebulaClientTest>().recordCallFailure(), { onErrorOnly: true });
      await vi.waitFor(async () => {
        expect(await admin.lmz.callAsync('STAR', star, admin.ctn<StarTest>().facadeCallOutcome()))
          .toBe('error: AuthFacade requires a verified identity: this call carried no origin claims');
      });
    } finally { admin.disconnect(); }
  });

  it('a direct RPC on the binding, which skips the mesh gate, still fails closed', async () => {
    // A direct entrypoint RPC carries no mesh envelope, so no claims and no `onBeforeCall`; the
    // method's first read of `callContext` is what refuses it. Only our own code holds the binding.
    // `Promise.resolve` because an RPC promise is callable: `expect(rpc).rejects` would call it and
    // assert on the pipelined call that returns, leaving this one's rejection unhandled.
    await expect(
      Promise.resolve((env as any).AUTH_FACADE.invite(uniqueStar(), [{ email: em('x') }])),
    ).rejects.toThrow('Cannot access callContext outside of a mesh call');
  });

  it('a malformed entry is a per-invitee error in a RESOLVED summary — the batch never fails whole', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const { client: admin } = await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    try {
      // Distinguishable by SHAPE from the registry's past-the-facade in-method cap throw, which
      // REJECTS the whole call (asserted in Mesh's auth suite): here the promise resolves
      // and the malformed entry rides the per-invitee error list.
      const good = em('good');
      const summary = await facadeInvite(admin, star, [{ email: good }, { email: 'not-an-email' }, 42]);
      expect(summary.results.map(r => r.email)).toEqual([good]);
      expect(summary.errors).toHaveLength(2);
      expect(summary.errors[0].error).toBe('Invalid email format');

      // And a malformed targetScope is an expected client error with its own message.
      await expect(facadeInvite(admin, 'not..a..scope', [{ email: em('x') }]))
        .rejects.toThrow(/Invalid invite target/);
    } finally {
      admin.disconnect();
    }
  });
});

describe('invite facade — tier coverage (membership at the named scope + the observed verdict)', () => {
  it('star-, galaxy- and universe-tier invites each land with exactly the dominion the rule says, and a platform-tier one is refused', async () => {
    const star = uniqueStar();
    const universe = universeOf(star);
    const galaxy = star.split('.').slice(0, 2).join('.');
    const browser = new Browser();
    // On the universe's page: the invites below reach the star, the galaxy and the universe, and
    // dominion runs down from the page (the host rule).
    const { client: admin } = await universeAdminClient(NebulaClientTest, browser, star, universe, em('adm'));

    try {
      // ── STAR tier, with the bit under dominion ────────────────────────────────────────────────
      const starAdminEmail = em('tier-star');
      const starSummary = await facadeInvite(admin, star, [{ email: starAdminEmail, scopeAdmin: true }]);
      const starPayload = await acceptInvite(starSummary.links![starAdminEmail]!, star);
      expect(starPayload.access.authScope).toBe(star);
      // The observed verdict, never a pattern string: dominion at their own star, none above.
      expect(hasDominionOver(starPayload, star)).toBe(true);
      expect(hasDominionOver(starPayload, galaxy)).toBe(false);

      // ── GALAXY tier — load-bearing twice: no claim path can authenticate at a 2-segment scope,
      // so this invite is the sole production mint there, AND the accept-invite login happens AT
      // the 2-segment scope — a principal never producible before this task. ──────────────────────
      const galaxyAdminEmail = em('tier-galaxy');
      const galaxySummary = await facadeInvite(admin, galaxy, [{ email: galaxyAdminEmail, scopeAdmin: true }]);
      const galaxyPayload = await acceptInvite(galaxySummary.links![galaxyAdminEmail]!, galaxy);
      expect(galaxyPayload.access.authScope).toBe(galaxy);
      expect(hasDominionOver(galaxyPayload, galaxy)).toBe(true);
      expect(hasDominionOver(galaxyPayload, star)).toBe(true);      // downward, whole rule
      expect(hasDominionOver(galaxyPayload, universe)).toBe(false); // upward is nil

      // ── UNIVERSE tier ────────────────────────────────────────────────────────────────────────
      const uniAdminEmail = em('tier-universe');
      const uniSummary = await facadeInvite(admin, universe, [{ email: uniAdminEmail, scopeAdmin: true }]);
      const uniPayload = await acceptInvite(uniSummary.links![uniAdminEmail]!, universe);
      expect(uniPayload.access.authScope).toBe(universe);
      expect(hasDominionOver(uniPayload, galaxy)).toBe(true);
      expect(hasDominionOver(uniPayload, '_platform')).toBe(false);

      // ── PLATFORM tier — refused, since no token carries dominion over the root ──────────────
      // Dominion reads the calling host's scope, and the platform root is no host's, so even a
      // superuser's token reaches only the subtree of the host it was minted for (the host rule).
      // A new superuser comes from the bootstrap address, never from an invite.
      const platformBrowser = new Browser();
      const { client: platformAdmin } = await createPlatformAdminClient(
        NebulaClientTest, platformBrowser, universe,
      );
      try {
        await expect(facadeInvite(platformAdmin, '_platform', [{ email: em('tier-platform'), scopeAdmin: true }]))
          .rejects.toThrow('Invalid invite target "_platform"');
      } finally {
        platformAdmin.disconnect();
      }
    } finally {
      admin.disconnect();
    }
  });
});

describe('invite facade — a collaborator invites into `.dev`, never into the app', () => {
  // A collaborator is a plain member of the app and the admin of its `.dev` workspace, so on the
  // `.dev` host they hold dominion over it and may hand its admin bit on (ADR-015: dominion runs
  // down from a membership). That reaches no app membership, which only the app's admins give.
  // Mutations: refuse every invite into a `.dev` Star from a caller without dominion over its app
  // → the first half reds; drop the app rule → the second half's invite lands.
  it('their `.dev` invite lands with the admin bit, and their invite into the app is refused', async () => {
    const star = uniqueStar();
    const universe = universeOf(star);
    const galaxy = star.split('.').slice(0, 2).join('.');
    const dev = `${galaxy}.dev`;
    const { client: admin, accessToken: adminToken } =
      await universeAdminClient(NebulaClientTest, new Browser(), star, universe, em('adm'));
    const collaboratorEmail = em('collab');
    await createSubject(new Browser(), galaxy, adminToken, collaboratorEmail);
    const onApp = await createInvitedClient(NebulaClientTest, new Browser(), galaxy, galaxy, collaboratorEmail);
    const onDev = await createInvitedClient(NebulaClientTest, new Browser(), dev, dev, collaboratorEmail);
    // Fixture guard: plain in the app, admin of `.dev` and of nothing above it.
    expect(onApp.payload.access.scopeAdmin).toBeUndefined();
    expect(hasDominionOver(onDev.payload, dev)).toBe(true);
    expect(hasDominionOver(onDev.payload, galaxy)).toBe(false);

    try {
      const friend = em('friend');
      const summary = await facadeInvite(onDev.client, dev, [{ email: friend, scopeAdmin: true }]);
      const friendPayload = await acceptInvite(summary.links![friend]!, dev);
      expect(friendPayload.access.authScope).toBe(dev);
      expect(hasDominionOver(friendPayload, dev)).toBe(true);
      expect(hasDominionOver(friendPayload, galaxy)).toBe(false);

      await expect(facadeInvite(onApp.client, galaxy, [{ email: em('x') }])).rejects.toThrow(
        `Inviting into the app "${galaxy}" needs dominion over it, which a member of it does not hold: ask one of its admins`);
      // From the `.dev` host the same person is refused too, as an admin asked beyond their host.
      await expect(facadeInvite(onDev.client, galaxy, [{ email: em('y') }])).rejects.toThrow(
        `Inviting into "${galaxy}" needs dominion over it, and the calling host's scope is "${dev}"`);
    } finally {
      admin.disconnect(); onApp.client.disconnect(); onDev.client.disconnect();
    }
  });
});

/** The scope of every membership the Registry holds for an address, accepted or not. */
const membershipsOf = (email: string): Promise<string[]> =>
  (runInDurableObject as any)((env as any).AUTH_REGISTRY.getByName('registry'), (_i: any, c: any) =>
    [...c.storage.sql.exec(
      `SELECT m.universeGalaxyStarId AS scope FROM Memberships m JOIN Emails e ON e.emailId = m.emailId WHERE e.email = ?`, email,
    )].map((row: { scope: string }) => row.scope));

describe("invite facade — a persona's address is invited only into the workspace it names", () => {
  // A persona's address spells its workspace: `gerry--dev.{app}.{universe}@personas.example` is
  // Gerry of `{universe}.{app}.dev`. Sent into the app instead, an invite used to make its
  // memberships and have the mail dropped, which left a pending ADMIN membership of the workspace.
  // The workspace's own plain invite for Gerry then took that row up, since an invite never lowers
  // a bit, and Gerry's tab opened as an admin nobody chose.
  // Mutations: drop the check → the app invite lands for Gerry's address;
  // test the address's shape alone → another workspace's persona is invited into this one.
  it('refuses it anywhere else for that invitee alone, makes no membership, and the workspace\'s own invite then lands plain', async () => {
    const star = uniqueStar();
    const universe = universeOf(star);
    const galaxy = star.split('.').slice(0, 2).join('.');
    const dev = `${galaxy}.dev`;
    const [u, g] = galaxy.split('.');
    const gerry = `gerry--dev.${g}.${u}@personas.example`;
    const refusal = (email: string) =>
      ({ email, error: `"${email}" is a persona's address, and a persona is invited only into the workspace its address names` });
    const { client: admin } = await universeAdminClient(NebulaClientTest, new Browser(), star, universe, em('adm'));
    try {
      // Into the app, beside a person: the person is invited and the persona is not.
      const friend = em('friend');
      const intoApp = await facadeInvite(admin, galaxy, [{ email: gerry }, { email: friend }]);
      expect(intoApp.results.map((r) => r.email)).toEqual([friend]);
      expect(intoApp.errors).toEqual([refusal(gerry)]);
      expect(intoApp.links![gerry]).toBeUndefined();
      // Into the universe, and into a tenant's Star of the same app.
      for (const elsewhere of [universe, star]) {
        const summary = await facadeInvite(admin, elsewhere, [{ email: gerry }]);
        expect([summary.results, summary.errors]).toEqual([[], [refusal(gerry)]]);
      }
      // Another app's persona, into this app's workspace: persona-shaped, and not this workspace's.
      const stranger = `gerry--dev.other.${u}@personas.example`;
      const wrongWorkspace = await facadeInvite(admin, dev, [{ email: stranger }]);
      expect([wrongWorkspace.results, wrongWorkspace.errors]).toEqual([[], [refusal(stranger)]]);
      // None of it left a row behind, pending or otherwise.
      expect(await membershipsOf(gerry)).toEqual([]);
      expect(await membershipsOf(stranger)).toEqual([]);

      // The workspace's own invite lands, whatever its case, and Gerry is a plain member.
      const own = await facadeInvite(admin, dev, [{ email: gerry.toUpperCase() }]);
      expect(own.errors).toEqual([]);
      const payload = await acceptInvite(Object.values(own.links!)[0]!, dev);
      expect(payload.access).toEqual({ authScope: dev });
      expect(await membershipsOf(gerry)).toEqual([dev]);
    } finally {
      admin.disconnect();
    }
  });
});

describe('invite facade — ADR-016 records survive the reshape', () => {
  const sink: any[] = [];
  beforeEach(() => { sink.length = 0; setDebugSink((e) => sink.push(e)); });
  afterEach(() => { clearDebugSink(); });

  it('an invite under an IMPERSONATION token records the real act chain end-to-end', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const { client: admin, payload: adminPayload, accessToken: adminToken } =
      await universeAdminClient(NebulaClientTest, browser, star, star, em('adm'));
    const memberEmail = em('member');
    await createSubject(browser, star, adminToken, memberEmail);
    const invited = await createInvitedClient(NebulaClientTest, new Browser(), star, star, memberEmail);
    const memberSub = invited.payload.sub;
    invited.client.disconnect();

    // The admin impersonates the member; the CHILD (a plain member at exactly `star`, carrying a
    // real `act` chain) peer-invites. On a root-identity fixture the act-chain assertion is
    // vacuously green under any projection mutation — this is the limb that isn't.
    const child = await admin.impersonate(memberSub, { ttlSeconds: 300 });
    try {
      sink.length = 0;
      const invitee = em('acted');
      const summary = await facadeInvite(child, star, [{ email: invitee }]);
      expect(summary.results[0].outcome).toBe('invited');

      const issued = sink.filter((e) => e.namespace === 'nebula-auth.Registry.invite.issued');
      expect(issued).toHaveLength(1);
      const acting = issued[0].data.recordedClaims;
      // The full verified claims thread callContext.originAuth → facade → issueInvites: the
      // SUBJECT as `sub`, the DRIVER in `act` (mutation: project only `access` at the facade —
      // this limb reds), and the asserted authority.
      expect(acting.sub).toBe(memberSub);
      expect(acting.act?.sub).toBe(adminPayload.sub);
      expect(acting.access).toEqual({ authScope: star });
    } finally {
      child.disconnect();
      admin.disconnect();
    }
  });
});
