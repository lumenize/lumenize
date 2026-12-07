#!/usr/bin/env bash
# The @check-example checker (`cd website && npm run check-examples`): every doc
# code block that names a test or source file must still match it, and a stale
# block fails this run. The tests those blocks name run with their own package's
# suite in `npm run test:code`.
# Local runs only, decided 2026-09-18: CI never deploys the website, so it does
# not run the website's doc check either.
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "🔍 Checking @check-example blocks (a stale block fails this run)..."
(cd "$ROOT_DIR/website" && npm run --silent check-examples)
