/**
 * **What a browser's tab shows for each page: the picture of its app or its account, our mark on our own
 * pages, and nothing of ours where an app's own people are.**
 *
 * One owner signs up for an account with one app, and gives the app and then the account a picture. Every
 * page is read for the icon its document names, since a headless browser draws no tab. Nothing is built:
 * the page that says so is an app's page too, and its menu opens the same platform pages.
 *
 *  1. **With no picture, Studio and the account's page show our mark, and the app's page and a login for
 *     it show no icon.** Each absence is read once the page has heard the app's host answer. *Reds if the
 *     app's page or its login falls back to our mark.*
 *  2. **Studio shows the app's picture as soon as it is stored, and the account's page the account's.**
 *     *Reds if the icon is read once.*
 *  3. **The app's page, a tenant's and a persona's show the app's picture,** and so do the pages opened from
 *     them: a login, the email addresses, and logging out. *Reds if the Galaxy leaves it out of the page or
 *     out of the header, or if the platform page may not read the header.* Each draws as a picture there,
 *     from that page's own host, so its policy allows it.
 *  4. **Our own front doors keep our mark:** Home, signup, a login nobody asked for and one that Studio
 *     asked for. *Reds if a login takes its icon from any host it goes back to.*
 *
 * `auth-screen-routing.test.ts` holds the whole table of who shows what, and `serve-app.test.ts` the page
 * of an app that is built. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { ABOUT_ID } from '@lumenize/resources/client';
import { StudioClient } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { bootStudioVite, drawPngs, instrumentedPage, launchChromium, sessionInBrowser, signUpInBrowser } from '../lib/browser';
import { limbs } from '../lib/limbs';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';

export const needsContainer = false;

/** The icon `page`'s document names: `mark`, a picture's path, or `none`. */
const iconOf = async (page: Page): Promise<string> => {
  const href = await page.evaluate(() => Array.from(document.querySelectorAll('link[rel="icon"]')).at(-1)?.getAttribute('href') ?? 'none');
  return /lumenize-mark|^data:image\/svg/.test(href) ? 'mark' : href;
};

export async function run(stack: DevStack): Promise<void> {
  const universe = testSlug('icons');
  const galaxy = `${universe}.first`;
  const { limb, finish } = limbs();
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;
    await signUpInBrowser(inst, vite.viteBaseUrl, {
      universe, appSlug: 'first', email: uniqueTestEmail(), nickname: 'Iris', testToken: readDevVar('TEST_TOKEN'),
    });
    const studio = `${vite.scopeUrl(galaxy)}/`;
    const account = `${vite.scopeUrl(universe)}/`;
    const star = `${vite.scopeUrl(`${galaxy}.dev`)}/`;
    const tenant = `${vite.scopeUrl(`${galaxy}.tenant1`)}/`;
    const persona = star.replace('//dev.', '//mary--dev.');
    const platform = (path: string) => `${vite.viteBaseUrl}${path}`;
    const login = (returnTo: string) => platform(`/auth/login?return_to=${encodeURIComponent(returnTo)}`);

    const open = (url: string) => page.goto(url, { waitUntil: 'domcontentloaded' });
    const shows = (icon: string, what: string) => until(() => iconOf(page), (now) => now === icon, `${what} to show ${icon}`, 15_000)
      .catch(async (e: Error) => assert.fail(`${e.message}; it shows ${await iconOf(page)}`));
    /** Open `url`, and wait until the page has been answered by the app's host and has had time to act on it. */
    const openAsking = async (url: string) => {
      const answered = page.waitForResponse((r) => r.url() === star && r.request().method() === 'HEAD', { timeout: 15_000 });
      await open(url);
      await answered;
      await page.waitForTimeout(500);
    };
    /** Open the page behind `item` in the menu of the page at `from`. */
    const byMenu = async (from: string, item: 'menu-emails' | 'menu-logout') => {
      await open(from);
      await page.getByTitle('Menu').click();
      await page.getByTestId(item).click();
      await page.waitForURL((u) => u.origin === vite.viteBaseUrl, { timeout: 20_000 });
    };

    await limb("limb 1 — with no picture, our own pages show our mark, and the app's page and its login no icon", async () => {
      await open(studio); await shows('mark', 'Studio');
      await open(account); await shows('mark', "the account's page");
      await open(star);
      assert.equal(await iconOf(page), 'none', "the app's page");
      await openAsking(login(star));
      assert.equal(await iconOf(page), 'none', 'the login for the app');
    });

    const [appPng, accountPng] = await drawPngs(page, 2);
    await open(studio);
    await page.getByTestId('studio-app-name').waitFor({ state: 'visible', timeout: 60_000 });
    const driver = await connectDriver({ baseUrl: vite.viteBaseUrl, origin: stack.origin }, {
      scope: galaxy, session: await sessionInBrowser(page, vite.viteBaseUrl, universe, galaxy), Client: StudioClient,
    });
    const onAccount = await connectDriver({ baseUrl: vite.viteBaseUrl, origin: stack.origin }, {
      scope: universe, session: await sessionInBrowser(page, vite.viteBaseUrl, universe, universe), Client: StudioClient,
    });
    /** Give the app or the account a picture, and answer its path. */
    const give = async ({ client }: typeof driver, png: string): Promise<string> => {
      const picture = await (client as StudioClient).uploadPicture(new Blob([Buffer.from(png.replace(/^data:.*?,/, ''), 'base64')], { type: 'image/png' }));
      const about = await client.resources.read('_About', ABOUT_ID);
      assert.ok(about, 'every mesh node holds an _About');
      await client.resources.transaction({ [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: about.meta.validFrom, value: { ...about.value as object, picture } } });
      return picture;
    };
    let app = '';
    try {
      await limb("limb 2 — Studio shows the app's picture as soon as it is stored, and the account's page the account's", async () => {
        await shows('mark', 'Studio, before');
        app = await give(driver, appPng!);
        await shows(app, 'Studio, with no reload');
        const accounts = await give(onAccount, accountPng!);
        await open(account); await shows(accounts, "the account's page");
      });
    } finally {
      driver.dispose();
      onAccount.dispose();
    }

    await limb("limb 3 — an app's page, and each page opened from it, shows the app's picture", async () => {
      assert.match(app, /^\/pictures\//, 'the app must have been given a picture');
      const pages: [string, () => Promise<unknown>][] = [
        ["the app's page", () => open(star)],
        ["a tenant's page", () => open(tenant)],
        ["a persona's page", () => open(persona)],
        ['the login for the app', () => open(login(`${star}tasks/42`))],
        ["the login for a tenant's page", () => open(login(tenant))],
        ["the login for a persona's page", () => open(login(persona))],
        ["the email addresses, from the app's menu", () => byMenu(star, 'menu-emails')],
        ["logging out, from a tenant's menu", () => byMenu(tenant, 'menu-logout')],
      ];
      for (const [what, go] of pages) {
        await go();
        await shows(app, what);
        const width = await page.evaluate(async (src) => { const img = new Image(); img.src = src; await img.decode(); return img.naturalWidth; }, app)
          .catch((e: Error) => e.message);
        assert.equal(width, 64, `${what} must be able to draw it`);
      }
    });

    await limb('limb 4 — Home, signup and a login of our own keep our mark', async () => {
      for (const url of [platform('/home'), platform('/auth/signup'), platform('/auth/login'), login(studio)]) {
        await open(url);
        await shows('mark', url);
      }
    });
  } finally {
    await vite.close();
    await browser.close();
  }
  finish();
}
