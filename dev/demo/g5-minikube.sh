#!/usr/bin/env bash
# The G5 demo flow against the real Spectio in minikube, LabID and depictio stubbed:
#
#   bash dev/demo/g5-minikube.sh
#
# 1. dev/minikube/up.sh (profile `spectio`), then the synthetic pipeline is copied into the pod's /tmp/g5.
# 2. kubectl port-forward on PF_PORT, and a session for the pod's local user from a single-use link
#    (`spectio login --print-link --json`, never printed) exchanged at POST /api/v1/auth/magic-links:exchange.
# 3. With that session, POST /api/v1/tokens mints two personal access tokens for one day: runs:read + runs:launch
#    (the flow's token) and runs:read only (the token-scope step must get 403 with it).
# 4. dev/demo/g5-flow.sh against http://127.0.0.1:PF_PORT: launch, poll and the run detail hit the real API.
# 5. On exit the tokens are revoked (DELETE /api/v1/tokens/{id}) and minikube is stopped (`minikube stop`, the
#    profile and its image cache are kept; G5_MINIKUBE_KEEP=1 leaves it running).
# Environment: MINIKUBE_PROFILE (spectio), PF_PORT (18081), G5_POLL_MAX (120 polls of 5 s), and what up.sh reads.
# The output ends with g5-flow.sh's `RESULT g5-flow pass|fail`; exit 0 on pass.
set -uo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
ctx=${MINIKUBE_PROFILE:-spectio}
port=${PF_PORT:-18081}
origin=http://127.0.0.1:$port
tmp=$(mktemp -d)
k() { kubectl --context "$ctx" -n spectio "$@"; }
cleanup() {
  local id
  for id in ${token_ids:-}; do
    curl -s -o /dev/null -X DELETE "$origin/api/v1/tokens/$id" -b "$tmp/jar" -H "Origin: $origin" || true
  done
  [ -n "${pf:-}" ] && kill "$pf" 2>/dev/null && wait "$pf" 2>/dev/null
  [ "${G5_MINIKUBE_KEEP:-0}" = 1 ] || minikube -p "$ctx" stop >/dev/null 2>&1
  rm -rf "$tmp"
}
trap cleanup EXIT
die() { echo "g5-minikube.sh: $*" >&2; echo "RESULT g5-flow fail"; exit 1; }

bash "$repo/dev/minikube/up.sh" >"$tmp/up.log" 2>&1 || die "up.sh failed: $(tail -n 5 "$tmp/up.log" | tr '\n' ' ')"
echo "ok   Spectio up in minikube (profile $ctx)"
COPYFILE_DISABLE=1 tar --no-xattrs -C "$repo" -cf - tests/pipelines/synthetic |
  k exec -i deploy/spectio -c spectio -- sh -c 'rm -rf /tmp/g5 && mkdir -p /tmp/g5 && tar -C /tmp/g5 -xf -' ||
  die "could not copy the synthetic pipeline into the pod"

k port-forward svc/spectio "$port:8080" >/dev/null 2>&1 & pf=$!
for _ in $(seq 20); do curl -s -o /dev/null "$origin/health/live" && break; sleep 1; done

# A session from a single-use link: the ticket is read from the sentinel line, never printed.
ticket=$(k exec deploy/spectio -c spectio -- spectio login --print-link --json 2>/dev/null | python3 -c '
import json, re, sys
for line in sys.stdin:
    m = re.fullmatch(r"spectio-ticket-v1 (\{.*\})", line.strip())
    if m: print(json.loads(m[1])["ticket"]); break')
[ -n "$ticket" ] || die "spectio login --print-link --json printed no ticket"
code=$(curl -s -o /dev/null -w '%{http_code}' -c "$tmp/jar" -X POST "$origin/api/v1/auth/magic-links:exchange" \
  -H "Origin: $origin" -H 'Content-Type: application/json' --data "{\"ticket\":\"$ticket\"}")
[ "$code" = 204 ] || die "the link exchange answered HTTP $code"

# mint NAME SCOPE...: a one-day personal access token; prints "id secret"
mint() {
  local name=$1; shift
  curl -s -b "$tmp/jar" -X POST "$origin/api/v1/tokens" -H "Origin: $origin" -H 'Content-Type: application/json' \
    --data "$(python3 -c 'import json,sys; print(json.dumps({"name": sys.argv[1], "scopes": sys.argv[2:], "expires_in_days": 1}))' "$name" "$@")" |
    python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["id"], d["token"])' 2>/dev/null
}
read -r launch_id launch_token <<<"$(mint g5-demo runs:read runs:launch)"
[ -n "${launch_token:-}" ] || die "POST /api/v1/tokens minted no runs:launch token"
token_ids=$launch_id
read -r read_id read_token <<<"$(mint g5-demo-read runs:read)"
[ -n "${read_token:-}" ] || die "POST /api/v1/tokens minted no runs:read token"
token_ids="$launch_id $read_id"
echo "ok   personal access tokens minted for the pod's local user (runs:read+runs:launch, runs:read)"

SPECTIO_URL=$origin SPECTIO_TOKEN=$launch_token SPECTIO_READ_TOKEN=$read_token \
  G5_WORKFLOW=/tmp/g5/tests/pipelines/synthetic/nextflow G5_ENGINE=nextflow G5_PROFILES="test local" \
  G5_POLL_MAX=${G5_POLL_MAX:-120} bash "$repo/dev/demo/g5-flow.sh" "$@"
