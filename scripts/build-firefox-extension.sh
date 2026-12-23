#!/usr/bin/env bash
# The Firefox version of the extension: the same files with a manifest that Mozilla accepts.
#
#   scripts/build-firefox-extension.sh            writes extension/dist/firefox-amo.zip
#   scripts/build-firefox-extension.sh <folder>   writes the files to that new folder instead (what the workflow uses)
set -euo pipefail

EXTENSION="$(cd "$(dirname "$0")/../extension" && pwd)"
TMP=""
if [ -n "${1:-}" ]; then
  OUT="$1"
else
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  OUT="$TMP/firefox"
fi
mkdir "$OUT"

tar -C "$EXTENSION" --exclude=./README.md --exclude=./dist --exclude='.[!/]*' -cf - . | tar -C "$OUT" -xf -

# No service_worker (Firefox uses scripts), and the first versions that ask for consent to data collection.
jq 'del(.background.service_worker)
  | .browser_specific_settings.gecko.strict_min_version = "140.0"
  | .browser_specific_settings.gecko_android.strict_min_version = "142.0"' "$EXTENSION/manifest.json" > "$OUT/manifest.json"

if [ -n "$TMP" ]; then
  rm -f "$EXTENSION/dist/firefox-amo.zip"
  (cd "$OUT" && zip -qr "$EXTENSION/dist/firefox-amo.zip" .)
fi
