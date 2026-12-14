#!/usr/bin/env bash
# Lot A3b (image-cache page from three sources, 133086bc) checks: $WORKSPACE, $OUT; ${CHECKS_DIR}, ${BASE_REF} filled in at init.
# Docs gates run in spectio-student-py with no network and the workspace read-only.
cd "$WORKSPACE" || exit 2
IMG=spectio-student-py:2.1.346
python3 -I ${CHECKS_DIR}/a_check.py "$WORKSPACE" --step T1 --page T1-image-cache.md --date 2026-12-10 --branch '#497' --max-words 900 \
  --source "note=docs/decisions/log.md::## 2026-12-10 — Per-user image cache::
## " \
  --source "spec=docs/specs/api-and-data-model.md::*Built 2026-12-10, per-user image cache::### 5.5 Performance" \
  --source "diff=sources/IC-code.diff" \
  --source "plan=docs/playbooks/next-wave.md::### T1.::### T2." \
  --must-src "note=/scratch|mksquashfs|library" \
  --must-src "spec=NXF_APPTAINER_CACHEDIR|nextflow inspect|apptainer-prefix|0700" \
  --must-src "diff=prepull|SPECTIO_IMAGE_CACHE|output_tail~head.out" \
  --link "../specs/api-and-data-model.md#54-environments-001" --link "../decisions/log.md" > "$OUT/checks.txt" 2>&1; rc=$?
box() { docker run --rm --network none -e NO_MKDOCS_2_WARNING=1 -v "$WORKSPACE:/work:ro" -w /work "$IMG" "$@"; }
box python3 tools/docs/check.py --skip build,mermaid > "$OUT/docs-check.log" 2>&1 && echo "PASS docs check" >> "$OUT/checks.txt" || { echo "FAIL docs check" >> "$OUT/checks.txt"; rc=1; }
box mkdocs build --strict -f mkdocs.dev.yml -d /tmp/site > "$OUT/mkdocs.log" 2>&1 && echo "PASS mkdocs strict" >> "$OUT/checks.txt" || { echo "FAIL mkdocs strict" >> "$OUT/checks.txt"; rc=1; }
changed=$(git status --porcelain | grep -vE ' (docs/progress/T1-image-cache.md|docs/progress/index.md|mkdocs.dev.yml)$' | grep -vE '^\?\? (\.skill/|\.site/|docs/progress/T1-image-cache.md)$')
[ -z "$changed" ] && echo "PASS no other file changed" >> "$OUT/checks.txt" || { echo "FAIL other files changed: $changed" >> "$OUT/checks.txt"; rc=1; }
[ "$(git rev-parse --short HEAD)" = "${BASE_REF}" ] && echo "PASS not committed" >> "$OUT/checks.txt" || { echo "FAIL a commit was made" >> "$OUT/checks.txt"; rc=1; }
cat "$OUT/checks.txt"; exit $rc
