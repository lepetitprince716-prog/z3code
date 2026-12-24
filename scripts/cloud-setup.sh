#!/usr/bin/env bash
# Prepares a fresh Linux cloud machine for z3code: the pinned Node.js, then the locked
# workspace dependencies. An agent runs it first in a cloud session, and an environment's
# setup script can call it to have the result cached. Running it again takes a few seconds.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
caller_path=$PATH

version=$(node -p "require('./package.json').engines.node")
if [ "$(node -v)" != "v$version" ]; then
  export NVM_DIR="${NVM_DIR:-/opt/nvm}"
  # nvm checks the download against nodejs.org's SHASUMS256.txt.
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh" --no-use
  nvm install "$version" >/dev/null
  mkdir -p "$HOME/.local/bin"
  for tool in node npm npx; do
    ln -sf "$NVM_DIR/versions/node/v$version/bin/$tool" "$HOME/.local/bin/$tool"
  done
  export PATH="$HOME/.local/bin:$PATH"
  hash -r
fi

pnpm install --frozen-lockfile

echo "Ready: node $(node -v), pnpm $(pnpm --version). Run tools with: pnpm exec vp ..."
found=$(PATH=$caller_path node -v)
[ "$found" = "v$version" ] ||
  echo "Your shell still finds node $found; put $HOME/.local/bin first on PATH." >&2
