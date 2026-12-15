#!/usr/bin/env bash
# refcheck.sh <instance>: the check on the reference workspace (must pass) and on the untouched start (must fail)
SD=$(cd "$(dirname "$0")/.." && pwd); I=$1; R=$SD/runs; mkdir -p $R/chk-$I; bash $SD/wave2b/mkchecks.sh $I $R/chk-$I/checks.sh
echo "== $I reference"; WORKSPACE=$R/ref-$I-opus OUT=$R/chk-$I bash $R/chk-$I/checks.sh 2>&1 | cut -c1-150 | tail -12
rm -rf $R/start-$I; git clone -q $R/base-$I $R/start-$I
case $I in l2*) ( cd $R/start-$I && ln -s /opt/web/node_modules web/node_modules && echo web/node_modules >> .git/info/exclude );; esac
mkdir -p $R/chk-$I-start; echo "== $I start"; WORKSPACE=$R/start-$I OUT=$R/chk-$I-start bash $R/chk-$I/checks.sh 2>&1 | cut -c1-150 | grep -c '^FAIL' 
