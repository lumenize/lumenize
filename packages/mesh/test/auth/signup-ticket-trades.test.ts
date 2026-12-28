/**
 * How a person comes to hold a signup ticket: a signup link's token, or a session they already hold.
 *
 * A ticket founds an account for one email, so each trade has to answer for whose email it is and for
 * nothing more:
 *
 *  - **Only a signup link buys one.** A sign-in link, an invitation and a claim's link each say
 *    something else to the person who opened them, and a signup link signs nobody in.
 *  - **Only a person's own session buys one.** A session someone else opened for them names both, and a
 *    ticket has no place for the second.
 *  - **The trade and the check are one call to the Registry,** so a link cancelled or a session ended a
 *    moment before writes no ticket.
 *
 * In-lane because these are refusals no page of ours can cause, and because "wrote no ticket" and "left
 * the membership pending" are the Registry's rows. `/live`'s `signup-one-email` and
 * `whose-account-it-will-be` drive the trades from a real browser. Grounding: rung 2 (test-mode issuance).
 */
import { afterEach, describe, it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';
import { hashString } from '@lumenize/crypto';
import {
  authUrl, claimStar, clickLink, pendingStar, consumeLink, cookieValue, expectNoSession, foundUniverse,
  issueInvitesAs, logoutRequest, lookupLink, membershipsOf, plainLogin, platformLogin, postAs, proveNewAddress, refresh,
  refreshAndParse, refreshCookie, refreshCookiesSet, registrySql, registryStub, signInLinkFor, scopeOrigin, signupLinkFor,
  submitSignup, ticketCookie, ticketFor, tradeLink, verifiedClaims, BOOTSTRAP_EMAIL, SECOND_BOOTSTRAP_EMAIL,
} from './test-helpers';
import { PLATFORM_SCOPE, SIGNUP_TICKET_COOKIE } from '../../src/auth/types';
import { registryKvHook } from './test-worker-and-dos';

const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `trade-${crypto.randomUUID().slice(0, 8)}@example.com`;
const tokenOf = (link: string) => new URL(link).searchParams.get('token')!;

const post = (path: string, cookies: string[], body: unknown = {}) => postAs(SELF, path, cookies, body);
const readTicket = async (ticket: string): Promise<any> => (await post('signup-ticket/read', [ticketCookie(ticket)])).json();
const fromSession = (scope: string, cookie: string) => post('signup-ticket/from-session', [cookie], { scope });

const ticketsFor = async (email: string): Promise<number> =>
  (await registrySql('SELECT COUNT(*) AS n FROM SignupTickets WHERE email = ?', email))[0].n;

/** What every refused trade leaves: no ticket for the browser, and none in the Registry. */
async function expectNoTicket(resp: Response, email: string, refusal: { status: number; error: string }): Promise<void> {
  expect(resp.status).toBe(refusal.status);
  expect(await resp.json()).toMatchObject({ error: refusal.error });
  expect(resp.headers.get('Set-Cookie')).toBeNull();
  expect(await ticketsFor(email)).toBe(0);
}

describe('a signup link buys a ticket, and only a signup link does', () => {
  it('gives a ticket each time it is opened, and changes nothing else', async () => {
    const email = addr();
    const link = await signupLinkFor(SELF, email);
    expect(new URL(link).pathname).toBe('/auth/signup');
    const tickets = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const resp = await tradeLink(SELF, link);
      expect(resp.status).toBe(200);
      expect(await resp.clone().json()).toEqual({ email, accounts: [] });
      expectNoSession(resp);
      tickets.add(cookieValue(resp, SIGNUP_TICKET_COOKIE)!);
    }
    expect(tickets.size).toBe(3);
    expect(await registrySql('SELECT email FROM Emails WHERE email = ?', email)).toEqual([]);

    // The last one is a ticket like any other: it founds the account its email asked for.
    const [ticket] = [...tickets].slice(-1);
    expect((await submitSignup(SELF, { email, ticket }, { slug: uni() })).status).toBe(200);
  });

  it('refuses a sign-in link, an invitation and a claim\'s link, and leaves each one working', async () => {
    const u = uni();
    const owner = await foundUniverse(SELF, u, addr());
    const [member, invited, claimant] = [addr(), addr(), addr()];
    const signIn = await signInLinkFor(SELF, member);
    const invite = (await issueInvitesAs(owner.access_token, u, [{ email: invited }])).results[0]!.inviteUrl;
    const { link: claim } = await pendingStar(SELF, claimant);
    for (const [email, link] of [[member, signIn], [invited, invite], [claimant, claim]]) {
      await expectNoTicket(await tradeLink(SELF, link!), email!, { status: 400, error: 'not_a_signup_link' });
      expect((await consumeLink(SELF, link!)).status, email).toBe(200);
    }
  });

  it('a signup link is refused by the page that signs people in, and still buys its ticket', async () => {
    const u = uni();
    const person = addr();
    await foundUniverse(SELF, u, person);
    const link = await signupLinkFor(SELF, person);
    for (const resp of [await lookupLink(SELF, link), await consumeLink(SELF, link)]) {
      expect(resp.status).toBe(400);
      expect(await resp.json()).toMatchObject({ error: 'signup_link' });
      expect(resp.headers.get('Set-Cookie')).toBeNull();
    }
    const traded = await tradeLink(SELF, link);
    expect(traded.status).toBe(200);
    expectNoSession(traded); // though the email is an account's admin
  });

  it('an unknown token, and no token, are refused', async () => {
    const unknown = await post('signup-ticket/from-link', [], { token: 'nobody-was-mailed-this' });
    expect([unknown.status, (await unknown.json() as any).error]).toEqual([400, 'invalid_token']);
    for (const token of [undefined, '', 7]) {
      const resp = await post('signup-ticket/from-link', [], { token });
      expect([resp.status, (await resp.json() as any).error], String(token)).toEqual([400, 'invalid_request']);
    }
  });

  it('the superuser\'s signup link makes no membership at the platform\'s own scope', async () => {
    const { email, ticket } = await ticketFor(SELF, SECOND_BOOTSTRAP_EMAIL);
    expect(await membershipsOf(registryStub(), email)).toEqual([]);
    expect(await readTicket(ticket)).toEqual({ email, accounts: [] });
    // The control: the same mailbox, proved by a sign-in link, makes one.
    await plainLogin(SELF, email);
    expect((await membershipsOf(registryStub(), email)).map((m) => m.universeGalaxyStarId)).toEqual([PLATFORM_SCOPE]);
  });
});

