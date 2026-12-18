#!/bin/bash
# usage: t11run.sh <mode strict|v1> ; runs the three pipelines in parallel
MODE=$1
R=/scratch/tweber/t11-v1-cause
E=/scratch/tweber/spectio-checks/engines
export PATH=$PATH:$E/bin JAVA_HOME=$E/lib/jvm NXF_HOME=$R/nxf
export NXF_ASSETS=$R/assets NXF_OFFLINE=false
[ "$MODE" = v1 ] && export NXF_SYNTAX_PARSER=v1
mkdir -p $R
for p in bacass:2.7.0 funcscan:4.0.0 hic:3.0.0; do
  n=${p%%:*}; v=${p##*:}; d=$R/$MODE/$n; mkdir -p $d
  ( cd $d && timeout 300 /scratch/tweber/spectio-checks/nextflow-26.10.4-dist -log $d/nf.log run nf-core/$n -r $v -profile test -stub-run --outdir $d/out -w $d/work > $d/stdout.txt 2>&1; echo "exit=$?" > $d/exit.txt ) &
done
wait
