#!/bin/sh
# Restore a backup from the command line (disaster recovery).
# Usage: ./scripts/restore.sh arezo-backup-YYYYMMDD-HHMMSS.tar.gz
# A safety backup of the current state is taken automatically first.
# To restore a backup file you downloaded earlier, copy it into the volume:
#   docker compose cp arezo-backup-....tar.gz api:/var/backups/arezo/
# then run this script with its name.
set -eu
cd "$(dirname "$0")/.."
if [ $# -ne 1 ]; then
  echo "usage: $0 arezo-backup-YYYYMMDD-HHMMSS.tar.gz" >&2
  docker compose exec -T api arezo-backup list >&2 || true
  exit 2
fi
docker compose exec api arezo-backup restore "$1"
echo "Restore done. Restarting api and worker..."
docker compose restart api worker
