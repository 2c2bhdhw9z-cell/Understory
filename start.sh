#!/bin/sh
# Starts Understory in the foreground on http://127.0.0.1:${PORT:-8080}/
# There is nothing to install: the server uses only Node's standard library and
# the browser libraries are vendored in public/vendor.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Understory needs Node.js 18 or newer (https://nodejs.org)." >&2
  exit 1
fi
PORT="${PORT:-8080}" exec node server/index.js
