/**
 * **Someone who never asked for our letter can say so, and whoever typed their email can do nothing more
 * with it.**
 *
 * Anyone can type anyone's email into the signup or login page, or into a claim of a tenant. Each letter
 * those send says "If you didn't ask for this, you can ignore it, or tell us", and the link opens a page
 * with one button. Each person here is a real mailbox, and each page a real browser of its own.
 *
 * Limbs, each isolated (`live.md` — per limb):
 *
 *  1. **Opening the page reports nothing.** With the page open, the signup link in the same letter still
 *     opens on its form, in the stranger's browser. *Reds if the page reports as it loads, as a mail
 *     system that opens links would make it do.*
 *  2. **The button stops the link, and the proof the stranger already holds.** The form open in the
 *     stranger's browser founds nothing, and the link opens no form in another. *Reds if a report
 *     leaves the email's tickets, or its unused links.*
 *  3. **The Worker logs it once, as an error.** The line names the email, what the link was for, when it
 *     was asked for and that nobody had used it. It holds no token and no URL. The same letter's page
 *     pressed again says the same and logs nothing more. *Reds if the line is logged for every press, or
 *     below error level, which Workers Issues does not show.*
 *  4. **The form says it too, while it holds the link it was opened with.** The link beside the email
 *     opens the same page, whose token stays in neither the address bar nor the history. After a reload
 *     of the form, only the letter has it. *Reds if the form keeps offering what it no longer holds.*
 *  5. **A sign-in letter carries the line and an invitation does not, and a report leaves the
 *     invitation working.** *Reds if the invitation offers it, or if a report cancels every link the
 *     email holds.*
 *  6. **For a link that was used, the page says to sign in and log out on every device.** Signing in
 *     from there opens the logout page with every device chosen. *Reds if the page says that the link
 *     can no longer be used by anyone, while the session it began goes on.*
 *
 * `needsContainer = false` — auth and its pages only.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { inviteViaMesh, readDevVar } from '../lib/harness';
import { asSharedOwner } from '../lib/shared-app';
import { testSlug } from '../lib/test-scopes';
import { debugLines, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import {
  acceptInviteInBrowser, askForLink, assertTokenGone, bootStudioVite, fillSignupForm, freshPage, launchChromium, letterLink, letterTo,
  linkIn, openSignupForm, shows, textOf, type Letter,
} from '../lib/browser';

export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula-auth.worker.report,nebula-auth.Registry.signup' };

const STOPPED = 'That link no longer works, and nobody can use it to get into Lumenize as you. If you did want an account, sign up here.';
const USED = "That link was already used. If that wasn't you, sign in, then log out on every device.";

/** The link in `letter` that reports it, for a letter that has one. */
const reportLinkIn = (letter: Letter): string | undefined =>
  /href="([^"]*\/auth\/report\?[^"]*)"/.exec(letter.html ?? '')?.[1].replace(/&amp;/g, '&');

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const origin = vite.viteBaseUrl;
  const askedFrom = async (path: '/auth/signup' | '/auth/login', email: string): Promise<Letter> => {
    const page = await freshPage(browser, `${origin}${path}`);
    const letter = await letterTo(testToken, email, () => askForLink(page, email));
    await page.context().close();
    return letter;
  };
  const press = async (page: Page, says: 'report-done' | 'report-used', words: string) => {
    await page.getByTestId('report-confirm').click();
    await page.getByTestId(says).waitFor({ state: 'visible', timeout: 20_000 });
    assert.equal(await textOf(page, says), words);
  };
  const linkIsDead = async (link: string) => {
    const page = await freshPage(browser, link);
    await page.getByTestId('signup-dead-link').waitFor({ state: 'visible', timeout: 30_000 });
    await page.context().close();
  };
  try {
    const person = uniqueTestEmail();
    const before = Date.now();
    const letter = await askedFrom('/auth/signup', person);
    const link = linkIn(letter);
    const reportLink = reportLinkIn(letter);
    assert.ok(reportLink, 'the signup letter must offer a way to say nobody asked for it');
    const token = new URL(reportLink).searchParams.get('token');
    assert.ok(token, "the letter's report link must carry the link's token");

    // ── LIMB 1: opening the page reports nothing ───────────────────────────────────────────────
    const theirs = await freshPage(browser, reportLink);
    await theirs.getByTestId('report-confirm').waitFor({ state: 'visible', timeout: 30_000 });
    const stranger = await freshPage(browser, link);
    await shows(stranger, 'signup-email', person);
    console.error('  ✓ limb 1 — with the report page open, the signup link still opened on its form');

    // ── LIMB 2: the button stops the link, and the ticket the stranger's browser holds ─────────
    await fillSignupForm(stranger, { nickname: 'Stranger', accountName: 'Not Theirs', slug: testSlug('rep'), appName: 'Nothing' });
    await press(theirs, 'report-done', STOPPED);
    await stranger.getByTestId('signup-submit').click();
    await stranger.getByTestId('signup-refusal').waitFor({ state: 'visible', timeout: 20_000 });
    assert.match(await textOf(stranger, 'signup-refusal') ?? '', /^Your account may already exist\./, 'the stranger must be told their proof is gone');
    await stranger.context().close();
    await linkIsDead(link);
    console.error("  ✓ limb 2 — the button stopped the link, and the form open in the stranger's browser founded nothing");

    // ── LIMB 3: one error, once ────────────────────────────────────────────────────────────────
    const again = await freshPage(browser, reportLink);
    await press(again, 'report-done', STOPPED);
    // The next limb's form, opened now: its ticket is a line logged after the second press, so by the
    // time that line is in, a second report would be too.
    const page = await (await browser.newContext()).newPage();
    const email = uniqueTestEmail();
    const formLink = await openSignupForm(page, origin, { email, testToken });
    const reports = (all: DebugLine[]) => all.filter((l) => l.namespace === 'nebula-auth.worker.report' && l.data.email === person);
    await waitForDebugLines(stack, (all) => reports(all).length > 0
      && all.some((l) => l.namespace === 'nebula-auth.Registry.signup.ticketIssued' && l.data.email === email), "the report being logged, and then the next form's ticket");
    await settleForAbsence();
    // Counted by when each was logged: a deployed capture can hold one line twice.
    const said = [...new Map(reports(debugLines(stack.logs())).map((l) => [l.at, l])).values()];
    assert.equal(said.length, 1, `two presses must be logged once: ${JSON.stringify(said)}`);
    const [{ level, data }] = said;
    assert.equal(level, 'error', 'a report must be logged at error level, which is what shows in Workers Issues');
    const { askedAt, ...rest } = data;
    assert.deepEqual(rest, { email: person, purpose: 'signup', state: 'unused' }, 'the line must say whose link it was, what for, and that nobody used it');
    assert.ok(Math.abs(Date.parse(askedAt) - before) < 120_000, `the line must say when the link was asked for: ${askedAt}`);
    assert.doesNotMatch(JSON.stringify(said), new RegExp(`${token}|https?:`), 'the line must hold no token and no URL');
    await again.context().close();
    await theirs.context().close();
    console.error('  ✓ limb 3 — two presses logged one error, which names the email and holds no token');

    // ── LIMB 4: the form's own way to say it ───────────────────────────────────────────────────
    {
      const offer = page.getByTestId('signup-report');
      await offer.waitFor({ state: 'visible', timeout: 20_000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await shows(page, 'signup-email', email);
      assert.equal(await offer.count(), 0, 'a reloaded form no longer holds its link, so it must not offer to report it');

      await page.goto(formLink, { waitUntil: 'domcontentloaded' });
      await offer.click();
      await page.getByTestId('report-confirm').waitFor({ state: 'visible', timeout: 30_000 });
      await assertTokenGone(page, new URL(formLink).searchParams.get('token')!);
      await press(page, 'report-done', STOPPED);
      await linkIsDead(formLink);
      await page.context().close();
      console.error('  ✓ limb 4 — the form led to the same page while it held its link, and not after a reload');
    }

    // ── LIMB 5: an invitation is not a stranger's letter ───────────────────────────────────────
    const { app, session } = await asSharedOwner(stack, testToken);
    const member = uniqueTestEmail();
    const invitation = await letterTo(testToken, member, () => inviteViaMesh(
      stack, session, app.galaxy, [{ email: member }], 'Dana Okonkwo', { scopeUrl: vite.scopeUrl, platformOrigin: origin }));
    const signIn = await askedFrom('/auth/login', member);
    const signInReport = reportLinkIn(signIn);
    assert.ok(signInReport, 'a sign-in letter must offer a way to say nobody asked for it');
    assert.equal(reportLinkIn(invitation), undefined, 'an invitation must not offer it, since a member sent it');
    assert.doesNotMatch(invitation.html ?? '', /ask for this/, 'nor say that nobody may have asked for it');
    const reporter = await freshPage(browser, signInReport);
    await press(reporter, 'report-done', STOPPED);
    await reporter.context().close();
    const stopped = await freshPage(browser, linkIn(signIn));
    await stopped.getByTestId('link-invalid').waitFor({ state: 'visible', timeout: 30_000 });
    await stopped.context().close();
    const joined = await acceptInviteInBrowser(browser, linkIn(invitation), 'Noor', vite.scopeUrl(app.galaxy));
    await joined.context().close();
    console.error("  ✓ limb 5 — a sign-in letter's link was stopped, and the invitation to the same email still let its member in");

    // ── LIMB 6: the link was used ──────────────────────────────────────────────────────────────
    const used = await askedFrom('/auth/login', member);
    const signedIn = await freshPage(browser, linkIn(used));
    await signedIn.getByTestId('link-continue').click();
    await signedIn.waitForURL((u) => u.pathname !== '/auth/magic-link', { timeout: 60_000 });
    const tooLate = await freshPage(browser, reportLinkIn(used)!);
    await press(tooLate, 'report-used', USED);
    await tooLate.getByTestId('report-used').getByRole('link', { name: 'sign in' }).click();
    await tooLate.waitForURL((u) => u.pathname === '/auth/login', { timeout: 30_000 });
    await tooLate.goto(await letterLink(testToken, member, () => askForLink(tooLate, member)), { waitUntil: 'domcontentloaded' });
    await tooLate.getByTestId('link-continue').click();
    const everyDevice = tooLate.getByTestId('logout-everywhere');
    await everyDevice.waitFor({ state: 'visible', timeout: 30_000 });
    assert.equal(await everyDevice.isChecked(), true, 'the logout page must come with every device chosen');
    console.error('  ✓ limb 6 — for a used link the page said to sign in, which led to logging out on every device');
  } finally {
    await vite.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
