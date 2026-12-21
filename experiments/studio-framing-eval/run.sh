#!/usr/bin/env bash
# One run of one cell, then its judge: bash experiments/studio-framing-eval/run.sh <cell> <n>
# Local only: it never sets HARNESS_TARGET_URL, and refuses to run when one is set.
set -uo pipefail

CELL="$1"
N="$2"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
RUN="$CELL-$N"
DIR="$HERE/runs/$RUN"

if [ -n "${HARNESS_TARGET_URL:-}" ]; then echo "refusing: HARNESS_TARGET_URL is set" >&2; exit 2; fi

case "$CELL" in
  ds-low)      BOOT="" ;;
  ds-high)     BOOT="STUDIO_MODEL_EFFORT:high" ;;
  opus-medium) BOOT="STUDIO_ALT_MODEL_EFFORT:medium" ;;
  opus-high)   BOOT="STUDIO_ALT_MODEL_EFFORT:high" ;;
  *) echo "unknown cell $CELL" >&2; exit 2 ;;
esac

# The cap: stop before a run when spend so far is at or past $200.
SPENT="$(node "$HERE/spend.mjs" | awk '/^TOTAL/ { gsub(/\$/, "", $NF); print $NF }')"
if awk -v s="$SPENT" 'BEGIN { exit !(s >= 200) }'; then echo "cap reached: \$$SPENT spent" >&2; exit 3; fi

mkdir -p "$DIR"
cd "$ROOT"
export PATH="/opt/node24/bin:$PATH"
echo "▸ $RUN starts $(date -u +%FT%TZ), \$$SPENT spent so far"
EVAL_RUN="$RUN" EVAL_CELL="$CELL" EVAL_RUN_DIR="$DIR" \
  HARNESS_LOCAL=1 HARNESS_PAGE_CHECK=record HARNESS_WORKER_DEBUG=nebula.Galaxy.model HARNESS_DEBUG=1 \
  HARNESS_BOOT_VARS="$BOOT" \
  npx tsx apps/nebula/harness/drive.ts framing-eval > "$DIR/drive.log" 2>&1
CODE=$?
echo "$CODE" > "$DIR/drive.exit"
echo "▸ $RUN drive exit $CODE at $(date -u +%FT%TZ)"
if [ -f "$DIR/turns.json" ] && [ "$(node -e "console.log(JSON.parse(require('fs').readFileSync('$DIR/turns.json','utf8')).length)")" != "0" ]; then
  npx tsx "$HERE/judge.mts" "$DIR" 2>&1 | tail -3
  npx tsx "$HERE/first-piece.mts" "$DIR" 2>&1 | tail -1
fi
node "$HERE/spend.mjs" | tail -1
