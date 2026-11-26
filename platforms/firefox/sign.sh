#!/usr/bin/env bash
# Build the Firefox package and submit it to AMO for signing.
#
# Requires AMO API credentials (JWT issuer and JWT secret):
#   https://addons.mozilla.org/developers/addon/api/key/
#
# Usage:
#   WEB_EXT_API_KEY=user:12345:678 WEB_EXT_API_SECRET=... ./platforms/firefox/sign.sh
#
# The signed XPI is copied to:
#   dist/flow-local-patcher-firefox-<version>-signed.xpi
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

: "${WEB_EXT_API_KEY:?set WEB_EXT_API_KEY to the AMO JWT issuer}"
: "${WEB_EXT_API_SECRET:?set WEB_EXT_API_SECRET to the AMO JWT secret}"

CHANNEL="${WEB_EXT_CHANNEL:-unlisted}"

python3 scripts/build.py

VERSION="$(python3 -c 'import json,sys; print(json.load(open("platforms/firefox/manifest.json"))["version"])')"
SIGNED_DIR="dist/signed"
rm -rf "$SIGNED_DIR"
mkdir -p "$SIGNED_DIR"

echo "Signing Flow Local Patcher ${VERSION} on AMO (${CHANNEL})..."
npx --yes web-ext@8 sign \
  --source-dir=dist/firefox \
  --artifacts-dir="$SIGNED_DIR" \
  --channel="$CHANNEL" \
  --api-key="$WEB_EXT_API_KEY" \
  --api-secret="$WEB_EXT_API_SECRET"

shopt -s nullglob
SIGNED_FILES=("$SIGNED_DIR"/*.xpi)
if [[ ${#SIGNED_FILES[@]} -eq 0 ]]; then
  echo "web-ext did not produce an XPI in $SIGNED_DIR" >&2
  exit 1
fi
SIGNED_XPI="${SIGNED_FILES[0]}"

OUT="dist/flow-local-patcher-firefox-${VERSION}-signed.xpi"
cp "$SIGNED_XPI" "$OUT"

echo
echo "Signed XPI: $OUT"
python3 - "$OUT" <<'PY'
import hashlib, sys
path = sys.argv[1]
digest = hashlib.sha256()
with open(path, "rb") as handle:
    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
        digest.update(chunk)
print(digest.hexdigest(), path)
PY
