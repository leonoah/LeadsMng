#!/usr/bin/env bash
# Pulls the latest code and restarts the server. Data and the WhatsApp session are kept.
set -euo pipefail
cd "$HOME/leadsmng"
git pull --ff-only
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund
npm run build   # the server also serves the app itself at its own address
sudo systemctl restart leadsmng
echo "Updated. Logs: sudo journalctl -u leadsmng -f"
