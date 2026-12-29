#!/bin/sh
# Create a backup now (database + uploaded files) via the api container.
# Backups live in the Docker volume "backups" (/var/backups/arezo).
# Optional cron on the server (daily 02:30), in addition to the in-app schedule:
#   30 2 * * * cd /path/to/ArezoHighSchool && ./scripts/backup.sh >> /var/log/arezo-backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
docker compose exec -T api arezo-backup create
docker compose exec -T api arezo-backup list
