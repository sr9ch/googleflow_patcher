# Troubleshooting

## First checks

1. Is the extension enabled? The badge should not say `OFF`.
2. Is only one copy installed? Two copies (for example an old unpacked build and
   a new release) can fight over the same debugger or response filter.
3. Reload the Flow tab after enabling the extension. The bundle must be requested
   while the extension is active.
4. Check the badge tooltip. `ERR` includes the strategy error.

## Chrome / Chromium

### “Debugger is attached” infobar

Expected. The Chromium build uses `chrome.debugger` to read the Flow bundle
response. It attaches when a Flow tab starts loading and detaches after the
bundle has been handled or the tab is closed.

If the infobar stays forever, close the tab or toggle the extension off and on.

### `ERR` badge

Hover the icon. Typical messages:

| Message | Meaning |
| --- | --- |
| `Adaptive route redirect was not found` | Flow changed the bundle; the `/unsupported-country` return is gone or moved. |
| `Adaptive route redirect was not unique` | More than one matching redirect was found. The extension refuses to guess. |
| `Route guard was not unique` | The old fallback matched a different number of guards. |
| `Known field accessor was not unique` | The legacy fallback no longer matches. |
| `Failed to read response body` | The debugger was detached, the tab closed, or Chrome refused the request. |

Open an issue with the exact message, the Chrome version, the Flow URL, and the
bundle URL from DevTools → Network (filter `m=_b`).

### “Could not load manifest” when loading unpacked

You selected the wrong folder. Select the folder that **directly contains**
`manifest.json`, not its parent. In a release ZIP the layout is:

```text
flow-local-patcher-chromium-1.0/
├── manifest.json
├── background.js
├── patch.js
└── icons/
```

Select `flow-local-patcher-chromium-1.0`, not the folder above it.

### Extension loads but Flow still redirects

- Check `chrome://extensions` for duplicates and disable the old one.
- Make sure the extension is enabled before the first Flow request.
- Hard-reload the tab (`Ctrl+Shift+R` / `Cmd+Shift+R`).
- Check that the bundle URL still matches `AiSandboxAngularFrontend` and ends
  with `/m=_b`. If Google renamed it, the extension will not intercept it.

## Firefox

### “This add-on could not be installed because it appears to be corrupt”

The XPI is unsigned or was modified after signing. Use the signed release XPI.
If you rebuilt the source, the unsigned `dist/flow-local-patcher-firefox-1.0.xpi`
will only work as a temporary add-on in `about:debugging`, or in Firefox
Developer Edition/Nightly with `xpinstall.signatures.required = false`.

### “This add-on is not verified”

Same cause: unsigned build in Firefox Release. Install the AMO-signed XPI.

### Temporary add-on disappears after restart

Expected. `about:debugging` add-ons are temporary by design. Install the signed
XPI for a permanent installation.

### `ERR` badge

Same meanings as Chromium, but the Firefox build reports errors through
`lastError` and the badge tooltip. The Firefox adapter buffers the entire bundle,
so a very slow connection can take longer before the badge changes.

## Flow-specific issues

### `/unsupported-country` redirect loop

The extension sends the tab back to `https://flow.google.com/` at most once per
15 seconds per tab. If Flow immediately redirects again, the patch did not apply
to the bundle that the page actually executed. Check:

- The bundle URL in DevTools → Network.
- The badge state (`ERR` means the patch failed).
- Whether another extension or a proxy is rewriting the response.

### Flow loads but some features fail

The patch only changes the unsupported-country return. If the page is broken in
other ways, disable the extension and compare. A Flow update may have changed
the code around the patched statement; open an issue with the bundle URL and the
exact error from the browser console.

### Age-restricted page

The extension does not bypass age verification, sign-in, payments or server-side
checks. It only removes the client-side unsupported-country redirect. If Flow
shows an age gate, that is a separate flow and is intentionally untouched.

## Collecting a useful report

Include:

- Browser and version (`chrome://version`, `about:support`).
- Extension version and badge state/tooltip.
- The Flow URL and the exact bundle URL (`m=_b`).
- Console errors (DevTools → Console).
- Whether other extensions are installed.
- Steps to reproduce.

Do not include cookies, tokens or account details.
