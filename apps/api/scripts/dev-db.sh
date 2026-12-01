#!/usr/bin/env bash
# Creates local dev + test databases and roles. Requires a local PostgreSQL 16 superuser (default: postgres via sudo/su).
set -euo pipefail
PSQL=${PSQL:-"su postgres -c psql"}
DIR="$(cd "$(dirname "$0")" && pwd)"
run() { $PSQL <<< "$1"; }
cat "$DIR/create-roles.sql" | sed \
  -e "s/:'owner_password'/'${OWNER_PASSWORD:-samay_owner_dev}'/" \
  -e "s/:'app_password'/'${APP_PASSWORD:-samay_app_dev}'/" \
  -e "s/:'platform_password'/'${PLATFORM_PASSWORD:-samay_platform_dev}'/" | $PSQL
for db in samay_dev samay_test; do
  run "SELECT 'exists' FROM pg_database WHERE datname='$db'" | grep -q exists || run "CREATE DATABASE $db OWNER samay_owner"
done
echo "Databases ready: samay_dev, samay_test"
