/**
 * Worker token layer — the session lifecycle, on the platform host, over Workers KV + registry RPC
 * (composed via `routeAuthRequest`):
 *
 *  - `email-magic-link` (request) → registry creates the hashed `MagicLinks` row + sends the email.
 *  - `magic-link/lookup` and `magic-link` (the link's page) → a lookup that writes nothing, then the
 *    page's `POST`, which proves the mailbox, records the sessions, sets one refresh cookie per
 *    membership and accepts the link's pending membership through the one acceptance helper.
 *  - `report` → the person a link was sent to never asked for it, by that link's token.
 *  - `refresh-token` → the one route of these a page on a scope host calls: `Origin` names its scope,
 *    the cookies at or above it are read broadest first, and the JWT is minted here.
 *  - `home-summary`, `pending-membership`, `accept-membership` → Home, by cookie.
 *  - `logout` → expires every refresh cookie the request carries and revokes the records behind them,
 *    and ends the browser's signup ticket.
 *  - impersonation → {@link mintImpersonationToken}, reached from `AuthFacade.impersonate` and from
 *    the refresh on a persona's host.
 *  - a persona's invite → {@link acceptPersonaInvite}, reached from the Worker's `email` handler.
 *  - `signup-ticket/read` and `signup` → the form that founds an account, by its ticket's cookie.
 *
 * Invites are NOT here: every invite enters mesh-side through `AuthFacade`
 * (`@lumenize/mesh/auth/facade`); the invite's link is a magic link like any other.
 *
 * The JWT is minted HERE (the Worker holds the signing keys); `email` never enters it. All bearer
 * tokens (magic-link and refresh) are stored HASHED — the Worker hashes the raw refresh token and
 * passes only the hash to the registry.
 */
import { debug } from '@lumenize/debug';
import { generateRandomString, hashString } from '@lumenize/crypto';
import { signDeploymentJwt } from './deployment-keys';
import { buildAuthClaims, toRecordedClaims } from './access-claims';
import { hasDominionOver, isAtOrAbove, isPlatformScope, parseId, MAX_SLUG_LENGTH } from './parse-id';
import { verifyAccessToken } from './verify';
import {
  REGISTRY_INSTANCE_NAME, MINT_ALL_COOKIE_CAP,
  ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL, PERSONA_SESSION_TTL, MAGIC_LINK_TTL, RECOMMENDED_MIN_TTL_SECONDS,
  SIGNUP_TICKET_TTL, SIGNUP_TICKET_COOKIE, COMING_SOON_TAGS, GALAXY_CAP_MESSAGE, kvTtlSeconds, sameRefreshRecord,
} from './types';
import type {
  AcceptanceCredential, AcceptanceOutcome, ComingSoonTag, ConsumeMembership, ConsumePlan, LinkLookup,
  LinkRefusal, LinkReport, AuthClaims, CurrentSession, RefreshPut, RefreshTokenKV, ReportRefusal, ScopeLifecycleHooks, SessionCookie, SignupTicketView, TicketRefusal,
} from './types';
import { PLATFORM_PAGES, platformPageUrl } from './platform-pages';
import type { AuthRegistry, StandingAcceptance, FoundingResult } from './auth-registry';
import { checkedReturnTo, deploymentOrigin, hostOrigin, parseHost, personaAddress, personaMailDomain, personaSlugOfAddress, platformOrigin } from './hosts';
import type { HostTarget } from './hosts';
import { waitUntil } from 'cloudflare:workers';
import { rawRpcStub } from '../raw-rpc';

// ── error helpers ──────────────────────────────────────────────────────────────────────────────

/** `details` holds what a page needs beside the words, such as the account a refusal names. */
function errorResponse(status: number, error: string, description: string, details: Record<string, string | string[]> = {}): Response {
  return new Response(JSON.stringify({ error, error_description: description, ...details }), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

/** Basic email format validation: non-empty local part, @, non-empty domain. */
function isValidEmail(email: string): boolean {
  const atIdx = email.indexOf('@');
  return atIdx > 0 && atIdx < email.length - 1;
}

/** The registry stub (raw Workers RPC — the Registry is raw-DO infrastructure). */
function registry(env: Env): any {
  return (env as any).AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME);
}

/**
 * The identity reads, typed against the Registry class itself. `registry(env)` is `any`, so a
 * hand-written cast at the call site is all the compiler ever sees — and a cast cannot fail: rename
 * `profileId` on the returned row and the read is `undefined`, which is falsy and errors nowhere.
 * Naming the methods on the class puts a rename back in front of `tsc`, on the one method whose
 * acceptance conjunct decides whether the mint refuses.
 *
 * `getIdentityScope` is the ACCEPTED-only read and the mint's. Both are synchronous on the class and
 * arrive as promises over RPC, which `await` resolves either way.
 */
function identityReads(env: Env): Pick<AuthRegistry, 'getIdentityScope' | 'getAcceptedSubAt'> {
  return registry(env);
}

/**
 * The display names on the Profile `profileId`, to fill a form's fields with: `{}` for a person with
 * none, and for a caller that has no `profileId` to give, since a read would create a new invitee's
 * Profile near whoever loaded the page. The caller has already verified whose Profile it is; what may
 * be called on one is stated on `Profile.readDisplayNames`.
 *
 * A read that fails is logged and answers `{}`. Empty fields are a worse form, not a broken one.
 */
async function displayNames(profileId: string | undefined): Promise<{ nickname?: string; name?: string }> {
  if (profileId === undefined) return {};
  try {
    return await rawRpcStub('PROFILE', profileId).readDisplayNames() ?? {};
  } catch (e) {
    debug('nebula-auth.worker.displayNames').warn('display-name read failed (continuing)', { profileId, error: e });
    return {};
  }
}

/**
 * Open a session for each membership in `subs`: the Registry records them, then Workers KV holds
 * their records. Answers the raw refresh tokens in the same order, which only a cookie ever holds.
 * `linkTokenHash` is the link they spend, in the Registry's own write, and only then can it refuse.
 */
async function openSessions(env: Env, subs: string[], operationId: string): Promise<string[]>;
async function openSessions(env: Env, subs: string[], operationId: string, linkTokenHash: string): Promise<string[] | LinkRefusal>;
async function openSessions(
  env: Env, subs: string[], operationId: string, linkTokenHash?: string,
): Promise<string[] | LinkRefusal> {
  const opened = await Promise.all(subs.map(async (sub) => {
    const raw = generateRandomString(32);
    return { sub, raw, tokenHash: await hashString(raw) };
  }));
  const puts = await registry(env).recordSessions(
    opened.map(({ sub, tokenHash }) => ({ sub, tokenHash })),
    new Date(Date.now() + REFRESH_TOKEN_TTL * 1000).toISOString(), operationId, linkTokenHash,
  ) as RefreshPut[] | LinkRefusal;
  if ('refused' in puts) return puts;
  await putRefreshRecords(env, puts);
  return opened.map(({ raw }) => raw);
}

/**
 * Put each refresh record in Workers KV, then reap any the Registry no longer stands behind.
 *
 * The Worker writes because it is where the person is: KV is read-your-writes at the colo that
 * wrote, and the next read is that person's refresh. The Registry indexed each hash before it
 * answered, so a put never precedes its row. After each put, the Registry's current record for the
 * hash is read back; if the row is gone, or any value differs, the put is deleted, so a revoke or a
 * `setIdentityAdmin` landing between the Registry's answer and the put cannot leave a live record
 * nobody indexes. A reap logs `orphan-reaped` with the `sub` it put. There is no acting token: the
 * reap rolls back only its own request's write, and the revoke recorded its own principal.
 *
 * Returns the record each hash now stands for — the put's when it survived, else the Registry's
 * current one or `null` — so a caller that mints from it never mints from a reaped write.
 */
async function putRefreshRecords(env: Env, puts: RefreshPut[]): Promise<Array<RefreshTokenKV | null>> {
  const kv = (env as any).REFRESH_TOKEN_KV as KVNamespace;
  return Promise.all(puts.map(async ({ tokenHash, record }) => {
    await kv.put(`refresh:${tokenHash}`, JSON.stringify(record), { expirationTtl: kvTtlSeconds(record.expiresAt) });
    const current = await registry(env).getRefreshRecord(tokenHash) as RefreshTokenKV | null;
    if (sameRefreshRecord(current, record)) return record;
    await kv.delete(`refresh:${tokenHash}`);
    debug('nebula-auth.worker.token').warn('orphan-reaped', { sub: record.sub });
    return current;
  }));
}

/** Longest display name we store. A handle, not prose — the cap is what stops a byline becoming one. */
const DISPLAY_NAME_MAX = 64;

/**
 * Trim and bound a submitted display name; `undefined` for anything not worth storing.
 *
 * ⚠️ **The nickname is optional on the wire and required in the UI, and that asymmetry is
 * deliberate.** The consent screen will not enable Accept without one, which is where the
 * requirement belongs — a person is being asked how they wish to appear. Making it a 400 here would
 * instead break every programmatic accepter (the harness, personas, the test helpers) to re-state a
 * rule the screen already enforces, and an identity that somehow arrives without one degrades to the
 * existing "Someone" fallback rather than to a broken account. The full `name` is optional in BOTH
 * places — it has no display surface of its own yet.
 */
function normalizeDisplayName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, DISPLAY_NAME_MAX);
  return trimmed.length > 0 ? trimmed : undefined;
}

/** The whole JSON body, or `{}` when it is absent, empty, or not JSON at all. */
async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    return ((await request.json()) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
}

/**
 * `work`, which runs to its end even when the browser has gone: Cloudflare cancels a request's work
 * when its browser disconnects, unless `waitUntil` holds it. That is imported from
 * `cloudflare:workers`, since the route table is compiled once and has no request's context.
 */
function finished<T>(work: Promise<T>): Promise<T> {
  waitUntil(work.catch(() => {})); // the caller answers its failure, so this copy reports none
  return work;
}

/** Every refresh cookie's name: the prefix, then the membership's scope — `__Host-refresh-token.acme.crm`. */
export const REFRESH_COOKIE_PREFIX = '__Host-refresh-token.';

