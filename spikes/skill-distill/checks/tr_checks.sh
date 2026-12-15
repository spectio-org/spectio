#!/usr/bin/env bash
# Lot 1 checks: $WORKSPACE, $OUT, $CHECKS_DIR, $INSTANCE.
exec python3 -I "$CHECKS_DIR/tr_check.py"
