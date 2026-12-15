#!/usr/bin/env bash
# Lot B checks: $WORKSPACE, $OUT
cd "$WORKSPACE" || exit 2
python3 -I ${CHECKS_DIR}/b_check.py "$WORKSPACE" | tee "$OUT/checks.txt"; rc=${PIPESTATUS[0]}
changed=$(git status --porcelain | grep -v ' capabilities.json$' | grep -v '^?? .skill/' )
if [ -n "$changed" ]; then echo "FAIL other files changed: $changed" | tee -a "$OUT/checks.txt"; rc=1; else echo "PASS no other file changed"; fi
[ "$(git rev-parse --short HEAD)" = "b971ba1" ] && echo "PASS not committed" || { echo "FAIL a commit was made" | tee -a "$OUT/checks.txt"; rc=1; }
exit $rc
