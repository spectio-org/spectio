#!/bin/sh
# Stand-in for /opt/homebrew/bin/uv inside the sandbox: skills call `uv run --offline --no-project --with pyyaml CMD...`.
# PyYAML is baked into the image, so drop uv's own options and run CMD. Anything else is refused.
[ "$1" = run ] || { echo "uv shim: only 'uv run' is available in the sandbox" >&2; exit 2; }
shift
while [ $# -gt 0 ]; do
  case "$1" in
    --offline|--no-project|--isolated) shift ;;
    --with) [ "$2" = pyyaml ] || { echo "uv shim: only --with pyyaml is available in the sandbox" >&2; exit 2; }; shift 2 ;;
    *) break ;;
  esac
done
exec "$@"