/**
 * A refresh cookie on the platform host, one per membership (ADR-022 § *The cookie rules*). `__Host-`
 * keeps it to `Secure`, `Path=/` and no `Domain`, so no other host can plant or overwrite it, and
 * `SameSite=Lax` lets a person arriving from an email or another site be recognised. `Max-Age` is the
 * FIXED refresh TTL; nothing slides it.
 */
function refreshCookie(scope: string, token: string, maxAge = REFRESH_TOKEN_TTL): string {
  return `${REFRESH_COOKIE_PREFIX}${scope}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

/**
 * What a persona's session cookie is named after the prefix: its Star's scope, with the last
 * segment spelled as the host spells the persona — `acme.crm.gerry--dev` for `gerry` in
 * `acme.crm.dev`. A slug refuses consecutive hyphens, so no scope has this name: it cannot collide
 * with a person's own cookie for the Star, and {@link refreshCookies} drops it as no scope, which
 * keeps a persona off Home and out of every route that reads a person's own cookies.
 */
function personaCookieName(star: string, persona: string): string {
  const segments = star.split('.');
  return `${segments.slice(0, -1).join('.')}.${persona}--${segments[segments.length - 1]}`;
}

/** The value of every persona session cookie a request carries, whatever persona each names. */
function personaSessionTokens(cookieHeader: string): string[] {
  return cookiesOf(cookieHeader)
    .filter(({ name, value }) => value && name.startsWith(REFRESH_COOKIE_PREFIX) && name.slice(name.lastIndexOf('.') + 1).includes('--'))
    .map(({ value }) => value);
}

/** The same cookie, expired. The attributes are the set-side ones: a browser discards a `__Host-`
 *  header without `Secure`, so an expiry without it would expire nothing. */
function expiredRefreshCookie(scope: string): string {
  return `${REFRESH_COOKIE_PREFIX}${scope}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/**
 * The signup ticket's cookie, short-lived by {@link SIGNUP_TICKET_TTL}. `HttpOnly` and `Strict`: no
 * script can read it, and a browser sends it only for a request that starts on our own site.
 */
function signupTicketCookie(rawTicket: string): string {
  return `${SIGNUP_TICKET_COOKIE}=${rawTicket}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SIGNUP_TICKET_TTL}`;
}

/** The ticket cookie, expired, for a logout and for "Use a different email". */
function expiredSignupTicketCookie(): string {
  return `${SIGNUP_TICKET_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

/** Every cookie in a `Cookie` header, as name and value. */
function cookiesOf(cookieHeader: string): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  for (const cookie of cookieHeader.split(';')) {
    const [name, ...rest] = cookie.trim().split('=');
    if (name) out.push({ name, value: rest.join('=') });
  }
  return out;
}

/**
 * The refresh cookies a request carries whose names parse as a scope, the platform root included,
 * broadest first. A name that parses as no scope is dropped unread. The name only NOMINATES: a
 * browser never sends a cookie whose record disagrees with its name, since the consume names each
 * from its record, but a client that is not a browser can send any `Cookie` header, so every reader
 * checks the record's own scope against the name before it trusts either.
 */
export function refreshCookies(cookieHeader: string): Array<{ scope: string; token: string }> {
  const out: Array<{ scope: string; token: string }> = [];
  for (const { name, value } of cookiesOf(cookieHeader)) {
    if (!name.startsWith(REFRESH_COOKIE_PREFIX) || !value) continue;
    const scope = name.slice(REFRESH_COOKIE_PREFIX.length);
    if (!isPlatformScope(scope)) {
      try { parseId(scope); } catch { continue; }
    }
    out.push({ scope, token: value });
  }
  const depth = (s: string) => (isPlatformScope(s) ? 0 : s.split('.').length);
  return out.sort((a, b) => depth(a.scope) - depth(b.scope));
}

// ── JWT mint ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Validate a caller-supplied `ttlSeconds`. Returns `{ ok: true }` when absent (use the default) or
 * acceptable, and `{ error }` naming what is wrong otherwise — callers narrow with `'error' in …`
 * and turn it into `400 invalid_request`. ⚠️ Both branches are truthy objects, so a truthiness test
 * would reject every request.
 *
 * ⚠️ **An ACCEPT-LIST over type AND range, not a rejection of the obvious bad case, and that is
 * load-bearing.** `buildAuthClaims` computes `exp: now + (ttlSeconds ?? ACCESS_TOKEN_TTL)`, so
 * a non-numeric value yields `exp: NaN` — which slips through *both* naive guards, since `NaN <= 0`
 * is `false` and `Math.min(NaN, ceiling)` is `NaN`. `signJwt` serializes with `JSON.stringify`,
 * which writes `NaN` as `null`; `verifyJwt`'s check is `if (payload.exp && payload.exp < now)`, and
 * a null `exp` is FALSY — so the token skips expiry and verifies **forever**. The client never
 * refreshes it either (`typeof exp !== 'number'`). A short access-TTL is what bounds a revoked or
 * demoted token while KV propagates (`security.md`), so an `exp`-less token deletes that bound.
 */
export function validateTtlSeconds(value: unknown): { error: string } | { ok: true } {
  if (value === undefined) return { ok: true };
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { error: '"ttlSeconds" must be an integer' };
  }
  if (value < 1) return { error: '"ttlSeconds" must be at least 1' };
  // ⚠️ NO upper bound here — the ceiling is CLAMPED, not rejected. Asking for more than
  // `ACCESS_TOKEN_TTL` is a preference the server shortens, and `expires_in` then reports what was
  // actually minted, which is what that field means. Only shapes that could produce an unbounded or
  // absent `exp` are refusals.
  return { ok: true };
}

/**
 * The longest access token this deployment mints: {@link ACCESS_TOKEN_TTL}, or less when
 * `AUTH_ACCESS_TOKEN_TTL` names a shorter whole number of seconds. The var can only SHORTEN —
 * a longer, malformed or empty value leaves the constant — so it never widens the window a revoked
 * token keeps working (`security.md`). A `/live` scenario that waits out a real lapse boots with it.
 */
export function accessTokenCeiling(env: { AUTH_ACCESS_TOKEN_TTL?: string }): number {
  const configured = Number(env.AUTH_ACCESS_TOKEN_TTL || NaN);
  return Number.isInteger(configured) && configured >= 1 && configured < ACCESS_TOKEN_TTL
    ? configured
    : ACCESS_TOKEN_TTL;
}

/**
 * The ONE clamp, so the two mint endpoints cannot diverge on the ceiling or on the advisory warn.
 * Returns the EFFECTIVE lifetime, which is what a caller reports as `expires_in` — a handler that
 * re-derived the clamp itself would be the divergence this exists to prevent.
 *
 * ⚠️ **Non-integers fall back to the default rather than being clamped**, which makes the `exp: NaN`
 * class structurally impossible here rather than merely guarded elsewhere: `Math.min(NaN, ceiling)`
 * is `NaN`, so a future third mint site that skipped {@link validateTtlSeconds} would otherwise mint
 * a token that never expires. The 400 still belongs at the request boundary — a throw from in here
 * would surface as a 500 through the router's catch — but the value that reaches the payload builder
 * is now safe on every path.
 */
function clampTtlSeconds(requested: number | undefined, ceiling: number, context: Record<string, unknown>): number {
  const effective = Number.isInteger(requested)
    ? Math.min(requested as number, ceiling)
    : ceiling;
  if (effective < RECOMMENDED_MIN_TTL_SECONDS) {
    debug('nebula-auth.worker.ttl.short').warn(
      'Requested token TTL is below the recommended minimum — honoured, but read both hazards', {
        ...context,
        requestedTtlSeconds: requested,
        effectiveTtlSeconds: effective,
        recommendedMinTtlSeconds: RECOMMENDED_MIN_TTL_SECONDS,
        hazards: [
          'a TTL at or below the client refresh-ahead window (30s) is born already due, so it re-mints continuously',
          'a shorter TTL bounds the SUBJECT side only — a demoted caller is still bounded by their own token lifetime plus KV propagation',
        ],
      });
  }
  return effective;
}

/**
 * Mint a Nebula access token (the JWT). Resolves BLUE/GREEN from env and composes the shared
 * {@link buildAuthClaims} claim-builder so this Worker mint and the Node test-util mint can
 * never drift. `email` is not a claim.
 *
 * Returns the token **and its effective lifetime** — the latter because the clamp lives here and a
 * handler needs the post-clamp value for `expires_in`.
 */
export async function mintAccessToken(
  env: Env,
  opts: {
    sub: string;
    universeGalaxyStarId: string;
    scopeAdmin: boolean;
    activeScope: string;
    /** The bearer's PUBLIC profile address → the bare `profileId` claim. */
    profileId: string;
    /** RFC 8693 delegation actor pair → the `act` claim (omitted when absent). */
    actor?: { sub: string; profileId: string };
    /**
     * Requested token lifetime. Clamped to {@link accessTokenCeiling} (it can only ever SHORTEN) and
     * warned about below {@link RECOMMENDED_MIN_TTL_SECONDS}. Validate with
     * {@link validateTtlSeconds} at the request boundary first — see its warning about `NaN`.
     */
    ttlSeconds?: number;
  },
): Promise<{ accessToken: string; effectiveTtlSeconds: number }> {
  // Widened: a Worker that sets no `AUTH_ACCESS_TOKEN_TTL` generates an `Env` without it.
  const effectiveTtlSeconds = clampTtlSeconds(opts.ttlSeconds, accessTokenCeiling(env as Env & { AUTH_ACCESS_TOKEN_TTL?: string }), {
    sub: opts.sub, activeScope: opts.activeScope,
  });
  const payload = buildAuthClaims({
    issuer: platformOrigin(deploymentOrigin(env)),
    sub: opts.sub,
    instanceName: opts.universeGalaxyStarId,
    activeScope: opts.activeScope,
    scopeAdmin: opts.scopeAdmin,
    profileId: opts.profileId,
    actor: opts.actor,
    ttlSeconds: effectiveTtlSeconds,
  });
  return { accessToken: await signDeploymentJwt(env, payload), effectiveTtlSeconds };
}

// ── email-magic-link (request) ─────────────────────────────────────────────────────────────────

/**
 * Request a login magic link. Turnstile is gated by the router. The registry inserts the hashed
 * `MagicLinks` row + sends the email (or, in test mode, returns the raw URL). **No identity is minted**
 * — the login-request path must never create membership.
 *
 * `return_to` is checked here, where it is stored, and never only in the login page: it must carry
 * the deployment's scheme and name a host the parse turns into a scope or the platform host, or the
 * request is refused with 400 and no record is written. The consume sends the person there.
 */
export async function handleEmailMagicLink(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody(request);
  const email = addressee(body);
  if (email instanceof Response) return email;
  const rawReturnTo = body.return_to;
  let returnTo: string | undefined;
  if (rawReturnTo !== undefined && rawReturnTo !== null && rawReturnTo !== '') {
    returnTo = checkedReturnTo(rawReturnTo, deploymentOrigin(env)) ?? undefined;
    if (!returnTo) return errorResponse(400, 'invalid_return_to', 'return_to must name a page on this site');
  }

  const origin = new URL(request.url).origin;
  // The link names no scope. The prover chooses among whatever memberships the address holds once
  // the link's page lands them on Home, or follows `return_to`.
  return mailLink(() => registry(env).requestMagicLink(email, origin, returnTo));
}

/**
 * `POST /auth/email-signup-link` — mail a link that opens the signup form. The answer is the same
 * whatever the email already has, as {@link handleEmailMagicLink}'s is: neither reads anything about it.
 */
export async function handleEmailSignupLink(request: Request, env: Env): Promise<Response> {
  const email = addressee(await readJsonBody(request));
  if (email instanceof Response) return email;
  return mailLink(() => registry(env).requestSignupLink(email, new URL(request.url).origin));
}

/**
 * Whom a request asks a letter for. It is checked here because the check needs no registry data, so a
 * malformed address never costs the singleton a hop (ADR-018).
 */
function addressee({ email }: Record<string, unknown>): string | Response {
  const address = typeof email === 'string' ? email.toLowerCase().trim() : '';
  return isValidEmail(address) ? address : errorResponse(400, 'invalid_request', 'Valid email required');
}

/** Answer a request for a letter: what `send` answered with the link's lifetime, or that it failed. */
async function mailLink(send: () => Promise<unknown>): Promise<Response> {
  let result: { message: string; magicLinkUrl?: string };
  try {
    result = await send() as typeof result;
  } catch (err) {
    // A failed send is the one error this RPC answers with a status of its own. It arrives as a plain
    // `Error` named `RegistryError` (`raw-comm.md` § *Errors over raw Workers RPC*), so it is told
    // apart by name and code; anything else stays the router's 500.
    const e = err as { name?: unknown; errorCode?: unknown; status?: unknown; message?: unknown };
    if (e.name === 'RegistryError' && e.errorCode === 'email_send_failed' && typeof e.status === 'number') {
      return errorResponse(e.status, e.errorCode, String(e.message));
    }
    throw err;
  }
  return Response.json({ ...result, expires_in: MAGIC_LINK_TTL });
}

// ── the link page: a lookup that writes nothing, and a POST that consumes ──────────────────────────

/**
 * `POST /auth/magic-link/lookup` — what a link's page shows before anything is consumed: the address,
 * whether the link was used, and for a pending membership at the link's scope its card and the
 * display names to pre-fill. Writes no Registry state, so a scanner or a page's own script loading the
 * link proves nothing. Names are read only for an address that already holds an accepted membership,
 * so a lookup never creates a new invitee's Profile near whoever loaded the page.
 */
export async function handleMagicLinkLookup(request: Request, env: Env): Promise<Response> {
  const tokenHash = await linkTokenHash(await readJsonBody(request));
  if (tokenHash instanceof Response) return tokenHash;
  const lookup = await registry(env).lookupLink(tokenHash) as LinkLookup | LinkRefusal;
  if ('refused' in lookup) return proofRefused(lookup);
  // Logged after the Registry answered, so a line the lookup caused there precedes this one.
  debug('nebula-auth.worker.lookup').debug('looked up', { email: lookup.email, spent: lookup.spent });
  const names = await displayNames(lookup.profileId);
  return Response.json({
    email: lookup.email,
    spent: lookup.spent,
    ...(lookup.pending ? {
      pending: {
        scope: lookup.pending.scope, invited: lookup.pending.invited,
        ...(lookup.pending.invitedByName ? { invitedByName: lookup.pending.invitedByName } : {}),
      },
    } : {}),
    ...(names.nickname ? { nickname: names.nickname } : {}),
    ...(names.name ? { name: names.name } : {}),
  });
}

/** The token of the link a page was opened by, hashed. */
async function linkTokenHash({ token }: Record<string, unknown>): Promise<string | Response> {
  if (typeof token !== 'string' || token.length === 0) return errorResponse(400, 'invalid_request', 'Missing token');
  return hashString(token);
}

type ProofRefusal = LinkRefusal | TicketRefusal | ReportRefusal;

/** What is said of a link or a session that buys nothing where it was shown. */
const PROOF_REFUSALS: Record<ProofRefusal['refused'], { status: number; words: string }> = {
  invalid_token: { status: 400, words: 'This link is invalid or has expired' },
  signup_link: { status: 400, words: 'This link is for signing up. Open it from your email.' },
  link_used: { status: 409, words: 'This link was already used. Sign in again for a new one.' },
  // The signup page shows none of these: it asks for an email instead.
  not_a_signup_link: { status: 400, words: 'This link is not for signing up' },
  no_session: { status: 401, words: 'Invalid refresh token' },
  opened_by_another: { status: 403, words: 'Someone else opened this session, so it cannot found an account' },
  not_reportable: { status: 400, words: 'That link is too old to report. It no longer works.' },
};

function proofRefused({ refused }: ProofRefusal): Response {
  return errorResponse(PROOF_REFUSALS[refused].status, refused, PROOF_REFUSALS[refused].words);
}

/**
 * `POST /auth/report` — "I didn't ask for this", by the token of the link. The Registry stops what that
 * email's links and tickets could still do, and this logs who reported what.
 *
 * It answers only whether the link had been `used`, which decides what its page tells the person to do.
 *
 * Both halves run to the end ({@link finished}). The Registry marks a link once, so a report cut off
 * before its line was logged would never be heard of.
 */
export async function handleReportLink(request: Request, env: Env): Promise<Response> {
  const tokenHash = await linkTokenHash(await readJsonBody(request));
  if (tokenHash instanceof Response) return tokenHash;
  return finished((async () => {
    const report = await registry(env).reportLink(tokenHash) as LinkReport | ReportRefusal;
    if ('refused' in report) return proofRefused(report);
    // An error, so it shows in Workers Issues beside ours: someone is using other people's emails.
    if (report.first) debug('nebula-auth.worker.report').error('link reported', report.first);
    return Response.json({ used: report.used });
  })());
}

/**
 * `POST /auth/magic-link` — the link page's Continue, or its consent screen's Accept. Consumes the
 * link: proves the mailbox, sets one refresh cookie per membership, accepts the pending membership at
 * the link's scope through the one acceptance helper, and answers where to go, `return_to` or Home.
 *
 * The link is spent once the sessions are recorded, so a failure before that leaves it live for a
 * retry. A spent link is refused here as well as on the page, since a token from browser history or a
 * forwarded mail can be posted without the page.
 *
 * Placement: for a person this request is their own, from the page their browser rendered, so the first
 * touch of anything it reaches — the Profile behind a display-name write, the Star a claim's first
 * acceptance wipes — comes from them rather than from a scanner that fetched the link.
 */
export async function handleMagicLinkConsume(
  request: Request, env: Env, hooks: ScopeLifecycleHooks,
): Promise<Response> {
  const body = await readJsonBody(request);
  const tokenHash = await linkTokenHash(body);
  if (tokenHash instanceof Response) return tokenHash;
  const operationId = crypto.randomUUID();

  // Made before the Registry is asked, which writes it only for an email with no membership.
  const rawTicket = generateRandomString(32);
  const plan = await registry(env).consumeLink(tokenHash, await hashString(rawTicket)) as ConsumePlan | LinkRefusal;
  if ('refused' in plan) return proofRefused(plan);

  const chosen = selectSessionsToMint(plan);

  // A proved address with nothing to enter is a new user: send them to sign up rather than to a Home
  // screen that would render empty. The ticket rides along so that the form there can spend the proof
  // THIS click just established instead of mailing a second link; the link was spent with it. The page
  // they came for goes too: they have no access to it, and the form says so.
  if (plan.ticketed) {
    return new Response(JSON.stringify({ redirect: platformPageUrl('', 'signup', { no_access_to: plan.returnTo }) }), {
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json', 'Set-Cookie': signupTicketCookie(rawTicket) }),
    });
  }

  const opened = await openSessions(env, chosen.map((m) => m.sub), operationId, tokenHash);
  if ('refused' in opened) return proofRefused(opened);
  const headers = new Headers({ 'Content-Type': 'application/json' });
  for (const [i, { universeGalaxyStarId }] of chosen.entries()) {
    headers.append('Set-Cookie', refreshCookie(universeGalaxyStarId, opened[i]!));
  }

  // The link's own pending membership is the one its page offered to accept.
  const pending = plan.linkScope === undefined ? undefined
    : plan.memberships.find((m) => m.universeGalaxyStarId === plan.linkScope && !m.accepted);
  if (pending) await settleAcceptance(env, hooks, pending.sub, 'link', body);
  return new Response(JSON.stringify({ redirect: plan.returnTo ?? PLATFORM_PAGES.arrival }), { status: 200, headers });
}

/**
 * Which of an address's memberships get a cookie on this click, in priority order.
 *
 * ⚠️ **The platform membership is NOT special-cased, and that reversal is deliberate (2026-09-01).**
 * A cookie is inert until its membership is accepted, so an ambient one grants nothing, and taking it
 * up requires an Accept past a screen that says "Only accept if you initiated this signup." The
 * consent screen is the control.
 *
 * ⚠️ **The set is capped**, because a third party can grow it: `claimStar` is open self-signup and
 * `issueInvites` is peer-reachable, so an unbounded fan-out is an unbounded `Set-Cookie` list that a
 * browser would silently start evicting — deadening a membership whose accept endpoint authenticates
 * by the very cookie the jar dropped.
 *
 * ⚠️ **The scope THIS LINK NAMED is minted first, ahead of even an accepted membership**: it is the
 * membership the click is *about*, typically never entered, so ranking acceptance above it would let
 * an address holding a capful of older memberships never complete a fresh claim or invite. Accepted
 * memberships come next (a live session someone is using outranks one never opened), then most-recent.
 */
export function selectSessionsToMint(plan: ConsumePlan): ConsumeMembership[] {
  const eligible = plan.memberships;
  const rank = (m: ConsumeMembership) =>
    (m.universeGalaxyStarId === plan.linkScope ? 0 : 2) + (m.accepted ? 0 : 1);
  return [...eligible].sort((a, b) => rank(a) - rank(b)).slice(0, MINT_ALL_COOKIE_CAP);
}

// ── certificates: wake, then reap ───────────────────────────────────────────────────────────────

/**
 * Wake each galaxy's certificate order, then re-read its `Scopes` row and tear it down again if a
 * deletion landed in between. Without the re-read, a deletion between the Registry's answer and the
 * wake would leave a fresh Galaxy, its tearing-down flag lost with the abort, ordering a pack for a
 * galaxy with no row, outside the owner cap and past every later teardown. It is the write-then-reap
 * shape the refresh records use, at one indexed Registry read per wake. The create and
 * every acceptance call it. Never rejects, like the hooks it calls: by the time it runs the create
 * or acceptance has landed, so a re-read that fails is logged at error, naming the galaxy, and the
 * caller answers as it would have.
 */
export async function wakeCertificates(
  registryStub: { checkSlugAvailable(id: string): unknown },
  hooks: ScopeLifecycleHooks, galaxies: readonly string[], operationId: string,
): Promise<void> {
  for (const galaxy of galaxies) {
    await hooks.orderCertificate(galaxy, operationId);
    let deleted: unknown;
    try {
      deleted = await registryStub.checkSlugAvailable(galaxy);
    } catch (e) {
      debug('nebula-auth.certificate').error('could not re-read a woken galaxy; not reaped', { galaxy, operationId, error: e });
      continue;
    }
    if (deleted) {
      debug('nebula-auth.certificate').warn('woken galaxy was deleted meanwhile; tearing it down again', { galaxy, operationId });
      await hooks.teardown([{ instanceName: galaxy, tier: 'galaxy' }, { instanceName: `${galaxy}.dev`, tier: 'star' }], 'deletion', operationId);
    }
  }
}

// ── acceptance: one helper, every writer ─────────────────────────────────────────────────────────

/**
 * Accept a membership and carry out what the Registry answered — the one helper every acceptance
 * writer calls but the form that founds an account, whose membership the Registry accepts as it
 * founds it: the link page's `POST`, Home's `accept-membership`, and the mail handler's
 * {@link acceptPersonaInvite}. It runs to the end ({@link finished}), since the Registry accepts once.
 */
function settleAcceptance(
  env: Env, hooks: ScopeLifecycleHooks, sub: string, credential: AcceptanceCredential,
  body: Record<string, unknown>,
): Promise<AcceptanceOutcome> {
  const operationId = crypto.randomUUID();
  return finished((async () => {
    const result = await registry(env).acceptMembership(sub, { credential, operationId }) as AcceptanceOutcome;
    if (result.outcome === 'accepted' || result.outcome === 'already-accepted') {
      await carryOutAcceptance(env, hooks, sub, result, body, operationId);
    } else {
      debug('nebula-auth.worker.acceptMembership').info('not accepted', { operationId, outcome: result.outcome });
    }
    return result;
  })());
}

/**
 * Carry out an acceptance the Registry has answered. On `accepted` it re-puts every session's KV
 * record with the reap, then wipes the scopes a founding membership's first acceptance names through
 * `hooks.teardown` before it returns: a person's request is their own, so that teardown is the first
 * call to reach those Durable Objects and places them near them, which is why it must never move into
 * the Registry or anything placed beside it. A persona's acceptance founds no scope, and its Profile
 * is placed wherever the invocation handling its mail runs, which matters to nobody. Then it wakes the
 * certificate order of every galaxy the Registry names, accepted or already
 * ({@link wakeCertificates}), and writes the display names.
 * The completion line is logged last, so a reader counts what this acceptance caused by its id.
 */
async function carryOutAcceptance(
  env: Env, hooks: ScopeLifecycleHooks, sub: string, result: StandingAcceptance,
  names: { nickname?: unknown; name?: unknown }, operationId: string,
): Promise<void> {
  const log = debug('nebula-auth.worker.acceptMembership');
  if (result.outcome === 'accepted') {
    await putRefreshRecords(env, result.sessions);
    if (result.teardown.length > 0) await hooks.teardown(result.teardown, 'creation', operationId);
  }
  // Already accepted orders too: ordering is idempotent, and a Worker that died before the wake
  // leaves nothing else to retry it. The Registry names only galaxies whose rows stand.
  await wakeCertificates(registry(env), hooks, result.galaxies, operationId);
  const nickname = normalizeDisplayName(names.nickname);
  const name = normalizeDisplayName(names.name);
  if (nickname) {
    try {
      await rawRpcStub('PROFILE', result.profileId).setDisplayNames({ nickname, ...(name ? { name } : {}) });
    } catch (e) {
      // Best-effort: the membership is already accepted, and refusing now would strand the person
      // outside an account they agreed to join. Their byline reads "Someone" until they set a name.
      log.warn('display-name write failed (continuing)', { sub, error: e });
    }
  }
  log.info('accepted', { operationId, outcome: result.outcome, scope: result.scope });
}

/** What {@link acceptPersonaInvite} did with one message. */
export type PersonaMailOutcome =
  /** The address is no persona's, so the caller rejects the message. */
  | { outcome: 'not-a-persona' }
  /** A persona's address, and nothing to accept: `reason` says why, for the log alone. */
  | { outcome: 'dropped'; reason: string }
  | { outcome: 'accepted' | 'already-accepted'; scope: string; sub: string };

/**
 * Accept the invite a message to a persona's address carries: an acceptance writer beside the link
 * page's `POST` and Home's Accept, and through the same helper. A persona is a member
 * nobody sits behind, so the Worker's mail handler presses its Accept (`docs/vision/auth.md`
 * § *A Galaxy's `.dev` Star*).
 *
 * `to` is the envelope recipient and `link` what the sender put in `X-Lumenize-Auth-Link`. Both are
 * a stranger's to write, so neither is trusted: the link's token is looked up in the Registry, and
 * it is accepted only when the Registry says it is an unspent invite, issued to this very address,
 * into the Star the address spells. A login link has no pending membership at a scope, so it is
 * dropped unspent and nobody signs in as a persona. An invite into any other scope is dropped too.
 *
 * It records no session. A persona's session is opened later, by the first refresh on its host,
 * through the impersonation mint under an admin's own session ({@link handleRefreshToken}). The
 * persona's slug becomes its nickname.
 */
export async function acceptPersonaInvite(
  env: Env, hooks: ScopeLifecycleHooks, mail: { to: string; link: string | null },
): Promise<PersonaMailOutcome> {
  const log = debug('nebula-auth.worker.personaMail');
  const mailDomain = personaMailDomain(env);
  const persona = mailDomain === undefined ? null : personaSlugOfAddress(mail.to, mailDomain);
  if (!persona || mailDomain === undefined) return { outcome: 'not-a-persona' };
  const to = mail.to.trim().toLowerCase();
  const dropped = (reason: string): PersonaMailOutcome => {
    log.info('dropped', { to, reason });
    return { outcome: 'dropped', reason };
  };
  let token: string | null = null;
  try { token = mail.link ? new URL(mail.link).searchParams.get('token') : null; } catch { /* not a URL */ }
  if (!token) return dropped('the message carries no link');
  const tokenHash = await hashString(token);
  const lookup = await registry(env).lookupLink(tokenHash) as LinkLookup | LinkRefusal;
  if ('refused' in lookup) return dropped(`the link was refused: ${lookup.refused}`);
  if (lookup.spent) return dropped('the link was already used');
  if (lookup.email !== to) return dropped('the link was issued to another address');
  // The address is this persona's exactly when spelling it forward from the Star the Registry names
  // gives it back. A login link names no scope, so it has no pending membership to spell from; an
  // invite into an app or a tenant Star spells some other address, or none.
  const scope = lookup.pending?.scope;
  if (!scope || await personaAddress({ persona, scope }, mailDomain) !== to) {
    return dropped('the link is no invite into this persona\'s Star');
  }
  // Proves the mailbox, as the link page's consume does, and spends the link with no session. A
  // second delivery racing this one finds the membership accepted, which the helper answers.
  await registry(env).consumeLink(tokenHash);
  const operationId = crypto.randomUUID();
  await registry(env).recordSessions([], new Date().toISOString(), operationId, tokenHash);
  const result = await settleAcceptance(env, hooks, lookup.pending!.sub, 'mail', { nickname: persona });
  if (result.outcome !== 'accepted' && result.outcome !== 'already-accepted') {
    return dropped(`the acceptance answered ${result.outcome}`);
  }
  log.info('accepted', { to, scope, sub: lookup.pending!.sub, outcome: result.outcome });
  return { outcome: result.outcome, scope, sub: lookup.pending!.sub };
}

/** The refresh cookie a body's `scope` names. */
async function sessionCookie(request: Request, scope: unknown): Promise<SessionCookie | Response> {
  if (typeof scope !== 'string') return errorResponse(400, 'invalid_request', 'Missing scope');
  const cookie = refreshCookies(request.headers.get('Cookie') || '').find((c) => c.scope === scope);
  if (!cookie) return errorResponse(401, 'invalid_token', 'No refresh cookie for that scope');
  return { scope, tokenHash: await hashString(cookie.token) };
}

/** The session behind the refresh cookie a body's `scope` names. */
async function namedSession(request: Request, env: Env, scope: unknown): Promise<CurrentSession | Response> {
  const cookie = await sessionCookie(request, scope);
  if (cookie instanceof Response) return cookie;
  // Through the registry rather than the KV record: an UNACCEPTED session is the case this serves,
  // and the KV read path refuses those.
  const [session] = await registry(env).currentSessions([cookie]) as Array<CurrentSession | null>;
  return session ?? errorResponse(401, 'invalid_token', 'Invalid refresh token');
}

/**
 * `POST /auth/accept-membership` — Home's Accept for a pending row.
 * The body names the membership's scope, which picks its refresh cookie; the record behind that
 * cookie decides, never the name.
 */
export async function handleAcceptMembership(
  request: Request, env: Env, hooks: ScopeLifecycleHooks,
): Promise<Response> {
  const body = await readJsonBody(request);
  const session = await namedSession(request, env, body.scope);
  if (session instanceof Response) return session;
  const result = await settleAcceptance(env, hooks, session.record.sub, 'refresh-cookie', body);
  if (result.outcome === 'not-found') return errorResponse(404, 'not_found', 'No such membership');
  return Response.json({ accepted: result.outcome === 'accepted', scope: session.record.universeGalaxyStarId });
}

/**
 * Whether a membership opens the host of `scope` once accepted: the one at that very scope, or an
 * admin's above it. A plain member of an account opens none of its apps.
 */
const opensHost = ({ universeGalaxyStarId: at, scopeAdmin }: { universeGalaxyStarId: string; scopeAdmin: boolean }, scope: string): boolean =>
  at === scope || (scopeAdmin && isAtOrAbove(at, scope));

/**
 * `POST /auth/pending-membership` — what a consent card shows: the membership's scope, the email it is
 * for, whether it came by invite, the sender-supplied name, and the person's display names to
 * pre-fill. Everything here is the person's own, behind their own cookies, so no disclosure question
 * arises (ADR-012).
 *
 * The body names the scope the person wants to open. The answer is the membership waiting there, or
 * else the nearest one above it that would open it, and names its own scope: a superuser who follows a
 * link to `crm.acme` before accepting is asked about the platform. The refresh refuses for the same
 * memberships ({@link opensHost}), so nobody it stops is sent to log in again with nothing to accept.
 *
 * With nothing waiting, `403 no_access` says that signing in again would not help, and names the
 * `emails` signed in here: nobody behind these cookies has a membership that opens the scope, on any
 * email of theirs. It is the same for a scope that does not exist. Otherwise `401`, since a fresh
 * login opens it.
 */
export async function handlePendingMembership(request: Request, env: Env): Promise<Response> {
  const { scope } = await readJsonBody(request);
  if (typeof scope !== 'string') return errorResponse(400, 'invalid_request', 'Missing scope');
  // They come broadest first, and the nearest wins. The bound never costs one that covers the scope.
  const held = refreshCookies(request.headers.get('Cookie') || '').reverse();
  const covers = ({ scope: at }: { scope: string }) => isAtOrAbove(at, scope);
  const cookies = await Promise.all([...held.filter(covers), ...held.filter((c) => !covers(c))]
    .slice(0, RESOLVE_BOUND)
    .map(async (c): Promise<SessionCookie> => ({ scope: c.scope, tokenHash: await hashString(c.token) })));
  const sessions = cookies.length === 0 ? []
    : (await registry(env).currentSessions(cookies) as Array<CurrentSession | null>).filter((s) => s !== null);
  if (sessions.length === 0) return errorResponse(401, 'invalid_token', 'No live session');
  const opening = sessions.filter((s) => opensHost(s.record, scope));
  // One accepted already is answered as that, at the scope named alone.
  const session = opening.find((s) => !s.record.accepted)
    ?? opening.find((s) => s.record.universeGalaxyStarId === scope);
  if (!session) {
    const people = [...new Set(sessions.map((s) => s.record.profileId))];
    const theirs = await registry(env).membershipsOf(people) as Array<{ universeGalaxyStarId: string; scopeAdmin: boolean }>;
    if (theirs.some((m) => opensHost(m, scope))) return errorResponse(401, 'invalid_token', 'Sign in again to open that');
    return errorResponse(403, 'no_access', 'Nobody signed in here has access to that', { emails: [...new Set(sessions.map((s) => s.email))] });
  }
  const card = await registry(env).getMembershipCard(session.record.sub) as
    { universeGalaxyStarId: string; accepted: boolean; invited?: boolean; invitedByName?: string } | null;
  if (!card) return errorResponse(404, 'not_found', 'No such membership');
  const names = await displayNames(session.record.profileId);
  debug('nebula-auth.worker.pendingMembership').debug('card answered', { sub: session.record.sub, scope: card.universeGalaxyStarId });
  return Response.json({
    ...card,
    email: session.email,
    ...(names.nickname ? { nickname: names.nickname } : {}),
    ...(names.name ? { name: names.name } : {}),
  });
}

// ── Home's summary, by cookie ───────────────────────────────────────────────────────────────────

/** At most this many cookies one request resolves: the cookie cap, twice, against a forged flood. */
const RESOLVE_BOUND = 2 * MINT_ALL_COOKIE_CAP;

/**
 * `POST /auth/home-summary` — Home's one read. Authenticated by every accepted refresh cookie the
 * request carries, resolved in one batched Registry call bounded at {@link RESOLVE_BOUND}, and grouped
 * by `profileId`, each group answered from `getScopeSummary`, which keys on the person and reads no
 * `access` claim. It is the only route that returns a person's whole summary; no scope host has one.
 * The pending cookies are named beside it, so Home can offer each one's consent. Each says whether it
 * is an invitation or a claim of the person's own. So are the accepted ones with their admin bit,
 * `held`, so Home can mark a row whose host this browser could not open — the refresh mints only from
 * that membership's own cookie or an admin cookie above it.
 * Each names the email it belongs to, which is whom the signup page can found an account for.
 */
export async function handleHomeSummary(request: Request, env: Env): Promise<Response> {
  const operationId = crypto.randomUUID();
  const log = debug('nebula-auth.worker.homeSummary');
  const all = refreshCookies(request.headers.get('Cookie') || '');
  if (all.length > RESOLVE_BOUND) log.warn('truncated', { operationId, received: all.length, bound: RESOLVE_BOUND });
  const cookies = all.slice(0, RESOLVE_BOUND);
  const named = await Promise.all(cookies.map(async ({ scope, token }): Promise<SessionCookie> => ({ scope, tokenHash: await hashString(token) })));
  for (const c of cookies) log.debug('resolve', { operationId, scope: c.scope });
  const sessions = named.length === 0 ? [] : await registry(env).currentSessions(named) as Array<CurrentSession | null>;
  const profileIds = new Set<string>();
  const pending: Array<{ scope: string; email: string; invited: boolean }> = [];
  const held: Array<{ scope: string; scopeAdmin: boolean; email: string }> = [];
  for (const session of sessions) {
    if (!session) continue;
    const { record: { universeGalaxyStarId: scope, scopeAdmin, accepted, profileId }, email, invited } = session;
    if (!accepted) { pending.push({ scope, email, invited }); continue; }
    held.push({ scope, scopeAdmin, email });
    profileIds.add(profileId);
  }
  if (profileIds.size === 0 && pending.length === 0) return errorResponse(401, 'invalid_token', 'No live session');
  const summaries = await Promise.all([...profileIds].map(async (profileId) => ({
    profileId, summary: await registry(env).getScopeSummary(profileId),
  })));
  return Response.json({ groups: summaries, pending, held });
}

// ── signup: the form that founds an account ──────────────────────────────────────────────────────

/** The names the signup form asks for, and what each says when it is blank. Every one is needed. */
const SIGNUP_NAMES = {
  nickname: 'Type a nickname.',
  accountName: 'Type a name for your account.',
  appName: 'Type a name for your app.',
} as const;

/** What a browser hears when its ticket has expired, was ended, or founded an account since deleted. */
const SIGNUP_TICKET_GONE = 'Your account may already exist. Sign in to check, or ask for a new link.';

type SignupRefusal = Exclude<FoundingResult, { ok: true }>;

/** What an address no host can spell says beside its field. */
const UNUSABLE_ADDRESS =
  `An address has up to ${MAX_SLUG_LENGTH} lowercase letters, numbers and single hyphens, and starts and ends with a letter or number.`;

/**
 * What each refusal answers with: its status, the words the signup page shows, and the `field` of the
 * form they are about, where they are about one. `shown` is the email the form showed, and `host` the
 * account a refusal names, `northwind-traders.lumenize.dev`. It does not compile without an entry for
 * every reason the Registry gives.
 */
const SIGNUP_REFUSALS: Record<SignupRefusal['reason'], {
  status: number; field?: 'slug' | 'appSlug'; words: (d: { shown: string; host: string }) => string;
}> = {
  invalid_ticket: { status: 403, words: () => SIGNUP_TICKET_GONE },
  wrong_email: { status: 409, words: ({ shown }) => `This page was for ${shown}, and you've since opened a link for another email.` },
  already_founded: { status: 409, field: 'slug', words: ({ host }) => `You already have ${host}.` },
  already_yours: { status: 409, field: 'slug', words: () => 'You already have this account.' },
  slug_taken: { status: 409, field: 'slug', words: () => 'Someone else already has that address. Choose another.' },
  invalid_slug: { status: 400, field: 'slug', words: () => UNUSABLE_ADDRESS },
  invalid_app_slug: { status: 400, field: 'appSlug', words: () => UNUSABLE_ADDRESS },
  reserved_slug: { status: 400, field: 'slug', words: () => 'Lumenize keeps that address for itself. Choose another.' },
  galaxy_cap: { status: 403, words: () => GALAXY_CAP_MESSAGE },
};

/** The signup ticket a request's browser holds, hashed, or `undefined` when it holds none. */
async function signupTicketHash(request: Request): Promise<string | undefined> {
  const ticket = cookiesOf(request.headers.get('Cookie') || '').find((c) => c.name === SIGNUP_TICKET_COOKIE)?.value;
  return ticket ? hashString(ticket) : undefined;
}

/**
 * What the signup page is told about its ticket: the email it proves, the accounts that email founded,
 * whether this ticket has made its own, and the nickname the person already has.
 */
async function ticketAnswer({ profileId, ...ticket }: SignupTicketView, init?: ResponseInit): Promise<Response> {
  const { nickname } = await displayNames(profileId);
  return Response.json({ ...ticket, ...(nickname ? { nickname } : {}) }, init);
}

/**
 * `POST /auth/signup-ticket/read` — whose account the signup form will found. The ticket's cookie is
 * hidden from the page, so without this the form could not show the email or send it. Writes nothing.
 */
export async function handleSignupTicketRead(request: Request, env: Env): Promise<Response> {
  const ticketHash = await signupTicketHash(request);
  if (!ticketHash) return errorResponse(401, 'invalid_ticket', SIGNUP_TICKET_GONE);
  const ticket = await registry(env).readSignupTicket(ticketHash) as SignupTicketView | null;
  if (!ticket) return errorResponse(403, 'invalid_ticket', SIGNUP_TICKET_GONE);
  return ticketAnswer(ticket);
}

/** Make a ticket, let `trade` have the Registry write its hash against a proof, and answer what
 *  {@link handleSignupTicketRead} would, with the ticket's cookie. It replaces any ticket the browser held. */
async function tradeForTicket(trade: (ticketHash: string) => Promise<unknown>): Promise<Response> {
  const rawTicket = generateRandomString(32);
  const traded = await trade(await hashString(rawTicket)) as SignupTicketView | TicketRefusal;
  if ('refused' in traded) return proofRefused(traded);
  return ticketAnswer(traded, { headers: { 'Set-Cookie': signupTicketCookie(rawTicket) } });
}

/**
 * `POST /auth/signup-ticket/from-link` — trade the token of a signup link for a ticket. It signs
 * nobody in, whatever the email already belongs to: a refresh cookie is named by its scope, so signing
 * a second member of `acme` in here would make the first one's open tabs act as them.
 */
export async function handleSignupTicketFromLink(request: Request, env: Env): Promise<Response> {
  const tokenHash = await linkTokenHash(await readJsonBody(request));
  if (tokenHash instanceof Response) return tokenHash;
  return tradeForTicket((ticketHash) => registry(env).tradeLinkForTicket(tokenHash, ticketHash));
}

/**
 * `POST /auth/signup-ticket/from-session` — trade a session this browser holds, named by its
 * membership's scope, for a ticket for that membership's email. The answer names the email.
 */
export async function handleSignupTicketFromSession(request: Request, env: Env): Promise<Response> {
  const cookie = await sessionCookie(request, (await readJsonBody(request)).scope);
  if (cookie instanceof Response) return cookie;
  return tradeForTicket((ticketHash) => registry(env).tradeSessionForTicket(cookie, ticketHash));
}

/**
 * `POST /auth/signup-ticket/drop` — "Use a different email": end the ticket and expire its cookie. The
 * browser stays signed in wherever it was. One that holds no ticket hears the same.
 */
export async function handleSignupTicketDrop(request: Request, env: Env): Promise<Response> {
  const ticketHash = await signupTicketHash(request);
  if (ticketHash) await registry(env).endSignupTicket(ticketHash);
  return new Response(null, { status: 204, headers: { 'Set-Cookie': expiredSignupTicketCookie() } });
}

/**
 * `POST /auth/signup` — the form that founds an account and its first app, by the ticket in the
 * browser's cookie. The body names the email the form showed, the nickname, and a name and an address
 * for the account and for the app. The Registry founds the account for the ticket's own email and
 * accepts its membership in the same call, so nothing waits on Home and no second letter is sent.
 *
 * The founding runs to the end ({@link finished}).
 */
export async function handleSignup(request: Request, env: Env, hooks: ScopeLifecycleHooks): Promise<Response> {
  const ticketHash = await signupTicketHash(request);
  if (!ticketHash) return errorResponse(401, 'invalid_ticket', SIGNUP_TICKET_GONE);

  const body = await readJsonBody(request);
  const text = (field: string) => (typeof body[field] === 'string' ? body[field].trim() : '');
  if (!text('email')) return errorResponse(400, 'invalid_request', 'Missing email');
  for (const [field, words] of Object.entries(SIGNUP_NAMES)) {
    if (!text(field)) return errorResponse(400, 'missing_name', words, { field });
  }

  return finished(foundAccount(env, hooks, ticketHash, {
    email: text('email'), nickname: text('nickname'),
    slug: text('slug'), accountName: text('accountName'), appSlug: text('appSlug'), appName: text('appName'),
  }));
}

/**
 * Found the account, then do what founding owes, each step after the one it depends on. A failure
 * after the Registry's call leaves an account that stands, and the same form sent again does every
 * step but the teardown.
 */
async function foundAccount(
  env: Env, hooks: ScopeLifecycleHooks, ticketHash: string,
  form: { email: string; nickname: string; slug: string; accountName: string; appSlug: string; appName: string },
): Promise<Response> {
  const operationId = crypto.randomUUID();
  const { slug, appSlug, email } = form;
  const founded = await registry(env).foundAccount(ticketHash, { slug, appSlug, email, operationId }) as FoundingResult;
  if (!founded.ok) {
    const { ok, reason, ...details } = founded;
    const host = 'account' in founded ? new URL(hostOrigin({ kind: 'scope', scope: founded.account }, deploymentOrigin(env))).host : '';
    const { status, field, words } = SIGNUP_REFUSALS[reason];
    return errorResponse(status, reason, words({ shown: email, host }), { ...details, ...(field ? { field } : {}) });
  }

  // Everything below names the account and app the Registry answered with, never the form's: a form
  // sent again may carry an address edited since.
  const { sub, galaxy, acceptance } = founded;
  const account = acceptance.scope;
  const [refreshToken] = await openSessions(env, [sub], operationId);
  await carryOutAcceptance(env, hooks, sub, acceptance, { nickname: form.nickname }, operationId);
  // After the teardown just above, which would wipe them.
  await Promise.all([
    hooks.holdName({ instanceName: account, tier: 'universe' }, { name: form.accountName, sub }, operationId),
    hooks.holdName({ instanceName: galaxy, tier: 'galaxy' }, { name: form.appName, sub }, operationId),
  ]);
  debug('nebula-auth.worker.signup').info('signed up', { operationId, outcome: acceptance.outcome, account, galaxy });

  // The ticket's cookie stays, since a second press needs it.
  return Response.json({ account, app: parseId(galaxy).galaxy }, {
    headers: { 'Set-Cookie': refreshCookie(account, refreshToken!) },
  });
}

// ── coming-soon (demand signal for an unbuilt surface) ───────────────────────────────────────────

/**
 * Record that someone reached for a surface that does not exist yet, and answer 204.
 *
 * ⚠️ **The `@lumenize/debug` write is a PLACEHOLDER, not the design.** A log line is not queryable,
 * not aggregatable, and is dropped whenever `DEBUG` is off, so this records demand only in the loose
 * sense that someone could grep for it later. The durable sink this wants is tracked in
 * `tasks/roadmap-backlog.md` § *Nebula*, row *"Coming-soon demand log needs a durable sink"* — cited by name
 * because line numbers move. Until that lands, treat the counts here as anecdotes.
 *
 * ⚠️ **The tag is validated against a closed server-side set** ({@link COMING_SOON_TAGS}). This route
 * is unauthenticated, so free text would make it a log-injection faucet with unbounded cardinality;
 * an unrecognised tag is a client bug and is refused rather than written.
 */
export async function handleComingSoon(request: Request, _env: Env): Promise<Response> {
  let tag: unknown;
  try { ({ tag } = await request.json() as { tag?: unknown }); } catch { /* handled below */ }
  if (typeof tag !== 'string' || !(COMING_SOON_TAGS as readonly string[]).includes(tag)) {
    return errorResponse(400, 'invalid_request', 'Unrecognised coming-soon tag');
  }
  debug('nebula-auth.comingSoon').info('Coming-soon surface requested', { tag: tag as ComingSoonTag });
  return new Response(null, { status: 204 });
}

// ── refresh-token: the one auth route a page on another host calls ──────────────────────────────

/**
 * The record behind one refresh cookie's value, or `null` when nothing stands behind it. Workers KV
 * answers; the Registry is read only on a miss or for a copy still pending.
 *
 * - **A KV miss** is a propagation gap or a revoked record, and the Registry's strongly consistent
 *   index tells them apart. A healed record is put here, where the person is, and reaped if orphaned.
 * - **A pending copy** may be one an accept has already replaced: a colo that read the record before
 *   the accept can serve it for up to KV's ~60 s window. Refusing on it would tell someone who has
 *   just accepted that they have not, so the Registry's index decides. Staleness that permits is
 *   accepted (`security.md`) and staleness that refuses is not. The accepted record a page refreshes
 *   every 15 minutes never pays this read, and a page stops at the 401, so it is one read per page
 *   load by someone not yet accepted.
 */
async function sessionRecord(env: Env, token: string, mark: { operationId: string; scope: string }): Promise<RefreshTokenKV | null> {
  const log = debug('nebula-auth.worker.refresh');
  const tokenHash = await hashString(token);
  const raw = await (env as any).REFRESH_TOKEN_KV.get(`refresh:${tokenHash}`);
  let record: RefreshTokenKV | null = raw ? JSON.parse(raw) as RefreshTokenKV : null;
  if (!record) {
    const healed = await registry(env).getRefreshRecord(tokenHash) as RefreshTokenKV | null;
    // Every miss reaches the singleton, so this line counts them. A miss on a record older than
    // KV's ~60 s propagation window, with the record still live, means KV is not keeping the
    // refresh off the Registry; `ageSeconds` is how long ago a 30-day session logged in.
    log.debug('kv miss', {
      ...mark, healed: healed !== null,
      ageSeconds: healed
        ? Math.round((Date.now() - (Date.parse(healed.expiresAt) - REFRESH_TOKEN_TTL * 1000)) / 1000)
        : undefined,
    });
    if (healed) [record] = await putRefreshRecords(env, [{ tokenHash, record: healed }]);
  } else if (!record.accepted) {
    const current = await registry(env).getRefreshRecord(tokenHash) as RefreshTokenKV | null;
    log.debug('kv pending', { ...mark, healed: current?.accepted === true });
    if (current?.accepted) [record] = await putRefreshRecords(env, [{ tokenHash, record: current }]);
  }
  return record;
}

/**
 * `POST /auth/refresh-token` — a page on a scope host gets its access token (ADR-022 § *Getting an
 * access token*). It reads no body and no `Content-Type`, so it is a simple request a page's
 * credentialed `fetch` sends without a preflight.
 *
 * 1. **`Origin` decides the host's scope**, through the deployment's parse. A host that names no scope
 *    — the platform host, the apex, one the parse refuses — answers 403 with no CORS headers, so the
 *    asking script cannot read even that.
 * 2. **The candidates are the cookies named at or above that scope**, at most four, broadest first,
 *    since the scope tree caps them. A cookie named for any other scope is never read.
 * 3. **Each candidate's record decides, not its name.** A record whose scope disagrees with the name
 *    is skipped at warn. An unaccepted membership mints nothing. The first accepted `scopeAdmin` one
 *    wins — the broadest dominion — else the membership at the host's own scope, else 401.
 * 4. **A KV miss falls back once to the Registry**, which heals the record through the reap. A miss
 *    on both expires that cookie, so a revoked membership's cookie stops costing a Registry read. A
 *    record still pending asks the Registry too, since KV can serve a copy an accept has replaced:
 *    staleness may permit for KV's window, but never refuses.
 * 5. **It answers CORS for that origin alone**, with credentials; no other `/auth/` route answers CORS.
 * 6. **A persona's host holds a session of its own, opened through the impersonation mint**
 *    (ADR-022 § *A persona's host*). `manny--dev.crm.acme` spells an address, and whoever holds an
 *    accepted membership under it at that Star is Manny. The opener is the browser's ACCEPTED admin
 *    cookie at or above the Star, never a plain one. The first refresh hands the mint the claims
 *    this refresh would have minted for that opener on this host, records a session for Manny that
 *    names the opener, and sets its cookie. Each later one reads that session and the opener's
 *    own from Workers KV, and mints Manny's token with the opener in `act`.
 */
export async function handleRefreshToken(request: Request, env: Env): Promise<Response> {
  const log = debug('nebula-auth.worker.refresh');
  const origin = request.headers.get('Origin');
  let target: HostTarget | null = null;
  if (origin) {
    try { target = parseHost(new URL(origin).host, deploymentOrigin(env)); } catch { target = null; }
  }
  if (!origin || !target || (target.kind !== 'scope' && target.kind !== 'persona')) {
    return errorResponse(403, 'invalid_origin', 'The refresh answers a page on a scope host');
  }
  const persona = target.kind === 'persona' ? target.persona : undefined;
  // The refresh serves every page on the site, so `same-site` passes beside `same-origin`; a request
  // with no `Sec-Fetch-Site` is not a browser's, and the `Origin` above already decided it.
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'same-site') {
    return errorResponse(403, 'cross_site', 'The refresh answers only pages on this site');
  }
  const hostScope = target.scope;
  const cors = (response: Response): Response => {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
    response.headers.append('Vary', 'Origin');
    return response;
  };
  const operationId = crypto.randomUUID();
  const expired: string[] = [];
  let pendingSeen = false;
  let picked: RefreshTokenKV | undefined;
  let exact: RefreshTokenKV | undefined;
  const now = new Date().toISOString();

  for (const candidate of refreshCookies(request.headers.get('Cookie') || '')) {
    if (!isAtOrAbove(candidate.scope, hostScope)) continue;
    log.debug('read', { operationId, scope: candidate.scope });
    const record = await sessionRecord(env, candidate.token, { operationId, scope: candidate.scope });
    if (!record) { expired.push(candidate.scope); continue; }
    if (now > record.expiresAt) continue;
    if (record.universeGalaxyStarId !== candidate.scope) {
      log.warn('cookie name disagrees with its record', { operationId, name: candidate.scope, sub: record.sub });
      continue;
    }
    if (!opensHost(record, hostScope)) continue;
    if (!record.accepted) { pendingSeen = true; continue; }
    if (record.scopeAdmin) { picked = record; break; }
    exact = record;
  }
  // On a persona's host this is the opener, and the impersonation mint below decides whether a
  // plain member may open it: it may not, since the mint asks dominion over the persona's Star.
  picked ??= exact;

  const withExpiries = (response: Response): Response => {
    for (const scope of expired) response.headers.append('Set-Cookie', expiredRefreshCookie(scope));
    return cors(response);
  };
  if (!picked) {
    return withExpiries(pendingSeen
      ? errorResponse(401, 'membership_not_accepted', 'This membership has not been accepted yet')
      : errorResponse(401, 'invalid_token', 'No refresh cookie covers this host'));
  }
  if (persona) {
    // The claims this refresh would have minted for the opener on this host, which is what the
    // opener's own page here would have called `impersonate` under. A record that names an actor
    // is itself a session opened for someone, so its claims carry `act` and open nothing.
    const opener = buildAuthClaims({
      issuer: platformOrigin(deploymentOrigin(env)), sub: picked.sub, instanceName: picked.universeGalaxyStarId,
      activeScope: hostScope, scopeAdmin: picked.scopeAdmin, profileId: picked.profileId, actor: picked.actor,
      ttlSeconds: accessTokenCeiling(env as Env & { AUTH_ACCESS_TOKEN_TTL?: string }),
    }) as AuthClaims;
    const cookieName = personaCookieName(hostScope, persona);

    // The persona's own session, when this browser holds one this opener opened. Its record is the
    // persona's membership as Workers KV holds it, so this path reads nothing from the Registry.
    const heldToken = cookiesOf(request.headers.get('Cookie') || '')
      .find(({ name, value }) => value && name === `${REFRESH_COOKIE_PREFIX}${cookieName}`)?.value;
    const held = heldToken === undefined ? null
      : await sessionRecord(env, heldToken, { operationId, scope: cookieName });
    if (held && holdsPersonaSession(opener, held, now)) {
      const session = await mintAccessToken(env, {
        sub: held.sub, universeGalaxyStarId: held.universeGalaxyStarId, scopeAdmin: held.scopeAdmin,
        profileId: held.profileId, activeScope: hostScope, actor: held.actor,
      });
      log.debug('minted', { operationId, host: hostScope, sub: held.sub, persona, session: 'held' });
      return withExpiries(Response.json({
        access_token: session.accessToken, token_type: 'Bearer', expires_in: session.effectiveTtlSeconds, sub: held.sub,
      }));
    }

    // No session to read, so open one. The host spells an address, its accepted member at this
    // Star is the persona, and the impersonation mint decides whether this opener may act as them.
    const mailDomain = personaMailDomain(env);
    const member = mailDomain === undefined ? null
      : await identityReads(env).getAcceptedSubAt(await personaAddress({ persona, scope: hostScope }, mailDomain), hostScope);
    if (!member) {
      return withExpiries(errorResponse(401, 'invalid_token', 'No member of this Star holds this persona\'s address yet'));
    }
    const minted = await mintImpersonationToken(env, opener, member, undefined, operationId);
    if (!minted.ok) return withExpiries(errorResponse(401, 'invalid_token', minted.message));
    // The session the next refresh reads: the persona's, naming this opener, and ending no later
    // than the opener's own. The raw value goes only into the cookie.
    const rawToken = generateRandomString(32);
    const lapses = new Date(Date.now() + PERSONA_SESSION_TTL * 1000).toISOString();
    const puts = await registry(env).recordSessions(
      [{ sub: member, tokenHash: await hashString(rawToken), actor: { sub: picked.sub, profileId: picked.profileId } }],
      lapses < picked.expiresAt ? lapses : picked.expiresAt, operationId,
    ) as RefreshPut[];
    await putRefreshRecords(env, puts);
    log.debug('minted', { operationId, host: hostScope, sub: member, persona, session: 'opened' });
    const opened = withExpiries(Response.json({
      access_token: minted.accessToken, token_type: 'Bearer', expires_in: minted.expiresIn, sub: member,
    }));
    opened.headers.append('Set-Cookie', refreshCookie(cookieName, rawToken, PERSONA_SESSION_TTL));
    return opened;
  }
  const { accessToken, effectiveTtlSeconds } = await mintAccessToken(env, {
    sub: picked.sub,
    universeGalaxyStarId: picked.universeGalaxyStarId,
    scopeAdmin: picked.scopeAdmin,
    profileId: picked.profileId,
    activeScope: hostScope,
    // A session opened for its holder by someone else mints with that actor wherever its cookie
    // is presented, so it can never mint a token that names its holder alone (ADR-016).
    actor: picked.actor,
  });
  // The completion line, by which a reader finds this refresh's `read` markers: the host and the
  // `sub` it minted are what a caller holding the answer knows.
  log.debug('minted', { operationId, host: hostScope, sub: picked.sub });
  // No rotation, no slide (security.md): the refresh token keeps its fixed TTL from login.
  return withExpiries(Response.json({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: effectiveTtlSeconds,
    sub: picked.sub,
  }));
}