describe('a session buys a ticket for its own email', () => {
  it('names the email, keeps the session, and needs the scope that names its cookie', async () => {
    const [u, other] = [uni(), uni()];
    const person = addr();
    const { refreshToken } = await foundUniverse(SELF, u, person);
    const cookie = refreshCookie(u, refreshToken);
    const resp = await fromSession(u, cookie);
    expect(resp.status).toBe(200);
    expect(await resp.clone().json()).toEqual({ email: person, nickname: 'Robin', accounts: [u] });
    expectNoSession(resp);
    expect(cookieValue(resp, SIGNUP_TICKET_COOKIE)).toBeDefined();
    expect((await refresh(SELF, u, cookie)).status).toBe(200);

    // The same token under another scope's name is no session of that scope, and an unnamed one is asked for.
    const renamed = await fromSession(other, refreshCookie(other, refreshToken));
    expect([renamed.status, (await renamed.json() as any).error]).toEqual([401, 'no_session']);
    expect((await fromSession(other, cookie)).status).toBe(401);
  });

  it('takes a membership nobody has accepted, and leaves it unaccepted', async () => {
    const u = uni();
    const owner = await foundUniverse(SELF, u, addr());
    const invited = addr();
    await issueInvitesAs(owner.access_token, u, [{ email: invited }]);
    const { tokenFor } = await plainLogin(SELF, invited); // signs in without accepting
    const resp = await fromSession(u, refreshCookie(u, tokenFor(u)));
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({ email: invited, accounts: [] });
    expect(await registrySql(
      'SELECT m.acceptedAt AS acceptedAt FROM Memberships m JOIN Emails e ON e.emailId = m.emailId WHERE e.email = ?', invited,
    )).toEqual([{ acceptedAt: null }]);
  });

  it('refuses a persona\'s session under its own cookie\'s name and under its Star\'s', async () => {
    const u = uni();
    const dev = `${u}.first.dev`;
    const admin = await foundUniverse(SELF, u, addr());
    const atDev = await refreshAndParse(SELF, u, admin.refreshToken, dev);
    const gerry = `gerry--dev.first.${u}@personas.example`;
    await clickLink(SELF, (await issueInvitesAs(atDev.access_token, dev, [{ email: gerry }])).results[0]!.inviteUrl);
    const opened = await SELF.fetch(new Request(authUrl('refresh-token'), {
      method: 'POST',
      headers: { Origin: scopeOrigin(dev).replace('//dev.', '//gerry--dev.'), Cookie: refreshCookie(u, admin.refreshToken) },
    }));
    expect(opened.status).toBe(200);
    const [[name, token]] = [...refreshCookiesSet(opened)];
    expect(name).toBe(`${u}.first.gerry--dev`);

    // Its own name is no scope's, so no cookie of that name is read as a session at all.
    expect((await fromSession(name, refreshCookie(name, token))).status).toBe(401);
    await expectNoTicket(await fromSession(dev, refreshCookie(dev, token)), gerry, { status: 403, error: 'opened_by_another' });
  });
});

