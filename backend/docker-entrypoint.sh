#!/bin/sh
# The backups volume may have been created root-owned by an older image;
# fix ownership as root, then drop to the unprivileged arezo user.
set -e
dir="${BACKUP_DIR:-/var/backups/arezo}"
mkdir -p "$dir" 2>/dev/null || true
chown arezo:arezo "$dir" 2>/dev/null || true
chmod 750 "$dir" 2>/dev/null || true
exec su-exec arezo "$@"