// ── logout ───────────────────────────────────────────────────────────────────────────────────────

/**
 * `POST /auth/logout` — end every session the browser's cookies name (§ *Logging out* in the task
 * that built it). Every refresh cookie the request carries is expired, which costs no Registry read;
 * the revocations are bounded at {@link RESOLVE_BOUND}, and a truncation is logged at warn. With
 * `everywhere`, every session of each address those cookies name ends, on every device. The signup
 * ticket this browser holds ends too, whether or not a refresh cookie came with it. The revocations run
 * to the end ({@link finished}), since someone who logs out may close the page at once.
 *
 * ⚠️ **A DERIVED session never reaches here.** This call ends every cookie it receives, so from a
 * derived session it would end the ORIGINATOR's: an impersonated client holds no refresh cookie of
 * its own, and a persona's tab sends its opener's beside its own (`security.md`'s derived-session
 * rule). The client's guards are in `MeshClient.logout()`: its `#mintedFrom` branch, which ends an
 * impersonation by teardown, and its return for a page whose own token carries `act`, as a
 * persona's does.
 */
export async function handleLogout(request: Request, env: Env): Promise<Response> {
  const operationId = crypto.randomUUID();
  const log = debug('nebula-auth.worker.logout');
  const { everywhere } = await readJsonBody(request);
  const cookieHeader = request.headers.get('Cookie') || '';
  const headers = new Headers({ 'Content-Type': 'application/json' });
  // Every refresh cookie received is expired, parsed as a scope or not.
  for (const { name } of cookiesOf(cookieHeader)) {
    if (name.startsWith(REFRESH_COOKIE_PREFIX)) headers.append('Set-Cookie', expiredRefreshCookie(name.slice(REFRESH_COOKIE_PREFIX.length)));
  }
  const ticketHash = await signupTicketHash(request);
  if (ticketHash) headers.append('Set-Cookie', expiredSignupTicketCookie());
  const all = refreshCookies(cookieHeader);
  if (all.length > RESOLVE_BOUND) log.warn('truncated', { operationId, received: all.length, bound: RESOLVE_BOUND });
  const hashes = await Promise.all(all.slice(0, RESOLVE_BOUND).map((c) => hashString(c.token)));
  const personaHashes = await Promise.all(personaSessionTokens(cookieHeader).slice(0, RESOLVE_BOUND).map((t) => hashString(t)));
  return finished((async () => {
    let subs: string[] = [];
    try {
      // A request with neither cookie has nothing to end, so it never wakes the singleton.
      if (hashes.length > 0 || ticketHash) {
        ({ subs } = await registry(env).logoutSessions(hashes, everywhere === true, operationId, ticketHash) as { subs: string[] });
      }
    } catch (err) {
      log.warn('revoke failed (continuing)', { operationId, error: err });
    }
    // A persona's session this browser opened ends with it, by its own hash and never `everywhere`:
    // that would end the same persona's sessions in every other developer's browser.
    try {
      if (personaHashes.length > 0) await registry(env).logoutSessions(personaHashes, false, operationId);
    } catch (err) {
      log.warn('persona revoke failed (continuing)', { operationId, error: err });
    }
    log.info('logged out', { operationId, ended: subs.length, everywhere: everywhere === true });
    return new Response(JSON.stringify({ ended: subs.length }), { status: 200, headers });
  })());
}

