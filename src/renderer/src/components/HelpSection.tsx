import { makeT } from '../i18n'

const L = makeT({
  'Panduan cepat': 'Quick guide',
  'Cara aman pakai MuseMux — ringkas, tanpa keluar app.': 'How to use MuseMux safely — quick, without leaving the app.',
  '1. Tambah akun & login sekali': '1. Add an account & log in once',
  'Isi email, password (opsional), secret 2FA (opsional), proxy kalau perlu. Buka tab akunnya, login manual sekali. Password & 2FA disimpan terenkripsi DPAPI di vault lokal — nggak pernah dikirim ke server lain.': 'Fill email, password (optional), 2FA secret (optional), proxy if needed. Open its account tab and log in manually once. Password & 2FA are stored encrypted (DPAPI) in the local vault — never sent to any other server.',
  '2. Kuota & penghematan akun': '2. Quotas & account safety',
  'Cek kuota manual atau otomatis (default tiap 6 jam). Akun “Khusus manual” disisihkan dari API; reservePct menyisihkan akun yang kuotanya udah tinggi. Gateway selalu antre sekuensial (1 request per akun) — jangan paksa paralel.': 'Check quotas manually or scheduled (default every 6 hours). “Manual only” accounts are excluded from the API; reservePct skips accounts whose quota is already high. The gateway always queues sequentially (1 request per account) — do not force parallelism.',
  '3. Panel, Juri, Batch & Ruang Grup': '3. Panel, Judge, Batch & Group Chat',
  'Panel = 1 prompt ke beberapa akun, jawaban berdampingan; Juri menilai pemenang (+1 request). Batch = banyak gambar diproses berurutan, bisa override prompt/taste per gambar. Semua hasil Panel/Batch tersimpan di Riwayat (maks 100) — bisa dibandingkan, di-replay, dan diekspor .md.': 'Panel = one prompt to several accounts, answers side by side; Judge scores the winner (+1 request). Batch = many images processed sequentially, with optional per-image prompt/taste override. All Panel/Batch results are saved in History (max 100) — compare, replay and export .md.',
  '4. Gateway API (bot)': '4. API gateway (bots)',
  'Nyalakan di Pengaturan → API Gateway. Alamat: http://127.0.0.1:8790/v1 (cuma localhost). Bikin kunci mh_… per bot dengan limit per jam/hari. Cek sisa limit & log request lewat GET /v1/usage. Contoh:': 'Enable in Settings → API Gateway. Base URL: http://127.0.0.1:8790/v1 (localhost only). Create one mh_… key per bot with hourly/daily limits. Check remaining limits & request log via GET /v1/usage. Example:',
  '5. MCP server (Claude Code / Codex / Hermes)': '5. MCP server (Claude Code / Codex / Hermes)',
  'Tools: muse_ask, muse_panel, muse_groupchat, muse_usage. Set MUSEMUX_URL & MUSEMUX_KEY di environment MCP server. Config contoh:': 'Tools: muse_ask, muse_panel, muse_groupchat, muse_usage. Set MUSEMUX_URL & MUSEMUX_KEY in the MCP server environment. Example config:',
  '6. Akses dari luar (Tailscale)': '6. Remote access (Tailscale)',
  'Pengaturan → Tailscale: cek status, klik Aktifkan Tailscale serve, salin URL https://…ts.net/v1 buat bot di VPS. Gateway tetap bind ke 127.0.0.1.': 'Settings → Tailscale: check status, click Enable Tailscale serve, copy https://…ts.net/v1 for bots on a VPS. The gateway still binds to 127.0.0.1.',
  '7. Backup, privasi & risiko': '7. Backup, privacy & risk',
  'Ekspor vault terenkripsi (.mhvault) rutin dari Pengaturan → Data & keamanan. Semua data lokal di %APPDATA%\\MuseMux. Pooling banyak akun bisa nabrak ToS muse.ai/Meta — risiko banned ditanggung sendiri; app ini nggak punya server perantara.': 'Export an encrypted vault (.mhvault) regularly from Settings → Data & security. All data is local in %APPDATA%\\MuseMux. Pooling many accounts may violate muse.ai/Meta ToS — use at your own risk; this app has no intermediary server.',
  'Format password opsional & 2FA — bisa diedit kapan aja di menu ⋮ tiap akun.': 'Password & 2FA are optional and editable anytime from each account’s ⋮ menu.'
})

