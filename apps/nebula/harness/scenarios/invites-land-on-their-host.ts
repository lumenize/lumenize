/**
 * **An invite lands on the invited scope's host — and a person stopped by a 401 there is offered
 * the consent they still owe, rather than a login that would bring them back to the same 401.**
 *
 * Every invite here is sent from the inviter's page on vite's port, the way a person sends one from
 * Studio, so the page's host node stamps its origin and every link the invite composes names the
 * page a person would be on.
 *
 * The cast: **O** owns the account. **M** is a member already, invited again. **P** was invited and
 * signed in through a plain link without accepting. **R** opens an invite whose query someone has
 * extended with a `return_to` of their own. **Q** was invited as an admin of the whole account, and
 * follows a link to one of its apps without accepting. **S** is a plain member of
 * the account and **N** is new to Lumenize, and each follows a link to its app that nobody invited them to.
 *
 * Limbs, each isolated (`live.md` — per limb):
 *
 *  1. **A re-invite lands on its scope's host.** M's second letter carries no token and links to
 *     the galaxy's own host; followed as sent in M's browser, it lands there and Studio connects.
 *     *Reds if the letter links to a path the host model deleted.*
 *  2. **A 401 with a pending membership offers its consent.** P, holding the invite's cookie but no
 *     acceptance, visits the invite's host; its 401 sends P to the platform host, which shows that
 *     membership's consent rather than the login form, and says which email was invited. *Reds if
 *     the login is shown — P would sign in and come back to the same 401.*
 *  3. **An invite's destination is the server's, whatever the link's query says.** R's invite link
 *     with `return_to` naming another app's host still lands on the invite's host after Accept.
 *     *Reds if the consume takes `return_to` from the link.*
 *  4. **A 401 on an app offers the consent waiting on its account.** Q opens the app's address, signs
 *     in from the page that sends them to, and is shown the account's invitation there. Accepting it
 *     lands Q in the app's Studio. *Reds if the login page asks only about the app's own scope: it
 *     shows its form again, and Q goes round for as long as they keep signing in.*
 *  5. **Someone signed in whom nobody invited is told so.** S opens the app's address and the login page
 *     says that S's email has no access to it, with no form that would send them round. Once O invites
 *     S, the same address offers the form again, and the invitation's link opens the app. *Reds if the
 *     server answers S's session as it answers nobody's, or never looks for an invitation S's browser
 *     holds no cookie for.*
 *  6. **Someone new to Lumenize is told so too.** N signs in from the app's address and has nothing to
 *     sign in to, so they arrive at the signup form, which says first that they have no access to the
 *     app. *Reds if the consume drops the page they came for.*
 *
 * `needsContainer = false` — auth, the facade and Studio's shell only.
 */