// ── (there is no invite handler here: every invite enters mesh-side through AuthFacade —
//     `@lumenize/mesh/auth/facade` — which owns the eligibility verdicts, the bit cap, and the
//     post-return send dispatch through `invite-entry.ts`) ─────────────────────────────────────────

// ── the impersonation mint ──────────────────────────────────────────────────────────────────────

/**
 * Whether `opener` may go on reading the persona session `held` from the host it asked on. The
 * session was opened through {@link mintImpersonationToken}, and these are that mint's own
 * conditions, asked again of what the edge holds:
 *
 *  - the opener is the one this session names: another admin's browser opens its own, so `act`
 *    names whoever is driving the tab. That opener passed the mint's root-identity gate at the
 *    open, which is why nothing here asks it again;
 *  - the opener still holds dominion over the session's Star, read from their own record, which a
 *    demotion converges and a logout removes. Dominion is read from this host, and a Star's host
 *    covers that Star alone, so a session of another Star's persona fails here too;
 *  - the session has not lapsed. It is an accepted membership: a session opens only for an
 *    accepted member, and acceptance is never taken back.
 */
function holdsPersonaSession(opener: AuthClaims, held: RefreshTokenKV, now: string): boolean {
  return held.actor?.sub === opener.sub && canMintFor(opener, held) && now <= held.expiresAt;
}

