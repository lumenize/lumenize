/**
 * **Every page of ours can be read, in light and in dark — the platform host's pages, the account's
 * page and Studio, as a browser draws them.**
 *
 * One person signs up through the rendered form, and visits each page on the way and after. A page is
 * read twice, with the browser set to light and then to dark, and every text on it is measured against
 * what it is drawn on (`lib/contrast.ts`). Each look is kept as a picture under
 * `.artifacts/pages-can-be-read/`.
 *
 *  1. **No text of a platform page is too faint, light or dark.** *Reds if a theme's color falls short
 *     where a page uses it.*
 *  2. **A platform page follows the computer's setting**: its background is light in light and dark in
 *     dark. *Reds if the dark theme is not the one a computer set to dark gets.*
 *  3. **No text of the account's page or of Studio is too faint, and both stay light in dark.** The page's
 *     form is read open too. *Reds if Studio takes a dark theme it has none of.*
 *
 * `npm run audit:contrast` checks the pairs of colors in the themes. This checks what the markup makes
 * of them: a text's own opacity, what it sits on, and daisyUI's own mixes.
 *
 * `needsContainer = false`: our own pages, never a build.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
import { ARTIFACTS_DIR, bootStudioVite, fillSignupForm, instrumentedPage, launchChromium, openSignupForm, submitSignupForm } from '../lib/browser';
import { faintTexts } from '../lib/contrast';
import { limbs } from '../lib/limbs';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';

export const needsContainer = false;

interface Look { page: string; scheme: 'light' | 'dark'; looked: number; faint: string[]; paper: number }

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const { limb, finish } = limbs();
  const shots = resolve(ARTIFACTS_DIR, 'pages-can-be-read');
  mkdirSync(shots, { recursive: true });
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const platform: Look[] = [];
  const ours: Look[] = [];
  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;
    /** Read the page as it stands, in each scheme, into `looks`. */
    const read = async (name: string, looks: Look[], on: Page = page): Promise<void> => {
      for (const scheme of ['light', 'dark'] as const) {
        await on.emulateMedia({ colorScheme: scheme });
        await on.waitForTimeout(400); // daisyUI moves a control's color over 0.2 s
        const { looked, faint } = await faintTexts(on);
        const paper = await on.evaluate(() => {
          const canvas = document.createElement('canvas').getContext('2d')!;
          canvas.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
          canvas.fillRect(0, 0, 1, 1);
          return canvas.getImageData(0, 0, 1, 1).data[0]!;
        });
        looks.push({ page: name, scheme, looked, paper, faint: faint.map(({ text, has, needs, where }) => `"${text}" has ${has} and needs ${needs} (${where})`) });
        await on.screenshot({ path: resolve(shots, `${name}-${scheme}.png`) });
      }
      await on.emulateMedia({ colorScheme: 'light' });
    };
    const visit = async (name: string, url: string, shown: string, looks = platform): Promise<void> => {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.getByTestId(shown).first().waitFor({ state: 'visible', timeout: 30_000 });
      await read(name, looks);
    };
    const at = (path: string) => `${vite.viteBaseUrl}${path}`;

    await visit('login', at('/auth/login'), 'login-screen');
    await visit('signup-email', at('/auth/signup'), 'signup-screen');
    await visit('spent-link', at('/auth/magic-link?token=none'), 'link-invalid');

    const email = uniqueTestEmail();
    const universe = testSlug('read');
    await openSignupForm(page, vite.viteBaseUrl, { email, testToken });
    await read('signup-form-empty', platform);
    await fillSignupForm(page, { nickname: 'Olive', accountName: 'Readable', slug: universe, appName: 'Notes', appSlug: 'notes' });
    await read('signup-form', platform);
    await submitSignupForm(page, { universe, email });
    await page.waitForURL((u) => u.origin === vite.scopeUrl(`${universe}.notes`), { timeout: 600_000 });
    await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 60_000 });
    await until(() => page.getByTestId('thread-empty').count(), (n) => n === 1, "Studio's empty thread", 30_000);
    await read('studio', ours);
    await visit('studio-form', `${vite.scopeUrl(`${universe}.notes`)}/?about`, 'about-name', ours);
    await visit('account', `${vite.scopeUrl(universe)}/`, 'universe-app-name', ours);
    await visit('home', at('/home'), 'home-row');
    await visit('emails', at('/auth/emails'), 'auth-app');
    await visit('logout', at('/auth/logout'), 'auth-app');

    const faintIn = (looks: Look[]) => looks.flatMap(({ page: where, scheme, faint }) => faint.map((one) => `${where}, ${scheme}: ${one}`));
    for (const { page: name, scheme, looked, faint, paper } of [...platform, ...ours]) console.error(`  · ${name} (${scheme}): ${looked} texts, ${faint.length} too faint, paper ${paper}`);
    for (const each of [...faintIn(platform), ...faintIn(ours)]) console.error(`    faint: ${each}`);
    await limb('limb 1 — no text of a platform page is too faint, light or dark', async () => {
      assert.deepEqual(faintIn(platform), []);
      assert.deepEqual(platform.filter(({ looked }) => looked < 2).map(({ page: name, looked }) => `${name}: ${looked}`), [], 'each page must have had texts to read');
    });
    await limb('limb 2 — a platform page is light or dark as the computer is set', async () => {
      assert.deepEqual(platform.filter(({ scheme, paper }) => (scheme === 'dark' ? paper > 80 : paper < 200)).map(({ page: name, scheme, paper }) => `${name}, ${scheme}: ${paper}`), []);
    });
    await limb("limb 3 — no text of the account's page or of Studio is too faint, and both stay light", async () => {
      assert.ok(ours.every(({ looked }) => looked > 1), 'each page must have had texts to read');
      assert.deepEqual([...faintIn(ours), ...ours.filter(({ page: name, paper }) => ours.some((other) => other.page === name && other.paper !== paper)).map(({ page: name, scheme, paper }) => `${name}, ${scheme}: ${paper}`)], []);
    });
    console.error(`  · each look, captured under ${shots}`);
  } finally {
    await browser.close();
    await vite.close();
  }
  finish();
}
