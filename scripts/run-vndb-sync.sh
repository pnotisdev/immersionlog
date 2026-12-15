#!/usr/bin/env bash
# Scheduled VNDB mirror sync, run as a CLI like scripts/run-jiten-sync.sh. flock keeps runs
# from overlapping. Meant for /etc/cron.d/immersionlog, weekly:
#   41 5 * * 1 root /var/www/immersionlog/scripts/run-vndb-sync.sh >> /var/log/immersionlog-vndb-sync.log 2>&1
set -euo pipefail

cd "$(dirname "$0")/.."
LOCK="${VNDB_SYNC_LOCK:-/tmp/immersionlog-vndb-sync.lock}"

exec flock -n "$LOCK" pnpm --silent sync:vndb "$@"
