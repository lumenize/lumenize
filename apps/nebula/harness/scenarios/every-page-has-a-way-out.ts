/**
 * **No page strands a person: each one with nothing to do on it leads to Home, and Home stays.**
 *
 * Someone with one place to go never sees Home on their own, since a bare visit to the platform host
 * sends them straight in. When that place had nothing to show, they were stuck: the page held no
 * link, and typing the platform host's address brought them back to it. So the person here holds one
 * account with one app, which is that shape.
 *
 * Limbs, each isolated:
 *
 *  1. **A bare visit to the platform host leaves for the app's Studio.** The control for every limb
 *     below: without it, "Home stays" would also pass for someone Home never forwards.
 *  2. **The dev Star's page, with nothing built, has the avatar menu, and its Home shows the list.**
 *     *Reds if the page drops the menu, if its links name the wrong host, or if Home forwards them.*
 *  3. **So does a tenant Star's page.** *Reds if it answers a bare "Not Found" again.*
 *  4. **So do `/auth/emails` and `/auth/logout`,** whose menu's Log out opens the logout page.
 *     *Reds if `showsAccountMenu` drops either screen.*
 *  5. **Studio's own Home shows the list,** and the page its preview frames holds no second menu.
 *     *Reds if Studio's Home goes back to a bare visit, or if a framed page draws the menu.*
 *
 * `needsContainer = false`: nothing here is built, which is the point.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser, captureArtifacts } from '../lib/browser';
import { NOTHING_BUILT_TEXT, NOT_PUBLISHED_TEXT } from '../../src/serve';

export const needsContainer = false;

export async function run(stack: DevStack): Promise<void> {
  const universe = testSlug('wayout');
  const galaxy = `${universe}.first`;
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;
    const studio = vite.scopeUrl(galaxy);
    await signUpInBrowser(inst, vite.viteBaseUrl, {
      universe, appSlug: 'first', email: uniqueTestEmail(), nickname: 'Robin Wayout', testToken: readDevVar('TEST_TOKEN'),
    });

    /** Open the page's menu and choose Home, which must show the account's row and stay there. */
    const homeFromHere = async (where: string) => {
      const menu = page.getByTestId('account-menu');
      await menu.getByTitle('Account').click({ timeout: 20_000 });
      await menu.getByTestId('menu-home').click();
      await page.waitForURL((u) => u.origin === vite.viteBaseUrl && u.pathname === '/home', { timeout: 20_000 });
      await page.locator(`[data-testid="home-row"][data-scope="${universe}"]`).waitFor({ state: 'visible', timeout: 20_000 });
      assert.equal(page.url(), `${vite.viteBaseUrl}/home`, `${where}: Home must stay once its list shows`);
    };

    // ── LIMB 1: a bare visit goes straight in ──────────────────────────────────────────────────
    await page.goto(`${vite.viteBaseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL((u) => u.origin === studio, { timeout: NEW_HOST_TIMEOUT_MS });
    console.error('  ✓ limb 1 — a bare visit to the platform host goes straight to the one app');

    // ── LIMBS 2 and 3: a Star's page with no app to show ───────────────────────────────────────
    for (const [limb, star, text] of [[2, 'dev', NOTHING_BUILT_TEXT], [3, 'tenant1', NOT_PUBLISHED_TEXT]] as const) {
      const res = await page.goto(`${vite.scopeUrl(`${galaxy}.${star}`)}/`, { waitUntil: 'domcontentloaded' });
      assert.equal(res?.status(), 404, `${star}: a page with no app is still a 404`);
      await page.getByRole('heading', { name: text }).waitFor({ state: 'visible' });
      await page.getByTitle('Account').click();
      const drawn = await page.getByTestId('account-menu').locator('nav').evaluate((nav) => getComputedStyle(nav).position);
      assert.equal(drawn, 'absolute', `${star}: the page's one style block must be applied, which its policy allows by hash`);
      await captureArtifacts(inst, `every-page-has-a-way-out-${star}`);
      await page.getByTitle('Account').click();
      await homeFromHere(star);
      console.error(`  ✓ limb ${limb} — the ${star} Star's page says why it is empty, and its menu leads to Home`);
    }

    // ── LIMB 4: the platform host's own dead ends ──────────────────────────────────────────────
    for (const path of ['/auth/emails', '/auth/logout']) {
      await page.goto(`${vite.viteBaseUrl}${path}`, { waitUntil: 'domcontentloaded' });
      await homeFromHere(path);
    }
    await page.goto(`${vite.viteBaseUrl}/auth/emails`, { waitUntil: 'domcontentloaded' });
    await page.getByTitle('Account').click();
    await page.getByTestId('menu-logout').click();
    await page.getByTestId('logout-confirm').waitFor({ state: 'visible', timeout: 20_000 });
    console.error('  ✓ limb 4 — /auth/emails and /auth/logout lead to Home, and Log out opens its page');

    // ── LIMB 5: Studio ─────────────────────────────────────────────────────────────────────────
    await page.goto(`${studio}/`, { waitUntil: 'domcontentloaded' });
    const frame = page.frameLocator('iframe[title="Preview"]');
    await frame.getByText(NOTHING_BUILT_TEXT).waitFor({ state: 'visible', timeout: 60_000 });
    assert.equal(await frame.getByTestId('account-menu').count(), 0, 'the framed page must hold no menu of its own');
    await homeFromHere('Studio');
    console.error("  ✓ limb 5 — Studio's Home shows the list, and its preview holds no second menu");
  } finally {
    await vite.close();
    await browser.close();
  }
}
