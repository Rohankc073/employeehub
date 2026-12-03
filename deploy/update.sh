#!/usr/bin/env bash
# Applies new code on the server. Run it after `git pull` (or ship.sh runs it after uploading):
#   cd ~/employeehub && git pull && bash deploy/update.sh
set -euo pipefail
source "$(dirname "$0")/common.sh"
[ -f "$ENV_FILE" ] || die "server/.env is missing. Run deploy/server-setup.sh first."

compose up -d >/dev/null 2>&1 || true   # make sure the database is running
wait_for_db
install_server_deps
# With git pull the web app arrives as source and is built here; ship.sh uploads it already built.
if [ -f "$APP_DIR/client/package.json" ]; then build_client; fi
say "Applying database changes"
(cd "$APP_DIR/server" && npm run migrate --silent)
ensure_chrome
say "Restarting EmployeeHub"
start_app
health_check
