#!/usr/bin/env bash
# Lot 1, login1 session 2 (read-only): stream the logs of the given runs. Writes nothing on the cluster.
# usage: ssh login1.cluster.embl.de 'bash -s -- <run_id>...' < tr_copy.sh > stream.bin
# Output: text blocks "=SACCT <run_id>" + the sacct table of the job ids found in the logs, then the line "=====TAR=====" and a gzip tar of the files.
R=/scratch/tweber/spectio-t1/runs
FILES=""
add() { [ -f "$1" ] && FILES+="$1"$'\n'; }
cd $R || exit 1
for id in "$@"; do
  d=$id
  for f in .spectio/run.json .spectio/sacct.json launch/.spectio/head.sh launch/.spectio/head.out launch/.spectio/head.err launch/.spectio/head.exit \
           launch/.spectio/params.json launch/.spectio/spectio.config launch/.spectio/inspect.err launch/.spectio/config.flat launch/.spectio/rules.txt; do add $d/$f; done
  for f in $d/launch/.spectio/nextflow.log* $d/launch/.snakemake/log/*; do [ -f "$f" ] && [ "$(stat -c %s "$f")" -lt 3000000 ] && FILES+="$f"$'\n'; done
  [ -f $d/launch/.spectio/inspect.json ] && [ "$(stat -c %s $d/launch/.spectio/inspect.json)" -lt 200000 ] && FILES+="$d/launch/.spectio/inspect.json"$'\n'
  # failed Nextflow tasks
  if [ -d $d/work ]; then for e in $(find $d/work -name .exitcode 2>/dev/null); do [ "$(cat $e)" != 0 ] && { t=$(dirname $e); for f in .command.sh .command.err .command.log .command.out .exitcode; do add $t/$f; done; }; done; fi
  # Snakemake: the SLURM job logs and the rules' own log files named in the engine log
  FILES+=$(find $d/launch/.snakemake/slurm_logs -type f -size -300k 2>/dev/null)$'\n'
  for lg in $(grep -ahoE '^\s+log: [^ ,]+' $d/launch/.snakemake/log/*.log 2>/dev/null | awk '{print $2}' | sort -u); do
    for base in $d/launch $d/launch/.snakemake; do [ -f "$base/$lg" ] && [ "$(stat -c %s "$base/$lg")" -lt 300000 ] && FILES+="$base/$lg"$'\n'; done; done
done
for id in "$@"; do
  echo "=SACCT $id"
  ids=$(grep -ahoE 'Submitted batch job [0-9]+|jobId: [0-9]+|slurm_jobid[ =:]+[0-9]+|SLURM jobid [0-9]+|SLURM run ID [0-9]+|jobid[ :=]+[0-9]{4,}' $id/launch/.spectio/head.out $id/launch/.spectio/nextflow.log* $id/launch/.snakemake/log/*.log 2>/dev/null | grep -aoE '[0-9]{4,}' | sort -un | paste -sd, -)
  [ -n "$ids" ] && sacct -j "$ids" -X -P -o JobID,JobName,State,ExitCode,NodeList,ReqMem,Elapsed,Partition 2>&1 | head -60
done
echo "=====TAR====="
printf '%s' "$FILES" | grep -v '^$' | sort -u | tar -czf - -T - 2>/dev/null
