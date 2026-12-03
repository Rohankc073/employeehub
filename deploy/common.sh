# Shared helpers for the server-side scripts. Sourced, not run.
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/server/.env"
PM2_NAME="employeehub"
DB_CONTAINER="employeehub-db"

say() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

# Value of KEY from server/.env (empty if missing).
envget() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }

# Atlas runs docker with sudo, so fall back to that when the user isn't in the docker group.
if docker ps >/dev/null 2>&1; then DOCKER="docker"; else DOCKER="sudo docker"; fi
if $DOCKER compose version >/dev/null 2>&1; then COMPOSE="$DOCKER compose"; else COMPOSE="sudo docker-compose"; fi

compose() { $COMPOSE --env-file "$ENV_FILE" -p employeehub -f "$APP_DIR/deploy/docker-compose.yml" "$@"; }

wait_for_db() {
  say "Waiting for the database"
  local pw; pw="$(envget DB_PASSWORD)"
  for _ in $(seq 1 60); do
    if $DOCKER exec -e MYSQL_PWD="$pw" "$DB_CONTAINER" mysql -u"$(envget DB_USER)" -e "SELECT 1" "$(envget DB_NAME)" >/dev/null 2>&1; then
      echo "Database is ready."
      return 0
    fi
    sleep 2
  done
  die "The database didn't start. Check: $DOCKER logs $DB_CONTAINER"
}

# npm ci only when the lockfile changed since last time (it's slow and rebuilds native modules).
install_server_deps() {
  cd "$APP_DIR/server"
  local hash; hash="$(sha256sum package-lock.json | cut -d' ' -f1)"
  if [ -d node_modules ] && [ "$(cat node_modules/.lock-hash 2>/dev/null)" = "$hash" ]; then
    echo "Dependencies unchanged."
  else
    say "Installing server dependencies"
    npm ci --omit=dev --no-audit --no-fund
    echo "$hash" > node_modules/.lock-hash
  fi
}

# Build the web app on the server (used when the code arrives by git pull, not ship.sh).
build_client() {
  cd "$APP_DIR/client"
  local hash; hash="$(sha256sum package-lock.json | cut -d' ' -f1)"
  if [ ! -d node_modules ] || [ "$(cat node_modules/.lock-hash 2>/dev/null)" != "$hash" ]; then
    say "Installing web app dependencies"
    npm ci --no-audit --no-fund --loglevel=error
    echo "$hash" > node_modules/.lock-hash
  fi
  say "Building the web app"
  npm run build
}

