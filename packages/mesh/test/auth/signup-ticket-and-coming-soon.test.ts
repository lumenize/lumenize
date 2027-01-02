/**
 * What authorizes the signup form, and the coming-soon demand signal.
 *
 * A click that proves an address holding no membership sets a signup ticket, a cookie on the platform
 * host, and the form that founds an account is authorized by it alone. So the ticket is a credential,
 * and the cases below are mostly about what it must NOT buy:
 *
 *  - **It founds an account for its own address only.** A form naming another address is refused,
 *    because otherwise anyone holding any ticket could found an account in someone else's name.
 *  - **It expires, and a logout ends it.**
 *  - **It is spendable only at the form.** Not at an accept.
 *
 * What the form then does is `founding-an-account.test.ts`'s. The coming-soon route is here because it
 * is the other unauthenticated route beside the ticket, and its one real property is that its tag is a
 * closed set rather than free text.
 *
 * In-lane because a ticket's life is an hour of clock, and because "nothing was written" reads the
 * Registry's rows; `/live`'s `signup-to-first-app` drives the same ticket from a real browser.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import {
  foundUniverse, expectNoSession, cookieValue, proveNewAddress as proveAddress, submitSignup, authUrl, consumeLink,
  postAs, requestMagicLink, refresh, refreshCookie, plainLogin, ticketCookie, ticketFor, scopeOrigin,
} from './test-helpers';
import { SIGNUP_TICKET_COOKIE, COMING_SOON_TAGS } from '../../src/auth/types';

const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `p6-${crypto.randomUUID().slice(0, 8)}@example.com`;
const getRegistry = (): any => env.AUTH_REGISTRY.getByName('registry');

const proveNewAddress = (email: string) => proveAddress(SELF, email);
const signup = (proved: { email: string; ticket?: string }, form: Record<string, unknown>) => submitSignup(SELF, proved, form);

const post = (path: string, cookies: string[], body: unknown = {}) => postAs(SELF, path, cookies, body);

/** What the signup page is told about its ticket. */
async function readTicket(ticket?: string): Promise<{ status: number; body: any }> {
  const resp = await post('signup-ticket/read', ticket === undefined ? [] : [ticketCookie(ticket)]);
  return { status: resp.status, body: await resp.json() };
}

/** Which address, if any, holds a membership at this scope. */
async function founderOf(scope: string): Promise<string | null> {
  return (runInDurableObject as any)(getRegistry(), (_i: any, c: any) => {
    const rows = [...c.storage.sql.exec(
      `SELECT e.email AS email FROM Memberships m JOIN Emails e ON e.emailId = m.emailId
       WHERE m.universeGalaxyStarId = ?`, scope)];
    return rows.length ? rows[0].email : null;
  });
}

const GONE = {
  error: 'invalid_ticket',
  error_description: 'Your account may already exist. Sign in to check, or ask for a new link.',
};

