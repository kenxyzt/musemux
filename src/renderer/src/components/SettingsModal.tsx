import { useEffect, useMemo, useRef, useState } from 'react'
import type { GatewayPublic, PublicAccount, PublicSettings, TailscaleStatus, UpdaterStatus } from '../../../shared/types'
import { timeAgo } from '../lib'
import { makeT } from '../i18n'
import { Icon } from './icons'
import { GatewayLog } from './GatewayLog'
import { HelpSection } from './HelpSection'

// Kamus EN untuk SettingsModal — kunci = frase ID sumber, nilai = terjemahan Inggris.
const EN: Record<string, string> = {
  'Cari pengaturan…': 'Search settings…',
  'Nggak ketemu di pengaturan': 'No matching settings',
  'Kategori pengaturan': 'Settings categories',
  'Tema & aksen': 'Theme & accent',
  'Tema terang atau gelap + warna aksen.': 'Light or dark theme + accent color.',
  Tema: 'Theme',
  Gelap: 'Dark',
  Terang: 'Light',
  'Warna aksen': 'Accent color',
  'Tema disimpan': 'Theme saved',
  'Aksen dipilih': 'Accent selected',
  Biru: 'Blue',
  Violet: 'Violet',
  Hijau: 'Green',
  'Merah muda': 'Pink',
  'Tray & startup': 'Tray & startup',
  'Atur perilaku jendela & autostart.': 'Window behavior & autostart.',
  'Mulai otomatis saat login Windows (langsung sembunyi ke tray)': 'Launch at Windows login (start hidden in tray)',
  'Tombol tutup (X) menyembunyikan ke tray — keluar lewat menu tray': 'Close button (X) hides to tray — quit from the tray menu',
  'Auto-update': 'Auto-update',
  'Cek update dari GitHub Releases. Installer unsigned — update tetap jalan, cuma SmartScreen awal aja.':
    'Check for updates from GitHub Releases. Installer is unsigned — updates still work, only the initial SmartScreen warning.',
  'Cek update': 'Check for updates',
  'Update tersedia: v{version}': 'Update available: v{version}',
  'Mengunduh update… {pct}%': 'Downloading update… {pct}%',
  'Update siap dipasang: v{version}': 'Update ready to install: v{version}',
  'Versi sekarang v{version} — udah paling baru.': 'Current version v{version} — up to date.',
  'Ngecek update…': 'Checking for updates…',
  'Download update': 'Download update',
  'Install & restart': 'Install & restart',
  'Auto-update cuma jalan di app hasil installer (build dev nggak).': 'Auto-update only works in the installed app (not in dev builds).',
  'Gagal cek update: {error}': 'Update check failed: {error}',
  'Restart buat pasang update': 'Restarting to install update',
  'Tailscale (akses bot dari luar)': 'Tailscale (bot access from outside)',
  'Biar bot di VPS/server lain bisa manggil gateway ini via HTTPS tailnet — klik Aktifkan, nanti URL-nya muncul. Gateway tetap bind ke 127.0.0.1.':
    'Let bots on a VPS/other server call this gateway over tailnet HTTPS — click Enable and the URL appears. The gateway still binds to 127.0.0.1.',
  'Tailscale belum keinstall / belum ada di PATH.': 'Tailscale is not installed / not on PATH.',
  'Tailscale belum login / belum Running.': 'Tailscale is not logged in / not Running.',
  'Cek ulang': 'Refresh',
  'Aktifkan Tailscale serve': 'Enable Tailscale serve',
  'Tailscale serve aktif': 'Tailscale serve enabled',
  'URL publik (tailnet)': 'Public URL (tailnet)',
  'Disalin': 'Copied',
  'Gateway di-serve ke {url}': 'Gateway served at {url}',
  // helper cookie
  'udah expiry': 'already expired',
  '~{d} hari {h} jam lagi': '~{d}d {h}h left',
  '~{h} jam lagi': '~{h}h left',
  // toast & pesan aksi
  'Proxy default disimpan': 'Default proxy saved',
  'Interval jam mesti 1–24': 'Hour interval must be 1–24',
  'Pengaturan otomatis & notifikasi disimpan': 'Automation & notification settings saved',
  'Terhubung ke muse.ai · HTTP {status} · {ms} ms': 'Connected to muse.ai · HTTP {status} · {ms} ms',
  'Gagal: {error}': 'Failed: {error}',
  'Port harus 1024–65535': 'Port must be 1024–65535',
  'Port gateway diset ke {port}': 'Gateway port set to {port}',
  'Gateway dimatiin': 'Gateway stopped',
  'Gateway jalan di {url}': 'Gateway running at {url}',
  'Gateway gagal jalan': 'Gateway failed to start',
  'Kunci baru dibuat & dicopy ke clipboard': 'New key created & copied to clipboard',
  'Kunci "{label}" diganti — yang lama langsung mati, yang baru udah dicopy': 'Key "{label}" rotated — the old one is dead, the new one is already copied',
  'Kunci gateway dicopy': 'Gateway key copied',
  'Gagal copy': 'Copy failed',
  'Limit key harus 0–5000 req/jam (0 = tanpa batas)': 'Key limit must be 0–5000 req/hr (0 = unlimited)',
  'Limit harian harus 0–50000 req/hari (0 = tanpa batas)': 'Daily limit must be 0–50000 req/day (0 = unlimited)',
  'Limit key dihapus (tanpa batas tambahan)': 'Key limits removed (no extra cap)',
  'Limit key disimpan: {h} req/jam · {d} req/hari': 'Key limits saved: {h} req/hr · {d} req/day',
  'Sisihan kuota harus 0–90%': 'Quota reserve must be 0–90%',
  'Sisihan kuota disimpan: {n}% (API berhenti di {stop}% terpakai)': 'Quota reserve saved: {n}% (API stops at {stop}% used)',
  'Sisihan kuota dimatiin': 'Quota reserve disabled',
  'Nama & prompt taste wajib diisi': 'Taste name & prompt are required',
  'Taste diupdate': 'Taste updated',
  'Taste disimpan': 'Taste saved',
  'Taste "{name}" dihapus': 'Taste "{name}" deleted',
  'Kunci "{label}" dihapus': 'Key "{label}" deleted',
  'Passphrase minimal 8 karakter': 'Passphrase must be at least 8 characters',
  'Vault diexport — simpan file + passphrase-nya baik-baik': 'Vault exported — keep the file + its passphrase safe',
  'Export gagal': 'Export failed',
  'Vault diimport: {n} akun': 'Vault imported: {n} accounts',
  'Import gagal': 'Import failed',
  'Batas per jam harus 1–500': 'Hourly limit must be 1–500',
  'Jeda harus 0,5–600 dtk': 'Interval must be 0.5–600 s',
  'Antrean harus 0–120 dtk (0 = langsung 429)': 'Queue must be 0–120 s (0 = immediate 429)',
  'Batas disimpan: {hourly} req/jam · jeda {secs} dtk · antre {queue} dtk': 'Limits saved: {hourly} req/hr · interval {secs} s · queue {queue} s',
  'Mode hemat thread aktif — 1 thread per akun': 'Thread-saving mode on — 1 thread per account',
  'Mode thread baru tiap request': 'New-thread mode on every request',
  '{n} thread dilupain': '{n} threads forgotten',
  'Nggak ada thread tersimpan': 'No saved threads',
  'Webhook disimpan': 'Webhook saved',
  'Webhook dikosongin': 'Webhook cleared',
  'Tes webhook kekirim (HTTP {status})': 'Webhook test sent (HTTP {status})',
  'Tes webhook gagal: {error}': 'Webhook test failed: {error}',
  'Bahasa diset ke Indonesia': 'Language set to Indonesia',
  // header & bahasa
  'PENGATURAN': 'SETTINGS',
  'Proxy & data': 'Proxy & data',
  'Tampilan, proxy & gateway': 'Appearance, proxy & gateway',
  'Tutup': 'Close',
  'Bahasa / Language': 'Language',
  'Bahasa UI / UI language': 'UI language',
  'Bahasa Indonesia': 'Indonesian',
  'Bahasa tampilan app (ID / EN). Default: Indonesia.': 'App display language (ID / EN). Default: Indonesia.',
  // proxy
  'Proxy default': 'Default proxy',
  'Dipakai semua akun yang proxy-nya': 'Used by all accounts whose proxy is',
  '“Ikuti default global”': '“Follow global default”',
  '. Kosongin = langsung tanpa proxy. Format:': '. Leave empty = direct connection, no proxy. Format:',
  'atau': 'or',
  'URL proxy default': 'Default proxy URL',
  'Ngetes…': 'Testing…',
  'Tes': 'Test',
  'Nyimpen…': 'Saving…',
  'Simpan': 'Save',
  'Tes=ngecek koneksi': 'Test=checks connection to',
  'lewat proxy itu (default: koneksi langsung). Proxy nyata tetap dipasang per sesi browser akun waktu akun dibuka.': 'through that proxy (default: direct connection). The actual proxy is still applied per account browser session when the account is opened.',
  // gateway
  'API Gateway (beta)': 'API Gateway (beta)',
  'Bikin akun-akun Muse di app ini dipake bot lewat API ala OpenAI:': 'Make the Muse accounts in this app usable by bots via an OpenAI-style API:',
  'dengan header': 'with header',
  'Cuma dengerin': 'Only listens on',
  'nggak kebuka ke internet.': 'not exposed to the internet.',
  'Jalan': 'Running',
  'Mati': 'Stopped',
  'mock (dummy, bukan Muse beneran)': 'mock (dummy, not real Muse)',
  'belum dipasang → request dibales 503': 'not attached → requests get 503',
  'Port gateway': 'Gateway port',
  'Simpan port': 'Save port',
  'Matikan': 'Stop',
  'Nyalakan': 'Start',
  'Kunci API per bot ({n})': 'API keys per bot ({n})',
  'Satu bot satu kunci — limit & pencabutan terpisah.': 'One bot, one key — separate limits & revocation.',
  'Kunci disimpan terenkripsi; klik Copy buat dapetin yang lengkap': 'Key is stored encrypted; click Copy to get the full key',
  '{requests} req · {hour} dlm 1 jam · {day} hari ini': '{requests} req · {hour} in last hr · {day} today',
  'terakhir {ago}': 'last {ago}',
  'belum kepake': 'never used',
  'Batas': 'Limit',
  'Limit per jam buat key {label} (0 = tanpa batas)': 'Hourly limit for key {label} (0 = unlimited)',
  'Limit khusus key ini (req/jam; 0 = tanpa batas tambahan)': 'Limit specific to this key (req/hr; 0 = no extra cap)',
  'req/jam': 'req/hr',
  'Limit per hari buat key {label} (0 = tanpa batas)': 'Daily limit for key {label} (0 = unlimited)',
  'Limit harian khusus key ini (req/hari; 0 = tanpa batas tambahan)': 'Daily limit specific to this key (req/day; 0 = no extra cap)',
  'req/hari': 'req/day',
  'Bikin isi kunci baru buat key ini (yang lama langsung nggak berlaku)': 'Generate a new key value for this key (the old one stops working immediately)',
  'Ganti kunci': 'Rotate key',
  'Minimal 1 kunci harus ada': 'At least 1 key is required',
  'Hapus kunci ini': 'Delete this key',
  'Hapus': 'Delete',
  'nama bot baru (mis. example-bot)': 'new bot name (e.g. example-bot)',
  'Nama kunci baru': 'New key name',
  'Limit req/jam kunci baru (0 = tanpa batas)': 'Hourly limit for new key (0 = unlimited)',
  'req/jam ·': 'req/hr ·',
  'Limit req/hari kunci baru (0 = tanpa batas)': 'Daily limit for new key (0 = unlimited)',
  'req/hari · 0 = bebas': 'req/day · 0 = free',
  '+ Buat kunci': '+ Create key',
  'Pengaman bawaan: 1 request jalan per akun, jeda 4 dtk + acak antar request, maks 30 request/jam per akun, 3 error beruntun → akun istirahat 30 mnt, akun yang lagi kebuka di layar dilewati, dan akun yang “Boleh dipakai API”-nya dimatiin nggak ikut kepake.': 'Built-in safeguards: 1 request at a time per account, 4 s + random jitter between requests, max 30 requests/hr per account, 3 consecutive errors → account rests 30 min, the account currently open on screen is skipped, and accounts with “Allow API use” turned off are not used.',
  'Contoh (bash / WSL — di PowerShell pakai': 'Example (bash / WSL — on PowerShell use',
  'Statistik: {requests} request · {ok} ok · {errors} error · {active} aktif': 'Stats: {requests} requests · {ok} ok · {errors} errors · {active} active',
  'transport Muse belum dipasang, request bakal dibales 503 (mode mock buat ngetes: MUSEMUX_GATEWAY_MOCK=1).': 'Muse transport not attached yet, requests will get 503 (mock mode for testing: MUSEMUX_GATEWAY_MOCK=1).',
  'Batas request per jam per akun': 'Request limit per hour per account',
  'req/jam · jeda': 'req/hr · interval',
  'Jeda antar request (detik)': 'Delay between requests (seconds)',
  'dtk · antre': 's · queue',
  'Lama tunggu antrean (detik)': 'Queue wait time (seconds)',
  'dtk': 's',
  'Simpan batas': 'Save limits',
  'Sisihkan': 'Reserve',
  'Sisihkan persen kuota mingguan buat manual': 'Reserve percentage of weekly quota for manual use',
  'Kuota yang disisihkan buat pemakaian manual (0 = mati)': 'Quota reserved for manual use (0 = off)',
  '% kuota buat manual — akun yang kuota terpakainya ≥ (100−X)% dilewati API': '% quota for manual use — accounts with used quota ≥ (100−X)% are skipped by the API',
  'Simpan sisihan': 'Save reserve',
  'Pakai 1 thread Muse yang sama per akun': 'Use the same 1 Muse thread per account',
  '— hemat & nggak numpuk side-chat; ingatan Muse nyambung antar request': '— efficient & avoids piled-up side-chats; Muse memory carries across requests',
  'Lupain thread tersimpan': 'Forget saved threads',
  'Webhook URL alert': 'Alert webhook URL',
  'Alert dikirim ke webhook (Discord/Slack/generic): akun logout, kuota ≥ 90%, akun kena cooldown 30 mnt. Dedepe 5–30 mnt per event.': 'Alerts are sent to the webhook (Discord/Slack/generic): account logout, quota ≥ 90%, account hit a 30 min cooldown. Deduped 5–30 min per event.',
  // data & keamanan
  'Data & keamanan': 'Data & security',
  'di folder data. Password dan secret 2FA dienkripsi pakai Windows DPAPI (Electron': 'in the data folder. Passwords and 2FA secrets are encrypted with Windows DPAPI (Electron',
  ', jadi nggak bisa dibaca dari file doang.': ', so they can’t be read from the file alone.',
  'Buka folder data': 'Open data folder',
  '{n} akun tersimpan · v{version}': '{n} accounts saved · v{version}',
  'Backup harian otomatis (8 file terakhir) ada di': 'Automatic daily backups (last 8 files) are in',
  'dalam folder data — tapi itu terikat PC ini (DPAPI). Buat pindah PC / backup portabel, pakai export vault: isinya dibuka dulu dari DPAPI lalu dienkripsi pakai passphrase (scrypt + AES-256-GCM).': 'in the data folder — but they are tied to this PC (DPAPI). To move PCs / make a portable backup, use vault export: contents are first unlocked from DPAPI then encrypted with a passphrase (scrypt + AES-256-GCM).',
  'Bikin file backup (.mhvault) terenkripsi passphrase. Di dalamnya password + secret 2FA semua akun (dibuka dari DPAPI dulu).': 'Create a passphrase-encrypted backup file (.mhvault). It contains every account’s password + 2FA secret (unlocked from DPAPI first).',
  'Pilih file .mhvault lalu masukin passphrase-nya. Semua akun di app ini bakal DIGANTI sama isi file; kunci gateway & setelan lokal tetap.': 'Pick the .mhvault file then enter its passphrase. All accounts in this app will be REPLACED by the file contents; gateway keys & local settings stay.',
  'passphrase (min. 8 karakter)': 'passphrase (min. 8 characters)',
  'Passphrase backup vault': 'Vault backup passphrase',
  'Proses…': 'Processing…',
  'Pilih lokasi…': 'Choose location…',
  'Pilih file…': 'Choose file…',
  'Batal': 'Cancel',
  // kesehatan
  'Kesehatan': 'Health',
  'Status login, perkiraan umur cookie sesi (hatch_sess), kuota terakhir, dan pemakaian gateway per jam. Angka gateway ikut snapshot (refresh otomatis tiap 1,5 dtk).': 'Login status, estimated session cookie lifetime (hatch_sess), latest quota, and hourly gateway usage. Gateway numbers follow the snapshot (auto refresh every 1.5 s).',
  'Belum ada akun.': 'No accounts yet.',
  'cookie …': 'cookie …',
  'cookie nggak ada': 'no cookie',
  'cookie {left}': 'cookie {left}',
  'cookie sesi (tanpa expiry)': 'session cookie (no expiry)',
  'kuota {pct}%': 'quota {pct}%',
  'kuota ?': 'quota ?',
  'kuota -': 'quota -',
  'login': 'logged in',
  'nggak login': 'not logged in',
  'gw {hour}/jam': 'gw {hour}/hr',
  'istirahat s/d {time}': 'resting until {time}',
  'gw {hour}/jam · {day} hari ini · {requests} total': 'gw {hour}/hr · {day} today · {requests} total',
  'Grafik 24 jam (runtime)': '24-hour chart (runtime)',
  'Grafik pemakaian gateway 24 jam terakhir': 'Gateway usage chart for the last 24 hours',
  '{h} jam lalu: {n} req': '{h} hours ago: {n} req',
  'total {total} req · puncak {peak}/jam · kiri = {left} jam lalu, kanan = jam ini': 'total {total} req · peak {peak}/hr · left = {left} hours ago, right = this hour',
  'Riwayat harian (persisten)': 'Daily history (persistent)',
  'Rentang hari grafik': 'Chart day range',
  '{n} hari': '{n} days',
  'Grafik pemakaian gateway {days} hari terakhir': 'Gateway usage chart for the last {days} days',
  '{day}: {n} req': '{day}: {n} req',
  'total {total} req dlm {days} hari · tersimpan di vault (nggak ilang kalau app ditutup) · kiri = {left} hari lalu, kanan = hari ini': 'total {total} req over {days} days · stored in the vault (doesn’t vanish when the app closes) · left = {left} days ago, right = today',
  // taste preset
  'Taste preset (gaya kritik)': 'Taste preset (critique style)',
  'System prompt bernama — dipakai di Panel, bisa juga dipanggil bot lewat': 'Named system prompt — used in Panel, bots can also call it via',
  'taste: "nama"': 'taste: "name"',
  'di gateway (chat & panel) atau MCP': 'in the gateway (chat & panel) or MCP',
  'Belum ada taste. Bikin di bawah — mis. “Art Director Ketat”.': 'No tastes yet. Create one below — e.g. “Strict Art Director”.',
  'Nama taste (mis. Art Director Ketat)': 'Taste name (e.g. Strict Art Director)',
  'Nama taste': 'Taste name',
  'System prompt: Kamu art director… nilai komposisi, cahaya, anatomi, konsistensi; kasih revisi konkret.': 'System prompt: You are an art director… judge composition, lighting, anatomy, consistency; give concrete revisions.',
  'Prompt taste': 'Taste prompt',
  'Simpan taste': 'Save taste',
  'Batal edit': 'Cancel edit',
  // otomatis & notifikasi
  'Otomatis & notifikasi': 'Automation & notifications',
  'Cek kuota otomatis jalan di background (cuma kalau ada akun yang login), ngisi grafik tren + ngirim alert kalau kuota ≥90%. Notifikasi desktop muncul buat logout, login ulang otomatis, akun diistirahatkan, dan kuota hampir penuh.': 'Auto quota check runs in the background (only when an account is logged in), fills the trend chart + sends alerts when quota ≥90%. Desktop notifications appear for logout, auto re-login, resting accounts, and nearly full quota.',
  'Cek kuota otomatis tiap': 'Auto quota check every',
  'Interval cek kuota otomatis (jam)': 'Auto quota check interval (hours)',
  'jam': 'hours',
  'sekarang: {when}': 'now: {when}',
  'belum pernah': 'never',
  'Notifikasi desktop Windows': 'Windows desktop notifications',
  '— toast buat event penting (logout / login ulang / cooldown / kuota ≥90%)': '— toast for important events (logout / re-login / cooldown / quota ≥90%)',
  'Simpan otomatis & notifikasi': 'Save automation & notifications',
  // catatan risiko
  'Catatan risiko': 'Risk note',
  'Muse belum resmi dibuka di Indonesia, dan ngegabungin banyak akun buat lolos limit itu nabrak ToS Meta — risikonya akun kena banned. App ini nyimpen semuanya lokal di mesin lu, nggak ada server perantara.': 'Muse is not officially available in Indonesia yet, and pooling many accounts to bypass limits violates Meta’s ToS — the risk is accounts getting banned. This app stores everything locally on your machine, no intermediary server.'
}

