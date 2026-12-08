#!/usr/bin/env bash
# Pulls the latest code and restarts the server. Data and the WhatsApp session are kept.
set -euo pipefail
cd "$HOME/leadsmng"
git pull --ff-only
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund
sudo systemctl restart leadsmng
echo "Updated. Logs: sudo journalctl -u leadsmng -f"
