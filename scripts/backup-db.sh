#!/usr/bin/env bash
# Consistent online backup of the SQLite volume using `sqlite3 .backup` (safe with WAL and a running API).
# Usage: scripts/backup-db.sh            (env: VOLUME, DEST, KEEP)
# Cron : 15 3 * * *  cd /opt/neon-arena && scripts/backup-db.sh >> backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."

VOLUME="${VOLUME:-neon-arena_api-data}"
DEST="${DEST:-./backups}"
KEEP="${KEEP:-14}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$DEST"
DEST_ABS="$(cd "$DEST" && pwd)"

# The volume is mounted read-write on purpose: SQLite needs to touch the -shm file even to read a WAL database.
docker run --rm \
  -e TS="$TS" -e OWNER="$(id -u):$(id -g)" \
  -v "$VOLUME":/data \
  -v "$DEST_ABS":/backups \
  alpine:3.20 sh -euc '
    apk add --no-cache sqlite >/dev/null
    sqlite3 /data/leads.db ".backup /backups/leads-$TS.db"
    sqlite3 /backups/leads-$TS.db "PRAGMA integrity_check;" | grep -qx ok
    gzip -f /backups/leads-$TS.db
    chown "$OWNER" /backups/leads-$TS.db.gz
  '

# keep only the newest $KEEP backups
ls -1t "$DEST_ABS"/leads-*.db.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm --
echo "backup written: $DEST_ABS/leads-$TS.db.gz"
