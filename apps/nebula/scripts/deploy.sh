#!/usr/bin/env bash
#
# apps/nebula/scripts/deploy.sh — the SINGLE home for the Nebula APP deploy
# (tasks/archive/nebula-release-process.md). This is NOT the package publish: `scripts/release.sh` +
# Lerna publish the `@lumenize/*` packages and never touch Nebula (it's `private`). Nebula's
# real release is `wrangler deploy` (which also builds + pushes the DevContainer image), and
# this script is its single repeatable command. See RELEASING.md for which flow to run when.
#
# Pre-alpha runs from a laptop with Cloudflare WARP on + Docker Desktop running (the container
# image push needs both; cf-container-deploy-proxy). The headless/CI deploy is deferred
# (on-hold/release-hardening.md).
#
# Invoked via `npm run deploy` (apps/nebula) or `npm run deploy:nebula` (root).
set -euo pipefail

# Resolve the apps/nebula package dir regardless of the caller's CWD.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$APP_DIR"

# Every wrangler command below acts on the account wrangler.jsonc names. Most read it from there, but
# `r2 bucket list` reads no config: without this variable it lists the buckets of whichever account
# wrangler last remembered, which is the test one.
CLOUDFLARE_ACCOUNT_ID="$(node -e "import('$SCRIPT_DIR/test-deploy-config.mjs').then((m) => console.log(m.parseJsonc(require('fs').readFileSync('$APP_DIR/wrangler.jsonc', 'utf8')).account_id))")"
export CLOUDFLARE_ACCOUNT_ID

# The post-deploy self-check reads the platform host, the one host every deployment has — or a URL
# forced via NEBULA_PROD_URL.
PROD_URL_FALLBACK="https://platform.lumenize.dev"

# 1. Compute the build stamp FIRST — before any build/bundle step mutates the tree, so a clean
#    checkout never stamps `dirty`. Sets GIT_SHA / DIRTY / BUILD_TIME / WRANGLER_DEFINE_ARGS.
#    (The nested `--define` escaping lives ONLY in git-stamp.sh — never re-typed inline.)
# shellcheck source=git-stamp.sh
source "$SCRIPT_DIR/git-stamp.sh"
echo "▸ Deploying nebula @ ${GIT_SHA} (${DIRTY} tree)"

# 2. Preflight gates — refuse BEFORE building (cheap to fix, expensive to half-deploy).
echo "▸ Preflight: migrations / DO-class consistency (one-way door)"
node "$SCRIPT_DIR/audit-migrations.mjs"   # exits non-zero on any inconsistency

echo "▸ Preflight: required deployed secrets are set"
# NAME-only check — `wrangler secret list` prints names, never values; never echo a secret. The JWT
# signing keys are REQUIRED: without them, login + cookie succeed but minting the session token
# throws "JWT private key not configured" and the SPA silently bounces to the login form (observed
# 2026-06-26). BLUE is PRIMARY_JWT_KEY; GREEN is optional (rotation). ⚠️ Production signs with a key
# pair of its OWN, generated for it and never written to .dev.vars: the local stacks and the test
# target sign with .dev.vars' pair, so copying that pair here would let a token minted on either
# verify in production.
# ⚠️ Pipe each PEM in as the multi-line text it is. A value written with literal `\n` escapes or
# surrounding quotes, as .dev.vars stores its own pair for dotenv, makes the key's base64 decode
# (atob) throw → 500 on /refresh-token + a silent login-loop (root-caused 2026-07-02 after a
# wipe+restore).
# Listing fails while the Worker does not exist, which counts as every secret missing.
SECRET_LIST="$(wrangler secret list 2>/dev/null || echo '[]')"
# RESEND_API_KEY: prod SENDS via Resend (the --var below selects it), so a deploy without the key
# would throw "provider 'resend' selected but RESEND_API_KEY is not set" on the first email.
# CERTIFICATE_API_TOKEN: an https origin orders a certificate pack per galaxy (src/certificate.ts).
# The list is scripts/required-secrets.mjs's, shared with deploy-test.sh.
PROD_ORIGIN="$(node -e "import('$SCRIPT_DIR/test-deploy-config.mjs').then((m) => console.log(m.parseJsonc(require('fs').readFileSync('$APP_DIR/wrangler.jsonc', 'utf8')).vars.LUMENIZE_ORIGIN))")"
# The CLI fails closed: it exits non-zero naming each missing secret, and on any error of its own.
if ! node "$SCRIPT_DIR/required-secrets.mjs" "$PROD_ORIGIN" "$SECRET_LIST"; then
  echo "   Set each with: wrangler secret put <NAME>. For JWT_*, generate production's own Ed25519" >&2
  echo "   pair (the command is in .dev.vars.example) and pipe each PEM in — never the pair in .dev.vars." >&2
  exit 1
