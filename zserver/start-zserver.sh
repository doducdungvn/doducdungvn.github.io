#!/usr/bin/env sh
# Z-Server Pro Engine — Launcher for macOS / Linux / Android Termux
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[LOI] Khong tim thay Node.js."
  echo "Tren Android Termux: pkg install nodejs"
  exit 1
fi

export ZSERVER_PORT="${ZSERVER_PORT:-9090}"
echo "Khoi dong Z-Server Pro Engine tai cong $ZSERVER_PORT..."
exec node "$DIR/zserver-agent.js"
