# Code signing (Windows)

Right now MuseMux releases are **unsigned** — Windows SmartScreen may show *“Windows protected your PC”* the first time; choose **More info → Run anyway**. This file describes how signing will be enabled once a certificate exists.

## What you need
Windows Authenticode code signing still requires a certificate from a trusted CA:
- **OV code signing certificate** (PFX/P12) — SmartScreen reputation builds over time.
- **EV code signing certificate** (hardware token / cloud HSM) — immediate SmartScreen reputation; needs a physical token or CA cloud signing.
- **Azure Trusted Signing** (Microsoft) — subscription + identity validation, signs via cloud API.

There is **no certificate in this repo or on the current dev machine**, so `npm run dist` keeps producing an unsigned installer.

## With a PFX/P12 certificate (electron-builder built-in)
electron-builder automatically signs Windows builds when these env vars are set:

```bash
export CSC_LINK="/path/to/cert.pfx"        # path or base64 of the .pfx
export CSC_KEY_PASSWORD="pfx-password"
npm run dist
```

On GitHub Actions, add repository secrets:
- `CSC_LINK` — base64 of the `.pfx` (e.g. `base64 -w0 cert.pfx`), or a URL
- `CSC_KEY_PASSWORD` — its password

`.github/workflows/build-installer.yml` already passes both secrets into the build step; if the secrets are empty the build stays unsigned. Consider requiring a tag/manual approval before exposing signing secrets to a workflow.

Verify a signed installer:

```powershell
Get-AuthenticodeSignature .\dist\MuseMux-Setup-<version>.exe | Format-List Status,SignerCertificate
```

## Optional timestamp server
electron-builder uses a timestamp server by default; you can pin one via config if your CA requires it. Keep the certificate and password out of git — only in local env vars or GitHub secrets.

## Notes
- Auto-update (`electron-updater`) works with an unsigned installer, but the publisher name in the UAC/SmartScreen prompt changes only once signed.
- The `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` env in CI avoids picking up stray certificates on the runner; explicit `CSC_LINK` still signs.
