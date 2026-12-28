/**
 * Real email login for Nebula — rung 1 of the ADR-009 ladder, at the API level.
 *
 * This is the helper that makes "drive a real `NebulaClient` through the real
 * login" (`testing.md` § Philosophy) the *easy* thing rather than the
 * aspirational one. Before it existed, real login was reachable only through a
 * browser harness (Playwright) or `prodLogin` (deployed prod only), so anything
 * API-level and local reached for `createTestToken` — the last resort —
 * by default.
 *
 * Deliberately free of `node:` imports and of `cloudflare:*` imports, so the
 * SAME code path runs in Node (the `/live` harness, ui-smoke) and inside
 * workerd (vitest-plugin test-apps). Anything that needs the filesystem —
 * e.g. the harness's stored-session cache — layers on top rather than living
 * here.
 *
 * The loop costs ~1.4 s standalone and ~0.9 s marginal inside a running suite
 * (measured 2026-07-21, `tasks/email-latency-cf-vs-resend.md`). That is cheap
 * enough that speed is never a reason to drop to a lower rung.
 */
import { waitForEmail, extractMagicLink, uniqueTestEmail } from '@lumenize/email-test/client';
import { MeshClient, SIGNUP_TICKET_COOKIE, hostOrigin } from '@lumenize/mesh/client';
import { NebulaClient, ABOUT_ID } from '@lumenize/resources/client';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';

/** Cookie-aware fetch. `@lumenize/testing`'s `Browser` satisfies this, as does global `fetch`. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface EmailLoginOptions {
  /**
   * The platform host's origin, where every session route answers —
   * `http://platform.lumenize.localhost:<port>` for a local stack, the same host for an in-process
   * vitest-plugin Worker, `https://platform.lumenize-test.dev` deployed. Trailing slash ok.
   */
  baseUrl: string;
  /** The membership whose cookie this login is for — its scope names the cookie. */
  authScope: string;
  /** TEST_TOKEN for the deployed email-test Worker. */
  testToken: string;
  /**
   * Identity to log in. Defaults to a fresh `test-<uuid>@lumenize-test.dev`, which is
   * both routed by the catch-all AND unique — so concurrent logins can't steal
   * each other's magic link.
   */
  email?: string;
  /**
   * Cookie-aware fetch to drive the flow with. Pass a `Browser` instance's
   * `fetch` when you want the refresh cookie captured in its jar (the usual
   * case for tests); omit to use global `fetch` and work from the returned
   * `refreshToken` (the usual case for a harness that persists a session).
   */
  fetchImpl?: FetchLike;
  /**
   * Where the magic link comes from — the ADR-009 rung, made explicit:
   *
   * - `'email'` (default, **rung 1**) — the real thing: the server sends, the deployed
   *   email-test Worker receives, the link arrives over a WebSocket push.
   * - `'test-mode'` (**rung 2**) — the server returns `magicLinkUrl` in the response body
   *   instead of sending. Requires `AUTH_TEST_MODE=true` on the worker.
   *
   * ⚠️ Rung 2 is **still real server issuance** — real `MagicLinks` row, real consume, real
   * cookie, real JWT. The ONLY thing it skips is the email hop. It is emphatically not a
   * client-side mint (rung 3), and it is a legitimate choice for an isolated unit lane that
   * shouldn't take a network dependency. Prefer `'email'` wherever the lane can afford it.
   */
  channel?: 'email' | 'test-mode';
  /** Turnstile bypass token. Omit where Turnstile is off — it is, in local dev. */
  bypassToken?: string;
  /** Email-wait ceiling. Default 60 s (the loop is ~1.4 s; this is slack, not an expectation). */
  timeout?: number;
  /**
   * The nickname the accept sends, as the consent screen collects one on every accept. Defaults
   * to the address's local part, `test-1a2b…` for `test-1a2b…@lumenize-test.dev`. `null` posts the
   * scope alone, which no consent screen does, for a scenario that needs a Profile nobody wrote.
   */
  nickname?: string | null;
}

/** The nickname a login sends for `email`: `nickname` as given, `null` included, else the address's local part. */
export function nicknameFor(email: string, nickname?: string | null): string | null {
  return nickname === undefined ? email.split('@')[0]! : nickname;
}

export interface EmailSession {
  /** The refresh cookie's value — a real credential. NEVER log it. */
  refreshToken: string;
  /** The membership's scope, which names its cookie: `__Host-refresh-token.{authScope}`. */
  authScope: string;
  email: string;
  savedAt: string;
}

const BYPASS_HEADER = 'x-lumenize-turnstile-bypass';

/** A lock older than this is taken as abandoned: a round trip is a few seconds, its email wait 60 s. */
const MAILBOX_LOCK_STALE_MS = 180_000;
/** How long a sign-in waits for others to the same address before giving up. */
const MAILBOX_LOCK_WAIT_MS = 300_000;

/**
 * Run one email round trip (arm the waiter, ask for the mail, read its link) with no other round
 * trip to the same address in flight on this machine. Two waiters on one address both resolve with
 * the first mail, so two concurrent sign-ins as a shared address, such as a deployed sweep's shared
 * app owner at `--concurrency=2`, click one link twice and the second gets `link_used` (2026-10-07).
 * A lock directory per address under the OS temp dir serializes them across the sweep's processes.
 * Inside workerd, which loads this file too, the round trip runs unlocked.
 */
