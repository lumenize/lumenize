/**
 * Nebula's email sender — templates, subjects, transport and routing headers in one class.
 *
 * ⚠️ **COPIED from `packages/auth/src/auth-email-sender-base.ts` on 2026-07-31, and this is a
 * DELIBERATE DIVERGENCE that must NOT be re-synced.** `@lumenize/mesh/auth` no longer depends on
 * `@lumenize/auth` at all (`tasks/archive/nebula-auth-decouple-from-auth.md`); the two are free to drift,
 * and Nebula-specific templates are the immediate reason — today this sends the generic MIT
 * templates with a name substituted in. A future session diffing this against the original and
 * "unifying" them would look diligent while silently restoring the coupling this file exists to
 * delete. Don't.
 *
 * **Collapsed on arrival**, not mirrored: upstream this was an abstract `AuthEmailSenderBase` plus
 * a thin `AuthEmailSender` subclass. After the copy there is exactly ONE consumer, so the
 * base/subclass split had nothing left to abstract. It takes the name of `@lumenize/auth`'s subclass,
 * `AuthEmailSender`, as `turnstile.ts` takes its function's: Mesh no longer depends on that package,
 * so no program holds both.
 *
 * `ResolvedEmail` is imported from `@lumenize/email`, never copied: that package owns the type and
 * this sender feeds it straight to `EmailTransport.sendEmail`, so it is the one member of the copy
 * set that must stay in lockstep and therefore carries no free-to-diverge licence.
 */
import { WorkerEntrypoint } from 'cloudflare:workers';
import { createEmailTransport, type ResolvedEmail } from '@lumenize/email';
import type { EmailMessage } from './types';

// ============================================
// Typed message variants for method signatures
// ============================================

type MagicLinkMessage = Extract<EmailMessage, { magicLinkUrl: string }>;
type InviteExistingMessage = Extract<EmailMessage, { type: 'invite-existing' }>;
type InviteNewMessage = Extract<EmailMessage, { type: 'invite-new' }>;

/**
 * Routing tag downstream Email Routing consumers bucket by — `tooling/email-test`'s
 * `EmailTestDO` files each received email under this header's value, which is what
 * `waitForEmail({ instance })` subscribes to.
 */
const INSTANCE_HEADER = 'X-Lumenize-Auth-Instance';

/**
 * The link a message asks its reader to follow, as a header: a login link, a signup link or an invite's. The
 * Worker's mail handler reads a persona's invite from it (`acceptPersonaInvite`), so it needs no
 * MIME parser and does not depend on how a provider encodes the HTML. It holds what the body's
 * button holds, so it is as private as the message. A message with no link to follow carries none.
 */
export const AUTH_LINK_HEADER = 'X-Lumenize-Auth-Link';

// ============================================
// Default templates (exported for composability)
// ============================================

/** What every letter looks like: a heading, a line, a button, and an optional closing line. */
function letterHtml({ heading, text, url, button, closing }: { heading: string; text: string; url: string; button: string; closing?: string }): string {
  return `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px">
<h2>${heading}</h2>
<p>${text}</p>
<p><a href="${url}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">${button}</a></p>
${closing ? `<p style="color:#666;font-size:14px">${closing}</p>\n` : ''}</div>`;
}

/** How a letter that anyone can have sent to someone else's email ends. */
const notYou = ({ reportUrl }: MagicLinkMessage) =>
  `If you didn't ask for this, you can ignore it, or <a href="${reportUrl}" style="color:#666">tell us</a>.`;

export function defaultMagicLinkHtml(message: MagicLinkMessage, appName: string): string {
  return letterHtml({
    heading: `Sign in to ${appName}`, text: 'Click the link below to sign in. This link expires in 30 minutes.',
    url: message.magicLinkUrl, button: 'Sign in', closing: notYou(message),
  });
}

export function defaultSignupHtml(message: MagicLinkMessage, appName: string): string {
  return letterHtml({
    heading: `Sign up for ${appName}`, text: 'Click the link below to name your account and your first app. This link expires in 30 minutes.',
    url: message.magicLinkUrl, button: 'Sign up', closing: notYou(message),
  });
}

export function defaultInviteExistingHtml(message: InviteExistingMessage, appName: string): string {
  return letterHtml({
    heading: `You've been invited to ${appName}`, text: `You've been added to ${appName}. Come check it out!`,
    url: message.redirectUrl, button: `Go to ${appName}`,
  });
}

export function defaultInviteNewHtml(message: InviteNewMessage, appName: string): string {
  return letterHtml({
    heading: `You've been invited to ${appName}`, text: 'Click below to see the invitation and accept it. This link expires in 7 days.',
    url: message.inviteUrl, button: 'Accept Invite',
  });
}

/**
 * Nebula's auth email sender.
 *
 * Extends `WorkerEntrypoint` directly (not `MeshWorker`) so this module has no dependency on
 * `@lumenize/mesh`'s server surface. The registry DO reaches it via plain Workers RPC through the
 * `AUTH_EMAIL_SENDER` service binding.
 *
 * It sends a sign-in link (`magic-link`), a signup link (`signup`), and an invite, whose two kinds
 * the invite entry tells apart by acceptance (`invite-new`, `invite-existing` — `invite-entry.ts`).
 */
