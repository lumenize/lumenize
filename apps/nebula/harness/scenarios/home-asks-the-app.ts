/**
 * **Nobody is sent to an empty page they did not choose. Home asks each workspace and tenant whether
 * it has something to show, and no other site may read the answer.**
 *
 * The ask is `HEAD /` on the app's own host: 200 for an app, 404 while there is none. The app here
 * has no build and is not published, so every answer is a 404. `app-chats-open` builds an app and
 * holds the other half, the person who is taken straight in.
 *
 * The cast: **Olive** owns the app. **Austen** is invited to its `.dev` workspace and holds no other
 * membership. **Tess** claims a tenant of it. **Sid** owns the run's shared account, another one.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb):
 *
 *  1. **An accepted invitation to a workspace with no build leads to Home, whose row says so.** The
 *     link's page is on Home's own host, so it goes there without waiting for that host to answer.
 *     *Reds if the link's page sends an accepted person to the workspace unasked, if the host leaves
 *     its header off, if Home stops putting the answer on the row, or if the move Home is waited for.*
 *  2. **Signing in with one such membership stays on Home too.** *Reds if `/` goes straight in unasked.*
 *  3. **A tenant's founder reads that the app isn't published yet,** after an Accept whose card named
 *     their email. *Reds if a tenant is told what a workspace is.*
 *  4. **An app that never answers holds nobody up.** Austen's `HEAD` is held and never answered. `/`
 *     shows Home within a few seconds, the row says it could not check, and pressing it still opens
 *     the workspace. *Reds without the time limit, which leaves the page on "Loading…".* Local alone,
 *     since it holds a request.
 *  5. **Another account's page cannot read the answer.** Sid's account page sends the same `HEAD`,
 *     which its own policy allows, and the browser refuses it the answer Home reads above. *Reds if
 *     the host answers `*`, or with whichever origin asked.*
 *  6. **Someone who signs in from the app's own address goes back there, build or none.** Opened again,
 *     that login page asks no consent to a membership already taken up. *Reds if a plain login asks
 *     the app too, or if the page draws the card of whatever membership it finds there.*
 *
 * `needsContainer = false`: nothing here is built, which is the subject.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { inviteViaMesh, readDevVar } from '../lib/harness';
import {
  acceptConsent, bootStudioVite, freshPage, homeRow, launchChromium, letterLink, shows, signInByLetter, signInFromHere,
} from '../lib/browser';
import { NOTHING_BUILT_TEXT } from '../../src/serve';
import { scenarioApp } from '../lib/kept-apps';
import { limbs } from '../lib/limbs';
import { sharedApp } from '../lib/shared-app';
import { testSlug } from '../lib/test-scopes';
import { waitForHost } from '../lib/wait-for-host';
import { provisionAndLogin, refreshAccessToken, requestStarClaim } from '../../test/lib/email-login';

export const needsContainer = false;
export const needsGalaxy = true;

const LOCAL = process.env.HARNESS_TARGET_URL === undefined;
const STRAIGHT_IN = "You'll go straight in once there is something to see.";
const NOT_BUILT = `Nothing is built here yet. ${STRAIGHT_IN}`;
const NOT_PUBLISHED = `This app isn't published yet. ${STRAIGHT_IN}`;
const UNCHECKED = "We couldn't check this app just now.";

/** What a page's own `HEAD` to `url` meets: the status, or `refused` where the browser keeps it. */
const askFrom = (page: Page, url: string, mode: 'cors' | 'no-cors' = 'cors') => page.evaluate(
  async ({ url, mode }) => fetch(url, { method: 'HEAD', credentials: 'omit', cache: 'no-store', mode }).then((r) => r.type === 'opaque' ? 'sent' : r.status, () => 'refused'),
  { url, mode });

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const { limb, finish } = limbs();
  const app = await scenarioApp(stack, 'asks', testToken);
  const dev = `${app.galaxy}.dev`;
  const austen = uniqueTestEmail();

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const origin = vite.viteBaseUrl;
  const devUrl = `${vite.scopeUrl(dev)}/`;
  const at = (page: Page) => { const { origin: o, pathname } = new URL(page.url()); return `${o}${pathname}`; };
  const emptyBrowser = async () => (await browser.newContext()).newPage();
  const showsNoApp = (page: Page) => page.getByRole('heading', { name: NOTHING_BUILT_TEXT }).waitFor({ state: 'visible', timeout: 10_000 });
  try {
    const { session } = await provisionAndLogin({ baseUrl: origin, scope: app.galaxy, email: app.ownerEmail, testToken });
    await waitForHost(vite.scopeUrl(app.galaxy)); // a fresh app's certificate, on a deployed target with no lease
    const olive = await refreshAccessToken(origin, session, dev);

    await limb('limb 1 — an accepted invitation to a workspace with no build led Home, whose row said so', async () => {
      const invite = await letterLink(testToken, austen, () =>
        inviteViaMesh(stack, olive, dev, [{ email: austen }], 'Olive', { scopeUrl: vite.scopeUrl, platformOrigin: origin }));
      const page = await freshPage(browser, invite);
      const read: string[] = [];
      page.on('request', (r) => { if (r.method() === 'GET' && r.resourceType() === 'fetch') read.push(r.url()); });
      await acceptConsent(page, 'Austen');
      await shows(page, 'home-row-note', NOT_BUILT);
      assert.equal(at(page), `${origin}/home`, 'the acceptance must lead Home');
      assert.equal(await homeRow(page, dev).count(), 1, 'the row must be the workspace\'s');
      assert.deepEqual(read.filter((url) => url === `${origin}/`), [], 'the link\'s page must not wait for the host it is on');
      await page.context().close();
    });

    await limb('limb 2 — signing in with that one membership stayed on Home', async () => {
      const page = await emptyBrowser();
      await signInByLetter(page, origin, { email: austen, testToken });
      await shows(page, 'home-row-note', NOT_BUILT);
      assert.equal(at(page), `${origin}/`, 'the sign-in must end at /, and stay there');
      await page.context().close();
    });

    await limb('limb 3 — a tenant\'s founder read that the app isn\'t published yet', async () => {
      const [tess, tenant] = [uniqueTestEmail(), `${app.galaxy}.${testSlug('tess')}`];
      const claim = await letterLink(testToken, tess, () => requestStarClaim({ baseUrl: origin, universeGalaxyStarId: tenant, email: tess }));
      const page = await freshPage(browser, claim);
      await shows(page, 'consent-signup', `Only accept if you initiated this signup, for ${tess} at ${tenant}.`);
      await acceptConsent(page, 'Tess');
      await shows(page, 'home-row-note', NOT_PUBLISHED);
      await page.context().close();
    });

    if (!LOCAL) console.log('  – limb 4 skipped: a deployed host answers');
    else await limb('limb 4 — an app that never answered held nobody up, and its row still opened', async () => {
      const page = await emptyBrowser();
      let held = 0;
      await page.route((url) => url.origin === new URL(devUrl).origin, (route) => {
        if (route.request().method() !== 'HEAD') return route.continue();
        held++; // never answered, as a host that hangs
      });
      await signInByLetter(page, origin, { email: austen, testToken });
      const asked = await page.waitForRequest((r) => r.method() === 'HEAD' && r.url() === devUrl, { timeout: 30_000 });
      const since = Date.now();
      await shows(page, 'home-row-note', UNCHECKED);
      const waited = Date.now() - since;
      assert.ok(waited < 8_000, `Home must give the app a few seconds and no more, and waited ${waited} ms`);
      assert.equal(held, 1, `the page must have asked once and been held, at ${asked.url()}`);
      await homeRow(page, dev).getByRole('button').click();
      await page.waitForURL(devUrl, { timeout: 30_000 });
      await showsNoApp(page);
      await page.context().close();
    });

    await limb('limb 5 — another account\'s page asked, and the browser refused it the answer', async () => {
      const other = await sharedApp(stack, testToken);
      const page = await emptyBrowser();
      await signInByLetter(page, origin, { email: other.ownerEmail, testToken });
      await page.waitForURL((u) => u.pathname !== '/auth/magic-link', { timeout: 60_000 });
      await page.goto(`${vite.scopeUrl(other.universe)}/`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('universe-name').waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(await askFrom(page, devUrl, 'no-cors'), 'sent', 'the page\'s own policy must let the request go, or the refusal below shows nothing');
      assert.equal(await askFrom(page, devUrl), 'refused', 'another account\'s page must not read the answer');
      await page.context().close();
    });

    await limb('limb 6 — signing in from the app\'s own address went back there', async () => {
      const login = `${origin}/auth/login?${new URLSearchParams({ return_to: devUrl })}`;
      const page = await freshPage(browser, login);
      await signInFromHere(page, { email: austen, testToken });
      await page.waitForURL(devUrl, { timeout: 30_000 });
      await showsNoApp(page);
      const read = page.waitForResponse((r) => new URL(r.url()).pathname === '/auth/pending-membership', { timeout: 30_000 });
      await page.goto(login, { waitUntil: 'domcontentloaded' });
      assert.equal((await (await read).json() as { accepted: boolean }).accepted, true, 'the page must have read a membership already accepted');
      await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
      assert.deepEqual([await page.getByTestId('login-screen').count(), await page.getByTestId('consent').count()], [1, 0], 'the page must ask for an email and no consent');
      await page.context().close();
    });
  } finally {
    await browser.close();
    await vite.close();
  }
  finish();
}
