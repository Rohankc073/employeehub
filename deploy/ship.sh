#!/usr/bin/env bash
# Send EmployeeHub to the server. Run ON YOUR MAC from the HRMS folder:
#   bash deploy/ship.sh
# It builds the web app, uploads the code (never your local .env, uploads or node_modules),
# then installs and restarts it on the server. You type the server password once.
set -euo pipefail

SERVER="${SERVER:-atlas@10.255.254.90}"
APP_DIR="${APP_DIR:-/home/atlas/employeehub}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

say() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }

say "Building the web app"
(cd "$ROOT/client" && npm ci --no-audit --no-fund --loglevel=error && npm run build)

# One SSH connection reused by every step, so the password is asked once.
SOCK="$(mktemp -u /tmp/employeehub-ssh.XXXXXX)"
SSH=(ssh -o ControlMaster=auto -o ControlPath="$SOCK" -o ControlPersist=300)
trap '"${SSH[@]}" -O exit "$SERVER" >/dev/null 2>&1 || true' EXIT

say "Connecting to $SERVER"
"${SSH[@]}" "$SERVER" "mkdir -p '$APP_DIR'"

say "Uploading"
rsync -az --delete \
  -e "ssh -o ControlPath=$SOCK" \
  --exclude='.DS_Store' \
  --exclude='node_modules/' \
  --exclude='server/.env' --exclude='server/.env.*' \
  --exclude='server/storage/' \
  --exclude='server/tests/' \
  --exclude='.chrome/' \
  --include='client/' --include='client/dist/***' --exclude='client/*' \
  "$ROOT/server" "$ROOT/client" "$ROOT/deploy" "$SERVER:$APP_DIR/"

if "${SSH[@]}" "$SERVER" "test -f '$APP_DIR/server/.env'"; then
  say "Installing and restarting on the server"
  "${SSH[@]}" "$SERVER" "bash '$APP_DIR/deploy/update.sh'"
else
  say "First time on this server: running the setup (it asks a few questions)"
  "${SSH[@]}" -t "$SERVER" "bash '$APP_DIR/deploy/server-setup.sh'"
fi

say "All done"