describe('a proof that was just withdrawn writes no ticket', () => {
  // The Registry is called directly, because the Worker's own check would refuse these before it.
  it('a signup link whose email has founded an account', async () => {
    const email = addr();
    const link = await signupLinkFor(SELF, email);
    await submitSignup(SELF, await proveNewAddress(SELF, email), { slug: uni() }); // founding spends it
    const left = await ticketsFor(email);
    const ticketHash = await hashString('a-ticket-nobody-got');
    expect(await registryStub().tradeLinkForTicket(await hashString(tokenOf(link)), ticketHash)).toEqual({ refused: 'invalid_token' });
    expect(await registryStub().readSignupTicket(ticketHash)).toBeNull();
    expect(await ticketsFor(email)).toBe(left);
  });

  it('a session that was logged out', async () => {
    const u = uni();
    const person = addr();
    const { refreshToken } = await foundUniverse(SELF, u, person);
    await SELF.fetch(logoutRequest([refreshCookie(u, refreshToken)]));
    const left = await ticketsFor(person);
    const ticketHash = await hashString('another-ticket-nobody-got');
    expect(await registryStub().tradeSessionForTicket({ scope: u, tokenHash: await hashString(refreshToken) }, ticketHash)).toEqual({ refused: 'no_session' });
    expect(await registryStub().readSignupTicket(ticketHash)).toBeNull();
    expect(await ticketsFor(person)).toBe(left);
  });

});

// A session buys a ticket until it is out of the index, and the revoke waits on Workers KV before
// that. No request can time a trade into that wait, so the hook plays it inside the revoke's delete.
describe('a ticket bought with a session is good only while that session is', () => {
  afterEach(() => { registryKvHook.afterDelete = undefined; });

  /** Run `during` once, while the revoke of `tokenHash` waits on Workers KV. */
  const whileRevoking = (tokenHash: string, during: () => Promise<void>) => {
    registryKvHook.afterDelete = async (key) => {
      if (key !== `refresh:${tokenHash}`) return;
      registryKvHook.afterDelete = undefined;
      await during();
    };
  };

  it.each([false, true])('one bought during the wait of a logout ends with the session (everywhere: %s)', async (everywhere) => {
    const u = uni();
    const person = addr();
    const { refreshToken } = await foundUniverse(SELF, u, person);
    const tokenHash = await hashString(refreshToken);
    const ticketHash = await hashString(`bought-in-a-logout-${u}`);
    let bought: unknown;
    let live: unknown;
    whileRevoking(tokenHash, async () => {
      bought = await registryStub().tradeSessionForTicket({ scope: u, tokenHash }, ticketHash);
      live = await registryStub().readSignupTicket(ticketHash);
    });
    expect((await SELF.fetch(logoutRequest([refreshCookie(u, refreshToken)], everywhere))).status).toBe(200);
    expect(bought, 'the trade landed while the session was still in the index').toMatchObject({ email: person });
    expect(live, 'and its ticket was good until then').toMatchObject({ email: person });
    expect(await registryStub().readSignupTicket(ticketHash), 'and its ticket ended with the session').toBeNull();
    expect(await registryStub().foundAccount(ticketHash, { slug: uni(), appSlug: 'crm', email: person, operationId: 'op' }))
      .toEqual({ ok: false, reason: 'invalid_ticket' });
  });

  it('a logout everywhere ends the tickets issued before it at once, ahead of that wait', async () => {
    const u = uni();
    const person = addr();
    const { refreshToken } = await foundUniverse(SELF, u, person);
    const { ticket } = await ticketFor(SELF, person);
    const ticketHash = await hashString(ticket);
    let during: unknown = 'not read';
    whileRevoking(await hashString(refreshToken), async () => { during = await registryStub().readSignupTicket(ticketHash); });
    expect((await SELF.fetch(logoutRequest([refreshCookie(u, refreshToken)], true))).status).toBe(200);
    expect(during, 'a ticket from a link, read during the wait').toBeNull();
  });
});

