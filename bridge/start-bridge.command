#!/bin/bash
# ---- EDIT THESE THREE LINES to match your Navigator setup ----
export NAV_HOST=192.168.1.50
export NAV_PORT=8000
export LISTEN_PORT=9000
# --------------------------------------------------------------
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Download the LTS version from https://nodejs.org and run this again."
  read -p "Press Return to close"; exit 1
fi
node navigator-bridge.js