describe('the signup ticket authorizes the signup form, and nothing else', () => {
  it('a new address lands on signup with a ticket, and founds an account in ONE step', async () => {
    const proved = await proveNewAddress(addr());
    expect(proved.location).toBe('/auth/signup'); // nothing to enter, so not a Home screen

    const slug = uni();
    const resp = await signup(proved, { slug, appSlug: 'crm' });
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({ account: slug, app: 'crm' });

    // No SECOND email is sent, so a refresh cookie must come back from this very response.
    const token = cookieValue(resp, `__Host-refresh-token.${slug}`);
    expect((await refresh(SELF, slug, refreshCookie(slug, token!))).status).toBe(200);
    // The ticket's own cookie stays: a second press, after a lost answer, needs it.
    expect(cookieValue(resp, SIGNUP_TICKET_COOKIE)).toBeUndefined();
    expect(await founderOf(slug)).toBe(proved.email);
  });

  it('a new address that came for a page takes that page along, so the form can say they have no access to it', async () => {
    const page = `${scopeOrigin('acme.crm')}/orders?open=7`;
    const asked = await SELF.fetch(new Request(authUrl('email-magic-link'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: addr(), return_to: page }),
    }));
    const { magicLinkUrl } = await asked.json() as { magicLinkUrl: string };
    const { redirect } = await (await consumeLink(SELF, magicLinkUrl)).json() as { redirect: string };
    const to = new URL(redirect, page);
    expect(to.pathname).toBe('/auth/signup');
    expect(Object.fromEntries(to.searchParams)).toEqual({ no_access_to: page });
  });

  it('an UNRECOGNISED ticket is refused, by the form and by the read', async () => {
    const slug = uni();
    const ticket = 'not-a-real-ticket-value-at-all';
    const resp = await signup({ email: addr(), ticket }, { slug });
    expect(resp.status).toBe(403);
    expect(await resp.json()).toEqual(GONE);
    expect(await founderOf(slug)).toBeNull();
    expect(await readTicket(ticket)).toEqual({ status: 403, body: GONE });
  });

  it('NO ticket at all is refused — the cookie is the whole authorization', async () => {
    const slug = uni();
    const resp = await signup({ email: addr() }, { slug });
    expect(resp.status).toBe(401);
    expect(await founderOf(slug)).toBeNull();
    expect(await readTicket()).toEqual({ status: 401, body: GONE });
  });

  it('a ticket works at 59 minutes and is refused at 61', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const early = await proveNewAddress(addr());
      const late = await proveNewAddress(addr());
      const start = Date.now();

      vi.setSystemTime(new Date(start + 59 * 60_000));
      const good = uni();
      expect((await signup(early, { slug: good })).status).toBe(200);
      expect(await founderOf(good)).toBe(early.email);

      vi.setSystemTime(new Date(start + 61 * 60_000));
      const stale = uni();
      const expired = await signup(late, { slug: stale });
      expect(expired.status).toBe(403);
      expect(await expired.json()).toEqual(GONE);
      expect(await founderOf(stale)).toBeNull();
      expect((await readTicket(late.ticket)).status).toBe(403);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a form showing ANOTHER email than the ticket\'s founds nothing, and names both', async () => {
    const { ticket, email } = await proveNewAddress(addr());
    const shown = addr();
    const slug = uni();
    const resp = await signup({ email: shown, ticket }, { slug });
    expect(resp.status).toBe(409);
    expect(await resp.json()).toEqual({
      error: 'wrong_email', email,
      error_description: `This page was for ${shown}, and you've since opened a link for another email.`,
    });
    // The assertion the status cannot make: nothing was founded for either address.
    expect(await founderOf(slug)).toBeNull();

    // The control: the same ticket, with the email it was issued for, however it was typed.
    expect((await signup({ email: ` ${email.toUpperCase()} `, ticket }, { slug })).status).toBe(200);
    expect(await founderOf(slug)).toBe(email);
  });

  it('a form naming NO email is refused, and founds nothing', async () => {
    const proved = await proveNewAddress(addr());
    for (const email of [undefined, '', '   ', 7]) {
      const slug = uni();
      const resp = await signup(proved, { slug, email });
      expect(resp.status, String(email)).toBe(400);
      expect(await resp.json(), String(email)).toMatchObject({ error: 'invalid_request' });
      expect(await founderOf(slug), String(email)).toBeNull();
    }
  });

  it('the ticket buys nothing at the ACCEPT endpoint — it is spendable only at the form', async () => {
    const { ticket } = await proveNewAddress(addr());
    const owner = await foundUniverse(SELF, uni(), addr());

    // Present the ticket where a refresh cookie belongs. It is not that credential and must not be
    // mistaken for one — reds if the accept handler ever grew a ticket branch.
    const resp = await post('accept-membership', [ticketCookie(ticket)], { scope: owner.parsed.access.authScope });
    expect(resp.status).toBe(401);
  });
});

describe('the signup page reads whose account it will found', () => {
  it('names the ticket\'s email, and no nickname for a person who has none', async () => {
    const { ticket, email } = await proveNewAddress(addr());
    expect(await readTicket(ticket)).toEqual({ status: 200, body: { email, accounts: [] } });
  });

  it('names the nickname the person already has', async () => {
    const proved = await proveNewAddress(addr());
    await signup(proved, { slug: uni(), nickname: 'Robin' });
    const { ticket } = await ticketFor(SELF, proved.email);
    expect((await readTicket(ticket)).body).toMatchObject({ email: proved.email, nickname: 'Robin' });
  });
});

