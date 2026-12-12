#!/usr/bin/env bash
set -euo pipefail

ENDPOINT="${1:-}"
if [ -z "$ENDPOINT" ]; then
  echo "Usage: $0 <weekly-recap|first-log-nudge>" >&2
  exit 1
fi

SECRET=$(grep '^CRON_SECRET=' /var/www/immersionlog/.env.local | head -n1 | cut -d= -f2-)
if [ -z "$SECRET" ]; then
  echo "CRON_SECRET missing in /var/www/immersionlog/.env.local" >&2
  exit 1
fi

printf '[%s] %s: ' "$(date -u +%FT%TZ)" "$ENDPOINT"
curl -fsS -H "Authorization: Bearer $SECRET" "http://127.0.0.1:3001/api/cron/${ENDPOINT}"
echo ""
