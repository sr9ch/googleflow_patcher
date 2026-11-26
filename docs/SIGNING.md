# Signing the Firefox build

Firefox Release only installs add-ons signed by Mozilla. The signature is
produced by AMO's signing service; it cannot be created locally with a
self-signed certificate.

This project signs an **unlisted** add-on. The XPI is not published in the AMO
catalog, but AMO signs it and Firefox accepts it permanently.

## Prerequisites

- A Mozilla account with the AMO developer agreement accepted.
- AMO API credentials (JWT issuer and secret) from
  <https://addons.mozilla.org/developers/addon/api/key/>.
- Node.js 18+ (for `web-ext`) and Python 3.9+ (for the build).

The add-on ID is fixed in `platforms/firefox/manifest.json`:

```json
"id": "flow-local-patcher@kirillch11k.addons.mozilla.org"
```

Do not change it after the first signing. AMO treats a different ID as a new
add-on, and the old ID will keep receiving updates for the old listing.

## Set the credentials

Prefer environment variables in your shell, not a committed file:

```bash
export WEB_EXT_API_KEY="user:12345678:123"
export WEB_EXT_API_SECRET="<the secret shown once by AMO>"
```

`platforms/firefox/sign.sh` reads these two variables. `WEB_EXT_CHANNEL` is
optional and defaults to `unlisted`.

Never commit the key, the secret, `.env` files or a `web-ext` config containing
them. `.gitignore` already excludes common secret filenames, but that is not a
substitute for care.

## Bump the version

AMO signs one version at a time and rejects a duplicate version. Before each
signed release, update both manifests to the same new version:

```bash
# edit platforms/chromium/manifest.json and platforms/firefox/manifest.json
python3 scripts/build.py
```

## Run the signing script

```bash
./platforms/firefox/sign.sh
```

What it does:

1. Resolves the repository root.
2. Runs `python3 scripts/build.py`.
3. Reads the Firefox version from the manifest.
4. Clears `dist/signed`.
5. Runs:

   ```bash
   npx --yes web-ext@8 sign \
     --source-dir=dist/firefox \
     --artifacts-dir=dist/signed \
     --channel=unlisted \
     --api-key="$WEB_EXT_API_KEY" \
     --api-secret="$WEB_EXT_API_SECRET"
   ```

6. Copies the produced XPI to
   `dist/flow-local-patcher-firefox-<version>-signed.xpi`.
7. Prints its SHA-256.

The first submission creates the add-on; later submissions add a version. AMO's
automated review usually takes seconds to a few minutes. If the API returns
`403 Forbidden` for an existing add-on ID, the ID belongs to a different AMO
account. Either use the account that owns it or change the ID (and accept that
it becomes a new add-on).

## Verify the signature

A signed XPI contains `META-INF/`:

```bash
unzip -l dist/flow-local-patcher-firefox-1.0-signed.xpi
# META-INF/manifest.mf
# META-INF/mozilla.sf
# META-INF/mozilla.rsa
# META-INF/cose.manifest
# META-INF/cose.sig
```

Inspect the signer certificate:

```bash
unzip -p dist/flow-local-patcher-firefox-1.0-signed.xpi META-INF/mozilla.rsa > /tmp/mozilla.rsa
openssl pkcs7 -inform der -in /tmp/mozilla.rsa -print_certs -noout
```

The signer subject CN must equal the add-on ID, and the issuer chain must end at
Mozilla's add-on root (`root-ca-production-amo`). A self-signed certificate is
not accepted by Firefox Release.

## Install and check

1. Open Firefox → `about:addons` → gear → **Install Add-on From File**.
2. Select the signed XPI.
3. Confirm.
4. Open `about:debugging#/runtime/this-firefox` or `about:support` to confirm the
   add-on is enabled.

A fresh profile test can also copy the XPI into
`<profile>/extensions/<add-on-id>.xpi` before first start and inspect
`extensions.json` for `"signedState": 2` and `"active": true`.

## Release checklist

- [ ] Both manifests have the same new version.
- [ ] `CHANGELOG.md` has an entry for the version.
- [ ] `node tests/patch.test.js` passes.
- [ ] `python3 scripts/build.py` passes.
- [ ] `./platforms/firefox/sign.sh` succeeds.
- [ ] Signed XPI installs in a clean Firefox profile.
- [ ] `SHA256SUMS` includes the signed XPI.
- [ ] Commit, tag `v<version>`, push.
- [ ] Create a GitHub release and attach:
  - `flow-local-patcher-chromium-<version>.zip`
  - `flow-local-patcher-firefox-<version>-signed.xpi`
  - `SHA256SUMS`

## Revoking a leaked key

1. Go to the AMO API key page and revoke the key pair.
2. Create a new pair.
3. Update your local environment and any CI secret store.
4. If the secret was committed, remove it from the repository and rotate it;
   deleting the file in a new commit is not enough because Git history retains it.
