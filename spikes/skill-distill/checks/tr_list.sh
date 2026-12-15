#!/usr/bin/env bash
# Lot 1, login1 session 1 (read-only): list the runs launched since $SINCE (default 2026-12-15 07:00) whose head ended non-zero.
# usage: ssh login1.cluster.embl.de 'bash -s' < tr_list.sh      Reads only: ls, stat, grep, tail, cat of files in the run directories.
R=/scratch/tweber/spectio-t1/runs; SINCE=${SINCE:-2026-12-15T07:00}
for d in $R/run_*; do
  id=${d##*/}; j=$d/launch/.spectio/head.exit; r=$d/.spectio/run.json
  [ -f "$j" ] && [ -f "$r" ] || continue
  c=$(grep -ao '"created_at":"[^"]*"' "$r" | head -1 | cut -d'"' -f4); [[ "$c" > "$SINCE" ]] || continue
  code=$(cut -d' ' -f1 "$j"); [ "$code" = 0 ] && { echo "OK   $id"; continue; }
  n=$(grep -ao '"name":"[^"]*"' "$r" | head -1 | cut -d'"' -f4); e=$(grep -ao '"engine":"[^"]*"' "$r" | head -1 | cut -d'"' -f4)
  t=$(grep -ao '"targets":[^]]*]\?' "$r" | head -1 | cut -c1-70)
  nf=0; [ -d $d/work ] && nf=$(find $d/work -name .exitcode ! -size 0 2>/dev/null | while read x; do [ "$(cat $x)" != 0 ] && echo 1; done | wc -l)
  echo "FAIL $id | $c | $n | $e | exit $code | failed_tasks $nf | $t"
  grep -aE 'Error|ERROR|FATAL|Caused by|exit status|spectio:|Exception|illegal|refused|not found|denied' $d/launch/.spectio/head.out 2>/dev/null | grep -av Retrying | head -3 | cut -c1-230 | sed 's/^/     /'
  [ -f $d/launch/.spectio/head.err ] && tail -2 $d/launch/.spectio/head.err | cut -c1-200 | sed 's/^/     ERR /'
done
