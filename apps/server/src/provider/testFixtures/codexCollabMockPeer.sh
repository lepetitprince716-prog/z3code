#!/usr/bin/env bash
if [ "$1" = "--version" ]; then
  printf '%s\n' 'codex-cli 0.174.0'
  exit 0
fi
# The fake app-server handles session requests in the Node process.
shift
exec node "$(dirname "$0")/codexCollabMockPeer.mjs" "$@"
