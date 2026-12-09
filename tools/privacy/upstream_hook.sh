#!/bin/sh
# Runs the upstream project's own hook of the same name (.vite-hooks/<hook>, normally installed
# by 'vp config'), after the privacy guard has passed. core.hooksPath points at .githooks, so
# this is the only way those hooks run. They format and lint; they are not part of the guard,
# so a clone without the Vite+ toolchain skips them with a notice.
set -eu
hook=$1
shift
script=".vite-hooks/$hook"
[ -f "$script" ] || exit 0
PATH="$(pwd)/node_modules/.bin:$PATH"
export PATH
if ! command -v vp >/dev/null 2>&1; then
  echo "upstream hook $script skipped: vp is not installed (run 'vp i')" >&2
  exit 0
fi
exec sh -e "$script" "$@"
