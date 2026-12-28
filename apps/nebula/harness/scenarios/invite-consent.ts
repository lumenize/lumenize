/**
 * **An invitation is an offer, not an enrolment.**
 *
 * Loading a link someone mailed you proves nothing and agrees to nothing: the link opens a page on
 * the platform host whose lookup writes no state, so a mail scanner, an `<img>` or a curious glance
 * enrols nobody. Signing in through a plain login link places the invitation's cookie but accepts
 * nothing either, so the invited scope refuses to mint until the invitee consents, on the invite's
 * own page or on Home, behind a card that names who sent it.
 *
 * ⚠️ **This is the scenario that reds on the ways the property can be lost**, and each has its own
 * limb below: a lookup that enrols, a connectable unaccepted destination (the card decorating a
 * session that already works), and an acceptance written by something other than an Accept.
 *
 * Limbs, each isolated with a positive control (`live.md` — per limb, never per scenario):
 *
 *  1. **Loading the invite's page enrols nothing.** Its lookup answers the pending invitation with
 *     the inviter's name, and the stored row stays unaccepted. *Reds against a lookup that accepts.*
 *  2. **PRE-ACCEPT: the row is unaccepted and the destination refuses to connect**, after a plain
 *     login placed the invitation's cookie. Both halves — the stored row and the running server's
 *     answer. *Reds against a plain consume that accepts, and separately against a cookie that is
 *     live before consent.*
 *  3. **Rendering the offer, then walking away, writes nothing.** *Reds against any read path that
 *     takes a membership up without an explicit Accept.*
 *  4. **Home's Accept enrols**, and the same cookie then mints for the invited scope. *Reds against
 *     a broken accept route — and is the positive control that makes limbs 2 and 3 meaningful
 *     rather than an assertion that nothing works.*
 *  5. **The invitation carries its inviter's stamp**, which is what the card renders as
 *     "{name} (supplied by the sender)". *Reds if the stamp is not written at invite time —
 *     without it the invitee would meet the SELF flavour ("Only accept if you initiated this
 *     signup") for something a third party initiated, which is the wrong warning entirely.*
 *  6. **Reading the card reads the invitee's names from a Profile nobody has written, without
 *     failing.** No card read logs `display-name read failed` before its own `card answered`.
 *     *Reds against `readDisplayNames` reading a table a never-written Profile does not have.*
 *  7. **The harness signs up with a nickname, as the form does, and only once.** An account founded
 *     through `provisionAndLogin` leaves a Profile whose nickname is the one its form sent, and a
 *     later login naming another nickname leaves it as it was. *Reds when the form writes
 *     no names: the Profile has no nickname; and when a login accepts a membership already taken up:
 *     the second nickname replaces the first.*
 *  8. **A person meets the invitation as a page's own card on its link, and as a dialog on Home.**
 *     Both say which email was invited, and that the sender supplied the name. Home's row stands under
 *     that email and says "Invitation". *Reds if the link's page draws a dialog over nothing, if
 *     Home's has no name, if either leaves the email out, or if the row does.*
 *  9. **An invitation this browser holds no session for says "Sign in to accept", and the letter that
 *     press leads to ends with it accepted.** The invitee joined the account in this browser and was
 *     invited to an app's workspace afterwards, where nothing may be built. The card already holds the
 *     nickname they gave the account. *Reds if Home offers a consent whose Accept would be refused, if
 *     the letter returns to the workspace itself, whose page then runs no code that could ask, or if
 *     the names on file are not read for a membership still waiting.*
 * 10. **Someone whose one place to go is an invitation meets it as they sign in, and accepting it
 *     leaves no page behind that would send them on again.** Where the consent cannot be read, the page
 *     says so and draws none, which is checked locally alone since it fails a request. *Reds if Home
 *     guesses at who invited them, or if Back leads to the page that goes straight in.*
 *
 * `needsContainer = false` — auth + the invite facade, never a build.
 */
