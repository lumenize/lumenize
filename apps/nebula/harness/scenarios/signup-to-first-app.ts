/**
 * **The clean signup, driven entirely through the rendered UI — no app is created by API.**
 *
 * This is the scenario the dead-end got past. Every other browser scenario provisions its galaxy
 * with `provisionAndLogin` and then logs the browser in, so the path a real first-time user walks —
 * sign up choosing the addresses of the account and its first app, open the letter, consent and name
 * yourself, land on the account's page, click into the app's Studio — had no coverage at all. Four defects shipped behind a green suite because of
 * it: a Universe with no surface (an unclickable account row), a signed-out landing at bare `/`, a
 * `session expired` banner at the new galaxy, and the universe's page rendering Studio instead of
 * the Universe page.
 *
 * ⚠️ **The defining property: the app is created by the FORM, not by a POST the scenario makes.**
 * The moment this scenario reaches for a provisioning helper to "get set up", it stops covering the
 * thing it exists for. Every step below is a step a person takes (`live.md` — a helper may only do what production
 * does), and the emailed link is followed AS SENT.
 *
 * Limbs, each isolated (`live.md` — mutation-check PER LIMB, not per scenario):
 *
 *  1. **The declared-newbie form shows each address as the host it spells, and sends one letter
 *     naming the account and its first app.** An address no host can spell, such as `north%wind`,
 *     shows "Not a valid address" where its host would show. Chromium spells a host holding a space
 *     as `%20`, so only a `%` makes `new URL` throw. *Reds if a field goes back to a bare
 *     label such as "Account", if the create-account affordance stops reaching `claim-universe` —
 *     the newbie then spends two emails, or none — or stops sending the first app's slug, which the
 *     claim then refuses. Reds too if spelling the host throws on such an address, which in a
 *     production build takes the whole form down.*
 *  2. **The letter names the origin the person is browsing.** *Reds on the links-point-at-prod class
 *     of bug — the one a compensating helper hid from every lane until 2026-09-02.*
 *  3. **Consent on the letter's page needs the box AND a nickname, and Accept lands on the account's
 *     page, whose form asks for the account's name.** *Reds if the claim's link returns anywhere
 *     else, Studio included — no page would then ask the founder for the account's name — and, via
 *     the disabled-Accept half, against the nickname silently becoming optional.* The account's host
 *     answers at once in both venues, since its certificate is the wildcard's.
 *  4. **The Universe page lists the app the claim wrote, unblocked once its form is answered, and
 *     nothing moves the founder on from it.** *Reds if the claim stops writing its first app (no
 *     row), by the dialog count if a blocking gate returns to this screen, and if the page leaves
 *     for the app within 3 s of the row showing.*
 *  5. **Studio connects on a LIVE session.** Its refresh from the galaxy's page is not refused, and
 *     no `session expired` banner shows. *Reds if the cookie the Accept set does not mint on the
 *     app's host. Asserted as the absence of a refused refresh, not just of the banner.*
 *  6. **A connected, empty thread shows its hint.** *Reds if the hint stops being conditional and
 *     goes back to being a logged message pinned to the bottom of every conversation.*
 *  7. **The nickname taken at consent is the byline on a posted message.** *Reds if the accept
 *     handler stops writing it — the byline falls back to "Someone", which nothing on the consent
 *     screen itself could detect. The only end-to-end proof that field reaches the Profile.*
 *     The message is typed as a person types one: Enter on an empty composer adds nothing,
 *     Shift+Enter adds a line and posts nothing, and Enter posts and empties the composer. *Reds if
 *     the composer's Enter handler stops preventing the key's own newline, or fires on Shift+Enter.*
 *     While the turn runs, the turn line's dot carries `animate-pulse`. *Reds if the line is not drawn
 *     for a turn at work, or its dot loses the class.*
 *  8. **The profile editor, reached from the avatar menu, renames an existing byline LIVE — and a
 *     picture uploaded there is served back from R2 and reaches the avatar button.** *Reds if the
 *     editor opens blank (an edit that silently wipes what was on file), if a save stops reaching the
 *     subscription — the fanout the deleted completion modal's back-fill limb used to cover — and if
 *     the upload stops storing, sniffing, or serving.*
 *  9. **The universe's host stays the Universe page, and its app row opens Studio.** *Reds against
 *     the auto-forward that sent a lone-galaxy account straight into Studio — a view the address
 *     did not name (ADR-017) — against the list flavour never rendering, and against a row that
 *     goes nowhere.* On the deployed target the app's host may still be waiting for its
 *     certificate, which the page counts up before entering.
 * 10. **A revisit does NOT re-open the create form.** *Reds if the auto-open reads `apps` before the
 *     scope load resolves: Flavour B is a list with Create one click away, not a modal in your face.*
 * 11. **The claim refuses a missing first app, and writes three scopes when given one.** A Node
 *     `POST` to `claim-universe` without `appSlug` is refused with the slug message; with it, the
 *     claim's record names the universe, the galaxy and its `.dev` Star. *Reds if the claim
 *     accepts no first app — it would write a universe alone.*
 * 12. **The ticket path's rendered signup page shows each address as its host, and sends both slugs
 *     too.** In the same browser, a new address presses its link's Continue, lands on
 *     `/auth/signup`, fills the page's two fields and submits, and Home offers the new account's
 *     consent; the ticket claim's record names three scopes. `signup-one-email` posts its ticket
 *     claim from Node, so nothing else renders `SignupScreen.vue`. *Reds if that page drops the
 *     field, or goes back to a bare label.*
 * 13. **A ticket-backed signup accepted on Home lands on the account's page, as the link does.** In a
 *     browser holding only the new address's session, Home opens the lone account's consent and,
 *     once given, moves to the account's page, whose form asks for its name. *Reds if Home
 *     fast-forwards past the account's page into its one app.*
 * 14. **The founder's click on the app opens Studio, whose form asks for the app's name, and Studio
 *     then shows both names, each recorded under the founder.** *Reds if Studio's form never asks,
 *     if either name is not read back where Studio shows it, or if a record names anyone else.*
 * 16. **The avatar menu's Home icon is an `<svg>` holding Lucide's paths, carrying `size-4`, and
 *     drawn 16 by 16 CSS pixels.** *Reds if the icon draws nothing where it stands, as a
 *     `lucide-vue-next` icon does in a pure Vapor app, or if it stops taking its tag's class.*
 * 15. **Galaxy create derives `inventory-counts` from "Inventory Counts", writes the name at the new
 *     Galaxy, and the new app's Studio shows it without asking.** An address the person types with
 *     a `%` shows "Not a valid address" in place of a host. *Reds if the form stops deriving the
 *     address, if an address the person edited still follows the name, if spelling the host throws,
 *     or if the page drops the write, when the new Studio opens its form at `?about`.*
 *
 * 17. **The login page holds no toast list, and Studio's page holds one.** A sign-in page holds no
 *     app's code and reads nothing from a store, so it installs nothing. *Reds if `auth/main.ts`
 *     installs `@lumenize/ui`, or, for its positive half, if Studio's `main.ts` stops installing it.*
 *
 * `needsContainer = false` — signup, routing and auth only. Nothing here builds an app; that is
 * `first-app-built`, which picks up where limb 6 leaves off.
 */
