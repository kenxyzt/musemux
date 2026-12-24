# MuseMux ↔ example-bot integration

MuseMux already ships its own provider inside the bot: **`musemux` (Muse.ai account pool)** — it shows up in
**Panel example-bot → AI → MuseMux**, alongside the other providers (OpenRouter, Gemini, etc.).

## 1. Turn on MuseMux + create a bot key
1. Open MuseMux → make sure at least 1 Muse account is **logged in**.
2. **Pengaturan → API Gateway (beta)** → switch the gateway on (port `8790`, default).
3. In the **Kunci API per bot** section → name it `example-bot`, set the `req/jam` limit (e.g. 30) &
   `req/hari` limit (e.g. 100, `0` = unlimited) → **Bikin kunci**. The `mh_…` key is copied to the clipboard automatically.
   (The key is only shown once, via the clipboard; if it's lost just use **Ganti kunci**.)
4. Optional: **Pengaturan → Kesehatan** to watch the 24-hour / daily charts & remaining limits.

## 2. Wire it into the bot
On the same PC as MuseMux (default):
- open **Panel example-bot → the AI section (Vault & Routing)**,
- provider **MuseMux (pool akun Muse.ai)** → paste the `mh_…` API key → leave the Base URL at
  `http://127.0.0.1:8790/v1` (editable) → **Test** / **Fetch Models** (model: `muse`),
- pick provider `musemux` + model `muse` for Script / Visual / Analytics / Metadata / Ideas / Chat
  as needed → **Save Routing**.

If the bot runs on a **VPS / another machine**:
- `defaultBaseUrl` in `bot/src/ai-copilot.js` reads the `MUSEMUX_URL` env var, so set:
  ```bash
  MUSEMUX_URL=https://<your-tailnet-name>.ts.net/v1
  ```
  (Tailscale path: `tailscale serve --bg 8790` on the PC running MuseMux).
- or override the Base URL directly in the provider form (Base URL field).

> Security note: the bot key can only chat with the MuseMux pool — it is not a Muse account password.
> Want to revoke access? Delete / rotate the key in MuseMux and the bot gets a 401 immediately.

## 3. Quick check from a terminal
```bash
MUSEMUX_KEY=mh_... node integrations/example-bot/check.mjs "hello muse"
```
→ prints `key "<label>" · hour X/Y · today N/M`, the pool status, then 1 test chat answer.
(`GET /v1/usage` is not counted as a request; the chat is.)

## 4. Vision & Panel from the bot (optional)
The gateway is OpenAI-compatible, so ordinary requests from the bot just work. Extras you can use when needed:
- **Images (vision)**: send `image_url` content parts (data URL / http) in `messages` — max 4 images.
- **Taste presets**: add `"taste": "preset name"` to the body (save the preset first in MuseMux → Pengaturan → Taste preset).
- **Panel Best-of-N** (scene critique from several accounts at once + a judge): `POST /v1/panel`
  ```json
  { "messages": [{ "role": "user", "content": "Critique this scene" }], "accounts": ["label1","label2"], "judge": true }
  ```
- **Ruang Grup**: `POST /v1/groupchat` (turn-based discussion, `images` allowed).
- **Key limits**: exceeded → `429 key_rate_limited` / `key_daily_limited` + a `Retry-After` header; the bot will never disturb your Muse accounts.
