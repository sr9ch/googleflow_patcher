# Flow Local Patcher

[![Build](https://github.com/sr9ch/googleflow_patcher/actions/workflows/build.yml/badge.svg)](https://github.com/sr9ch/googleflow_patcher/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/sr9ch/googleflow_patcher)](https://github.com/sr9ch/googleflow_patcher/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A small browser extension for **local patching of the Google Flow frontend**. When Flow's frontend decides that the current session is in an unsupported country and redirects to `/unsupported-country`, the extension patches that client-side route guard in the downloaded JavaScript bundle and lets the page continue loading.

It is available for **Chrome/Chromium** and **Firefox**, and works on **Windows, macOS and Linux**.

> This is an unofficial local-development helper. It is not affiliated with Google. It does not bypass sign-in, payments, quotas or server-side access checks. Use it only with accounts and content you are allowed to access.

## What it does

- Watches the Flow frontend bundle loaded from `www.gstatic.com`.
- Applies a source patch to the bundle **in memory**, before the browser executes it.
- Replaces the single `/unsupported-country` redirect with a no-op (`return!0;`).
- Keeps a working fallback for older bundle shapes.
- Shows a badge with the current state and lets you turn the patch off with one click.
- Redirects a tab away from `/unsupported-country` if the page still ends up there.

The extension does **not** collect analytics, make external requests, or read page content. It only touches `flow.google.com` and the Flow bundle on `www.gstatic.com`.

## Supported browsers

| Browser | Version | Install |
| --- | --- | --- |
| Chrome, Chromium, Edge, Brave, Opera, Vivaldi | Chrome 96+ | Unpacked extension |
| Firefox Desktop | Firefox 142+ | Signed XPI (recommended) or temporary add-on |

The Firefox build uses `webRequest.filterResponseData`, which is Firefox-only. The Chromium build uses the `chrome.debugger` + Fetch API and is not available in Firefox.

## Install

### Chrome / Chromium

1. Download `flow-local-patcher-chromium-<version>.zip` from [Releases](https://github.com/sr9ch/googleflow_patcher/releases/latest) and unzip it.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the unzipped folder (the one containing `manifest.json`).
5. Open <https://flow.google.com/>. The extension icon should show **ON**.

Chrome does not allow a regular unpacked extension to be installed silently from the command line. The included installer prepares the folder and opens the extensions page for you.

### Firefox

1. Download `flow-local-patcher-firefox-<version>-signed.xpi` from [Releases](https://github.com/sr9ch/googleflow_patcher/releases/latest).
2. Open Firefox and drag the `.xpi` file into the browser window, or use **Add-ons and themes → gear → Install Add-on From File**.
3. Confirm the installation.
4. Open <https://flow.google.com/>. The toolbar icon should show **ON**.

The release XPI is signed by Mozilla AMO, so it installs permanently in Firefox Release. If you are testing an unsigned development build, use `about:debugging#/runtime/this-firefox → Load Temporary Add-on` and select `dist/firefox/manifest.json`; temporary add-ons disappear when Firefox closes.

### One-command installers

From a source checkout:

```bash
# Linux / macOS: prepare the Chromium folder and open the right pages
./install/install.sh

# only one browser
./install/install.sh --browser firefox
```

```powershell
# Windows PowerShell
.\install\install.ps1

# only Firefox
.\install\install.ps1 -Browser firefox
```

The installers copy the built extension to a stable user folder, open the browser's add-on page, and print the remaining click path. They do not modify browser profiles behind the browser's back.

## Usage

Click the toolbar icon to toggle the patch:

| Badge | Meaning |
| --- | --- |
| `ON` | Enabled and idle |
| `RUN` | Waiting for the Flow bundle |
| `OK` | Bundle patched successfully |
| `ERR` | The bundle changed or could not be patched; hover the icon for details |
| `OFF` | Disabled |

When the extension is enabled and you open Flow, it attaches to that tab, intercepts the next Flow bundle response and serves the patched copy. Reload the page after toggling if it was already open.

## Build from source

Requirements:

- Python 3.9+ (the build script has no third-party dependencies)
- Node.js 18+ (optional, used for syntax checks and tests)

```bash
git clone https://github.com/sr9ch/googleflow_patcher.git
cd googleflow_patcher

python3 scripts/build.py
node tests/patch.test.js
```

Output:

```text
dist/
├── chromium/                         # unpacked Chrome extension
├── firefox/                          # unpacked Firefox add-on
├── flow-local-patcher-chromium-1.0.zip
├── flow-local-patcher-firefox-1.0.xpi    # unsigned
└── SHA256SUMS
```

The ZIP/XPI files are deterministic: sorted entries and fixed 1980-01-01 timestamps, so repeated builds produce identical bytes for the same source.

### Firefox signing

A signed Firefox build is produced with the official Mozilla signing service:

```bash
export WEB_EXT_API_KEY="user:...:..."
export WEB_EXT_API_SECRET="..."
./platforms/firefox/sign.sh
```

The script builds the extension, runs `web-ext sign --channel=unlisted`, and writes:

```text
dist/flow-local-patcher-firefox-<version>-signed.xpi
```

See [docs/SIGNING.md](docs/SIGNING.md) for details, including how to verify the signature and how to rotate the add-on version.

## How it works

```text
Flow page
   │  loads https://www.gstatic.com/.../AiSandboxAngularFrontend.../m=_b
   ▼
Browser extension
   │  gets the response body before execution
   ▼
src/patch.js
   │  finds the /unsupported-country return statement
   │  replaces it with return!0;
   ▼
Browser executes the patched bundle
   │  no unsupported-country redirect
   ▼
Flow page continues to load
```

The shared `src/patch.js` tries three strategies in order:

1. **`route-redirect-v2`** — the current, preferred strategy. Finds the single quoted `/unsupported-country` literal, walks back to its `return`, walks forward to the end of that statement (quote/escape/bracket aware), and replaces the whole statement with `return!0;`.
2. **`route-guard-v1`** — the older `if (!call()) return ... "/unsupported-country"` guard. Replaced with `if (false)`.
3. **`known-field-accessor-v1`** — an even older shape that used field accessors `31` (region) and `32` (age). Replaced with `true`.

If none of the strategies match exactly once, the extension leaves the original bundle untouched and reports `ERR` instead of guessing. This is deliberate: a wrong patch would break the page.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Project layout

```text
.
├── src/patch.js                 # shared, platform-independent patch logic
├── platforms/
│   ├── chromium/                # MV3 manifest + debugger-based background
│   └── firefox/                 # MV3 manifest + webRequest-based background + sign.sh
├── assets/icons/                # SVG source and 16/32/48/128 PNGs
├── scripts/build.py             # validates and packages both platforms
├── tests/patch.test.js          # unit tests for the patch strategies
├── install/                     # Linux/macOS and Windows helpers
├── docs/                        # architecture, troubleshooting, signing
└── .github/workflows/build.yml  # CI on Linux, macOS and Windows
```

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Badge shows `ERR` | Hover the icon; the tooltip contains the strategy error. Flow probably changed its bundle. Open an issue with the error text. |
| Flow still redirects to `/unsupported-country` | Make sure only one copy of the extension is enabled, then reload the tab. The extension needs to be enabled before the bundle is requested. |
| Chrome shows “Debugger is attached” | Expected: the Chromium build uses the debugger API to read and replace the response body. It detaches after the bundle is handled. |
| Firefox says the add-on is not verified | Use the signed XPI from Releases. Unsigned builds only work as temporary add-ons or in Developer Edition/Nightly. |
| Nothing happens after install | Open `chrome://extensions` or `about:addons`, confirm the extension is enabled, then reload Flow. |
| Build fails on `node --check` | Install Node.js 18+ and rerun. The build uses Node only for syntax checks. |

More: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Privacy

- No telemetry, analytics, accounts or remote configuration.
- No network requests of its own.
- The Chromium build attaches `chrome.debugger` only to Flow tabs and only to read the Flow bundle response.
- The Firefox build filters only responses whose URL matches the Flow bundle on `www.gstatic.com`.
- The extension stores only its on/off state and the last error/status locally in browser storage.

## Security

Please report security issues privately via GitHub Security Advisories. See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 sr9ch

Google Flow is a trademark of Google LLC. This project is not endorsed by or affiliated with Google.
