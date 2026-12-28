/**
 * The form that founds an account: one `POST` founds the account and its first app, accepts the
 * founder's membership, signs them in, clears the new scopes, orders the certificate, writes the
 * nickname and leaves both names with the scopes they name.
 *
 * Grounding: rung 2 (test-mode issuance) through the real Worker → Registry → KV paths. The hooks are
 * recorded, since this package names no Galaxy.
 *
 * Why these run here rather than in `/live`: each needs a Worker that dies between two steps, a second
 * request timed inside the first one's clearing, an acceptance that fails inside its transaction, an
 * owner of twenty apps, or a read of the Registry's rows. A running system shows none of them.
 * `signup-to-first-app` drives the same form from a real browser.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SELF, env } from 'cloudflare:test';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { routeAuthRequest } from '../../src/auth/router';
import { GALAXY_CAP_MESSAGE, MAX_GALAXIES_PER_OWNER } from '../../src/auth/types';
import type { ScopeLifecycleHooks } from '../../src/auth/types';
import { recordingHooks, recordedNames, recordedOrders, recordedTeardowns } from './test-worker-and-dos';
import {
  claimStar, clickLink, createGalaxy, foundUniverse, inviteAndLogin, issueInvitesAs, membershipsOf, platformLogin, proveNewAddress, refresh, refreshCookie, refreshCookiesSet, registrySql, registryStub,
  signInLinkFor, lookupLink, signupLinkFor, signupRequest, submitSignup, ticketFor, tradeLink, verifiedClaims,
} from './test-helpers';

const uni = () => `u${crypto.randomUUID().slice(0, 8)}`;
const addr = () => `founding-${crypto.randomUUID().slice(0, 8)}@example.com`;

/** Every scope written at or beneath `account`. */
const scopesOf = async (account: string): Promise<string[]> =>
  (await registrySql('SELECT universeGalaxyStarId AS s FROM Scopes ORDER BY s')).map((r) => r.s)
    .filter((s) => s === account || s.startsWith(`${account}.`));

/** Does this answer sign the person in at `scope`? */
async function signedInAt(resp: Response, scope: string): Promise<boolean> {
  const token = refreshCookiesSet(resp).get(scope);
  return token !== undefined && (await refresh(SELF, scope, refreshCookie(scope, token))).status === 200;
}

beforeEach(() => { recordedTeardowns.length = 0; recordedOrders.length = 0; recordedNames.length = 0; });

describe('one form founds the account and finishes what founding owes', () => {
  it('clears the new scopes, orders the certificate, and leaves each name for the founder, in that order', async () => {
    const order: string[] = [];
    const u = uni();
    const proved = await proveNewAddress(SELF, addr());
    const resp = await routeAuthRequest(signupRequest(proved, { slug: u, appSlug: 'crm' }), env, { hooks: {
      teardown: async (...args) => { order.push('clear'); await recordingHooks.teardown(...args); },
      orderCertificate: async (...args) => { order.push('certificate'); await recordingHooks.orderCertificate(...args); },
      holdName: async (...args) => { order.push('name'); await recordingHooks.holdName(...args); },
    } });
    expect(await resp!.json()).toEqual({ account: u, app: 'crm' });
    expect(order).toEqual(['clear', 'certificate', 'name', 'name']);

    const [{ sub }] = await registrySql('SELECT sub FROM Memberships WHERE universeGalaxyStarId = ?', u);
    expect(recordedTeardowns.map((t) => [t.cause, t.targets.map((x) => x.instanceName).sort()]))
      .toEqual([['creation', [u, `${u}.crm`, `${u}.crm.dev`]]]);
    expect(recordedOrders.map((o) => o.galaxy)).toEqual([`${u}.crm`]);
    expect(recordedNames.map(({ scope, held }) => ({ scope, held }))).toEqual([
      { scope: { instanceName: u, tier: 'universe' }, held: { name: 'Northwind Traders', sub } },
      { scope: { instanceName: `${u}.crm`, tier: 'galaxy' }, held: { name: 'Orders', sub } },
    ]);
  });

  it('the email reads as proved once the account is made, and not before', async () => {
    const proved = await proveNewAddress(SELF, addr());
    const verified = () => registrySql('SELECT emailVerified FROM Emails WHERE email = ?', proved.email);
    expect(await verified()).toEqual([]);
    await submitSignup(SELF, proved, { slug: uni() });
    expect(await verified()).toEqual([{ emailVerified: 1 }]);
  });

  it('the acceptance\'s record names the email, the membership and the credential, and no claims', async () => {
    const entries: any[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      const u = uni();
      const proved = await proveNewAddress(SELF, addr());
      await submitSignup(SELF, proved, { slug: u });
      const [{ sub }] = await registrySql('SELECT sub FROM Memberships WHERE universeGalaxyStarId = ?', u);
      const records = entries.filter((e) => e.namespace === 'nebula-auth.Registry.identity.membershipAccepted');
      expect(records).toHaveLength(1);
      expect(records[0].data).toMatchObject({
        email: proved.email, subjectSub: sub, credential: 'signup-ticket', accepted: [sub],
        teardown: [u, `${u}.first`, `${u}.first.dev`],
      });
      // Nobody presented a token, so the record must not look as if someone had.
      expect(records[0].data).not.toHaveProperty('recordedClaims');
    } finally {
      clearDebugSink();
    }
  });

  it('an acceptance that fails takes the account with it, and the same form then founds it', async () => {
    const u = uni();
    const proved = await proveNewAddress(SELF, addr());
    await registrySql(`CREATE TRIGGER failAcceptance BEFORE UPDATE OF acceptedAt ON Memberships
               BEGIN SELECT RAISE(ABORT, 'the acceptance failed'); END`);
    try {
      expect((await submitSignup(SELF, proved, { slug: u })).status).toBe(500);
    } finally {
      await registrySql('DROP TRIGGER failAcceptance');
    }
    expect(await scopesOf(u)).toEqual([]);
    expect(await membershipsOf(registryStub(), proved.email)).toHaveLength(0);
    expect(recordedTeardowns).toEqual([]);

    expect((await submitSignup(SELF, proved, { slug: u })).status).toBe(200);
    expect(await scopesOf(u)).toEqual([u, `${u}.first`, `${u}.first.dev`]);
  });
});

