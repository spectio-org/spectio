#!/bin/bash
# Second pass: starts when at most 3 rows of pass 1 can still be live (28 rows), with 2 workers (5 runs at most).
B=/scratch/tweber/spectio-t1
cd $B/r17 || exit 1
while [ "$(wc -l < results.jsonl)" -lt 25 ]; do sleep 60; done
exec $B/venv/bin/python3 drive_plan.py --socket /tmp/spectio-25221/spectio.sock --key-file /tmp/spectio-25221/server.key \
  --plan pass2.json --out results2.jsonl --workers 2 --stop-after-h 3 --timeout-h 3 --default-mem-mib 8192
