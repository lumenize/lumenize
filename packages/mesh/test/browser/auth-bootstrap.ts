/**
 * Auth bootstrap for the mesh browser e2e project — founds a fresh universe through a real
 * signup-link email round trip (ADR-009 rung 1), end to end:
 *
 *   1. globalSetup → wrangler-dev:  POST /auth/email-signup-link on the platform host
 *   2. wrangler-dev → Resend → SMTP
 *   3. Cloudflare Email Routing → deployed `email-test` Worker
 *   4. email-test Worker → WebSocket push back to globalSetup
 *   5. globalSetup → wrangler-dev: the signup page's trade of the link,
 *      `POST /auth/signup-ticket/from-link`, whose cookie is the ticket the form spends
 *   6. globalSetup → wrangler-dev: the form, `POST /auth/signup`, which founds the universe and sets
 *      its refresh cookie
 *   7. globalSetup → wrangler-dev: POST /auth/refresh-token from a page on the universe's host
 *      (its `Origin`), returning the access token every test is given as `adminAccessToken`
 *
 * ⚠️ **This runs ONCE, in Node, for the whole project — not per test file.** One login is all the
 * lane needs, and an address fresh per run keeps any other lane's mail from answering its waiter.
 *
 * ⚠️ **The emailed link is followed AS SENT.** The signup page posts to the origin it was opened on,
 * so everything after the letter goes to the link's own origin; if that ever stops matching the
 * stack that sent it, this throws instead of papering over it.
 *
 * The browser never needs the cookie: `MeshClient` skips its refresh round-trip entirely when
 * an `accessToken` is supplied, refreshing only when the token is missing or near expiry, and an
 * access token minted at setup is good for far longer than the suite runs.
 */

import { waitForEmail, extractMagicLink, uniqueTestEmail } from '@lumenize/email-test/client';
import { SIGNUP_TICKET_COOKIE } from '../../src/auth/types';

interface BootstrapOptions {
  /** wrangler-dev's port. This runs in Node against the hosts the Worker spells, so there is no proxy. */
  port: string;
  /** The universe to found; its host is the page every test's Client connects from. */
  scope: string;
  testToken: string;
}

const REFRESH_COOKIE_PREFIX = '__Host-refresh-token.';

/** `POST` one of the signup page's requests, failing with the route's own words. */
async function post(url: string, body: unknown, cookie?: string): Promise<Response> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${new URL(url).pathname} failed: ${response.status} ${await response.text()}`);
  return response;
}

/** The `name=value` of the cookie `response` sets whose pair starts with `prefix`. */
function cookieOf(response: Response, prefix: string): string {
  const cookie = response.headers.getSetCookie().map((c) => c.split(';')[0]!).find((c) => c.startsWith(prefix));
  if (!cookie) throw new Error(`${new URL(response.url).pathname} set no ${prefix}… cookie`);
  return cookie;
}

/**
 * Found `scope` as a fresh address, from the emailed signup link to the form, and exchange the
 * resulting cookie for an access token on the universe's own page. Returns the token for `MeshClientConfig.accessToken`.
 */
export async function foundAndGetAccessToken(options: BootstrapOptions): Promise<string> {
  const { port, scope, testToken } = options;
  const platform = `http://platform.lumenize.localhost:${port}`;
  const page = `http://${scope}.lumenize.localhost:${port}`;
  const email = uniqueTestEmail('mesh-browser');

  // 1. Set up the email listener BEFORE triggering the send — the DO pushes only to already-open
  //    sockets, so a listener attached afterwards misses the mail entirely.
  const waiter = waitForEmail({ testToken, to: email });

  try {
    // 2. Ask for the signup letter
    await post(`${platform}/auth/email-signup-link`, { email });

    // 3. Wait for the email
    const receivedEmail = await waiter.emailPromise;
    if (receivedEmail.to?.[0]?.address !== email) {
      throw new Error(`Email recipient mismatch: expected '${email}', got '${receivedEmail.to?.[0]?.address}'`);
    }

    // 4. Trade the link for a ticket, as the signup page does when it opens, and submit the form.
    const link = new URL(extractMagicLink(receivedEmail));
    if (link.origin !== platform) {
      throw new Error(
        `Magic-link origin '${link.origin}' is not the stack that sent it ('${platform}'). Fix what the ` +
        `worker embeds rather than rewriting the link here (see .claude/rules/live.md).`,
      );
    }
    const traded = await post(`${link.origin}/auth/signup-ticket/from-link`, { token: link.searchParams.get('token') });
    const founded = await post(`${link.origin}/auth/signup`, {
      slug: scope, appSlug: 'first', email, nickname: 'Robin', accountName: 'Mesh browser', appName: 'First',
    }, cookieOf(traded, `${SIGNUP_TICKET_COOKIE}=`));
    const cookie = cookieOf(founded, `${REFRESH_COOKIE_PREFIX}${scope}=`);

    // 5. Mint the access token from a page on the universe's host
    const refreshResponse = await fetch(`${platform}/auth/refresh-token`, {
      method: 'POST',
      headers: { Origin: page, Cookie: cookie },
    });
    if (!refreshResponse.ok) {
      throw new Error(`refresh-token request failed: ${refreshResponse.status} ${await refreshResponse.text()}`);
    }
    const body = await refreshResponse.json() as { access_token: string };
    if (!body.access_token) {
      throw new Error(`refresh-token response missing access_token: ${JSON.stringify(body)}`);
    }
    return body.access_token;
  } finally {
    waiter.cleanup();
  }
}
