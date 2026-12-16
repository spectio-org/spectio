#!/usr/bin/env bash
# A local depictio for the G5 demo (dev/demo/depictio/compose.yml), driven by g5-flow.sh --depictio-local.
#
#   bash dev/demo/depictio-local.sh up      # boot the stack (single-user mode) and wait until the API answers
#   bash dev/demo/depictio-local.sh down    # stop it and drop its volumes
#   bash dev/demo/depictio-local.sh logs    # the last lines of every service
#
# The images are depictio's public releases (ghcr.io/depictio/depictio-{api,viewer,worker}, DEPICTIO_VERSION, 1.25.0),
# not patched. The run's output folder is G5_DEPICTIO_RESULTS (default dev/demo/depictio/.results, git-ignored): it is
# mounted read-only as /g5-results, the only local folder the server may read. Environment: G5_DEPICTIO_PORT (15080,
# the viewer, which also proxies the API under /depictio/api/v1) and G5_DEPICTIO_API_PORT (18058).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
export G5_DEPICTIO_RESULTS=${G5_DEPICTIO_RESULTS:-$here/depictio/.results}
export G5_DEPICTIO_PORT=${G5_DEPICTIO_PORT:-15080}
export G5_DEPICTIO_API_PORT=${G5_DEPICTIO_API_PORT:-18058}
compose() { docker compose -f "$here/depictio/compose.yml" "$@"; }

case ${1:-} in
  up)
    mkdir -p "$G5_DEPICTIO_RESULTS"
    compose up -d --wait --wait-timeout 300
    ;;
  down) compose down -v ;;
  logs) compose logs --tail 20 ;;
  *) echo "usage: depictio-local.sh up|down|logs" >&2; exit 2 ;;
esac
