#!/usr/bin/env bash
SD=$(cd "$(dirname "$0")/.." && pwd); R=$SD/runs
for p in "l3a 43c9569" "l3b 843ffd4"; do set -- $p; mkdir -p $R/chk-$1; bash $R/mkchecks.sh $1 $2 $R/chk-$1/checks.sh
  echo "== $1"; ( time WORKSPACE=$R/ref-$1-opus OUT=$R/chk-$1 bash $R/chk-$1/checks.sh ) 2>&1 | grep -v '^$' | tail -12; done
