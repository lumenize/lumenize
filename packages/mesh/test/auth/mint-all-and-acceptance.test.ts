/**
 * One click mints a session per membership, and every one of them is INERT until its holder
 * consents.
 *
 * The three properties, and why each is here:
 *
 *  - **Mint-all.** A consume used to mint one session, for the scope the link named — which is why
 *    an address with several memberships dead-ended. Now the link page's `POST` proves the mailbox
 *    and the browser ends up holding one `__Host-refresh-token.{scope}` cookie per membership, so
 *    choosing a scope afterwards is navigation rather than another email. Asserted as the exact SET
 *    of cookie names: a count would pass while minting the wrong ones.
 *  - **The superuser comes through the front door.** A configured bootstrap address gets its
 *    `_platform` membership on any consume (behind mailbox proof), and mint-all sets that
 *    cookie like any other. ⚠️ A carve-out here used to withhold it unless the link itself named the
 *    platform scope; it was dropped 2026-09-01 and the tests below assert the reversal — read them,
 *    not this bullet, and see `selectSessionsToMint`'s JSDoc for why both reasons retired it.
 *  - **Inert until accepted.** A plain login sets cookies for pending memberships too, so something
 *    must stop them being usable — otherwise the consent screen decorates a session that already
 *    works, and a direct link to the scope's host would connect. `refresh-token` refuses an
 *    unaccepted membership, and acceptance is what converges the record.
 */
import { describe, it, expect } from 'vitest';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { hashString } from '@lumenize/crypto';
import {
  foundUniverse, issueInvitesAs, refreshAndParse, acceptMembership, createGalaxy, signInLinkFor,
  pendingStar, consumeLink, plainLogin, authUrl, refresh, refreshCookie, refreshCookiesSet,
  SUPERUSER_PAGE_SCOPE,
} from './test-helpers';
import { PLATFORM_SCOPE, MINT_ALL_COOKIE_CAP } from '../../src/auth/types';
import { selectSessionsToMint } from '../../src/auth/worker-token';

const BOOTSTRAP = 'bootstrap-admin@example.com';
const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `p2-${crypto.randomUUID().slice(0, 8)}@example.com`;
const getRegistry = (): any => env.AUTH_REGISTRY.getByName('registry');

/** The scopes a consume set cookies for, read off each cookie's name. */
function cookieScopes(resp: Response): string[] {
  return [...refreshCookiesSet(resp).keys()].sort();
}

/** The stored acceptance for one (address, scope) — the row, not a derived copy. */
async function acceptedAt(email: string, scope: string): Promise<string | null> {
  return (runInDurableObject as any)(getRegistry(), (_i: any, c: any) => {
    const rows = [...c.storage.sql.exec(
      `SELECT m.acceptedAt AS a FROM Memberships m JOIN Emails e ON e.emailId = m.emailId
       WHERE e.email = ? AND m.universeGalaxyStarId = ?`, email, scope)];
    return rows.length ? rows[0].a : null;
  });
}

/** The KV record behind a refresh token — where `accepted` is denormalized. */
async function kvRecord(refreshToken: string): Promise<any> {
  const raw = await (env as any).REFRESH_TOKEN_KV.get(`refresh:${await hashString(refreshToken)}`);
  return raw ? JSON.parse(raw) : null;
}

