/**
 * A link signs in once: its page's `POST` spends it once the sessions are recorded, whatever the
 * acceptance then answers, and a spent link is refused by the consume itself.
 *
 * The page hides Continue for a spent link, but a token from browser history or a forwarded mail can
 * be posted without the page, so each limb here posts straight to `/auth/magic-link`. The `/live`
 * scenarios replay the same links through rendered pages in fresh browser contexts.
 *
 * In-lane for what no running system can reach — `recordSessions` failing, and a report or a second
 * press landing between the consume's two Registry calls — and for the replays beside them, which share
 * the fixture.
 */
import { describe, it, expect } from 'vitest';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { routeAuthRequest } from '../../src/auth/router';
import { REGISTRY_INSTANCE_NAME, SIGNUP_TICKET_COOKIE } from '../../src/auth/types';
import { recordingHooks } from './test-worker-and-dos';
import {
  consumeLink, consumeRequest, cookieValue, foundUniverse, lookupLink, postAs, refreshCookiesSet,
  registrySql, signInLinkFor,
} from './test-helpers';

const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `spend-${crypto.randomUUID().slice(0, 8)}@example.com`;
const registry = (): any => (env as any).AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME);
const USED = { error: 'link_used', error_description: 'This link was already used. Sign in again for a new one.' };

/**
 * Consume `link` through the real route, with `before` run ahead of each Registry call by its name. No
 * running system can time anything between those calls. Every other method is forwarded as a call: a
 * stub's method is an RPC proxy, so `.bind` on it would itself be sent as a method named `bind`.
 */
async function consumeWith(link: string, before: (method: string) => Promise<void>): Promise<Response> {
  const real = (env as any).AUTH_REGISTRY;
  const hooked = {
    getByName: (name: string) => {
      const stub = real.getByName(name);
      return new Proxy({}, {
        get: (_t, prop: string) => async (...args: unknown[]) => { await before(prop); return stub[prop](...args); },
      });
    },
  };
  return (await routeAuthRequest(consumeRequest(link),
    { ...(env as any), AUTH_REGISTRY: hooked } as Env, { hooks: recordingHooks }))!;
}

describe('a link signs in once', () => {
  it('a login link\'s replay is refused with the used-link message, sets no cookie, and its lookup says spent', async () => {
    const email = addr();
    await foundUniverse(SELF, uni(), email);
    const link = await signInLinkFor(SELF, email);
    expect((await (await lookupLink(SELF, link)).json() as { spent: boolean }).spent).toBe(false);

    expect((await consumeLink(SELF, link)).status).toBe(200);
    const replay = await consumeLink(SELF, link);
    expect(replay.status).toBe(409);
    expect(await replay.json()).toEqual(USED);
    expect(replay.headers.getSetCookie()).toEqual([]);
    expect((await (await lookupLink(SELF, link)).json() as { spent: boolean }).spent).toBe(true);
  });

  it('a link for an address with no memberships is spent with its ticket: the replay gets no new one', async () => {
    const link = await signInLinkFor(SELF, addr());
    const first = await consumeLink(SELF, link);
    expect(cookieValue(first, SIGNUP_TICKET_COOKIE)).toBeDefined();
    const replay = await consumeLink(SELF, link);
    expect(replay.status).toBe(409);
    expect(cookieValue(replay, SIGNUP_TICKET_COOKIE)).toBeUndefined();
  });

  it('a consume that fails before its sessions are recorded leaves the link live for a retry', async () => {
    const email = addr();
    await foundUniverse(SELF, uni(), email);
    const link = await signInLinkFor(SELF, email);

    const reached: string[] = [];
    const failed = await consumeWith(link, async (method) => {
      reached.push(method);
      if (method === 'recordSessions') throw new Error('index write failed');
    });
    // Positive control: the failing consume got as far as the write that fails, past the consume.
    expect(reached).toEqual(['consumeLink', 'recordSessions']);
    expect(failed.status).toBe(500);
    expect(failed.headers.getSetCookie()).toEqual([]);

    const retry = await consumeLink(SELF, link);
    expect(retry.status).toBe(200);
    expect(refreshCookiesSet(retry).size).toBeGreaterThan(0);
  });

  it.each([
    {
      what: 'a report', refused: [400, 'invalid_token'], thenSays: { used: false },
      lands: (link: string) => postAs(SELF, 'report', [], { token: new URL(link).searchParams.get('token') }),
    },
    { what: 'a second press', refused: [409, 'link_used'], lands: (link: string) => consumeLink(SELF, link) },
  ])('$what that lands before the sessions are recorded leaves the first press none', async ({ refused, lands, thenSays }) => {
    const email = addr();
    await foundUniverse(SELF, uni(), email);
    const link = await signInLinkFor(SELF, email);
    const sessions = async () => (await registrySql(
      'SELECT 1 FROM RefreshTokenIndex i JOIN Memberships m ON m.sub = i.sub JOIN Emails e ON e.emailId = m.emailId WHERE e.email = ?', email)).length;
    let landed: Response | undefined;
    let left = -1;
    const resp = await consumeWith(link, async (method) => {
      if (method !== 'recordSessions') return;
      landed = await lands(link);
      left = await sessions();
    });
    expect(landed!.status).toBe(200);
    if (thenSays) expect(await landed!.json()).toEqual(thenSays);
    expect([resp.status, (await resp.json() as { error: string }).error]).toEqual(refused);
    expect(resp.headers.getSetCookie()).toEqual([]);
    expect(await sessions(), 'it recorded no session of its own').toBe(left);
  });

  it('the spend is recorded on the row, so a reader can tell a used link from an unused one', async () => {
    const email = addr();
    await foundUniverse(SELF, uni(), email);
    const link = await signInLinkFor(SELF, email);
    await consumeLink(SELF, link);
    const spent = await (runInDurableObject as any)(registry(), (_i: any, c: any) =>
      [...c.storage.sql.exec("SELECT spentAt FROM MagicLinks WHERE email = ? AND purpose = 'login' AND spentAt IS NOT NULL", email)]);
    expect(spent).toHaveLength(1);
  });
});
