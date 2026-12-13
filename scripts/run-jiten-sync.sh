#!/usr/bin/env bash
# Scheduled Jiten.moe catalog sync. Runs the CLI directly (not an HTTP cron endpoint like
# scripts/run-cron.sh) because a sync can take hours and must never time out a request.
# flock keeps runs from overlapping; the sync also holds its own lock in jiten_sync_state.
#
# Installed in /etc/cron.d/immersionlog (next to the run-cron.sh jobs) as a daily incremental run:
#   17 4 * * * root /var/www/immersionlog/scripts/run-jiten-sync.sh --incremental --refresh-media-items >> /var/log/immersionlog-jiten-sync.log 2>&1
# Incremental already re-pages sub-decks older than --max-age-days (30), so every deck is refreshed monthly;
# a scheduled --full (~10k sub-deck requests, ~2 h) would only add load on Jiten.
set -euo pipefail

cd "$(dirname "$0")/.."
LOCK="${JITEN_SYNC_LOCK:-/tmp/immersionlog-jiten-sync.lock}"

exec flock -n "$LOCK" pnpm --silent sync:jiten "$@"
