#!/usr/bin/env bash
set -e

# Publishes ONE package at the version its package.json already names, out of
# step with the rest. Every other package keeps its number, and lerna.json is
# not touched. The next lock-step release (scripts/release.sh) bumps every
# package to one number again, this one included.
#
#   ./scripts/release-one.sh packages/sse-bridge            # publish
#   ./scripts/release-one.sh packages/sse-bridge --dry-run  # everything but the upload
#
# Steps: the package's tests, a build to dist/, package.json pointed at dist/,
# npm publish, package.json restored.

PACKAGE="${1%/}"
DRY_RUN="${2:-}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ -z "$PACKAGE" ] || [ ! -f "$PACKAGE/package.json" ]; then
  echo "❌ Usage: $0 packages/<name> [--dry-run]"
  exit 1
fi
if [ -n "$DRY_RUN" ] && [ "$DRY_RUN" != "--dry-run" ]; then
  echo "❌ Unknown option: $DRY_RUN"
  exit 1
fi

NAME=$(node -p "require('./$PACKAGE/package.json').name")
VERSION=$(node -p "require('./$PACKAGE/package.json').version")
if [ "$(node -p "!!require('./$PACKAGE/package.json').private")" = "true" ]; then
  echo "❌ $NAME is private."
  exit 1
fi

if [ -z "$DRY_RUN" ]; then
  if ! NPM_USER=$(npm whoami 2>/dev/null); then
    echo "❌ Not logged in to npm. Run 'npm login' first."
    exit 1
  fi
  echo "✅ Authenticated to npm as $NPM_USER"
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "❌ You have uncommitted changes. Commit them first: the last step restores package.json from git."
  git status --short
  exit 1
fi

if npm view "$NAME@$VERSION" version >/dev/null 2>&1; then
  echo "❌ $NAME@$VERSION is already on npm. Raise the version in $PACKAGE/package.json and commit."
  exit 1
fi

echo "🚀 Releasing $NAME@$VERSION alone"
echo ""

./scripts/audit-test-mode.sh
echo ""

echo "1️⃣  Testing $PACKAGE..."
(cd "$PACKAGE" && npm test)
echo ""

# From here on package.json is rewritten, so restore it however the script ends.
restore() {
  git checkout -- "$PACKAGE/package.json"
  rm -rf "$ROOT_DIR/$PACKAGE/dist"
}
trap restore EXIT

echo "2️⃣  Building $PACKAGE..."
(cd "$PACKAGE" && rm -rf dist && npx tsc --project tsconfig.build.json --noCheck)
echo ""

echo "3️⃣  Pointing package.json at dist/..."
node -e "
  const fs = require('fs');
  const path = '$PACKAGE/package.json';
  const pkg = JSON.parse(fs.readFileSync(path, 'utf8'));
  // ./src/x.ts becomes ./dist/x.d.ts under a 'types' key, and ./dist/x.js anywhere else.
  const built = (value, key) => {
    if (typeof value === 'string') return value.replace(/^(\.\/)?src\/(.*)\.ts$/, (_, dot = '', file) => dot + 'dist/' + file + (key === 'types' ? '.d.ts' : '.js'));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, built(v, k)]));
    return value;
  };
  pkg.main = built(pkg.main, 'main');
  pkg.types = built(pkg.types, 'types');
  if (pkg.exports) pkg.exports = built(pkg.exports, 'exports');
  if (pkg.files) pkg.files = pkg.files.map((file) => file.replace(/^src\//, 'dist/'));
  fs.writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n');
"
echo ""

echo "4️⃣  Publishing..."
(cd "$PACKAGE" && npm publish --access public $DRY_RUN)
echo ""

if [ -z "$DRY_RUN" ]; then
  echo "✅ Published $NAME@$VERSION. Tag it if you want: git tag $NAME@$VERSION"
else
  echo "✅ Dry run of $NAME@$VERSION finished. Nothing was uploaded."
fi
