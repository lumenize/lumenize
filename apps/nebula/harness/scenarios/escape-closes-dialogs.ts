/**
 * **Escape closes each dialog a person closes in Studio and on the account's page, and takes its
 * overlay out of the URL.**
 *
 * Each of these dialogs is an overlay the URL opens (ADR-017): Profile, the transcript, About and
 * Create an app. Chromium 145 sends Escape to a `<dialog>` only when `showModal()` opened it, so a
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
 *
 * `needsContainer = false`: the shell and the account's page, never a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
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
 * Wait for `testId` to show, press Escape, and check that it is gone and the URL no longer names
 * `param`. The wait for the element to show comes first, so a limb whose dialog never opened fails
 * on that and not on the key.
 */
async function escapeCloses(page: Page, testId: string, param: string): Promise<void> {
  const inDialog = page.getByTestId(testId);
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
  const failures: string[] = [];
  const limb = async (name: string, checks: () => Promise<void>) => {
    try {
      await checks();
      console.error(`  ✓ ${name}`);
    } catch (e) {
      failures.push(`${name}: ${(e as Error).message}`);
      console.error(`  ✗ ${name}: ${(e as Error).message}`);
    }
  };

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const app = `${UNIVERSE}.notes`;
  const studioUrl = `${vite.scopeUrl(app)}/`;
  const accountUrl = `${vite.scopeUrl(UNIVERSE)}/`;
  try {
    // Later on both forms, so the account keeps no name and its page opens About again.
    const o = await instrumentedPage(browser);
    await signUpInBrowser(o, vite.viteBaseUrl, { universe: UNIVERSE, appSlug: 'notes', email: uniqueTestEmail(), nickname: 'Esme', testToken, later: true });
    const { page } = o;
    await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 30_000 });

    await limb('limb 1 — Profile, opened from the account menu, closed on Escape and the URL lost ?profile', async () => {
      await page.getByTitle('Account').click();
      await page.getByTestId('menu-profile').click();
      await escapeCloses(page, 'profile-nickname', 'profile');
    });

    await limb('limb 2 — the transcript, opened by a URL naming a message this page never saw, closed on Escape and the URL lost ?transcript', async () => {
      await page.goto(`${studioUrl}?transcript=never-streamed`, { waitUntil: 'domcontentloaded' });
      await escapeCloses(page, 'stream-transcript-missing', 'transcript');
    });

    await limb('limb 3 — About, opened by the nameless account\'s page, closed on Escape and the URL lost ?about', async () => {
      await page.goto(accountUrl, { waitUntil: 'domcontentloaded' });
      await escapeCloses(page, 'about-name', 'about');
    });

    await limb('limb 4 — Create an app, opened by its button, closed on Escape and the URL lost ?create', async () => {
      // A page of its own, so a dialog limb 3 left open cannot fail this limb: Later closes the
      // About the nameless account opens, and the button is then free.
      await page.goto(accountUrl, { waitUntil: 'domcontentloaded' });
      await answerAboutForm(page, 'later');
      await page.getByRole('button', { name: 'Create app' }).click();
      await escapeCloses(page, 'create-name', 'create');
    });
  } finally {
    await vite.close();
    await browser.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
