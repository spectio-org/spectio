#!/usr/bin/env bash
# The web screens of this checkout with hot reload, against the Spectio running in minikube: no image build for a
# UI change (Thomas, 2026-12-08). `vite dev` serves the screens on 127.0.0.1:5173 and proxies /api, /auth and
# /health to the port-forward (web/vite.config.ts); a change to web/src shows in the browser at once.
#
#   bash dev/minikube/web.sh     needs `up.sh` done once; starts the port-forward when 8080 is free
#
# The server code stays the one of the image: a server change still needs `up.sh`. Sign in with the link this
# prints (on 5173: the session cookie takes the browser's port).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
profile=spectio
api=http://127.0.0.1:8080

die() { echo "web.sh: $*" >&2; exit 1; }
[ -x "$repo/web/node_modules/.bin/vite" ] || die "no web/node_modules: run up.sh once (or npm ci in web/)"
kubectl --context "$profile" -n spectio get deployment/spectio >/dev/null 2>&1 || die "no Spectio in minikube: run up.sh"

forward=
if ! curl -fsS -o /dev/null "$api/health/live" 2>/dev/null; then
  kubectl --context "$profile" -n spectio port-forward svc/spectio 8080:8080 >/dev/null 2>&1 &
  forward=$!
  for _ in $(seq 30); do curl -fsS -o /dev/null "$api/health/live" 2>/dev/null && break; sleep 1; done
fi
trap '[ -z "$forward" ] || kill "$forward" 2>/dev/null' EXIT

link=$(kubectl --context "$profile" -n spectio exec deploy/spectio -c spectio -- spectio login --print-link | tail -1)
echo "web.sh: sign in: ${link/:8080\//:5173/}"
cd "$repo/web"
SPECTIO_API=$api NODE_OPTIONS=--no-experimental-webstorage ./node_modules/.bin/vite --configLoader runner