export class AuthEmailSender extends WorkerEntrypoint {
  from: string;
  appName = 'Lumenize';

  /** Reply-to address. Defaults to `no-reply@{domain from 'from'}`. */
  replyTo?: string;

  /**
   * The from-address is env-configurable via `AUTH_EMAIL_FROM`. Default is
   * `noreply@lumenize.io` — `lumenize.io` is the platform's own mail domain (ADR-021),
   * verified on BOTH Cloudflare Email Sending and Resend, so mail actually sends; an
   * unverified from-domain is silently dropped by CF / rejected by Resend. A lane may
   * override it with another verified sender; the deployed email-test Worker catches
   * test mail by its RECIPIENT (`*@lumenize-test.dev`), whatever the sender. (`env` is
   * `any` because it reads one optional var and must not couple to any one consumer's
   * generated `Env`.)
   */
  constructor(ctx: ExecutionContext, env: any) {
    super(ctx, env);
    this.from = env?.AUTH_EMAIL_FROM || 'noreply@lumenize.io';
  }

  /**
   * Dispatch an email message. Called by the registry DO via RPC.
   *
   * Resolves the template and subject, assembles a `ResolvedEmail`, and delegates to `sendEmail()`.
   */
  async send(message: EmailMessage): Promise<void> {
    const resolvedReplyTo = this.replyTo ?? `no-reply@${this.from.split('@')[1]}`;

    let subject: string;
    let html: string;

    switch (message.type) {
      case 'magic-link':
        subject = this.magicLinkSubject(message);
        html = this.magicLinkHtml(message);
        break;
      case 'signup':
        subject = this.signupSubject(message);
        html = this.signupHtml(message);
        break;
      case 'invite-existing':
        subject = this.inviteExistingSubject(message);
        html = this.inviteExistingHtml(message);
        break;
      case 'invite-new':
        subject = this.inviteNewSubject(message);
        html = this.inviteNewHtml(message);
        break;
    }

    const resolved: ResolvedEmail = {
      to: message.to,
      subject,
      html,
      from: this.from,
      replyTo: resolvedReplyTo,
      appName: this.appName,
      // Outside the switch ON PURPOSE — see `headers()`. Every message type gets the same hook,
      // so a new type cannot silently ship untagged.
      headers: this.headers(message),
    };

    await this.sendEmail(resolved);
  }

  /**
   * Deliver the resolved email. The provider is selected from the environment by
   * `@lumenize/email`'s `createEmailTransport` (the `EMAIL` binding → Cloudflare;
   * `EMAIL_PROVIDER=resend` or no `EMAIL` binding → Resend).
   */
  async sendEmail(email: ResolvedEmail): Promise<void> {
    await createEmailTransport(this.env as object).sendEmail(email);
  }

  // ============================================
  // Templates
  // ============================================

  magicLinkHtml(message: MagicLinkMessage): string {
    return defaultMagicLinkHtml(message, this.appName);
  }

  signupHtml(message: MagicLinkMessage): string {
    return defaultSignupHtml(message, this.appName);
  }

  inviteExistingHtml(message: InviteExistingMessage): string {
    return defaultInviteExistingHtml(message, this.appName);
  }

  inviteNewHtml(message: InviteNewMessage): string {
    return defaultInviteNewHtml(message, this.appName);
  }

  // ============================================
  // Subjects
  // ============================================

  magicLinkSubject(_message: MagicLinkMessage): string {
    return `Your ${this.appName} login link`;
  }

  signupSubject(_message: MagicLinkMessage): string {
    return `Your ${this.appName} sign-up link`;
  }

  inviteExistingSubject(_message: InviteExistingMessage): string {
    return "You've been invited";
  }

  inviteNewSubject(_message: InviteNewMessage): string {
    return "You've been invited";
  }

  // ============================================
  // Routing headers
  // ============================================

  /**
   * Tag every outbound mail with the instance it is about, making the originating instance
   * addressable by downstream Email Routing consumers (test rigs, log filters) without parsing
   * the body.
   *
   * ⚠️ **The sender is TOLD the instance; it does not infer one.** `instanceName` is required on
   * every `EmailMessage` variant, so this is total by construction — no type is consulted, no
   * variant can be missed, and a new variant is covered without touching this file.
   *
   * This replaced re-parsing the instance back out of whichever URL the message carried. That
   * shape could only tag mail whose URL had an instance segment, so a message that IS about an
   * instance but links to `/app` shipped **untagged though its instance was known** —
   * `invite-existing` is exactly that case, and it ships today (an accepted member's re-invite —
   * `invite-entry.ts`). The failure was
   * silent: an untagged mail lands in the email-test catch-all bucket, so `waitForEmail({ instance })`
   * never matches and the caller dies on its timeout with nothing pointing at the sender.
   */
  headers(message: EmailMessage): Record<string, string> {
    // Read by which field the message holds, so a new variant carrying either is covered here.
    const link = 'magicLinkUrl' in message ? message.magicLinkUrl : 'inviteUrl' in message ? message.inviteUrl : undefined;
    return { [INSTANCE_HEADER]: message.instanceName, ...(link ? { [AUTH_LINK_HEADER]: link } : {}) };
  }
}
