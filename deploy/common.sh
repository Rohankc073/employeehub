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
