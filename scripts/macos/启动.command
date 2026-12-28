#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.local/node/current/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo '需要安装 Node.js 22.13 或更新版本。'
  exit 1
fi
exec node launcher.mjs