describe('the same form sent again finishes the first one', () => {
  it('gives the same account, a session each time and one clearing, and keeps the first app', async () => {
    const u = uni();
    const proved = await proveNewAddress(SELF, addr());
    const first = await submitSignup(SELF, proved, { slug: u, appSlug: 'crm' });
    // An app address edited between the presses names nothing: the account already has its first app.
    const second = await submitSignup(SELF, proved, { slug: u, appSlug: 'orders' });
    for (const resp of [first, second]) {
      expect(await signedInAt(resp, u)).toBe(true);
      expect(await resp.json()).toEqual({ account: u, app: 'crm' });
    }
    expect(await scopesOf(u)).toEqual([u, `${u}.crm`, `${u}.crm.dev`]);
    expect(await membershipsOf(registryStub(), proved.email)).toHaveLength(1);
    expect(recordedTeardowns).toHaveLength(1);
    expect(recordedOrders.map((o) => o.galaxy)).toEqual([`${u}.crm`, `${u}.crm`]);
    expect(recordedNames.map((n) => n.scope.instanceName)).toEqual([u, `${u}.crm`, u, `${u}.crm`]);
  });

  it('naming another account is refused, naming the one it has', async () => {
    const u = uni();
    const proved = await proveNewAddress(SELF, addr());
    await submitSignup(SELF, proved, { slug: u });
    const other = uni();
    const resp = await submitSignup(SELF, proved, { slug: other });
    expect(resp.status).toBe(409);
    expect(await resp.json()).toEqual({
      error: 'already_founded', field: 'slug', account: u, error_description: `You already have ${u}.lumenize.localhost.`,
    });
    expect(await scopesOf(other)).toEqual([]);
    expect(await membershipsOf(registryStub(), proved.email)).toHaveLength(1);
  });

  it('is refused as expired once its account, or its app, is deleted', async () => {
    for (const gone of ['account', 'app']) {
      const u = uni();
      const proved = await proveNewAddress(SELF, addr());
      const token = refreshCookiesSet(await submitSignup(SELF, proved, { slug: u })).get(u)!;
      const { access_token } = await (await refresh(SELF, u, refreshCookie(u, token))).json() as { access_token: string };
      await registryStub().executeScopeDeletion(gone === 'account' ? u : `${u}.first`, await verifiedClaims(access_token));
      const left = await scopesOf(u);
      const resp = await submitSignup(SELF, proved, { slug: u });
      expect(resp.status, gone).toBe(403);
      expect(await resp.json(), gone).toMatchObject({ error: 'invalid_ticket' });
      expect(await scopesOf(u), gone).toEqual(left);
    }
  });

  // A Worker that dies between two steps, played by the step after it throwing.
  const dies = async (): Promise<never> => { throw new Error('the Worker died here'); };
  const DEATHS: Array<[after: string, hooks: Partial<ScopeLifecycleHooks>, deadEnv?: boolean, clearings?: number, named?: number]> = [
    ['founding the account', {}, true, 0],
    ['signing the person in', { teardown: dies }, false, 0],
    ['clearing the scopes', { orderCertificate: dies }],
    ['ordering the certificate', { holdName: dies }],
    ['holding the names', { holdName: async (...held) => { await recordingHooks.holdName(...held); await dies(); } }, false, 1, 2],
  ];
  it.each(DEATHS)('after a Worker that died after %s, with no second clearing', async (_after, hooks, deadEnv, clearings = 1, named = 0) => {
    const u = uni();
    const proved = await proveNewAddress(SELF, addr());
    const kv = new Proxy((env as any).REFRESH_TOKEN_KV, {
      get: (t, prop) => (prop === 'put' ? dies : typeof t[prop] === 'function' ? t[prop].bind(t) : t[prop]),
    });
    const died = await routeAuthRequest(
      signupRequest(proved, { slug: u }), deadEnv ? { ...(env as any), REFRESH_TOKEN_KV: kv } : env,
      { hooks: { ...recordingHooks, ...hooks } },
    );
    expect(died!.status).toBe(500);
    expect(recordedNames).toHaveLength(named);

    const resp = await submitSignup(SELF, proved, { slug: u });
    expect(await signedInAt(resp, u)).toBe(true);
    expect(recordedTeardowns).toHaveLength(clearings);
    expect(recordedOrders.map((o) => o.galaxy)).toContain(`${u}.first`);
    expect(recordedNames.slice(named).map((n) => n.scope.instanceName)).toEqual([u, `${u}.first`]);
  });

  it('while the first is still clearing, leaves the names and the certificate to the first', async () => {
    const u = uni();
    const proved = await proveNewAddress(SELF, addr());
    // What the scopes' nodes hold: a clearing empties them, as the real one does.
    let held: string[] = [];
    let clearing!: () => void;
    const inClearing = new Promise<void>((resolve) => { clearing = resolve; });
    let letGo!: () => void;
    const released = new Promise<void>((resolve) => { letGo = resolve; });
    const hooks: ScopeLifecycleHooks = {
      teardown: async () => { clearing(); await released; held = []; },
      orderCertificate: async (galaxy) => { held.push(`certificate ${galaxy}`); },
      holdName: async (scope) => { held.push(`name ${scope.instanceName}`); },
    };
    const first = routeAuthRequest(signupRequest(proved, { slug: u }), env, { hooks });
    await inClearing;
    const second = await routeAuthRequest(signupRequest(proved, { slug: u }), env, { hooks });
    expect(second!.status).toBe(200);
    expect(held).toHaveLength(3); // the second ran to its end, and the clearing is about to undo it
    letGo();
    expect((await first)!.status).toBe(200);
    expect(held).toEqual([`certificate ${u}.first`, `name ${u}`, `name ${u}.first`]);
  });
});

