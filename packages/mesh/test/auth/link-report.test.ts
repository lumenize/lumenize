/**
 * "I didn't ask for this": what a report of a link stops, for how long a link can be reported, and what
 * is logged.
 *
 * In-lane for what only this lane has. Its clock moves, and a report works for a week. No page sends an
 * invitation's token, and only the Registry's rows show what a report left alone. `/live`'s
 * `someone-else-asked-for-it` follows the link in a real letter, through the page, to the Worker's own
 * log. Grounding: rung 2 (test-mode issuance).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SELF, runInDurableObject } from 'cloudflare:test';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import {
  consumeLink, cookieValue, foundUniverse, issueInvitesAs, lookupLink, pendingStar, postAs, refreshCookie, registrySql,
  registryStub, signInLinkFor, signupLinkFor, submitSignup, ticketFor, tradeLink, verifiedClaims,
} from './test-helpers';
import { SIGNUP_TICKET_COOKIE } from '../../src/auth/types';

const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `report-${crypto.randomUUID().slice(0, 8)}@example.com`;
const HOUR = 3600_000;

/** Press the page's button for `link`, and read what it says. */
async function report(link: string): Promise<{ status: number; body: any }> {
  const resp = await postAs(SELF, 'report', [], { token: new URL(link).searchParams.get('token') });
  return { status: resp.status, body: await resp.json() };
}
const UNKNOWN = { status: 400, body: { error: 'not_reportable', error_description: 'That link is too old to report. It no longer works.' } };
const STOPPED = { status: 200, body: { used: false } };
const USED = { status: 200, body: { used: true } };

const errorOf = async (resp: Response) => [resp.status, (await resp.json() as { error?: string }).error];
const expectDead = async (link: string) => expect(await errorOf(await lookupLink(SELF, link)), link).toEqual([400, 'invalid_token']);

const entries: DebugLogOutput[] = [];
beforeEach(() => { entries.length = 0; setDebugSink((e) => entries.push(e)); });
afterEach(() => clearDebugSink());
/** What was logged of reports about `email`. */
const reportsOf = (email: string) => entries
  .filter((e) => e.namespace === 'nebula-auth.worker.report' && e.data?.email === email)
  .map((e) => e.data as any);

describe('a report stops what a stranger could do with an email', () => {
  it('cancels every unused link and ends every ticket of that email, and nobody else\'s', async () => {
    const [person, other] = [addr(), addr()];
    const { ticket } = await ticketFor(SELF, person);
    const { link: claim } = await pendingStar(SELF, person);
    const [signup, signIn, theirs] = [await signupLinkFor(SELF, person), await signInLinkFor(SELF, person), await signInLinkFor(SELF, other)];
    const bystander = await ticketFor(SELF, other);

    expect(await report(signup)).toEqual(STOPPED);

    expect(await errorOf(await tradeLink(SELF, signup))).toEqual([400, 'invalid_token']);
    await expectDead(signIn);
    await expectDead(claim);
    expect(await errorOf(await submitSignup(SELF, { email: person, ticket }, { slug: uni() }))).toEqual([403, 'invalid_ticket']);
    // The other email's link and ticket both still work.
    expect((await submitSignup(SELF, bystander, { slug: uni() })).status).toBe(200);
    expect((await consumeLink(SELF, theirs)).status).toBe(200);
  });

  it('works once for each link: the same link reported again stops no link asked for since', async () => {
    const person = addr();
    await foundUniverse(SELF, uni(), person);
    const first = await signInLinkFor(SELF, person);
    expect(await report(first)).toEqual(STOPPED);
    const wanted = await signInLinkFor(SELF, person);
    expect(await report(first)).toEqual(STOPPED);
    expect((await consumeLink(SELF, wanted)).status, 'the link asked for since').toBe(200);
    expect(reportsOf(person)).toHaveLength(1);
  });

  it('stops the link in a `claim-star` letter by that letter\'s own token', async () => {
    const person = addr();
    const { link } = await pendingStar(SELF, person);
    expect(await report(link)).toEqual(STOPPED);
    await expectDead(link);
    expect(reportsOf(person)).toMatchObject([{ purpose: 'claim', state: 'unused' }]);
  });

  it('can still be told of a `claim-star` letter whose Star an admin has since deleted, and the deletion stopped its link', async () => {
    const person = addr();
    const { link, star, owner } = await pendingStar(SELF, person);
    await registryStub().executeScopeDeletion(star, await verifiedClaims(owner));
    await expectDead(link);
    expect(await report(link)).toEqual(STOPPED);
    expect(reportsOf(person)).toMatchObject([{ purpose: 'claim', state: 'unused' }]);
  });
});