async function withMailbox<T>(email: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers') return fn();
  const { mkdirSync, rmSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { createHash } = await import('node:crypto');
  const dir = join(tmpdir(), 'lumenize-mailbox-locks');
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 24));
  for (const started = Date.now(); ;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e;
      let age = 0;
      try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; } // released meanwhile
      if (age > MAILBOX_LOCK_STALE_MS) { rmSync(lock, { recursive: true, force: true }); continue; }
      if (Date.now() - started > MAILBOX_LOCK_WAIT_MS) {
        throw new Error(`waited ${MAILBOX_LOCK_WAIT_MS / 1000}s for another sign-in as ${email} to finish`);
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Where a round trip's link comes from ({@link EmailLoginOptions}), and what reading it needs. */
type LinkSource = Pick<EmailLoginOptions, 'channel' | 'timeout'> & { testToken?: string };

/**
 * The link mailed to `email` once `ask` has asked for it: out of the letter that arrives, or out of
 * the answer in test mode. `null` when `ask` answers `null`, since then nothing was mailed.
 *
 * ⚠️ **The waiter filters on the recipient alone.** A letter's `instance` tag depends on which route
 * sent it, and an `ask` that falls back to another route is mailed under another tag.
 */
async function mailedLink(
  email: string, { channel = 'email', testToken, timeout = 60_000 }: LinkSource, ask: () => Promise<string | null | undefined>,
): Promise<string | null> {
  if (channel === 'test-mode') {
    const link = await ask();
    if (link === undefined) {
      throw new Error("channel 'test-mode' but no magicLinkUrl came back: AUTH_TEST_MODE must be \"true\" on the Worker");
    }
    return link;
  }
  if (!testToken) throw new Error("channel 'email' reads the letter from the email-test Worker, which needs testToken");
  return withMailbox(email, async () => {
    const waiter = waitForEmail({ testToken, to: email, timeout });
    try {
      return await ask() === null ? null : extractMagicLink(await waiter.emailPromise);
    } finally {
      waiter.cleanup();
    }
  });
}

/** Every refresh cookie's name: the prefix, then the membership's scope. */
const REFRESH_COOKIE_PREFIX = '__Host-refresh-token.';

/** One membership's refresh cookie as a browser presents it. */
export function refreshCookie(scope: string, token: string): string {
  return `${refreshCookieName(scope)}=${token}`;
}

/** The name of the platform host's refresh cookie for a membership of `scope`. */
export function refreshCookieName(scope: string): string {
  return `${REFRESH_COOKIE_PREFIX}${scope}`;
}

/** A scope's own host, at the platform host's port — where a page on that scope lives. */
export function scopeOriginFrom(platformUrl: string, scope: string): string {
  const url = new URL(platformUrl);
  if (!url.hostname.startsWith('platform.')) {
    throw new Error(`expected the platform host's origin, got ${url.origin}`);
  }
  const deployment = `${url.protocol}//${url.hostname.slice('platform.'.length)}`;
  return hostOrigin({ kind: 'scope', scope }, deployment, url.origin);
}

/**
 * The refresh cookie a consume set FOR A GIVEN SCOPE.
 *
 * ⚠️ **A consume sets one cookie per membership of the address (mint-all), so "the first cookie" is
 * not something a caller can rely on.** Each is named for its membership's scope, so the scope is
 * read back from the name.
 */
export function refreshTokenForScope(headers: string[], scope: string): string | undefined {
  const name = `${REFRESH_COOKIE_PREFIX}${scope}=`;
  for (const c of headers) {
    if (c.startsWith(name)) return c.slice(name.length).split(';')[0];
  }
  return undefined;
}

/** The token a link carries, and where its page's requests go. */
function linkParts(link: string): { origin: string; token: string } {
  const url = new URL(link);
  const token = url.searchParams.get('token');
  if (!token) throw new Error(`no token in the link's ${url.pathname}`);
  return { origin: url.origin, token };
}

const FROM_THE_PAGE = { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' };

/** What a link's page asks as it loads, `POST /auth/magic-link/lookup`: whether the link is spent, and
 *  the pending membership it opens. It consumes nothing. */
export async function lookupLink(link: string, fetchImpl: FetchLike = fetch): Promise<{
  spent?: boolean; pending?: { scope: string; invited: boolean; invitedByName?: string };
}> {
  const { origin, token } = linkParts(link);
  const res = await fetchImpl(`${origin}/auth/magic-link/lookup`, { method: 'POST', headers: FROM_THE_PAGE, body: JSON.stringify({ token }) });
  if (res.status !== 200) throw new Error(`the link page's lookup answered ${res.status}`);
  return res.json();
}

/**
 * Press a link's page's button — the page's same-origin `POST /auth/magic-link`, on the host the
 * link names, as sent. The page's own `GET` changes nothing, so this is the one request that
 * consumes. For a link that opens a pending membership — a Star claim's or an invite's — it is the
 * consent screen's Accept, and `body` carries the names the screen collects.
 */
export async function consumeLink(
  link: string, fetchImpl: FetchLike = fetch, body: Record<string, unknown> = {},
): Promise<Response> {
  const { origin, token } = linkParts(link);
  return fetchImpl(`${origin}/auth/magic-link`, { method: 'POST', headers: FROM_THE_PAGE, body: JSON.stringify({ token, ...body }) });
}

/**
 * Submit the signup form as its page does, holding the ticket `proved` handed over: a signup link's
 * trade ({@link tradeSignupLink}), or the pressed button of a sign-in link whose address has no account
 * ({@link consumeLink}). A name left out is its slug made into words. The harness deletes the account
 * it founds.
 */
export async function submitSignup(
  baseUrl: string, proved: Response,
  form: { email: string; slug: string; appSlug: string; nickname?: string; accountName?: string; appName?: string },
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  const ticket = setCookieHeaders(proved).map((c) => c.split(';')[0]!).find((c) => c.startsWith(`${SIGNUP_TICKET_COOKIE}=`));
  if (!ticket) throw new Error(`the link set no signup ticket (${proved.status}): ${(await proved.clone().text()).slice(0, 200)}`);
  const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/auth/signup`, {
    method: 'POST', headers: { ...FROM_THE_PAGE, Cookie: ticket },
    body: JSON.stringify({ nickname: HARNESS_NICKNAME, accountName: nameOfSlug(form.slug), appName: nameOfSlug(form.appSlug), ...form }),
  });
  if (res.ok) recordFoundedAccount(form.slug, form.email);
  return res;
}

/** What the signup page does with the link it was opened from: trade its token for a signup ticket. */
export function tradeSignupLink(link: string, fetchImpl: FetchLike = fetch): Promise<Response> {
  const { origin, token } = linkParts(link);
  return fetchImpl(`${origin}/auth/signup-ticket/from-link`, { method: 'POST', headers: FROM_THE_PAGE, body: JSON.stringify({ token }) });
}

/** The nickname a caller of {@link acceptMembership} or {@link submitSignup} sends when it names none. */
const HARNESS_NICKNAME = 'Harness';

/**
 * Take up a membership on Home — `accept-membership`, naming the scope whose cookie it presents,
 * with the nickname Home's consent card collects, which the accept writes to the Profile.
 *
 * A plain login link places a pending membership's cookie without accepting it, which is what this
 * is for; a Star claim's or an invite's own link accepts as it is consumed. An already-accepted
 * membership changes nothing but the names it carries. `null` sends the scope alone, which no
 * consent screen does.
 */
export async function acceptMembership(
  baseUrl: string, refreshToken: string, scope: string, fetchImpl: FetchLike = fetch,
  nickname: string | null = HARNESS_NICKNAME,
): Promise<void> {
  const origin = baseUrl.replace(/\/$/, '');
  const res = await fetchImpl(`${origin}/auth/accept-membership`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Cookie: refreshCookie(scope, refreshToken) },
    body: JSON.stringify({ scope, ...(nickname === null ? {} : { nickname }) }),
  });
  if (!res.ok) throw new Error(`accept-membership ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/**
 * Take a membership up on Home only while it is pending, since Home offers its Accept for a pending
 * row alone. The card's own nickname pre-fills the consent, as the modal does, and `nickname` stands
 * in when the card has none. An accepted membership is left as it is, so a login that finds one
 * changes none of the person's names.
 */
export async function acceptIfPending(
  baseUrl: string, refreshToken: string, scope: string, fetchImpl: FetchLike = fetch,
  nickname: string | null = HARNESS_NICKNAME,
): Promise<void> {
  const origin = baseUrl.replace(/\/$/, '');
  const res = await fetchImpl(`${origin}/auth/pending-membership`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Cookie: refreshCookie(scope, refreshToken) },
    body: JSON.stringify({ scope }),
  });
  if (!res.ok) throw new Error(`pending-membership ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const card = await res.json() as { accepted: boolean; nickname?: string };
  if (card.accepted) return;
  await acceptMembership(origin, refreshToken, scope, fetchImpl, card.nickname ?? nickname);
}

/**
 * `POST /auth/refresh-token` as a page on `scope`'s host sends it — `Origin` names the page, the
 * cookies ride, no body — and the raw answer, for a caller that asserts a refusal.
 */
export function refreshFromPage(
  baseUrl: string, scope: string, cookieHeader: string, fetchImpl: FetchLike = fetch,
): Promise<Response> {
  const origin = baseUrl.replace(/\/$/, '');
  return fetchImpl(`${origin}/auth/refresh-token`, {
    method: 'POST', headers: { Origin: scopeOriginFrom(origin, scope), Cookie: cookieHeader },
  });
}

/** `POST /auth/home-summary` as Home on the platform host sends it, and the raw answer. */
export function homeSummary(baseUrl: string, cookieHeader: string, fetchImpl: FetchLike = fetch): Promise<Response> {
  return fetchImpl(`${baseUrl.replace(/\/$/, '')}/auth/home-summary`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Cookie: cookieHeader },
    body: '{}',
  });
}

/**
 * Accept an invite on its link's page and come back with the session it set — the invitee's whole
 * arrival, in one call. The page's Accept consumes the link and accepts the membership together, so
 * the cookie it sets mints at once.
 *
 * The consume's response is returned because scenarios legitimately assert on it — its `redirect`
 * is the landing contract. A scenario testing consent ITSELF must NOT use this.
 */
export async function acceptInviteAndLogin(options: {
  baseUrl: string;
  /** The `/auth/magic-link?token=…` URL from the invitation, followed as sent. */
  inviteLink: string;
  /** The scope being joined — picks the cookie by name and names what is consented to. */
  scope: string;
  fetchImpl?: FetchLike;
  /** The names the consent screen collects. */
  names?: { nickname?: string; name?: string };
}): Promise<{ refreshToken: string; clicked: Response }> {
  const { inviteLink, scope, fetchImpl = fetch } = options;
  const clicked = await consumeLink(inviteLink, fetchImpl, options.names ?? {});
  return { refreshToken: await cookieFor(clicked, scope), clicked };
}

/** Read Set-Cookie across runtimes — `getSetCookie()` in Node/workerd, single header elsewhere. */
export function setCookieHeaders(res: Response): string[] {
  const multi = res.headers.getSetCookie?.();
  if (multi && multi.length > 0) return multi;
  const single = res.headers.get('Set-Cookie');
  return single ? [single] : [];
}

// ─── Shared primitives ────────────────────────────────────────────────────────
// The vitest-free core. `test/test-helpers.ts` builds its `expect`-flavoured surface
// on top of these instead of re-implementing the HTTP shapes — same endpoints, same
// 409 semantics, one place. (No host rewriting anywhere: every emailed link is followed AS SENT.)
// Keep them free of `vitest` and `cloudflare:*` so the Node harness can use them.
//
// Why two surfaces still exist (the accurate reasons — commit 3c6641f's message got
// one of them wrong and it should not be inherited):
//   1. `test-helpers.ts` imports `expect` from vitest. The Node harness cannot, so it
//      cannot consume that module at all. This is the real separator.
//   2. `refreshAccessToken` takes an EXPLICIT refresh token because `harness/lib/
//      prod-drive.ts` persists a session to `.prod-session.json` and refreshes on a
//      LATER PROCESS invocation. A cookie jar is per-`Browser`-instance and in-memory,
//      so it cannot span processes. Nothing to do with Node.
// ⚠️ NOT a reason: "the Node harness can't use the cookie jar." It can and does —
// `@lumenize/testing`'s `Browser` is Node-safe (no workerd-only imports) and the
// harness constructs it directly. Pass `fetchImpl: browser.fetch` and the jar captures
// the refresh cookie exactly as it does under vitest; that is the normal path here.


/**
 * Every account this process founded, with its founder's address. The `/live` harness deletes them
 * when a scenario ends, which hands back the certificate pack each one's first app ordered
 * (`harness/lib/shared-app.ts`); nothing else reads it.
 */
export const foundedAccounts: Array<{ universe: string; email: string }> = [];

/** Note an account the signup form founded, once however often the form is sent. */
export function recordFoundedAccount(universe: string, email: string): void {
  if (!foundedAccounts.some((a) => a.universe === universe)) foundedAccounts.push({ universe, email });
}

/** Keep `universe` past the scenario that founded it: an account the run or the target shares. */
export function keepFoundedAccount(universe: string): void {
  const at = foundedAccounts.findIndex((a) => a.universe === universe);
  if (at >= 0) foundedAccounts.splice(at, 1);
}

/** Who asks for a letter, and how it gets past Turnstile. */
interface LetterRequest { baseUrl: string; fetchImpl?: FetchLike; bypassToken?: string }

/** `POST` a request that mails a letter, past Turnstile where `bypassToken` says how. */
function postForLetter(
  route: 'email-signup-link' | 'email-magic-link' | 'claim-star', body: Record<string, unknown>,
  { baseUrl, fetchImpl = fetch, bypassToken }: LetterRequest,
): Promise<Response> {
  return fetchImpl(`${baseUrl.replace(/\/$/, '')}/auth/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(bypassToken ? { [BYPASS_HEADER]: bypassToken } : {}) },
    body: JSON.stringify(body),
  });
}

/** The link in such a request's answer, which only a Worker in test mode puts there. */
async function linkInAnswer(res: Response, what: string): Promise<string | undefined> {
  // 403 here usually means Turnstile blocked us: a missing or stale bypassToken.
  if (!res.ok) throw new Error(`${what} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { magicLinkUrl?: string }).magicLinkUrl;
}

/** `POST email-signup-link`, as the signup page asks for its letter. Returns the link in test mode, and
 *  `undefined` otherwise, when it arrives by email. A waiter tags it `_scopeless`. */
export async function requestSignupLink(options: LetterRequest & { email: string }): Promise<string | undefined> {
  return linkInAnswer(await postForLetter('email-signup-link', { email: options.email }, options), 'email-signup-link');
}

/** An account to found, by the names and addresses its founder types. A name left out is its slug made
 *  into words, and a nickname left out is the address's local part. */
type FoundingOptions = Omit<EmailLoginOptions, 'authScope' | 'testToken' | 'email' | 'nickname'> & {
  email: string; universe: string; appSlug: string; testToken?: string;
  nickname?: string; accountName?: string; appName?: string;
};

/** Send the form with the ticket `proved` handed over ({@link submitSignup}). `null` when the address is taken. */
async function foundWith(proved: Response, options: FoundingOptions): Promise<EmailSession | null> {
  const { baseUrl, universe, appSlug, email, fetchImpl = fetch, nickname, accountName, appName } = options;
  const res = await submitSignup(baseUrl, proved, {
    email, slug: universe, appSlug, nickname: nickname ?? nicknameFor(email)!,
    ...(accountName ? { accountName } : {}), ...(appName ? { appName } : {}),
  }, fetchImpl);
  if (res.ok) return sessionFrom(res, universe, email);
  const refusal = await res.text();
  if (/"error":"(slug_taken|already_yours)"/.test(refusal)) return null;
  throw new Error(`signup ${res.status} for ${universe}: ${refusal.slice(0, 200)}`);
}

/**
 * Found an account and its first app, `{universe}.{appSlug}` with its `.dev` Star, as a person does
 * from the signup page: the letter it mails, its link traded for a ticket, and the form. Submitting the
 * form is the acceptance, so its answer already holds the session. `null` when the address is taken, by
 * `email` or by anyone.
 */
export async function foundAccount(options: FoundingOptions): Promise<EmailSession | null> {
  const { baseUrl, email, fetchImpl, bypassToken } = options;
  const link = await mailedLink(email, options, () => requestSignupLink({ baseUrl, email, fetchImpl, bypassToken }));
  return foundWith(await tradeSignupLink(link!, fetchImpl), options);
}

/**
 * Sign in to the account `universe`, or found it where it does not stand yet, from the one letter the
 * login page mails. The answer to its link's button says which. A cookie for the account signs in. A
 * person with no membership anywhere gets a signup ticket, and one who is a member elsewhere trades a
 * session for theirs, as Home's "Create a new account" does. Throws when somebody else holds the address.
 */
export async function signInOrFound(options: FoundingOptions): Promise<{ session: EmailSession; founded: boolean }> {
  const { baseUrl, universe, email, fetchImpl = fetch, bypassToken } = options;
  const link = await mailedLink(email, options, () => requestMagicLink({ baseUrl, email, fetchImpl, bypassToken }));
  const pressed = await consumeLink(link!, fetchImpl);
  const cookies = setCookieHeaders(pressed);
  if (refreshTokenForScope(cookies, universe)) {
    const session = await sessionFrom(pressed, universe, email);
    await acceptIfPending(baseUrl, session.refreshToken, universe, fetchImpl, nicknameFor(email, options.nickname));
    return { session, founded: false };
  }
  const elsewhere = cookies.find((c) => c.startsWith(REFRESH_COOKIE_PREFIX))?.split(';')[0];
  const proved = !elsewhere ? pressed : await fetchImpl(`${baseUrl.replace(/\/$/, '')}/auth/signup-ticket/from-session`, {
    method: 'POST', headers: { ...FROM_THE_PAGE, Cookie: elsewhere },
    body: JSON.stringify({ scope: elsewhere.slice(REFRESH_COOKIE_PREFIX.length, elsewhere.indexOf('=')) }),
  });
  const session = await foundWith(proved, options);
  if (!session) throw new Error(`"${universe}" stands already, and ${email} holds no membership there`);
  return { session, founded: true };
}

/**
 * POST `email-magic-link` — the SCOPE-LESS login request.
 *
 * Returns the link URL in test mode, `undefined` in email mode.
 *
 * ⚠️ **It takes no scope, because there is no longer one to take.** The
 * `/auth/{scope}/email-magic-link` sibling is retired: naming a scope up front forced a caller to
 * KNOW their scope before proving anything, which is the enumeration the prove-then-choose design
 * deletes. The consume hands back EVERY membership the address holds, so a caller wanting one in
 * particular picks its cookie out of the set (`refreshTokenForScope`).
 *
 * ⚠️ **A waiter on this mail must be tagged `_scopeless`**, not with a universe — a request that
 * names no scope cannot tag its mail with one, and a mis-tagged waiter hangs for its full timeout
 * and reads as a slow boot.
 */
export async function requestMagicLink(options: LetterRequest & {
  email: string;
  /** A page on this deployment to come back to — checked by the server, which stores it with the link. */
  returnTo?: string;
}): Promise<string | undefined> {
  const { email, returnTo } = options;
  const res = await postForLetter('email-magic-link', { email, ...(returnTo ? { return_to: returnTo } : {}) }, options);
  return linkInAnswer(res, 'email-magic-link');
}

/**
 * POST `claim-star` — the open Star self-signup, and the one way a tenant Star comes to exist. Mints
 * a `scopeAdmin` star-scoped admin AT the star scope and issues its claim link in one call. Returns
 * the link in test mode, `undefined` in email mode, or `null` on 409 (already claimed — fall through
 * to an ordinary login for the existing identity).
 *
 * ⚠️ Requires the parent galaxy to exist, and refuses reserved environment slugs (`dev`). Nobody
 * founds a `{u}.{g}.dev` workspace — it is born with its galaxy — so drive it from a covering admin.
 */
export async function requestStarClaim(
  options: LetterRequest & { universeGalaxyStarId: string; email: string },
): Promise<string | null | undefined> {
  const { universeGalaxyStarId, email } = options;
  const res = await postForLetter('claim-star', { universeGalaxyStarId, email }, options);
  return res.status === 409 ? null : linkInAnswer(res, `claim-star of ${universeGalaxyStarId}:`);
}

/**
 * Provision a tenant Star and log in AS ITS FOUNDER — a real, star-scoped session whose refresh
 * cookie is `__Host-refresh-token.{u}.{g}.{s}` and whose token carries an **exact-star** `authScope`.
 *
 * This is what {@link provisionAndLogin} cannot give you. That helper climbs: it founds the
 * *universe* and returns a universe-admin token whose scope `{u}` merely *covers* the star. The
 * difference is not cosmetic — a universe admin is admin everywhere above the star too, so any test
 * asserting confinement passes vacuously under it (ADR-015). Use this wherever the fixture means "an
 * admin **at** this star".
 *
 * The universe and galaxy above still have to exist, and only their own admin may create them, so
 * steps 1–2 remain the climb. Step 3 is the new capability: `claim-star` mints the star-scoped admin and emails
 * the link in one open call.
 *
 * ⚠️ `star` must NOT be a reserved environment slug (`dev`) — see {@link requestStarClaim}.
 */
export async function provisionStarAdmin(
  options: Omit<EmailLoginOptions, 'authScope'> & {
    scope: string;
    /** Whether the app above stands already, such as a `/live` run's shared one. Otherwise a stranger,
     *  `owner-{email}`, founds it. A claim is open, so nobody signs in to an app that stands. */
    appStands?: boolean;
  },
): Promise<{ accessToken: string; sub: string; session: EmailSession }> {
  // `nickname` is the Star's admin's, never the owner's above it, so it stays out of `rest`.
  const { scope, baseUrl, testToken, fetchImpl = fetch, bypassToken, timeout, appStands, nickname: _starAdminNickname, ...rest } = options;
  const email = options.email ?? uniqueTestEmail();
  const origin = baseUrl.replace(/\/$/, '');
  const parts = scope.split('.');
  if (parts.length !== 3) {
    throw new Error(`provisionStarAdmin needs a 3-segment star scope, got "${scope}"`);
  }
  const [universe, galaxy] = parts;

  // 1–2. The universe + galaxy above the star, provisioned by the universe admin (a DIFFERENT
  //      identity from the star-scoped admin — which is the point: the star-scoped admin is a stranger).
  //      ⚠️ On a fetch of its own, never the caller's: a different person is a different browser, and
  //      a browser holding the owner's cookie gets the owner's token on every page beneath, since
  //      the refresh picks the broadest admin membership the cookies reach.
  if (!appStands) {
    await provisionAndLogin({
      ...rest, baseUrl, testToken, bypassToken, timeout, fetchImpl: fetch,
      scope: `${universe}.${galaxy}`, email: `owner-${email}`,
    });
  }

  // 3. Claim the star as the tenant. Open — no admin in the loop, no token needed. `null` says it is
  //    claimed already (a second Browser for the same admin), and an ordinary login then works,
  //    because a claimed Star HAS an identity.
  const link = await mailedLink(email, options, () =>
    requestStarClaim({ baseUrl: origin, universeGalaxyStarId: scope, email, fetchImpl, bypassToken }));
  // The claim's page is its consent screen, so its Accept consumes and accepts, with the nickname
  // the screen collects.
  const nickname = nicknameFor(email, options.nickname);
  const session = link === null
    ? await loginViaEmail({ ...options, email, authScope: scope })
    : await sessionFrom(await consumeLink(link, fetchImpl, nickname === null ? {} : { nickname }), scope, email);

  const { accessToken, sub } = await refreshAccessToken(origin, session, scope, fetchImpl);
  return { accessToken, sub, session };
}

/**
 * Log in for real: POST the magic-link request → catch the email via the email-test Worker →
 * press the link page's Continue → capture the membership's refresh cookie → accept it on Home.
 *
 * No test-mode bypass and no synthetic mint — this walks the same path a user
 * walks, which is the whole point: a shortcut path exercises different code, and
 * the divergence is where the bugs were hiding.
 */
export async function loginViaEmail(options: EmailLoginOptions): Promise<EmailSession> {
  const { baseUrl, authScope, email = uniqueTestEmail(), fetchImpl = fetch, bypassToken } = options;
  const link = (await mailedLink(email, options, () => requestMagicLink({ baseUrl, email, fetchImpl, bypassToken })))!;
  const session = await sessionFrom(await consumeLink(link, fetchImpl), authScope, email);
  // A plain link accepts nothing, so a pending membership is taken up on Home, as its holder
  // would; an accepted one is left as it is.
  await acceptIfPending(baseUrl, session.refreshToken, authScope, fetchImpl, nicknameFor(email, options.nickname));
  return session;
}

/** The refresh cookie `answer` set for `scope`: a pressed link's, or the signup form's. Its failure says
 *  WHY: the body carries the auth layer's own error code when the call was refused, and the other
 *  cookies' names separate "the server never set it" from "our client dropped it". */
async function cookieFor(answer: Response, scope: string): Promise<string> {
  const cookies = setCookieHeaders(answer);
  const refreshToken = refreshTokenForScope(cookies, scope);
  if (refreshToken) return refreshToken;
  throw new Error(
    `the answer (${answer.status}) set no refresh cookie for "${scope}": ` +
    `body=${(await answer.clone().text().catch(() => '')).slice(0, 200)}; Set-Cookie names=${cookies.map((c) => c.split('=')[0]).join(', ') || '(none)'}`,
  );
}

/** The session `answer` set for `scope` ({@link cookieFor}). */
async function sessionFrom(answer: Response, scope: string, email: string): Promise<EmailSession> {
  return { refreshToken: await cookieFor(answer, scope), authScope: scope, email, savedAt: new Date().toISOString() };
}

/**
 * Exchange a refresh token for an access token whose `aud` is `activeScope` — the refresh a page on
 * `activeScope`'s host sends: `Origin` names that page, the membership's cookie rides, no body. Not
 * Turnstile-gated, so no bypass token is involved. The answer carries the session it came from as
 * `refresh`, so a driver handed it holds that cookie and refreshes as the page would.
 */
export async function refreshAccessToken(
  baseUrl: string,
  session: Pick<EmailSession, 'refreshToken' | 'authScope'>,
  activeScope: string,
  fetchImpl: FetchLike = fetch,
): Promise<{ accessToken: string; sub: string; refresh: Pick<EmailSession, 'refreshToken' | 'authScope'> }> {
  const origin = baseUrl.replace(/\/$/, '');
  const res = await fetchImpl(`${origin}/auth/refresh-token`, {
    method: 'POST',
    headers: {
      Origin: scopeOriginFrom(origin, activeScope),
      Cookie: refreshCookie(session.authScope, session.refreshToken),
    },
  });
  if (!res.ok) throw new Error(`refresh-token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const { access_token, sub } = (await res.json()) as { access_token: string; sub: string };
  return { accessToken: access_token, sub, refresh: { refreshToken: session.refreshToken, authScope: session.authScope } };
}

/**
 * Provision a scope and log in as its real admin — the rung-1 path for a scope
 * that does not exist yet.
 *
 * Why this and not just `loginViaEmail`: **login never mints an identity.** An address holding no
 * membership gets a link whose Continue sends it to sign up, holding no refresh cookie. An account is
 * founded by the signup form alone ({@link submitSignup}), which mints the universe's admin.
 *
 * So: found the **universe** with the requested galaxy as its first app, or sign in where it stands
 * already ({@link signInOrFound}), then create what is left beneath it with that admin's token. A universe admin holds
 * dominion over every scope below, which is what lets a caller drive a star it never logged into
 * directly — the same shape prod uses (`prodLogin`'s root cookie, refreshed on the target's page).
 *
 * A galaxy the form did not write, since the universe stood already, is created the one way a
 * session creates one, `NebulaAuthFacade.createGalaxy`, on a short-lived mesh client
 * ({@link createGalaxyViaFacade}). A scope with no galaxy segment founds the first app `first`. A
 * tenant Star is founded the one way any comes to exist, by its own claimer, who then accepts it
 * ({@link foundTenantStar}); the universe admin's dominion is what drives it. To log in AS a star's
 * own admin, use {@link provisionStarAdmin}.
 *
 * @param scope 1–3 dot-separated segments (`u`, `u.g`, or `u.g.s`). Each level below the
 *              universe is created in order.
 */
export async function provisionAndLogin(
  options: Omit<EmailLoginOptions, 'authScope' | 'nickname'> & {
    scope: string;
    /** The founder's nickname, which the form requires. */
    nickname?: string;
    /**
     * The names the founder gives the account and its app: each defaults to its slug made into words
     * ({@link nameOfSlug}). They are then saved, as the page the founder waits on saves them. `false`
     * saves none, for a scenario about a scope with no name, and a new account's stay held for its
     * founder's page. Either way a name already there is kept.
     */
    names?: false | { account?: string; app?: string };
  },
): Promise<{ accessToken: string; sub: string; session: EmailSession }> {
  const { scope, baseUrl, testToken, fetchImpl = fetch, bypassToken, timeout } = options;
  const email = options.email ?? uniqueTestEmail();
  const origin = baseUrl.replace(/\/$/, '');
  const [universe, galaxy, star] = scope.split('.');
  const names = options.names || {};
  // 1. Found the universe, or sign in to the one that stands: the address may be this person's already.
  const { session, founded } = await signInOrFound({
    ...options, email, universe, appSlug: galaxy ?? 'first', accountName: names.account, appName: names.app,
  });

  // 2. Token at the universe, used to authorize the scope creations below it.
  let { accessToken, sub } = await refreshAccessToken(origin, session, universe, fetchImpl);

  // 3. Create each level below the universe the form did not write. The galaxy (born with its
  //    `.dev` Star) through the facade, where this universe admin's dominion licenses it; a tenant
  //    Star by its own claim.
  if (galaxy && !founded) {
    await createGalaxyViaFacade({ baseUrl: scopeOriginFrom(origin, universe), accessToken, sub, universeGalaxyId: `${universe}.${galaxy}` });
  }
  if (star && star !== 'dev') {
    await foundTenantStar({ baseUrl: origin, star: scope, testToken, bypassToken, channel: options.channel, timeout });
  }

  // 4. Save the names of the account and its app, as their founder's page does, so a page an admin
  //    opens later finds a name and asks for none.
  const app = galaxy ?? (founded ? 'first' : undefined);
  if (options.names !== false) {
    await nameAccountAndApp({
      baseUrl: origin, accessToken, sub, universe,
      account: names.account ?? nameOfSlug(universe),
      ...(app ? { app: { slug: app, name: names.app ?? nameOfSlug(app) } } : {}),
    });
  }

  // 5. Re-issue at the requested scope. `aud` becomes `scope`; dominion stays the admin's.
  if (scope !== universe) {
    ({ accessToken, sub } = await refreshAccessToken(origin, session, scope, fetchImpl));
  }
  return { accessToken, sub, session };
}

/**
 * Found a tenant Star the way a tenant does: its own `claim-star` by a fresh address, the emailed
 * link followed as sent, and that founder's Accept. Nothing is invited into a Star whose founder is
 * still pending, so a Star a caller means to use is founded whole. The founder is a stranger to
 * whoever asked, so their requests ride plain `fetch`, never the asker's cookie jar. Returns the
 * founder's address, or `null` when the Star was claimed already.
 */
export async function foundTenantStar(options: {
  baseUrl: string; star: string; testToken: string; bypassToken?: string;
  channel?: EmailLoginOptions['channel']; timeout?: number;
}): Promise<string | null> {
  const { star, bypassToken } = options;
  const founder = uniqueTestEmail();
  const link = await mailedLink(founder, options, () => requestStarClaim({
    baseUrl: options.baseUrl, universeGalaxyStarId: star, email: founder, bypassToken,
  }));
  if (link === null) return null;
  await sessionFrom(await consumeLink(link), star, founder); // the claim page's Accept
  return founder;
}

/** A slug made into words, the name a founder types when a scenario does not say: `inventory-counts` is "Inventory Counts". */
export function nameOfSlug(slug: string): string {
  return slug.split('-').map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w)).join(' ');
}

/**
 * Write the account's name, and its app's, as their founder: one Client on the account's host,
 * holding a token whose `aud` is the account, updates the account's `_About` at its own mesh node and
 * the app's at its Galaxy through `client.at`. A Client on the app's host could not write the
 * account's, since passage runs upward and dominion downward. Each is written only where it holds
 * no name, so scenarios that share an app write once; an update that loses a race to another writer's
 * name keeps theirs.
 */
export async function nameAccountAndApp(options: {
  baseUrl: string; accessToken: string; sub: string; universe: string;
  account: string; app?: { slug: string; name: string }; WebSocket?: unknown;
}): Promise<void> {
  const origin = options.baseUrl.replace(/\/$/, '');
  const client = new NebulaClient({
    baseUrl: scopeOriginFrom(origin, options.universe),
    platformOrigin: origin,
    instanceName: `${options.sub}.${crypto.randomUUID().slice(0, 8)}`,
    accessToken: options.accessToken,
    ...(options.WebSocket ? { WebSocket: options.WebSocket } : {}),
  } as ConstructorParameters<typeof NebulaClient>[0]);
  try {
    const { app } = options;
    await Promise.all([
      nameIfMissing(client.resources, options.account),
      ...(app ? [nameIfMissing(client.at({ bindingName: 'GALAXY', instanceName: `${options.universe}.${app.slug}` }).resources, app.name)] : []),
    ]);
  } finally {
    client[Symbol.dispose]();
  }
}

/** Update the `_About` `resources` reaches to hold `name`, unless it holds one already. */
async function nameIfMissing(resources: Pick<NebulaClient['resources'], 'read' | 'transaction'>, name: string): Promise<void> {
  const named = (entry: { value?: unknown } | null | undefined) => {
    const current = (entry?.value as { name?: unknown } | undefined)?.name;
    return typeof current === 'string' && current.trim() !== '';
  };
  const entry = await resources.read('_About', ABOUT_ID);
  if (!entry) throw new Error('no _About to name: the plane writes one on every mesh node');
  if (named(entry)) return;
  try {
    await resources.transaction({
      [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: entry.meta.validFrom, value: { ...(entry.value as object), name } },
    });
  } catch (error) {
    if (!named(await resources.read('_About', ABOUT_ID))) throw error;
  }
}

/** The mesh client `createGalaxyViaFacade` calls through: nothing but the base, which is abstract. */
class FacadeCaller extends MeshClient {}

/**
 * Create an app through `NebulaAuthFacade.createGalaxy` — the one way a session creates a galaxy —
 * on a short-lived mesh client holding `accessToken`, which must carry dominion over the universe.
 * The client is the same identity as the token, for one call, so it renews nothing (`testing.md`).
 * An app that already exists is success, for provisioning.
 */
export async function createGalaxyViaFacade(options: {
  baseUrl: string; accessToken: string; sub: string; universeGalaxyId: string; WebSocket?: unknown;
}): Promise<void> {
  const { baseUrl, accessToken, sub, universeGalaxyId } = options;
  const client = new FacadeCaller({
    baseUrl: baseUrl.replace(/\/$/, ''),
    instanceName: `${sub}.${crypto.randomUUID().slice(0, 8)}`,
    accessToken,
    refresh: async () => ({ access_token: accessToken, sub }),
    ...(options.WebSocket ? { WebSocket: options.WebSocket } : {}),
  } as ConstructorParameters<typeof MeshClient>[0]);
  try {
    await client.lmz.callAsync('AUTH_FACADE', undefined,
      client.ctn<AuthFacade>().createGalaxy(universeGalaxyId));
  } catch (e) {
    if ((e as { errorCode?: string }).errorCode !== 'slug_taken') throw e;
  } finally {
    client.disconnect();
  }
}

