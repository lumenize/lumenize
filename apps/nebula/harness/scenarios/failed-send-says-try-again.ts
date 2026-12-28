/**
 * **When the email provider refuses a letter with a link in it, the person is told to try again.**
 *
 * A tenant's claim commits its Star and only then sends the link, so a send that fails leaves the Star
 * written and no mail coming. The answer used to be the Registry's catch-all, a 500 reading "An
 * unexpected error occurred", which the login screen shows as it stands. The answer is now
 * `502 email_send_failed`, "We couldn't send your sign-in email. Try again.", and trying again
 * works: a retry writes a fresh link and sends it.
 *
 * An account is founded while mail works. The stack then boots again on the same storage with a key
 * Resend refuses, so every send fails at the real provider with a real 401. The last limb boots once
 * more with the key that works, as fixing the key would. Nothing here stands in for the sender.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb):
 *
 *  1. **A first claim of a Star whose send fails answers 502 and says try again.** The stack logs the failed
 *     send with Resend's own refusal. *Reds if `#deliverMagicLink` stops catching the send: the
 *     catch-all answers 500.*
 *  2. **Asking for that Star again sends its claimer another letter, and says nothing about it.** The
 *     claimer and a stranger get one answer, `slug_taken`, so nobody learns whose claim is
 *     unfinished. The claimer's second failed send is in the log, and none is there for the stranger.
 *     *Reds if a claim cannot be asked for again, or if its answer waits for the send.*
 *  3. **A login request whose send fails answers 502 too.** It reaches the send over RPC, so the
 *     Worker turns the error back into its status. *Reds if the login handler stops reading the
 *     error's name and code: the router answers 500.*
 *  4. **A signup link whose send fails answers 502 in its own words, and asking again works once
 *     mail does.** The second letter's link gives a proof of the email, and the claimer's next letter
 *     opens the Star. *Reds if the signup route fires its send unawaited, if its failure is worded as
 *     a sign-in's, or if a failed send leaves behind anything that stops the next.*
 *
 * Local only: a deployed target sends with its own key, which `bootVars` cannot reach, so there
 * the scenario says so and stops. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { SIGNUP_TICKET_COOKIE } from '@lumenize/mesh/client';
import { bootDevStack, readDevVar, type DevStack } from '../lib/harness';
import { letterLink } from '../lib/browser';
import { testSlug } from '../lib/test-scopes';
import { consumeLink, foundAccount, tradeSignupLink } from '../../test/lib/email-login';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';

export const needsContainer = false;

const TRY_AGAIN = "We couldn't send your sign-in email. Try again.";
const TRY_SIGNUP_AGAIN = "We couldn't send your sign-up email. Try again.";

export async function run(stack: DevStack): Promise<void> {
  if (process.env.HARNESS_TARGET_URL) {
    console.error('[failed-send-says-try-again] not observable on a deployed target: it sends with its own key');
    return;
  }
  const testToken = readDevVar('TEST_TOKEN');
  const universe = testSlug('send');
  const email = uniqueTestEmail();
  const newcomer = uniqueTestEmail();
  const claim = { universeGalaxyStarId: `${universe}.crm.tenant`, email };
  await foundAccount({ baseUrl: stack.baseUrl, universe, appSlug: 'crm', email: uniqueTestEmail(), testToken });
  await stack.cleanup();

  const send = (at: DevStack, path: string, body: Record<string, unknown>) => fetch(`${at.baseUrl}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const post = async (at: DevStack, path: string, body: Record<string, unknown>) => {
    const res = await send(at, path, body);
    return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, unknown> };
  };

  const refusing = await bootDevStack({
    withContainer: false, keepState: true, vars: { RESEND_API_KEY: 're_refused_by_design', DEBUG: 'nebula-auth.Registry.email' },
  });
  try {
    // ── LIMB 1: a first claim whose send fails answers 502 and says try again ────────────────────
    const first = await post(refusing, '/auth/claim-star', claim);
    assert.deepEqual(first, { status: 502, body: { error: 'email_send_failed', error_description: TRY_AGAIN } },
      'a claim whose send fails must say so and say try again');
    const isFailedSend = (l: DebugLine) => l.namespace === 'nebula-auth.Registry.email'
      && l.message === 'Magic-link send failed' && l.data.to === email;
    const lines = await waitForDebugLines(refusing, (all) => all.some(isFailedSend), 'the failed send for the claim');
    assert.match(String(lines.find(isFailedSend)!.data.error?.message), /Resend API error: 401/,
      "the failure must be Resend's own refusal, not a send that never left");
    console.error("  ✓ limb 1 — the first claim answered 502 email_send_failed, and the stack logged Resend's 401");

    // ── LIMB 2: asking for the Star again sends its claimer another letter, and says nothing ─────
    const outsider = uniqueTestEmail();
    const stranger = await post(refusing, '/auth/claim-star', { ...claim, email: outsider });
    const again = await post(refusing, '/auth/claim-star', claim);
    assert.deepEqual([stranger.status, stranger.body.error], [409, 'slug_taken'], 'the claim must have committed');
    assert.deepEqual(again, stranger, 'the claimer must be answered as a stranger is');
    // The stranger asked first, so a send of theirs would be logged by the time the claimer's is.
    const sends = await waitForDebugLines(refusing, (all) => all.filter(isFailedSend).length === 2, "the claimer's second failed send");
    assert.deepEqual(sends.filter((l) => l.message === 'Magic-link send failed' && l.data.to === outsider), [], 'a stranger must be sent nothing');
    console.error('  ✓ limb 2 — the claimer and a stranger got one answer, and only the claimer was sent another letter');

    // ── LIMB 3: a login request whose send fails answers 502 too ─────────────────────────────────
    const login = await post(refusing, '/auth/email-magic-link', { email });
    assert.deepEqual(login, { status: 502, body: { error: 'email_send_failed', error_description: TRY_AGAIN } },
      'a login request whose send fails must say so and say try again');
    console.error('  ✓ limb 3 — the login request answered 502 email_send_failed');

    // ── LIMB 4: a signup link, before and after mail works ───────────────────────────────────────
    const signup = await post(refusing, '/auth/email-signup-link', { email: newcomer });
    assert.deepEqual(signup, { status: 502, body: { error: 'email_send_failed', error_description: TRY_SIGNUP_AGAIN } },
      'a signup link whose send fails must say so and say try again');
  } finally {
    await refusing.cleanup();
  }
  const fixed = await bootDevStack({ withContainer: false, keepState: true });
  try {
    const claimLink = await letterLink(testToken, email, () => post(fixed, '/auth/claim-star', claim));
    const opened = await consumeLink(claimLink);
    assert.equal(opened.status, 200, `the claimer's next letter must open the Star: ${await opened.text()}`);
    const link = await letterLink(testToken, newcomer, async () => {
      const second = await post(fixed, '/auth/email-signup-link', { email: newcomer });
      assert.equal(second.status, 200, `asking again must work once mail does: ${JSON.stringify(second.body)}`);
    });
    const traded = await tradeSignupLink(link);
    assert.equal(traded.status, 200, `the letter's link must give a proof of the email: ${await traded.clone().text()}`);
    assert.equal((await traded.json() as { email?: string }).email, newcomer);
    assert.ok(traded.headers.getSetCookie().some((c) => c.startsWith(`${SIGNUP_TICKET_COOKIE}=`)), 'the proof is a cookie the answer sets');
  } finally {
    await fixed.cleanup();
  }
  console.error('  ✓ limb 4 — the signup link answered 502 in its own words, and with a key that works its second letter arrived and its link worked, as did the claimer\'s');
}
