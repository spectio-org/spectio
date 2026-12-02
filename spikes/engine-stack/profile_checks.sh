#!/usr/bin/env bash
# Snakemake 9.27.2 profile checks (dry runs, no cluster). Run from spikes/engine-stack.
S=./smk.sh
cd wfp || exit 1
S=../smk.sh
f() { grep -E "^Using|^CONFIG|mem_mb=|unrecognized|Error" ; }
echo "## (0) no --profile: profiles/default is picked up implicitly"
$S -n --cores 1 2>&1 | f
echo "## (i) --profile P alone"
$S -n --cores 1 --profile ../userprof 2>&1 | f
echo "## (ii) --workflow-profile none --profile P"
$S -n --cores 1 --workflow-profile none --profile ../userprof 2>&1 | f
echo "## (iii) --workflow-profile none --profile <abs>/profiles/default --profile P"
$S -n --cores 1 --workflow-profile none --profile "$PWD/profiles/default" --profile ../userprof 2>&1 | f
echo "## (iii-b) same, order reversed (default last)"
$S -n --cores 1 --workflow-profile none --profile ../userprof --profile "$PWD/profiles/default" 2>&1 | f
echo "## (iii-c) (iii) from another cwd, configfile: extra.yaml inside the re-injected profile"
cd ..
./smk.sh -n --cores 1 -s wfp/Snakefile --directory wfp --workflow-profile none --profile "$PWD/wfp/profiles/default" --profile "$PWD/userprof" 2>&1 | f
cd wfp
echo "## (iv) --workflow-profile nonexistent"
$S -n --cores 1 --workflow-profile nonexistent --profile ../userprof 2>&1 | f
echo "## (v) unknown key in a profile (badprof: not-a-real-key: 5)"
$S -n --workflow-profile none --profile ../badprof >/dev/null 2>$TMPDIR/err.txt; echo "exit=$?"; tail -1 $TMPDIR/err.txt
echo "## (vi) set-resources for a rule that does not exist (setres)"
$S -n --jobs 1 --workflow-profile none --profile ../setres >/dev/null 2>&1; echo "exit=$?"
echo "## (vii) --executor slurm -n with the misspelt resource slurm_partion in the rule (no SLURM installed)"
$S -n --jobs 1 --workflow-profile none --executor slurm >/dev/null 2>&1; echo "exit=$?"
rm -rf .snakemake
