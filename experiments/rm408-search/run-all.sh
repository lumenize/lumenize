#!/usr/bin/env bash
# Every measurement, one after another, against a running stack.ts. About 25 minutes.
set -euo pipefail
cd "$(dirname "$0")/../.."
m() { npx tsx experiments/rm408-search/measure.ts "$@"; }
for profile in desktop phone; do
  for version in plain lowered; do
    for set in 5000x2k 5000x500 1000x2k; do m "$set" "$version" "$profile" 5; done
  done
  m empty plain "$profile" 5
done
m 5000x2k plain phone-raw 5
for version in plain lowered; do for profile in desktop phone; do m 5000x2k $version $profile 5 saving; done; done
echo ALL-DONE
