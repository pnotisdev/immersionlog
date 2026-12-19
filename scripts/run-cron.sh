#!/usr/bin/env bash
set -euo pipefail

ENDPOINT="${1:-}"
if [ -z "$ENDPOINT" ]; then
  echo "Usage: $0 <weekly-recap|first-log-nudge|pending-details>" >&2
  exit 1
fi

SECRET=$(grep '^CRON_SECRET=' /var/www/immersionlog/.env.local | head -n1 | cut -d= -f2-)
if [ -z "$SECRET" ]; then
  echo "CRON_SECRET missing in /var/www/immersionlog/.env.local" >&2
  exit 1
fi

printf '[%s] %s: ' "$(date -u +%FT%TZ)" "$ENDPOINT"
# Blue-green: whichever slot is live answers (blue on :3001, green on :3003).
# Only "nothing listening" (curl exit 7) moves on to the other slot, so a job that fails is never run twice.
for PORT in 3001 3003; do
  rc=0
  curl -fsS -m 600 -H "Authorization: Bearer $SECRET" "http://127.0.0.1:${PORT}/api/cron/${ENDPOINT}" || rc=$?
  if [ "$rc" -eq 0 ]; then
    echo ""
    exit 0
  fi
  [ "$rc" -eq 7 ] || exit "$rc"
done
echo "no live slot answered" >&2
exit 1
