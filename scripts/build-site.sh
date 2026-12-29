#!/usr/bin/env bash
# Build the whole site (REQ-102) into site/: the released game at the top
# and the pre-release version, always this checkout, in preview/.
#
#   scripts/build-site.sh v0.2.0   # released version: this tag (or commit)
#   scripts/build-site.sh HEAD     # both from this commit, for a release
set -euo pipefail
cd "$(dirname "$0")/.."

ref=${1:?Give the tag or commit of the released version, or HEAD}
stable=$(git rev-parse --verify "$ref^{commit}")
rm -rf site
mkdir site

if [ "$stable" = "$(git rev-parse HEAD)" ]; then
  GAME_CHANNEL=stable npm run build -- --base=./
  cp -R dist/. site/
else
  tree=$(mktemp -d)
  trap 'git worktree remove --force "$tree"' EXIT
  git worktree add --detach "$tree" "$stable"
  # Maps compiled before (REQ-104); the build replaces stale ones.
  [ ! -d public/maps ] || cp -R public/maps "$tree/public/"
  (cd "$tree" && npm ci && GAME_CHANNEL=stable npm run build -- --base=./)
  cp -R "$tree/dist/." site/
fi

GAME_CHANNEL=preview npm run build -- --base=./
mkdir site/preview
cp -R dist/. site/preview/
