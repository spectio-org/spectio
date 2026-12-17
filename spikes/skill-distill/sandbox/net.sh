#!/usr/bin/env bash
# up | down: the internal network and the egress proxy container. Logs: docker logs student-egress
# EGRESS_DNS=<ip>: a DNS server for the proxy only, when the colima VM resolver misses an internal name.
# Shared by every session that runs students: `up` never replaces a running proxy, and `down` does nothing while
# any container other than the proxy is on the network (another session's trials). STUDENT_NET / STUDENT_EGRESS
# rename both, for a test that must not touch the real box.
# Leases: `net.sh up <name>` records a lease for <name> (one per session, e.g. its worktree or lot), `net.sh down <name>`
# drops it, and the network comes down only when no lease is left (leases older than 12 h are stale and ignored).
# This covers the gap between two batches of another session, which the container check alone does not (2026-12-15).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
NET=${STUDENT_NET:-student-net}; EG=${STUDENT_EGRESS:-student-egress}
running() { docker ps --filter "name=^${EG}$" --format '{{.Names}}' | grep -qx "$EG"; }
LEASES=${STUDENT_LEASES:-$HOME/.cache/spectio-student-box/leases}; mkdir -p "$LEASES"; NAME=${2:-default}
live_leases() { find "$LEASES" -type f -mmin -720 ! -name "$NAME" -exec basename {} \; | sort; }
users() { docker ps --filter "network=$NET" --format '{{.Names}}' | grep -vx "$EG" || true; }
case "${1:-up}" in
  up)
    date -Iseconds > "$LEASES/$NAME"
    docker network inspect "$NET" >/dev/null 2>&1 || docker network create --internal "$NET" >/dev/null
    if running; then echo "$NET already up (proxy running, left as is)"; exit 0; fi
    docker rm -f "$EG" >/dev/null 2>&1 || true   # a stopped leftover only
    docker run -d --name "$EG" --network bridge ${EGRESS_DNS:+--dns "$EGRESS_DNS"} --read-only --cap-drop ALL \
      -v "$HERE/egress.py:/egress.py:ro" ghcr.io/astral-sh/uv:python3.13-bookworm-slim python3 -u /egress.py 3128 >/dev/null
    docker network connect --alias egress "$NET" "$EG"
    echo "$NET up, egress proxy at egress:3128" ;;
  down)
    rm -f "$LEASES/$NAME"
    l=$(live_leases)
    if [ -n "$l" ]; then echo "$NET left up: other leases ($(echo $l))"; exit 0; fi
    u=$(users)
    if [ -n "$u" ]; then echo "$NET left up: $(echo "$u" | wc -l | tr -d ' ') container(s) still on it ($(echo $u))"; exit 0; fi
    mkdir -p "$HERE/../runs"   # runs/ is gitignored, so a fresh worktree has none
    log="$HERE/../runs/egress-$(date +%Y%m%d-%H%M%S).log"
    docker logs "$EG" > "$log" 2>&1 || true
    echo "egress log: $log"
    docker rm -f "$EG" >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
    echo "$NET down" ;;
esac
