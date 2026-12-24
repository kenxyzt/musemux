# MuseMux vs other Muse Hubs — ecosystem map & borrowed ideas

_Data checked 21 December 2026 via the GitHub API._

The ecosystem around muse.ai (Meta Muse) is busy: dozens of `muse2api` / `muse-hub` forks and spin-offs, from pure
protocol gateways to multi-agent workspaces. This document records where our MuseMux sits, who excels at what, and which
ideas we borrowed.

## Map of the players

| Repo | ★ | Shape | Focus | Maturity |
|---|---:|---|---|---|
| **MuseMux (this repo)** | – | Electron desktop (Windows) | manual multi-account cockpit + local API gateway | v0.14.0, bilingual UI + MCP 4 tools + Batch overrides/replay + request log UI + in-app guide + history compare + Tailscale + auto-update + split view + themes + tray/startup (Windows) |
| [czg86389-hub/muse2api](https://github.com/czg86389-hub/muse2api) | 2,531 | Python FastAPI + Docker | most popular multimodal gateway: chat, image, video (Muse Image 2 / Video 2), rotation pool, 48-hour keepalive + One-Tap | v1.6.17, releases almost daily |
| [www222fff/muse2api](https://github.com/www222fff/muse2api) | 498 | Python FastAPI async | gateway with `MuseDriver` (mock / browser-CDP / protocol slot), account pool + failover | v0.1 framework |
| [nikships/muse-cli](https://github.com/nikships/muse-cli) | 252 | Python CLI | Noise-XX protocol library + CLI with 457 methods, raw material for many projects | v0.3.x, active |
| [lichao199208/muse2api](https://github.com/lichao199208/muse2api) | 138 | Python FastAPI | pure protocol gateway (Noise WS) + auto-register accounts from email + admin console | active |
| [Mengv0320/muse-hub](https://github.com/Mengv0320/muse-hub) | 73 | Docker: FastAPI + Vue | agent team workspace: group chat, task board, SOUL file, live VM takeover (noVNC) | community |
| [zhehe0102-creator/muse-hub](https://github.com/zhehe0102-creator/muse-hub) | 0 | macOS (Swift) / Windows (WebView2) / iPad / Android / PWA / Cloudflare D1 | the biggest one: anti-detect, headless auto-login, 3-way sync, film studio, multimodal gateway | v2.6.0, 12.6 MB, 5 languages |
| [TriTue2011/muse2api](https://github.com/TriTue2011/muse2api) | 1 | Python | official Model API gateway (Muse Spark), since replaced by a web-protocol version | archived |

Other satellites: `ePlus-DEV/muse-invite-hub` (invite codes), `Atlas-Agents-Hub/muse-hub` (skills pack), `huwanbin/Muse-Canvas`
(Muse2API + canvas), `ai-deal-radar/muse-pool-hub` (invite pool), a few other `muse2api` forks (Go/JS/VI).

## Feature comparison

| Dimension | **MuseMux (us)** | Mengv0320 | zhehe | czg86389 | www222fff / lichao |
|---|---|---|---|---|---|
| Account isolation | ✅ Electron partition per account | Chromium profile per agent | ✅ + full fingerprint | session pool | session pool |
| 2FA login | manual once + live TOTP | cloud browser + renewal | headless auto, multi-language | cookie import + One-Tap 30/90 days | auto-register via email |
| Auto re-login | ⚠️ password→password→TOTP (asks for an email code/passkey → alert); button in Edit akun + automatic on logout; partially tested | ✅ | ✅ | ✅ 48-hour lease | ✅ |
| Quota | ✅ automated Settings → Usage dialog (plan, % used, reset, extra tokens) — tested on a real account | quota center | cookie lifecycle dashboard | – | periodic checks |
| Proxy | per account (http/socks5) + global default + test | per account | + `{account}` template + chained | per account | per account |
| Anti-detect | ❌ (UA sanitized only) | separate profiles | ✅ UA/TZ/WebGL/canvas/WebRTC | – | – |
| API gateway | ✅ actually works: keys, `/v1/models`, `/v1/chat/completions`, SSE (+ping), safety scheduler + queue (15 s) + account failover, 9 automated tests (`npm run test:gateway`); `muse-web` transport (muse.ai thread automation + auto-wake VM) — tested on a real account | ✅ + MCP + HTTP bridge | ✅ multimodal + sub-keys | ✅ chat (TTFB 2–3 s), image edit, video 4–30 s | ✅ chat (+media in lichao) |
| Media gen | ❌ | image/video | ✅ complete | ✅ + Muse Image/Video 2 | ✅ |
| Agent automation | ❌ | ✅ group chat, task board, SOUL, roles | film studio, AI director, canvas | – | – |
| Live VM takeover | ❌ | ✅ noVNC | – | – | – |
| Multi-device / sync | local only | mobile web | ✅ D1 3-way sync | – | – |
| Alerts | ❌ | ✅ Bark/Feishu/webhook | ✅ | – | ✅ admin console |
| Runs on | Node/Electron, no server | Docker + Chromium stack | every platform | Python/Docker | Python |

## Where we honestly stand

- **The gap we fill**: a desktop app meant to be *used by hand* — one manual login per account, instant account switching, TOTP, notes,
  plus a local API key for bots. All the other projects are servers/pools: accounts handled by a machine, not used manually.
- **Ahead**: simple (no Docker/Python), local (`127.0.0.1`), safety-first (spacing + hourly limit + cooldown + skipping the account that's
  currently open + per-account toggle), our own code, easy to change.
- **Behind**: real transport, auto re-login, fingerprint, media gen, a real quota parser, sync, alerts, CI/tests, packaging.

## Ideas borrowed (and from whom)

| Idea | Stolen from | Status in ours |
|---|---|---|
| Abstract transport driver (`mock` / `web-session` / `protocol`) | www222fff (`MuseDriver`) | ✅ `MuseTransport` exists (mock + null) — only the real driver is missing |
| Cooldown-based scheduler + per-account limits + failover | www222fff, czg86389 | ✅ working (30 min cooldown, 30 req/hour, 1 in-flight, 429 + `Retry-After`) |
| Quota-aware routing (prefer the least-used quota) | zhehe | ✅ in place (uses quota snapshots; accuracy awaits the real parser) |
| "Allowed to be used by the API" toggle per account | zhehe (`allow_api`) | ✅ in place |
| API keys copied / rotated from the UI | zhehe, czg86389 | ✅ in place (stored encrypted) |
| Portable passphrase-encrypted vault (moving PCs) | zhehe (vault) | ✅ this batch (`Export/Import vault…`, scrypt + AES-256-GCM) |
| Automatic daily backup | common practice | ✅ this batch (`backups/vault-YYYY-MM-DD.json`, last 8 files) |
| Remember last URL per account | zhehe, Mengv (session/thread) | ✅ this batch |
| CI (typecheck + build) | zhehe (CI badge) | ✅ this batch (GitHub Actions) |
| Web-session transport (`muse-web`) | www222fff (`MuseDriver`) | ✅ tested on a real account (non-stream 8.9 s; SSE 9.1 s; auto-wake VM) |
| Noise protocol transport | lichao, czg86389, nikships | ⏳ if web-session feels slow |
| Auto re-login (password + TOTP) | zhehe, czg86389 | ✅ login automation + logout hook + alerts; cookie expiry check not yet |
| Real quota parser (Settings → General → Usage) | Mengv (quota center), zhehe | ✅ tested on a real account (Free plan, % used, reset date, extra tokens) + quota history + trend chart & full prediction (Edit akun) |
| Webhook alerts (Discord/Slack/generic) | Mengv, zhehe | ✅ logout / quota ≥ 90% / gateway cooldown; Tes button |
| Health dashboard (login, cookie lifetime, usage/hour) | – (our own idea) | ✅ Pengaturan → Kesehatan: per-account cookie expiry + usage per account & per key |
| Thread reuse mode (1 thread per account) | zhehe, Mengv | ✅ option in Pengaturan + reset |
| Sub-key per bot + per-key limit/usage | zhehe | ✅ many keys per bot: req/hour limit, counter, Copy/Ganti kunci/Hapus, `429 key_rate_limited`, `keyLabel` in the log (no prompt content) |
| Light per-account fingerprint | zhehe (heavy version) | ⏳ P1 |
| MCP server on top of the gateway | Mengv | ✅ `mcp/musemux-mcp.mjs` (stdio JSON-RPC, tool `muse_ask`) + `tests/mcp.test.mjs` |
| Split view of 2 accounts, quick switcher | – (our own idea) | 🟡 quick switcher `Ctrl+K` ✅, tray + `Ctrl+Alt+M` ✅; split view + login-count badge not yet |
| Image input (vision) | – (Muse web already has Attach file) | ✅ gateway content parts `image_url` (data URL / http, max 4) + MCP `images[]`; attachment via the composer's `input[type=file]` (CDP); tested on a real account (house/sun/hill scene critiqued accurately) |
| Panel / Best-of-N (1 prompt + images → several accounts) | – (our own idea) | ✅ `POST /v1/panel` (2–4 accounts, ordered `answers` + ok/error, defaults to all logged-in accounts, `system?`); 2 unit tests; great for scene critique (compare 2–4 Muse critiques) |
| Scheduled auto quota checks + Windows desktop notifications | – (our own idea) | ✅ on by default every 6 hours (1–24 hours, can be off), Windows toast for logout/relogin/cooldown/quota ≥90%; Pengaturan → Otomatis & notifikasi |
| Pin + drag account order, card sparkline, dynamic title | – (our own idea) | ✅ `pinned` + reorder saved in the vault, sidebar drag-and-drop, 38×12 SVG sparkline (24 points), title `<account> — MuseMux` |
| Muse character avatars | – (Muse web) | ✅ official `hatch-avatar` mascot on account cards, Ruang Grup, quick switcher + color ring per account |
| Rename → MuseMux + data migration | – | ✅ `migrate.ts` (copy `%APPDATA%\MuseHub` → `MuseMux`), `MUSEMUX_*` env + `MUSEHUB_*` fallback, repo `kenxyzt/musemux`, MIT, v0.2.0 |
| Panel Best-of-N UI + Taste presets + image compression + Markdown export | – (our own idea) | ✅ PanelModal (live per account, copy/copy all/export .md), `taste` in chat+panel+MCP, `optimizeImage` (1600px JPEG q85), Ruang Grup can attach images, .md export (v0.3.0) |
| Per-key daily limit + 24-hour chart + pool control (manual/quota reserve) | – (our own idea) | ✅ `dailyLimit` → 429 `key_daily_limited` + notification, `usage24` 24 buckets in Kesehatan, `reservedManual` per account, `reservePct` 0–90 in pickAccount |
| Undo delete account, taskbar badge, `?` shortcut list | – (our own idea) | ✅ 60 s Undo toast, overlay dot when any account is logged out, ShortcutsModal (11 rows, `?` button) |
| Panel Judge (judge account scores/winner) | – (our own idea) | ✅ `judge: true/"account"` on `/v1/panel` + checkbox/select & Juri card in PanelModal, included in Export .md (v0.4.0) |
| Persistent 7/30-day daily stats + `GET /v1/usage` | – (our own idea) | ✅ `usageDaily` in the vault + per-key daily counters survive restarts, 7/30-day chart in Kesehatan, usage endpoint for bots |
| example-bot integration | – | ✅ `musemux` provider in the bot + UI hint + docs `EXAMPLE-BOT.md` + `check.mjs` |
| Media gen (image/video) | czg86389, zhehe | ⏳ P3 |
| Multi-device sync | zhehe (D1) | ⏳ P3 (thin version: panel via cloudflared) |
| Group chat / task board / SOUL | Mengv | ✅ Ruang Grup (turn-based discussion between Muse accounts, 1–6 participants, 1–4 rounds, summary, Stop; UI + `POST /v1/groupchat`); task board/SOUL skipped |
| Film studio / AI director | zhehe | ❌ skipped for now |
| Auto-register accounts | lichao | ❌ don't (highest ban risk) |

See [ROADMAP.md](./ROADMAP.md) for the work order + details.