const L = makeT(EN)

export interface SettingsModalProps {
  settings: PublicSettings
  gateway: GatewayPublic
  accountCount: number
  accounts: PublicAccount[]
  onClose(): void
  onToast(text: string, tone?: 'ok' | 'err'): void
}

type CookieInfo = { has: boolean; expiresAt: number | null }

/** Sisa umur cookie (expiresAt dalam detik epoch) → teks kasar. */
function cookieLeft(exp: number): string {
  const ms = exp * 1000 - Date.now()
  if (ms <= 0) return L('udah expiry')
  const d = Math.floor(ms / 86400000)
  const h = Math.floor((ms % 86400000) / 3600000)
  return d > 0 ? L('~{d} hari {h} jam lagi', { d, h }) : L('~{h} jam lagi', { h })
}

export function SettingsModal({ settings, gateway, accountCount, accounts, onClose, onToast }: SettingsModalProps) {
  const [defaultProxy, setDefaultProxy] = useState(settings.defaultProxy)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [portText, setPortText] = useState(String(gateway.port))
  const [gwBusy, setGwBusy] = useState(false)
  const [backupMode, setBackupMode] = useState<'export' | 'import' | null>(null)
  const [backupPass, setBackupPass] = useState('')
  const [backupBusy, setBackupBusy] = useState(false)
  const [hourlyText, setHourlyText] = useState(String(gateway.hourlyLimit))
  const [intervalText, setIntervalText] = useState(String(Math.round(gateway.minIntervalMs / 1000)))
  const [queueText, setQueueText] = useState(String(Math.round(gateway.queueWaitMs / 1000)))
  const [webhookText, setWebhookText] = useState(gateway.webhookUrl ?? '')
  const [reuse, setReuse] = useState(gateway.reuseThread)
  const [autoOn, setAutoOn] = useState(settings.autoQuotaEnabled)
  const [autoHours, setAutoHours] = useState(String(settings.autoQuotaHours))
  const [notifOn, setNotifOn] = useState(settings.desktopNotifications)
  const [autoBusy, setAutoBusy] = useState(false)
  const [tsStatus, setTsStatus] = useState<TailscaleStatus | null>(null)
  const [tsBusy, setTsBusy] = useState(false)
  const [upd, setUpd] = useState<UpdaterStatus | null>(null)
  const [updBusy, setUpdBusy] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [navQ, setNavQ] = useState('')
  const [secs, setSecs] = useState<Array<{ id: string; title: string; text: string }>>([])
  const [activeSec, setActiveSec] = useState<string | null>(null)

  useEffect(() => {
    const root = bodyRef.current
    if (!root) return
    const els = Array.from(root.querySelectorAll<HTMLElement>('.settings-content > section'))
    els.forEach((el, i) => {
      el.id = `set-sec-${i}`
    })
    const list = els.map((el, i) => ({
      id: `set-sec-${i}`,
      title: (el.querySelector('h3')?.textContent || `Section ${i + 1}`).trim(),
      text: (el.textContent || '').toLowerCase()
    }))
    setSecs(list)
    setActiveSec((prev) => (prev && list.some((x) => x.id === prev) ? prev : list[0]?.id ?? null))
  }, [settings.language, upd?.state, tsStatus?.installed])

  const navQl = navQ.trim().toLowerCase()
  const navItems = secs.filter((x) => !navQl || x.title.toLowerCase().includes(navQl) || x.text.includes(navQl))

  useEffect(() => {
    const root = bodyRef.current
    if (!root) return
    const ids = new Set(navItems.map((m) => m.id))
    root.querySelectorAll<HTMLElement>('.settings-content > section').forEach((el) => {
      el.style.display = el.id === activeSec ? '' : 'none'
    })
    if (activeSec && !ids.has(activeSec) && navItems.length > 0) setActiveSec(navItems[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSec, navQ, secs])

  useEffect(() => {
    let alive = true
    window.musemux
      .updaterStatus()
      .then((st) => {
        if (alive) setUpd(st)
      })
      .catch(() => {})
    const off = window.musemux.onUpdater((st) => {
      if (alive) setUpd(st)
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  const checkUpd = async (): Promise<void> => {
    setUpdBusy(true)
    try {
      setUpd(await window.musemux.updaterCheck())
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setUpdBusy(false)
    }
  }
  const downloadUpd = async (): Promise<void> => {
    setUpdBusy(true)
    try {
      setUpd(await window.musemux.updaterDownload())
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setUpdBusy(false)
    }
  }
  const installUpd = async (): Promise<void> => {
    try {
      const r = await window.musemux.updaterInstall()
      if (r.ok) onToast(L('Restart buat pasang update'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    }
  }

  useEffect(() => {
    let alive = true
    window.musemux
      .tailscaleStatus()
      .then((st) => {
        if (alive) setTsStatus(st)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const refreshTs = async (): Promise<void> => {
    setTsBusy(true)
    try {
      setTsStatus(await window.musemux.tailscaleStatus())
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setTsBusy(false)
    }
  }

  const serveTs = async (): Promise<void> => {
    setTsBusy(true)
    try {
      const st = await window.musemux.tailscaleServe(gateway.port)
      setTsStatus(st)
      if (st.error) onToast(st.error, 'err')
      else if (st.served) onToast(L('Gateway di-serve ke {url}', { url: st.serveUrl || 'tailnet' }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setTsBusy(false)
    }
  }
  const [newKeyLabel, setNewKeyLabel] = useState('')
  const [newKeyLimit, setNewKeyLimit] = useState('0')
  const [keyLimitDraft, setKeyLimitDraft] = useState<Record<string, string>>({})
  const [newKeyDaily, setNewKeyDaily] = useState('0')
  const [keyDailyDraft, setKeyDailyDraft] = useState<Record<string, string>>({})
  const [reserveText, setReserveText] = useState(String(gateway.reservePct ?? 0))
  const [usageRange, setUsageRange] = useState<7 | 30>(7)
  const [tasteEditingId, setTasteEditingId] = useState<string | null>(null)
  const [tasteName, setTasteName] = useState('')
  const [tastePrompt, setTastePrompt] = useState('')
  const [tasteBusy, setTasteBusy] = useState(false)
  const [cookies, setCookies] = useState<Record<string, CookieInfo> | null>(null)
  const dirty = defaultProxy.trim() !== settings.defaultProxy
  const base = gateway.baseUrl ?? `http://127.0.0.1:${gateway.port}/v1`

  useEffect(() => {
    let alive = true
    window.musemux
      .healthCookies()
      .then((c) => {
        if (alive) setCookies(c)
      })
      .catch(() => {
        if (alive) setCookies({})
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await window.musemux.updateSettings({ defaultProxy: defaultProxy.trim() })
      onToast(L('Proxy default disimpan'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setSaving(false)
    }
  }

  const saveAuto = async (): Promise<void> => {
    const h = Math.round(Number(autoHours))
    if (!Number.isFinite(h) || h < 1 || h > 24) {
      onToast(L('Interval jam mesti 1–24'), 'err')
      return
    }
    setAutoBusy(true)
    try {
      const next = await window.musemux.updateSettings({
        autoQuotaEnabled: autoOn,
        autoQuotaHours: h,
        desktopNotifications: notifOn
      })
      setAutoHours(String(next.autoQuotaHours))
      onToast(L('Pengaturan otomatis & notifikasi disimpan'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setAutoBusy(false)
    }
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.musemux.testProxy(defaultProxy.trim())
      setTestResult(
        res.ok
          ? { ok: true, text: L('Terhubung ke muse.ai · HTTP {status} · {ms} ms', { status: String(res.status), ms: String(res.ms) }) }
          : { ok: false, text: L('Gagal: {error}', { error: res.error ?? 'unknown error' }) }
      )
    } catch (err) {
      setTestResult({ ok: false, text: L('Gagal: {error}', { error: err instanceof Error ? err.message : String(err) }) })
    } finally {
      setTesting(false)
    }
  }

  const updatePort = async (): Promise<void> => {
    const p = Number(portText)
    if (!Number.isFinite(p) || p < 1024 || p > 65535) {
      onToast(L('Port harus 1024–65535'), 'err')
      return
    }
    setGwBusy(true)
    try {
      await window.musemux.gatewaySetPort(Math.floor(p))
      onToast(L('Port gateway diset ke {port}', { port: Math.floor(p) }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const toggleGateway = async (): Promise<void> => {
    setGwBusy(true)
    try {
      if (gateway.running) {
        await window.musemux.gatewayStop()
        onToast(L('Gateway dimatiin'))
      } else {
        const g = await window.musemux.gatewayStart()
        if (g.running) onToast(L('Gateway jalan di {url}', { url: String(g.baseUrl) }))
        else onToast(g.error ?? L('Gateway gagal jalan'), 'err')
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const createKey = async (): Promise<void> => {
    setGwBusy(true)
    try {
      await window.musemux.gatewayCreateKey({ label: newKeyLabel.trim(), hourlyLimit: Number(newKeyLimit) || 0, dailyLimit: Number(newKeyDaily) || 0 })
      setNewKeyLabel('')
      setNewKeyLimit('0')
      setNewKeyDaily('0')
      onToast(L('Kunci baru dibuat & dicopy ke clipboard'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const rotateKey = async (id: string, label: string): Promise<void> => {
    setGwBusy(true)
    try {
      await window.musemux.gatewayRotateKey(id)
      onToast(L('Kunci "{label}" diganti — yang lama langsung mati, yang baru udah dicopy', { label }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const copyKey = async (id: string): Promise<void> => {
    const res = await window.musemux.gatewayCopyKey(id).catch((err: unknown) => ({ ok: false, error: String(err) }))
    if (res.ok) onToast(L('Kunci gateway dicopy'))
    else onToast(res.error ?? L('Gagal copy'), 'err')
  }

  const saveKeyLimit = async (id: string): Promise<void> => {
    const k = gateway.keys.find((x) => x.id === id)
    if (!k) return
    const h = Math.floor(Number(keyLimitDraft[id] ?? String(k.hourlyLimit)))
    const d = Math.floor(Number(keyDailyDraft[id] ?? String(k.dailyLimit ?? 0)))
    if (!Number.isFinite(h) || h < 0 || h > 5000) {
      onToast(L('Limit key harus 0–5000 req/jam (0 = tanpa batas)'), 'err')
      return
    }
    if (!Number.isFinite(d) || d < 0 || d > 50000) {
      onToast(L('Limit harian harus 0–50000 req/hari (0 = tanpa batas)'), 'err')
      return
    }
    setGwBusy(true)
    try {
      await window.musemux.gatewayUpdateKey(id, { hourlyLimit: h, dailyLimit: d })
      setKeyLimitDraft((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      setKeyDailyDraft((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      onToast(h === 0 && d === 0 ? L('Limit key dihapus (tanpa batas tambahan)') : L('Limit key disimpan: {h} req/jam · {d} req/hari', { h: h || '∞', d: d || '∞' }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const saveReserve = async (): Promise<void> => {
    const n = Math.round(Number(reserveText))
    if (!Number.isFinite(n) || n < 0 || n > 90) {
      onToast(L('Sisihan kuota harus 0–90%'), 'err')
      return
    }
    setGwBusy(true)
    try {
      await window.musemux.gatewayUpdate({ reservePct: n })
      onToast(n > 0 ? L('Sisihan kuota disimpan: {n}% (API berhenti di {stop}% terpakai)', { n, stop: 100 - n }) : L('Sisihan kuota dimatiin'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const saveTasteForm = async (): Promise<void> => {
    if (!tasteName.trim() || !tastePrompt.trim()) {
      onToast(L('Nama & prompt taste wajib diisi'), 'err')
      return
    }
    setTasteBusy(true)
    try {
      await window.musemux.tasteSave({ id: tasteEditingId ?? undefined, name: tasteName.trim(), prompt: tastePrompt.trim() })
      onToast(tasteEditingId ? L('Taste diupdate') : L('Taste disimpan'))
      setTasteEditingId(null)
      setTasteName('')
      setTastePrompt('')
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setTasteBusy(false)
    }
  }

  const deleteTasteItem = async (id: string, name: string): Promise<void> => {
    setTasteBusy(true)
    try {
      await window.musemux.tasteDelete(id)
      onToast(L('Taste "{name}" dihapus', { name }))
      if (tasteEditingId === id) {
        setTasteEditingId(null)
        setTasteName('')
        setTastePrompt('')
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setTasteBusy(false)
    }
  }

  const deleteKey = async (id: string, label: string): Promise<void> => {
    setGwBusy(true)
    try {
      await window.musemux.gatewayDeleteKey(id)
      onToast(L('Kunci "{label}" dihapus', { label }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const startBackup = (mode: 'export' | 'import'): void => {
    setBackupMode(mode)
    setBackupPass('')
  }

  const runBackup = async (): Promise<void> => {
    if (!backupMode) return
    if (backupPass.length < 8) {
      onToast(L('Passphrase minimal 8 karakter'), 'err')
      return
    }
    setBackupBusy(true)
    try {
      if (backupMode === 'export') {
        const res = await window.musemux.vaultExport(backupPass)
        if (res.ok) {
          onToast(L('Vault diexport — simpan file + passphrase-nya baik-baik'))
          setBackupMode(null)
          setBackupPass('')
        } else if (!res.canceled) {
          onToast(res.error ?? L('Export gagal'), 'err')
        }
      } else {
        const res = await window.musemux.vaultImport(backupPass)
        if (res.ok) {
          onToast(L('Vault diimport: {n} akun', { n: res.accounts ?? 0 }))
          setBackupMode(null)
          setBackupPass('')
          onClose()
        } else if (!res.canceled) {
          onToast(res.error ?? L('Import gagal'), 'err')
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBackupBusy(false)
    }
  }

  const saveLimits = async (): Promise<void> => {
    const hourly = Number(hourlyText)
    const secs = Number(intervalText)
    if (!Number.isFinite(hourly) || hourly < 1 || hourly > 500) {
      onToast(L('Batas per jam harus 1–500'), 'err')
      return
    }
    if (!Number.isFinite(secs) || secs < 0.5 || secs > 600) {
      onToast(L('Jeda harus 0,5–600 dtk'), 'err')
      return
    }
    const qsecs = Number(queueText)
    if (!Number.isFinite(qsecs) || qsecs < 0 || qsecs > 120) {
      onToast(L('Antrean harus 0–120 dtk (0 = langsung 429)'), 'err')
      return
    }
    setGwBusy(true)
    try {
      await window.musemux.gatewayUpdate({
        hourlyLimit: Math.floor(hourly),
        minIntervalMs: Math.round(secs * 1000),
        queueWaitMs: Math.round(qsecs * 1000)
      })
      onToast(L('Batas disimpan: {hourly} req/jam · jeda {secs} dtk · antre {queue} dtk', { hourly: Math.floor(hourly), secs, queue: qsecs }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const toggleReuse = async (next: boolean): Promise<void> => {
    setReuse(next)
    setGwBusy(true)
    try {
      const g = await window.musemux.gatewayUpdate({ reuseThread: next })
      setReuse(g.reuseThread)
      onToast(next ? L('Mode hemat thread aktif — 1 thread per akun') : L('Mode thread baru tiap request'))
    } catch (err) {
      setReuse(!next)
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const clearThreads = async (): Promise<void> => {
    setGwBusy(true)
    try {
      const r = await window.musemux.gatewayClearThreads()
      onToast(r.cleared ? L('{n} thread dilupain', { n: r.cleared }) : L('Nggak ada thread tersimpan'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const saveWebhook = async (): Promise<void> => {
    setGwBusy(true)
    try {
      const g = await window.musemux.gatewayUpdate({ webhookUrl: webhookText.trim() })
      setWebhookText(g.webhookUrl ?? '')
      onToast(g.webhookUrl ? L('Webhook disimpan') : L('Webhook dikosongin'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const testWebhook = async (): Promise<void> => {
    setGwBusy(true)
    try {
      await window.musemux.gatewayUpdate({ webhookUrl: webhookText.trim() })
      const r = await window.musemux.alertsTest()
      onToast(r.ok ? L('Tes webhook kekirim (HTTP {status})', { status: r.status ?? 200 }) : L('Tes webhook gagal: {error}', { error: r.error ?? 'unknown' }), r.ok ? 'ok' : 'err')
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setGwBusy(false)
    }
  }

  const changeTheme = async (theme: 'dark' | 'light'): Promise<void> => {
    try {
      await window.musemux.updateSettings({ theme })
      onToast(L('Tema disimpan'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    }
  }
  const changeAccent = async (accent: 'amber' | 'blue' | 'violet' | 'emerald' | 'rose'): Promise<void> => {
    try {
      await window.musemux.updateSettings({ accent })
      onToast(L('Aksen dipilih'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    }
  }

  const changeLanguage = async (language: 'id' | 'en'): Promise<void> => {
    try {
      await window.musemux.updateSettings({ language })
      onToast(language === 'en' ? 'Language set to English' : L('Bahasa diset ke Indonesia'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'err')
    }
  }

  const dailyBars = useMemo(() => {
    const map = new Map((gateway.usageDaily ?? []).map((d) => [d.day, d.count]))
    const out: Array<{ day: string; label: string; n: number }> = []
    const now = new Date()
    for (let i = usageRange - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      out.push({ day: key, label: `${d.getDate()}/${d.getMonth() + 1}`, n: map.get(key) ?? 0 })
    }
    return out
  }, [gateway.usageDaily, usageRange])
  const dailyMax = Math.max(1, ...dailyBars.map((b) => b.n))
  const dailyTotal = dailyBars.reduce((a, b) => a + b.n, 0)

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal modal-settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="modal-head">
          <div>
            <p className="eyebrow">{L('PENGATURAN')}</p>
            <h2 id="settings-title">{L('Tampilan, proxy & gateway')}</h2>
          </div>
          <button type="button" className="iconbtn" onClick={onClose} aria-label={L('Tutup')}>
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="modal-body settings-body" ref={bodyRef}>
          <aside className="settings-nav">
            <div className="settings-nav-search">
              <Icon name="search" size={13} />
              <input
                value={navQ}
                onChange={(e) => setNavQ(e.target.value)}
                placeholder={L('Cari pengaturan…')}
                aria-label={L('Cari pengaturan…')}
              />
            </div>
            <nav aria-label={L('Kategori pengaturan')}>
              {navItems.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  className={`settings-nav-item${activeSec === sec.id ? ' is-on' : ''}`}
                  aria-current={activeSec === sec.id ? 'page' : undefined}
                  onClick={() => {
                    setActiveSec(sec.id)
                    window.setTimeout(() => {
                      if (contentRef.current) contentRef.current.scrollTop = 0
                    }, 0)
                  }}
                >
                  {sec.title}
                </button>
              ))}
              {navItems.length === 0 && <span className="settings-nav-empty">{L('Nggak ketemu di pengaturan')}</span>}
            </nav>
          </aside>
          <div className="settings-content" ref={contentRef}>
          <section className="settings-section">
            <h3>{L('Bahasa / Language')}</h3>
            <div className="settings-row">
              <select
                className="input"
                value={settings.language === 'en' ? 'en' : 'id'}
                onChange={(e) => void changeLanguage(e.target.value === 'en' ? 'en' : 'id')}
                aria-label={L('Bahasa UI / UI language')}
              >
                <option value="id">{L('Bahasa Indonesia')}</option>
                <option value="en">English</option>
              </select>
              <span className="settings-note" style={{ margin: 0 }}>
                {L('Bahasa tampilan app (ID / EN). Default: Indonesia.')}
              </span>
            </div>
          </section>

          <section className="settings-section">
            <h3>{L('Tema & aksen')}</h3>
            <p className="settings-note">{L('Tema terang atau gelap + warna aksen.')}</p>
            <div className="settings-row">
              <select
                className="input"
                value={settings.theme === 'light' ? 'light' : 'dark'}
                onChange={(e) => void changeTheme(e.target.value === 'light' ? 'light' : 'dark')}
                aria-label={L('Tema')}
              >
                <option value="dark">{L('Gelap')}</option>
                <option value="light">{L('Terang')}</option>
              </select>
              <div className="accent-swatches" role="group" aria-label={L('Warna aksen')}>
                {([
                  ['amber', '#f5a524', 'Amber'],
                  ['blue', '#4c8dff', 'Biru'],
                  ['violet', '#a78bfa', 'Violet'],
                  ['emerald', '#34d399', 'Hijau'],
                  ['rose', '#fb7185', 'Merah muda']
                ] as const).map(([id, color, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`accent-dot${(settings.accent ?? 'amber') === id ? ' is-on' : ''}`}
                    style={{ background: color }}
                    title={L(label)}
                    aria-label={L(label)}
                    aria-pressed={(settings.accent ?? 'amber') === id}
                    onClick={() => void changeAccent(id)}
                  />
                ))}
              </div>
            </div>
          </section>

          <section className="settings-section">
            <h3>{L('Proxy default')}</h3>
            <p className="settings-note">
              {L('Dipakai semua akun yang proxy-nya')} <strong>{L('“Ikuti default global”')}</strong>{L('. Kosongin = langsung tanpa proxy. Format:')}{' '}
              <code>socks5://user:pass@host:port</code> {L('atau')} <code>http://host:port</code>.
            </p>
            <div className="settings-row">
              <input
                className="input"
                value={defaultProxy}
                onChange={(e) => setDefaultProxy(e.target.value)}
                placeholder="socks5://127.0.0.1:7890"
                spellCheck={false}
                aria-label={L('URL proxy default')}
              />
              <button type="button" className="btn btn-ghost" onClick={() => void test()} disabled={testing}>
                {testing ? L('Ngetes…') : L('Tes')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? L('Nyimpen…') : L('Simpan')}
              </button>
            </div>
            {testResult && (
              <p className={`test-result ${testResult.ok ? 'ok' : 'err'}`} role="status">
                {testResult.text}
              </p>
            )}
            <p className="settings-note">
              {L('Tes=ngecek koneksi')} <strong>muse.ai</strong> {L('lewat proxy itu (default: koneksi langsung). Proxy nyata tetap dipasang per sesi browser akun waktu akun dibuka.')}
            </p>
          </section>

          <section className="settings-section">
            <h3>{L('API Gateway (beta)')}</h3>
            <p className="settings-note">
              {L('Bikin akun-akun Muse di app ini dipake bot lewat API ala OpenAI:')} <code>POST {base}/chat/completions</code> {L('dengan header')}{' '}
              <code>Authorization: Bearer &lt;kunci&gt;</code>. {L('Cuma dengerin')} <code>127.0.0.1</code>, {L('nggak kebuka ke internet.')}
            </p>
            <div className="kw-status">
              <span className={`pill ${gateway.running ? 'pill-ok' : ''}`}>{gateway.running ? L('Jalan') : L('Mati')}</span>
              {gateway.error && (
                <span className="kw-err" role="alert">
                  {gateway.error}
                </span>
              )}
              <span className="kw-meta">
                transport:{' '}
                {gateway.transport === 'mock'
                  ? L('mock (dummy, bukan Muse beneran)')
                  : gateway.transportReady
                    ? gateway.transport
                    : L('belum dipasang → request dibales 503')}
              </span>
            </div>
            <div className="settings-row">
              <span className="kw-label">Port</span>
              <input
                className="input kw-port"
                value={portText}
                onChange={(e) => setPortText(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
                inputMode="numeric"
                aria-label={L('Port gateway')}
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void updatePort()}
                disabled={gwBusy || portText === String(gateway.port)}
              >
                {L('Simpan port')}
              </button>
              {gateway.running ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleGateway()} disabled={gwBusy}>
                  {L('Matikan')}
                </button>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void toggleGateway()} disabled={gwBusy}>
                  <Icon name="activity" size={12} /> {L('Nyalakan')}
                </button>
              )}
            </div>
            <div className="kw-keys">
              <div className="kw-keys-head">
                <span className="kw-label">{L('Kunci API per bot ({n})', { n: gateway.keys.length })}</span>
                <span className="settings-note kw-keys-hint">{L('Satu bot satu kunci — limit & pencabutan terpisah.')}</span>
              </div>
              {gateway.keys.map((k) => (
                <div className="kw-key-row" key={k.id}>
                  <div className="kw-key-main">
                    <strong className="kw-key-top">{k.label}</strong>
                    <code className="kw-key" title={L('Kunci disimpan terenkripsi; klik Copy buat dapetin yang lengkap')}>
                      mh_••••••••{k.hint}
                    </code>
                    <span className="kw-key-meta">
                      {L('{requests} req · {hour} dlm 1 jam · {day} hari ini', { requests: k.requests, hour: k.hour, day: k.day ?? 0 })}
                      {k.lastUsedAt ? ` · ${L('terakhir {ago}', { ago: timeAgo(k.lastUsedAt) })}` : ` · ${L('belum kepake')}`}
                    </span>
                  </div>
                  <div className="kw-key-actions">
                    <span className="kw-label">{L('Batas')}</span>
                    <input
                      className="input kw-num"
                      value={keyLimitDraft[k.id] ?? String(k.hourlyLimit)}
                      onChange={(e) =>
                        setKeyLimitDraft((prev) => ({ ...prev, [k.id]: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) }))
                      }
                      inputMode="numeric"
                      aria-label={L('Limit per jam buat key {label} (0 = tanpa batas)', { label: k.label })}
                      title={L('Limit khusus key ini (req/jam; 0 = tanpa batas tambahan)')}
                    />
                    <span className="kw-label">{L('req/jam')}</span>
                    <input
                      className="input kw-num"
                      value={keyDailyDraft[k.id] ?? String(k.dailyLimit ?? 0)}
                      onChange={(e) =>
                        setKeyDailyDraft((prev) => ({ ...prev, [k.id]: e.target.value.replace(/[^0-9]/g, '').slice(0, 5) }))
                      }
                      inputMode="numeric"
                      aria-label={L('Limit per hari buat key {label} (0 = tanpa batas)', { label: k.label })}
                      title={L('Limit harian khusus key ini (req/hari; 0 = tanpa batas tambahan)')}
                    />
                    <span className="kw-label">{L('req/hari')}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void saveKeyLimit(k.id)}
                      disabled={gwBusy || (keyLimitDraft[k.id] === undefined && keyDailyDraft[k.id] === undefined)}
                    >
                      {L('Simpan')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyKey(k.id)}>
                      <Icon name="copy" size={12} /> Copy
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void rotateKey(k.id, k.label)}
                      disabled={gwBusy}
                      title={L('Bikin isi kunci baru buat key ini (yang lama langsung nggak berlaku)')}
                    >
                      {L('Ganti kunci')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void deleteKey(k.id, k.label)}
                      disabled={gwBusy || gateway.keys.length <= 1}
                      title={gateway.keys.length <= 1 ? L('Minimal 1 kunci harus ada') : L('Hapus kunci ini')}
                    >
                      {L('Hapus')}
                    </button>
                  </div>
                </div>
              ))}
              <div className="kw-key-row kw-key-new">
                <input
                  className="input kw-key-name"
                  value={newKeyLabel}
                  onChange={(e) => setNewKeyLabel(e.target.value.slice(0, 40))}
                  placeholder={L('nama bot baru (mis. example-bot)')}
                  aria-label={L('Nama kunci baru')}
                  spellCheck={false}
                />
                <input
                  className="input kw-num"
                  value={newKeyLimit}
                  onChange={(e) => setNewKeyLimit(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                  inputMode="numeric"
                  aria-label={L('Limit req/jam kunci baru (0 = tanpa batas)')}
                  title={L('Limit req/jam kunci baru (0 = tanpa batas)')}
                />
                <span className="kw-label">{L('req/jam ·')}</span>
                <input
                  className="input kw-num"
                  value={newKeyDaily}
                  onChange={(e) => setNewKeyDaily(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
                  inputMode="numeric"
                  aria-label={L('Limit req/hari kunci baru (0 = tanpa batas)')}
                  title={L('Limit req/hari kunci baru (0 = tanpa batas)')}
                />
                <span className="kw-label">{L('req/hari · 0 = bebas')}</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void createKey()} disabled={gwBusy || !newKeyLabel.trim()}>
                  {L('+ Buat kunci')}
                </button>
              </div>
            </div>
            <p className="settings-note">
              {L('Pengaman bawaan: 1 request jalan per akun, jeda 4 dtk + acak antar request, maks 30 request/jam per akun, 3 error beruntun → akun istirahat 30 mnt, akun yang lagi kebuka di layar dilewati, dan akun yang “Boleh dipakai API”-nya dimatiin nggak ikut kepake.')}
            </p>
            <p className="settings-note">{L('Contoh (bash / WSL — di PowerShell pakai')} <code>curl.exe</code>):</p>
            <pre className="kw-curl">{`curl -s ${base}/chat/completions \\
  -H "Authorization: Bearer $MUSEMUX_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"muse","messages":[{"role":"user","content":"halo"}]}'`}</pre>
            <p className="settings-note">
              {L('Statistik: {requests} request · {ok} ok · {errors} error · {active} aktif', {
                requests: gateway.stats.requests,
                ok: gateway.stats.ok,
                errors: gateway.stats.errors,
                active: gateway.stats.active
              })}
              {!gateway.transportReady &&
                ` — ${L('transport Muse belum dipasang, request bakal dibales 503 (mode mock buat ngetes: MUSEMUX_GATEWAY_MOCK=1).')}`}
            </p>
            <div className="settings-row">
              <span className="kw-label">{L('Batas')}</span>
              <input
                className="input kw-num"
                value={hourlyText}
                onChange={(e) => setHourlyText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                inputMode="numeric"
                aria-label={L('Batas request per jam per akun')}
              />
              <span className="kw-label">{L('req/jam · jeda')}</span>
              <input
                className="input kw-num"
                value={intervalText}
                onChange={(e) => setIntervalText(e.target.value.replace(/[^0-9.]/g, '').slice(0, 5))}
                inputMode="decimal"
                aria-label={L('Jeda antar request (detik)')}
              />
              <span className="kw-label">{L('dtk · antre')}</span>
              <input
                className="input kw-num"
                value={queueText}
                onChange={(e) => setQueueText(e.target.value.replace(/[^0-9.]/g, '').slice(0, 5))}
                inputMode="decimal"
                aria-label={L('Lama tunggu antrean (detik)')}
              />
              <span className="kw-label">{L('dtk')}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void saveLimits()} disabled={gwBusy}>
                {L('Simpan batas')}
              </button>
            </div>
            <div className="settings-row">
              <span className="kw-label">{L('Sisihkan')}</span>
              <input
                className="input kw-num"
                value={reserveText}
                onChange={(e) => setReserveText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
                inputMode="numeric"
                aria-label={L('Sisihkan persen kuota mingguan buat manual')}
                title={L('Kuota yang disisihkan buat pemakaian manual (0 = mati)')}
              />
              <span className="kw-label">{L('% kuota buat manual — akun yang kuota terpakainya ≥ (100−X)% dilewati API')}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void saveReserve()} disabled={gwBusy}>
                {L('Simpan sisihan')}
              </button>
            </div>
            <label className="checkline">
              <input type="checkbox" checked={reuse} onChange={(e) => void toggleReuse(e.target.checked)} disabled={gwBusy} />
              <span>
                {L('Pakai 1 thread Muse yang sama per akun')}{' '}
                <em>{L('— hemat & nggak numpuk side-chat; ingatan Muse nyambung antar request')}</em>
              </span>
            </label>
            <div className="settings-row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void clearThreads()} disabled={gwBusy}>
                {L('Lupain thread tersimpan')}
              </button>
            </div>
            <div className="settings-row">
              <span className="kw-label">Webhook</span>
              <input
                className="input"
                value={webhookText}
                onChange={(e) => setWebhookText(e.target.value)}
                placeholder="https://discord.com/api/webhooks/…"
                spellCheck={false}
                aria-label={L('Webhook URL alert')}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void saveWebhook()} disabled={gwBusy}>
                {L('Simpan')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void testWebhook()} disabled={gwBusy}>
                {L('Tes')}
              </button>
            </div>
            <p className="settings-note">
              {L('Alert dikirim ke webhook (Discord/Slack/generic): akun logout, kuota ≥ 90%, akun kena cooldown 30 mnt. Dedepe 5–30 mnt per event.')}
            </p>
          </section>

          <section className="settings-section">
            <h3>{L('Tray & startup')}</h3>
            <p className="settings-note">{L('Atur perilaku jendela & autostart.')}</p>
            <label className="checkline">
              <input type="checkbox" checked={settings.launchAtLogin === true} onChange={(e) => void window.musemux.updateSettings({ launchAtLogin: e.target.checked })} />
              <span>{L('Mulai otomatis saat login Windows (langsung sembunyi ke tray)')}</span>
            </label>
            <label className="checkline">
              <input type="checkbox" checked={settings.closeToTray === true} onChange={(e) => void window.musemux.updateSettings({ closeToTray: e.target.checked })} />
              <span>{L('Tombol tutup (X) menyembunyikan ke tray — keluar lewat menu tray')}</span>
            </label>
          </section>

          <section className="settings-section">
            <h3>{L('Auto-update')}</h3>
            <p className="settings-note">
              {L('Cek update dari GitHub Releases. Installer unsigned — update tetap jalan, cuma SmartScreen awal aja.')}
            </p>
            {upd && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="settings-note">
                  {(!upd.packaged || upd.state === 'dev-only') && L('Auto-update cuma jalan di app hasil installer (build dev nggak).')}
                  {upd.packaged && upd.state === 'idle' && L('Versi sekarang v{version} — udah paling baru.', { version: upd.currentVersion })}
                  {upd.state === 'checking' && L('Ngecek update…')}
                  {upd.state === 'not-available' && L('Versi sekarang v{version} — udah paling baru.', { version: upd.currentVersion })}
                  {upd.state === 'available' && L('Update tersedia: v{version}', { version: upd.version ?? '?' })}
                  {upd.state === 'downloading' && L('Mengunduh update… {pct}%', { pct: upd.percent ?? 0 })}
                  {upd.state === 'downloaded' && L('Update siap dipasang: v{version}', { version: upd.version ?? '?' })}
                  {upd.state === 'error' && L('Gagal cek update: {error}', { error: upd.message ?? 'error' })}
                </div>
                {upd.state === 'downloading' && (
                  <div className="upd-bar" aria-hidden="true">
                    <span style={{ width: `${Math.min(100, Math.max(0, upd.percent ?? 0))}%` }} />
                  </div>
                )}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {upd.packaged && upd.state !== 'downloaded' && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void checkUpd()} disabled={updBusy || upd.state === 'checking' || upd.state === 'downloading' || upd.state === 'dev-only'}>
                      {L('Cek update')}
                    </button>
                  )}
                  {upd.state === 'available' && (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void downloadUpd()} disabled={updBusy}>
                      {L('Download update')}
                    </button>
                  )}
                  {upd.state === 'downloaded' && (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void installUpd()}>
                      {L('Install & restart')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="settings-section">
            <h3>{L('Tailscale (akses bot dari luar)')}</h3>
            <p className="settings-note">
              {L('Biar bot di VPS/server lain bisa manggil gateway ini via HTTPS tailnet — klik Aktifkan, nanti URL-nya muncul. Gateway tetap bind ke 127.0.0.1.')}
            </p>
            {tsStatus && !tsStatus.installed && <p className="settings-note">{tsStatus.error ?? L('Tailscale belum keinstall / belum ada di PATH.')}</p>}
            {tsStatus?.installed && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="settings-note">
                  {tsStatus.running ? (
                    <>
                      <strong>{tsStatus.state}</strong> · {tsStatus.ip || '—'} {tsStatus.dnsName ? `· ${tsStatus.dnsName}` : ''}
                    </>
                  ) : (
                    L('Tailscale belum login / belum Running.')
                  )}
                </div>
                {tsStatus.running && tsStatus.serveUrl && (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="field-label" style={{ margin: 0 }}>{L('URL publik (tailnet)')}</span>
                    <code>{tsStatus.serveUrl}/v1</code>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.musemux.copyText(`${tsStatus.serveUrl}/v1`).then(() => onToast(L('Disalin')))}>
                      {L('Salin')}
                    </button>
                    <span className="settings-note" style={{ margin: 0 }}>{tsStatus.served ? '✓ served' : ''}</span>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refreshTs()} disabled={tsBusy}>
                    {L('Cek ulang')}
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void serveTs()} disabled={tsBusy || !tsStatus.running}>
                    {L('Aktifkan Tailscale serve')}
                  </button>
                </div>
              </div>
            )}
            <GatewayLog requests={gateway.requests ?? []} />
          </section>

          <section className="settings-section">
            <h3>{L('Data & keamanan')}</h3>
            <p className="settings-note">
              Vault: <code>vault.json</code> {L('di folder data. Password dan secret 2FA dienkripsi pakai Windows DPAPI (Electron')}{' '}
              <code>safeStorage</code>{L(', jadi nggak bisa dibaca dari file doang.')}
            </p>
            <p className="mono-path">{settings.dataDir}</p>
            <div className="settings-row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.musemux.openDataDir()}>
                <Icon name="folder-open" size={13} /> {L('Buka folder data')}
              </button>
              <span className="settings-note">{L('{n} akun tersimpan · v{version}', { n: accountCount, version: settings.appVersion })}</span>
            </div>
            <p className="settings-note">
              {L('Backup harian otomatis (8 file terakhir) ada di')} <code>backups/</code>{' '}
              {L('dalam folder data — tapi itu terikat PC ini (DPAPI). Buat pindah PC / backup portabel, pakai export vault: isinya dibuka dulu dari DPAPI lalu dienkripsi pakai passphrase (scrypt + AES-256-GCM).')}
            </p>
            <div className="settings-row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => startBackup('export')} disabled={backupBusy}>
                <Icon name="lock" size={13} /> Export vault…
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => startBackup('import')} disabled={backupBusy}>
                <Icon name="log-out" size={13} /> Import vault…
              </button>
            </div>
            {backupMode && (
              <div className="backup-form">
                <p className="settings-note">
                  {backupMode === 'export'
                    ? L('Bikin file backup (.mhvault) terenkripsi passphrase. Di dalamnya password + secret 2FA semua akun (dibuka dari DPAPI dulu).')
                    : L('Pilih file .mhvault lalu masukin passphrase-nya. Semua akun di app ini bakal DIGANTI sama isi file; kunci gateway & setelan lokal tetap.')}
                </p>
                <div className="settings-row">
                  <input
                    className="input"
                    type="password"
                    value={backupPass}
                    onChange={(e) => setBackupPass(e.target.value)}
                    placeholder={L('passphrase (min. 8 karakter)')}
                    aria-label={L('Passphrase backup vault')}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void runBackup()
                    }}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void runBackup()} disabled={backupBusy}>
                    {backupBusy ? L('Proses…') : backupMode === 'export' ? L('Pilih lokasi…') : L('Pilih file…')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setBackupMode(null)
                      setBackupPass('')
                    }}
                    disabled={backupBusy}
                  >
                    {L('Batal')}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="settings-section">
            <h3>{L('Kesehatan')}</h3>
            <p className="settings-note">
              {L('Status login, perkiraan umur cookie sesi (hatch_sess), kuota terakhir, dan pemakaian gateway per jam. Angka gateway ikut snapshot (refresh otomatis tiap 1,5 dtk).')}
            </p>
            {accounts.length === 0 ? (
              <p className="settings-note">{L('Belum ada akun.')}</p>
            ) : (
              <div className="health-list">
                {accounts.map((a) => {
                  const ck = cookies?.[a.id]
                  const gwAcc = gateway.accounts[a.id]
                  const cooling = Boolean(gwAcc?.cooldownUntil && gwAcc.cooldownUntil > Date.now())
                  const ckText =
                    ck === undefined
                      ? L('cookie …')
                      : !ck.has
                        ? L('cookie nggak ada')
                        : ck.expiresAt
                          ? L('cookie {left}', { left: cookieLeft(ck.expiresAt) })
                          : L('cookie sesi (tanpa expiry)')
                  const quotaText =
                    a.quota && a.quota.ok && a.quota.weeklyUsedPct != null
                      ? L('kuota {pct}%', { pct: a.quota.weeklyUsedPct })
                      : a.quota && a.quota.ok
                        ? L('kuota ?')
                        : L('kuota -')
                  return (
                    <div className="health-row" key={a.id}>
                      <span className={`health-dot${a.runtime.loggedIn ? ' on' : ''}${cooling ? ' warn' : ''}`} title={a.runtime.loggedIn ? L('login') : L('nggak login')} />
                      <strong>{a.label}</strong>
                      <span className="health-meta">{a.runtime.loggedIn ? L('login') : L('nggak login')}</span>
                      <span className={`health-meta${ck && !ck.has ? ' err' : ''}`}>{ckText}</span>
                      <span className="health-meta">
                        {quotaText}
                        {a.quota?.resetText ? ` · ${a.quota.resetText}` : ''}
                      </span>
                      <span className="health-meta">
                        {L('gw {hour}/jam', { hour: gwAcc?.hourly ?? 0 })}
                        {gwAcc?.requests ? ` · ${gwAcc.requests} total` : ''}
                      </span>
                      {cooling && gwAcc?.cooldownUntil && (
                        <span className="health-meta err">
                          {L('istirahat s/d {time}', {
                            time: new Date(gwAcc.cooldownUntil).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                          })}
                        </span>
                      )}
                      {gwAcc?.lastError && !cooling && <span className="health-meta err">err: {gwAcc.lastError.slice(0, 48)}</span>}
                    </div>
                  )
                })}
              </div>
            )}
            {gateway.keys.length > 0 && (
              <div className="health-list health-key-row">
                {gateway.keys.map((k) => (
                  <div className="health-row" key={k.id}>
                    <span className="health-dot on" />
                    <strong>{k.label}</strong>
                    <span className="health-meta">key mh_…{k.hint}</span>
                    <span className="health-meta">
                      {L('gw {hour}/jam · {day} hari ini · {requests} total', { hour: k.hour, day: k.day ?? 0, requests: k.requests })}
                      {k.lastUsedAt ? ` · ${L('terakhir {ago}', { ago: timeAgo(k.lastUsedAt) })}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="usage24-wrap">
              <span className="kw-label">{L('Grafik 24 jam (runtime)')}</span>
              <div className="usage24" role="img" aria-label={L('Grafik pemakaian gateway 24 jam terakhir')}>
                {(gateway.usage24 ?? []).map((n, i) => {
                  const max = Math.max(1, ...(gateway.usage24 ?? []))
                  return (
                    <span
                      key={i}
                      className={`usage24-bar${n > 0 ? ' is-on' : ''}`}
                      style={{ height: `${n > 0 ? Math.max(10, Math.round((n / max) * 100)) : 4}%` }}
                      title={L('{h} jam lalu: {n} req', { h: 23 - i, n })}
                    />
                  )
                })}
              </div>
              <span className="settings-note">
                {L('total {total} req · puncak {peak}/jam · kiri = {left} jam lalu, kanan = jam ini', {
                  total: (gateway.usage24 ?? []).reduce((a, b) => a + b, 0),
                  peak: Math.max(0, ...(gateway.usage24 ?? [])),
                  left: 23
                })}
              </span>
            </div>
            <div className="usage24-wrap">
              <div className="usage-head">
                <span className="kw-label">{L('Riwayat harian (persisten)')}</span>
                <div className="gseg" role="group" aria-label={L('Rentang hari grafik')}>
                  {([7, 30] as const).map((n) => (
                    <button key={n} type="button" className={`gseg-btn${usageRange === n ? ' is-on' : ''}`} onClick={() => setUsageRange(n)}>
                      {L('{n} hari', { n })}
                    </button>
                  ))}
                </div>
              </div>
              <div className={`usage24 usage-daily${usageRange === 30 ? ' is-dense' : ''}`} role="img" aria-label={L('Grafik pemakaian gateway {days} hari terakhir', { days: usageRange })}>
                {dailyBars.map((b) => (
                  <span
                    key={b.day}
                    className={`usage24-bar${b.n > 0 ? ' is-on' : ''}`}
                    style={{ height: `${b.n > 0 ? Math.max(10, Math.round((b.n / dailyMax) * 100)) : 4}%` }}
                    title={L('{day}: {n} req', { day: b.label, n: b.n })}
                  />
                ))}
              </div>
              <span className="settings-note">
                {L('total {total} req dlm {days} hari · tersimpan di vault (nggak ilang kalau app ditutup) · kiri = {left} hari lalu, kanan = hari ini', {
                  total: dailyTotal,
                  days: usageRange,
                  left: usageRange - 1
                })}
              </span>
            </div>
          </section>

          <section className="settings-section">
            <h3>{L('Taste preset (gaya kritik)')}</h3>
            <p className="settings-note">
              {L('System prompt bernama — dipakai di Panel, bisa juga dipanggil bot lewat')}{' '}
              <code>{L('taste: "nama"')}</code> {L('di gateway (chat & panel) atau MCP')} <code>muse_ask</code>.
            </p>
            {(settings.tastes ?? []).length === 0 ? (
              <p className="settings-note">{L('Belum ada taste. Bikin di bawah — mis. “Art Director Ketat”.')}</p>
            ) : (
              <div className="taste-list">
                {(settings.tastes ?? []).map((t) => (
                  <div className="taste-row" key={t.id}>
                    <div className="taste-main">
                      <strong>{t.name}</strong>
                      <span className="taste-preview">
                        {t.prompt.replace(/\s+/g, ' ').slice(0, 110)}
                        {t.prompt.length > 110 ? '…' : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setTasteEditingId(t.id)
                        setTasteName(t.name)
                        setTastePrompt(t.prompt)
                      }}
                      disabled={tasteBusy}
                    >
                      Edit
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void deleteTasteItem(t.id, t.name)} disabled={tasteBusy}>
                      {L('Hapus')}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="taste-form">
              <input
                className="input"
                value={tasteName}
                onChange={(e) => setTasteName(e.target.value.slice(0, 60))}
                placeholder={L('Nama taste (mis. Art Director Ketat)')}
                aria-label={L('Nama taste')}
                disabled={tasteBusy}
              />
              <textarea
                className="input taste-prompt"
                rows={3}
                value={tastePrompt}
                onChange={(e) => setTastePrompt(e.target.value)}
                placeholder={L('System prompt: Kamu art director… nilai komposisi, cahaya, anatomi, konsistensi; kasih revisi konkret.')}
                aria-label={L('Prompt taste')}
                disabled={tasteBusy}
              />
              <div className="settings-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void saveTasteForm()}
                  disabled={tasteBusy || !tasteName.trim() || !tastePrompt.trim()}
                >
                  {tasteEditingId ? 'Update taste' : L('Simpan taste')}
                </button>
                {tasteEditingId && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setTasteEditingId(null)
                      setTasteName('')
                      setTastePrompt('')
                    }}
                    disabled={tasteBusy}
                  >
                    {L('Batal edit')}
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="settings-section">
            <h3>{L('Otomatis & notifikasi')}</h3>
            <p className="settings-note">
              {L('Cek kuota otomatis jalan di background (cuma kalau ada akun yang login), ngisi grafik tren + ngirim alert kalau kuota ≥90%. Notifikasi desktop muncul buat logout, login ulang otomatis, akun diistirahatkan, dan kuota hampir penuh.')}
            </p>
            <label className="checkline">
              <input type="checkbox" checked={autoOn} onChange={(e) => setAutoOn(e.target.checked)} />
              <span>
                {L('Cek kuota otomatis tiap')}{' '}
                <input
                  className="input inline-num"
                  type="number"
                  min={1}
                  max={24}
                  value={autoHours}
                  onChange={(e) => setAutoHours(e.target.value)}
                  aria-label={L('Interval cek kuota otomatis (jam)')}
                />{' '}
                {L('jam')}
                <em> — {L('sekarang: {when}', { when: settings.autoQuotaLastAt ? L('terakhir {ago}', { ago: timeAgo(settings.autoQuotaLastAt) }) : L('belum pernah') })}</em>
              </span>
            </label>
            <label className="checkline">
              <input type="checkbox" checked={notifOn} onChange={(e) => setNotifOn(e.target.checked)} />
              <span>
                {L('Notifikasi desktop Windows')}{' '}
                <em>{L('— toast buat event penting (logout / login ulang / cooldown / kuota ≥90%)')}</em>
              </span>
            </label>
            <div className="settings-row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void saveAuto()} disabled={autoBusy}>
                {autoBusy ? L('Nyimpen…') : L('Simpan otomatis & notifikasi')}
              </button>
            </div>
          </section>

          <HelpSection />

          <section className="settings-section">
            <h3>{L('Catatan risiko')}</h3>
            <p className="settings-note">
              {L('Muse belum resmi dibuka di Indonesia, dan ngegabungin banyak akun buat lolos limit itu nabrak ToS Meta — risikonya akun kena banned. App ini nyimpen semuanya lokal di mesin lu, nggak ada server perantara.')}
            </p>
          </section>

          <p className="settings-note" style={{ textAlign: 'center', marginTop: 14, opacity: 0.8 }}>
            MuseMux v{settings.appVersion} · Windows
          </p>
          </div>
        </div>
      </div>
    </div>
  )
}
