#!/usr/bin/env bash
# mkchecks.sh <instance> <base_ref> <out.sh>: c_checks.sh with CHECKS_DIR, INSTANCE and BASE_REF filled in (what distill init's sed does for the older lots)
SD=$(cd "$(dirname "$0")/.." && pwd)
sed -e "s#\${CHECKS_DIR}#$SD/checks#g" -e "s#\${INSTANCE}#$1#g" -e "s#\${BASE_REF}#$2#g" $SD/checks/c_checks.sh > "$3"
