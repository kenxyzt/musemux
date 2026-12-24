<p align="left"><img src="docs/logo.png" width="96" alt="MuseMux app icon"></p>

# MuseMux

**One desktop app for many [muse.ai](https://muse.ai) accounts — a safe account pool plus a local API gateway for bots.**

*App icon: “M Three Panels” — designed by Muse itself (through MuseMux).*

[![CI](https://github.com/kenxyzt/musemux/actions/workflows/ci.yml/badge.svg)](https://github.com/kenxyzt/musemux/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)](#)

![MuseMux — account sidebar](docs/screenshots/sidebar.png)

MuseMux merges many **Muse** accounts into a single window: every account gets its own browser session (separate cookies, tabs and logins), switching is instant, weekly quota for all of them is readable right in the sidebar, and the account pool can be used by bots or other projects through the **OpenAI-compatible API gateway** on `127.0.0.1:8790` — complete with **vision** (attach images), **Ruang Grup** (group chat), **Panel best-of-N**, and an **MCP server**.

> Electron 45 · electron-vite · React 19 · TypeScript · 100% local in `%APPDATA%\MuseMux` — no middleman server.
>
> **MuseMux** used to be called **MuseHub** (v0.1.x). Old data and logins are migrated automatically in one go.
>
> The app UI is bilingual: **Bahasa Indonesia** by default, **English** via **Pengaturan → Bahasa / Language** (**Settings → Language**). Quoted menu names below use the Indonesian labels (default), with English in parentheses where helpful.

## Table of contents

- [Why MuseMux?](#why-musemux)
- [Features](#features)
- [Running it](#running-it)
- [First run](#first-run)
- [API Gateway — usage examples for bots](#api-gateway--usage-examples-for-bots)
- [MCP server](#mcp-server-hermes--claude-code--codex)
- [Data & security](#data--security)
- [Structure](#structure)
- [Docs](#docs)
- [Risk notes](#risk-notes)

## Why MuseMux?

- 🔐 **A real browser session per account** — each account is a `WebContentsView` with its own Chromium partition (`persist:muse-<id>`), not just a stored token. Login, TOTP, per-account proxy, auto re-login.
- 🧠 **Not just chat** — **vision** (Muse sees images and critiques them; large images are compressed automatically), **Ruang Grup** (turn-based discussion between accounts, images allowed), **Panel Best-of-N** (1 prompt + images sent to 1–4 accounts at once, answer cards side by side, copy/Markdown export).
- 🎨 **Taste presets** — named system prompts (e.g. *Strict Art Director*) for Panel, Ruang Grup, or bots (`taste: "name"` in the gateway & MCP).
- ⚖️ **Panel Judge** — after every account has answered, 1 judge account (automatic / hand-picked) grades them all: scores, winner, reasoning, revision notes — included in copy and `.md` export.
- 🧩 **MCP tools+** — stdio MCP server now exposes **4 tools**: `muse_ask` (chat/vision), `muse_panel` (best-of-N + judge), `muse_groupchat` (round-robin discussion), `muse_usage` (key limits, pool, 24h usage, recent gateway request log).
- 🔁 **Replay batch** — batch history entries keep the original image path; click **Replay batch** in Panel history to reopen Batch scenes prefilled with that image, prompt and taste.
- 📜 **Gateway request log** — gateway keeps the last 50 requests (time, key label, endpoint chat/groupchat/panel, HTTP status, ok, ms); recent entries appear in `/v1/usage` (`requests`), in MCP `muse_usage`, and as a **Recent request log** table inside Settings → API Gateway (last 15).
- 🗂️ **Batch scene** — pick or **drag & drop** many scene images, or a whole folder (up to 40, 7MB each): one prompt + taste + optional Judge runs **sequentially per image**, with live answer cards, stop/cancel, per-image prompt/taste overrides, and a single combined Markdown export. Open it from the quick switcher (`Ctrl+K`) or the Panel header.
- 🕘 **Panel history & leaderboard** — every Panel/Batch run is archived in the vault (last 100, not in HTTP mode); reopen results, re-export `.md`, delete, **mark a winning answer** (auto-detected from the Judge verdict when possible), and see which account wins most often on the leaderboard. Search, favorites ★ and per-entry notes included. Everything is fully bilingual (ID/EN).
- 🖥️ **Split view** — pick any other account from the TopBar dropdown to see **2 accounts side by side** (left = active, right = split); **drag the amber divider to resize** (25–75%), **swap left/right** with one click, or choose *Split: off*. Navigations/clicks stay independent.
- 📖 **Quick guide in-app** — Settings includes a bilingual *Quick guide* page (7 collapsible steps: accounts/login, quotas & safety, Panel/Judge/Batch, Gateway curl, MCP config, Tailscale, backup & risk).
- 🧭 **Organized Settings** — Settings now has a **category sidebar + search** (Language, Theme & accent, Default proxy, API Gateway, Auto-update, Tailscale, Data, Health, Taste presets, Automation, Risk); clicking a category shows **only that page** (no scrolling through a long column), modal is 1260px wide. Search filters categories live.
- 👋 **First-run onboarding** — when the vault has no accounts yet, a welcome card lets you pick language / theme / accent, shows the 3-step flow, and jumps straight into **Add your first account** (or *Later*).
- 🎨 **Light/dark theme + accent colors** — Settings → *Theme & accent*: Dark (default) or Light, and 5 accents (Amber, Blue, Violet, Green, Pink) applied instantly across the whole UI and persisted in the vault.
- 🧰 **Tray & startup** — Settings → *Tray & startup*: **launch at Windows login** (starts hidden in tray) and **close button hides to tray** (quit from tray menu). Tray menu quick actions: Open MuseMux, **Check all quotas**, **Open Panel**, **Open Settings**, hide, quit (bilingual).
- 🆕 **What's new card** — after installing a new version, a dismissible corner card highlights the latest changes once per version.
- ⚖️ **Compare 2 archives** — in Panel history mark two entries with **Compare** to see them side by side (prompt, answers per account, judge, winner).
- 🔄 **Auto-update** — the installed app checks GitHub Releases for a newer version (6 s after launch, or via **Settings → Auto-update → Check for updates**), downloads it on demand with a progress bar, then **Install & restart**. Metadata (`latest.yml` + `.blockmap`) is uploaded with every release automatically. Auto-update only runs in the installed build (dev mode reports dev-only). The installer is still unsigned, so the initial SmartScreen prompt remains.
- 🛰️ **Tailscale wizard** — Settings → *Tailscale (bot access from outside)* checks your tailnet status, shows IP/DNS, one-click `tailscale serve --bg` for the gateway port, and copies the `https://…ts.net/v1` URL for remote bots. The gateway itself still binds to `127.0.0.1`.
- 🤖 **OpenAI-compatible + MCP** — a sub-key per bot (`mh_…`) with its own **req/hour & req/day limits**, queue + failover + cooldown (account safety), SSE streaming, OpenAI-shaped errors.
- 📊 **Quota & health** — manual or all-account quota checks, history + sparkline on the card, trend chart & prediction of when quota fills up, **scheduled automatic checks**, **Windows desktop notifications**, health dashboard + **gateway 24-hour chart & persistent 7/30-day daily history**.
- 🧩 **Bot integration** — the **MuseMux** provider is already wired into **example-bot** (Panel → AI → MuseMux), plus `GET /v1/usage` so a bot can check its own remaining limits — guide: [`docs/EXAMPLE-BOT.md`](docs/EXAMPLE-BOT.md).
- 🛡️ **Pool control** — **manual-only accounts** (excluded from the API) + **reserve X% of quota** for manual use; accounts whose used quota is ≥ (100−X)% are skipped by the API.
- 🪟 **A desktop app that's pleasant to use** — Muse character avatars, **pin + drag account order**, `Ctrl+K` quick switcher, tray + global shortcut `Ctrl+Alt+M`, **taskbar badge** (amber dot when an account is logged out), **Undo delete account**, **`?`** shortcut overlay, dynamic title bar.
- 🌐 **Bilingual UI (ID / EN)** — switch instantly in **Pengaturan → Bahasa / Language** (**Settings → Language**); every screen has an English translation, with Indonesian as the default.

## Features

<details open>
<summary><b>Accounts & sessions</b></summary>

- **Account vault** — name, email, password, 2FA secret (plain base32 or an `otpauth://` link), tags, notes, per-account proxy. Password & 2FA secret are encrypted with Windows DPAPI (Electron `safeStorage`).
- **Isolated session per account** — switching accounts doesn't reload (views are created lazily and kept alive). Login status is read from the `hatch_sess` cookie and updates automatically when the cookie changes.
- **Per-account proxy** — *Ikuti default global* / *Langsung* / *Custom* (`http(s)://`, `socks4/5://`, `user:pass@host:port` allowed), plus **Tes** to test the connection to muse.ai.
- **Login helper** — *Email*, *Sandi*, and 2FA code chips (live TOTP + countdown) in the top bar; click = copy. Handy for the one-time manual login in the account tab.
- **Auto re-login** — if the password (and TOTP) are saved, the app tries to log back in by itself as soon as the session reads as expired (max 1 attempt / 10 min per account; if Muse asks for an email code / passkey / captcha → stop + alert, no retry, so the account never gets locked).
- **Auto-recover the Muse page** — if muse.ai stalls on an empty shell (sleeping VM), the app wakes the VM + rebuilds the account view (same partition & cookies).
- **Persistence** — window size/position, last active account, last quota, and last URL per account.

</details>

<details open>
<summary><b>Quota, history & health</b></summary>

- **Quota check** — per account or *Cek semua kuota*: opens the `muse.ai` home in a hidden window using the account's session, opens **Settings → General → Usage**, reads plan/limit/reset/percentage (±2.6 s on a real account).
- **Quota history + chart** — every successful check is recorded (`quotaHistory`: 20 min dedupe, keep 60 days, max 240 points). **Edit akun** shows a trend chart + `rising/falling trend …/day · estimate full in ±N days`; the account card carries a small **sparkline**.
- **Scheduled automatic quota checks** — on by default every **6 hours** (1–24 hours / off in Pengaturan → *Otomatis & notifikasi* / Settings → Automation & notifications), only runs when at least one account is logged in. Fills the history by itself + alerts when quota ≥ 90%.
- **Windows desktop notifications** — toasts for important events: account logged out, re-login success/failure, account put on cooldown, quota ≥ 90%.
- **Health dashboard** — **Pengaturan → Kesehatan** (Settings → Health): login status, estimated lifetime of each account's `hatch_sess` cookie, last quota + reset, gateway usage per hour/total, cooldown status + last error, and usage for each API key.

</details>

<details open>
<summary><b>API Gateway (OpenAI-compatible)</b></summary>

Local server on `127.0.0.1` (default port **8790**), auth `Authorization: Bearer mh_…`

| Endpoint | Purpose |
|---|---|
| `GET /v1/models` | model list (`muse`) |
| `POST /v1/chat/completions` | chat + SSE streaming, **vision** (content parts `image_url`), `stream_options.include_usage` |
| `POST /v1/groupchat` | round-robin discussion between 1–6 accounts: `{ topic, accounts: [id\|label], rounds 1–4, summarize }` → `{ turns[], final, ms }` |
| `POST /v1/panel` | **Best-of-N**: the same prompt (+ images) to 1–4 accounts: `{ messages, accounts?, system?, taste?, judge?, judgeAccount? }` → `{ answers: [{ accountId, label, text, ms, ok, error? }], judge?, ms }` — `judge: true`/`"account-name"` = 1 judge account grades all answers (+1 request) |
| `GET /v1/usage` | Info about the key itself: `limits { hourlyLimit, dailyLimit, hourUsed, dayUsed, hourlyRemaining, dailyRemaining, limited, retryAfterSec }`, `pool { accounts, accountsLoggedIn, accountsAllowed }`, `usage24` — **not counted as a request**, still readable while the key is rate-limited |
| `GET /healthz` | gateway liveness check |

- **Per-bot API keys** — many `mh_…` keys: one key per bot, each key can get its own **req/hour & req/day limits** (`0` = unlimited), usage is tracked (total, per hour, today, last used), with **Copy / Ganti kunci** (the old key dies) / **Hapus**. Keys are stored encrypted + SHA-256 hash; hitting a limit → `429 key_rate_limited` / `429 key_daily_limited` + `Retry-After` (other bots unaffected, desktop notification sent).
- **Taste presets** — named system prompts in the vault (Pengaturan → *Taste preset*). Pick one in the Panel dropdown, or call it from a bot: `taste: "name"` on `/v1/chat/completions` & `/v1/panel` (MCP `muse_ask` takes `taste` too); not found → `400 taste_not_found`.
- **Pool control** — accounts can be flagged **Khusus manual** (excluded from the API); the gateway has a **quota reserve** `reservePct` (0–90%): accounts with used quota ≥ (100−X)% are skipped by the API so manual quota stays safe.
- **Image input / vision** — data URL / http, max 4 images/request, 44 MB body. Before upload, images >1.5 MB or with sides >1600px are **compressed automatically** (resize to 1600px + JPEG q85) so uploads are faster. Images are attached to the Muse composer's `input[type=file]` via CDP `DOM.setFileInputFiles` → wait for the thumbnail → send the prompt. Errors `400 invalid_image` / `502 attach_failed`.
- **Webhook alerts** (Discord/Slack/generic) — logout, re-login success/failure, quota ≥ 90%, cooldown; 5–30 min dedupe; *Tes* button.
- **Error codes** in OpenAI style: `401 invalid_api_key`, `400 invalid_request_error` / `invalid_image`, `413 payload_too_large`, `429 rate_limited` / `key_rate_limited`, `503 no_accounts`, `502 upstream_error`.

</details>

<details open>
<summary><b>Ruang Grup, Panel & MCP</b></summary>

- **Ruang Grup** — chat icon in the sidebar: type a topic, **attach images (optional, max 4)**, pick **1–6 accounts** as participants (click order = turn order), 1–4× rounds, **Rangkum di akhir** (summarize at the end) option, **Stop** button to abort. Live transcript; **Export .md** button. Each turn is 1 real Muse request through the gateway scheduler (images go along on every turn).
- **Panel / Best-of-N (UI + HTTP)** — panel icon in the sidebar / quick switcher / empty state: pick a **taste**, type the prompt, **drop images (max 4)**, pick **1–4 accounts**, tick **Juri** (+1 request; automatic or pick an account), run it. Answer cards appear one by one side by side (live via `panel` events), then the **Juri** card (scores, winner, reasoning, revisions), with **Copy per account / judge**, **Salin semua**, **Export .md**. HTTP: `POST /v1/panel` (`judge: true` / `"account"`; failed account → `ok:false`, all failed → 503).
- **example-bot integration** — the `musemux` provider lives in the bot repo at `bot/src/ai-copilot.js` (default `http://127.0.0.1:8790/v1` / env `MUSEMUX_URL`, model `muse`) + a hint in the panel UI; full steps + the check script `integrations/example-bot/check.mjs` are in [`docs/EXAMPLE-BOT.md`](docs/EXAMPLE-BOT.md).
- **MCP server (stdio)** — `mcp/musemux-mcp.mjs`, tool `muse_ask { prompt, system?, images?, taste? }` → gateway. Lets Hermes / Claude Code / Codex "ask Muse" through the account pool.

</details>

<details open>
<summary><b>UI / UX</b></summary>

- **Muse character avatars** — account cards, Ruang Grup participants/transcript, and the quick switcher use the official Muse mascot + a color ring per account.
- **Pin & drag account order** — card menu → *Sematkan ke atas* (pinned always on top), drag cards to reorder (saved in the vault).
- **Quick switcher `Ctrl+K`** — search accounts (label/email/tag) or actions (*Tambah akun baru*, *Buka Ruang Grup*, *Buka Pengaturan*; shown in English when the UI language is English); arrows ↑↓ + Enter, Esc closes — works even while focus is inside an account page.
- **Tray + global shortcut** — tooltip `MuseMux — X/Y login · gateway :8790/mati`; menu Buka / Sembunyikan ke tray / gateway status / Keluar; `Ctrl+Alt+M` hides/shows the window.
- **Dynamic title bar** — `<active account name> — MuseMux` in the title bar / taskbar.
- **Other shortcuts** — `Ctrl+1…9` switch account, `Ctrl+R` reload, `Alt+←/→` back/forward, `Ctrl+Enter` run Panel/Ruang Grup, **`?`** opens the shortcut list, `Esc` closes modals.
- **Undo delete account** — the toast after deleting has an **Undo** button (60 s); **amber dot badge on the taskbar icon** when any account is logged out.
- **Gateway 24-hour usage chart** — 24 hourly buckets in Pengaturan → Kesehatan (Settings → Health; runtime, since the app started) + **7/30-day daily history stored in the vault** (per-key `today` counters are persistent too, so daily limits don't reset when the app closes) + `GET /v1/usage` for bots.
- **Backup** — automatic daily backup to `backups/vault-YYYY-MM-DD.json` (rolling 8 files); **Export/Import vault** `.mhvault` encrypted with a passphrase (scrypt + AES-256-GCM) for moving to another PC.

</details>

## Running it

Prerequisites: Node 20+ (tested on Node 24), Windows 10/11.

**Installer** (easiest): grab `MuseMux-Setup-0.14.0.exe` from [**Releases**](https://github.com/kenxyzt/musemux/releases) / the *Build Installer* workflow artifact, or build it yourself:

```bash
git clone https://github.com/kenxyzt/musemux.git
cd musemux
npm install
npm run dist        # → dist\MuseMux-Setup-0.14.0.exe (NSIS x64, unsigned)
```

> The installer isn't code-signed yet: Windows SmartScreen will pop up on install → **More info → Run anyway**.

**Dev mode:**

```bash
npm install
npm run dev
```

If `electron.exe` hasn't been downloaded yet: `node node_modules/electron/install.js`.

```bash
npm run build       # bundle to out/
npm start           # run the build (electron-vite preview)
npm run typecheck   # tsc --noEmit
npm test            # unit tests: gateway 19, vaultfile 7, totp 4, mcp 3, groupchat 4, migrate 2 (39 tests)
npm run test:e2e    # Electron e2e (Playwright _electron)
```

**Upgrading from MuseHub (v0.1.x):** data (vault, backups, partitions/sessions) is copied once automatically from `%APPDATA%\MuseHub` → `%APPDATA%\MuseMux` on first launch. The old `MUSEHUB_*` env vars are still accepted as a fallback; the new names are `MUSEMUX_*`.

## First run

1. Click **Tambah** → fill in the name, Muse email, password, 2FA secret (optional), proxy if the account needs a foreign IP.
2. Click the account card → the muse.ai page opens in the right-hand panel. Log in there; the **Email / Sandi / 2FA** chips in the top-right corner are there to copy from.
3. Once login succeeds, a green dot appears on the card. Click **Cek kuota** to pull the weekly percentage.
4. For bots: **Pengaturan → API Gateway** (**Settings → API Gateway**) → turn it on → **Kunci API per bot** → `+ Buat kunci`, set the req/hour limit, copy the `mh_…`.
5. Optional: switch the app language in **Pengaturan → Bahasa / Language** (**Settings → Language**) — Indonesian (default) or English.

## API Gateway — usage examples for bots

```python
from openai import OpenAI
client = OpenAI(base_url="http://127.0.0.1:8790/v1", api_key="mh_…")
r = client.chat.completions.create(model="muse", messages=[{"role": "user", "content": "hello"}])
print(r.choices[0].message.content)
```

**With images (vision)** — turn a local file into a data URL:

```python
import base64
b64 = base64.b64encode(open("scene.png", "rb").read()).decode()
r = client.chat.completions.create(model="muse", messages=[
    {"role": "system", "content": "You are an art director. Judge composition, lighting, anatomy, consistency. Give concrete revisions."},
    {"role": "user", "content": [
        {"type": "text", "text": "Critique this scene for revision."},
        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
    ]},
])
```

**Panel / Best-of-N** (the same images + taste to several accounts):

```bash
curl -s http://127.0.0.1:8790/v1/panel \
  -H "Authorization: Bearer mh_…" -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":[{"type":"text","text":"Critique this scene"},{"type":"image_url","image_url":{"url":"data:image/png;base64,…"}}]}],"accounts":["Account A","Account B"]}'
# → {"object":"panel","answers":[{"accountId":"…","label":"Account A","text":"…","ms":13000,"ok":true},…],"ms":…}
```

**Ruang Grup**:

```bash
curl -s http://127.0.0.1:8790/v1/groupchat \
  -H "Authorization: Bearer mh_…" -H "Content-Type: application/json" \
  -d '{"topic":"Content ideas for this week","accounts":["Account A","Account B"],"rounds":2,"summarize":true}'
```

**Access from another device / VPS** (still encrypted):

```bash
tailscale serve --bg 8790     # → https://<device>.<tailnet>.ts.net/v1
```

The gateway only listens on `127.0.0.1`; don't expose it raw to the internet without a tunnel/HTTPS.

## MCP server (Hermes / Claude Code / Codex)

`mcp/musemux-mcp.mjs` — a dependency-free MCP stdio server. Tool: `muse_ask { prompt, system?, images? }` (`images` = array of data URL / http image URLs, max 4).

```bash
MUSEMUX_KEY=mh_… node mcp/musemux-mcp.mjs --selftest      # check that env is read
```

Env: `MUSEMUX_KEY` (required), `MUSEMUX_URL` (default `http://127.0.0.1:8790/v1`), `MUSEMUX_MODEL` (default `muse`), `MUSEMUX_TIMEOUT_MS`. (`MUSEHUB_*` is still accepted.)

- **Claude Code:** `claude mcp add musemux -e MUSEMUX_KEY=mh_… -- node C:\path	o\musemux\mcp\musemux-mcp.mjs`
- **JSON client (Hermes etc.):**
  ```json
  { "mcpServers": { "musemux": { "command": "node", "args": ["C:\path\to\musemux\mcp\musemux-mcp.mjs"], "env": { "MUSEMUX_KEY": "mh_…" } } } }
  ```

## Data & security

- Everything is local in `%APPDATA%\MuseMux\`: `vault.json` (accounts + settings), `backups\`, and `Partitions\` (cookies/localStorage for each account). Open it from **Pengaturan → Buka folder data**.
- Passwords & 2FA secrets are never stored in plaintext (DPAPI via `safeStorage`).
- The renderer/UI never holds secrets: copying email/password/2FA and computing TOTP all happen in the main process.
- `.mhvault` export files contain passwords + 2FA secrets (decrypted from DPAPI and re-encrypted with the passphrase). Keep the file and the passphrase separate.
- Env vars for dev/debugging:
  - `MUSEMUX_DATA_DIR=<folder>` — use a different data folder (browser partitions follow), handy for demos/tests.
  - `MUSEMUX_DEBUG_PORT=9222` — open CDP (`http://127.0.0.1:9222/json/list`) for UI & account view screenshots/eval.
  - `MUSEMUX_GATEWAY_MOCK=1` — mock transport for the gateway (dummy replies, never touches Muse accounts).
  - `MUSEMUX_VAULT_PATH=<file>` — skip the file dialog for vault export/import (for tests/CLI).

## Structure

```
src/main/       index.ts (lifecycle, window, IPC, tray, auto-quota check scheduler, notifications),
                vault.ts, vaultfile.ts, migrate.ts (MuseHub → MuseMux data migration),
                views.ts, quota.ts, gateway.ts (API gateway + scheduler + queue/failover + vision + panel),
                groupchat.ts, museweb.ts + museWebTransport.ts, relogin.ts, alerts.ts, proxy.ts, totp.ts
src/preload/    contextBridge → window.musemux
src/renderer/   React + TS: App.tsx, components/, assets/ (Muse avatar), styles.css
src/shared/     data types + API contracts
mcp/            musemux-mcp.mjs (MCP stdio server → gateway)
tests/          gateway, vaultfile, totp, mcp, groupchat, migrate (unit, node:test) + e2e.mjs (Playwright _electron)
scripts/        make-icon.mjs, release-public.mjs (clean public snapshot + release)
build/          icon.ico, icon.png
docs/           ROADMAP.md, COMPARISON.md, EXAMPLE-BOT.md, RELEASING.md, releases/, screenshots/
CHANGELOG.md, SECURITY.md, CONTRIBUTING.md, .github/ISSUE_TEMPLATE/
.github/        workflows/ci.yml, build-installer.yml
```

## Docs

- **[docs/ROADMAP.md](docs/ROADMAP.md)** — P0–P3 development order + what already works.
- **[docs/COMPARISON.md](docs/COMPARISON.md)** — map of the other Muse Hub projects + feature comparison table.
- **[docs/EXAMPLE-BOT.md](docs/EXAMPLE-BOT.md)** — wiring MuseMux into example-bot.
- **[docs/RELEASING.md](docs/RELEASING.md)** — how private dev commits become clean public releases.
- **[CHANGELOG.md](CHANGELOG.md)** · **[SECURITY.md](SECURITY.md)** · **[CONTRIBUTING.md](CONTRIBUTING.md)** — release history, threat model and dev rules.
- **[DESIGN.md](DESIGN.md)** — UI tokens & principles.

## Risk notes

Muse hasn't officially launched in Indonesia yet, and pooling many accounts to get around limits likely violates Meta's ToS → accounts can get banned. This app is a local tool, there is no middleman server. Use at your own risk.

## License

[MIT](LICENSE) © 2026 [kenxyzt](https://github.com/kenxyzt)
