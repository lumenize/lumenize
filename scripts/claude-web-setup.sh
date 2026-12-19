#!/usr/bin/env bash
#
# Setup script for Claude Code on the web: the "Setup script" field of a cloud
# environment. It installs, and needs none of the environment's variables, because
# the setup script runs before the session sets them (code.claude.com, "Cloud
# environments" § Setup scripts). What does need them, `.dev.vars` and the Docker
# daemon, is `scripts/claude-web-session.sh`'s, which a session runs first.
#
# What setup writes to disk is cached, for about two days, so later sessions start
# with node_modules, the native bindings and the bundle ready. A running process is
# not cached, which is the other reason the Docker daemon starts in the session.
#
# CONFIGURE THE ENVIRONMENT (claude.ai/code → environment selector → settings):
#   Setup script field (the repo is cloned before setup runs, but setup does not
#   start in it):
#     bash /home/user/lumenize/scripts/claude-web-setup.sh
#   Network access: Full. Limited lacks api.cloudflare.com (Workers AI REST) and
#     *.workers.dev, and since the week of 2026-12-14 a Limited session can refuse a
#     Claude API call made with a Console API key, which the Opus lane makes.
#   Environment variables (.env format, one KEY=value per line, NO quotes), which
#     claude-web-session.sh writes into .dev.vars:
#     RESEND_API_KEY=re_...      # auth e2e-email-resend + nebula magic-link login email
#     TEST_TOKEN=...             # gates the deployed @lumenize/test-endpoints worker (fetch suite)
#     LUMENIZE_NO_CF_REMOTE=1    # omits the Cloudflare-Email-Sending / remote-proxy projects
#                                #   (auth e2e-email + hono, mesh browser): they need a
#                                #   CLOUDFLARE_API_TOKEN this lane deliberately does NOT carry.
#     # Optional: Studio's models, for the ui-smoke lane and /live scenarios that ask one.
#     WORKERS_AI_TOKEN=cfat_...  # scoped Account·Workers-AI·Read token
#     CLOUDFLARE_ACCOUNT_ID=...  # non-secret identifier; the Workers-AI REST URL needs it
#                                #   (both also carry the Opus lane, STUDIO_ALT_MODEL, through AI Gateway)
#     OPENAI_API_KEY=...         # an OpenAI lane, where one is wired
#
# Deliberately NOT here:
#   - CLOUDFLARE_API_TOKEN: too powerful to expose as plaintext env-config. The hosted
#     ui-smoke boot uses `wrangler dev --local` + Workers-AI REST instead, and
#     LUMENIZE_NO_CF_REMOTE omits the package projects that would need it.
#   - `npm run types`: worker-configuration.d.ts files are committed and used as-is.
#   - `playwright install`: chromium ships in the web image (do not re-fetch it).
#
# `set -e`: any failure aborts setup loudly.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "▸ Select the Node major .nvmrc pins"
# The web image ships several Node majors under /opt/node<major> and starts every session
# with /opt/node22 on PATH. Our tools assume the pinned major: under 22 a /live scenario
# that builds a CloseEvent fails with a ReferenceError (2026-12-17). So setup installs under
# the pinned major, and puts it first in ~/.bashrc, which the session's shell reads once at
# its start; editing it mid-session changes nothing. claude-web-session.sh warns when a
# session's node is not the pinned major.
NODE_MAJOR="$(tr -d '[:space:]' < .nvmrc)"
if [ -x "/opt/node${NODE_MAJOR}/bin/node" ]; then
  export PATH="/opt/node${NODE_MAJOR}/bin:${PATH}"
  NODE_LINE="export PATH=/opt/node${NODE_MAJOR}/bin:\$PATH  # lumenize: the .nvmrc major"
  if [ "$(id -u)" = 0 ] && ! grep -qxF "$NODE_LINE" "$HOME/.bashrc" 2>/dev/null; then
    sed -i '/# lumenize: the .nvmrc major$/d' "$HOME/.bashrc" 2>/dev/null || true
    printf '%s\n' "$NODE_LINE" >> "$HOME/.bashrc"
  fi
  echo "   node $(node --version), from /opt/node${NODE_MAJOR}"
else
  echo "   ⚠️  no /opt/node${NODE_MAJOR}: installing under $(node --version), not the pinned major"
fi

echo "▸ Install deps + native bindings + bundle (shared scripts/ci-install.sh)"
# Same spine CI runs (.github/workflows/ci.yml, ui-smoke.yml), so the install steps
# cannot drift between lanes. No --dev-vars: the variables it reads are not set yet.
# npm ci's postinstall still links every package's .dev.vars to the root one, which
# claude-web-session.sh writes, so the links resolve once it has run.
# --lightningcss adds the vite binding the ui-smoke lane needs (harmless for the package
# suite); --bundle builds ts-runtime-parser-validator's dist. No --chromium: the web image
# pre-ships Chromium (PLAYWRIGHT_BROWSERS_PATH). No --cache-clean: the sandbox starts from
# a fresh image, not a shared runner cache.
bash scripts/ci-install.sh --lightningcss --bundle

echo "✅ claude-web-setup complete. A session runs first:  bash scripts/claude-web-session.sh"
