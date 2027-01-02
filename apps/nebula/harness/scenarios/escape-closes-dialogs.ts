/**
 * **Escape closes each dialog a person closes in Studio and on the account's page, and takes its
 * overlay out of the URL.**
 *
 * Each of these dialogs is an overlay the URL opens (ADR-017): Profile, the transcript, About,
 * Create an app and App settings. Chromium 145 sends Escape to a `<dialog>` only when `showModal()` opened it, so a
 * dialog opened by its `open` attribute stays open whatever the key does. The dialog's `close`
 * then has to go through `navigate`, or the dialog vanishes while the URL still names it.
 *
 * Limbs, each checked on its own (`live-scenarios.md` — per limb):
 *
 *  1. **Profile, opened from the account menu, closes on Escape, and the URL loses `?profile`.**
 *     The menu pushed a history entry, so the close goes back over it. *Reds if Profile is opened by
 *     its `open` attribute, or if its `close` does not call `navigate`.*
 *  2. **The transcript, opened by a URL that names a message this page never saw, closes on Escape,
 *     and the URL loses `?transcript`.** The page loaded at that URL, so the close replaces it.
 *     *Reds the same two ways, for the transcript's dialog.*
 *  3. **About, which the account's page opens while the account has no name, closes on Escape, and
 *     the URL loses `?about`.** *Reds the same two ways, for `AboutForm.vue`'s dialog.*
 *  4. **Create an app, opened by its button, closes on Escape, and the URL loses `?create`.** *Reds
 *     the same two ways, for `UniverseView.vue`'s dialog.*
 *  5. **App settings, opened from the account menu, closes on Escape, and the URL loses `?app`.** *Reds the same
 *     two ways, for `AppSettings.vue`'s dialog.*
 *
 * Each dialog is found by its accessible name, which is its heading, so a limb also reds when a
 * screen reader would be told of a dialog with no name.
 *
 * `needsContainer = false`: the shell and the account's page, never a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
import { limbs } from '../lib/limbs';
import { testSlug } from '../lib/test-scopes';
import { launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser, answerAboutForm } from '../lib/browser';

export const needsContainer = false;

const UNIVERSE = testSlug('esc');

/** Wait until the page's URL has no `param` in its query, failing with the URL it last showed. */
async function untilUrlLacks(page: Page, param: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (!new URL(page.url()).searchParams.has(param)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`the URL must lose ?${param} once the dialog closes, still ${page.url()}`);
}

/**
 * Wait for `testId` to show in the dialog called `name`, press Escape, and check that it is gone and
 * the URL no longer names `param`. The wait for the element to show comes first, so a limb whose
 * dialog never opened fails on that and not on the key.
 */
async function escapeCloses(page: Page, name: string, testId: string, param: string): Promise<void> {
  const inDialog = page.getByRole('dialog', { name, exact: true }).getByTestId(testId);
  await inDialog.waitFor({ state: 'visible', timeout: 30_000 });
  assert.ok(new URL(page.url()).searchParams.has(param), `the dialog's page must be at ?${param}, is ${page.url()}`);
  await page.keyboard.press('Escape');
  await inDialog.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {
    assert.fail(`Escape must close the dialog holding ${testId}`);
  });
  await untilUrlLacks(page, param);
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const { limb, finish } = limbs();

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const app = `${UNIVERSE}.notes`;
  const studioUrl = `${vite.scopeUrl(app)}/`;
  const accountUrl = `${vite.scopeUrl(UNIVERSE)}/`;
  try {
    // Neither the account nor the app keeps a name, so the account's page opens About.
    const o = await instrumentedPage(browser);
    await signUpInBrowser(o, vite.viteBaseUrl, { universe: UNIVERSE, appSlug: 'notes', email: uniqueTestEmail(), nickname: 'Esme', testToken, nameless: true });
    const { page } = o;
    await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 30_000 });

    await limb('limb 1 — Profile, opened from the account menu, closed on Escape and the URL lost ?profile', async () => {
      await page.getByTitle('Menu').click();
      await page.getByTestId('menu-profile').click();
      await escapeCloses(page, 'Your profile', 'profile-nickname', 'profile');
    });

    await limb('limb 2 — the transcript, opened by a URL naming a message this page never saw, closed on Escape and the URL lost ?transcript', async () => {
      await page.goto(`${studioUrl}?transcript=never-streamed`, { waitUntil: 'domcontentloaded' });
      await escapeCloses(page, 'What Lumenize is thinking', 'turn-transcript-missing', 'transcript');
    });

    await limb('limb 3 — About, opened by the nameless account\'s page, closed on Escape and the URL lost ?about', async () => {
      await page.goto(accountUrl, { waitUntil: 'domcontentloaded' });
      await escapeCloses(page, 'About this account', 'about-name', 'about');
    });

    await limb('limb 4 — Create an app, opened by its button, closed on Escape and the URL lost ?create', async () => {
      // A page of its own, so a dialog limb 3 left open cannot fail this limb: Later closes the
      // About the nameless account opens, and the button is then free.
      await page.goto(accountUrl, { waitUntil: 'domcontentloaded' });
      await answerAboutForm(page, 'later');
      await page.getByRole('button', { name: 'Create app' }).click();
      await escapeCloses(page, 'Create an app', 'create-name', 'create');
    });

    await limb('limb 5 — App settings, opened from the account menu, closed on Escape and the URL lost ?app', async () => {
      // The nameless app's Studio opens About on a load, over whatever its URL opened.
      await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
      await answerAboutForm(page, 'later');
      await page.getByTitle('Menu').click();
      await page.getByTestId('menu-app').click();
      await escapeCloses(page, 'App settings', 'app-tenant-explained', 'app');
    });
  } finally {
    await vite.close();
    await browser.close();
  }
  finish();
}
