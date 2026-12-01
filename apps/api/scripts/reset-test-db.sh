#!/usr/bin/env bash
# Drops and recreates the local test database (local development only).
set -euo pipefail
PSQL=${PSQL:-"su postgres -c psql"}
echo "DROP DATABASE IF EXISTS samay_test WITH (FORCE);" | $PSQL >/dev/null
echo "CREATE DATABASE samay_test OWNER samay_owner;" | $PSQL >/dev/null
echo "samay_test recreated"
