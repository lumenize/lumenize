/**
 * AuthEmailSender — the headers it stamps on outbound mail: the `X-Lumenize-Auth-Instance` routing
 * tag on every message, and `X-Lumenize-Auth-Link` on each message that carries a link to follow.
 *
 * Driven through the real `send()` rather than by calling the hook directly, because the bug this
 * covers lived in the WIRING, not the derivation: headers used to be resolved inside a per-type
 * `switch`, so a type whose hook nobody overrode shipped untagged. Asserting on what `send()` hands
 * the transport is what makes "every variant is tagged" checkable at all.
 *
 * ⚠️ **Rewritten 2026-07-31 — the sender is now TOLD the instance, not asked to infer one.** It
 * previously re-parsed the instance out of whichever URL the message carried; `EmailMessage`
 * now requires `instanceName` and `headers()` stamps it directly. The old file's "false-match
 * guards" (a path under `/auth` with a non-instance-bearing route, a too-deep path, a non-URL
 * string) are **deleted, not ported**: there is no parse left to fool, so they would have been
 * green prose describing a mechanism that no longer exists.
 *
 * Tier: this is a pure message→headers derivation with no env, network or server, so it needs no
 * running system. That the tag's VALUE actually survives to a delivered email is asserted over the
 * real path in `harness/scenarios/impersonation-lifecycle.ts`.
 */
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import type { EmailMessage } from '../../src/auth/types';
import { AuthEmailSender } from '../../src/auth/auth-email-sender';

/** Captures what `send()` resolved instead of handing it to a transport. */
class CapturingSender extends AuthEmailSender {
  sent: any[] = [];
  override async sendEmail(email: any): Promise<void> {
    this.sent.push(email);
  }
}

/** The headers `send()` actually attaches for `message` — the full production resolve path. */
async function headersFor(message: EmailMessage): Promise<Record<string, string>> {
  const sender = new CapturingSender({} as any, env as any);
  await sender.send(message);
  expect(sender.sent).toHaveLength(1);
  return sender.sent[0].headers;
}

const SCOPE = 'acme.app.tenant-a';
const TAG = { 'X-Lumenize-Auth-Instance': SCOPE };
const MAGIC = `http://localhost/auth/${SCOPE}/magic-link?one_time_token=abc`;
const REPORT = 'http://localhost/auth/report?token=abc';
const INVITE = `http://localhost/auth/${SCOPE}/accept-invite?invite_token=abc`;

describe('the instance tag is stamped from the field, for every message variant', () => {
  // ⚠️ ALL THREE variants. That totality is the point: `instanceName` is required, so no variant
  // can be missed and no per-type decision exists to get wrong. If a new variant is ever added
  // without a tag, it will not compile.
  it.each([
    ['magic-link', { type: 'magic-link', to: 'a@lumenize-test.dev', instanceName: SCOPE, magicLinkUrl: MAGIC, reportUrl: REPORT }],
    ['invite-new', { type: 'invite-new', to: 'a@lumenize-test.dev', instanceName: SCOPE, inviteUrl: INVITE }],
    // ⚠️ THE CASE THE CHANGE EXISTS FOR. Its URL (`/app`) carries no instance segment, so under
    // URL derivation this shipped UNTAGGED even though its instance was known — and
    // `invite-existing`, sent to an invitee who already accepted a membership, is exactly that
    // shape. The failure was silent: an untagged mail lands in the email-test catch-all bucket, so
    // `waitForEmail({ instance })` never matches and the caller dies on a 60s timeout with nothing
    // pointing at the sender.
    ['invite-existing', { type: 'invite-existing', to: 'a@lumenize-test.dev', instanceName: SCOPE,
      redirectUrl: 'http://localhost/app' }],
  ] as const)('tags %s', async (_label, message) => {
    expect(await headersFor(message as EmailMessage)).toMatchObject(TAG);
  });
});

describe('the link a message asks its reader to follow rides a header', () => {
  // The Worker's mail handler reads a persona's invite from this header, so it parses no body.
  it('carries a login link and an invite link, each beside the instance tag', async () => {
    expect(await headersFor({ type: 'magic-link', to: 'a@lumenize-test.dev', instanceName: SCOPE, magicLinkUrl: MAGIC, reportUrl: REPORT }))
      .toEqual({ ...TAG, 'X-Lumenize-Auth-Link': MAGIC });
    expect(await headersFor({ type: 'invite-new', to: 'a@lumenize-test.dev', instanceName: SCOPE, inviteUrl: INVITE }))
      .toEqual({ ...TAG, 'X-Lumenize-Auth-Link': INVITE });
  });

  it('is absent from a message with no link to follow', async () => {
    expect(await headersFor({ type: 'invite-existing', to: 'a@lumenize-test.dev', instanceName: SCOPE, redirectUrl: 'http://localhost/app' }))
      .toEqual(TAG);
  });
});

describe('the correctness gap this closed', () => {
  // (The "URL carries no instance segment" case is the `invite-existing` row in the table above —
  // asserting it twice would add prose, not coverage.)

  // A newly-possible failure class, and therefore worth pinning: URL derivation could not disagree
  // with the URL, but a caller-supplied field can. The field wins — the URL is not consulted.
  it('follows the FIELD, not the URL, when the two disagree', async () => {
    expect(await headersFor({
      type: 'magic-link',
      to: 'a@lumenize-test.dev',
      instanceName: SCOPE,
      magicLinkUrl: 'http://localhost/auth/some.other.scope/magic-link?one_time_token=abc',
      reportUrl: REPORT,
    })).toMatchObject(TAG);
  });
});

describe('AuthEmailSender identity', () => {
  it('resolves a non-empty from-address (env AUTH_EMAIL_FROM or the verified default) + the Lumenize appName', () => {
    const sender = new AuthEmailSender({} as any, env as any);
    expect(sender.from.length).toBeGreaterThan(0);
    expect(sender.appName).toBe('Lumenize');
  });
});
