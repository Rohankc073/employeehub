#!/usr/bin/env bash
# Nightly backup: database dump, uploaded documents and the .env (it holds the encryption key).
#   bash ~/employeehub/deploy/backup.sh
# Keeps the newest 30. See deploy/README.md for the cron line.
set -euo pipefail
source "$(dirname "$0")/common.sh"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/employeehub-backups}"
KEEP="${KEEP:-30}"
TS="$(date +%Y-%m-%d_%H-%M)"
DEST="$BACKUP_ROOT/$TS"
umask 077
mkdir -p "$DEST"

$DOCKER exec -e MYSQL_PWD="$(envget DB_ROOT_PASSWORD)" "$DB_CONTAINER" \
  mysqldump -uroot --single-transaction --routines --triggers --no-tablespaces "$(envget DB_NAME)" | gzip > "$DEST/database.sql.gz"
tar -czf "$DEST/uploads.tar.gz" -C "$APP_DIR/server" storage 2>/dev/null || true
cp "$ENV_FILE" "$DEST/env"

# Drop the oldest beyond $KEEP.
ls -1d "$BACKUP_ROOT"/20* 2>/dev/null | sort | head -n -"$KEEP" | xargs -r rm -rf
echo "[$(date '+%F %T')] backup saved to $DEST ($(du -sh "$DEST" | cut -f1))"
