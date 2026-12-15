#!/usr/bin/env bash
# Lot 1 setup, run inside a fresh empty git workspace: copy one run's logs to logs/ and commit them. $1 = run id.
set -euo pipefail
SRC=$(cd "$(dirname "$0")/../runs/triage-logs/$1" && pwd)
mkdir -p logs && cp -R "$SRC/." logs/ && find logs -type f -exec chmod a-w {} +
git add -A && git -c user.name=skill-distill -c user.email=skill-distill@localhost commit -qm "logs of $1"