describe('founding ends what else could found with the same email', () => {
  it('its other ticket is refused as expired, and a later one is told the account exists', async () => {
    const u = uni();
    const person = addr();
    const used = await proveNewAddress(SELF, person);
    const unused = await proveNewAddress(SELF, person);
    const stranger = await proveNewAddress(SELF, addr());
    await submitSignup(SELF, used, { slug: u });

    const ended = await submitSignup(SELF, unused, { slug: u });
    expect(ended.status).toBe(403);
    expect(await ended.json()).toMatchObject({ error: 'invalid_ticket' });
    expect(ended.headers.get('Set-Cookie')).toBeNull();

    const later = await submitSignup(SELF, await ticketFor(SELF, person), { slug: u });
    expect(later.status).toBe(409);
    expect(await later.json()).toEqual({ error: 'already_yours', field: 'slug', account: u, error_description: 'You already have this account.' });
    // It signs nobody in: a ticket that founded nothing proves a mailbox and opens no account.
    expect(later.headers.get('Set-Cookie')).toBeNull();

    expect((await submitSignup(SELF, stranger, { slug: uni() })).status).toBe(200); // another email's stands
  });

  it('its unused signup links are spent, and its other links and other people\'s are not', async () => {
    const person = addr();
    const proved = await proveNewAddress(SELF, person);
    const signupLink = await signupLinkFor(SELF, person);
    const loginLink = await signInLinkFor(SELF, person);
    const strangers = await signupLinkFor(SELF, addr());
    await submitSignup(SELF, proved, { slug: uni() });
    expect((await tradeLink(SELF, signupLink)).status).toBe(400);
    expect((await lookupLink(SELF, loginLink)).status).toBe(200);
    expect((await tradeLink(SELF, strangers)).status).toBe(200);
  });
});