describe('one click, a session per membership', () => {
  it('an address with THREE memberships gets exactly that set of cookies, from one consume', async () => {
    const person = addr();
    const a = uni(); const b = uni(); const c = uni();
    // Three universes, each founded by the same address — three memberships, three scopes.
    for (const u of [a, b, c]) await foundUniverse(SELF, u, person);

    const resp = await consumeLink(SELF, await signInLinkFor(SELF, person));
    expect(resp.status).toBe(200);
    // ⚠️ The SET, never a count: minting three cookies for the wrong three scopes would pass a
    // length check. Reds against minting only the link's scope (the pre-mint-all behaviour).
    expect(cookieScopes(resp)).toEqual([a, b, c].sort());
  });

  it('a bootstrap address gets its platform cookie from the ORDINARY scope-less login', async () => {
    // ⚠️ **This inverts a carve-out that used to live here (dropped 2026-09-01).** mint-all excluded
    // the platform cookie unless the consumed link NAMED that scope — but the scope-less login is the
    // only front door now, so that rule left a superuser able to see their platform row on Home and
    // unable to accept it: the accept endpoint authenticates by the very cookie the rule withheld.
    const link = await signInLinkFor(SELF, BOOTSTRAP);
    const resp = await consumeLink(SELF, link);
    expect(cookieScopes(resp)).toContain(PLATFORM_SCOPE);
  });

  it('...and that cookie is INERT — the consent card, not a carve-out, is what gates superuser-ship', async () => {
    // The safety story the carve-out used to carry, asserted where it now lives. An ambient platform
    // cookie grants NOTHING: it mints no token until its membership is accepted, and accepting means
    // clicking through a card that says "Only accept if you initiated this signup."
    const link = await signInLinkFor(SELF, BOOTSTRAP);
    const resp = await consumeLink(SELF, link);
    const token = refreshCookiesSet(resp).get(PLATFORM_SCOPE)!;

    expect(await acceptedAt(BOOTSTRAP, PLATFORM_SCOPE)).toBeNull(); // minted, un-taken-up
    const minted = await refresh(SELF, SUPERUSER_PAGE_SCOPE, refreshCookie(PLATFORM_SCOPE, token));
    // ⚠️ THE assertion. Reds against dropping inert-until-accepted, which is now the ONLY thing
    // standing between an unsolicited invite click and a live superuser session.
    expect(minted.status).toBe(401);
    expect(await minted.text()).toContain('membership_not_accepted');

    // Positive control: consent turns the same cookie live, so the 401 above is the gate working
    // rather than the platform session being broken outright.
    await acceptMembership(SELF, PLATFORM_SCOPE, token);
    const after = await refreshAndParse(SELF, PLATFORM_SCOPE, token);
    expect(after.parsed.access.authScope).toBe(PLATFORM_SCOPE);
  });

  it('records ONE ADR-016 session record naming every scope the click established', async () => {
    // ⚠️ **ADR-016 § *In scope today* names establishing a session explicitly**, and the record had
    // gone missing: the pre-existing `login.succeeded` marker was deleted when the single-session
    // consume was replaced by mint-all, so for a while a login was recorded nowhere at all.
    //
    // Asserted through the debug sink because the mechanism IS the activity log — ADR-016 § *What is
    // recorded is the commitment; where it goes is not* puts a `@lumenize/debug` line at the point of
    // action and imposes no schema obligation. The sink also sees DO-side entries under
    // vitest-plugin, which is where this one is emitted (`testing.md`).
    const person = addr();
    const a = uni(); const b = uni();
    for (const u of [a, b]) await foundUniverse(SELF, u, person);

    const entries: any[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      await consumeLink(SELF, await signInLinkFor(SELF, person));
    } finally {
      clearDebugSink();
    }

    const records = entries.filter((e) => e.namespace === 'nebula-auth.Registry.login.established');
    // ONE line for the whole act, not one per session — a reader asking what a login turned into
    // wants the set. Reds against moving the line inside the loop.
    expect(records).toHaveLength(1);

    const sessions = records[0].data.sessions as Array<Record<string, unknown>>;
    // The SET of scopes, never a count: recording two sessions for the wrong two would pass a length
    // check, and this is the field the record exists to carry.
    expect(sessions.map((s) => s.universeGalaxyStarId).sort()).toEqual([a, b].sort());
    // Every principal the act put into play. `profileId` is what still names the human after the
    // membership is gone (ADR-013's write-time-pinned stamp), and `accepted` is what says whether the
    // cookie this record describes can do anything yet.
    for (const s of sessions) {
      expect(s.sub).toEqual(expect.any(String));
      expect(s.profileId).toEqual(expect.any(String));
      expect(s.accepted).toBe(true); // `foundUniverse` accepts, so a regression to `false` reds here
      expect(s).toHaveProperty('scopeAdmin');
    }
    // ⚠️ A record must never carry the credential it describes (critical.md). Reds against adding
    // `tokenHash` — a hash is not the raw value, but it is the lookup key for a live session.
    expect(JSON.stringify(records[0].data)).not.toContain('tokenHash');
  });

  it('past the cap, the scope the LINK NAMED is still minted — it is what the click is about', () => {
    // ⚠️ A unit test on the selector, because constructing 25+ real memberships is minutes of HTTP
    // for a property that is pure ordering. It exists because the ordering shipped wrong once: with
    // acceptance ranked above the link's own scope, an address holding a capful of older accepted
    // memberships could not complete a fresh claim at all — the one cookie the next step needs was
    // the one dropped. The full app suite caught it as ~60 unrelated 401s.
    const older = Array.from({ length: MINT_ALL_COOKIE_CAP + 5 }, (_, i) => ({
      sub: `s${i}`, universeGalaxyStarId: `old${i}`, scopeAdmin: false, profileId: 'p', accepted: true,
    }));
    const fresh = {
      sub: 'fresh', universeGalaxyStarId: 'brand-new', scopeAdmin: true, profileId: 'p', accepted: false,
    };
    const chosen = selectSessionsToMint({
      email: 'x@example.com', linkScope: 'brand-new',
      memberships: [...older, fresh], ticketed: false,
    });
    expect(chosen).toHaveLength(MINT_ALL_COOKIE_CAP);         // the cap holds…
    expect(chosen[0].universeGalaxyStarId).toBe('brand-new'); // …and the link's scope is never the one cut
  });
});

