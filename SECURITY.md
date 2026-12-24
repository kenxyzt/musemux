# Security

MuseMux runs entirely on your machine; there is no MuseMux server or telemetry.

## How secrets are stored
- `%APPDATA%\MuseMux\vault.json` stores accounts, settings, panel history and API-key hashes.
- Passwords, 2FA secrets and gateway API keys are encrypted with Electron `safeStorage` (Windows DPAPI, tied to your Windows user). SOPS? No — plaintext is not written to disk.
- Gateway API keys are stored as hashes for verification; only the latest key can be copied back (encrypted secret blob, DPAPI).
- Exported `.mhvault` backups are encrypted with your passphrase (scrypt + AES-256-GCM).

## Network exposure
- The API gateway listens on `127.0.0.1` only (default port 8790). Do **not** expose it to the internet directly.
- For remote bots, use the Tailscale wizard (Settings → Tailscale) which serves the local gateway over your tailnet HTTPS, or a private tunnel/VPN.
- Webhook alert URLs and account traffic go to the endpoints you configure (Muse, your proxy, Discord/Slack webhook).

## Reporting a vulnerability
Please open a private security advisory on GitHub (Security tab → *Report a vulnerability*) or contact **@kenxyzt** on GitHub. Avoid posting exploit details in public issues.

## Out of scope
- Account bans or ToS enforcement by muse.ai / Meta — pooling accounts is your own risk (see README).
- Malware running as your Windows user (it can read your DPAPI secrets).
