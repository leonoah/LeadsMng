#!/usr/bin/env bash
# Creates the free LeadsMng server from Oracle Cloud Shell (Console > Developer tools > Cloud Shell)
# and installs everything on it. No SSH key or terminal on your own computer is needed.
#
#   curl -fsSL https://raw.githubusercontent.com/leonoah/LeadsMng/main/deploy/oracle/cloud-shell.sh | bash -s -- [https://your-project.vercel.app]
#
# Safe to run again: it reuses the network, the key and an existing "leadsmng" instance.
set -euo pipefail
FRONTEND_URL="${1:-}"
NAME=leadsmng
KEY="$HOME/.ssh/leadsmng"
say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
T="${OCI_TENANCY:?Run this in Oracle Cloud Shell}"

say "SSH key"
mkdir -p ~/.ssh
[ -f "$KEY" ] || ssh-keygen -q -t rsa -b 4096 -N "" -f "$KEY" -C leadsmng  # Cloud Shell runs in FIPS mode: no ed25519

say "Network"
VCN=$(oci network vcn list -c "$T" --lifecycle-state AVAILABLE --query 'data[0].id' --raw-output 2>/dev/null || true)
if [ -z "$VCN" ] || [ "$VCN" = "None" ]; then
  VCN=$(oci network vcn create -c "$T" --cidr-blocks '["10.0.0.0/16"]' --display-name leadsmng-vcn --dns-label leadsmng \
    --wait-for-state AVAILABLE --query data.id --raw-output)
fi
VCN_JSON=$(oci network vcn get --vcn-id "$VCN")
RT=$(jq -r '.data["default-route-table-id"]' <<<"$VCN_JSON")
SL=$(jq -r '.data["default-security-list-id"]' <<<"$VCN_JSON")

IGW=$(oci network internet-gateway list -c "$T" --vcn-id "$VCN" --query 'data[0].id' --raw-output 2>/dev/null || true)
if [ -z "$IGW" ] || [ "$IGW" = "None" ]; then
  IGW=$(oci network internet-gateway create -c "$T" --vcn-id "$VCN" --is-enabled true --display-name leadsmng-igw \
    --wait-for-state AVAILABLE --query data.id --raw-output)
fi
RULES=$(oci network route-table get --rt-id "$RT" | jq -c '.data["route-rules"]')
if ! jq -e 'any(.[]; .destination == "0.0.0.0/0")' <<<"$RULES" >/dev/null; then
  RULES=$(jq -c --arg igw "$IGW" '. + [{"destination":"0.0.0.0/0","destinationType":"CIDR_BLOCK","networkEntityId":$igw}]' <<<"$RULES")
  oci network route-table update --rt-id "$RT" --route-rules "$RULES" --force >/dev/null
fi

# Allow SSH, HTTP and HTTPS from anywhere (Caddy needs 80/443 for the certificate and the site).
INGRESS=$(oci network security-list get --security-list-id "$SL" | jq -c '.data["ingress-security-rules"]')
for p in 22 80 443; do
  if ! jq -e --argjson p $p 'any(.[]; .protocol == "6" and .source == "0.0.0.0/0" and (.["tcp-options"]["destination-port-range"].min // 0) == $p)' <<<"$INGRESS" >/dev/null; then
    INGRESS=$(jq -c --argjson p $p '. + [{"protocol":"6","source":"0.0.0.0/0","isStateless":false,"tcpOptions":{"destinationPortRange":{"min":$p,"max":$p}}}]' <<<"$INGRESS")
  fi
done
oci network security-list update --security-list-id "$SL" --ingress-security-rules "$INGRESS" --force >/dev/null

SUBNET=$(oci network subnet list -c "$T" --vcn-id "$VCN" --query 'data[0].id' --raw-output 2>/dev/null || true)
if [ -z "$SUBNET" ] || [ "$SUBNET" = "None" ]; then
  SUBNET=$(oci network subnet create -c "$T" --vcn-id "$VCN" --cidr-block 10.0.0.0/24 --display-name leadsmng-subnet \
    --dns-label app --route-table-id "$RT" --security-list-ids "[\"$SL\"]" --wait-for-state AVAILABLE --query data.id --raw-output)
fi

say "Server (Always Free: VM.Standard.A1.Flex, 2 OCPU, 12 GB, Ubuntu 24.04)"
ID=$(oci compute instance list -c "$T" --display-name "$NAME" --lifecycle-state RUNNING --query 'data[0].id' --raw-output 2>/dev/null || true)
if [ -z "$ID" ] || [ "$ID" = "None" ]; then
  IMG=$(oci compute image list -c "$T" --operating-system "Canonical Ubuntu" --operating-system-version "24.04" \
    --shape VM.Standard.A1.Flex --sort-by TIMECREATED --sort-order DESC --all |
    jq -r '[.data[] | select(.["display-name"] | test("Minimal") | not)][0].id')
  ID=""
  ADS=$(oci iam availability-domain list -c "$T" --query 'data[].name' --raw-output | jq -r '.[]')
  # Free ARM capacity is often short: keep trying, also with a smaller (still free) size.
  for attempt in $(seq 1 "${ATTEMPTS:-40}"); do
    for SIZE in '{"ocpus":2,"memoryInGBs":12}' '{"ocpus":1,"memoryInGBs":6}'; do
      for AD in $ADS; do
        echo "[$attempt] $AD $SIZE"
        if OUT=$(oci compute instance launch -c "$T" --availability-domain "$AD" --display-name "$NAME" \
          --shape VM.Standard.A1.Flex --shape-config "$SIZE" --image-id "$IMG" \
          --subnet-id "$SUBNET" --assign-public-ip true --ssh-authorized-keys-file "$KEY.pub" \
          --wait-for-state RUNNING --max-wait-seconds 900 2>&1); then
          ID=$(sed -n '/^{/,$p' <<<"$OUT" | jq -r '.data.id')
          break 3
        fi
        grep -o '"message": "[^"]*"' <<<"$OUT" | head -1 || true
      done
    done
    sleep 180  # Oracle answers "Too many requests" when retried faster
  done
  if [ -z "$ID" ]; then
    echo
    echo "Oracle has no free ARM capacity right now (Out of capacity). Run this same command again later."
    exit 1
  fi
fi
IP=$(oci compute instance list-vnics --instance-id "$ID" --query 'data[0]."public-ip"' --raw-output)
echo "Public IP: $IP"

say "Waiting for the server to accept SSH"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o ServerAliveInterval=30 "ubuntu@$IP")
for i in $(seq 1 60); do
  "${SSH[@]}" true 2>/dev/null && break
  sleep 10
done

say "Installing LeadsMng on the server (about 10 minutes)"
"${SSH[@]}" "curl -fsSL https://raw.githubusercontent.com/leonoah/LeadsMng/main/deploy/oracle/setup.sh -o setup.sh && NEEDRESTART_MODE=a bash setup.sh '$FRONTEND_URL'"

echo
echo "To open a terminal on the server later:  ssh -i ~/.ssh/leadsmng ubuntu@$IP"