/**
 * May `callerClaims` mint a token wearing this subject's identity? — dominion over the SUBJECT's
 * scope, read from the caller's own host like every verdict (`security.md` § Delegation,
 * mint-side, and the host rule).
 *
 * Deliberately thin, and it exists for ONE reason: naming which scope goes in. The live
 * substitution risk is any scope reachable at the call site other than the subject's — and the
 * nearest wrong argument is the CALLER's own host scope, `aud`, which makes the predicate
 * reflexively true and therefore silent: a check that can never refuse, which mutation testing
 * cannot red. Taking the whole `subject` row (never a bare scope string) is what forecloses writing
 * that. Not exported: `apps/nebula` has no business minting.
 */
function canMintFor(
  callerClaims: AuthClaims,
  subject: { universeGalaxyStarId: string },
): boolean {
  return hasDominionOver(callerClaims, subject.universeGalaxyStarId);
}

/** What {@link mintImpersonationToken} answers: a token, or the refusal a caller may read. */
export type ImpersonationMint =
  | { ok: true; accessToken: string; expiresIn: number }
  | { ok: false; message: string };

/**
 * Mint a token that acts as another person: `sub` = the subject, `act` = the caller. Reached from
 * `AuthFacade.impersonate`, which turns a refusal into its typed terminal error, and from the
 * refresh on a persona's host, which answers a refusal's message as a 401.
 *
 * **The authorization is ONE question plus one validation:**
 *
 *  - **authorize:** `¬caller.act` (the root-identity gate, below) ∧ `caller.sub ≠ subject.sub`
 *    (the self-narrow refusal) ∧ `subject accepted their membership` ∧ {@link canMintFor} —
 *    dominion over the SUBJECT's scope. The acceptance conjunct has no branch of its own: the
 *    registry's `getIdentityScope` answers only for an accepted membership, so an unaccepted
 *    subject arrives as `null` and the collapsed refusal below covers them (ADR-012).
 *  - **mint:** `{ sub, authScope, scopeAdmin }` ← all the SUBJECT's, verbatim; `aud` ← the
 *    CALLER's `aud`, so the child acts on the page its parent is on; `act` ← the caller.
 *
 * No caller names the child's scope: a parameter for it would be a second source for a value the
 * page already fixes. The old bounds on a requested scope are theorems now — eligibility places the
 * subject's whole scope inside the caller's dominion, the minted `authScope` IS the subject's scope,
 * and `verify.ts` requires `aud ⊆ authScope` — so the one containment check left is the **`aud`
 * validation**, which answers a page outside the subject's scope early instead of minting a token
 * that verifies nowhere. Faithfulness — the subject's own bit and scope, not the caller's — is what
 * puts `resolvePermission` back in the decision, so an admin can observe the denial they came to
 * debug.
 */
