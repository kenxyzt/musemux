export type ProxyMode = 'default' | 'direct' | 'custom'

export interface ProxyConfig {
  mode: ProxyMode
  /** Hanya dipakai kalau mode === 'custom'. Contoh: socks5://user:pass@host:port */
  url?: string
}

export interface QuotaSnapshot {
  checkedAt: number
  ok: boolean
  /** Persentase pemakaian mingguan 0-100 (null kalau nggak kebaca) */
  weeklyUsedPct: number | null
  resetText: string | null
  extraTokensText: string | null
  planText: string | null
  rawText: string | null
  pageUrl: string | null
  error: string | null
}

/** Satu titik riwayat kuota (buat grafik + prediksi kapan penuh). */
export interface QuotaPoint {
  at: number
  pct: number
  resetText: string | null
}

/** Satu giliran bicara di Ruang Grup (diskusi antar akun Muse). */
export interface GroupChatTurn {
  round: number
  accountId: string
  label: string
  text: string
  ms: number
  ok: boolean
  error?: string
}

export interface GroupChatFinal {
  accountId: string
  label: string
  text: string
  ms: number
}

/** Hasil satu sesi Ruang Grup. */
export interface GroupChatResult {
  topic: string
  rounds: number
  participants: { id: string; label: string }[]
  turns: GroupChatTurn[]
  final: GroupChatFinal | null
  summaryError?: string | null
  ms: number
  aborted?: boolean
}

export interface GroupChatStartInput {
  topic: string
  /** id atau label akun; urutan = urutan giliran */
  accountIds: string[]
  rounds: number
  summarize: boolean
  system?: string
  /** lampiran gambar (data URL / http, maks 4) yang ikut di tiap giliran */
  images?: string[]
}

/** Event live ke renderer selama diskusi jalan. */
export interface GroupChatEvent {
  type: 'turn' | 'final'
  turn?: GroupChatTurn
  final?: GroupChatFinal
}

export interface AccountInput {
  label: string
  email: string
  /** undefined = jangan ubah (waktu edit), '' = hapus */
  password?: string
  /** undefined = jangan ubah, '' = hapus. Bisa base32 polos atau link otpauth:// */
  totpSecret?: string
  proxy: ProxyConfig
  tags: string[]
  notes: string
  /** false = akun ini nggak boleh dipake API gateway. Default true. */
  allowApi?: boolean
  /** true = akun disisihkan buat pemakaian manual (nggak dipakai API). Default false. */
  reservedManual?: boolean
}

export interface AccountRuntime {
  loggedIn: boolean
  loading: boolean
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  error: string | null
}

export interface PublicAccount {
  id: string
  label: string
  email: string
  hasPassword: boolean
  hasTotp: boolean
  totpLabel: string | null
  proxy: ProxyConfig
  tags: string[]
  notes: string
  createdAt: number
  updatedAt: number
  lastOpenedAt: number | null
  quota: QuotaSnapshot | null
  /** riwayat kuota (buat grafik tren + prediksi) */
  quotaHistory: QuotaPoint[]
  allowApi: boolean
  /** disematkan ke atas daftar */
  pinned: boolean
  /** disisihkan buat pemakaian manual — nggak dipakai API gateway */
  reservedManual: boolean
  runtime: AccountRuntime
}

export interface GatewayEvent {
  ts: number
  accountId: string | null
  label: string | null
  status: number
  ms: number
  note: string | null
  /** nama key API yang dipake (buat log per-bot; isi prompt nggak pernah dicatat) */
  keyLabel?: string | null
}

/** Kunci API per bot (sub-key): satu gateway bisa punya banyak kunci, masing-masing ada limit & pemakaiannya. */
export interface GatewayKeyPublic {
  id: string
  label: string
  /** 4 huruf terakhir kunci, buat ngenalin */
  hint: string
  createdAt: number
  /** limit req/jam khusus key ini; 0 = tanpa batas tambahan (tetap kena limit per akun) */
  hourlyLimit: number
  /** limit req/hari khusus key ini; 0 = tanpa batas tambahan */
  dailyLimit: number
  /** total request lewat key ini (tersimpan di vault) */
  requests: number
  /** request dalam 1 jam terakhir (runtime, reset kalau app ditutup) */
  hour: number
  /** request hari ini waktu lokal (runtime, reset ganti hari) */
  day: number
  lastUsedAt: number | null
  /** kalau diisi: request pakai key ini selalu ke akun ini (binding peran) */
  accountId?: string | null
}

