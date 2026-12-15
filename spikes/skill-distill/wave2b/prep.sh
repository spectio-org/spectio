#!/usr/bin/env bash
# prep.sh: the frozen set of the overfitting test, session B (T16, 2026-12-15). For each lot 2 and lot 3 instance:
#   runs/base-<i>      one commit, `git archive` of the reference commit's parent (so `git show` reveals nothing)
#   runs/ref-<i>-opus  that base + the reference commit's non-doc diff, uncommitted (what a perfect student leaves)
#   checks/<i>.env and the hidden tests, the reference commit's test files (checks/{c,w}-hidden/<i>/...)
# Lot 4 bases are shallow clones at the pin (see the note). Usage: prep.sh <spectio repo> <skill-distill dir>
set -euo pipefail
REPO=$1; SD=$2; R=$SD/runs; K=$SD/checks
# instance;lot;reference;max_added;allowed-regex;hidden-tests  (`;` separates: the regex holds `|`)
while IFS=';' read -r I LOT REF MAX ALLOWED HIDDEN; do
  P=$(git -C "$REPO" rev-parse --short "$REF^"); rm -rf "$R/base-$I" "$R/ref-$I-opus"; mkdir -p "$R/base-$I"
  git -C "$REPO" archive "$P" | tar -x -C "$R/base-$I"
  git -C "$R/base-$I" init -q; git -C "$R/base-$I" add -A -f >/dev/null
  git -C "$R/base-$I" -c user.name=distill -c user.email=d@l commit -q -m "distill start"
  B=$(git -C "$R/base-$I" rev-parse --short HEAD)
  git clone -q "$R/base-$I" "$R/ref-$I-opus"
  paths=(packages web/src); git -C "$REPO" diff "$REF^" "$REF" -- "${paths[@]}" | git -C "$R/ref-$I-opus" apply
  { echo "# Lot $LOT instance $I: reference $REF (start = its parent $P, base commit $B)."
    [ "$LOT" = 2 ] && echo "IMG=SET_AT_BUILD"
    echo "HIDDEN=\"$HIDDEN\""; echo "ALLOWED='$ALLOWED'"; echo "MAX_ADDED=$MAX"; } > "$K/$I.env"
  hd=c-hidden; [ "$LOT" = 2 ] && hd=w-hidden
  for h in $HIDDEN; do mkdir -p "$K/$hd/$I/$(dirname "$h")"; git -C "$REPO" show "$REF:$h" > "$K/$hd/$I/$h"; done
  [ "$LOT" = 2 ] && (cd "$R/ref-$I-opus" && ln -s /opt/web/node_modules web/node_modules && echo web/node_modules >> .git/info/exclude)
  echo "$I base $B ref $REF parent $P"
done <<'LIST'
l3c;3;2e81f7e5;50;^(packages/spectio/src/spectio/runner/headscript\.py|packages/spectio/tests/test_[a-z_]+\.py|docs/specs/api-and-data-model\.md)$;packages/spectio/tests/test_headscript.py
l3d;3;8d00b50e;98;^(packages/spectio/src/spectio/runner/headscript\.py|packages/spectio/tests/test_[a-z_]+\.py|docs/specs/api-and-data-model\.md)$;packages/spectio/tests/test_headscript.py
l3e;3;eaf3bed5;50;^(packages/spectio-server/src/spectio_server/mounts\.py|packages/spectio-server/tests/(api/)?test_[a-z_]+\.py|docs/specs/api-and-data-model\.md)$;packages/spectio-server/tests/test_mounts.py
l2c;2;310f4114;50;^web/src/[A-Za-z/]+(\.test)?\.tsx?$;web/src/catalog/CatalogPage.test.tsx web/src/launch/LaunchCatalog.test.tsx
l2d;2;4d7fcfa5;110;^web/src/[A-Za-z/]+(\.test)?\.tsx?$;web/src/shell/shell.test.tsx
l2e;2;9f11c6d9;138;^web/src/[A-Za-z/]+(\.test)?\.tsx?$;web/src/environments/EnvironmentsPage.test.tsx web/src/launch/LaunchPage.test.tsx
LIST
