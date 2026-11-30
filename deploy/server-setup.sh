#!/usr/bin/env bash
# First-time setup of EmployeeHub on the server. Run ON THE SERVER, once:
#   bash ~/employeehub/deploy/server-setup.sh
# Safe to run again: it keeps an existing .env, database and uploads.
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$APP_DIR"

say "Checking the server"
command -v node >/dev/null || die "Node.js isn't installed (Atlas uses it, so check you're logged in as the atlas user)."
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || die "Node.js 20 or newer is needed; this is $(node -v)."
command -v pm2 >/dev/null || die "pm2 isn't installed. Install it with: npm install -g pm2"
command -v docker >/dev/null || die "Docker isn't installed."
command -v openssl >/dev/null || die "openssl isn't installed."
[ -f client/dist/index.html ] || die "client/dist is missing. Run deploy/ship.sh from your Mac first."
echo "Node $(node -v), pm2 $(pm2 -v), $($DOCKER --version | cut -d, -f1)"

# ---- 1. .env with fresh secrets (generated here, never shown) ----
if [ -f "$ENV_FILE" ]; then
  say "Keeping the existing server/.env"
else
  say "Creating server/.env"
  read -rp "Port for EmployeeHub on this server [4100]: " PORT
  PORT="${PORT:-4100}"
  if ss -ltn 2>/dev/null | awk 'NR>1{print $4}' | grep -qE "[:.]$PORT\$"; then die "Port $PORT is already in use. Run again and pick another."; fi
  HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  DEFAULT_ORIGIN="http://${HOST_IP:-localhost}:$PORT"
  read -rp "Address people will open [$DEFAULT_ORIGIN]: " ORIGIN
  ORIGIN="${ORIGIN:-$DEFAULT_ORIGIN}"
  umask 077
  cat > "$ENV_FILE" <<ENVEOF
NODE_ENV=production
PORT=$PORT
CLIENT_ORIGIN=$ORIGIN
# Plain HTTP, opened directly on this port (no nginx/HTTPS yet).
# When HTTPS is added later: set both to true (or delete them) and update CLIENT_ORIGIN.
COOKIE_SECURE=false
TRUST_PROXY=false

DB_HOST=127.0.0.1
DB_PORT=33306
DB_USER=employeehub
DB_PASSWORD=$(openssl rand -hex 24)
DB_ROOT_PASSWORD=$(openssl rand -hex 24)
DB_NAME=employeehub
DB_POOL_SIZE=10

SESSION_SECRET=$(openssl rand -hex 48)
SESSION_IDLE_MINUTES=480

# Encrypts Aadhaar and bank numbers. NEVER change or lose it once data exists; backup.sh copies it.
ENCRYPTION_KEY=$(openssl rand -hex 32)
MAX_UPLOAD_MB=10

# Set to false ONLY to try the app over plain http before HTTPS is set up, then remove it.
# COOKIE_SECURE=false

# Optional: Google Gemini key for "Ask AI" (works without it, with simpler answers).
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
ENVEOF
  umask 022
  echo "Created with new random passwords and keys."
fi

# ---- 2. Chrome for offer-letter PDFs (offer letters are switched off for now) ----
# When they're turned back on, run:  WITH_PDF=1 bash deploy/server-setup.sh
if [ "${WITH_PDF:-0}" = "1" ] && [ -z "$(envget CHROME_PATH)" ]; then
  say "Finding Chrome for PDF letters"
  CHROME=""
  for c in /usr/bin/chromium /usr/bin/chromium-browser /usr/bin/google-chrome /usr/bin/google-chrome-stable /snap/bin/chromium; do
    [ -x "$c" ] && CHROME="$c" && break
  done
  if [ -z "$CHROME" ]; then
    echo "No system Chrome found; downloading a private headless Chrome into $APP_DIR/.chrome (no sudo needed)."
    npx -y @puppeteer/browsers install chrome-headless-shell@stable --path "$APP_DIR/.chrome" >/dev/null
    CHROME="$(find "$APP_DIR/.chrome" -type f -name chrome-headless-shell | head -1)"
  fi
  if [ -n "$CHROME" ]; then
    echo "CHROME_PATH=$CHROME" >> "$ENV_FILE"
    if ! "$CHROME" --headless --no-sandbox --dump-dom about:blank >/dev/null 2>&1; then
      echo "Chrome is there but won't start, usually missing system libraries. Ask whoever has sudo to run:"
      echo "  sudo apt-get install -y libnss3 libatk-bridge2.0-0 libgbm1 libxkbcommon0 libasound2t64 || sudo apt-get install -y libasound2"
      echo "Everything else works without it; only PDF letters need it."
    else
      echo "Using $CHROME"
    fi
  else
    echo "Couldn't get Chrome. PDF letters won't work until CHROME_PATH is set in server/.env."
  fi
fi

# ---- 3. Database ----
say "Starting the database (Docker container $DB_CONTAINER)"
compose up -d
wait_for_db

# ---- 4. App ----
install_server_deps
say "Creating the tables"
(cd "$APP_DIR/server" && npm run migrate --silent)

# ---- 5. First super admin ----
cd "$APP_DIR/server"
if [ "$(node -e '
  const { pool } = require("./src/db/pool");
  pool.query("SELECT COUNT(*) n FROM users WHERE role = \"super_admin\"").then(([[r]]) => { console.log(r.n); return pool.end(); });
')" = "0" ]; then
  say "Create the first Super Admin account"
  read -rp "Name: " SA_NAME
  read -rp "Email: " SA_EMAIL
  while true; do
    read -rsp "Password (10+ chars, upper and lower case, a number): " SA_PW; echo
    read -rsp "Same password again: " SA_PW2; echo
    [ "$SA_PW" = "$SA_PW2" ] && break
    echo "They don't match, try again."
  done
  SEED_SUPERADMIN_NAME="$SA_NAME" SEED_SUPERADMIN_EMAIL="$SA_EMAIL" SEED_SUPERADMIN_PASSWORD="$SA_PW" npm run create-superadmin --silent
  unset SA_PW SA_PW2
else
  say "A Super Admin already exists, skipping"
fi

# ---- 6. Run it with pm2 (next to Atlas) ----
say "Starting EmployeeHub with pm2"
if pm2 describe "$PM2_NAME" >/dev/null 2>&1; then
  pm2 reload "$PM2_NAME" --update-env
else
  NODE_ENV=production pm2 start src/server.js --name "$PM2_NAME" --cwd "$APP_DIR/server" --time --max-memory-restart 600M
fi
pm2 save >/dev/null
health_check

say "Done"
echo "Open $(envget CLIENT_ORIGIN) in a browser (plain HTTP)."
echo "If it doesn't load from another computer, allow the port:  sudo ufw allow $(envget PORT)/tcp"
echo "Then add the nightly backup to cron (see deploy/README.md)."
