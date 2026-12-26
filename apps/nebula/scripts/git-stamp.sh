# shellcheck shell=bash
# git-stamp.sh — the SINGLE canonical home for the deploy build-stamp compute + the nested
# Wrangler `--define` escaping (Phase 1/2, tasks/nebula-release-process.md).
#
# SOURCE it (don't exec) from a bash context, BEFORE any build/bundle step touches the tree, so
# a clean checkout never stamps `dirty`:
#
#     source "$(dirname "$0")/git-stamp.sh"
#     wrangler deploy ... "${WRANGLER_DEFINE_ARGS[@]}"
#
# Both deploy.sh (prod) and the `deploy:test-worker` npm script source this, so the two deploys
# bake the SAME stamp shape into their two separately-bundled workers. Never re-type the nested
# escaping inline anywhere else (Phase 1 forbids it).

GIT_SHA="$(git rev-parse HEAD)"
# `dirty` means the bundle may differ from the commit, so it counts only paths a bundle can carry:
# an uncommitted task file, ADR, experiment or rule leaves the deploy `clean`. The harness keeps a
# deployed pass's verdicts for a rerun only from a clean deploy (`deployedTree` in harness/drive.ts),
# and this checkout nearly always holds someone's uncommitted prose. A new path no bundle carries
# still stamps `dirty`, which costs a rerun its verdicts and is never a false `clean`. The pathspecs
# are anchored at the repo's top, since this runs from apps/nebula; bench-commit-stamp.ts keeps the
# same list for a benchmark's results file.
STAMP_IGNORED=(':(top)' ':(top,exclude)tasks' ':(top,exclude)docs' ':(top,exclude)experiments' ':(top,exclude).claude')
if [ -z "$(git status --porcelain -- "${STAMP_IGNORED[@]}")" ]; then DIRTY="clean"; else DIRTY="dirty"; fi
BUILD_TIME="$(date -u +%FT%TZ)"

# Wrangler/esbuild `--define KEY:VALUE` does TEXTUAL identifier replacement, so each VALUE must be
# a quoted JS string LITERAL: the inner \"...\" makes `__GIT_SHA__` substitute to `"abc123"` (a JS
# string), not the bare token `abc123` (an undefined identifier that would ReferenceError at
# request time). Passed as an array so each `--define` flag + its value is one argv element.
WRANGLER_DEFINE_ARGS=(
  --define "__GIT_SHA__:\"$GIT_SHA\""
  --define "__DIRTY__:\"$DIRTY\""
  --define "__BUILD_TIME__:\"$BUILD_TIME\""
)
