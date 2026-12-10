#!/usr/bin/env bash
# LeadsMng server setup for a fresh Ubuntu 24.04 VM (Oracle Cloud Always Free, Ampere A1 / ARM or x86).
# Installs Node.js 22, Chromium, Caddy (automatic HTTPS) and a systemd service that keeps the server running.
#
# Usage (on the server, as the default "ubuntu" user):
#   curl -fsSL https://raw.githubusercontent.com/leonoah/LeadsMng/main/deploy/oracle/setup.sh -o setup.sh
#   bash setup.sh https://<your-project>.vercel.app
#
# The Vercel address is optional and can be added later in ~/leadsmng/.env (FRONTEND_URL).
set -euo pipefail

FRONTEND_URL="${1:-}"
REPO="https://github.com/leonoah/LeadsMng.git"
APP_DIR="$HOME/leadsmng"
DATA_ROOT="$HOME/leadsmng-data"   # not hidden: the Chromium snap cannot write to hidden folders in $HOME
SERVICE=leadsmng

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

say "Updating the system"
# Never stop at the "restart services?" screen of Ubuntu 24.04.
if [ -d /etc/needrestart/conf.d ]; then
  echo '$nrconf{restart} = "a";' | sudo tee /etc/needrestart/conf.d/99-leadsmng.conf >/dev/null
fi
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y curl git ca-certificates iptables-persistent fonts-noto-core

say "Installing Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
fi
node -v

say "Installing Chromium (used by WhatsApp Web)"
# Installed after the code below (deploy/oracle/install-chromium.sh): the snap Chromium can't start
# from a system service on newer Ubuntu.
CHROME_PATH=""

say "Installing Caddy (HTTPS)"
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y caddy

say "Getting the code"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund
npm run build   # the server also serves the app itself at its own address

say "Configuring"
PUBLIC_IP="$(curl -fsS https://api.ipify.org)"
DOMAIN="${PUBLIC_IP//./-}.sslip.io"   # free hostname that points to this IP, so Caddy can get a certificate
mkdir -p "$DATA_ROOT/data" "$DATA_ROOT/wwebjs_auth"
if [ -f .env ]; then
  ACCESS_TOKEN="$(grep -E '^ACCESS_TOKEN=' .env | cut -d= -f2- || true)"
  [ -z "$FRONTEND_URL" ] && FRONTEND_URL="$(grep -E '^FRONTEND_URL=' .env | cut -d= -f2- || true)"
fi
ACCESS_TOKEN="${ACCESS_TOKEN:-$(openssl rand -hex 16)}"
cat > .env <<ENV
PORT=3001
HOST=127.0.0.1
ACCESS_TOKEN=$ACCESS_TOKEN
PUBLIC_URL=https://$DOMAIN
FRONTEND_URL=$FRONTEND_URL
DATA_DIR=$DATA_ROOT/data
WWEBJS_AUTH_DIR=$DATA_ROOT/wwebjs_auth
CHROME_PATH=$CHROME_PATH
ENV
chmod 600 .env

say "Creating the service"
sudo tee /etc/systemd/system/$SERVICE.service >/dev/null <<UNIT
[Unit]
Description=LeadsMng WhatsApp lead manager
After=network-online.target
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$APP_DIR
Environment=HOME=$HOME
EnvironmentFile=$APP_DIR/.env
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable $SERVICE

say "Installing Chromium (used by WhatsApp Web)"
bash "$APP_DIR/deploy/oracle/install-chromium.sh"

say "Setting up HTTPS for $DOMAIN"
sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
$DOMAIN {
	reverse_proxy 127.0.0.1:3001
}
CADDY
sudo systemctl reload caddy || sudo systemctl restart caddy

say "Opening ports 80 and 443 in the server firewall"
for port in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $port -m state --state NEW -j ACCEPT 2>/dev/null ||
    sudo iptables -I INPUT 5 -p tcp --dport $port -m state --state NEW -j ACCEPT
done
sudo netfilter-persistent save

sleep 5
say "Done"
cat <<DONE

  Server address (VITE_API_URL in Vercel):  https://$DOMAIN
  Password (ACCESS_TOKEN):                  $ACCESS_TOKEN
  Google redirect URI:                      https://$DOMAIN/api/google/callback

  Check it:   curl https://$DOMAIN/api/health
  Logs:       sudo journalctl -u $SERVICE -f
  Update:     bash $APP_DIR/deploy/oracle/update.sh

  If the address does not open, allow ports 80 and 443 in the Oracle console
  (Virtual Cloud Network > Security List > Add Ingress Rules).
DONE