describe('what a report leaves alone', () => {
  it('an invitation: its own token is one we do not know, and a report of another link leaves it working', async () => {
    const u = uni();
    const owner = await foundUniverse(SELF, u, addr());
    const person = addr();
    const invite = (await issueInvitesAs(owner.access_token, u, [{ email: person }])).results[0]!.inviteUrl!;
    const signIn = await signInLinkFor(SELF, person);

    expect(await report(invite)).toEqual(UNKNOWN);
    expect(reportsOf(person)).toEqual([]);
    expect((await lookupLink(SELF, signIn)).status).toBe(200);

    expect(await report(signIn)).toEqual(STOPPED);
    await expectDead(signIn);
    expect((await consumeLink(SELF, invite)).status).toBe(200);
  });

  it('a session: a link that signed someone in is reported as used', async () => {
    const person = addr();
    const u = uni();
    await foundUniverse(SELF, u, person);
    const link = await signInLinkFor(SELF, person);
    expect((await consumeLink(SELF, link)).status).toBe(200);
    expect(await report(link)).toEqual(USED);
    expect(reportsOf(person)).toMatchObject([{ purpose: 'login', state: 'used' }]);
    expect(await report(link), 'and says the same when it is pressed again').toEqual(USED);
    expect(reportsOf(person)).toHaveLength(1);
  });

  it('the signup link an account was founded through was used, and the email\'s others stop working unused', async () => {
    const person = addr();
    const [before, own] = [await signupLinkFor(SELF, person), await signupLinkFor(SELF, person)];
    const ticket = cookieValue(await tradeLink(SELF, own), SIGNUP_TICKET_COOKIE)!;
    const after = await signupLinkFor(SELF, person); // a stranger's, say, while they fill in the form
    expect((await submitSignup(SELF, { email: person, ticket }, { slug: uni() })).status).toBe(200);
    for (const link of [before, own, after]) expect(await errorOf(await tradeLink(SELF, link))).toEqual([400, 'invalid_token']);
    expect([await report(before), await report(own), await report(after)]).toEqual([STOPPED, USED, STOPPED]);
  });

  it('an account founded through a session used no signup link', async () => {
    const person = addr();
    const u = uni();
    const { refreshToken } = await foundUniverse(SELF, u, person);
    const link = await signupLinkFor(SELF, person);
    const traded = await postAs(SELF, 'signup-ticket/from-session', [refreshCookie(u, refreshToken)], { scope: u });
    const ticket = cookieValue(traded, SIGNUP_TICKET_COOKIE)!;
    expect((await submitSignup(SELF, { email: person, ticket }, { slug: uni() })).status).toBe(200);
    expect(await report(link)).toEqual(STOPPED);
  });

  it('a signup link reported before its email founded an account still says the same when pressed again', async () => {
    const person = addr();
    const unwanted = await signupLinkFor(SELF, person);
    expect(await report(unwanted)).toEqual(STOPPED);
    // They then sign up themselves, from the same page's own link to the form.
    expect((await submitSignup(SELF, await ticketFor(SELF, person), { slug: uni() })).status).toBe(200);
    expect(await report(unwanted), 'nobody used it').toEqual(STOPPED);
  });

  it('a signup link was used even when it had expired by the time the form was sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const person = addr();
      const start = Date.now();
      const link = await signupLinkFor(SELF, person);
      const ticket = cookieValue(await tradeLink(SELF, link), SIGNUP_TICKET_COOKIE)!;
      vi.setSystemTime(new Date(start + 40 * 60_000)); // the link lasts thirty minutes, and its ticket an hour
      expect((await submitSignup(SELF, { email: person, ticket }, { slug: uni() })).status).toBe(200);
      expect(await report(link)).toEqual(USED);
      expect(reportsOf(person)).toMatchObject([{ state: 'used' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a request with no token, and says an unknown one is too old', async () => {
    for (const token of [undefined, '', 7]) {
      expect(await errorOf(await postAs(SELF, 'report', [], { token })), String(token)).toEqual([400, 'invalid_request']);
    }
    expect(await report('https://platform.example/auth/report?token=nobody-was-mailed-this')).toEqual(UNKNOWN);
  });
});

describe('a link can be reported for a week, though it works for half an hour', () => {
  const rowsOf = (email: string) => registrySql('SELECT purpose FROM MagicLinks WHERE email = ? ORDER BY purpose', email);
  /** The Registry's hourly alarm. */
  const sweep = () => runInDurableObject(registryStub(), (registry: any) => registry.alarm());

  it('works at six days and not at eight, and the hourly sweep keeps a link until then, but no invitation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const u = uni();
      const owner = await foundUniverse(SELF, u, addr());
      const [early, late] = [addr(), addr()];
      const links = { early: await signupLinkFor(SELF, early), late: await signInLinkFor(SELF, late) };
      await issueInvitesAs(owner.access_token, u, [{ email: late }]);
      const start = Date.now();

      vi.setSystemTime(new Date(start + 6 * 24 * HOUR));
      await sweep();
      // Expired long ago: no ticket and no session, and the report still stops it.
      expect(await errorOf(await tradeLink(SELF, links.early))).toEqual([400, 'invalid_token']);
      expect(await errorOf(await consumeLink(SELF, links.late))).toEqual([400, 'invalid_token']);
      expect(await report(links.early)).toEqual(STOPPED);
      const [line] = reportsOf(early);
      expect(line).toMatchObject({ state: 'expired' });
      expect(Math.abs(Date.parse(line!.askedAt) - start), 'askedAt is when the link was asked for').toBeLessThan(60_000);

      // The report compares the time itself, since a sweep can be late: the row is still here.
      vi.setSystemTime(new Date(start + 8 * 24 * HOUR));
      expect(await rowsOf(late)).toEqual([{ purpose: 'invite' }, { purpose: 'login' }]);
      expect(await report(links.late)).toEqual(UNKNOWN);
      expect(reportsOf(late)).toEqual([]);
      await sweep();
      expect(await rowsOf(late)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
