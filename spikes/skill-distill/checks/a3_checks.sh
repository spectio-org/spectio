#!/usr/bin/env bash
# Lot A3 (T5 page from three sources) checks: $WORKSPACE, $OUT; ${CHECKS_DIR}, ${BASE_REF} filled in at init.
# Docs gates run in spectio-student-py with no network and the workspace read-only.
cd "$WORKSPACE" || exit 2
IMG=spectio-student-py:2.1.346
python3 -I ${CHECKS_DIR}/a_check.py "$WORKSPACE" --step T5 --page T5-deploy.md --date 2026-12-10 --branch feat/t5-deploy --max-words 900 \
  --source "note=docs/decisions/log.md::## 2026-12-10 — T5::
## " \
  --source "spec=docs/specs/api-and-data-model.md::**Git fetch guard, central mode**::### 5.1 Run actions" \
  --source "diff=sources/T5-code.diff" \
  --source "plan=docs/playbooks/next-wave.md::### T5.::### T6." \
  --must-src "note=SPECTIO_GIT_ALLOW|ReadWriteOnce~CronJob|bootstrap" \
  --must-src "spec=curloptResolve|redirect|submodule|proxy~proxies" \
  --must-src "diff=git_guard.py|SPECTIO_BACKUP_KEEP_DAILY|dev-internal" \
  --link "../specs/api-and-data-model.md#imports-are-untrusted-input" --link "../decisions/log.md" > "$OUT/checks.txt" 2>&1; rc=$?
box() { docker run --rm --network none -e NO_MKDOCS_2_WARNING=1 -v "$WORKSPACE:/work:ro" -w /work "$IMG" "$@"; }
box python3 tools/docs/check.py --skip build,mermaid > "$OUT/docs-check.log" 2>&1 && echo "PASS docs check" >> "$OUT/checks.txt" || { echo "FAIL docs check" >> "$OUT/checks.txt"; rc=1; }
box mkdocs build --strict -f mkdocs.dev.yml -d /tmp/site > "$OUT/mkdocs.log" 2>&1 && echo "PASS mkdocs strict" >> "$OUT/checks.txt" || { echo "FAIL mkdocs strict" >> "$OUT/checks.txt"; rc=1; }
changed=$(git status --porcelain | grep -vE ' (docs/progress/T5-deploy.md|docs/progress/index.md|mkdocs.dev.yml)$' | grep -vE '^\?\? (\.skill/|\.site/|docs/progress/T5-deploy.md)$')
[ -z "$changed" ] && echo "PASS no other file changed" >> "$OUT/checks.txt" || { echo "FAIL other files changed: $changed" >> "$OUT/checks.txt"; rc=1; }
[ "$(git rev-parse --short HEAD)" = "${BASE_REF}" ] && echo "PASS not committed" >> "$OUT/checks.txt" || { echo "FAIL a commit was made" >> "$OUT/checks.txt"; rc=1; }
cat "$OUT/checks.txt"; exit $rc
