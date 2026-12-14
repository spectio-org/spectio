#!/usr/bin/env bash
# up | down: the internal network and the egress proxy container. Logs: docker logs student-egress
# EGRESS_DNS=<ip>: a DNS server for the proxy only, when the colima VM resolver misses an internal name.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
case "${1:-up}" in
  up)
    docker network inspect student-net >/dev/null 2>&1 || docker network create --internal student-net >/dev/null
    docker rm -f student-egress >/dev/null 2>&1 || true
    docker run -d --name student-egress --network bridge ${EGRESS_DNS:+--dns "$EGRESS_DNS"} --read-only --cap-drop ALL \
      -v "$HERE/egress.py:/egress.py:ro" ghcr.io/astral-sh/uv:python3.13-bookworm-slim python3 -u /egress.py 3128 >/dev/null
    docker network connect --alias egress student-net student-egress
    echo "student-net up, egress proxy at egress:3128" ;;
  down)
    docker logs student-egress > "$HERE/../runs/egress-$(date +%Y%m%d-%H%M).log" 2>&1 || true
    docker rm -f student-egress >/dev/null 2>&1 || true
    docker network rm student-net >/dev/null 2>&1 || true
    echo "student-net down" ;;
esac
