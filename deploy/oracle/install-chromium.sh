#!/usr/bin/env bash
# Installs a regular (non-snap) Chromium for WhatsApp Web, from Playwright's builds (they exist for ARM too),
# and points the LeadsMng server at it. The snap Chromium refuses to start from a system service on newer
# Ubuntu ("cannot track application process").
#   bash ~/leadsmng/deploy/oracle/install-chromium.sh
set -euo pipefail
cd "$HOME/leadsmng"
sudo npx -y playwright@latest install-deps chromium
npx -y playwright@latest install chromium
CHROME=$(find "$HOME/.cache/ms-playwright" -type f \( -path '*chrome-linux*/chrome' -o -path '*chrome-linux-arm64*/chrome' \) | sort | tail -1)
[ -n "$CHROME" ] || { echo "Chromium was not found after install"; exit 1; }
"$CHROME" --version
if grep -q '^CHROME_PATH=' .env; then
  sed -i "s#^CHROME_PATH=.*#CHROME_PATH=$CHROME#" .env
else
  echo "CHROME_PATH=$CHROME" >> .env
fi
sudo systemctl restart leadsmng
echo "Chromium ready: $CHROME"