# Chrome for PDFs (payroll report, offer letters). Keeps a working CHROME_PATH in server/.env:
# a system Chrome/Chromium if there is one, otherwise a private headless Chrome downloaded into
# $APP_DIR/.chrome (no sudo needed). Never stops the deploy: without it only PDFs are missing.
chrome_works() { [ -n "$1" ] && [ -x "$1" ] && "$1" --headless --no-sandbox --disable-gpu --dump-dom about:blank >/dev/null 2>&1; }
ensure_chrome() {
  local current chrome="" c
  current="$(envget CHROME_PATH)"
  if chrome_works "$current"; then
    echo "PDFs use Chrome at $current"
    return 0
  fi
  say "Setting up Chrome for PDFs"
  # A download that was cut off leaves a half-unpacked copy in .install-tmp-*: never use it, and
  # clear it away before trying again.
  find "$APP_DIR/.chrome" -maxdepth 2 -type d -name '.install-tmp-*' -exec rm -rf {} + 2>/dev/null || true
  for c in /usr/bin/chromium /usr/bin/chromium-browser /usr/bin/google-chrome /usr/bin/google-chrome-stable /snap/bin/chromium \
    $(find "$APP_DIR/.chrome" -type f -name chrome-headless-shell 2>/dev/null); do
    if chrome_works "$c"; then chrome="$c"; break; fi
  done
  if [ -z "$chrome" ]; then
    # The zip and the unpacked copy need about 450 MB together; stop early with a clear message.
    local free_mb; free_mb="$(df -Pm "$APP_DIR" | awk 'NR==2{print $4}')"
    if [ -n "$free_mb" ] && [ "$free_mb" -lt 600 ]; then
      echo "Not enough disk space to download Chrome: ${free_mb} MB free, about 600 MB needed."
      echo "Free some space (check with: df -h ~ ; du -sh ~/* | sort -h | tail), then run this update again."
      return 0
    fi
    echo "Downloading a private headless Chrome into $APP_DIR/.chrome (about 130 MB, no sudo)."
    # yauzl lets it unpack the zip without the `unzip` command, which many servers don't have.
    local log; log="$(mktemp)"
    if ! (cd "$APP_DIR" && npx -y -p @puppeteer/browsers -p yauzl browsers install chrome-headless-shell@stable --path "$APP_DIR/.chrome") >"$log" 2>&1; then
      echo "The download failed:"
      { grep -E "Error|error|fail|ENOSPC" "$log" | grep -v "^ *at " | tail -3; } || true
    fi
    rm -f "$log"
    find "$APP_DIR/.chrome" -maxdepth 2 -type d -name '.install-tmp-*' -exec rm -rf {} + 2>/dev/null || true
    c="$(find "$APP_DIR/.chrome" -type f -name chrome-headless-shell 2>/dev/null | sort | tail -1)"
    if chrome_works "$c"; then
      chrome="$c"
    elif [ -n "$c" ]; then
      echo "Chrome downloaded but won't start:"
      # `|| true` everywhere here: Chrome failing is expected, and the deploy runs with set -e.
      { "$c" --headless --no-sandbox --disable-gpu --dump-dom about:blank 2>&1 | tail -2 | sed 's/^/  /'; } || true
      local missing
      missing="$( { ldd "$c" 2>/dev/null | grep 'not found' || true; "$c" --version 2>&1 | grep 'shared libraries' || true; } \
        | grep -oE 'lib[^ :/]+\.so[^ :]*' | sort -u | tr '\n' ' ' || true)"
      if [ -n "$missing" ]; then
        echo "Missing system libraries: $missing"
        echo "Someone with sudo needs to run:"
        echo "  sudo apt-get install -y libnss3 libatk-bridge2.0-0 libgbm1 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libpango-1.0-0 libcairo2 fonts-liberation && (sudo apt-get install -y libasound2t64 || sudo apt-get install -y libasound2)"
      fi
      echo "Then run this update again. Everything else works; only PDFs need Chrome."
      return 0
    else
      echo "No Chrome yet, so PDFs won't work. Fix the problem above and run this update again."
      return 0
    fi
  fi
  # Replace any old CHROME_PATH line; `cat >` keeps the file's 600 permissions.
  local tmp; tmp="$(mktemp)"
  grep -v '^CHROME_PATH=' "$ENV_FILE" > "$tmp" || true
  echo "CHROME_PATH=$chrome" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  echo "PDFs will use $chrome"
}

# (Re)start the API under pm2. pm2 runs it as a single process, where "reload" is a restart
# anyway, so start it fresh each time: that also applies changes to the options below.
# The heap cap makes Node clean up memory well before pm2's 600M restart line.
start_app() {
  pm2 delete "$PM2_NAME" >/dev/null 2>&1 || true
  (cd "$APP_DIR/server" && NODE_ENV=production pm2 start src/server.js --name "$PM2_NAME" --time \
    --max-memory-restart 600M --node-args="--max-old-space-size=400")
  pm2 save >/dev/null
}

health_check() {
  local port; port="$(envget PORT)"; port="${port:-4100}"
  for _ in $(seq 1 15); do
    if curl -fsS "http://127.0.0.1:$port/api/health/ready" >/dev/null 2>&1; then
      echo "EmployeeHub is up on port $port."
      return 0
    fi
    sleep 2
  done
  die "EmployeeHub didn't answer on port $port. Check: pm2 logs $PM2_NAME --lines 50 --nostream"
}
