# Turn Turnstile ON in prod

**Status**: ON HOLD — deferred to **post-pre-alpha**. Re-enable trigger: **before public signup opens (alpha)**.
**Home for**: the backlog's 🔴 "Turnstile OFF in prod" caveat (top banner + § Nebula Auth) — those are now pointers here.

## Objective / Target (present tense)
Prod runs **Turnstile ON** on the public unauthenticated endpoints (`email-magic-link`, `email-signup-link`, `claim-star`). Trusted automation (agent/CI) passes via the `NEBULA_AUTH_TURNSTILE_BYPASS_TOKEN` header bypass — **built + canary-verified**. A human logging in or signing up faces Turnstile **exactly once**, when they ask for the letter. Everything after it is credentialed by the letter's link, a refresh cookie or the signup ticket.

## Why deferred (dated, fenced — 2026-07-06)
- Turnstile mitigates **bot/abuse at *public* signup**. Pre-alpha is F&F-invite-only / obscure-URL / cost-ceiling-watched → that risk isn't live yet.
- The **bypass is built + canary-verified**, so this deferral does NOT affect my prod automation access (I pass regardless once it's on; while it's off I pass via the no-secret skip). So there's no "I'll be locked out" pressure to rush it.
- Turnstile is **bot-protection, NOT the secure-by-default substrate** (auth / permissions / tenant isolation) — deferring it overrides no security invariant (`security.md`). Contrast: the substrate is never deferrable.
- The widget/endpoint work is a real chunk that shouldn't preempt pre-alpha's actual blockers (F&F invites, chat-history UI wiring, preview-survives-redeploys).
- **This is a fenced, dated deferral — NOT the model.** The Objective above is present-tense truth; "off in prod" is the temporary exception (`interim-unlearning-tax`).

## Current state (2026-07-06)
- Prod: `TURNSTILE_SECRET_KEY` **unset** → Turnstile OFF (confirmed via `wrangler secret list`). `NEBULA_AUTH_TURNSTILE_BYPASS_TOKEN` **deployed**.
- **No Turnstile widget provisioned** — no secret key in `.dev.vars`, no site key anywhere in the repo. Turnstile has never actually run except in unit tests + the local canary (both inject a test secret).
- Bypass: `isTurnstileBypassed` in `packages/mesh/src/auth/router.ts` (header `x-lumenize-turnstile-bypass`, constant-time compared). Unit-tested + **end-to-end canary-verified** on a real booted worker.

## Design decision — bypass mechanism (settled)
Chose a **dedicated, revocable header token** over: (a) keying the bypass on automation **email / `test-` scope** — a stolen automation email would then bypass; a token is revocable and isn't an identity; (b) reusing `TURNSTILE_SECRET_KEY` — that key is server-only, so putting it in a wire-travelling header would widen its leak surface.

## Login and signup are each ONE gated call (built)
Turnstile tokens are single-use, so a flow that posts to two gated routes would challenge a suspicious person twice. Neither does now. `email-magic-link` takes an email and no scope, and Home offers whatever the email holds, so nothing looks an email up before its letter. `email-signup-link` takes an email alone, and the signup form that follows is credentialed by its ticket. This was the B1 blocker, and `discover` and `claim-universe` are both gone.

## Phases

### Phase 0 — Provision the widget (dashboard, human step)
**Goal**: a real Turnstile widget for `nebula.lumenize.com`.
**Success Criteria**:
- [ ] Turnstile widget created in the CF dashboard → **site key** (public) + **secret key** recorded.
- [ ] Managed mode selected (invisible for most; interactive only for the suspicious minority).
- [ ] Secret key in the root `.dev.vars` (`TURNSTILE_SECRET_KEY`); site key available to the SPA.

### Phase 1 — Render the widget on the two forms that ask for a letter
**Goal**: with a secret configured, a person can still ask for a letter.
**Success Criteria**:
- [ ] `LoginScreen.vue` and `SignupScreen.vue`, in `apps/nebula-studio-ui/src/auth`, each run ONE Turnstile widget (site key) and send its token as `cf-turnstile-response`.
- [ ] Verified: `drive.ts turnstile-canary` still green; a `/live` browser drive of a login and of a signup, each with one challenge.

### Phase 2 — claim-star + latents
**Goal**: no gated surface breaks silently.
**Success Criteria**:
- [ ] When `claim-star` gets a UI, it threads the token (today it's gated, and no page posts it).
- [ ] Any test lane pointed at prod (`ui-smoke` `BENCH_BASE_URL` → prod) sends the bypass header (or uses test-mode) so it doesn't 403 on login.

### Phase 3 — Flip it ON in prod
**Goal**: Turnstile ON in prod, automation unaffected.
**Success Criteria**:
- [ ] `wrangler secret put TURNSTILE_SECRET_KEY` on the prod worker; redeploy.
- [ ] `drive.ts turnstile-canary` re-run against the REAL widget (site+secret) — gate + bypass + widget-path all pass.
- [ ] A prod login drive shows one-challenge login working end-to-end.
- [ ] `apps/nebula/harness/prod.ts enumerate` still passes (the bypass carries the harness through) — the deferral's whole premise, re-confirmed live.
- [ ] Remove this file's deferral fence; delete the backlog banner + § pointer (README: delete completed rows).

## Verification tooling
- **`drive.ts turnstile-canary`** (`apps/nebula/harness/scenarios/turnstile-canary.ts`) — boots a real worker with Turnstile forced ON (test secret via `HARNESS_TURNSTILE_SECRET`), probes gate + bypass + wrong-token + widget-path + login-break. All 5 green 2026-07-06.
- Full findings + blocker catalog: `apps/nebula/harness/FINDINGS.md` § Turnstile canary.

## Non-goals
- WebAuthn / MFA (pre-beta).
- The Cloudflare **fraud-detection headers** approach (backlog § Nebula Auth) — complementary, separate item.

## Links
- Bypass: `packages/mesh/src/auth/router.ts` (`isTurnstileBypassed`, `checkTurnstile`, and `turnstileGuard` on each gated row of the route table); tests `packages/mesh/test/auth/turnstile-bypass.test.ts`.
- The forms: `apps/nebula-studio-ui/src/auth/LoginScreen.vue` and `SignupScreen.vue`, which post `email-magic-link` and `email-signup-link`.
- Memory: [[live-prod-drive]], [[autonomous-prod-explore]].