fi

# 3. Build the Studio SPA so the `assets` upload sees it. `dist` is gitignored AND its presence is
#    load-bearing: wrangler HARD-ERRORS if `assets.directory` is absent (an empty dir is fine, but a
#    deploy needs the REAL build). MUST precede `wrangler deploy`. NOT a wrangler `[build]` hook —
#    deploy.sh is the single deploy home.
echo "▸ Building the Studio SPA (vite build → ../nebula-studio-ui/dist)"
( cd ../nebula-studio-ui && npm run build )
# Our pages are a pure Vapor app, so a bundle holding the virtual-DOM renderer stops the deploy here.
echo "▸ Checking the SPA ships no virtual-DOM renderer"
node scripts/check-vapor-dist.mjs ../nebula-studio-ui/dist

# Eyeball the magic-link from-address before it ships. Prod sends through Resend (step 4), so it
# must be a Resend-verified sender or every login email is rejected.
EMAIL_FROM=$(grep -oE '"AUTH_EMAIL_FROM"[[:space:]]*:[[:space:]]*"[^"]*"' wrangler.jsonc \
  | sed -E 's/.*:[[:space:]]*"([^"]*)".*/\1/' | head -1)
echo "▸ AUTH_EMAIL_FROM resolves to: ${EMAIL_FROM:-<UNSET — falls back to the code default noreply@lumenize.io>}"

# 4. Deploy (also builds + pushes the DevContainer image) with the build stamp from step 1.
#    NO `--dry-run` preflight — it HANGS on the full worker (0% CPU, >10 min; the heavy remote
#    bindings stall on account resolution). The vite-build → deploy → /_version self-check below
#    IS the validation path.
# `--no-update-config`: in a terminal, wrangler otherwise stops to ask whether to add the bucket to
# wrangler.jsonc, which names it already.
echo "▸ R2: the platform blob bucket must exist before the binding does (create-if-missing)"
wrangler r2 bucket list 2>/dev/null | grep -qE 'nebula-blobs(\s|$)' || wrangler r2 bucket create nebula-blobs --no-update-config
# Persona mail: `addresses` in wrangler.jsonc has the deploy point the persona mail zone's catch-all
# rule at this worker, which needs Email Routing on for that zone first. Turning it on adds MX and
# SPF records at the zone's own name, and turning it on again changes nothing.
# `[[:space:]]`, never `\s`: macOS sed leaves `\s` unmatched and hands the whole line back.
PERSONA_MAIL_DOMAIN="$(grep -oE '"PERSONA_MAIL_DOMAIN"[[:space:]]*:[[:space:]]*"[^"]*"' wrangler.jsonc \
  | sed -E 's/.*:[[:space:]]*"([^"]*)".*/\1/' | head -1)"
case "$PERSONA_MAIL_DOMAIN" in
  *[!a-z0-9.-]*|"") PERSONA_MAIL_DOMAIN="" ;;
esac
if [ -z "$PERSONA_MAIL_DOMAIN" ]; then
  echo "❌ No PERSONA_MAIL_DOMAIN in wrangler.jsonc: no persona could receive its invite." >&2
  exit 1
fi
echo "▸ Email Routing: on for ${PERSONA_MAIL_DOMAIN}, whose catch-all the deploy points at this worker"
wrangler email routing enable "$PERSONA_MAIL_DOMAIN"
echo "▸ wrangler deploy (worker bundle + DevContainer image)"
wrangler deploy "${WRANGLER_DEFINE_ARGS[@]}"

# 5. Self-check the freshly-built worker is live AND serving the bytes we just built — the public
#    compare endpoint `/_version`. It discloses nothing, needs no admin token; a reply at all =
#    serving, and `match:true` = the bytes we just deployed (catches a stale cache / failed deploy).
#    A rollout answers a match and a miss in turn, so await-version.mjs waits for a run of matches.
PROD_URL="${NEBULA_PROD_URL:-$PROD_URL_FALLBACK}"
echo "▸ Self-check: GET ${PROD_URL}/_version?sha=${GIT_SHA}"
if ! node "$SCRIPT_DIR/await-version.mjs" "$PROD_URL" "$GIT_SHA"; then
  echo "❌ Self-check: ${PROD_URL} does not serve ${GIT_SHA}. The deploy may have failed, or DNS or a cache is not ready yet." >&2
  echo "   (If you use a custom domain, set NEBULA_PROD_URL=https://your-domain before deploy.)" >&2
  exit 1
fi
echo "✅ Deploy live and matches HEAD (${GIT_SHA})"
