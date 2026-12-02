#!/bin/sh
# Runs once on first database start: creates the SAMAY roles (no BYPASSRLS) and database.
set -eu
psql -v ON_ERROR_STOP=1 --username postgres <<SQL
CREATE ROLE samay_owner LOGIN PASSWORD '${SAMAY_OWNER_PASSWORD}';
CREATE ROLE samay_app LOGIN NOBYPASSRLS PASSWORD '${SAMAY_APP_PASSWORD}';
CREATE ROLE samay_platform LOGIN NOBYPASSRLS PASSWORD '${SAMAY_PLATFORM_PASSWORD}';
CREATE DATABASE samay OWNER samay_owner;
SQL
