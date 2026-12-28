/**
 * **A brand-new person spends ONE email, whichever page they start on, and it changes nothing until
 * they send the form.**
 *
 * There are two ways to start, and each costs one letter:
 *
 *  - **The signup page.** Someone who says they are new types their email there. The letter's link
 *    opens the form that founds an account, straight away.
 *  - **The login page.** Someone who does not say so types their email there. They prove their
 *    mailbox and turn out to have nothing to enter, so the link's Continue sends them to the same form.
 *
 * ⚠️ **"One email" is asserted by COUNTING REAL MAIL, which only a real run can do.** In-lane there
 * is no mailbox to count — a test reads a link out of a response body, so a second send would be
 * invisible. Here each way in listens for a SECOND letter from before the form is sent until well after
 * it is answered, and asserts none comes. That is the assertion; the rest is setup.
 *
 * Limbs, each isolated (`live.md` — per limb). A number once given is never used again; 1, 2, 3 and 7
 * were for a sign-up that wrote the account before its email was proved:
 *
 *  8. **The signup letter's link opens on the form, and its token stays nowhere.** The token is out of
 *     the address bar and of every entry in the browser's history, and loading the page again keeps
 *     the form. *Reds if the page keeps its token, or pushes an entry rather than replacing one, or
 *     if a reload has only the URL to go by.*
 *  9. **Opening the link changes nothing, however often it is opened.** Two other browsers open it
 *     first, as a mail scanner would, and the person's then works. The email is proved, and the
 *     account and its membership written, once each and only after the last ticket. *Reds if a trade
 *     spends the link, or writes anything but a ticket.*
 * 10. **No second letter comes.** *Reds against any letter sent for a founded account.*
 * 11. **Once the account exists, the link says it no longer works.** The browser that is signed in is
 *     linked to its account, and another browser to the login page. *Reds if founding leaves the link
 *     working, or if the page guesses at an account for a browser that is not signed in.*
 *  4. **From the login page: a proved address with nothing to enter is sent to `/auth/signup` with a
 *     ticket.** *Reds against the ticket never being issued — the browser would arrive unable to
 *     found anything.*
 *  5. **From the login page: the form founds the account in ONE step and signs its founder in, with no
 *     second letter and no Accept.** *Reds against the form sending a link, or leaving the membership
 *     to be accepted afterwards.*
 *  6. **Both letters say Lumenize,** in their subject and body, and Nebula nowhere, since Nebula is a
 *     code name. *Reds if the sender's `appName` goes back to the code name.*
 *
 * `needsContainer = false` — auth only, never a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { SIGNUP_TICKET_COOKIE } from '@lumenize/mesh/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { debugLines, loggedAfter, newestLogged, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import {
  launchChromium, bootStudioVite, askForLink, assertTokenGone, fillSignupForm, submitSignupForm, letterTo, linkIn, noLetterDuring, shows, textOf, type Letter,
} from '../lib/browser';
import {
  refreshTokenForScope, requestMagicLink, setCookieHeaders, consumeLink, submitSignup, refreshFromPage, refreshCookie,
} from '../../test/lib/email-login';

export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula-auth.Registry.identity,nebula-auth.Registry.signup,nebula-auth.Registry.foundAccount' };

/** A letter names Lumenize, and never the code name. */
function namesLumenize(letter: Letter, which: string): void {
  assert.match(letter.subject ?? '', /Lumenize/, `the ${which} letter's subject must name Lumenize: ${letter.subject}`);
  assert.match(letter.html ?? '', /Lumenize/, `the ${which} letter's body must name Lumenize`);
  assert.doesNotMatch(`${letter.subject ?? ''} ${letter.html ?? ''} ${letter.text ?? ''}`, /Nebula/, `the ${which} letter must not name the code name`);
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const origin = vite.viteBaseUrl;
  try {
    // ══ FROM THE SIGNUP PAGE ═════════════════════════════════════════════════════════════════════
    {
      const person = uniqueTestEmail();
      const universe = testSlug('one');
      const page = await (await browser.newContext()).newPage();
      /** Open the link as it was sent, and wait for the form to say whose account it will be. */
      const opensOnForm = async (tab: Page) => {
        await tab.goto(link, { waitUntil: 'domcontentloaded' });
        await shows(tab, 'signup-email', person);
      };

      await page.goto(`${origin}/auth/signup`, { waitUntil: 'domcontentloaded' });
      const letter = await letterTo(testToken, person, () => askForLink(page, person));
      namesLumenize(letter, 'signup');
      const link = linkIn(letter);
      const token = new URL(link).searchParams.get('token');
      assert.ok(token, "the letter's link must carry a token");

      for (let i = 0; i < 2; i++) {
        const scanner = await (await browser.newContext()).newPage();
        await opensOnForm(scanner);
        await scanner.context().close();
      }

      // ── LIMB 8: straight onto the form, and the token stays nowhere ──────────────────────────────
      await opensOnForm(page);
      await assertTokenGone(page, token);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await shows(page, 'signup-email', person);
      console.error('  ✓ limb 8 — one letter opened on the form, whose token is in neither the address bar nor the history; a reload kept it');

      // ── LIMBS 9 AND 10: only the form writes anything, and it sends nothing ──────────────────────
      await fillSignupForm(page, { nickname: 'Robin', accountName: 'Northwind Traders', slug: universe, appName: 'Orders' });
      await noLetterDuring(testToken, person, async () => {
        await submitSignupForm(page, { universe, email: person });
        await page.waitForURL((u) => u.origin === vite.scopeUrl(`${universe}.orders`), { timeout: NEW_HOST_TIMEOUT_MS });
      });
      console.error('  ✓ limb 10 — the form founded the account and sent no second letter');
      const TICKET = { namespace: 'nebula-auth.Registry.signup.ticketIssued', message: 'Signup ticket issued', times: 3 };
      const WRITES = [
        { namespace: 'nebula-auth.Registry.identity.mailboxProved', message: 'Mailbox proved', times: 1 },
        { namespace: 'nebula-auth.Registry.identity.minted', message: 'Membership minted', times: 1 },
        { namespace: 'nebula-auth.Registry.foundAccount', message: 'Account founded', times: 1 },
      ];
      /** Each line of `kind` about this person, once each by when it was logged: a deployed capture can hold one twice. */
      const said = (all: DebugLine[], { namespace, message }: typeof TICKET) => [...new Map(
        all.filter((l) => l.namespace === namespace && l.message === message && l.data.email === person).map((l) => [l.at, l])).values()];
      await waitForDebugLines(stack, (all) => [TICKET, ...WRITES].every((k) => said(all, k).length >= k.times), 'each opening giving a ticket, and the account being founded');
      await settleForAbsence(); // for a line more than there should be
      const lines = debugLines(stack.logs());
      const tickets = said(lines, TICKET);
      assert.equal(tickets.length, TICKET.times, `each opening must have given a ticket: ${JSON.stringify(tickets)}`);
      for (const kind of WRITES) {
        const once = said(lines, kind);
        assert.equal(once.length, kind.times, `${JSON.stringify(kind.message)} must be logged once: ${JSON.stringify(once)}`);
        assert.ok(loggedAfter(once[0]!, newestLogged(tickets)!), `${JSON.stringify(kind.message)} must come after the last opening of the link`);
      }
      console.error('  ✓ limb 9 — the link worked for a third browser, and nothing was proved or written until the form was sent');

      // ── LIMB 11: the link says it no longer works ──────────────────────────────────────────────
      const after = await page.context().newPage();
      await after.goto(link, { waitUntil: 'domcontentloaded' });
      await after.getByTestId('signup-dead-link').waitFor({ state: 'visible', timeout: 30_000 });
      const account = vite.scopeUrl(universe);
      assert.equal(await textOf(after, 'signup-dead-link'), `This link no longer works. You already have ${new URL(account).host}.`);
      assert.equal(await after.getByTestId('signup-account-link').getAttribute('href'), `${account}/`, 'the line must link to the account');
      const stranger = await (await browser.newContext()).newPage();
      await stranger.goto(link, { waitUntil: 'domcontentloaded' });
      await stranger.getByTestId('signup-dead-link').waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(await textOf(stranger, 'signup-dead-link'), 'This link no longer works. If you already signed up, sign in.');
      console.error('  ✓ limb 11 — the used link says so, with a link to the account where it is signed in and to the login page elsewhere');
      await stranger.context().close();
      await page.context().close();
    }

    // ══ FROM THE LOGIN PAGE ══════════════════════════════════════════════════════════════════════
    {
      const person = uniqueTestEmail();
      const universe = testSlug('fbk');

      // ── LIMB 4: a proved address with nothing to enter gets a ticket and the signup form ─────────
      const letter = await letterTo(testToken, person, () => requestMagicLink({ baseUrl: origin, email: person }));
      const clicked = await consumeLink(linkIn(letter));
      assert.equal(clicked.status, 200, `the Continue failed (${clicked.status})`);
      const { redirect } = await clicked.clone().json() as { redirect?: string };
      assert.equal(redirect, '/auth/signup', 'a proved address with no memberships must land on the signup form');
      const ticket = setCookieHeaders(clicked)
        .find((c) => c.startsWith(`${SIGNUP_TICKET_COOKIE}=`))?.split(';')[0].split('=')[1];
      assert.ok(ticket, 'no signup ticket was issued — the form would have no way to found anything');
      console.error('  ✓ limb 4 — from the login page: /auth/signup with a signup ticket');

      // ── LIMB 6: each letter says Lumenize, and never the code name ───────────────────────────────
      namesLumenize(letter, 'sign-in');
      console.error('  ✓ limb 6 — both letters name Lumenize and never Nebula');

      // ── LIMB 5: the ticket founds in one step, and no second letter is sent ──────────────────────
      const founded = await noLetterDuring(testToken, person, () => submitSignup(origin, clicked, { email: person, slug: universe, appSlug: 'first' }));
      assert.equal(founded.status, 200, `the signup form was refused (${founded.status}): ${await founded.clone().text()}`);
      const session = refreshTokenForScope(setCookieHeaders(founded), universe);
      assert.ok(session, 'the form set no session — the whole point is that it signs you in');
      const entered = await refreshFromPage(origin, universe, refreshCookie(universe, session));
      assert.equal(entered.status, 200, `the form's cookie must mint at once, with no Accept after it (${entered.status}): ${await entered.text()}`);

      console.error('  ✓ limb 5 — from the login page: founded and signed in on one email, no second letter');
    }
    console.error('  ── both ways in cost exactly one email');
  } finally {
    await vite.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
