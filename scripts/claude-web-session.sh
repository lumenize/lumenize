#!/usr/bin/env bash
#
# Session start for Claude Code on the web: run this first in every cloud session.
#   bash scripts/claude-web-session.sh
#
# It does what `scripts/claude-web-setup.sh` cannot, because setup runs before the
# environment's variables are set and its running processes are not cached:
#   1. writes .dev.vars from the environment's variables (scripts/ci-write-dev-vars.mjs),
#   2. refreshes the .dev.vars links in every package (scripts/setup-symlinks.sh),
#   3. starts the Docker daemon, which a container build and the ui-smoke lane need.
#
# Idempotent: a second run rewrites .dev.vars with the same values and finds the daemon
# up. `set -e`: ci-write-dev-vars.mjs exits non-zero when RESEND_API_KEY or TEST_TOKEN is
# unset, so a misconfigured environment fails here, not in the first test that logs in.

set -euo pipefail

# It overwrites .dev.vars, so it refuses to run anywhere but the hosted Linux sandbox:
# on a Mac it would replace the hand-kept .dev.vars with the cloud's handful of entries.
if [ "$(uname -s)" != "Linux" ]; then
  echo "claude-web-session: refusing to run on $(uname -s): it would overwrite this machine's .dev.vars" >&2
  exit 2
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "▸ [1/3] Write .dev.vars from the environment's variables"
node scripts/ci-write-dev-vars.mjs

echo "▸ [2/3] Refresh the .dev.vars links"
bash scripts/setup-symlinks.sh >/dev/null
echo "   links refreshed"

echo "▸ [3/3] Start the Docker daemon"
# Docker is preinstalled in the web image, but nothing starts its daemon (no systemd or
# PID-1 init), so start dockerd directly. setsid + </dev/null detach it from this shell.
# Docker Hub limits anonymous pulls by address, and a cloud session shares its address
# with many others, so the build box's `debian:stable-slim` pull can answer 429. dockerd
# reads its mirror list only at start, so the list is written first, and only where no
# daemon.json exists, since one there is someone's deliberate configuration.
if [ ! -f /etc/docker/daemon.json ] && [ "$(id -u)" = 0 ]; then
  mkdir -p /etc/docker
  printf '{ "registry-mirrors": ["https://mirror.gcr.io"] }\n' > /etc/docker/daemon.json
  echo "   pulls from Docker Hub go through mirror.gcr.io"
fi
if docker info >/dev/null 2>&1; then
  echo "   docker daemon already running"
elif command -v dockerd >/dev/null 2>&1; then
  if [ "$(id -u)" = 0 ]; then
    setsid dockerd >/tmp/dockerd.log 2>&1 </dev/null &
  else
    sudo -n setsid dockerd >/tmp/dockerd.log 2>&1 </dev/null &
  fi
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
  if docker info >/dev/null 2>&1; then
    echo "   docker daemon started ($(docker info --format '{{.ServerVersion}}'))"
  else
    echo "   ⚠️  dockerd did not become ready: a container build will fail (see /tmp/dockerd.log)"
  fi
else
  echo "   ⚠️  dockerd is not installed: a container build will fail"
fi

NODE_MAJOR="$(tr -d '[:space:]' < .nvmrc)"
if [ "$(node --version | sed -E 's/^v([0-9]+).*/\1/')" != "$NODE_MAJOR" ]; then
  echo "⚠️  this shell runs node $(node --version) and .nvmrc pins ${NODE_MAJOR}: run each command"
  echo "   with /opt/node${NODE_MAJOR}/bin first on PATH, or a /live scenario can fail on a missing global"
fi

echo "✅ claude-web-session ready"
