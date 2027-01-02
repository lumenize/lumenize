/**
 * **The clean signup, driven entirely through the rendered UI — no app is created by API.**
 *
 * This is the scenario the dead-end got past. Every other browser scenario provisions its galaxy
 * with `provisionAndLogin` and then logs the browser in, so the path a real first-time user walks —
 * type an email, open the letter, fill in one form, wait for the app, land in Studio — had no
 * coverage at all. Four defects shipped behind a green suite because of it: a Universe with no
 * surface (an unclickable account row), a signed-out landing at bare `/`, a `session expired` banner
 * at the new galaxy, and the universe's page rendering Studio instead of the Universe page.
 *
 * ⚠️ **The defining property: the app is created by the FORM, not by a POST the scenario makes.**
 * The moment this scenario reaches for a provisioning helper to "get set up", it stops covering the
 * thing it exists for. Every step below is a step a person takes (`live.md` — a helper may only do what production
 * does), and the emailed link is followed AS SENT.
 *
 * Limbs, each isolated (`live.md` — mutation-check PER LIMB, not per scenario). A number once given
 * is never used again, since other files cite them:
 *
 *  1. **One email typed on the login page is all a new person does to reach the form, which shows
 *     whose account it will be.** *Reds if the link's button leads anywhere else, or if the form
 *     shows another email or none.*
 *  2. **The letter names the origin the person is browsing.** *Reds on the links-point-at-prod class
 *     of bug — the one a compensating helper hid from every lane until 2026-09-02.*
 *  3. **The form makes each address from its name, and submitting it takes the founder to the
 *     waiting page and then to Studio, with no other form or dialog in between.** "Northwind
 *     Traders" fills in `northwind-traders`, and an address the founder edits stops following the
 *     name. An address no host can spell shows "Not a valid address" where its host would show:
 *     Chromium spells a host holding a space as `%20`, so only a `%` makes `new URL` throw. *Reds if
 *     anything asks the founder to accept or to name something again, or if a page on the way goes
 *     missing.*
 * 14. **Studio shows both names, and each is recorded under the founder's own claims.** *Reds if a
 *     held name is not saved, or is saved by anyone else.*
 *  5. **Studio connects on a LIVE session.** Its refresh from the galaxy's page is not refused, and
 *     no `session expired` banner shows. *Reds if the cookie the form set does not mint on the
 *     app's host. Asserted as the absence of a refused refresh, not just of the banner.*
 * 17. **The signup page holds no toast list, and Studio's page holds one.** A sign-in page holds no
 *     app's code and reads nothing from a store, so it installs nothing. *Reds if `auth/main.ts`
 *     installs `@lumenize/ui`, or, for its positive half, if Studio's `main.ts` stops installing it.*
 *  6. **A connected, empty thread shows its hint.** *Reds if the hint stops being conditional and
 *     goes back to being a logged message pinned to the bottom of every conversation.*
 *  7. **The nickname typed on the form is the byline on a posted message.** *Reds if the form's
 *     answer stops writing it — the byline falls back to "Someone", which nothing on the form
 *     itself could detect. The only end-to-end proof that field reaches the Profile.*
 *     The message is typed as a person types one: Enter on an empty composer adds nothing,
 *     Shift+Enter adds a line and posts nothing, and Enter posts and empties the composer. *Reds if
 *     the composer's Enter handler stops preventing the key's own newline, or fires on Shift+Enter.*
 *     While the turn runs, the turn line's dot carries `animate-pulse`. *Reds if the line is not drawn
 *     for a turn at work, or its dot loses the class.*
 * 16. **The avatar menu's Email addresses icon is an `<svg>` holding Lucide's paths, carrying `size-4`, and
 *     drawn 16 by 16 CSS pixels.** *Reds if the icon draws nothing where it stands, as a
 *     `lucide-vue-next` icon does in a pure Vapor app, or if it stops taking its tag's class.*
 *  8. **The profile editor, reached from the avatar menu, renames an existing byline LIVE — and a
 *     picture uploaded there is served back from R2 and reaches the avatar button.** *Reds if the
 *     editor opens blank (an edit that silently wipes what was on file), if a save stops reaching the
 *     subscription — the fanout the deleted completion modal's back-fill limb used to cover — and if
 *     the upload stops storing, sniffing, or serving.*
 *  4. **The account's page shows its name and lists the first app, unblocked, and nothing moves the
 *     founder on from it.** *Reds if the form stops writing the first app (no row), by the dialog
 *     count if a blocking gate returns to this screen, and if the page leaves for the app within 3 s
 *     of the row showing.*
 * 10. **It does NOT open the create form.** *Reds if the auto-open reads `apps` before the
 *     scope load resolves: Flavour B is a list with Create one click away, not a modal in your face.*
 *  9. **The universe's host stays the Universe page, and its app row opens Studio.** *Reds against
 *     the auto-forward that sent a lone-galaxy account straight into Studio — a view the address
 *     did not name (ADR-017) — against the list flavour never rendering, and against a row that
 *     goes nowhere.*
 * 15. **Galaxy create derives `inventory-counts` from "Inventory Counts", writes the name at the new
 *     Galaxy, and the new app's Studio shows it without asking.** An address the person types with
 *     a `%` shows "Not a valid address" in place of a host. *Reds if the form stops deriving the
 *     address, if an address the person edited still follows the name, if spelling the host throws,
 *     or if the page drops the write, when the new Studio opens its form at `?about`.*
 * 18. **A refused form keeps everything typed, and says why.** One person's form is refused for an
 *     address that cannot be used, then for the first founder's address, whose account has just
 *     invited them. It is refused again once another email's link has been opened in the same
 *     browser, and goes on as that email. *Reds if a refusal clears a field, if an invited member is
 *     signed in to the account that invited them as though they had founded it, or if a form for
 *     one email founds an account for another.*
 * 19. **Names outlive the page they were typed on.** The page is closed as the form's answer
 *     arrives. The account's page and then Studio each show the name typed, and ask for none. *Reds
 *     if a page asks before it has asked whether a name is held, or never saves the held one.*
 * 20. **The waiting page stays until the names are saved, and a name somebody else saved first
 *     wins.** The page's socket is stalled as the held names arrive, while the app's host answers,
 *     and a second tab saves the account's name meanwhile. *Reds if the page leaves with a name
 *     unsaved, or if its own save writes over the other tab's.* Local only, since a deployed host
 *     answers minutes later than any stall a run would wait for.
 *
 * `needsContainer = false` — signup, routing and auth only. Nothing here builds an app; that is
 * `first-app-built`, which picks up where limb 6 leaves off.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, connectDriver, waitForHost, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';
import {
  launchChromium, bootStudioVite, instrumentedPage, captureArtifacts, openSignupForm, signInByLetter, fillSignupForm, submitSignupForm, assertStalled, holdFrames, letterLink,
  sessionInBrowser, textOf, shows,
} from '../lib/browser';
import { refreshCookieName } from '../../test/lib/email-login';
import { ABOUT_ID } from '@lumenize/resources/client';
import { StudioClient } from '@lumenize/nebula/client';

export const needsContainer = false;

/** The composer placeholder — Studio's "you are connected and can act" tell, in both scenarios. */
const COMPOSER = 'Describe a change…';
const LOCAL = process.env.HARNESS_TARGET_URL === undefined;

