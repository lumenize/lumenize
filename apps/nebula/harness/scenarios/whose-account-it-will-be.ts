/**
 * **The signup form always shows whose account it will be, and founds it for no one else.**
 *
 * One browser can be signed in as two people, and can hold a proof of a third email from a link
 * opened in another tab. So the form has to say whose account it is about to found, the last thing the
 * person did has to decide that, and changing it must sign nobody out.
 *
 * The cast: **Robin** founds an account in browser X. Robin invites **Lee** to its app, and Lee joins
 * in browser Z. Both are real mailboxes.
 *
 * Limbs, each isolated (`live.md` — per limb):
 *
 *  1. **Someone invited to an app is told what Lumenize is, and founds with the email they joined
 *     by.** Lee, who has no account, presses "New account" on Home and reads the pitch's heading
 *     above a form for Lee. *Reds if the heading follows whether the page has a proof of an email
 *     rather than whether that email has an account.*
 *  2. **Robin founds a second account from Home, with no letter, and stays signed in to the first.**
 *     The form names the account Robin has. Afterwards the tab on that account refreshes to the same
 *     `sub`. *Reds if Home's press leads to a page that asks for the email again, if the form does
 *     not say what the person already has, or if founding signs the browser in as anyone else.*
 *  3. **Opening a signup link decides whose form the browser shows, though somebody else is signed in
 *     there.** Lee's link, opened in X beside Robin's session, shows Lee's form. *Reds if the page asks
 *     who is signed in before it asks whose proof it holds.*
 *  4. **A form for one email founds nothing for another.** Robin's form, open since before limb 3,
 *     says whose page it was, and neither person gains an account. *Reds if the form stops sending
 *     the email it shows, or the server stops comparing it.*
 *  5. **With two emails signed in, the page lists both and picks neither.** Lee signs in to X as well
 *     and "New account" is pressed there, with Lee's proof still held. *Reds if the press keeps a
 *     proof the browser held, or if the page uses whichever session comes first.*
 *  6. **"Use a different email" goes back to the email field and signs nobody out.** The proof is
 *     gone, so loading the page again asks too. A tab on each account refreshes to the `sub` it had.
 *     *Reds if the button only hides the form, or if it ends a session.*
 *  7. **A signup link opens no account that exists.** In a browser signed in to nothing, Robin's link
 *     gives a proof of the email and no session, and the form names both of Robin's accounts. *Reds
 *     if trading the link signs its holder in, as a sign-in link does.*
 *
 * `needsContainer = false` — auth, Home and Studio's shell only.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { SIGNUP_TICKET_COOKIE } from '@lumenize/mesh/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import {
  launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser, openSignupForm, fillSignupForm, submitSignupForm,
  acceptInviteInBrowser, letterLink, noLetterDuring, offeredEmails, sessionInBrowser, signInByLetter, textOf, shows,
} from '../lib/browser';
import { refreshCookieName } from '../../test/lib/email-login';

export const needsContainer = false;

const NEW_HEADING = 'Build the app you wish existed';
const ANOTHER_HEADING = 'Create a new account';

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const [first, second, lees, never] = ['wa', 'wb', 'wl', 'wn'].map((p) => testSlug(p));
  const [robin, lee] = [uniqueTestEmail(), uniqueTestEmail()];

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const origin = vite.viteBaseUrl;
  const hostOf = (account: string) => new URL(vite.scopeUrl(account)).host;
  /** The person the page `tab` shows refreshes as, asked as its own Client asks. */
  const subAt = (tab: Page) => tab.evaluate(async (route) => {
    const res = await fetch(route, { method: 'POST', credentials: 'include' });
    return res.ok ? (await res.json() as { sub: string }).sub : `refused ${res.status}`;
  }, `${origin}/auth/refresh-token`);
  const cookieNames = async (tab: Page) => (await tab.context().cookies()).map((c) => c.name).sort();
  /** Press Home's "New account" in the browser of `tab`. */
  const newAccountFromHome = async (tab: Page) => {
    await tab.goto(`${origin}/home`, { waitUntil: 'domcontentloaded' });
    await tab.getByTestId('home-create-account').click();
    await tab.waitForURL((u) => u.pathname === '/auth/signup', { timeout: 30_000 });
  };
  /** Everything Home's summary says of the people signed in to the browser of `tab`, as text. */
  const summaryOf = (tab: Page) => tab.evaluate(async () => (await fetch('/auth/home-summary', { method: 'POST' })).text());

  try {
    // Robin's first account in X, and Lee, invited to its app, in Z.
    const inst = await instrumentedPage(browser);
    await signUpInBrowser(inst, origin, { universe: first, appSlug: 'crm', email: robin, nickname: 'Robin', testToken });
    const robinsTab = inst.page;
    const x = robinsTab.context();
    const robinsSub = await subAt(robinsTab);
    // Connected through the address the pages are served from, which is the one the invite's link names.
    const owner = await connectDriver({ ...stack, baseUrl: origin }, { scope: first, session: await sessionInBrowser(robinsTab, origin, first, first) });
    let invite: string;
    try {
      invite = await letterLink(testToken, lee, () => owner.client.invite(`${first}.crm`, [{ email: lee }]));
    } finally {
      owner.dispose();
    }
    const z = await acceptInviteInBrowser(browser, invite, 'Lee', vite.scopeUrl(`${first}.crm`));

    // ── LIMB 1: somebody invited to an app, who has no account ─────────────────────────────────
    await newAccountFromHome(z);
    await shows(z, 'signup-email', lee);
    assert.equal(await textOf(z, 'signup-heading'), NEW_HEADING, 'someone with no account must be told what Lumenize is for');
    assert.ok(await z.getByTestId('signup-pitch').isVisible(), 'the pitch must stand under the heading');
    assert.equal(await z.getByTestId('signup-has-account').count(), 0, "an app somebody was invited to is no account of theirs");
    await fillSignupForm(z, { nickname: 'Lee', accountName: 'Lee and Co', slug: lees, appName: 'Orders' });
    await submitSignupForm(z, { universe: lees, email: lee });
    await z.waitForURL((u) => u.origin === vite.scopeUrl(`${lees}.orders`), { timeout: NEW_HOST_TIMEOUT_MS });
    const leesSub = await subAt(z);
    await z.context().close();
    console.error('  ✓ limb 1 — someone invited to an app read the pitch above their own form, and founded with the email they joined by');

    // ── LIMB 2: a second account, from Home, with no letter ────────────────────────────────────
    const tab = await x.newPage();
    await noLetterDuring(testToken, robin, async () => {
      await newAccountFromHome(tab);
      await shows(tab, 'signup-email', robin);
      assert.equal(await textOf(tab, 'signup-heading'), ANOTHER_HEADING);
      assert.equal(await textOf(tab, 'signup-has-account'), `You already have ${hostOf(first)}.`);
      await fillSignupForm(tab, { nickname: 'Robin', accountName: 'Second Shop', slug: second, appName: 'Till' });
      await submitSignupForm(tab, { universe: second, email: robin });
      await tab.waitForURL((u) => u.origin === vite.scopeUrl(`${second}.till`), { timeout: NEW_HOST_TIMEOUT_MS });
    });
    assert.equal(await subAt(robinsTab), robinsSub, "the first account's tab must still refresh as the person it did");
    console.error("  ✓ limb 2 — Home led straight to a form naming the account Robin has; the second was founded with no letter, and the first account's tab is still Robin's");

    // ── LIMB 3: a link opened beside somebody else's session ───────────────────────────────────
    await newAccountFromHome(tab);
    await shows(tab, 'signup-email', robin);
    await fillSignupForm(tab, { nickname: 'Robin', accountName: 'Never Founded', slug: never, appName: 'Nothing' });
    const elsewhere = await (await browser.newContext()).newPage();
    const link = await openSignupForm(elsewhere, origin, { email: lee, testToken });
    await elsewhere.context().close();
    const opened = await x.newPage();
    await opened.goto(link, { waitUntil: 'domcontentloaded' });
    await shows(opened, 'signup-email', lee);
    assert.equal(await textOf(opened, 'signup-has-account'), `You already have ${hostOf(lees)}.`);
    console.error("  ✓ limb 3 — Lee's link showed Lee's form in a browser signed in as Robin");

    // ── LIMB 4: the form that was open before it ───────────────────────────────────────────────
    await tab.getByTestId('signup-submit').click();
    await tab.getByTestId('signup-refusal').waitFor({ state: 'visible', timeout: 20_000 });
    assert.ok((await textOf(tab, 'signup-refusal'))?.startsWith(`This page was for ${robin}, and you've since opened a link for another email.`),
      `the form must say whose page it was, says ${JSON.stringify(await textOf(tab, 'signup-refusal'))}`);
    await opened.reload({ waitUntil: 'domcontentloaded' });
    await shows(opened, 'signup-email', lee);
    assert.equal(await textOf(opened, 'signup-has-account'), `You already have ${hostOf(lees)}.`, 'the refused form must found nothing for Lee');
    await opened.close();
    const robins = await summaryOf(tab);
    assert.ok(robins.includes(`"${second}"`), `the summary must list what Robin founded — the positive control: ${robins}`);
    assert.ok(!robins.includes(never), `the refused form must found nothing for Robin: ${robins}`);
    console.error("  ✓ limb 4 — Robin's form said whose page it was, and neither person gained an account");

    // ── LIMB 5: two people signed in ───────────────────────────────────────────────────────────
    const leesTab = await x.newPage();
    await signInByLetter(leesTab, origin, { email: lee, testToken });
    await leesTab.waitForURL((u) => u.pathname !== '/auth/magic-link', { timeout: 30_000 });
    await leesTab.goto(`${vite.scopeUrl(lees)}/`, { waitUntil: 'domcontentloaded' });
    await shows(leesTab, 'universe-name', 'Lee and Co');
    const signedIn = (await cookieNames(tab)).filter((name) => name !== SIGNUP_TICKET_COOKIE);
    for (const account of [first, second, lees]) assert.ok(signedIn.includes(refreshCookieName(account)), `X must be signed in to ${account}`);
    assert.ok((await cookieNames(tab)).includes(SIGNUP_TICKET_COOKIE), "Lee's proof must still be held, for the press to drop");

    await newAccountFromHome(tab);
    await tab.getByTestId('signup-signed-in').first().waitFor({ state: 'visible', timeout: 30_000 });
    assert.deepEqual(await offeredEmails(tab), [lee, robin].sort(), 'the page must list each email signed in here');
    assert.equal(await tab.getByTestId('signup-email').count(), 0, 'with two people signed in the page must pick neither');
    console.error('  ✓ limb 5 — with two people signed in, "New account" dropped the proof it held and the page listed both, picking neither');

    // ── LIMB 6: another email, with everybody still signed in ──────────────────────────────────
    await tab.locator(`[data-testid="signup-signed-in"][data-email="${lee}"]`).click();
    await shows(tab, 'signup-email', lee);
    assert.ok((await cookieNames(tab)).includes(SIGNUP_TICKET_COOKIE), 'the press must have given a proof — the positive control');
    await tab.getByTestId('signup-another-email').click();
    const field = tab.getByPlaceholder('you@example.com');
    for (const moment of ['after the press', 'after loading the page again']) {
      await field.waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(await tab.getByTestId('signup-email').count(), 0, `${moment} the page must show nobody's form`);
      assert.deepEqual(await offeredEmails(tab), [lee, robin].sort(), `${moment} the emails signed in here must be listed above the field`);
      assert.deepEqual(await cookieNames(tab), signedIn, `${moment} the browser must hold every session it did, and no proof`);
      await tab.reload({ waitUntil: 'domcontentloaded' });
    }
    assert.deepEqual([await subAt(robinsTab), await subAt(leesTab)], [robinsSub, leesSub], "each account's tab must still refresh as the person it did");
    console.error("  ✓ limb 6 — \"Use a different email\" went back to the field for good, and each account's tab is still its founder's");

    // ── LIMB 7: a founder's own link, where nobody is signed in ─────────────────────────────────
    const y = await (await browser.newContext()).newPage();
    await openSignupForm(y, origin, { email: robin, testToken });
    assert.deepEqual(await cookieNames(y), [SIGNUP_TICKET_COOKIE], 'a signup link must give a proof of the email and sign nobody in');
    assert.deepEqual(await y.getByTestId('signup-has-account').locator('a').allInnerTexts().then((all) => all.sort()), [hostOf(first), hostOf(second)].sort(),
      "the form must name each account Robin founded");
    console.error("  ✓ limb 7 — Robin's signup link signed nobody in, and the form named both of Robin's accounts");
  } finally {
    await browser.close().catch(() => {});
    await vite.close().catch(() => {});
  }
}