describe('the consent card can be rendered before any session exists', () => {
  /**
   * ⚠️ **This endpoint exists because a refresh REFUSES an unaccepted membership**, which is exactly
   * the membership Home asks consent for — so without it the screen that takes consent could
   * never learn what it was taking consent for. Found by driving the rendered page
   * (`harness/scenarios/auth-pages-render.ts`), not by any suite.
   */
  const card = (scope: string, cookie: string) => SELF.fetch(new Request(authUrl('pending-membership'), {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope }),
  }));

  it('answers the consent card for an UNACCEPTED membership, with no access token anywhere', async () => {
    const claimer = addr();
    const { star } = await pendingStar(SELF, claimer);
    const { tokenFor } = await plainLogin(SELF, claimer);

    const resp = await card(star, refreshCookie(star, tokenFor(star)));
    expect(resp.status).toBe(200);
    // The login page knows no other way which of a person's emails the membership is for.
    expect(await resp.json()).toMatchObject({ universeGalaxyStarId: star, accepted: false, email: claimer });
  });

  it('marks an INVITED membership `invited`, even when the sender supplied NO name', async () => {
    // ⚠️ **The discriminator is `invited`, NOT the attribution fields, and this fixture is why.**
    // `issueInvitesAs` passes no inviter name, so `invitedByName` is null — and `JSON.stringify`
    // drops undefined keys, so a card keyed on the name alone came back byte-identical to a
    // self-claim. The invitee would then meet "Only accept if you initiated this signup" for
    // something a third party initiated. Reds against going back to the attribution fields.
    const u = uni();
    const admin = await foundUniverse(SELF, u, addr());
    const invitee = addr();
    await issueInvitesAs(admin.access_token, u, [{ email: invitee }]);
    const { tokenFor } = await plainLogin(SELF, invitee);
    const invited = await (await card(u, refreshCookie(u, tokenFor(u)))).json() as any;
    expect(invited.invited).toBe(true);
    expect(invited).not.toHaveProperty('invitedByName'); // the fixture supplied none

    // A self-claim carries no stamp at all — the other half, without which the assertion above
    // would pass on a build that marked EVERY membership invited.
    const selfClaimer = addr();
    const { star } = await pendingStar(SELF, selfClaimer);
    const self = await plainLogin(SELF, selfClaimer);
    const own = await (await card(star, refreshCookie(star, self.tokenFor(star)))).json() as any;
    expect(own.invited).toBeUndefined();
  });

  it('answers only for the cookie its body names, and only when that cookie\'s record agrees', async () => {
    // ⚠️ The security property. A holder of one cookie must not read the card of a membership they
    // merely name, whether by naming it in the body or by putting their value under its name.
    const person = addr();
    const a = uni();
    await foundUniverse(SELF, a, person);
    const { star: b } = await pendingStar(SELF, person);
    const { tokenFor } = await plainLogin(SELF, person);

    expect((await card(b, refreshCookie(a, tokenFor(a)))).status).toBe(401); // no cookie for b
    expect((await card(b, refreshCookie(b, tokenFor(a)))).status).toBe(401); // a's record, b's name
    const answered = await (await card(b, refreshCookie(b, tokenFor(b)))).json() as any;
    expect(answered.universeGalaxyStarId).toBe(b); // positive control: b's own cookie reads b
  });

  it('refuses a cookie-less request', async () => {
    expect((await card(uni(), '')).status).toBe(401);
  });

  it('answers the membership waiting ABOVE the scope named, when accepting it would open that scope', async () => {
    // An admin of the whole account follows a link to one app before accepting. The refresh refuses
    // them there, so the login page has to learn what they still owe, or it asks them to sign in
    // again and they come back to the same refusal.
    const u = uni();
    const app = `${u}.app`;
    const owner = await foundUniverse(SELF, u, addr());
    const admin = addr(); const member = addr();
    await issueInvitesAs(owner.access_token, u, [{ email: admin, scopeAdmin: true }, { email: member }]);

    const adminCookie = refreshCookie(u, (await plainLogin(SELF, admin)).tokenFor(u));
    expect(await (await refresh(SELF, app, adminCookie)).text()).toContain('membership_not_accepted');
    const answered = await card(app, adminCookie);
    expect(answered.status).toBe(200);
    // It names its own scope, which is the one to accept.
    expect(await answered.json()).toMatchObject({ universeGalaxyStarId: u, accepted: false, email: admin });

    // A plain member of the account opens none of its apps, so theirs is not offered there, and the
    // refresh blames no acceptance either.
    const memberCookie = refreshCookie(u, (await plainLogin(SELF, member)).tokenFor(u));
    expect((await card(app, memberCookie)).status).toBe(403);
    expect(await (await refresh(SELF, app, memberCookie)).text()).toContain('invalid_token');
    expect((await card(u, memberCookie)).status).toBe(200); // positive control: it waits at the account
  });

  it('prefers the membership waiting at the scope named to one above it', async () => {
    const u = uni();
    const app = `${u}.app`;
    const owner = await foundUniverse(SELF, u, addr());
    await createGalaxy(app, owner.access_token);
    const both = addr();
    await issueInvitesAs(owner.access_token, u, [{ email: both, scopeAdmin: true }]);
    await issueInvitesAs(owner.access_token, app, [{ email: both }]);
    const { tokenFor } = await plainLogin(SELF, both);
    const cookies = `${refreshCookie(u, tokenFor(u))}; ${refreshCookie(app, tokenFor(app))}`;
    expect(await (await card(app, cookies)).json()).toMatchObject({ universeGalaxyStarId: app });
    expect(await (await card(u, cookies)).json()).toMatchObject({ universeGalaxyStarId: u });
  });

  /** What a browser holding `cookies` is told when it asks what waits at `scope`. */
  const told = async (scope: string, cookies: string) => {
    const resp = await card(scope, cookies);
    const { error, emails } = await resp.json() as { error?: string; emails?: string[] };
    return { status: resp.status, error, emails: emails?.sort() };
  };

  it('says there is no access, naming everyone signed in, when a fresh login would not help', async () => {
    // Someone shares their app's link with people they never invited. Each has an account of their own,
    // so signing in again gives them the cookies they hold already and the same refusal.
    const u = uni();
    const app = `${u}.app`;
    await createGalaxy(app, (await foundUniverse(SELF, u, addr())).access_token);
    const [robin, dana] = [addr(), addr()].sort();
    const [robins, danas] = [uni(), uni()];
    const cookies = `${refreshCookie(robins, (await foundUniverse(SELF, robins, robin)).refreshToken)}; ${
      refreshCookie(danas, (await foundUniverse(SELF, danas, dana)).refreshToken)}`;
    expect(await told(app, cookies)).toEqual({ status: 403, error: 'no_access', emails: [robin, dana] });
    // The answer tells nobody whether an app exists.
    expect(await told(`${u}.nothing-here`, cookies)).toEqual({ status: 403, error: 'no_access', emails: [robin, dana] });
  });

  it('asks for a fresh login instead when a membership they hold no cookie for would open it', async () => {
    const u = uni();
    const app = `${u}.app`;
    const owner = await foundUniverse(SELF, u, addr());
    await createGalaxy(app, owner.access_token);
    /** Someone signed in with their own account before `invite` ran, so only a fresh login brings the rest. */
    const signedInBefore = async (invite: (email: string) => Promise<unknown>) => {
      const own = uni(); const email = addr();
      const { refreshToken } = await foundUniverse(SELF, own, email);
      await invite(email);
      return refreshCookie(own, refreshToken);
    };
    const again = { status: 401, error: 'invalid_token', emails: undefined };
    const invited = await signedInBefore((email) => issueInvitesAs(owner.access_token, app, [{ email }]));
    expect(await told(app, invited), 'invited to the app').toEqual(again);
    const admin = await signedInBefore((email) => issueInvitesAs(owner.access_token, u, [{ email, scopeAdmin: true }]));
    expect(await told(app, admin), 'invited to administer the account').toEqual(again);
    const elsewhere = await signedInBefore(async (email) => {
      await issueInvitesAs(owner.access_token, app, [{ email }]);
      const { tokenFor } = await plainLogin(SELF, email);
      await acceptMembership(SELF, app, tokenFor(app));
    });
    expect(await told(app, elsewhere), 'accepted on another device').toEqual(again);
    // A plain member of the account opens none of its apps, so signing in again would not help them.
    const plain = await signedInBefore((email) => issueInvitesAs(owner.access_token, u, [{ email }]));
    expect(await told(app, plain), 'a plain member of the account').toMatchObject({ status: 403 });
  });

  it('counts a membership on any email of the person signed in', async () => {
    const u = uni();
    const app = `${u}.app`;
    const owner = await foundUniverse(SELF, u, addr());
    await createGalaxy(app, owner.access_token);
    const own = uni(); const [work, home] = [addr(), addr()];
    const { refreshToken } = await foundUniverse(SELF, own, work);
    await issueInvitesAs(owner.access_token, app, [{ email: home }]);
    expect(await told(app, refreshCookie(own, refreshToken)), 'two people so far').toMatchObject({ status: 403 });
    // No route puts a second email on a profile yet, so the row is written here.
    await (runInDurableObject as any)(getRegistry(), (_i: any, c: any) => c.storage.sql.exec(
      'UPDATE Emails SET profileId = (SELECT profileId FROM Emails WHERE email = ?) WHERE email = ?', work, home));
    expect(await told(app, refreshCookie(own, refreshToken))).toMatchObject({ status: 401 });
  });
});