describe('what the signup page is told a person already has', () => {
  const accountsOf = async (email: string) => (await readTicket((await ticketFor(SELF, email)).ticket)).accounts;

  it('every account the email founded, oldest first', async () => {
    const person = addr();
    const account = uni();
    const [first, second] = [`${account}z`, `${account}a`]; // not in the order of their names
    await foundUniverse(SELF, first, person);
    await foundUniverse(SELF, second, person);
    expect(await accountsOf(person)).toEqual([first, second]);
  });

  it('none for the superuser, for a tenant\'s founder, for an admin the founder invited, or for a founder since made a plain member', async () => {
    await platformLogin(SELF);
    expect(await accountsOf(BOOTSTRAP_EMAIL)).toEqual([]);

    const u = uni();
    const founder = addr();
    const owner = await foundUniverse(SELF, u, founder);
    const tenant = addr();
    const { magicLinkUrl } = await (await claimStar(SELF, `${u}.first.tenant`, tenant)).json() as { magicLinkUrl: string };
    await clickLink(SELF, magicLinkUrl);
    expect(await accountsOf(tenant)).toEqual([]);

    const admin = addr();
    await clickLink(SELF, (await issueInvitesAs(owner.access_token, u, [{ email: admin, scopeAdmin: true }])).results[0]!.inviteUrl);
    expect(await accountsOf(admin)).toEqual([]);
    expect(await accountsOf(founder)).toEqual([u]); // the control
    await registryStub().setIdentityAdmin(owner.parsed.sub, false, await verifiedClaims(owner.access_token));
    expect(await accountsOf(founder)).toEqual([]);
  });

  it('that this ticket has made its account, and only this one', async () => {
    const u = uni();
    const proved = await ticketFor(SELF, addr());
    await submitSignup(SELF, proved, { slug: u });
    expect(await readTicket(proved.ticket)).toEqual({ email: proved.email, accounts: [u], made: true, nickname: 'Robin' });
    expect(await readTicket((await ticketFor(SELF, proved.email)).ticket)).toEqual({ email: proved.email, accounts: [u], nickname: 'Robin' });
  });
});

describe('"Use a different email" ends the ticket this browser holds', () => {
  it('expires its cookie, and ends no session and no other browser\'s ticket', async () => {
    const u = uni();
    const person = addr();
    const { refreshToken } = await foundUniverse(SELF, u, person);
    const here = await ticketFor(SELF, person);
    const elsewhere = await ticketFor(SELF, person);
    const resp = await post('signup-ticket/drop', [ticketCookie(here.ticket), refreshCookie(u, refreshToken)]);
    expect(resp.status).toBe(204);
    expect((resp.headers as any).getSetCookie()).toEqual([
      `${SIGNUP_TICKET_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    ]);
    expect((await post('signup-ticket/read', [ticketCookie(here.ticket)])).status).toBe(403);
    expect(await readTicket(elsewhere.ticket)).toMatchObject({ email: person });
    expect((await refresh(SELF, u, refreshCookie(u, refreshToken))).status).toBe(200);
  });

  it('a browser with no ticket hears the same', async () => {
    expect((await post('signup-ticket/drop', [])).status).toBe(204);
  });
});