describe('a refused form founds nothing', () => {
  it('an address someone else holds, an invited member and an invited admin of that account included', async () => {
    const taken = uni();
    const owner = await foundUniverse(SELF, taken, addr());
    const invited = addr();
    await inviteAndLogin(SELF, taken, owner.access_token, invited);
    const invitedAdmin = addr();
    const invite = await issueInvitesAs(owner.access_token, taken, [{ email: invitedAdmin, scopeAdmin: true }]);
    await clickLink(SELF, invite.results[0].inviteUrl!);
    const before = await scopesOf(taken);
    for (const email of [addr(), invited, invitedAdmin]) {
      const resp = await submitSignup(SELF, await ticketFor(SELF, email), { slug: taken });
      expect(resp.status).toBe(409);
      expect(await resp.json()).toEqual({
        error: 'slug_taken', field: 'slug', error_description: 'Someone else already has that address. Choose another.',
      });
      expect(resp.headers.get('Set-Cookie')).toBeNull();
    }
    expect(await scopesOf(taken)).toEqual(before);
  });

  it('any of the three names blank, saying which', async () => {
    const proved = await proveNewAddress(SELF, addr());
    const words = { nickname: 'Type a nickname.', accountName: 'Type a name for your account.', appName: 'Type a name for your app.' };
    for (const [field, error_description] of Object.entries(words)) {
      for (const blank of [undefined, '', '   ']) {
        const u = uni();
        const resp = await submitSignup(SELF, proved, { slug: u, [field]: blank });
        expect(resp.status, field).toBe(400);
        expect(await resp.json(), field).toEqual({ error: 'missing_name', field, error_description });
        expect(await scopesOf(u), field).toEqual([]);
      }
    }
    expect(await membershipsOf(registryStub(), proved.email)).toHaveLength(0);
  });

  it('a second account when its founder owns as many apps as one person may, and not one short of that', async () => {
    const person = addr();
    const u = uni();
    const claims = await verifiedClaims((await foundUniverse(SELF, u, person)).access_token); // one app
    for (let i = 1; i < MAX_GALAXIES_PER_OWNER; i++) await registryStub().createGalaxy(`${u}.g${i}`, claims);
    const proved = await ticketFor(SELF, person);
    const second = uni();

    const resp = await submitSignup(SELF, proved, { slug: second });
    expect(resp.status).toBe(403);
    expect(await resp.json()).toEqual({ error: 'galaxy_cap', error_description: GALAXY_CAP_MESSAGE });
    expect(await scopesOf(second)).toEqual([]);

    await registryStub().executeScopeDeletion(`${u}.g1`, claims);
    expect((await submitSignup(SELF, proved, { slug: second })).status).toBe(200);
  });
});

describe('an account stays one, whoever administers it', () => {
  // In-lane, since no page demotes anyone. Mutation: have `createGalaxy`, `claimStar` or `issueInvites`
  // ask for an accepted admin membership at the account → the platform admin is refused.
  it('with its only admin demoted, still takes an app, a tenant and an invitation', async () => {
    const u = uni();
    const founder = await foundUniverse(SELF, u, addr());
    const superuser = (await platformLogin(SELF, undefined, u)).access_token;
    await registryStub().setIdentityAdmin(founder.parsed.sub, false, await verifiedClaims(superuser));
    expect(await registrySql(
      'SELECT sub FROM Memberships WHERE universeGalaxyStarId = ? AND scopeAdmin = 1', u)).toEqual([]);

    await createGalaxy(`${u}.second`, superuser);
    expect((await claimStar(SELF, `${u}.second.tenant`, addr())).status).toBe(200);
    const { results, errors } = await issueInvitesAs(superuser, u, [{ email: addr(), scopeAdmin: true }]);
    expect(errors).toEqual([]);
    expect(results).toHaveLength(1);
  });
});