export interface GatewayKeyInput {
  label: string
  hourlyLimit?: number
  dailyLimit?: number
  accountId?: string | null
}

export interface GatewayKeyCreated {
  id: string
  /** plaintext cuma dikembaliin sekali di sini (udah otomatis dicopy ke clipboard) */
  key: string
}

export interface GatewayAccountState {
  busy: boolean
  hourly: number
  cooldownUntil: number | null
  nextAllowedAt: number | null
  lastError: string | null
  requests: number
}

export interface GatewayRequestLog {
  at: number
  keyLabel: string
  endpoint: string
  status: number
  ok: boolean
  ms: number
}

export interface GatewayPublic {
  enabled: boolean
  running: boolean
  port: number
  /** contoh: http://127.0.0.1:8790/v1 */
  baseUrl: string | null
  error: string | null
  /** kunci API per bot (banyak kunci; lihat GatewayKeyPublic) */
  keys: GatewayKeyPublic[]
  /** nama transport: 'mock' | 'none' | 'muse-web' | ... */
  transport: string
  transportReady: boolean
  /** batas request per akun per jam */
  hourlyLimit: number
  /** jeda minimum antar request per akun (ms) */
  minIntervalMs: number
  /** lama request nunggu antrean slot akun sebelum dibales 429 (ms) */
  queueWaitMs: number
  /** sisihkan X% kuota akun buat manual (0 = mati) */
  reservePct: number
  /** jumlah request sukses lewat key per jam, 24 bucket (paling lama → jam ini; runtime) */
  usage24: number[]
  /** total request gateway per hari lokal (persisten di vault, buat grafik 7/30 hari) */
  usageDaily: Array<{ day: string; count: number }>
  /** 30 log request gateway terakhir (runtime) */
  requests: GatewayRequestLog[]
  /** true = 1 thread Muse per akun dipakai ulang (default false = thread baru tiap request) */
  reuseThread: boolean
  /** webhook alert (Discord/Slack/generic); null = nggak diset */
  webhookUrl: string | null
  stats: { requests: number; ok: number; errors: number; active: number }
  recent: GatewayEvent[]
  accounts: Record<string, GatewayAccountState>
}

export interface GatewayUpdatePatch {
  hourlyLimit?: number
  minIntervalMs?: number
  queueWaitMs?: number
  reuseThread?: boolean
  webhookUrl?: string
  reservePct?: number
}

export interface AlertTestResult {
  ok: boolean
  status?: number
  error?: string
}

export type AccentId = 'amber' | 'blue' | 'violet' | 'emerald' | 'rose'
export type ThemeId = 'dark' | 'light'

export interface PublicSettings {
  defaultProxy: string
  dataDir: string
  appVersion: string
  /** cek kuota otomatis terjadwal */
  autoQuotaEnabled: boolean
  autoQuotaHours: number
  autoQuotaLastAt: number | null
  /** notifikasi native Windows buat event penting */
  desktopNotifications: boolean
  /** preset taste / gaya kritik tersimpan */
  tastes: TastePreset[]
  /** bahasa UI: Indonesia (default) atau English */
  language: 'id' | 'en'
  /** tema UI: gelap (default) atau terang */
  theme: ThemeId
  /** warna aksen */
  accent: AccentId
  /** mulai otomatis saat login Windows (tersembunyi ke tray) */
  launchAtLogin: boolean
  /** tombol tutup jendela menyembunyikan ke tray (bukan keluar) */
  closeToTray: boolean
}

export interface AppState {
  accounts: PublicAccount[]
  settings: PublicSettings
  activeId: string | null
  /** akun kedua yang ditampilin di split view (kanan), null = off */
  splitId: string | null
  /** rasio lebar kiri split view (0.25–0.75) */
  splitRatio: number
  overlay: boolean
  quotaBusy: string[]
  quotaAllRunning: boolean
  gateway: GatewayPublic
}

export interface TotpResult {
  ok: boolean
  code?: string
  remaining?: number
  error?: string
}

export interface CopyResult {
  ok: boolean
  text?: string
  error?: string
}

export interface QuotaCheckResult {
  ok: boolean
  quota?: QuotaSnapshot
  error?: string
}

