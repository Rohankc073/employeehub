#!/usr/bin/env bash
# Nightly backup: database dump and .env (it holds the encryption key) in a dated folder, plus
# an always-current mirror of the uploaded documents.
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
# Uploaded documents: one mirror, updated in place. Stored files never change (each has its
# own random name), so after the first night only new uploads are copied, instead of
# re-archiving every document every night 30 times over. Files removed from the app are moved
# into uploads-removed/<date> and kept 30 days, so an older database dump can still be restored.
mkdir -p "$BACKUP_ROOT/uploads"
UPLOADS="$(envget UPLOAD_DIR)"; UPLOADS="${UPLOADS:-$APP_DIR/server/storage/uploads}"
rsync -a --delete --backup --backup-dir="$BACKUP_ROOT/uploads-removed/$TS" "$UPLOADS/" "$BACKUP_ROOT/uploads/"
find "$BACKUP_ROOT/uploads-removed" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP" -exec rm -rf {} + 2>/dev/null || true
cp "$ENV_FILE" "$DEST/env"

# Drop the oldest beyond $KEEP.
ls -1d "$BACKUP_ROOT"/20* 2>/dev/null | sort | head -n -"$KEEP" | xargs -r rm -rf
echo "[$(date '+%F %T')] backup saved to $DEST ($(du -sh "$DEST" | cut -f1)); documents mirror $(du -sh "$BACKUP_ROOT/uploads" | cut -f1)"
