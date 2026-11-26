# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/).

## [0.5.0] — 2026-11-26

First public repository release.

### Added

- Shared `src/patch.js` with the adaptive `route-redirect-v2` strategy.
- Chromium MV3 extension using `chrome.debugger` + Fetch response interception.
- Firefox MV3 extension using `webRequest.filterResponseData`.
- Deterministic build script for both platforms (`scripts/build.py`).
- Unit tests for all patch strategies (`tests/patch.test.js`).
- Cross-platform installers for Linux/macOS and Windows.
- Icons (SVG source and 16/32/48/128 PNGs).
- English and Russian documentation.
- CI build on Linux, macOS and Windows.

### Changed

- Unified both browser manifests at version `0.5.0` and the name `Flow Local Test`.
- Firefox add-on ID is `flow-local-test@kirillch11k.addons.mozilla.org`.
- Firefox builds are signed through AMO with `platforms/firefox/sign.sh`.

### Fixed

- Flow's new bundle shape contains two age guards, which broke the old
  “exactly one age guard” assumption. The new strategy patches the
  `/unsupported-country` return directly and no longer depends on the guard count.

## [0.4.0] — 2026-11-20

- Chromium: added `route-redirect-v2` and recovered from the Flow bundle change.
- Chromium: `ERR` badge now reports the failed strategy instead of silently passing through.

## [0.2.0] — 2026-11-20

- Firefox: ported the shared patcher and the new strategy.
- Firefox: changed the add-on ID to `flow-local-test@kirillch11k.addons.mozilla.org`.
- Firefox: AMO-signed unlisted XPI.

## [0.1.x] — 2026-11-19

- Initial local Chromium/Firefox prototypes using the field-accessor patch.
