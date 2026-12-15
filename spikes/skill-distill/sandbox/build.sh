#!/usr/bin/env bash
# Build spectio-student:2.1.346. The base image is local; the claude installer and apt are the only downloads.
# PyYAML (pure Python part) comes from the local uv cache, so nothing is fetched from PyPI.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ctx=$(mktemp -d)
yaml=$(find "$HOME/.cache/uv/archive-v0" -maxdepth 2 -type d -name 'pyyaml-6.0.4.dist-info' | head -1)
mkdir -p "$ctx/yaml"; rsync -a --exclude '*.so' "$(dirname "$yaml")/yaml/" "$ctx/yaml/"
cp "$HERE/Dockerfile" "$HERE/uv-shim.sh" "$ctx/"
docker build -t spectio-student:2.1.346 "$ctx"
rm -rf "$ctx"
