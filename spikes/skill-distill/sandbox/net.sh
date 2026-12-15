#!/usr/bin/env bash
# up | down: the internal network and the egress proxy container. Logs: docker logs student-egress
# EGRESS_DNS=<ip>: a DNS server for the proxy only, when the colima VM resolver misses an internal name.
# Shared by every session that runs students: `up` never replaces a running proxy, and `down` does nothing while
# any container other than the proxy is on the network (another session's trials). STUDENT_NET / STUDENT_EGRESS
# rename both, for a test that must not touch the real box.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
NET=${STUDENT_NET:-student-net}; EG=${STUDENT_EGRESS:-student-egress}
running() { docker ps --filter "name=^${EG}$" --format '{{.Names}}' | grep -qx "$EG"; }
users() { docker ps --filter "network=$NET" --format '{{.Names}}' | grep -vx "$EG" || true; }
case "${1:-up}" in
  up)
    docker network inspect "$NET" >/dev/null 2>&1 || docker network create --internal "$NET" >/dev/null
    if running; then echo "$NET already up (proxy running, left as is)"; exit 0; fi
    docker rm -f "$EG" >/dev/null 2>&1 || true   # a stopped leftover only
    docker run -d --name "$EG" --network bridge ${EGRESS_DNS:+--dns "$EGRESS_DNS"} --read-only --cap-drop ALL \
      -v "$HERE/egress.py:/egress.py:ro" ghcr.io/astral-sh/uv:python3.13-bookworm-slim python3 -u /egress.py 3128 >/dev/null
    docker network connect --alias egress "$NET" "$EG"
    echo "$NET up, egress proxy at egress:3128" ;;
  down)
    u=$(users)
    if [ -n "$u" ]; then echo "$NET left up: $(echo "$u" | wc -l | tr -d ' ') container(s) still on it ($(echo $u))"; exit 0; fi
    docker logs "$EG" > "$HERE/../runs/egress-$(date +%Y%m%d-%H%M%S).log" 2>&1 || true
    docker rm -f "$EG" >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
    echo "$NET down" ;;
esac
