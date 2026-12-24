# Changelog

All notable changes to MuseMux. Format loosely follows [Keep a Changelog](https://keepachangelog.com/); versions follow the installer releases on [GitHub Releases](https://github.com/kenxyzt/musemux/releases).

## [0.14.0] — 2026-12-24
### Added
- **Per-image Batch overrides**: sliders button on each image row opens a custom prompt textarea + taste selector; sent as `overrides[path]` to `batch:start` and used for that scene's system prompt & history.
- **Gateway request log UI**: `GatewayLog` component in Settings → API Gateway lists last 15 requests (time, endpoint, key label, status, ms).
- **Quick guide in-app**: `HelpSection` page in Settings with 7 collapsible bilingual steps (login, quotas/safety, Panel/Batch, Gateway curl, MCP config, Tailscale, backup/risk).
- **Logic tests**: `tests/logic.test.mjs` covers `errorL10n` static/dynamic translations and `detectWinner` (ID/EN verdicts).
### Improved
- Light theme polish (settings nav active, What's New/onboarding/compare cards, gw log), split divider grip; `GatewayLog` & `HelpSection` extracted out of SettingsModal.

## [0.13.0] — 2026-12-24
### Added
- **MCP tools+**: `muse_panel` (best-of-N + judge), `muse_groupchat` (round-robin + images), `muse_usage` (key limits/pool/usage/recent requests) alongside `muse_ask`.
- **Gateway request log**: last 50 requests (time, key label, endpoint chat/groupchat/panel, status, ok, ms) in gateway runtime; latest 10 exposed in `/v1/usage` (`requests`) and `/stats`.
- **Replay batch**: batch history stores `scenePath`; "Replay batch" button reopens Batch modal prefilled with that image, prompt & taste.

## [0.12.0] — 2026-12-24
### Added
- **Tray & startup settings**: launch at Windows login (`app.setLoginItemSettings` with `--hidden`), close button hides to tray instead of quitting (real quit via tray menu); tray menu quick actions (Check all quotas, Open Panel, Open Settings) with bilingual labels + `tray:action` IPC.
- **What's new card**: once-per-version dismissible corner card (localStorage keyed by version) summarizing latest changes.
- **Compare 2 Panel history archives**: mark two entries → side-by-side comparison (prompt, answers, judge, winner) in History modal.

## [0.11.1] — 2026-12-24
### Fixed
- **Settings categories are now true pages** — clicking a category shows only that section (no scroll-to-section); active category highlighted; search filters the category list and jumps to the first match; content pane resets scroll on switch.
- **Settings modal widened** to `min(1260px, 96vw)` (overrides the old 580px max-width), nav 240px, content max-width 860px.

## [0.11.0] — 2026-12-24
### Added
- **Settings category sidebar + live search**: sticky left nav generated from sections, search filters sections by content; wider modal (1000px) with scrollable content pane. Fixes the endless single-column scroll.
- **Split view+**: drag the amber divider to resize (ratio 0.25–0.75, persisted at runtime via `view:splitRatio`), swap left/right accounts button in TopBar, 6px gap, divider hidden when split off.
- **Batch drag & drop**: drop image files onto the Batch modal (`webUtils.getPathForFile` via preload `batchPathForFile`), capped at 40, visual drop target.
- **First-run onboarding card**: when no accounts exist (and not dismissed via `localStorage`), welcome card with language/theme/accent quick picks, 3-step intro, Add-first-account / Later buttons.

## [0.10.1] — 2026-12-24
### Changed
- **Windows-only for now**: removed the experimental macOS/Linux electron-builder targets, their npm scripts, and `.github/workflows/build-other-os.yml` (kept out of the public repo until they can actually be tested). `build/icon-512.png` dropped.
- **Settings polish**: modal title now reads *Appearance, proxy & gateway* (was misleading “Proxy & data”); small `MuseMux v<version> · Windows` footer.
- **Code-signing plumbing** documented in `docs/SIGNING.md`; installer workflow reads optional `CSC_LINK` / `CSC_KEY_PASSWORD` secrets (installer remains unsigned until a certificate is supplied).

## [0.10.0] — 2026-12-24
### Added
- **Cross-platform build groundwork**: electron-builder `mac` (dmg/zip, x64+arm64) and `linux` (AppImage/deb) targets using 512px icon (`build/icon-512.png`); `npm run dist:linux` / `npm run dist:mac`; manual GitHub Actions workflow `build-other-os.yml` (ubuntu + macos runners).
- Windows-only `setAppUserModelId` guarded for other platforms.
### Improved
- **Light theme polish**: stronger contrast for ghost/disabled/primary buttons, chips, account tiles, code blocks in light mode.

## [0.9.0] — 2026-12-24
### Added
- **Light / dark theme + 5 accent colors** (Amber, Blue, Violet, Green, Pink) in Settings → *Theme & accent*; applied via `data-theme`/`data-accent` on `<html>`, persisted in vault settings (`theme`, `accent`), instant switch.
- **Split view (2 accounts side by side)**: TopBar dropdown picks a second account; ViewManager lays out active account (left) and split account (right) with a 2px gap, both keep independent sessions; clearing returns active to full width. `AppState.splitId`, IPC `view:split`, API `setSplit()`.
- Light-theme styling overrides for surfaces, modals, inputs, history/batch cards.

## [0.8.0] — 2026-12-24
### Added
- **Auto-update via GitHub Releases** (`electron-updater`): background check after launch + manual check in Settings → Auto-update, download with progress bar, Install & restart (auto-install on quit). Dev builds report dev-only. `build.publish` GitHub config + `latest.yml` / `.blockmap` assets uploaded by `npm run release:public`.
- Settings Auto-update section (bilingual ID/EN); `updater:status/check/download/install` IPC + `updater` live events.

## [0.7.0] — 2026-12-24
### Added
- **Tailscale wizard** in Settings: detects `tailscale` status, shows tailnet IP/DNS name, one-click `tailscale serve --bg` for the gateway port, copies the `https://…ts.net/v1` URL for remote bots.
- **Auto-winner detection**: the Judge verdict (`Pemenang: Jawaban N (label)` / `Winner: …`) is parsed automatically when saving Panel & Batch history, so the winning answer is pre-marked (manual override still works).
- **Panel history+**: search archive (prompt, scene, taste, account, note), filter All / Favorites / Has winner, star favorites, add notes per entry.
- **Bilingual OS notification titles** (re-login, logout, quota, cooldown, key limit) follow the UI language.
- Community files: `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, GitHub issue templates.

## [0.6.1] — 2026-12-24
### Added
- **Bilingual main-process errors**: validation/error messages from vault, gateway, accounts, batch, relogin, import/export & alerts are translated to English when UI = English (ID→EN dictionary + patterns; rejected IPC errors & `{ ok:false, error }` payloads).
- **New app icon “M Three Panels”** — designed by Muse itself through MuseMux (`build/icon.svg` → icon.ico/png, titlebar logomark, docs logo).

## [0.6.0] — 2026-12-24
### Added
- **Batch scenes**: pick many images or a folder (max 40, 7MB each), run prompt + optional taste + optional Judge sequentially, live answer cards, stop/cancel, combined Markdown export.
- **Panel history & leaderboard**: vault archive (max 100 entries) of Panel & Batch runs, reopen/export/delete, mark winner, leaderboard by wins/runs.
- **Release automation**: `npm run release:public` (clean public snapshot → installer → tag → GitHub Release with asset).

## [0.5.0] — 2026-12-24
### Added
- Bilingual UI (Bahasa Indonesia default + English) with instant switch in Settings → Language, persisted in the vault.
- English documentation (README, DESIGN, ROADMAP, COMPARISON, EXAMPLE-BOT) and public-release cleanup.

## [0.2.0–0.4.0]
- Multi-account Muse cockpit, encrypted vault, proxy/TOTP, quota history & charts, gateway API (chat/vision/group chat/panel/judge/taste presets, per-key limits, usage), MCP server, tray & shortcuts, health dashboard. See `docs/ROADMAP.md` for the detailed log.
