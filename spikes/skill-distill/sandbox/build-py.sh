#!/usr/bin/env bash
# Build spectio-student-py:2.1.346 on top of spectio-student:2.1.346. The one download is PyPI (uv.lock, exported).
# The workspace packages are not installed: a .pth points at /work/packages/*/src, so the trial's own edits are tested.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(git -C "$HERE" rev-parse --show-toplevel)
ctx=$(mktemp -d)
(cd "$REPO" && uv export --frozen --no-hashes --no-emit-workspace --all-packages --group dev) > "$ctx/requirements.txt"
cp "$HERE/Dockerfile.py" "$ctx/Dockerfile"
mkdir -p "$ctx/packages"; for p in spectio spectio-sdk spectio-server; do rsync -a --exclude tests --exclude node_modules "$REPO/packages/$p" "$ctx/packages/"; done
docker build -t spectio-student-py:2.1.346 "$ctx"
rm -rf "$ctx"