/** The host a scope's page is served on, as a page shows it. */
const hostIn = (url: string) => new URL(url).host;

/** Every URL `page` shows from now on, a move within one document included. */
function urlsShown(page: Page): URL[] {
  const urls: URL[] = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) urls.push(new URL(frame.url())); });
  return urls;
}
/** The places those are, each once in a row, as a person would name them. */
const places = (urls: URL[]) => urls.map((u) => `${u.host}${u.pathname}`).filter((place, i, all) => place !== all[i - 1]);
/** Fails if any page of `urls` opened a form or a dialog by its URL, the only opener a form has. */
const askedNothing = (urls: URL[], where: string) => assert.deepEqual(urls.filter((u) => u.searchParams.size > 0 && !u.pathname.startsWith('/auth/')).map(String), [],
  `${where}: no page may open a form by itself`);

/** What the form's fields hold, in the order it asks. */
const typedOn = async (page: Page) => {
  const typed: string[] = [];
  for (const field of ['nickname', 'account-name', 'account-slug', 'app-name', 'app-slug']) typed.push(await page.getByTestId(`signup-${field}`).inputValue());
  return typed;
};

/** Assert that the form's fields and hints stay inside its card at a phone's width. */
async function assertFieldsStayInCard(page: Page): Promise<void> {
  const before = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 800 });
  const outside = await page.locator('.card').evaluate((card) => {
    const edge = card.getBoundingClientRect().right;
    return Array.from(card.querySelectorAll('input, p'))
      .filter((el) => el.getBoundingClientRect().right > edge)
      .map((el) => (el as HTMLInputElement).placeholder || el.textContent);
  });
  assert.deepEqual(outside, [], "these run past the signup card's edge at a phone's width");
  if (before) await page.setViewportSize(before);
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  // Fresh slug + fresh address per run: a deployed target's state is durable, so a fixed pair
  // replays an already-founded universe (409) down a branch this scenario is not covering.
  const universe = testSlug('signup');
  const appSlug = 'wish-list'; // made by the form from the app's name
  const galaxy = `${universe}.${appSlug}`;
  const person = uniqueTestEmail();
  const NICKNAME = 'Robin Newcomer';

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const platformHost = hostIn(vite.viteBaseUrl);
  const accountHost = hostIn(vite.scopeUrl(universe));
  const studioHost = hostIn(vite.scopeUrl(galaxy));
  /** A driver on `scope`, as whoever founded `account` in `page`'s browser. */
  const founderOn = async (page: Page, account: string, scope: string) => {
    const session = await sessionInBrowser(page, stack.baseUrl, account, scope);
    return connectDriver(stack, { scope, session, ...(scope === account ? {} : { Client: StudioClient }) });
  };
  /** The `_About` of `scope`, read as whoever founded `account` in `page`'s browser. */
  const aboutOf = async (page: Page, account: string, scope: string) => {
    const driver = await founderOn(page, account, scope);
    try {
      const about = await driver.client.resources.read('_About', ABOUT_ID);
      assert.ok(about, `${scope} must hold an _About`);
      return { name: (about.value as { name?: string }).name, claims: about.meta.recordedClaims, validFrom: about.meta.validFrom, sub: driver.sub };
    } finally {
      driver.dispose();
    }
  };
  /** Press the form's button and wait for `at` to say why it was refused. Everything typed must stay. */
  const refused = async (page: Page, at: string, why: string) => {
    const typed = await typedOn(page);
    await page.getByTestId('signup-submit').click();
    await page.getByTestId(at).waitFor({ state: 'visible', timeout: 20_000 });
    assert.ok((await textOf(page, at))?.includes(why), `${at} must say ${JSON.stringify(why)}, says ${JSON.stringify(await textOf(page, at))}`);
    assert.deepEqual(await typedOn(page), typed, 'a refusal must keep everything typed');
  };

  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;
    const urls = urlsShown(page);

    // ── LIMBS 1 and 2: one email, one letter followed AS SENT, and the form ────────────────────
    const link = await signInByLetter(page, vite.viteBaseUrl, { email: person, testToken });
    await shows(page, 'signup-email', person);
    // The page has drawn its form, so an install made before its mount would be in the page by now.
    assert.equal(await page.locator('#lumenize-ui').count(), 0, 'the signup page must hold no toast list');
    console.error('  ✓ limb 1 — one email and the link\'s button led to the form, which shows whose account it will be');
    assert.ok(link.startsWith(vite.viteBaseUrl),
      `the emailed link must name the browsing origin as sent (got ${new URL(link).origin}, page is ${vite.viteBaseUrl})`);
    console.error('  ✓ limb 2 — the letter points at the origin being browsed; opened unmodified');

    // ── LIMB 3: the form, then the waiting page, then Studio ───────────────────────────────────
    await fillSignupForm(page, { nickname: NICKNAME, accountName: 'Northwind Traders', appName: 'Wish List' });
    assert.deepEqual(await typedOn(page), [NICKNAME, 'Northwind Traders', 'northwind-traders', 'Wish List', appSlug], 'each address must be made from its name');
    assert.equal(await textOf(page, 'signup-account-host'), hostIn(vite.scopeUrl('northwind-traders')), "the account's address, as the host it spells");
    // It holds a host by now, so a throw that left the field's last text in place would show that.
    await page.getByTestId('signup-account-slug').fill('north%wind');
    assert.equal(await textOf(page, 'signup-account-host'), 'Not a valid address', 'an address no host can spell must say so where its host would show');
    await page.getByTestId('signup-account-slug').fill(universe);
    await page.getByTestId('signup-account-name').fill('Northwind Trading');
    assert.equal(await page.getByTestId('signup-account-slug').inputValue(), universe, 'an address the person edited must not follow the name');
    await page.getByTestId('signup-account-name').fill('Northwind Traders');
    assert.deepEqual([await textOf(page, 'signup-account-host'), await textOf(page, 'signup-app-host')], [accountHost, studioHost], 'the form must show the host each address spells');
    await assertFieldsStayInCard(page);
    await captureArtifacts(inst, 'signup-form');
    await submitSignupForm(page, { universe, email: person });
    const waitBegan = Date.now();
    await page.waitForURL((u) => u.host === studioHost, { timeout: NEW_HOST_TIMEOUT_MS });
    console.log(`    the wait was ${Math.round((Date.now() - waitBegan) / 1000)} s`);
    assert.deepEqual(places(urls), [
      `${platformHost}/auth/login`, `${platformHost}/auth/magic-link`, `${platformHost}/auth/signup`, `${accountHost}/setup/${appSlug}`, `${studioHost}/`,
    ], 'the founder must go from the form to the waiting page to Studio, and nowhere else');
    await shows(page, 'studio-app-name', 'Wish List');
    await shows(page, 'studio-account-name', 'Northwind Traders');
    askedNothing(urls, "the founder's way to Studio");
    assert.equal(await page.locator('dialog').count(), 0, 'Studio must open no dialog');
    console.error(`  ✓ limb 3 — the form made each address from its name, and led to the waiting page and then ${galaxy}'s Studio, with nothing else asked`);

    // ── LIMB 14: each name is recorded under the founder ───────────────────────────────────────
    for (const [scope, name] of [[universe, 'Northwind Traders'], [galaxy, 'Wish List']] as const) {
      const about = await aboutOf(page, universe, scope);
      assert.equal(about.name, name, `${scope}'s name`);
      assert.deepEqual({ sub: about.claims?.sub, act: about.claims?.act }, { sub: about.sub, act: undefined }, `${scope}'s name must be recorded under the founder's own claims`);
    }
    console.error('  ✓ limb 14 — Studio shows both names, each recorded under the founder');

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
    // A refresh the waiting page had in flight when it left for Studio is aborted by that
    // navigation, not refused, and `sentFrom` names the page that sent it. So an abort counts only
    // when Studio's own page sent it, and every 401 counts wherever it was sent.
    const refusals = inst.failedRequests.filter(
      (r) => r.url.endsWith('/auth/refresh-token') && (r.status === 401 || r.status === 'failed')
        && !(r.errorText === 'net::ERR_ABORTED' && r.sentFrom && new URL(r.sentFrom).host !== studioHost),
    );
    assert.deepEqual(refusals, [],
      `the new galaxy's refresh was REFUSED — the form's cookie does not mint on its host: ${JSON.stringify(refusals)}`);
    assert.equal(await page.getByText('Your session expired').count(), 0,
      'a freshly-created app must not greet its creator with an expired session');
    console.error(`  ✓ limb 5 — Studio for ${galaxy} connected with a live session`);
    assert.equal(await page.locator('#lumenize-ui').count(), 1, "Studio's page must hold the toast list");
    console.error('  ✓ limb 17 — the signup page held no toast list, and Studio\'s page held one');

    // ── LIMB 6: a connected, empty thread shows its hint ───────────────────────────────────────
    await page.getByText('Connected. Describe the app you want to build.')
      .waitFor({ state: 'visible', timeout: 20_000 });
    console.error('  ✓ limb 6 — the empty thread shows its hint');

    // ── LIMB 7: the nickname typed on the form is the byline in the thread ────────────────────
    // The only end-to-end proof that the field reached the Profile: post a marker and read the name
    // off its own bubble. Reds if the form's answer stops writing it (the byline falls back to
    // "Someone"), which no assertion on the form itself could see.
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
    await myChat.getByTestId('chat-byline').getByText(NICKNAME).first()
      .waitFor({ state: 'visible', timeout: 20_000 });
    console.error('  ✓ limb 7 — the composer posts on Enter alone, the dot of the line for a turn at work pulses, and the nickname from the form is the byline');
    const created = await captureArtifacts(inst, 'signup-to-first-app-studio');

    // ── LIMB 8: the profile editor renames the byline LIVE ────────────────────────────────────
    // The avatar menu is the only way to change these after signup, and the payoff is that a save
    // lands on the SUBSCRIPTION: the byline on the message posted above re-renders with no reload.
    // That mechanism is what the deleted completion modal's back-fill limb used to assert, so this
    // is where that coverage now lives.
    const RENAMED = 'Robin Renamed';
    await page.locator('button[title="Menu"]').click();

    // ── LIMB 16: the menu's icons draw: the mark on Lumenize home, and an icon at its class's size ────────────────────────────────
    const mark = page.getByTestId('menu-home').locator('img');
    await mark.waitFor({ state: 'visible', timeout: 10_000 });
    assert.ok(await mark.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth > 0, () => false)), "Lumenize's mark must load");
    const emailsIcon = page.getByTestId('menu-emails').locator('svg');
    await emailsIcon.waitFor({ state: 'visible', timeout: 10_000 });
    const iconClass = (await emailsIcon.getAttribute('class')) ?? '';
    assert.ok(iconClass.split(/\s+/).includes('size-4'), `the Email addresses icon must carry size-4, got class="${iconClass}"`);
    const iconBox = await emailsIcon.boundingBox();
    assert.deepEqual(iconBox && { width: iconBox.width, height: iconBox.height }, { width: 16, height: 16 },
      'the Email addresses icon must be drawn 16 by 16 CSS pixels, the size size-4 gives it');
    assert.ok(await emailsIcon.locator('path').count() > 0, "the Email addresses icon's <svg> must hold Lucide's paths");
    console.error('  ✓ limb 16 — the avatar menu\'s mark loads, and its Email addresses icon is an <svg> with paths, carrying size-4, drawn 16×16');

    await page.getByTestId('menu-profile').click();
    const nicknameField = page.getByTestId('profile-nickname');
    await nicknameField.waitFor({ state: 'visible', timeout: 20_000 });
    assert.equal(await page.locator('dialog').count(), 1, "an open form must be a dialog, which limb 3's count of none rests on");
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
    await myChat.getByTestId('chat-byline').getByText(RENAMED).first()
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
    await page.locator('button[title="Menu"]').click();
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

    // ── LIMBS 4, 10 and 9: the account's page ──────────────────────────────────────────────────
    const appRow = page.locator(`[data-testid="universe-app"][data-scope="${galaxy}"]`);
    await page.goto(`${vite.scopeUrl(universe)}/`, { waitUntil: 'domcontentloaded' });
    try {
      await appRow.waitFor({ state: 'visible', timeout: 30_000 });
    } catch (e) {
      await captureArtifacts(inst, 'signup-universe-list-failed');
      throw e;
    }
    await shows(page, 'universe-name', 'Northwind Traders');
    assert.equal(await page.locator('dialog.modal[open]').count(), 0, 'an account with its first app must open on the list, interrupted by no dialog');
    // A move that starts once the list has shown would pass a single read of the URL, so wait for one.
    const movedOn = await page.waitForURL((u) => u.host !== accountHost, { timeout: 3_000 }).then(() => true, () => false);
    assert.equal(movedOn, false, 'no page may move the founder on from the account page by itself');
    console.error("  ✓ limb 4 — the account's page shows its name and lists the first app, unblocked");

    // Flavour B is a list with Create one click away. An auto-open here means the modal fired off a
    // not-yet-loaded app list, which every returning visit would then reproduce.
    assert.equal(await page.getByTestId('create-name').isVisible(), false,
      'an account that already has apps must open on the LIST — the create form is behind the button');
    console.error('  ✓ limb 10 — the page opens on the list, not the create form');

    const revisit = await captureArtifacts(inst, 'signup-to-first-app-universe');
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
      assert.equal(await page.locator('dialog').count(), 1, "the account page's open form must be a dialog, which limb 19's count of none rests on");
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
      assert.deepEqual(urls.filter((u) => u.host === countsHost && u.searchParams.has('about')).map(String), [],
        "the new app's Studio must not ask for the name the form wrote");
      assert.ok(shown, `the new app's Studio must show the name the form wrote, shows ${JSON.stringify(await page.getByTestId('studio-app-name').first().textContent())}`);
      assert.equal(await page.getByTestId('about-name').isVisible(), false, "the new app's Studio must not show its form");
    }
    console.error('  ✓ limb 15 — Galaxy create derived inventory-counts from "Inventory Counts", and the new Studio shows the name without asking');

    // ── LIMB 18: refusals, on one form that is never retyped ───────────────────────────────────
    const invited = uniqueTestEmail();
    const other = uniqueTestEmail();
    const harbor = testSlug('harbor');
    const second = await (await browser.newContext()).newPage();
    {
      await openSignupForm(second, vite.viteBaseUrl, { email: invited, testToken });
      await fillSignupForm(second, { nickname: 'Harper', accountName: 'Harbor Books', slug: 'harbor--books', appName: 'Reading Room' });
      await refused(second, 'signup-account-slug-error', 'An address has up to 30 lowercase letters, numbers and single hyphens');

      // The first founder invites this person while their form is open.
      const founder = await founderOn(page, universe, universe);
      try {
        await letterLink(testToken, invited, () => founder.client.invite(universe, [{ email: invited }]));
      } finally {
        founder.dispose();
      }
      await second.getByTestId('signup-account-slug').fill(universe);
      await refused(second, 'signup-account-slug-error', 'Someone else already has that address. Choose another.');
      assert.equal((await second.context().cookies()).some((c) => c.name === refreshCookieName(universe)), false,
        'an invited member must not be signed in to the account by typing its address');
      await second.getByTestId('signup-account-slug').fill(harbor);

      const tab = await second.context().newPage();
      await openSignupForm(tab, vite.viteBaseUrl, { email: other, testToken });
      await tab.close();
      await refused(second, 'signup-refusal', `This page was for ${invited}, and you've since opened a link for another email.`);
      const typed = await typedOn(second);
      await second.getByTestId('signup-continue-as').click();
      await shows(second, 'signup-email', other);
      assert.deepEqual(await typedOn(second), typed, 'everything typed must be kept');
    }
    console.error('  ✓ limb 18 — each refusal said why and kept everything typed, and the form went on as the email whose link was opened last');

    // ── LIMB 19: the page is closed as the form's answer arrives ───────────────────────────────
    {
      const app = `${harbor}.reading-room`;
      // The page's move to the waiting page is what its answer starts, so the page is closed on it.
      const leaving = new Promise<string>((resolve) => { void second.route((u) => u.pathname.startsWith('/setup/'), (route) => resolve(route.request().url())); });
      await submitSignupForm(second, { universe: harbor, email: other });
      assert.equal(await leaving, `${vite.scopeUrl(harbor)}/setup/reading-room`, 'the answer must lead to the waiting page');
      const later = await second.context().newPage();
      await second.close();
      const shown = urlsShown(later);
      await later.goto(`${vite.scopeUrl(harbor)}/`, { waitUntil: 'domcontentloaded' });
      await shows(later, 'universe-name', 'Harbor Books');
      assert.equal(await later.locator('dialog').count(), 0, "the account's page must ask for no name");
      await waitForHost(vite.scopeUrl(app));
      await later.goto(`${vite.scopeUrl(app)}/`, { waitUntil: 'domcontentloaded' });
      await shows(later, 'studio-app-name', 'Reading Room');
      await shows(later, 'studio-account-name', 'Harbor Books');
      assert.equal(await later.locator('dialog').count(), 0, 'Studio must ask for no name');
      askedNothing(shown, 'after the page was closed');
      const about = await aboutOf(later, harbor, harbor);
      assert.deepEqual([about.name, about.claims?.sub], ['Harbor Books', about.sub], 'the name must be stored under its founder');
      await later.context().close();
    }
    console.error("  ✓ limb 19 — with the page closed on the form's answer, the account's page and Studio showed the names typed and asked for none");

    // ── LIMB 20: the waiting page's socket stalls with its names unsaved ────────────────────────
    if (LOCAL) {
      const stalled = testSlug('stall');
      const app = `${stalled}.stock-take`;
      const third = await (await browser.newContext()).newPage();
      const email = uniqueTestEmail();
      await openSignupForm(third, vite.viteBaseUrl, { email, testToken });
      await fillSignupForm(third, { nickname: 'Sam', accountName: 'Stalled Supplies', slug: stalled, appName: 'Stock Take' });
      const shown = urlsShown(third);
      // Neither `_About` holds a name yet, so the first frame with the account's is the answer to
      // "is one held". The page saves it only once the stall is over, and by then the second tab has.
      const STALL_MS = 12_000;
      const hold = await holdFrames(third, { stall: (f) => f.includes('Stalled Supplies'), stallMs: STALL_MS });
      await submitSignupForm(third, { universe: stalled, email });
      await until(() => hold.held, (held) => held > 0, 'the held name to reach the stalled socket', 30_000);

      const tab = await third.context().newPage();
      await tab.goto(`${vite.scopeUrl(stalled)}/`, { waitUntil: 'domcontentloaded' });
      await shows(tab, 'universe-name', 'Stalled Supplies');
      const theirs = await aboutOf(tab, stalled, stalled);
      assert.equal(theirs.name, 'Stalled Supplies', "the second tab must have saved the account's name");
      await third.getByTestId('setup-ready').waitFor({ state: 'visible', timeout: 10_000 });
      await third.waitForTimeout(1_000); // time for a move that should not be made
      assert.equal(third.url(), `${vite.scopeUrl(stalled)}/setup/stock-take`, 'the page must stay while a name is unsaved, though the app is ready');
      assert.equal(hold.releasedBy, undefined, `all of that must happen while the socket is stalled: ${JSON.stringify(hold.seen)}`);

      await third.waitForURL((u) => u.host === hostIn(vite.scopeUrl(app)), { timeout: 30_000 });
      assertStalled(hold, STALL_MS); // so the page left only once its frames came through
      await shows(third, 'studio-account-name', 'Stalled Supplies');
      await shows(third, 'studio-app-name', 'Stock Take');
      askedNothing(shown, 'the stalled page');
      assert.equal((await aboutOf(tab, stalled, stalled)).validFrom, theirs.validFrom, "the page's own save must have been refused, not written over the second tab's");
      await third.context().close();
      console.error("  ✓ limb 20 — with its socket stalled the waiting page stayed though the app was ready, and kept the account's name a second tab had saved");
    } else {
      console.error('  – limb 20 skipped here, since it makes its own wait');
    }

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
