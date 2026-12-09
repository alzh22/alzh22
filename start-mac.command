#!/bin/bash
# Double-click to start (first time: right-click → Open).
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Opening the download page..."
  echo "Install the LTS version, then double-click this file again."
  open https://nodejs.org
  read -r -p "Press Enter to close"
  exit 1
fi
export SCANNER_LAUNCHER=1
(sleep 2; open http://127.0.0.1:3000) &
while true; do
  node server.js
  code=$?
  [ "$code" -eq 75 ] || break   # 75 = restart after saving keys
done
read -r -p "The app stopped. Press Enter to close"
