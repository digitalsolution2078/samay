#!/usr/bin/env bash
# SAMAY one-command installer for a fresh Ubuntu/Debian VPS (run from the repository's deploy/ folder).
#
#   sudo ./install.sh --email you@example.com                 # free HTTPS hostnames via sslip.io
#   sudo ./install.sh --email you@example.com --api-host api.samay.example.com --web-host samay.example.com
#
# Creates deploy/.env with strong random secrets (kept on the server only), builds the images, starts
# PostgreSQL + migrations + API + worker + website behind Caddy (automatic Let's Encrypt HTTPS).
set -euo pipefail
cd "$(dirname "$0")"

EMAIL=""; API_HOST=""; WEB_HOST=""; WEB_URL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --email) EMAIL="$2"; shift 2 ;;
    --api-host) API_HOST="$2"; shift 2 ;;
    --web-host) WEB_HOST="$2"; shift 2 ;;
    --web-url) WEB_URL="$2"; shift 2 ;;   # e.g. the Vercel URL, if the website is hosted there
    *) echo "Unknown option $1"; exit 1 ;;
  esac
done
[ -n "$EMAIL" ] || { echo "--email is required (used for Let's Encrypt certificate notices)"; exit 1; }

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker…"
  curl -fsSL https://get.docker.com | sh
fi

if [ -z "$API_HOST" ] || [ -z "$WEB_HOST" ]; then
  IP=$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)
  DASHED=${IP//./-}
  API_HOST=${API_HOST:-api-$DASHED.sslip.io}
  WEB_HOST=${WEB_HOST:-app-$DASHED.sslip.io}
fi
WEB_URL=${WEB_URL:-https://$WEB_HOST}

if [ ! -f .env ]; then
  gen() { openssl rand -base64 36 | tr -dc 'A-Za-z0-9' | head -c 40; }
  umask 077
  cat > .env <<ENV
SAMAY_VERSION=latest
POSTGRES_SUPERUSER_PASSWORD=$(gen)
SAMAY_OWNER_PASSWORD=$(gen)
SAMAY_APP_PASSWORD=$(gen)
SAMAY_PLATFORM_PASSWORD=$(gen)
TOKEN_PEPPER=$(gen)$(gen)
API_HOST=$API_HOST
WEB_HOST=$WEB_HOST
PUBLIC_WEB_URL=$WEB_URL
ACME_EMAIL=$EMAIL
# Optional providers — fill in when merchant/provider accounts exist, then: docker compose -f docker-compose.prod.yml up -d
SMS_PROVIDER=
SMS_API_TOKEN=
SMS_FROM=
EMAIL_PROVIDER=
EMAIL_API_KEY=
EMAIL_FROM=
KHALTI_SECRET_KEY=
ESEWA_PRODUCT_CODE=
ESEWA_SECRET_KEY=
SELLER_PAN=
ENV
  echo "Created deploy/.env (secrets stay on this server — back it up securely)."
fi

docker compose -f docker-compose.prod.yml --env-file .env up -d --build
echo
echo "Waiting for the API to become healthy…"
for i in $(seq 1 60); do
  if docker compose -f docker-compose.prod.yml ps api | grep -q healthy; then break; fi
  sleep 5
done
docker compose -f docker-compose.prod.yml ps
echo
echo "SAMAY is starting at:"
echo "  Website: $WEB_URL"
echo "  API:     https://$API_HOST   (health: https://$API_HOST/health, docs: https://$API_HOST/docs)"
echo "Mobile app: set 'Server address' on the sign-in screen to https://$API_HOST"
echo "HTTPS certificates are issued automatically on first visit (ports 80 and 443 must be open)."
