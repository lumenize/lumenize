// @ts-check
import { EmailMessage } from 'cloudflare:email';

const LEGACY = 'https://legacy.lumenize.com';
// Addresses the READMEs on npm link to, which the old site never had.
/** @type {Record<string, string>} */
const RENAMED = {
  '/docs/testing': '/docs/testing/usage/',
  '/docs/proxy-fetch': '/docs/fetch/',
  '/docs/ts-runtime-parser-validator/introduction': '/docs/ts-runtime-parser-validator/',
};
const FROM = 'noreply@lumenize.io';
const TO = 'larry@lumenize.com';

export default {
  /**
   * Runs for a path with no file in `public/`: the invitation form, and every address the old site had.
   * @param {Request} request
   * @param {any} env
   * @param {ExecutionContext} ctx
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/invite') {
      if (request.method !== 'POST') return Response.redirect(`${url.origin}/#invite`, 303);
      return askForInvitation(request, env, ctx, url.origin);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not found', { status: 404 });
    // The docs and the blog have moved for good. Any other old path may one day be a page here.
    const status = /^\/(docs|blog)(\/|$)/.test(url.pathname) ? 301 : 302;
    const path = RENAMED[url.pathname.replace(/\/$/, '')] ?? url.pathname;
    return Response.redirect(LEGACY + path + url.search, status);
  },
};

/**
 * Keeps the request first, so a failed email loses nothing.
 * @param {Request} request
 * @param {any} env
 * @param {ExecutionContext} ctx
 * @param {string} origin
 */
async function askForInvitation(request, env, ctx, origin) {
  const answer = (/** @type {string} */ page) => Response.redirect(`${origin}/${page}`, 303);
  const { success } = await env.INVITE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
  if (!success) return answer('sorry');

  const form = await request.formData().catch(() => null);
  const email = String(form?.get('email') ?? '').trim();
  const idea = String(form?.get('idea') ?? '').trim();
  // A person never sees this field, so only a bot fills it in. It is told nothing.
  if (form?.get('website')) return answer('thanks');
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) || email.length > 254 || !idea || idea.length > 2000) return answer('sorry');

  const askedAt = new Date().toISOString();
  await env.INVITES.put(`invite:${askedAt}:${crypto.randomUUID()}`, JSON.stringify({ email, idea, askedAt }));
  ctx.waitUntil(tellLarry(env, email, idea, askedAt).catch((error) => console.error('invite email failed', error)));
  return answer('thanks');
}

/**
 * @param {any} env
 * @param {string} email
 * @param {string} idea
 * @param {string} askedAt
 */
async function tellLarry(env, email, idea, askedAt) {
  const text = `${email} would build:\n\n${idea}\n\nAsked at ${askedAt}`;
  // Base64, so nothing a visitor types can add a header or a second part.
  const body = btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/.{76}/g, '$&\r\n');
  const message = [
    `From: Lumenize <${FROM}>`, `To: ${TO}`, `Reply-To: ${email}`,
    'Subject: Someone asked for an invitation to Lumenize',
    `Message-ID: <${crypto.randomUUID()}@lumenize.io>`, `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body,
  ].join('\r\n');
  await env.NOTIFY.send(new EmailMessage(FROM, TO, message));
}