describe('a cookie is inert until its holder accepts', () => {
  it('an unaccepted membership refuses to mint, and accepting the SAME cookie makes it work', async () => {
    const u = uni();
    const admin = await foundUniverse(SELF, u, addr());
    const galaxy = `${u}.app`;
    await createGalaxy(galaxy, admin.access_token);
    const invitee = addr();
    await issueInvitesAs(admin.access_token, galaxy, [{ email: invitee }]);
    const { tokenFor } = await plainLogin(SELF, invitee); // signed in, the invite not accepted
    const token = tokenFor(galaxy);

    // Before consent: the cookie exists, and mints nothing.
    const before = await refresh(SELF, galaxy, refreshCookie(galaxy, token));
    expect(before.status).toBe(401);
    expect(await before.text()).toContain('membership_not_accepted');
    expect((await kvRecord(token)).accepted).toBe(false);

    // Consent, then the very same cookie mints.
    await acceptMembership(SELF, galaxy, token);
    expect((await kvRecord(token)).accepted).toBe(true); // the record converged, not just the row
    const after = await refreshAndParse(SELF, galaxy, token);
    expect(after.parsed.access.authScope).toBe(galaxy);
  });

  // In-lane because the stale copy is a colo's: a local stack's KV reads back its own write, so no
  // running system here can serve the pre-accept record after the accept. The fixture writes it.
  it('a KV copy still pending after the accept is checked against the Registry, which mints and heals it', async () => {
    const pending: any[] = [];
    setDebugSink((e) => { if (e.namespace === 'nebula-auth.worker.refresh' && e.message === 'kv pending') pending.push(e); });
    try {
      const u = uni();
      const admin = await foundUniverse(SELF, u, addr());
      const galaxy = `${u}.app`;
      await createGalaxy(galaxy, admin.access_token);
      const invitee = addr();
      await issueInvitesAs(admin.access_token, galaxy, [{ email: invitee }]);
      const { tokenFor } = await plainLogin(SELF, invitee);
      const token = tokenFor(galaxy);
      const key = `refresh:${await hashString(token)}`;
      const beforeAccept = await (env as any).REFRESH_TOKEN_KV.get(key) as string;

      // Not yet accepted, the Registry agrees with KV: still refused, and nothing is put.
      expect((await refresh(SELF, galaxy, refreshCookie(galaxy, token))).status).toBe(401);

      // Accepted, then a far colo's copy from before the accept: what that colo would serve.
      await acceptMembership(SELF, galaxy, token);
      await (env as any).REFRESH_TOKEN_KV.put(key, beforeAccept);
      expect((await kvRecord(token)).accepted).toBe(false);

      const after = await refreshAndParse(SELF, galaxy, token);
      expect(after.parsed.access.authScope).toBe(galaxy);
      expect((await kvRecord(token)).accepted).toBe(true); // healed where the person is
      // One read each time, and only the second found the accept. Mutation: drop the Registry
      // read, and the refresh above is refused `membership_not_accepted`.
      expect(pending.map((e) => e.data.healed)).toEqual([false, true]);
    } finally {
      clearDebugSink();
    }
  });

  it('accepting a galaxy invite takes up its co-minted `.dev` sibling in the same act', async () => {
    const u = uni();
    const admin = await foundUniverse(SELF, u, addr());
    const galaxy = `${u}.app`;
    await createGalaxy(galaxy, admin.access_token);
    const invitee = addr();
    await issueInvitesAs(admin.access_token, galaxy, [{ email: invitee }]);
    const { tokenFor } = await plainLogin(SELF, invitee);

    expect(await acceptedAt(invitee, `${galaxy}.dev`)).toBeNull();
    await acceptMembership(SELF, galaxy, tokenFor(galaxy));
    // One consent covers the bundle the invitation arrived as — reds if only the primary flips,
    // which would leave the workspace session permanently inert with no card that could open it.
    expect(await acceptedAt(invitee, `${galaxy}.dev`)).not.toBeNull();
    const dev = await refreshAndParse(SELF, `${galaxy}.dev`, tokenFor(`${galaxy}.dev`));
    expect(dev.parsed.access.authScope).toBe(`${galaxy}.dev`);
  });

  it('acceptance is idempotent, and a second Accept writes nothing new', async () => {
    const u = uni();
    const person = addr();
    const founded = await foundUniverse(SELF, u, person); // this helper already accepts once
    const first = await acceptedAt(person, u);
    expect(first).not.toBeNull();
    await acceptMembership(SELF, u, founded.refreshToken);
    expect(await acceptedAt(person, u)).toBe(first); // the stamp is write-once
  });
});