export type ReloginReason =
  | 'ok'
  | 'already_logged_in'
  | 'no_password_saved'
  | 'needs_email_code'
  | 'needs_2fa'
  | 'needs_passkey'
  | 'bad_credentials'
  | 'captcha'
  | 'form_not_found'
  | 'timeout'
  | 'error'

export interface ReloginResult {
  ok: boolean
  reason: ReloginReason
  message?: string
  ms?: number
}

export interface ProxyTestResult {
  ok: boolean
  status?: number
  ms?: number
  error?: string
}

export interface VaultExportResult {
  ok: boolean
  path?: string
  canceled?: boolean
  error?: string
}

export interface VaultImportResult {
  ok: boolean
  accounts?: number
  canceled?: boolean
  error?: string
}

export interface ViewBounds {
  x: number
  y: number
  width: number
  height: number
}

export type NavAction = 'back' | 'forward' | 'reload' | 'home' | 'stop'
export type CopyField = 'email' | 'password' | 'totp'

/** Jawaban satu akun di Panel / Best-of-N (`POST /v1/panel`). */
export interface PanelAnswer {
  accountId: string
  label: string
  text: string
  ms: number
  ok: boolean
  error?: string
}

export interface PanelResult {
  answers: PanelAnswer[]
  /** kalau judge diminta: penilaian/pemenang dari akun juri */
  judge?: PanelAnswer
  ms: number
  /** id arsip Panel (diisi untuk run dari app; HTTP tidak) */
  historyId?: string
  /** pemenang terdeteksi otomatis dari jawaban Juri (kalau ada) */
  winnerLabel?: string | null
}

export interface UpdaterStatus {
  state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'dev-only'
  currentVersion: string
  packaged: boolean
  version?: string | null
  percent?: number | null
  transferred?: number | null
  total?: number | null
  message?: string | null
}

export interface TailscaleStatus {
  installed: boolean
  running: boolean
  state: string
  dnsName: string
  ip: string
  serveUrl: string
  served: boolean
  error?: string
}

/** Satu arsip hasil Panel / Batch yang tersimpan di vault. */
export interface PanelHistoryEntry {
  id: string
  at: number
  prompt: string
  tasteName: string | null
  accounts: string[]
  answers: PanelAnswer[]
  judge?: PanelAnswer
  /** label akun pemenang (auto dari Juri atau ditandai manual) */
  winnerLabel?: string | null
  favorite?: boolean
  note?: string | null
  imageCount?: number
  source?: 'panel' | 'batch'
  sceneName?: string | null
  /** path file gambar asli (batch) buat replay */
  scenePath?: string | null
}

export interface BatchFileInfo {
  name: string
  path: string
  size: number
}

export interface BatchSceneOverride {
  prompt?: string
  tasteId?: string
}

export interface BatchStartInput {
  files: string[]
  prompt: string
  tasteId?: string
  accounts: string[]
  judge?: boolean
  judgeAccount?: string
  /** override prompt/taste per file (key = path) */
  overrides?: Record<string, BatchSceneOverride>
}

export interface BatchSceneResult {
  name: string
  path: string
  result?: PanelResult
  error?: string
}

export type BatchEvent =
  | { type: 'scene-start'; index: number; total: number; name: string }
  | { type: 'answer'; index: number; answer: PanelAnswer }
  | { type: 'judge'; index: number; judge: PanelAnswer }
  | { type: 'scene-done'; index: number; scene: BatchSceneResult }
  | { type: 'done'; scenes: BatchSceneResult[]; aborted: boolean }

/** Preset "taste" — system prompt bernama (dipakai di Panel, Ruang Grup, gateway & MCP). */
export interface TastePreset {
  id: string
  name: string
  prompt: string
  createdAt: number
  updatedAt: number
}

export interface TasteInput {
  id?: string
  name: string
  prompt: string
}

/** Input IPC Panel (UI → main): main yang nyusun messages + gambar. */
export interface PanelRunInput {
  prompt: string
  images?: string[]
  accounts: string[]
  system?: string
  /** minta 1 akun juri nilai semua jawaban (1 request tambahan) */
  judge?: boolean
  /** id/label akun juri; kosong = otomatis (akun peserta pertama yang jawab sukses) */
  judgeAccount?: string
  /** nama taste yang dipakai (buat arsip riwayat) */
  tasteName?: string
}

/** Event live selama Panel jalan (tiap akun selesai menjawab + hasil juri). */
export type PanelEvent = { type: 'answer'; answer: PanelAnswer } | { type: 'judge'; answer: PanelAnswer }
