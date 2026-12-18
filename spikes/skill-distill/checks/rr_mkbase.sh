#!/usr/bin/env bash
# Lot 5 base: one commit made from `git archive <commit>` of the main repository, minus the step's record, plus review-input.md.
# usage: rr_mkbase.sh <instance> <commit> <step> [main-repo]   -> runs/base-rr-<instance>
set -euo pipefail
SD=$(cd "$(dirname "$0")/.." && pwd); I=$1 C=$2 STEP=$3 REPO=${4:-/Users/tweber/Gits/workspaces/spectio-workspace/spectio}
B=$SD/runs/base-rr-$I; rm -rf "$B"; mkdir -p "$B"
git -C "$REPO" archive "$C" | tar -x -C "$B"
rm -f "$B/docs/reviews/code/$STEP.md"; cp "$SD/checks/rr-input/$I.md" "$B/review-input.md"
git -C "$B" init -q; git -C "$B" add -A
git -C "$B" -c user.name=skill-distill -c user.email=skill-distill@localhost commit -qm "start: $C without $STEP.md"
echo "$I $(git -C "$B" rev-parse --short HEAD) $(du -sh "$B" | cut -f1)"