export async function mintImpersonationToken(
  env: Env, callerClaims: AuthClaims, sub: unknown, ttlSeconds?: unknown, operationId?: string,
): Promise<ImpersonationMint> {
  // Mint from a ROOT identity only (a token carrying no `act` chain) — never re-narrow. The
  // `¬caller.act` conjunct of the authorize line, a licensed mint-side presence gate under
  // `security.md` rule (1).
  if (callerClaims.act) {
    return { ok: false, message: 'Impersonation requires a root identity (a token carrying no `act` chain)' };
  }
  if (typeof sub !== 'string' || !sub) return { ok: false, message: 'Impersonation needs the subject\'s sub' };
  // Accept-list, before the mint — see `validateTtlSeconds` on why a non-positive check is not enough.
  const ttlCheck = validateTtlSeconds(ttlSeconds);
  if ('error' in ttlCheck) return { ok: false, message: ttlCheck.error };

  // Reject SELF-NARROWING, before the registry read. There is no second party, so an actor pair
  // naming the token's own `sub` records nothing: it pollutes attribution, and it costs that session
  // what an actor chain is refused — re-narrowing past the root-identity gate above — for no second
  // party's sake. ⚠️ The invariant is *a chain must name someone else*, NOT "the two subs are different
  // people": one human legitimately holds several `sub`s.
  if (sub === callerClaims.sub) {
    return { ok: false, message: 'Impersonation needs a different sub than the caller\'s' };
  }

  // The subject lookup — the ACCEPTED-only read, which is what makes the refusal below cover a
  // subject who never took their membership up.
  const subjectIdentity = await identityReads(env).getIdentityScope(sub);

  // ── AUTHORIZE — one question, and refusal is indistinguishable from absence ─────────────────────
  // A `null` subject and a subject the caller may not act for get the SAME refusal: the lookup
  // precedes authorization, so a distinct not-found answer would make this a `sub`-existence oracle
  // for any authenticated caller.
  //
  // ⚠️ **ORDER MATTERS, and it is a disclosure decision.** The `aud` validation below can pass
  // while this refuses, so running it first would tell a caller who is about to be refused WHERE
  // the subject sits in the tree — across a Star boundary ADR-008 bounds visibility to. Neither
  // refusal may name the subject's scope; this one names the caller's own and nothing else.
  if (!subjectIdentity || !canMintFor(callerClaims, subjectIdentity)) {
    return { ok: false, message: `The calling host's scope "${callerClaims.aud}" does not administer this subject` };
  }

  // ── The `aud` VALIDATION — a validation, never an authorization ─────────────────────────────────
  // The child's `aud` is the caller's, and `verify.ts` refuses any token whose `aud` is not inside
  // its `authScope`, the SUBJECT's scope. A host outside it could only mint a token that verifies
  // nowhere. With the authorization above reading dominion from that same host, the two together
  // hold the child's `aud` to exactly the subject's scope: an admin impersonates from the subject's
  // own page. The message names only the caller's own host scope (ADR-008).
  if (!isAtOrAbove(subjectIdentity.universeGalaxyStarId, callerClaims.aud)) {
    return { ok: false, message: `This page's scope "${callerClaims.aud}" is outside the subject's own scope` };
  }

  // Mint the MIRROR: `sub`, `authScope` and `scopeAdmin` are all the SUBJECT's, verbatim — never
  // the caller's. The `profileId` claim is the SUBJECT's — top-level `sub` and top-level `profileId`
  // always describe the same person.
  const { accessToken, effectiveTtlSeconds } = await mintAccessToken(env, {
    sub,
    universeGalaxyStarId: subjectIdentity.universeGalaxyStarId,
    scopeAdmin: subjectIdentity.scopeAdmin,
    profileId: subjectIdentity.profileId,
    activeScope: callerClaims.aud,
    actor: { sub: callerClaims.sub, profileId: callerClaims.profileId },
    ttlSeconds: ttlSeconds as number | undefined,
  });

  // ADR-016: a mint ESTABLISHES a session, so the record names every party through the one shared
  // projection — the subject's `sub` beside the caller's whole projected claims.
  debug('nebula-auth.facade.impersonate').info('Impersonation token issued', {
    subOfNarrowerToken: sub, operationId, recordedClaims: toRecordedClaims(callerClaims),
  });
  return { ok: true, accessToken, expiresIn: effectiveTtlSeconds };
}

export { verifyAccessToken };