/** Bagian Panduan cepat di Settings (bilingual, collapsible). */
export function HelpSection() {
  const items: Array<[string, string]> = [
    ['1. Tambah akun & login sekali', 'Isi email, password (opsional), secret 2FA (opsional), proxy kalau perlu. Buka tab akunnya, login manual sekali. Password & 2FA disimpan terenkripsi DPAPI di vault lokal — nggak pernah dikirim ke server lain.'],
    ['2. Kuota & penghematan akun', 'Cek kuota manual atau otomatis (default tiap 6 jam). Akun “Khusus manual” disisihkan dari API; reservePct menyisihkan akun yang kuotanya udah tinggi. Gateway selalu antre sekuensial (1 request per akun) — jangan paksa paralel.'],
    ['3. Panel, Juri, Batch & Ruang Grup', 'Panel = 1 prompt ke beberapa akun, jawaban berdampingan; Juri menilai pemenang (+1 request). Batch = banyak gambar diproses berurutan, bisa override prompt/taste per gambar. Semua hasil Panel/Batch tersimpan di Riwayat (maks 100) — bisa dibandingkan, di-replay, dan diekspor .md.'],
    ['4. Gateway API (bot)', 'Nyalakan di Pengaturan → API Gateway. Alamat: http://127.0.0.1:8790/v1 (cuma localhost). Bikin kunci mh_… per bot dengan limit per jam/hari. Cek sisa limit & log request lewat GET /v1/usage. Contoh:'],
    ['5. MCP server (Claude Code / Codex / Hermes)', 'Tools: muse_ask, muse_panel, muse_groupchat, muse_usage. Set MUSEMUX_URL & MUSEMUX_KEY di environment MCP server. Config contoh:'],
    ['6. Akses dari luar (Tailscale)', 'Pengaturan → Tailscale: cek status, klik Aktifkan Tailscale serve, salin URL https://…ts.net/v1 buat bot di VPS. Gateway tetap bind ke 127.0.0.1.'],
    ['7. Backup, privasi & risiko', 'Ekspor vault terenkripsi (.mhvault) rutin dari Pengaturan → Data & keamanan. Semua data lokal di %APPDATA%\\MuseMux. Pooling banyak akun bisa nabrak ToS muse.ai/Meta — risiko banned ditanggung sendiri; app ini nggak punya server perantara.']
  ]
  return (
    <section className="settings-section help-section">
      <h3>{L('Panduan cepat')}</h3>
      <p className="settings-note">{L('Cara aman pakai MuseMux — ringkas, tanpa keluar app.')}</p>
      {items.map(([title, body], i) => (
        <details key={title} open={i === 0}>
          <summary>{L(title)}</summary>
          <p className="settings-note">{L(body)}</p>
          {i === 3 && (
            <pre className="help-code">{`curl http://127.0.0.1:8790/v1/chat/completions \\
  -H "Authorization: Bearer <API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"muse","messages":[{"role":"user","content":"Halo Muse"}]}'`}</pre>
          )}
          {i === 4 && (
            <pre className="help-code">{`{
  "mcpServers": {
    "musemux": {
      "command": "node",
      "args": ["<path>/mcp/musemux-mcp.mjs"],
      "env": { "MUSEMUX_URL": "http://127.0.0.1:8790/v1", "MUSEMUX_KEY": "mh_…" }
    }
  }
}`}</pre>
          )}
        </details>
      ))}
      <p className="settings-note" style={{ marginTop: 8 }}>{L('Format password opsional & 2FA — bisa diedit kapan aja di menu ⋮ tiap akun.')}</p>
    </section>
  )
}
