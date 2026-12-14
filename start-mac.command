#!/bin/bash
# Double-click to start LeadsMng on a Mac.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Opening the download page..."
  open https://nodejs.org/
  read -n 1 -s -r -p "Press any key to close"
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Installing (first run only, a few minutes)..."
  npm install || { read -n 1 -s -r -p "Install failed. Press any key"; exit 1; }
fi
(sleep 8; open http://localhost:3001) &
npm start