import assert from 'node:assert/strict';
import { waitForEmail, extractMagicLink, uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { inviteViaMesh, readDevVar } from '../lib/harness';
import { launchChromium, bootStudioVite, shows } from '../lib/browser';
import { provisionAndLogin, refreshAccessToken, requestMagicLink } from '../../test/lib/email-login';
import { sharedApp } from '../lib/shared-app';
import { testSlug } from '../lib/test-scopes';

export const needsContainer = false;

const COMPOSER = 'Describe a change…';

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  // The run's shared app; `other` names an app this scenario never creates, for a tampered return.
  const app = await sharedApp(stack, testToken);
  const universe = app.universe;
  const galaxy = app.galaxy;
  const other = `${universe}.${testSlug('web')}`;

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const origin = vite.viteBaseUrl;
  try {
    const owner = await provisionAndLogin({ baseUrl: origin, scope: galaxy, email: app.ownerEmail, testToken });
    const atGalaxy = await refreshAccessToken(origin, owner.session, galaxy);

    /** O's invite, sent from the galaxy's page on vite's port, and the letter's one link. */
    const invite = async (email: string, from: { accessToken: string; sub: string } = atGalaxy, to = galaxy, scopeAdmin = false): Promise<string> => {
      const waiter = waitForEmail({ testToken, to: email, timeout: 120_000 });
      try {
        const summary = await inviteViaMesh(stack, from, to, [{ email, scopeAdmin }], 'Olive',
          { scopeUrl: vite.scopeUrl, platformOrigin: origin });
        assert.deepEqual(summary.errors, [], `the invite failed: ${JSON.stringify(summary.errors)}`);
        const href = /href="([^"]+)"/.exec((await waiter.emailPromise).html ?? '')?.[1];
        assert.ok(href, 'the invite letter carried no link');
        return href.replace(/&amp;/g, '&');
      } finally {
        waiter.cleanup();
      }
    };
    /** The link in the letter `email` gets for doing `ask`. */
    const emailedLink = async (email: string, ask: () => Promise<unknown>): Promise<string> => {
      const waiter = waitForEmail({ testToken, to: email, timeout: 120_000 });
      try {
        await ask();
        return extractMagicLink(await waiter.emailPromise);
      } finally {
        waiter.cleanup();
      }
    };
    /** Accept on a link's page, as a person does. */
    const acceptOn = async (page: import('playwright').Page) => {
      await page.getByTestId('consent-checkbox').check();
      await page.getByTestId('consent-nickname').fill('Guest');
      await page.getByTestId('consent-accept').click();
    };

    // ── LIMB 1: a re-invite lands on its scope's host ──────────────────────────────────────────
    const m = uniqueTestEmail();
    const mPage = await (await browser.newContext()).newPage();
    await mPage.goto(await invite(m), { waitUntil: 'domcontentloaded' });
    await acceptOn(mPage);
    await mPage.waitForURL((u) => u.origin === vite.scopeUrl(galaxy), { timeout: 30_000 });
    const again = await invite(m);
    assert.equal(again, `${vite.scopeUrl(galaxy)}/`, "a re-invite's letter must link to the invited scope's own host");
    await mPage.goto(again, { waitUntil: 'domcontentloaded' });
    await mPage.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 30_000 });
    assert.equal(new URL(mPage.url()).origin, vite.scopeUrl(galaxy), 'following the re-invite must land on its host');
    await mPage.context().close();
    console.error("  ✓ limb 1 — the re-invite linked to the galaxy's host, and M landed in its Studio");

    // ── LIMB 2: a 401 with a pending membership offers its consent ─────────────────────────────
    const p = uniqueTestEmail();
    await invite(p); // never opened
    const plain = await emailedLink(p, () => requestMagicLink({ baseUrl: origin, email: p }));
    const pPage = await (await browser.newContext()).newPage();
    await pPage.goto(plain, { waitUntil: 'domcontentloaded' });
    await pPage.getByTestId('link-continue').click();
    await pPage.waitForURL((u) => u.origin === origin && u.pathname === '/', { timeout: 30_000 });
    await pPage.goto(`${vite.scopeUrl(galaxy)}/`, { waitUntil: 'domcontentloaded' });
    await pPage.waitForURL((u) => u.origin === origin && u.pathname === '/auth/login', { timeout: 30_000 });
    await pPage.getByTestId('consent-checkbox').waitFor({ state: 'visible', timeout: 30_000 });
    assert.equal(await pPage.getByPlaceholder('you@example.com').count(), 0,
      'a 401 with a pending membership must offer its consent, never the login form');
    await shows(pPage, 'consent-invitation', `Olive (supplied by the sender) invited ${p} to collaborate in ${galaxy}.`);
    assert.deepEqual(await pPage.getByRole('heading').allInnerTexts(), ['You were invited'], 'the login page must show nothing but the invitation');
    await pPage.context().close();
    console.error("  ✓ limb 2 — P's 401 on the invite's host was answered with the membership's consent");

    // ── LIMB 3: an invite's destination is the server's ────────────────────────────────────────
    const r = uniqueTestEmail();
    const link = new URL(await invite(r));
    link.searchParams.set('return_to', `${vite.scopeUrl(other)}/`);
    const rPage = await (await browser.newContext()).newPage();
    await rPage.goto(link.href, { waitUntil: 'domcontentloaded' });
    await acceptOn(rPage);
    await rPage.waitForURL((u) => u.origin === vite.scopeUrl(galaxy), { timeout: 30_000 });
    await rPage.context().close();
    console.error("  ✓ limb 3 — the link's own return_to was ignored; Accept landed on the invite's host");

    // ── LIMB 4: a 401 on an app offers the consent waiting on its account ──────────────────────
    const q = uniqueTestEmail();
    const atAccount = await provisionAndLogin({ baseUrl: origin, scope: universe, email: app.ownerEmail, testToken });
    await invite(q, atAccount, universe, true); // never opened
    const qPage = await (await browser.newContext()).newPage();
    const atLogin = () => qPage.waitForURL((u) => u.origin === origin && u.pathname === '/auth/login', { timeout: 30_000 });
    await qPage.goto(`${vite.scopeUrl(galaxy)}/`, { waitUntil: 'domcontentloaded' });
    await atLogin();
    await qPage.goto(await emailedLink(q, async () => {
      await qPage.getByPlaceholder('you@example.com').fill(q); // signed in nowhere yet, so the form is right
      await qPage.getByRole('button', { name: 'Email me a link' }).click();
    }), { waitUntil: 'domcontentloaded' });
    await qPage.getByTestId('link-continue').click();
    await atLogin();
    await shows(qPage, 'consent-invitation', `Olive (supplied by the sender) invited ${q} to collaborate in ${universe}.`);
    assert.equal(await qPage.getByPlaceholder('you@example.com').count(), 0, 'Q signed in already, so the login form would send them round again');
    await acceptOn(qPage);
    await qPage.waitForURL((u) => u.origin === vite.scopeUrl(galaxy), { timeout: 30_000 });
    await qPage.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 30_000 });
    await qPage.context().close();
    console.error("  ✓ limb 4 — the app's 401 led Q to the account's invitation, and accepting it to the app's Studio");

    // ── LIMB 5: someone signed in whom nobody invited is told so ───────────────────────────────
    const appHost = new URL(vite.scopeUrl(galaxy)).host;
    const noAccess = (email: string) => `You don't have access to ${appHost} as ${email}. Ask whoever sent you the link to invite you.`;
    const s = uniqueTestEmail();
    const sPage = await (await browser.newContext()).newPage();
    /** Open O's app, and arrive at the login page it sends a person without access to. */
    const openApp = async (page: import('playwright').Page) => {
      await page.goto(`${vite.scopeUrl(galaxy)}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForURL((u) => u.origin === origin && u.pathname === '/auth/login', { timeout: 30_000 });
    };
    // A plain member of the account opens none of its apps. An account of S's own would do as well, and
    // founding one orders a certificate on a deployed target.
    await invite(s, atAccount, universe);
    await sPage.goto(await emailedLink(s, () => requestMagicLink({ baseUrl: origin, email: s })), { waitUntil: 'domcontentloaded' });
    await sPage.getByTestId('link-continue').click();
    await sPage.waitForURL((u) => u.pathname !== '/auth/magic-link', { timeout: 30_000 });
    await openApp(sPage);
    await shows(sPage, 'no-access', noAccess(s));
    assert.equal(await sPage.getByPlaceholder('you@example.com').count(), 0, 'the form would send S round again');
    const opensIt = await invite(s);
    await openApp(sPage); // the invitation's cookie comes with a fresh login, so the form is right now
    await sPage.getByPlaceholder('you@example.com').waitFor({ state: 'visible', timeout: 30_000 });
    assert.equal(await sPage.getByTestId('no-access').count(), 0, 'an invited person must never be told they have no access');
    await sPage.goto(opensIt, { waitUntil: 'domcontentloaded' });
    await acceptOn(sPage);
    await sPage.waitForURL((u) => u.origin === vite.scopeUrl(galaxy), { timeout: 30_000 });
    await sPage.context().close();
    console.error('  ✓ limb 5 — S was told they had no access, and got in once O invited them');

    // ── LIMB 6: someone new to Lumenize is told so too ─────────────────────────────────────────
    const n = uniqueTestEmail();
    const nPage = await (await browser.newContext()).newPage();
    await openApp(nPage);
    await nPage.goto(await emailedLink(n, async () => {
      await nPage.getByPlaceholder('you@example.com').fill(n);
      await nPage.getByRole('button', { name: 'Email me a link' }).click();
    }), { waitUntil: 'domcontentloaded' });
    await nPage.getByTestId('link-continue').click();
    await nPage.waitForURL((u) => u.origin === origin && u.pathname === '/auth/signup', { timeout: 30_000 });
    await shows(nPage, 'no-access', noAccess(n));
    await nPage.getByTestId('signup-submit').waitFor({ state: 'visible', timeout: 30_000 });
    await nPage.context().close();
    console.error('  ✓ limb 6 — N was told they had no access to the app, above the form for an account of their own');
  } finally {
    await vite.close();
    await browser.close();
  }
}
