#!/usr/bin/env bash
# Flow Local Patcher installer for Linux and macOS.
# Copies the built extension to a stable user folder and opens the browser's
# add-on page. It never edits a browser profile directly.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"

BROWSER="all"
DO_BUILD=1
DO_OPEN=1

usage() {
  cat <<'EOF'
Usage: ./install/install.sh [options]

Options:
  --browser <all|chromium|firefox>  Which browser to prepare (default: all)
  --no-build                        Use the existing dist/ instead of rebuilding
  --no-open                         Do not try to open the browser add-on page
  -h, --help                        Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --browser)
      [ "$#" -ge 2 ] || { echo "error: --browser needs a value" >&2; exit 2; }
      BROWSER="$2"
      shift 2
      ;;
    --browser=*)
      BROWSER="${1#*=}"
      shift
      ;;
    --no-build)
      DO_BUILD=0
      shift
      ;;
    --no-open)
      DO_OPEN=0
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "$BROWSER" in
  all|chromium|chrome|firefox) ;;
  *) echo "error: --browser must be all, chromium or firefox" >&2; exit 2 ;;
esac

PYTHON=""
for candidate in python3 python; do
  if command -v "$candidate" >/dev/null 2>&1; then
    if "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)' 2>/dev/null; then
      PYTHON="$candidate"
      break
    fi
  fi
done

if [ "$DO_BUILD" -eq 1 ]; then
  if [ -z "$PYTHON" ]; then
    echo "error: Python 3.9+ is required to build. Install it, or use --no-build with a ready dist/." >&2
    exit 1
  fi
  echo "==> Building extension"
  "$PYTHON" "$REPO_ROOT/scripts/build.py"
fi

if [ ! -f "$REPO_ROOT/dist/chromium/manifest.json" ] && [ ! -f "$REPO_ROOT/dist/firefox/manifest.json" ]; then
  echo "error: dist/ is missing. Run without --no-build or run python3 scripts/build.py." >&2
  exit 1
fi

VERSION="$("$PYTHON" -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])' "$REPO_ROOT/dist/chromium/manifest.json" 2>/dev/null || true)"
[ -n "$VERSION" ] || VERSION="unknown"

case "$(uname -s)" in
  Darwin) DATA_HOME="${HOME}/Library/Application Support/FlowLocalPatcher" ;;
  *)      DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}/flow-local-patcher" ;;
esac

copy_tree() {
  local source="$1" target="$2"
  rm -rf -- "$target"
  mkdir -p -- "$target"
  cp -R -- "$source"/. "$target"/
}

prepare_chromium() {
  local target="$DATA_HOME/chromium"
  copy_tree "$REPO_ROOT/dist/chromium" "$target"
  echo
  echo "Chromium extension folder: $target"
  echo "  1. Open chrome://extensions (or edge://extensions, brave://extensions)."
  echo "  2. Enable Developer mode."
  echo "  3. Click Load unpacked and choose the folder above."
  echo "  4. Keep exactly one copy of Flow Local Patcher enabled."
}

prepare_firefox() {
  local target="$DATA_HOME/firefox"
  local signed="$REPO_ROOT/dist/flow-local-patcher-firefox-${VERSION}-signed.xpi"
  local unsigned="$REPO_ROOT/dist/flow-local-patcher-firefox-${VERSION}.xpi"
  mkdir -p -- "$target"
  if [ -f "$signed" ]; then
    cp -f -- "$signed" "$target/flow-local-patcher-firefox-${VERSION}-signed.xpi"
    echo
    echo "Firefox signed package: $target/flow-local-patcher-firefox-${VERSION}-signed.xpi"
    echo "  1. Open about:addons."
    echo "  2. Click the gear icon, then Install Add-on From File..."
    echo "  3. Choose the signed .xpi above."
  elif [ -f "$unsigned" ]; then
    cp -f -- "$unsigned" "$target/flow-local-patcher-firefox-${VERSION}.xpi"
    echo
    echo "Firefox package is unsigned: $target/flow-local-patcher-firefox-${VERSION}.xpi"
    echo "  For a permanent install, sign it first (see docs/SIGNING.md)."
    echo "  For a temporary test: about:debugging -> This Firefox -> Load Temporary Add-on."
  else
    echo "warning: no Firefox artifact found in dist/." >&2
  fi
}

open_page() {
  local url="$1" kind="$2"
  [ "$DO_OPEN" -eq 1 ] || return 0
  case "$(uname -s)" in
    Darwin)
      if [ "$kind" = "chromium" ]; then
        for app in "Google Chrome" "Chromium" "Brave Browser" "Microsoft Edge"; do
          if [ -d "/Applications/$app.app" ]; then
            open -a "$app" "$url" >/dev/null 2>&1 && return 0
          fi
        done
      else
        if [ -d "/Applications/Firefox.app" ]; then
          open -a "Firefox" "$url" >/dev/null 2>&1 && return 0
        fi
      fi
      ;;
    *)
      if [ "$kind" = "chromium" ]; then
        for browser in google-chrome google-chrome-stable chromium chromium-browser brave-browser microsoft-edge; do
          if command -v "$browser" >/dev/null 2>&1; then
            "$browser" "$url" >/dev/null 2>&1 & return 0
          fi
        done
      else
        if command -v firefox >/dev/null 2>&1; then
          firefox "$url" >/dev/null 2>&1 & return 0
        fi
      fi
      ;;
  esac
  echo "Open this page in the browser manually: $url"
}

case "$BROWSER" in
  all)
    prepare_chromium
    prepare_firefox
    open_page "chrome://extensions" chromium
    open_page "about:addons" firefox
    ;;
  chromium|chrome)
    prepare_chromium
    open_page "chrome://extensions" chromium
    ;;
  firefox)
    prepare_firefox
    open_page "about:addons" firefox
    ;;
esac

echo
echo "Done. Badge ON means the next Flow page load will be patched."