import assert from 'node:assert/strict';
import { waitForEmail, uniqueTestEmail, extractMagicLink } from '@lumenize/email-test/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, inviteViaMesh, connectDriver } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { parseJwtUnsafe } from '@lumenize/crypto';
import type { Profile } from '@lumenize/mesh/auth/profile';
import {
  provisionAndLogin, refreshTokenForScope, setCookieHeaders, acceptMembership, consumeLink, lookupLink,
  refreshCookie, refreshFromPage, homeSummary, requestMagicLink, nicknameFor, loginViaEmail, refreshAccessToken,
} from '../../test/lib/email-login';
import {
  acceptConsent, acceptInviteInBrowser, bootStudioVite, freshPage, historyOf, homeRow, launchChromium, letterLink, shows, signInByLetter, signInFromHere,
} from '../lib/browser';
import { sharedApp } from '../lib/shared-app';
import { debugLines, waitForDebugLines, type DebugLine } from '../lib/stdio';

export const needsContainer = false;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  // The run's shared app; the invitee is this scenario's own.
  const app = await sharedApp(stack, testToken);
  const galaxy = app.galaxy;
  const invitee = uniqueTestEmail();

  // The inviter is a REAL admin, the shared app's owner, signed in by email. Nothing seeded.
  const admin = await provisionAndLogin({
    baseUrl: origin, scope: galaxy, email: app.ownerEmail, testToken,
  });

  // The invite rides the ONE production surface — the mesh facade. There is no HTTP invite route.
  const waiter = waitForEmail({ testToken, instance: galaxy, to: invitee, timeout: 60_000 });
  let link: string;
  try {
    await inviteViaMesh(stack, admin, galaxy, [{ email: invitee }], 'Dana Okonkwo');
    link = extractMagicLink(await waiter.emailPromise); // an invite is a magic link like any other
  } finally {
    waiter.cleanup();
  }

  // ── LIMB 1: loading the invite's page enrols nothing ───────────────────────────────────────────
  const offer = await lookupLink(link);
  assert.equal(offer.pending?.scope, galaxy, 'the invite page must offer the invited membership');
  assert.equal(offer.pending?.invited, true, 'the invite page must say the membership came by invite');
  assert.equal(offer.pending?.invitedByName, 'Dana Okonkwo', 'the invite page must name its sender');
  console.error('  ✓ limb 1 — the invite page offers the membership and accepts nothing');

  // The invitee signs in through a plain login link instead of accepting: a cookie for every
  // membership the address holds, the invitation's included, and nothing accepted.
  const loginWaiter = waitForEmail({ testToken, to: invitee, timeout: 60_000 });
  let loginLink: string;
  try {
    await requestMagicLink({ baseUrl: origin, email: invitee });
    loginLink = extractMagicLink(await loginWaiter.emailPromise);
  } finally {
    loginWaiter.cleanup();
  }
  const signedIn = await consumeLink(loginLink);
  assert.equal(signedIn.status, 200, `the plain login's consume refused (${signedIn.status})`);
  const cookie = refreshTokenForScope(setCookieHeaders(signedIn), galaxy);
  assert.ok(cookie, `the plain login set no cookie for ${galaxy}`);
  const cookieHeader = refreshCookie(galaxy, cookie!);

  /** The consent card, read the way Home reads it — cookie-credentialed, no access token anywhere. */
  const consentCard = async (): Promise<{ accepted: boolean; invited?: boolean; invitedByName?: string }> => {
    const res = await fetch(`${origin}/auth/pending-membership`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Cookie: cookieHeader },
      body: JSON.stringify({ scope: galaxy }),
    });
    assert.equal(res.status, 200, `pending-membership refused the invitee's own cookie (${res.status})`);
    return await res.json() as { accepted: boolean; invited?: boolean; invitedByName?: string };
  };

  /** The invited scope's answer to a page on its own host, as a status + body pair. */
  const mintAttempt = async (): Promise<{ status: number; body: string }> => {
    const res = await refreshFromPage(origin, galaxy, cookieHeader);
    return { status: res.status, body: await res.text() };
  };

  // ── LIMB 2: PRE-ACCEPT — the session is inert AND the row says so ──────────────────────────────
  // Both halves, because they can break apart: a session could be refused for a reason that has
  // nothing to do with acceptance, and a row could be flipped while the refusal persisted.
  const preAccept = await mintAttempt();
  assert.equal(preAccept.status, 401,
    'an unaccepted invite must mint NOTHING — otherwise the card decorates a session that already works');
  assert.match(preAccept.body, /membership_not_accepted/,
    'the refusal must name the reason, so a boundary refusal cannot be mistaken for this one');
  const cardBefore = await consentCard();
  assert.equal(cardBefore.accepted, false,
    'the ROW must be unaccepted, not merely the session refused — this is the half the 401 cannot prove');
  assert.equal(cardBefore.invited, true,
    'the card must say INVITED, or Home renders the self flavour ("only accept if you initiated this") ' +
    'for something a third party initiated');
  assert.equal(cardBefore.invitedByName, 'Dana Okonkwo',
    'the card the invitee actually meets renders its attribution from THIS read, pre-accept');
  console.error('  ✓ limb 2 — pre-accept: the scope refuses to connect, and the row is unaccepted');

  // ── LIMB 3: RENDERING THE OFFER, THEN WALKING AWAY, WRITES NOTHING ─────────────────────────────
  // Declining has no route (walking away is the whole point), so what makes the limb capable of
  // failing is the one thing the invitee's browser DOES do before walking: Home reads the consent
  // card to render it. That read is on the production path and must be a pure read.
  //
  // Isolating mutation: make `pending-membership` flip `acceptedAt`. Limb 2 stays green — it reads
  // the card only after its own 401 — and this limb reds, because the second read now reports
  // `accepted: true` and the refresh mints.
  await consentCard();   // the invitee opens Home, sees the offer…
  await consentCard();   // …and looks again, because a re-render is a re-read
  const cardAfter = await consentCard();
  assert.equal(cardAfter.accepted, false,
    'rendering the offer enrolled the invitee — a read path must never write acceptance');
  const afterDecline = await mintAttempt();
  assert.equal(afterDecline.status, 401,
    'declining must leave the membership untaken — nothing may enrol without an explicit Accept');
  console.error('  ✓ limb 3 — decline: rendering the offer three times wrote nothing');

  // ── LIMB 6: the card's names come from a Profile nobody has written, without a failed read ─────
  // Each card read logs `card answered` after any failed read, in the same invocation, so once all
  // four reads' lines are here a failure would be too. Those lines are also the positive control that
  // the namespace a failure logs under reaches the capture.
  {
    const ns = 'nebula-auth.worker.pendingMembership';
    const answers = (all: DebugLine[]) => all.filter((l) => l.namespace === ns && l.message === 'card answered' && l.data.scope === galaxy);
    const all = await waitForDebugLines(stack, (a) => answers(a).length >= 4, 'the four card reads\' lines')
      .catch(() => debugLines(stack.logs()));
    const subs = new Set(answers(all).map((l) => l.data.sub));
    // At least: the app is the run's shared one, so another scenario's invitee may read its card too.
    assert.ok(answers(all).length >= 4, `the four card reads logged ${answers(all).length} line(s), so a failed read could be missing too`);
    assert.ok(!all.some((l) => l.namespace === ns && l.message.startsWith('display-name read failed') && subs.has(l.data.sub)),
      'reading the card failed to read the invitee\'s names from their never-written Profile');
    console.error('  ✓ limb 6 — the card read a never-written Profile\'s names without a failed read');
  }

  // ── LIMB 4: Home's ACCEPT enrols, and the SAME cookie then mints ───────────────────────────────
  await acceptMembership(origin, cookie!, galaxy);
  const postAccept = await refreshFromPage(origin, galaxy, cookieHeader);
  assert.equal(postAccept.status, 200,
    `the same cookie must mint once accepted (${postAccept.status}) — the positive control for limbs 2 and 3`);
  await postAccept.text();
  console.error('  ✓ limb 4 — accept: the same cookie mints for the invited scope');

  // ── LIMB 5: the invitation carries its inviter's stamp ─────────────────────────────────────────
  const home = await homeSummary(origin, cookieHeader);
  assert.equal(home.status, 200, `Home's summary refused the invitee (${home.status})`);
  const { groups } = await home.json() as { groups: { summary: { emails: { memberships: any[] }[] } }[] };
  const row = groups.flatMap((g) => g.summary.emails.flatMap((e) => e.memberships)).find((m) => m.scope === galaxy);
  assert.ok(row, 'the invited membership is missing from the invitee\'s own summary after accepting');
  assert.equal(row!.invitedByName, 'Dana Okonkwo',
    'the invitation must carry the inviter stamp the card renders as "(supplied by the sender)" — ' +
    'without it the invitee meets the SELF flavour for something a third party initiated');
  console.error('  ✓ limb 5 — the inviter stamp survives to the summary Home renders from');

  // ── LIMB 7: the harness accepts with a nickname, as the consent screen does ─────────────────────
  {
    const email = uniqueTestEmail();
    const universe = testSlug('nick');
    const login = await provisionAndLogin({ baseUrl: origin, scope: universe, email, testToken });
    const profileId = (parseJwtUnsafe(login.accessToken)!.payload as unknown as { profileId: string }).profileId;
    const reader = await connectDriver(stack, { scope: universe, session: { accessToken: login.accessToken, sub: login.sub } });
    try {
      const nicknameNow = async () => (await reader.client.lmz.callAsync('PROFILE', profileId, reader.client.ctn<Profile>().read()) as { value: { nickname?: string } }).value.nickname;
      assert.equal(await nicknameNow(), nicknameFor(email), 'an account founded through provisionAndLogin must leave the nickname its form sent');
      // A person's re-login meets no consent, so it changes none of their names.
      await loginViaEmail({ baseUrl: origin, authScope: universe, email, testToken, nickname: 'Someone Else' });
      assert.equal(await nicknameNow(), nicknameFor(email), 'a later login must leave the nickname as it was');
    } finally {
      reader.dispose();
    }
    console.error('  ✓ limb 7 — the signup form left the nickname it sent, and a later login left it as it was');
  }

  // ── LIMBS 8 AND 9: what a person sees, in a browser ─────────────────────────────────────────────
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  try {
    const page = { scopeUrl: vite.scopeUrl, platformOrigin: vite.viteBaseUrl };
    const atAccount = await refreshAccessToken(origin, admin.session, app.universe);
    const inviteTo = (scope: string, email: string) =>
      letterLink(testToken, email, () => inviteViaMesh(stack, atAccount, scope, [{ email }], 'Dana Okonkwo', page));
    const emptyBrowser = async () => (await browser.newContext()).newPage();
    const offered = (email: string, scope: string) => `Dana Okonkwo (supplied by the sender) invited ${email} to collaborate in ${scope}.`;

    const robin = uniqueTestEmail();
    const onLink = await freshPage(browser, await inviteTo(galaxy, robin));
    await shows(onLink, 'consent-invitation', offered(robin, galaxy));
    assert.equal(await onLink.getByRole('dialog').count(), 0, "the link's page has nothing to draw a dialog over");
    assert.deepEqual(await onLink.getByRole('heading').allInnerTexts(), ['You were invited'], "the link's page must show nothing but the invitation");
    await onLink.context().close();

    const onHome = await emptyBrowser();
    await signInByLetter(onHome, vite.viteBaseUrl, { email: robin, testToken });
    const listed = onHome.getByTestId('home-pending');
    await listed.getByRole('heading', { name: robin, exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
    const row = listed.getByRole('button').filter({ has: onHome.getByText(galaxy, { exact: true }) });
    assert.equal((await row.innerText()).replace(/\s+/g, ' ').trim(), `${galaxy} Invitation`, "Home's row must call it an invitation");
    await row.click();
    const dialog = onHome.getByTestId('consent-dialog').and(onHome.getByRole('dialog', { name: 'You were invited', exact: true }));
    await dialog.getByTestId('consent').waitFor({ state: 'visible', timeout: 15_000 });
    await shows(onHome, 'consent-invitation', offered(robin, galaxy));
    assert.ok(await onHome.getByTestId('home-pending').isVisible(), "Home's list must stay behind the dialog");
    await onHome.context().close();
    console.error("  ✓ limb 8 — the invitation was the link page's own card, and a named dialog over Home; both named the email");

    const lee = uniqueTestEmail();
    const dev = `${galaxy}.dev`;
    const joined = await acceptInviteInBrowser(browser, await inviteTo(app.universe, lee), 'Lee', vite.scopeUrl(app.universe));
    await inviteTo(dev, lee); // never opened: the letter a person skips
    const waiting = homeRow(joined, dev);
    const rowSays = async () => {
      await joined.goto(`${vite.viteBaseUrl}/home`, { waitUntil: 'domcontentloaded' });
      return (await waiting.getByRole('button').innerText({ timeout: 15_000 })).replace(/\s+/g, ' ').trim();
    };
    assert.equal(await rowSays(), `${dev} Sign in to accept`, 'the row must say the one thing there is to do');
    await waiting.getByRole('button').click();
    await joined.waitForURL((u) => u.pathname === '/auth/login', { timeout: 30_000 });
    await signInFromHere(joined, { email: lee, testToken });
    await shows(joined, 'consent-invitation', offered(lee, dev));
    assert.equal(await joined.getByTestId('consent-nickname').inputValue(), 'Lee', 'the card must already hold the nickname Lee joined the account with');
    await acceptConsent(joined, 'Lee');
    await joined.waitForURL((u) => u.pathname !== '/auth/login', { timeout: 60_000 });
    assert.equal(await rowSays(), dev, 'the row must wait for nothing any more, neither consent nor a login');
    console.error('  ✓ limb 9 — "Sign in to accept" led through a letter to the invitation, and its Accept took it up');

    const kit = uniqueTestEmail();
    await inviteTo(app.universe, kit); // never opened either
    const only = await emptyBrowser();
    if (process.env.HARNESS_TARGET_URL === undefined) {
      const card = `${vite.viteBaseUrl}/auth/pending-membership`;
      let refused = 0;
      await only.route(card, (route) => { refused++; return route.abort('connectionclosed'); });
      await signInByLetter(only, vite.viteBaseUrl, { email: kit, testToken });
      await only.getByText('Could not open that one. Reload the page to try again.').waitFor({ state: 'visible', timeout: 15_000 });
      assert.deepEqual([refused, await only.getByTestId('consent').count()], [1, 0], 'a consent that could not be read must be drawn by no guess');
      await only.unroute(card);
      await only.reload({ waitUntil: 'domcontentloaded' });
    } else {
      await signInByLetter(only, vite.viteBaseUrl, { email: kit, testToken });
    }
    await shows(only, 'consent-invitation', offered(kit, app.universe));
    assert.equal(only.url(), `${vite.viteBaseUrl}/`, 'the consent must have opened where the sign-in ended');
    await acceptConsent(only, 'Kit');
    await only.waitForURL((u) => u.origin === vite.scopeUrl(app.universe), { timeout: 60_000 });
    const entries = await historyOf(only);
    assert.ok(!entries.includes(`${vite.viteBaseUrl}/`), `Back must not lead to the page that would send Kit on again: ${JSON.stringify(entries.map((url) => new URL(url).pathname))}`);
    await only.context().close();
    console.error('  ✓ limb 10 — the one invitation Kit had opened by itself, and its Accept left no page behind that would send them on again');
  } finally {
    await browser.close();
    await vite.close();
  }

  console.error('  ── an invitation is an offer: a page that changes nothing, then consent');
}
