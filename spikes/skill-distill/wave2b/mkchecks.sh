#!/usr/bin/env bash
# mkchecks.sh <instance l2?|l3?> <out.sh>: the lot's check script with CHECKS_DIR, INSTANCE and BASE_REF filled in
SD=$(cd "$(dirname "$0")/.." && pwd); I=$1; B=$(git -C $SD/runs/base-$I rev-parse --short HEAD)
case $I in l2*) S=w_checks.sh;; l3*) S=c_checks.sh;; esac
sed -e "s#\${CHECKS_DIR}#$SD/checks#g" -e "s#\${INSTANCE}#$I#g" -e "s#\${BASE_REF}#$B#g" $SD/checks/$S > "$2"
