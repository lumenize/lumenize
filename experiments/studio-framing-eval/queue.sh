#!/usr/bin/env bash
# Run cells one after another, one local stack at a time, committing each run's record:
#   bash experiments/studio-framing-eval/queue.sh opus-medium:1 ds-high:1 …
# A run whose logs or transcript match a secret's shape is left uncommitted and named.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE/../.."

for item in "$@"; do
  CELL="${item%%:*}"
  N="${item##*:}"
  if [ -n "$(git status --porcelain -- apps/nebula/src)" ]; then echo "queue stops: apps/nebula/src is not as committed"; exit 5; fi
  bash "$HERE/run.sh" "$CELL" "$N"
  CODE=$?
  if [ "$CODE" = 3 ]; then echo "queue stops: the cap is reached"; exit 3; fi
  DIR="experiments/studio-framing-eval/runs/$CELL-$N"
  # A run whose model calls were refused for lack of credits is not the agent's behaviour: stop.
  if grep -q "Insufficient unified billing balance\|the Messages call failed" "$DIR/transcript.md" "$DIR/drive.log" 2>/dev/null; then echo "queue stops: $CELL-$N met a refused model call"; exit 4; fi
  if grep -rIlE 'eyJ[A-Za-z0-9_-]{10,}|Bearer |[?&](token|one_time_token|ticket|code)=|re_[A-Za-z0-9]{12,}|refresh-token\.[^ ]*=' "$DIR" >/dev/null 2>&1; then
    echo "⚠️  $CELL-$N holds a line shaped like a secret; left uncommitted"
    continue
  fi
  git add "$DIR" experiments/studio-framing-eval/ledger.jsonl
  git commit -q -m "framing eval: run $CELL-$N

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NEPFd8a77MNQfq1kvt4ps9" && git push -q origin experiment-studio-framing-eval 2>&1 | tail -1
done
echo "queue done $(date -u +%FT%TZ)"
