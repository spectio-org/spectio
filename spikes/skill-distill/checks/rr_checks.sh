#!/usr/bin/env bash
# Lot 5 checks: $WORKSPACE, $OUT, $CHECKS_DIR, $INSTANCE.
exec python3 -I "$CHECKS_DIR/rr_check.py"
