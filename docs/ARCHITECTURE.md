# Architecture

## Overview

The project ships one patch engine and two thin browser adapters.

```text
src/patch.js                  shared, no browser APIs
        │
        ├── platforms/chromium/background.js   chrome.debugger + Fetch
        └── platforms/firefox/background.js    webRequest.filterResponseData
```

`src/patch.js` is an IIFE that publishes:

```js
globalThis.FlowPatch = Object.freeze({
  patchSource(source) // -> { ok, source, strategy, error }
});
```

Both backgrounds load it before their own code starts. The patch engine knows
nothing about browsers, tabs, storage or badges, which keeps it testable in Node.

## Request flow

### Chromium

```text
webNavigation.onBeforeNavigate (Flow URL)
        │
        ▼
chrome.debugger.attach(tabId, "1.3")
Page.enable, Network.enable, Network.setCacheDisabled(true)
Fetch.enable(pattern: gstatic Flow bundle, resourceType: Script, stage: Response)
        │
        ▼
Fetch.requestPaused
        │
        ├── not the target URL -> Fetch.continueRequest
        │
        ▼
Fetch.getResponseBody (base64)
        │
        ▼
FlowPatch.patchSource(text)
        │
        ├── ok      -> Fetch.fulfillRequest(patched body, filtered headers)
        └── failure -> Fetch.continueRequest(original body), badge ERR
        │
        ▼
chrome.debugger.detach(tabId)
```

`Fetch.fulfillRequest` strips hop-by-hop and stale headers
(`content-encoding`, `content-length`, `etag`, `cache-control`, etc.) and sets a
fresh `Content-Length` plus `Cache-Control: no-store`. This avoids the browser
serving a mismatched cached response.

### Firefox

```text
browser.webRequest.onBeforeRequest (gstatic Flow bundle, blocking)
        │
        ▼
filterResponseData(requestId)
        │
        ▼
collect chunks
        │
        ▼
TextDecoder -> FlowPatch.patchSource -> TextEncoder
        │
        ├── ok      -> write patched bytes
        └── failure -> write original bytes, badge ERR
        │
        ▼
filter.close()
```

Firefox buffers the whole bundle before writing because the patch needs the
complete source to locate the return statement. The bundle is about 1.3 MB, so
this is acceptable for a single document load.

## Patch strategies

`patchSource` tries the strategies in order and returns as soon as one succeeds.
Each strategy must match **exactly once**. Multiple matches are treated as an
error rather than a guess.

### `route-redirect-v2` (current)

The current bundle contains:

```js
function d() {
  if (D()) return c();
  if (!r.isSuccess()) return new Vn(_.xC(g, "/age-restricted"));
  if (!r.Ma()) return new Vn(_.xC(g, "/unsupported-country"));
  if (!r.Na()) return new Vn(_.xC(g, "/age-restricted"));
  if (!B) return !0;
  ...
}
```

The strategy:

1. Finds the single quoted literal `/unsupported-country`.
2. Walks backwards to the nearest `return` keyword, stopping at statement
   boundaries (`;`, `{`, `}`) and respecting identifier boundaries.
3. Walks forwards to the end of that return statement, tracking quotes,
   escapes and bracket depth.
4. Replaces the entire statement with `return!0;`.
5. Verifies that no `/unsupported-country` literal remains.

The result for the snippet above:

```js
if (!r.Ma()) return!0;
```

This strategy does not care how many age guards exist, which is what broke the
previous field-accessor approach when Google added a second age check.

### `route-guard-v1` (fallback)

Matches the older shape:

```js
if (!<call>()) return new <Ctor>(<router>.createUrlTree("/unsupported-country"));
```

with exactly one country guard and one age guard. It replaces the country guard
condition with `false`.

### `known-field-accessor-v1` (legacy)

Matches bundles that gate access through field accessors:

```js
_.uu(a, 31) // region
_.uu(a, 32) // age
```

It requires exactly one occurrence of each and replaces the region accessor
with `true`. This is kept only for old cached bundles; it is not expected to
match current Flow builds.

## State and badges

Both adapters keep a small state machine per tab:

```text
OFF ──toggle──> ON ──navigation──> RUN ──success──> OK ──2.5s──> ON
                                   └──failure──> ERR
ERR ──toggle/reload──> ON
```

Storage keys:

| Key | Meaning |
| --- | --- |
| `enabled` | User toggle, default `true` |
| `lastError` | Last patch error, or `null` |
| `lastPatchStrategy` | Strategy that last succeeded |
| `lastPatchedUrl` | Bundle URL that was patched |
| `lastPatchedAt` | ISO timestamp of the last successful patch |

The badge is intentionally small. Detailed errors go into the action title
(tooltip), truncated to roughly 250 characters.

## Failure handling

- If the bundle cannot be fetched, decoded or patched, the original response is
  restored and the badge shows `ERR`.
- If a tab navigates away while a debugger session is active, the session is
  detached and its timers are cleared.
- Restored or discarded tabs are queued and resumed when the tab becomes active
  again.
- Redirects to `/unsupported-country` are sent back to the Flow home page with a
  15-second per-tab cooldown, so a broken Flow build cannot create an infinite
  redirect loop.
- The extension never edits a cached file on disk; the patch exists only in the
  response served to that tab.

## Permissions rationale

| Platform | Permission | Why |
| --- | --- | --- |
| Chromium | `debugger` | Read and replace the response body through the DevTools protocol |
| Chromium | `tabs` | Find Flow tabs and update their URLs |
| Chromium | `webNavigation` | Start intercepting before the bundle request |
| Chromium | `storage` | Persist the toggle and status |
| Firefox | `webRequest`, `webRequestBlocking` | Intercept the bundle request |
| Firefox | `webRequestFilterResponse` | Read and replace the response body |
| Firefox | `tabs` | Find Flow tabs and update their URLs |
| Firefox | `storage` | Persist the toggle and status |
| Firefox | `activeTab` | User-initiated access to the active Flow tab |
| Both | host permissions for `flow.google.com`, `www.gstatic.com` | Limit all work to Flow |

No permission is requested for other sites, clipboard, downloads, cookies,
history or bookmarks.

## Build and release

`scripts/build.py`:

1. Loads and validates both manifests.
2. Checks that versions match and required fields exist.
3. Runs `node --check` on all JavaScript when Node is available.
4. Copies only runtime files into `dist/chromium` and `dist/firefox`.
5. Writes deterministic ZIPs (sorted entries, fixed timestamp).
6. Writes `dist/SHA256SUMS`.

Firefox signing is a separate step because it needs AMO credentials and produces
a new artifact. See [SIGNING.md](SIGNING.md).

## Versioning

The two manifests share one version. A release is cut by:

1. Bumping `version` in both manifests.
2. Updating `CHANGELOG.md`.
3. Running tests and the build.
4. Signing Firefox.
5. Committing, tagging `v<version>`, pushing, and creating a GitHub release with
   the ZIP, XPI and `SHA256SUMS`.

The Firefox add-on ID must never change after the first AMO signing; AMO treats
a new ID as a different add-on.
