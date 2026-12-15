#!/usr/bin/env bash
set -euo pipefail

cd /var/www/immersionlog

UPSTREAM_CONF="/etc/nginx/conf.d/immersionlog-upstream.conf"

if [[ -f "$UPSTREAM_CONF" ]] && grep -q "127\.0\.0\.1:3003" "$UPSTREAM_CONF"; then
  OLD_SLOT="green"
  OLD_PORT="3003"
  OLD_DIST=".next-green"
  TARGET_SLOT="blue"
  TARGET_PORT="3001"
  TARGET_DIST=".next-blue"
else
  OLD_SLOT="blue"
  OLD_PORT="3001"
  OLD_DIST=".next-blue"
  TARGET_SLOT="green"
  TARGET_PORT="3003"
  TARGET_DIST=".next-green"
fi

echo "==> Active slot: $OLD_SLOT (:$OLD_PORT) -> Building $TARGET_SLOT (:$TARGET_PORT)"

# Clear stale generated type declarations from non-target build dirs so next typecheck never sees duplicates,
# while leaving $OLD_DIST server/static runtime chunks untouched while the live server is running.
rm -rf .next/types ".next-blue/types" ".next-green/types" "$TARGET_DIST"

echo "==> Building into $TARGET_DIST..."
# The default heap is too small for a cold typecheck on this box; only the build gets more.
NODE_OPTIONS="--max-old-space-size=2200" NEXT_DIST_DIR="$TARGET_DIST" pnpm build

echo "==> Starting candidate immersionlog-$TARGET_SLOT on 127.0.0.1:$TARGET_PORT..."
pm2 delete "immersionlog-$TARGET_SLOT" 2>/dev/null || true
NEXT_DIST_DIR="$TARGET_DIST" PORT="$TARGET_PORT" NODE_ENV=production \
  pm2 start ./node_modules/next/dist/bin/next \
  --name "immersionlog-$TARGET_SLOT" \
  --cwd /var/www/immersionlog \
  -- start -H 127.0.0.1 -p "$TARGET_PORT"

echo "==> Health-checking candidate on 127.0.0.1:$TARGET_PORT..."
READY=0
for _ in $(seq 1 30); do
  CODE_HOME=$(curl -sS -o /dev/null -w "%{http_code}" "http://127.0.0.1:$TARGET_PORT/" || true)
  CODE_TITLES=$(curl -sS -o /dev/null -w "%{http_code}" "http://127.0.0.1:$TARGET_PORT/titles" || true)
  if [[ "$CODE_HOME" == "200" && "$CODE_TITLES" == "200" ]]; then
    READY=1
    break
  fi
  sleep 1
done

if [[ "$READY" != "1" ]]; then
  echo "ERROR: immersionlog-$TARGET_SLOT failed health check (/: $CODE_HOME, /titles: $CODE_TITLES). Aborting cutover." >&2
  pm2 delete "immersionlog-$TARGET_SLOT" 2>/dev/null || true
  exit 1
fi

echo "==> Switching nginx upstream to 127.0.0.1:$TARGET_PORT..."
TMP_CONF=$(mktemp)
cat > "$TMP_CONF" <<EOF
upstream immersionlog_app {
    server 127.0.0.1:$TARGET_PORT;
    keepalive 16;
}
EOF
mv "$TMP_CONF" "$UPSTREAM_CONF"
chmod 644 "$UPSTREAM_CONF"

nginx -t
nginx -s reload

echo "==> Clearing nginx public page/OG cache..."
rm -rf /var/cache/nginx/immersionlog/*

echo "==> Draining in-flight requests on $OLD_SLOT (:$OLD_PORT)..."
sleep 3

pm2 delete "immersionlog-$OLD_SLOT" 2>/dev/null || true
if [[ "$OLD_SLOT" != "immersionlog" ]]; then
  pm2 delete "immersionlog" 2>/dev/null || true
fi
pm2 save --force >/dev/null 2>&1 || pm2 save >/dev/null 2>&1 || true

echo "==> Deployed immersionlog-$TARGET_SLOT on 127.0.0.1:$TARGET_PORT with 0 downtime."
