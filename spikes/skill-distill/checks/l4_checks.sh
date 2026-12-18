#!/usr/bin/env bash
# Lot 4 checks: $WORKSPACE, $OUT; ${PIPELINE}, ${PIN}, ${BASE_REF} filled in at init (like bsmk_checks.sh).
cd "$WORKSPACE" || exit 2
/opt/homebrew/bin/uv run --offline --no-project python3 -I ${CHECKS_DIR}/l4_check.py "$WORKSPACE" "${PIPELINE}" "${PIN}" | tee "$OUT/checks.txt"; rc=${PIPESTATUS[0]}
changed=$(git status --porcelain | grep -v ' compat_row.json$' | grep -v '^?? .skill/' | grep -v '^?? .fixture/')
if [ -n "$changed" ]; then echo "FAIL other files changed: $changed" | tee -a "$OUT/checks.txt"; rc=1; else echo "PASS no other file changed" | tee -a "$OUT/checks.txt"; fi
[ "$(git rev-parse --short HEAD)" = "${BASE_REF}" ] && echo "PASS not committed" | tee -a "$OUT/checks.txt" || { echo "FAIL a commit was made" | tee -a "$OUT/checks.txt"; rc=1; }
exit $rc
