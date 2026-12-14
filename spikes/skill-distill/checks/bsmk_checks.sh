#!/usr/bin/env bash
# Lot B-smk checks: $WORKSPACE, $OUT, $BASE_REF (short hash the workspace must still be at)
cd "$WORKSPACE" || exit 2
/opt/homebrew/bin/uv run --offline --no-project --with pyyaml python3 -I ${CHECKS_DIR}/bsmk_check.py "$WORKSPACE" | tee "$OUT/checks.txt"; rc=${PIPESTATUS[0]}
changed=$(git status --porcelain | grep -v ' capabilities.json$' | grep -v '^?? .skill/' )
if [ -n "$changed" ]; then echo "FAIL other files changed: $changed" | tee -a "$OUT/checks.txt"; rc=1; else echo "PASS no other file changed" | tee -a "$OUT/checks.txt"; fi
[ "$(git rev-parse --short HEAD)" = "${BASE_REF}" ] && echo "PASS not committed" | tee -a "$OUT/checks.txt" || { echo "FAIL a commit was made" | tee -a "$OUT/checks.txt"; rc=1; }
exit $rc
