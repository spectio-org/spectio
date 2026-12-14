#!/usr/bin/env bash
# Lot A2 (T8 page) checks: $WORKSPACE, $OUT
cd "$WORKSPACE" || exit 2
python3 -I ${CHECKS_DIR}/a_check.py "$WORKSPACE" --step T8 --page T8-engine-stack.md --note spike-engine-stack-2026-12-02.md --date 2026-12-02 --branch spike/engine-stack --must "9.27.2|26.04.6|silent|lint|EESSI|workflow-profile|conda" > "$OUT/checks.txt" 2>&1; rc=$?
/opt/homebrew/bin/uv run --offline --no-project --with pyyaml python3 tools/docs/check.py --skip build,mermaid > "$OUT/docs-check.log" 2>&1 && echo "PASS docs check" >> "$OUT/checks.txt" || { echo "FAIL docs check" >> "$OUT/checks.txt"; rc=1; }
NO_MKDOCS_2_WARNING=1 /opt/homebrew/bin/uv run --offline --no-project --with mkdocs-material mkdocs build --strict -f mkdocs.dev.yml -d "$OUT/site" > "$OUT/mkdocs.log" 2>&1 && echo "PASS mkdocs strict" >> "$OUT/checks.txt" || { echo "FAIL mkdocs strict" >> "$OUT/checks.txt"; rc=1; }
rm -rf "$OUT/site"
changed=$(git status --porcelain | grep -vE ' (docs/progress/T8-engine-stack.md|docs/progress/index.md|mkdocs.dev.yml)$' | grep -vE '^\?\? (\.skill/|\.site/|docs/progress/)$')
[ -z "$changed" ] && echo "PASS no other file changed" >> "$OUT/checks.txt" || { echo "FAIL other files changed: $changed" >> "$OUT/checks.txt"; rc=1; }
[ "$(git rev-parse --short HEAD)" = "b3b06bb" ] && echo "PASS not committed" >> "$OUT/checks.txt" || { echo "FAIL a commit was made" >> "$OUT/checks.txt"; rc=1; }
cat "$OUT/checks.txt"; exit $rc