describe('logging out ends the signup ticket', () => {
  const live = async (ticket: string) => (await readTicket(ticket)).status === 200;

  it('ends the ticket this browser holds, with no refresh cookie sent, and expires its cookie', async () => {
    const person = addr();
    const here = await proveNewAddress(person);
    const elsewhere = await proveNewAddress(person);
    const resp = await post('logout', [ticketCookie(here.ticket)]);
    expect(resp.status).toBe(200);
    expect((resp.headers as any).getSetCookie()).toEqual([
      `${SIGNUP_TICKET_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    ]);
    expect(await live(here.ticket)).toBe(false);
    expect(await live(elsewhere.ticket)).toBe(true); // another browser's, which only "everywhere" ends
  });

  it('"everywhere" ends a ticket held in another browser, named by the ticket here', async () => {
    const person = addr();
    const here = await proveNewAddress(person);
    const elsewhere = await proveNewAddress(person);
    const stranger = await proveNewAddress(addr());
    await post('logout', [ticketCookie(here.ticket)], { everywhere: true });
    expect(await live(here.ticket)).toBe(false);
    expect(await live(elsewhere.ticket)).toBe(false);
    expect(await live(stranger.ticket)).toBe(true);
  });

  it('"everywhere" ends one held in another browser, named by a refresh cookie here', async () => {
    const person = addr();
    const scope = uni();
    await foundUniverse(SELF, scope, person);
    const { tokenFor } = await plainLogin(SELF, person);
    const { ticket: elsewhere } = await ticketFor(SELF, person);
    const cookie = refreshCookie(scope, tokenFor(scope));
    await post('logout', [cookie]);
    expect(await live(elsewhere)).toBe(true);

    const again = await plainLogin(SELF, person);
    await post('logout', [refreshCookie(scope, again.tokenFor(scope))], { everywhere: true });
    expect(await live(elsewhere)).toBe(false);
  });
});

describe('`expectNoSession` can actually fail', () => {
  it('passes on a ticket-only response and FAILS on one carrying a session', async () => {
    // ⚠️ This exists because the helper replaced five `Set-Cookie === null` assertions across three
    // files, and a helper that never throws would have turned all five green while asserting
    // nothing — the silent no-op `testing.md` § *An INSTRUMENT is an assertion too* is about. So:
    // point it at both shapes and check it discriminates.
    const req = await requestMagicLink(SELF, addr());
    const { magicLinkUrl } = await req.json() as { magicLinkUrl: string };
    const ticketOnly = await consumeLink(SELF, magicLinkUrl);
    expect(() => expectNoSession(ticketOnly)).not.toThrow(); // a ticket is not a session

    // A real login, which sets a refresh cookie — the helper must reject this one.
    const founded = await foundUniverse(SELF, uni(), addr());
    const scope = founded.parsed.access.authScope;
    const withSession = await refresh(SELF, scope, refreshCookie(scope, founded.refreshToken));
    const sessionish = new Response(null, {
      headers: { 'Set-Cookie': `${refreshCookie(scope, founded.refreshToken)}; Path=/; HttpOnly; Secure; SameSite=Lax` },
    });
    expect(withSession.status).toBe(200); // the fixture is real, not hand-waved
    expect(() => expectNoSession(sessionish)).toThrow();
  });
});

describe('the coming-soon route records a closed set of tags', () => {
  let entries: any[] = [];
  beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e)); });
  afterEach(() => { clearDebugSink(); });

  const post = (body: unknown) => SELF.fetch(new Request(authUrl('coming-soon'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));

  it('a known tag answers 204 and reaches the log', async () => {
    const resp = await post({ tag: COMING_SOON_TAGS[0] });
    expect(resp.status).toBe(204);
    const logged = entries.filter((e) => e.namespace === 'nebula-auth.comingSoon');
    expect(logged).toHaveLength(1);
    expect(logged[0].data).toMatchObject({ tag: COMING_SOON_TAGS[0] });
  });

  it('an UNKNOWN tag is refused rather than logged', async () => {
    const resp = await post({ tag: 'whatever-the-client-felt-like' });
    expect(resp.status).toBe(400);
    // ⚠️ Both halves. Refusing while still writing the line would leave the log-injection faucet
    // wide open, and a status-only assertion cannot tell the two apart.
    expect(entries.filter((e) => e.namespace === 'nebula-auth.comingSoon')).toHaveLength(0);
  });

  it('a missing tag is refused', async () => {
    expect((await post({})).status).toBe(400);
    expect(entries.filter((e) => e.namespace === 'nebula-auth.comingSoon')).toHaveLength(0);
  });
});