import assert from 'node:assert/strict';
import { waitForEmail, extractMagicLink, uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack, Driver } from '../lib/harness';
import { readDevVar, connectDriver, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { launchChromium, bootStudioVite, instrumentedPage, captureArtifacts, answerAboutForm } from '../lib/browser';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';
import { claimedUniverses, requestMagicLink, refreshAccessToken } from '../../test/lib/email-login';
import { ABOUT_ID } from '@lumenize/resources/client';
import { StudioClient } from '@lumenize/nebula/client';

export const needsContainer = false;
export const bootVars = {
  DEBUG: 'nebula-auth.Registry.claimUniverse,nebula-auth.Registry.claimUniverseWithTicket',
};

/** The composer placeholder — Studio's "you are connected and can act" tell, in both scenarios. */
const COMPOSER = 'Describe a change…';

/**
 * Records every URL a page shows in `window.__urls`: the one it loaded at, then each `pushState`
 * and `replaceState`. A string, since `tsx` wraps a named function with a helper the page lacks.
 */
const RECORD_URLS = `(() => {
  const urls = [location.href];
  window.__urls = urls;
  for (const k of ['pushState', 'replaceState']) {
    const orig = history[k].bind(history);
    history[k] = (s, t, u) => { orig(s, t, u); urls.push(location.href); };
  }
})()`;

/** The host a scope's page is served on, as a page shows it. */
const hostIn = (url: string) => new URL(url).host;

/** Assert that a signup form labels its two fields as addresses and shows the host each spells. */
async function assertAddressLabels(page: import('playwright').Page, universe: string, app: string, scopeUrl: (s: string) => string, where: string): Promise<void> {
  // Drawn, not only attached: `textContent` reads a field a hidden form still holds.
  await page.getByTestId('signup-account-label').waitFor({ state: 'visible', timeout: 20_000 });
  assert.equal((await page.getByTestId('signup-account-label').textContent())?.trim(), 'Account address', `${where}: the account field's label`);
  assert.equal((await page.getByTestId('signup-app-label').textContent())?.trim(), "Your first app's address", `${where}: the app field's label`);
  assert.equal((await page.getByTestId('signup-account-host').textContent())?.trim(), hostIn(scopeUrl(universe)), `${where}: the account's host`);
  assert.equal((await page.getByTestId('signup-app-host').textContent())?.trim(), hostIn(scopeUrl(`${universe}.${app}`)), `${where}: the app's host`);
}

/** Assert that a signup form's fields and hints stay inside its card at a phone's width. */
async function assertFieldsStayInCard(page: import('playwright').Page, where: string): Promise<void> {
  const before = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 800 });
  const outside = await page.locator('.card').evaluate((card) => {
    const edge = card.getBoundingClientRect().right;
    return Array.from(card.querySelectorAll('input, p'))
      .filter((el) => el.getBoundingClientRect().right > edge)
      .map((el) => (el as HTMLInputElement).placeholder || el.textContent);
  });
  assert.deepEqual(outside, [], `${where}: these run past the card's edge at a phone's width`);
  if (before) await page.setViewportSize(before);
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  // Fresh slug + fresh address per run: a deployed target's state is durable, so a fixed pair
  // replays an already-claimed universe (409) down a branch this scenario is not covering.
  const universe = testSlug('signup');
  const appSlug = 'wishlist';
  const galaxy = `${universe}.${appSlug}`;
  const person = uniqueTestEmail();
  const NICKNAME = 'Robin Newcomer';

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;
    await page.context().addInitScript(RECORD_URLS);

    // ── LIMB 1: sign up through the rendered form ──────────────────────────────────────────────
    await page.goto(`${vite.viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Create a new account/ }).click();
    await page.getByPlaceholder('you@example.com').fill(person);
    // A valid address first, so the field holds a host when the bad one is typed: a throw that left
    // the field's last text in place would otherwise still read "Not a valid address".
    await page.getByPlaceholder('acme').fill(universe);
    await page.getByTestId('signup-account-host').filter({ hasNotText: 'Not a valid address' }).waitFor({ timeout: 5_000 });
    await page.getByPlaceholder('acme').fill('north%wind');
    assert.equal((await page.getByTestId('signup-account-host').textContent({ timeout: 5_000 }))?.trim(), 'Not a valid address',
      'an address no host can spell must say so where its host would show');
    await page.getByPlaceholder('acme').fill(universe);
    await page.getByPlaceholder('crm').fill(appSlug);
    await assertAddressLabels(page, universe, appSlug, vite.scopeUrl, 'the login page');
    await assertFieldsStayInCard(page, 'the login page');
    // The page has drawn its form, so an install made before its mount would be in the page by now.
    assert.equal(await page.locator('#lumenize-ui').count(), 0, 'the login page must hold no toast list');

    // ⚠️ Arm the waiter BEFORE the click — a waiter hears only what arrives once
    // it has begun. Filtered by RECIPIENT only: the address is unique per run, which discriminates
    // unconditionally, whereas an `instance` tag would have to anticipate which branch the server
    // takes (`live.md` — a waiter armed on the wrong tag waits out its whole timeout and reports a
    // delivery failure for what is a filter bug).
    const waiter = waitForEmail({ testToken, to: person, timeout: 120_000 });
    let link: string;
    try {
      await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await page.getByText(/Check your email/).waitFor({ state: 'visible', timeout: 30_000 });
      claimedUniverses.push({ universe, email: person }); // the harness deletes it
      link = extractMagicLink(await waiter.emailPromise);
    } finally {
      waiter.cleanup();
    }
    console.error('  ✓ limb 1 — the declared-newbie form showed each address as its host, and sent exactly one letter');

    // ── LIMB 2: the link names the origin the person is on, and is followed AS SENT ────────────
    assert.ok(link.startsWith(vite.viteBaseUrl),
      `the emailed link must name the browsing origin as sent (got ${new URL(link).origin}, page is ${vite.viteBaseUrl})`);
    // ⚠️ ONE navigation: a second `goto` would cancel this page's in-flight lookup — an abort the
    // scenario causes itself. Readiness comes from the auto-waiting locator below, not from a delay.
    await page.goto(link, { waitUntil: 'domcontentloaded' });
    console.error('  ✓ limb 2 — the letter points at the origin being browsed; opened unmodified');

    // ── LIMB 3: consent — the box AND a nickname — then the account's page ─────────────────────
    // Opening the letter does NOT enrol its claimer: the link's page is the consent screen, and only
    // its Accept signs in (a mail scanner's fetch is not consent). It is also the ONE place a
    // nickname is collected, which is what lets every app surface drop its own blocking name modal.
    const checkbox = page.getByTestId('consent-checkbox');
    await checkbox.waitFor({ state: 'visible', timeout: 30_000 });
    const accept = page.getByTestId('consent-accept');
    await checkbox.check();
    // ⚠️ This half is what proves the nickname is genuinely a CONDITION rather than a field someone
    // may skip: box ticked, field empty, Accept must still refuse. Without it, the fill below would
    // pass against a button that was already enabled.
    assert.equal(await accept.isDisabled(), true,
      'Accept must stay disabled until a nickname is supplied — the consent box alone is not enough');
    await page.getByTestId('consent-nickname').fill(NICKNAME);
    assert.equal(await accept.isEnabled(), true,
      'Accept must enable once the box is ticked AND a nickname is present');
    await accept.click();
    const studioHost = hostIn(vite.scopeUrl(galaxy));
    const accountHost = hostIn(vite.scopeUrl(universe));
    // The account's host answers at once, so this wait is no certificate's.
    await page.waitForURL((u) => u.host === accountHost, { timeout: 30_000 });
    await page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
    assert.equal(await page.getByRole('heading', { name: 'About this account' }).count(), 1, "the account's page must ask for the account's name");
    console.error(`  ✓ limb 3 — the box alone did not suffice; consent + nickname lands on ${universe}'s page, which asks for its name`);
    await answerAboutForm(page, 'Wish Co');

    // ── LIMB 4: the Universe page lists the app the claim wrote, with NOTHING blocking it ──────
    // The dialog count is the regression guard against a blocking gate coming back once the
    // account's form is answered. Nothing moves the founder on from here; they click their app.
    const appRow = page.locator(`[data-testid="universe-app"][data-scope="${galaxy}"]`);
    try {
      await appRow.waitFor({ state: 'visible', timeout: 30_000 });
    } catch (e) {
      await captureArtifacts(inst, 'signup-universe-list-failed');
      throw e;
    }
    assert.equal(await page.locator('dialog.modal[open]').count(), 0,
      'a fresh account with its first app must open on the list, interrupted by no dialog once named');
    // A move that starts once the list has shown would pass a single read of the URL, so wait for one.
    const movedOn = await page.waitForURL((u) => u.host !== accountHost, { timeout: 3_000 }).then(() => true, () => false);
    assert.equal(movedOn, false, 'no page may move the founder on from the account page by itself');
    console.error('  ✓ limb 4 — the Universe page lists the claim\'s first app, unblocked');

    // ── LIMB 14: the founder's click opens Studio, which asks for the app's name ──────────────
    await appRow.click();
    await page.waitForURL((u) => u.host === studioHost, { timeout: NEW_HOST_TIMEOUT_MS });
    await page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
    assert.equal(await page.getByRole('heading', { name: 'About this app' }).count(), 1, "Studio must ask for the app's name");
    await answerAboutForm(page, 'Wishlist');
    {
      const textOf = async (testId: string) => (await page.getByTestId(testId).first().textContent())?.trim();
      await page.waitForFunction(() => document.querySelector('[data-testid="studio-app-name"]')?.textContent?.trim() === 'Wishlist', undefined, { timeout: 20_000 })
        .catch(async () => assert.fail(`Studio must show the app's name, shows ${JSON.stringify(await textOf('studio-app-name'))}`));
      await page.waitForFunction(() => document.querySelector('[data-testid="studio-account-name"]')?.textContent?.trim() === 'Wish Co', undefined, { timeout: 20_000 })
        .catch(async () => assert.fail(`Studio must show the account's name, shows ${JSON.stringify(await textOf('studio-account-name'))}`));
      const cookie = (await page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
      assert.ok(cookie, "the founder's Accept set no refresh cookie for the account");
      const founderOn = (scope: string) => refreshAccessToken(stack.baseUrl, { refreshToken: cookie.value, authScope: universe }, scope);
      const onAccount = await founderOn(universe);
      const drivers: Driver[] = [];
      try {
        const accountClient = await connectDriver(stack, { scope: universe, session: onAccount });
        drivers.push(accountClient);
        const appClient = await connectDriver(stack, { scope: galaxy, session: await founderOn(galaxy), Client: StudioClient });
        drivers.push(appClient);
        const accountAbout = await accountClient.client.resources.read('_About', ABOUT_ID);
        const appAbout = await appClient.client.resources.read('_About', ABOUT_ID);
        assert.equal((accountAbout?.value as { name?: string } | undefined)?.name, 'Wish Co', "the account's _About");
        assert.equal((appAbout?.value as { name?: string } | undefined)?.name, 'Wishlist', "the app's _About");
        assert.equal(accountAbout?.meta.recordedClaims?.sub, onAccount.sub, "the account's name must be recorded under the founder");
        assert.equal(appAbout?.meta.recordedClaims?.sub, onAccount.sub, "the app's name must be recorded under the founder");
      } finally {
        for (const d of drivers) d.dispose();
      }
    }
    console.error(`  ✓ limb 14 — the founder's click opened ${galaxy}'s Studio, which asked for its name, and shows both names, each recorded under the founder`);

    // ── LIMB 5: Studio connects on a LIVE session ──────────────────────────────────────────────
    try {
      await page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 30_000 });
    } catch (e) {
      await captureArtifacts(inst, 'signup-studio-connect-failed');
      throw e;
    }
    // ⚠️ Assert the REFUSAL, not just the banner. "Session expired" is the symptom a person reads;
    // the defect is a 401 from a refresh aimed at a path the cookie was never scoped to, and the
    // banner could be suppressed while the 401 remained.
    // A refresh the account's page had in flight when the founder's click left it is aborted by
    // that navigation, not refused, and `sentFrom` names the page that sent it. So an abort counts
    // only when Studio's own page sent it, and every 401 counts wherever it was sent.
    const refusals = inst.failedRequests.filter(
      (r) => r.url.endsWith('/auth/refresh-token') && (r.status === 401 || r.status === 'failed')
        && !(r.errorText === 'net::ERR_ABORTED' && r.sentFrom && new URL(r.sentFrom).host !== studioHost),
    );
    assert.deepEqual(refusals, [],
      `the new galaxy's refresh was REFUSED — the Accept's cookie does not mint on its host: ${JSON.stringify(refusals)}`);
    assert.equal(await page.getByText('Your session expired').count(), 0,
      'a freshly-created app must not greet its creator with an expired session');
    console.error(`  ✓ limb 5 — Studio for ${galaxy} connected with a live session`);
    assert.equal(await page.locator('#lumenize-ui').count(), 1, "Studio's page must hold the toast list");
    console.error('  ✓ limb 17 — the login page held no toast list, and Studio\'s page held one');

    // ── LIMB 6: a connected, empty thread shows its hint ───────────────────────────────────────
    await page.getByText('Connected. Describe the app you want to build.')
      .waitFor({ state: 'visible', timeout: 20_000 });
    console.error('  ✓ limb 6 — the empty thread shows its hint');

    // ── LIMB 7: the nickname taken at consent is the byline in the thread ──────────────────────
    // The payoff for collecting it there at all, and the only end-to-end proof that the consent
    // field reached the Profile: post a marker and read the name off its own bubble. Reds if the
    // accept handler stops writing it (the byline falls back to "Someone"), which no assertion on
    // the consent screen itself could see.
    const marker = `hello from ${NICKNAME} ${Date.now().toString(36)}`;
    const composer = page.getByPlaceholder(COMPOSER);
    // Enter on an empty composer posts nothing, so only the handler's `.prevent` keeps the key's own
    // newline out of the textarea.
    await composer.press('Enter');
    assert.equal(await composer.inputValue(), '', 'Enter on an empty composer must add nothing — the key\'s newline must be prevented');
    await composer.fill(`${marker} line one`);
    await composer.press('Shift+Enter');
    await composer.pressSequentially('line two');
    assert.equal(await composer.inputValue(), `${marker} line one\nline two`,
      'Shift+Enter must add a line and post nothing — the composer\'s Enter handler must fire on Enter alone');
    await composer.press('Enter');
    // The line that shows a turn at work is there from the post until the agent's reply lands, which
    // takes the model seconds, so its dot is read while the turn runs.
    const pulse = page.getByTestId('turn-pulse');
    await pulse.waitFor({ state: 'visible', timeout: 20_000 });
    const pulseClass = (await pulse.getAttribute('class')) ?? '';
    assert.ok(pulseClass.split(/\s+/).includes('animate-pulse'),
      `the dot of the line for a turn at work must carry animate-pulse, got class="${pulseClass}"`);
    assert.equal(await composer.inputValue(), '', 'Enter must post the message and empty the composer');
    const myChat = page.getByTestId('chat-post').filter({ hasText: marker }).first();
    await myChat.waitFor({ state: 'visible', timeout: 30_000 });
    await myChat.locator('.chat-header').getByText(NICKNAME).first()
      .waitFor({ state: 'visible', timeout: 20_000 });
    console.error('  ✓ limb 7 — the composer posts on Enter alone, the dot of the line for a turn at work pulses, and the consent nickname is the byline');
    const created = await captureArtifacts(inst, 'signup-to-first-app-studio');

    // ── LIMB 8: the profile editor renames the byline LIVE ────────────────────────────────────
    // The avatar menu is the only way to change these after consent, and the payoff is that a save
    // lands on the SUBSCRIPTION: the byline on the message posted above re-renders with no reload.
    // That mechanism is what the deleted completion modal's back-fill limb used to assert, so this
    // is where that coverage now lives.
    const RENAMED = 'Robin Renamed';
    await page.locator('button[title="Account"]').click();

    // ── LIMB 16: the menu's Home icon draws, at its class's size ────────────────────────────────
    const homeIcon = page.getByTestId('menu-home').locator('svg');
    await homeIcon.waitFor({ state: 'visible', timeout: 10_000 });
    const homeClass = (await homeIcon.getAttribute('class')) ?? '';
    assert.ok(homeClass.split(/\s+/).includes('size-4'), `the Home icon must carry size-4, got class="${homeClass}"`);
    const homeBox = await homeIcon.boundingBox();
    assert.deepEqual(homeBox && { width: homeBox.width, height: homeBox.height }, { width: 16, height: 16 },
      'the Home icon must be drawn 16 by 16 CSS pixels, the size size-4 gives it');
    assert.ok(await homeIcon.locator('path').count() > 0, "the Home icon's <svg> must hold Lucide's paths");
    console.error('  ✓ limb 16 — the avatar menu\'s Home icon is an <svg> with paths, carrying size-4, drawn 16×16');

    await page.getByTestId('menu-profile').click();
    const nicknameField = page.getByTestId('profile-nickname');
    await nicknameField.waitFor({ state: 'visible', timeout: 20_000 });
    // Seeded from the LIVE snapshot, not opened blank — reds if the editor stops reading the
    // profile it is about to overwrite, which is how an edit silently becomes a wipe.
    assert.equal(await nicknameField.inputValue(), NICKNAME,
      'the profile editor must open seeded with the nickname already on file');
    await nicknameField.fill(RENAMED);
    await page.getByTestId('profile-name').fill('Robin Q. Newcomer');
    // A picture, through R2 for real: the file goes in via the editor's input, is uploaded the
    // moment it is picked, and the preview that appears IS the served object — asserted by
    // fetching its src through the same origin and checking a real image came back.
    const onePixelPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
    await page.getByTestId('profile-picture-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: onePixelPng });
    const pictureImg = page.getByTestId('profile-picture-img');
    await pictureImg.waitFor({ state: 'visible', timeout: 30_000 });
    const pictureSrc = await pictureImg.getAttribute('src');
    // Relative, so the stored value names no host and each page resolves it against its own.
    assert.ok(pictureSrc && /^\/pictures\/[0-9a-f-]{36}\.png$/.test(pictureSrc),
      `the upload must answer the relative /pictures/{uuid}.png, got ${pictureSrc}`);
    const served = await page.context().request.get(new URL(pictureSrc!, page.url()).href);
    assert.equal(served.status(), 200, 'the uploaded picture must be served back');
    assert.equal(served.headers()['content-type'], 'image/png', 'served with the SNIFFED type, not a guess');
    assert.ok((served.headers()['cache-control'] ?? '').includes('immutable'), 'a picture URL is immutable — a change is a new key');
    await page.getByTestId('profile-save').click();
    await myChat.locator('.chat-header').getByText(RENAMED).first()
      .waitFor({ state: 'visible', timeout: 20_000 });
    // …and after Save the avatar button wears it — the Profile write fanned the picture out.
    await page.getByTestId('account-picture').waitFor({ state: 'visible', timeout: 20_000 });
    // The FULL name is the hover: the byline keeps showing the nickname, and its title carries the
    // name the editor just saved. A `title` (not a hover-only widget) so assistive tech gets it too.
    await myChat.getByTestId('chat-byline').first().waitFor({ state: 'visible' });
    // The face beside my own message is the picture I just uploaded — the Profile fanout reached
    // the thread's per-author subscription, not only the avatar button.
    await myChat.getByTestId('profile-picture').first().waitFor({ state: 'visible', timeout: 20_000 });
    assert.equal(await myChat.getByTestId('profile-picture').first().getAttribute('src'), pictureSrc,
      'the avatar beside my message must be the uploaded picture, stored as the relative path');
    assert.equal(await myChat.getByTestId('chat-byline').first().getAttribute('title'), 'Robin Q. Newcomer',
      'hovering a byline must reveal the full name; the byline itself stays the nickname');
    // An emptied full name removes it, and the save keeps what it did not change: the write is a
    // merge patch, where `null` removes a field and a field left alone stays. Reds if the editor
    // leaves an emptied name out of its patch, which keeps the old one.
    await page.locator('button[title="Account"]').click();
    await page.getByTestId('menu-profile').click();
    await page.getByTestId('profile-name').waitFor({ state: 'visible', timeout: 20_000 });
    assert.equal(await page.getByTestId('profile-name').inputValue(), 'Robin Q. Newcomer', 'the editor must reopen with the full name on file');
    await page.getByTestId('profile-name').fill('');
    await page.getByTestId('profile-save').click();
    const byline = myChat.getByTestId('chat-byline').first();
    const nameGone = await page.waitForFunction(
      (el) => el !== null && el.getAttribute('title') !== 'Robin Q. Newcomer', await byline.elementHandle(), { timeout: 20_000 },
    ).then(() => true, () => false);
    assert.ok(nameGone, `an emptied full name must leave the byline's hover: it still reads ${JSON.stringify(await byline.getAttribute('title'))}`);
    assert.equal(await byline.innerText().then((t) => t.includes(RENAMED)), true, 'the nickname must stay when only the full name was removed');
    assert.equal(await myChat.getByTestId('profile-picture').first().getAttribute('src'), pictureSrc,
      'the picture must stay when only the full name was removed');
    console.error('  ✓ limb 8 — the profile editor renames an existing byline live, the uploaded picture reaches the avatar, and an emptied full name is removed alone');

    // ── The revisit: the account's page again, now that both are named ─────────────────────────
    await page.goto(`${vite.scopeUrl(universe)}/`, { waitUntil: 'domcontentloaded' });
    try {
      await appRow.waitFor({ state: 'visible', timeout: 30_000 });
    } catch (e) {
      await captureArtifacts(inst, 'signup-universe-revisit-failed');
      throw e;
    }

    // ── LIMB 10: a revisit does NOT re-open the create form ────────────────────────────────────
    // Flavour B is a list with Create one click away. An auto-open here means the modal fired off a
    // not-yet-loaded app list, which every returning visit would then reproduce.
    assert.equal(await page.getByPlaceholder('crm').isVisible(), false,
      'an account that already has apps must open on the LIST — the create form is behind the button');
    console.error('  ✓ limb 10 — the revisit opens on the list, not the create form');

    const revisit = await captureArtifacts(inst, 'signup-to-first-app-universe');

    // ── LIMB 9: the universe's host is the Universe page, and its row opens the app ─────────────
    assert.equal(await page.getByPlaceholder(COMPOSER).count(), 0,
      "the URL is the view (ADR-017): the universe's host must render the Universe page, never a galaxy Studio");
    await appRow.click();
    await page.waitForURL((u) => u.host === studioHost, { timeout: NEW_HOST_TIMEOUT_MS });
    await page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 30_000 });
    console.error("  ✓ limb 9 — the universe's host stays the Universe page, and its row opens Studio");

    // ── LIMB 15: Galaxy create takes a name, derives the address, and names the new app ────────
    {
      const counts = `${universe}.inventory-counts`;
      await page.goto(`${vite.scopeUrl(universe)}/`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Create app' }).click();
      await page.getByTestId('create-name').fill('Inventory Counts');
      assert.equal(await page.getByTestId('create-slug').inputValue(), 'inventory-counts', 'the form must derive the address from the name');
      assert.equal((await page.getByTestId('create-host').textContent())?.trim(), hostIn(vite.scopeUrl(counts)), 'the form must show the host the address spells');
      // A `%`, since Chromium spells a space in a host as `%20` and only a `%` makes `new URL` throw.
      await page.getByTestId('create-slug').fill('inventory%counts');
      assert.equal((await page.getByTestId('create-host').textContent({ timeout: 5_000 }))?.trim(), 'Not a valid address',
        'an address no host can spell must say so in place of a host');
      // Once the person edits the address, a change to the name leaves it alone.
      await page.getByTestId('create-slug').fill('inventory-counts');
      await page.getByTestId('create-name').fill('Inventory Counts 2026');
      assert.equal(await page.getByTestId('create-slug').inputValue(), 'inventory-counts', 'an address the person edited must not follow the name');
      await page.getByTestId('create-name').fill('Inventory Counts');
      await page.getByRole('button', { name: 'Create', exact: true }).click();
      const countsHost = hostIn(vite.scopeUrl(counts));
      await page.waitForURL((u) => u.host === countsHost, { timeout: NEW_HOST_TIMEOUT_MS });
      await page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 30_000 });
      const shown = await page.waitForFunction(
        () => document.querySelector('[data-testid="studio-app-name"]')?.textContent?.trim() === 'Inventory Counts', undefined, { timeout: 20_000 },
      ).then(() => true, () => false);
      const asked = (await page.evaluate(() => (window as unknown as { __urls?: string[] }).__urls ?? []))
        .filter((u) => new URL(u).searchParams.has('about'));
      assert.deepEqual(asked, [], "the new app's Studio must not ask for the name the form wrote");
      assert.ok(shown, `the new app's Studio must show the name the form wrote, shows ${JSON.stringify(await page.getByTestId('studio-app-name').first().textContent())}`);
      assert.equal(await page.getByTestId('about-name').isVisible(), false, "the new app's Studio must not show its form");
    }
    console.error('  ✓ limb 15 — Galaxy create derived inventory-counts from "Inventory Counts", and the new Studio shows the name without asking');

    // ── LIMB 11: the claim refuses a missing first app, and writes three scopes with one ───────
    // Over HTTP from Node, through vite's port as the form posts. The record is the only place the
    // three rows are observable before anyone accepts.
    const claimNs = 'nebula-auth.Registry.claimUniverse';
    const recordNames = (ns: string, u: string, app: string) => (all: DebugLine[]) =>
      all.some((l) => l.namespace === ns && l.data.universe === u && l.data.galaxy === `${u}.${app}`
        && l.data.devStar === `${u}.${app}.dev`);
    const bare = testSlug('bare');
    const post = (body: Record<string, unknown>) => fetch(`${vite.viteBaseUrl}/auth/claim-universe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const refused = await post({ slug: bare, email: uniqueTestEmail() });
    assert.equal(refused.status, 400, 'a claim without its first app must be refused');
    assert.equal((await refused.json() as { error_description: string }).error_description,
      'Invalid app slug format', 'the refusal names the app slug');
    const admitted = await post({ slug: bare, appSlug: 'crm', email: uniqueTestEmail() });
    assert.equal(admitted.status, 200, 'the same claim with both slugs must be admitted');
    await waitForDebugLines(stack, recordNames(claimNs, bare, 'crm'), `${claimNs} naming ${bare}'s three scopes`);
    console.error(`  ✓ limb 11 — no first app is refused by message; with one, the claim records three scopes`);

    // ── LIMB 12: the ticket path's rendered page sends both slugs ──────────────────────────────
    // A new address with no memberships, in the same browser: its link's Continue lands on
    // `/auth/signup` holding a ticket, and the page's two fields are the claim.
    const newcomer = uniqueTestEmail();
    const ticketUniverse = testSlug('ticket');
    const ticketWaiter = waitForEmail({ testToken, to: newcomer, timeout: 120_000 });
    let ticketLink: string;
    try {
      await requestMagicLink({ baseUrl: vite.viteBaseUrl, email: newcomer });
      ticketLink = extractMagicLink(await ticketWaiter.emailPromise);
    } finally {
      ticketWaiter.cleanup();
    }
    await page.goto(ticketLink, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('link-continue').click();
    await page.waitForURL(/\/auth\/signup(?:[?#]|$)/, { timeout: 30_000 });
    await page.getByTestId('signup-screen').waitFor({ state: 'visible', timeout: 20_000 });
    await page.getByPlaceholder('acme').fill(ticketUniverse);
    await page.getByPlaceholder('crm').fill('notes');
    await assertAddressLabels(page, ticketUniverse, 'notes', vite.scopeUrl, 'the signup page');
    await assertFieldsStayInCard(page, 'the signup page');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    // Home, offering the new account's consent: a ticket-backed claim has no link to accept it on.
    // This browser also holds the first person's session, so Home lists the pending account rather
    // than opening its consent at once, and the row opens it.
    await page.waitForURL((u) => u.origin === vite.viteBaseUrl && u.pathname === '/', { timeout: 30_000 });
    await page.getByTestId('home-pending').getByRole('button', { name: new RegExp(ticketUniverse) }).click();
    await page.getByTestId('consent-checkbox').waitFor({ state: 'visible', timeout: 30_000 });
    {
      const ticketNs = 'nebula-auth.Registry.claimUniverseWithTicket';
      await waitForDebugLines(stack, recordNames(ticketNs, ticketUniverse, 'notes'),
        `${ticketNs} naming ${ticketUniverse}'s three scopes`);
    }
    console.error(`  ✓ limb 12 — the rendered signup page showed each address as its host, and claimed ${ticketUniverse} with its first app`);

    // ── LIMB 13: a ticket-backed signup accepted on Home lands on the account's page ────────────
    const solo = await instrumentedPage(browser);
    try {
      const loner = uniqueTestEmail();
      const lonerUniverse = testSlug('solo');
      const lonerWaiter = waitForEmail({ testToken, to: loner, timeout: 120_000 });
      let lonerLink: string;
      try {
        await requestMagicLink({ baseUrl: vite.viteBaseUrl, email: loner });
        lonerLink = extractMagicLink(await lonerWaiter.emailPromise);
      } finally {
        lonerWaiter.cleanup();
      }
      const p = solo.page;
      await p.goto(lonerLink, { waitUntil: 'domcontentloaded' });
      await p.getByTestId('link-continue').click();
      await p.waitForURL(/\/auth\/signup(?:[?#]|$)/, { timeout: 30_000 });
      await p.getByPlaceholder('acme').fill(lonerUniverse);
      await p.getByPlaceholder('crm').fill('notes');
      await p.getByRole('button', { name: 'Create account', exact: true }).click();
      claimedUniverses.push({ universe: lonerUniverse, email: loner }); // accepted below, so the harness deletes it
      // Home opens a lone pending account's consent by itself.
      await p.getByTestId('consent-checkbox').waitFor({ state: 'visible', timeout: 30_000 });
      await p.getByTestId('consent-checkbox').check();
      await p.getByTestId('consent-nickname').fill('Solo');
      await p.getByTestId('consent-accept').click();
      const lonerHost = hostIn(vite.scopeUrl(lonerUniverse));
      await p.waitForURL((u) => u.host === lonerHost, { timeout: 30_000 });
      await p.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
    } finally {
      await solo.page.context().close();
    }
    console.error(`  ✓ limb 13 — a ticket-backed signup accepted on Home landed on the account's page, which asks for its name`);

    const { existsSync, statSync } = await import('node:fs');
    for (const cap of [created, revisit]) {
      assert.ok(existsSync(cap.screenshotPath) && statSync(cap.screenshotPath).size > 0,
        `${cap.label}: the harness must produce a non-empty screenshot`);
    }
    console.error(`  ── a stranger signed up and reached their first app's Studio (captures: ${revisit.dir})`);
  } finally {
    await vite.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
