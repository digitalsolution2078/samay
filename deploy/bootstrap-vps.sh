#!/usr/bin/env bash
# One-line VPS install (paste into the VPS terminal as root):
#   curl -fsSL https://raw.githubusercontent.com/digitalsolution2078/samay/claude/bold-heisenberg-mvnpx8/deploy/bootstrap-vps.sh | bash -s -- --email you@example.com
# Clones (or updates) SAMAY into /opt/samay and runs deploy/install.sh with the same arguments.
set -euo pipefail
BRANCH=${SAMAY_BRANCH:-claude/bold-heisenberg-mvnpx8}
DIR=/opt/samay
command -v git >/dev/null 2>&1 || { apt-get update -q && apt-get install -y -q git; }
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch -q origin "$BRANCH" && git -C "$DIR" checkout -q "$BRANCH" && git -C "$DIR" pull -q --ff-only origin "$BRANCH"
else
  git clone -q --branch "$BRANCH" https://github.com/digitalsolution2078/samay.git "$DIR"
fi
exec bash "$DIR/deploy/install.sh" "$@"
