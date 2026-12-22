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

# A cell may name the guidance it runs against: base-<cell> is Studio's guidance before the
# frame-the-app change, frame-<cell> is with it as first written, frame2-<cell> is with its
# revision, and frame3-<cell> is the revision with its examples moved off the idea under test. Only
# base-<cell> swaps files: the others run what the tree holds.
GUIDANCE_CHANGE=43e42c87
GENERATED="apps/nebula/src/platform-embed.ts apps/nebula/src/scaffold-seed.ts"
MODEL_CELL="${CELL#base-}"; MODEL_CELL="${MODEL_CELL#frame2-}"; MODEL_CELL="${MODEL_CELL#frame3-}"; MODEL_CELL="${MODEL_CELL#frame-}"
case "$MODEL_CELL" in
  ds-low)      BOOT="" ;;
  ds-high)     BOOT="STUDIO_MODEL_EFFORT:high" ;;
  opus-medium) BOOT="STUDIO_ALT_MODEL_EFFORT:medium" ;;
  opus-high)   BOOT="STUDIO_ALT_MODEL_EFFORT:high" ;;
  *) echo "unknown cell $CELL" >&2; exit 2 ;;
esac
restore() { (cd "$ROOT" && git checkout -q HEAD -- $GENERATED); }
if [ "${CELL#base-}" != "$CELL" ]; then
  # The Worker reads its guidance from the two generated files, so the earlier ones are enough.
  (cd "$ROOT" && git checkout -q "$GUIDANCE_CHANGE^" -- $GENERATED && git reset -q -- $GENERATED) || exit 2
  trap restore EXIT
fi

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
