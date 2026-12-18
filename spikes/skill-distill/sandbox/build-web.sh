#!/usr/bin/env bash
# Build spectio-student-web:<sha8 of web/package-lock.json at REF> on top of spectio-student:2.1.346.
# The one download is the npm registry (npm ci). Usage: build-web.sh <git ref>; prints the tag.
set -euo pipefail
REF=${1:?usage: build-web.sh <git ref>}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(git -C "$HERE" rev-parse --show-toplevel)
NODE_IMAGE=node:24.22.1-bookworm-slim
ctx=$(mktemp -d)
git -C "$REPO" show "${REF}:web/package.json" > "$ctx/package.json"
git -C "$REPO" show "${REF}:web/package-lock.json" > "$ctx/package-lock.json"
tag=spectio-student-web:$(shasum -a 256 "$ctx/package-lock.json" | cut -c1-8)
cp "$HERE/Dockerfile.web" "$ctx/Dockerfile"
docker pull -q "$NODE_IMAGE" >/dev/null
echo "node image: $(docker image inspect "$NODE_IMAGE" --format '{{index .RepoDigests 0}}')" >&2
docker build -q --build-arg NODE_IMAGE="$NODE_IMAGE" -t "$tag" "$ctx" >&2
rm -rf "$ctx"
echo "$tag"
