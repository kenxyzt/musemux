import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type {
  GatewayAccountState,
  GatewayEvent,
  GatewayRequestLog,
  GroupChatFinal,
  GroupChatResult,
  GroupChatStartInput,
  GroupChatTurn,
  PanelAnswer,
  PanelResult
} from '../shared/types'
import { cleanGroupOptions, GROUP_MAX_PARTICIPANTS, runGroupChat } from './groupchat'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
  /** URL gambar yang dilampirin di pesan ini: data URL (`data:image/png;base64,…`) atau http(s) */
  images?: string[]
}

/**
 * Transport = lapisan yang beneran ngirim prompt ke Muse dan balikin potongan jawaban.
 * Dipisah biar gateway (API, key, scheduler, pengaman) bisa dites & dipakai terlepas
 * dari cara ngobrol ke Muse-nya (mock / web session / protokol Noise).
 */
export interface MuseTransport {
  name: string
  ready: boolean
  chat(accountId: string, messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string>
}

export class GatewayError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Transport palsu buat ngetes gateway tanpa akun Muse (MUSEMUX_GATEWAY_MOCK=1). */
export class MockTransport implements MuseTransport {
  name = 'mock'
  ready = true

  async *chat(accountId: string, messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string> {
    const last = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
    const reply = `[mock ${accountId.slice(0, 6)}] Balesan buat: ${last}`
    const pieces = reply.match(/.{1,8}/gs) ?? [reply]
    for (const piece of pieces) {
      if (signal.aborted) throw new Error('Dibatalkan')
      await new Promise((r) => setTimeout(r, 20))
      yield piece
    }
  }
}

/** Placeholder sampai transport Muse beneran dipasang. */
export class NullTransport implements MuseTransport {
  name = 'none'
  ready = false

  async *chat(): AsyncIterable<string> {
    throw new GatewayError(
      503,
      'transport_not_configured',
      'Transport Muse belum dipasang di build ini. Butuh koneksi ke sesi muse.ai (web session / protokol).'
    )
  }
}

export interface GatewayAccount {
  id: string
  label: string
  allowApi: boolean
  loggedIn: boolean
  quotaPct: number | null
  /** akun ini lagi kebuka di jendela utama */
  uiActive: boolean
}

export interface GatewayConfig {
  port: number
  hourlyLimit: number
  minIntervalMs: number
  /** lama nunggu antrean slot akun sebelum balas 429 (0 = langsung 429) */
  queueWaitMs: number
  /** kunci API per bot (sub-key): id, label, hash sha256, limit req/jam khusus key (0 = tanpa batas key) */
  keys: GatewayKeyCfg[]
  /** sisihkan X% kuota akun buat manual: akun dengan kuota terpakai ≥ (100-reservePct) dilewati API (0 = mati) */
  reservePct?: number
  /** resolve nama/id preset taste → isi system prompt (null = nggak ketemu) */
  resolveTaste?: (ref: string) => string | null
}

export interface GatewayKeyCfg {
  id: string
  label: string
  hash: string
  hourlyLimit: number
  /** limit req/hari khusus key ini; 0 = tanpa batas tambahan */
  dailyLimit?: number
  /** counter harian persisten (YYYY-MM-DD lokal) — diisi vault */
  day?: string
  dayCount?: number
  /** kalau diisi: request key ini cuma boleh ke akun ini */
  accountId?: string | null
}

export interface ApiGatewayOptions extends GatewayConfig {
  transport: MuseTransport
  listAccounts(): GatewayAccount[]
  onChange(): void
  /** dipanggil kalau satu akun masuk cooldown gara-gara FAILURE_THRESHOLD error beruntun */
  onAccountCooldown?(info: { accountId: string; label: string; until: number; error: string }): void
  /** dipanggil tiap request sah lewat satu key (buat counter pemakaian per bot) */
  onKeyUsed?(keyId: string): void
  /** dipanggil waktu limit key (per jam/per hari) nolak request */
  onKeyLimited?(info: { keyId: string; label: string; kind: 'hourly' | 'daily'; retryAfterSec: number }): void
  /** khusus tes: jeda sebelum header SSE di-commit (default 12000ms) */
  streamCommitMs?: number
}

export interface GatewayRuntime {
  running: boolean
  port: number
  error: string | null
  stats: { requests: number; ok: number; errors: number; active: number }
  recent: GatewayEvent[]
  accounts: Record<string, GatewayAccountState>
  /** pemakaian per key: 1 jam terakhir & hari ini (runtime) */
  keys: Record<string, { hour: number; day: number }>
  /** jumlah request sukses lewat key per jam, 24 bucket (paling lama → jam ini; runtime) */
  usage24: number[]
  /** 30 log request terakhir */
  requests: GatewayRequestLog[]
}

interface KeyState {
  hourly: number[]
  /** YYYY-MM-DD lokal hari ini */
  day: string
  dayCount: number
}

/** Tanggal lokal YYYY-MM-DD (buat reset counter harian). */
function localDayKey(now: number): string {
  const d = new Date(now)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const HOUR_MS = 60 * 60 * 1000
const FAILURE_THRESHOLD = 3
const FAILURE_COOLDOWN_MS = 30 * 60 * 1000
const MAX_RECENT = 8
/** batas body request: 4 gambar × ~10jt char data URL + teks masih muat */
const MAX_BODY = 44 * 1024 * 1024
/** input gambar (vision): maks 4 gambar per request, tiap data URL maks 10jt karakter (≈7,5MB file) */
const MAX_IMAGES = 4
const MAX_IMAGE_DATAURL = 10_000_000
/** maksimal akun peserta Panel / Best-of-N (`POST /v1/panel`) */
const PANEL_MAX_ACCOUNTS = 4
/** maksimal akun berbeda yang dicoba dalam satu request (failover) */
const MAX_ATTEMPTS = 2
/** buat stream: kalau belum ada teks selama ini, header SSE dikirim (mulai ping) dan failover ditutup */
const STREAM_COMMIT_MS = 12000
/** akun lagi sibuk: kapan kira-kira bisa dicek lagi */
const BUSY_RETRY_MS = 1500

interface RtState {
  busy: boolean
  nextAllowedAt: number
  cooldownUntil: number
  failures: number
  hourly: number[]
  lastUsedAt: number
  lastError: string | null
  requests: number
}

type PickResult =
  | { account: GatewayAccount; state: RtState }
  | { status: number; code: string; message: string; retryAfterSec?: number }

type JsonHeaders = Record<string, string>

const CORS: JsonHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
}

/**
 * API gateway OpenAI-compatible lokal (127.0.0.1 doang) + scheduler yang jaga akun:
 *  - satu request jalan per akun, ada jeda minIntervalMs + jitter setelah tiap request
 *  - batas hourlyLimit request/jam per akun
 *  - 3x gagal beruntun → akun diistirahatkan 30 menit
 *  - kalau semua akun lagi jeda/sibuk: request nunggu antrean sampai queueWaitMs (bukan langsung 429)
 *  - kalau satu akun error SEBELUM ngeluarin teks: otomatis coba akun lain (maks MAX_ATTEMPTS)
 *  - akun yang lagi kebuka di UI utama dihindari kalau ada akun lain
 *  - pilih akun dengan kuota mingguan terpakai paling kecil dulu
 */
export class ApiGateway {
  private cfg: GatewayConfig
  private transport: MuseTransport
  private listAccounts: () => GatewayAccount[]
  private onChange: () => void
  private onCooldown?: (info: { accountId: string; label: string; until: number; error: string }) => void
  private onKeyUsed?: (keyId: string) => void
  private onKeyLimited?: (info: { keyId: string; label: string; kind: 'hourly' | 'daily'; retryAfterSec: number }) => void
  private streamCommitMs: number
  private recentRequests: GatewayRequestLog[] = []

  private server: Server | null = null
  private running = false
  private lastError: string | null = null
  private boundPort: number | null = null
  private states = new Map<string, RtState>()
  private keyStates = new Map<string, KeyState>()
  private usageHours = new Map<number, number>()
  private stats = { requests: 0, ok: 0, errors: 0, active: 0 }
  private recent: GatewayEvent[] = []
  private waiters: Array<() => void> = []

  constructor(opts: ApiGatewayOptions) {
    this.cfg = {
      port: opts.port,
      hourlyLimit: opts.hourlyLimit,
      minIntervalMs: opts.minIntervalMs,
      queueWaitMs: opts.queueWaitMs ?? 0,
      keys: opts.keys ?? [],
      reservePct: opts.reservePct ?? 0,
      resolveTaste: opts.resolveTaste
    }
    this.transport = opts.transport
    this.listAccounts = opts.listAccounts
    this.onChange = opts.onChange
    this.onCooldown = opts.onAccountCooldown
    this.onKeyUsed = opts.onKeyUsed
    this.onKeyLimited = opts.onKeyLimited
    this.streamCommitMs = opts.streamCommitMs ?? STREAM_COMMIT_MS
  }

  isRunning(): boolean {
    return this.running
  }

  configure(patch: Partial<GatewayConfig>): void {
    this.cfg = { ...this.cfg, ...patch }
  }

  private noteRequest(keyLabel: string, endpoint: string, status: number, ms: number): void {
    this.recentRequests.unshift({ at: Date.now(), keyLabel, endpoint, status, ok: status >= 200 && status < 400, ms: Math.max(0, Math.round(ms)) })
    if (this.recentRequests.length > 50) this.recentRequests.length = 50
  }

  runtime(): GatewayRuntime {
    const accounts: Record<string, GatewayAccountState> = {}
    const now = Date.now()
    for (const a of this.listAccounts()) {
      const s = this.states.get(a.id)
      accounts[a.id] = {
        busy: s?.busy ?? false,
        hourly: s ? this.prune(s).hourly.length : 0,
        cooldownUntil: s && s.cooldownUntil > now ? s.cooldownUntil : null,
        nextAllowedAt: s && s.nextAllowedAt > now ? s.nextAllowedAt : null,
        lastError: s?.lastError ?? null,
        requests: s?.requests ?? 0
      }
    }
    const keysUsage: Record<string, { hour: number; day: number }> = {}
    for (const k of this.cfg.keys) keysUsage[k.id] = { hour: this.keyHour(k.id, now), day: this.keyDay(k.id, now) }
    const curHour = Math.floor(now / HOUR_MS)
    const usage24: number[] = []
    for (let i = 23; i >= 0; i--) usage24.push(this.usageHours.get(curHour - i) ?? 0)
    return {
      running: this.running,
      port: this.boundPort ?? this.cfg.port,
      error: this.lastError,
      stats: { ...this.stats },
      recent: this.recent.slice(0, MAX_RECENT),
      accounts,
      keys: keysUsage,
      usage24,
      requests: this.recentRequests.slice(0, 30)
    }
  }

  async start(): Promise<void> {
    if (this.running) return
    this.lastError = null
    await new Promise<void>((resolve) => {
      const server = createServer((req, res) => {
        void this.handle(req, res).catch((err: unknown) => {
          try {
            jsonError(res, 500, 'internal_error', err instanceof Error ? err.message : String(err), CORS)
          } catch {
            /* noop */
          }
        })
      })
      server.once('error', (err: NodeJS.ErrnoException) => {
        this.server = null
        this.running = false
        this.boundPort = null
        this.lastError = err.code === 'EADDRINUSE' ? `Port ${this.cfg.port} udah dipake program lain` : err.message
        resolve()
      })
      server.listen(this.cfg.port, '127.0.0.1', () => {
        this.server = server
        this.running = true
        this.boundPort = this.cfg.port
        resolve()
      })
    })
    this.onChange()
  }

  async stop(): Promise<void> {
    const s = this.server
    this.server = null
    this.running = false
    this.boundPort = null
    if (s) {
      try {
        s.closeAllConnections()
      } catch {
        /* noop */
      }
      await new Promise<void>((resolve) => s.close(() => resolve()))
    }
    this.wakeWaiters()
    this.onChange()
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const t0 = Date.now()
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname.replace(/\/+$/, '') || '/'

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS)
      res.end()
      return
    }
    if (req.method === 'GET' && (path === '/healthz' || path === '/health')) {
      json(res, 200, { ok: true, service: 'musemux-gateway' }, CORS)
      return
    }

    const key = this.authorizedKey(req)
    if (!key) {
      jsonError(res, 401, 'invalid_api_key', 'API key nggak valid. Header: Authorization: Bearer <kunci gateway>.', CORS)
      return
    }

    if (req.method === 'GET' && path === '/stats') {
      const rt = this.runtime()
      json(res, 200, {
        ok: true,
        running: rt.running,
        stats: rt.stats,
        hourlyLimit: this.cfg.hourlyLimit,
        accounts: rt.accounts,
        keys: rt.keys,
        usage24: rt.usage24
      }, CORS)
      return
    }

    // Info pemakaian & sisa limit khusus key ini (nggak dihitung sebagai request; tetap bisa dibaca walau key lagi kena limit)
    if (req.method === 'GET' && (path === '/v1/usage' || path === '/usage')) {
      const rt = this.runtime()
      const hourUsed = rt.keys[key.id]?.hour ?? 0
      const dayUsed = rt.keys[key.id]?.day ?? 0
      const retry = this.keyRetryAfterSec(key)
      const list = this.listAccounts()
      json(
        res,
        200,
        {
          object: 'usage',
          key: { id: key.id, label: key.label },
          limits: {
            hourlyLimit: key.hourlyLimit,
            dailyLimit: key.dailyLimit ?? 0,
            hourUsed,
            dayUsed,
            hourlyRemaining: key.hourlyLimit > 0 ? Math.max(0, key.hourlyLimit - hourUsed) : null,
            dailyRemaining: (key.dailyLimit ?? 0) > 0 ? Math.max(0, (key.dailyLimit ?? 0) - dayUsed) : null,
            limited: retry ? retry.kind : null,
            retryAfterSec: retry ? retry.retryAfterSec : null
          },
          pool: {
            accounts: list.length,
            accountsLoggedIn: list.filter((a) => a.loggedIn).length,
            accountsAllowed: list.filter((a) => a.loggedIn && a.allowApi).length
          },
          usage24: rt.usage24,
          requests: rt.requests.slice(0, 10)
        },
        CORS
      )
      return
    }

    // limit khusus key (per bot) — di luar limit per akun
    const keyRetry = this.keyRetryAfterSec(key)
    if (keyRetry) {
      this.stats.errors++
      res.setHeader('Retry-After', String(keyRetry.retryAfterSec))
      if (keyRetry.kind === 'daily') {
        jsonError(res, 429, 'key_daily_limited', `Batas harian key "${key.label}" (${key.dailyLimit} req/hari) abis. Coba lagi ${keyRetry.retryAfterSec} dtk lagi (reset tengah malam).`, CORS)
      } else {
        jsonError(res, 429, 'key_rate_limited', `Batas key "${key.label}" (${key.hourlyLimit} req/jam) abis. Coba lagi ${keyRetry.retryAfterSec} dtk lagi.`, CORS)
      }
      try {
        this.onKeyLimited?.({ keyId: key.id, label: key.label, kind: keyRetry.kind, retryAfterSec: keyRetry.retryAfterSec })
      } catch {
        /* noop */
      }
      return
    }
    this.noteKeyRequest(key)

    if (req.method === 'GET' && (path === '/v1/models' || path === '/models')) {
      json(res, 200, { object: 'list', data: [{ id: 'muse', object: 'model', created: 0, owned_by: 'musemux' }] }, CORS)
      return
    }

    if (req.method === 'POST' && (path === '/v1/chat/completions' || path === '/chat/completions')) {
      const started = Date.now()
      await this.chatCompletions(req, res, t0, key)
      this.noteRequest(key.label, 'chat', res.statusCode, Date.now() - started)
      return
    }

    if (req.method === 'POST' && (path === '/v1/groupchat' || path === '/groupchat')) {
      const started = Date.now()
      await this.groupChatHttp(req, res, key)
      this.noteRequest(key.label, 'groupchat', res.statusCode, Date.now() - started)
      return
    }

    if (req.method === 'POST' && (path === '/v1/panel' || path === '/panel')) {
      const started = Date.now()
      await this.panelHttp(req, res, key)
      this.noteRequest(key.label, 'panel', res.statusCode, Date.now() - started)
      return
    }

    jsonError(
      res,
      404,
      'not_found',
      `Endpoint ${req.method} ${path} nggak ada. Yang tersedia: GET /v1/models, GET /v1/usage, POST /v1/chat/completions, POST /v1/groupchat, POST /v1/panel.`,
      CORS
    )
  }

  private authorizedKey(req: IncomingMessage): GatewayKeyCfg | null {
    const header = String(req.headers.authorization ?? '').trim()
    const m = /^Bearer\s+(.+)$/i.exec(header)
    if (!m) return null
    const got = createHash('sha256').update(m[1].trim()).digest('hex')
    const a = Buffer.from(got)
    for (const k of this.cfg.keys) {
      const b = Buffer.from(k.hash)
      if (a.length === b.length && timingSafeEqual(a, b)) return k
    }
    return null
  }

  /** Berapa request key ini dalam 1 jam terakhir (runtime; array di-prune). */
  private keyHour(keyId: string, now: number): number {
    const s = this.keyStates.get(keyId)
    if (!s) return 0
    const cutoff = now - HOUR_MS
    if (s.hourly.length > 0 && s.hourly[0] < cutoff) s.hourly = s.hourly.filter((t) => t > cutoff)
    return s.hourly.length
  }

  private ensureKeyState(keyId: string, now: number): KeyState {
    let s = this.keyStates.get(keyId)
    if (!s) {
      const cfgKey = this.cfg.keys.find((k) => k.id === keyId)
      const today = localDayKey(now)
      const seed = cfgKey?.day === today ? Math.max(0, Math.floor(cfgKey.dayCount ?? 0)) : 0
      s = { hourly: [], day: today, dayCount: seed }
      this.keyStates.set(keyId, s)
    }
    if (s.day !== localDayKey(now)) {
      s.day = localDayKey(now)
      s.dayCount = 0
    }
    const cutoff = now - HOUR_MS
    if (s.hourly.length > 0 && s.hourly[0] < cutoff) s.hourly = s.hourly.filter((t) => t > cutoff)
    return s
  }

  /** Jumlah request key ini hari ini (reset otomatis ganti hari lokal). */
  private keyDay(keyId: string, now: number): number {
    return this.ensureKeyState(keyId, now).dayCount
  }

  /** Kalau limit key ini abis → jenis limit + berapa detik lagi sampai slot kebuka; null = boleh lewat. */
  private keyRetryAfterSec(key: GatewayKeyCfg): { kind: 'hourly' | 'daily'; retryAfterSec: number } | null {
    const now = Date.now()
    const s = this.ensureKeyState(key.id, now)
    if (key.hourlyLimit && key.hourlyLimit > 0 && s.hourly.length >= key.hourlyLimit) {
      const oldest = s.hourly[0] ?? now
      return { kind: 'hourly', retryAfterSec: Math.max(1, Math.ceil((oldest + HOUR_MS - now) / 1000)) }
    }
    if (key.dailyLimit && key.dailyLimit > 0 && s.dayCount >= key.dailyLimit) {
      const endOfDay = new Date(now)
      endOfDay.setHours(24, 0, 0, 0)
      return { kind: 'daily', retryAfterSec: Math.max(1, Math.ceil((endOfDay.getTime() - now) / 1000)) }
    }
    return null
  }

  private noteKeyRequest(key: GatewayKeyCfg): void {
    const now = Date.now()
    const s = this.ensureKeyState(key.id, now)
    s.hourly.push(now)
    s.dayCount += 1
    const bucket = Math.floor(now / HOUR_MS)
    this.usageHours.set(bucket, (this.usageHours.get(bucket) ?? 0) + 1)
    for (const k of [...this.usageHours.keys()]) if (k < bucket - 23) this.usageHours.delete(k)
    try {
      this.onKeyUsed?.(key.id)
    } catch {
      /* noop */
    }
  }

  private async chatCompletions(req: IncomingMessage, res: ServerResponse, t0: number, key: GatewayKeyCfg): Promise<void> {
    let body: { messages?: unknown; stream?: unknown; taste?: unknown; stream_options?: { include_usage?: unknown } }
    try {
      body = JSON.parse(await readBody(req, MAX_BODY)) as typeof body
    } catch (err) {
      jsonError(res, 400, 'invalid_request_error', err instanceof GatewayError ? err.message : 'Body harus JSON valid.', CORS)
      return
    }
    if (!body || typeof body !== 'object') {
      jsonError(res, 400, 'invalid_request_error', 'Body harus objek JSON.', CORS)
      return
    }

    let messages: ChatMessage[]
    try {
      messages = normalizeMessages(body.messages)
    } catch (err) {
      if (err instanceof GatewayError) {
        this.stats.errors++
        jsonError(res, err.status, err.code, err.message, CORS)
        return
      }
      throw err
    }
    if (messages.length === 0) {
      jsonError(res, 400, 'invalid_request_error', 'messages wajib diisi (array role+content).', CORS)
      return
    }
    const imageCount = messages.reduce((n, m) => n + (m.images?.length ?? 0), 0)
    if (imageCount > MAX_IMAGES) {
      this.stats.errors++
      jsonError(res, 400, 'invalid_image', `Maksimal ${MAX_IMAGES} gambar per request (kepake ${imageCount}).`, CORS)
      return
    }
    const tasteRef = typeof body.taste === 'string' ? body.taste.trim() : ''
    if (tasteRef) {
      const tastePrompt = this.cfg.resolveTaste?.(tasteRef) ?? null
      if (!tastePrompt) {
        this.stats.errors++
        jsonError(res, 400, 'taste_not_found', `Taste "${tasteRef}" nggak ketemu. Bikin dulu di Pengaturan → Taste preset.`, CORS)
        return
      }
      messages = [{ role: 'system', content: tastePrompt }, ...messages]
    }

    const stream = body.stream === true
    const includeUsage = body.stream_options?.include_usage === true
    const model = 'muse'
    const created = Math.floor(Date.now() / 1000)
    const id = `chatcmpl-${randomBytes(8).toString('hex')}`

    this.stats.requests++
    const deadline = t0 + Math.max(0, this.cfg.queueWaitMs)
    const tried = new Set<string>()
    const controller = new AbortController()
    let finished = false
    res.on('close', () => {
      if (!finished) controller.abort()
    })

    let streamStarted = false
    let pingTimer: NodeJS.Timeout | null = null
    let outcomeStatus = 502
    let outcomeNote: string | null = null
    let lastAccount: GatewayAccount | null = null
    let lastAttemptErr: { status: number; code: string; message: string } | null = null
    const retryNotes: string[] = []

    const commitStream = (): void => {
      if (streamStarted || res.headersSent || res.writableEnded) return
      streamStarted = true
      res.writeHead(200, {
        ...CORS,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })
      // Agent kadang mikir lama — kirim komentar SSE tiap 10 dtk biar client nggak timeout
      pingTimer = setInterval(() => {
        if (!res.writableEnded) {
          try {
            res.write(': ping\n\n')
          } catch {
            /* noop */
          }
        }
      }, 10000)
      sse(res, {
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]
      })
    }

    const respondFinal = (status: number, code: string, message: string, retryAfterSec?: number): void => {
      if (streamStarted && !res.writableEnded) {
        sse(res, { error: { message, type: code, code } })
        res.write('data: [DONE]\n\n')
        res.end()
      } else if (!res.headersSent) {
        if (retryAfterSec) res.setHeader('Retry-After', String(retryAfterSec))
        jsonError(res, status, code, message, CORS)
      } else if (!res.writableEnded) {
        res.end()
      }
    }

    try {
      while (true) {
        // NB: pickAccount() → state.busy = true mesti sinkron (tanpa await di antaranya) biar dua request
        // barengan nggak ngambil akun yang sama. Await cuma ada di dalem loop antrean ini.
        let pick = this.pickAccount(tried, key.accountId)
        while (!('account' in pick) && pick.status === 429 && this.cfg.queueWaitMs > 0 && !controller.signal.aborted) {
          const remain = deadline - Date.now()
          const need = (pick.retryAfterSec ?? 5) * 1000
          if (remain < 400 || need > remain + BUSY_RETRY_MS) break
          await this.waitForChange(Math.min(need, remain))
          if (controller.signal.aborted) break
          pick = this.pickAccount(tried, key.accountId)
        }
        if (!('account' in pick)) {
          if (controller.signal.aborted) {
            outcomeStatus = 499
            outcomeNote = 'Client nutup koneksi'
            break
          }
          const fin = lastAttemptErr
            ? { status: lastAttemptErr.status, code: lastAttemptErr.code, message: lastAttemptErr.message }
            : { status: pick.status, code: pick.code, message: pick.message }
          outcomeStatus = fin.status
          outcomeNote = [...retryNotes, fin.message].join(' | ')
          this.stats.errors++
          respondFinal(fin.status, fin.code, fin.message, lastAttemptErr ? undefined : pick.retryAfterSec)
          break
        }

        const { account, state } = pick
        tried.add(account.id)
        lastAccount = account
        state.busy = true
        state.requests++
        this.stats.active++

        let text = ''
        let pieces = 0
        let success = false
        let attemptErr: { status: number; code: string; message: string } | null = null
        let commitTimer: NodeJS.Timeout | null = null

        try {
          if (stream && !streamStarted) {
            // Tunda commit header SSE bentar: kalau transport gagal sebelum ada teks, masih bisa failover
            commitTimer = setTimeout(() => {
              commitTimer = null
              if (!res.writableEnded) commitStream()
            }, this.streamCommitMs)
          }
          for await (const piece of this.transport.chat(account.id, messages, controller.signal)) {
            if (stream) {
              if (commitTimer) {
                clearTimeout(commitTimer)
                commitTimer = null
              }
              if (!streamStarted) commitStream()
              sse(res, {
                id,
                object: 'chat.completion.chunk',
                created,
                model,
                choices: [{ index: 0, delta: { content: piece }, finish_reason: null }]
              })
            }
            pieces++
            text += piece
          }
          if (commitTimer) {
            clearTimeout(commitTimer)
            commitTimer = null
          }

          const usage = estimateUsage(messages, text)
          if (stream) {
            if (!streamStarted) commitStream()
            sse(res, { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
            if (includeUsage) {
              sse(res, { id, object: 'chat.completion.chunk', created, model, choices: [], usage })
            }
            res.write('data: [DONE]\n\n')
            res.end()
          } else {
            json(
              res,
              200,
              {
                id,
                object: 'chat.completion',
                created,
                model,
                choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
                usage
              },
              CORS
            )
          }
          success = true
        } catch (err) {
          if (commitTimer) {
            clearTimeout(commitTimer)
            commitTimer = null
          }
          const ge = err instanceof GatewayError ? err : null
          attemptErr = {
            status: ge?.status ?? 502,
            code: ge?.code ?? 'upstream_error',
            message: err instanceof Error ? err.message : String(err)
          }
        }

        if (success) {
          outcomeStatus = 200
          outcomeNote = retryNotes.length ? retryNotes.join(' | ') : null
          this.onSuccess(state)
          state.busy = false
          this.stats.active = Math.max(0, this.stats.active - 1)
          this.wakeWaiters()
          break
        }

        const ae = attemptErr as { status: number; code: string; message: string }
        this.onFailure(account, state, ae.message)
        const canRetry = pieces === 0 && !streamStarted && !controller.signal.aborted && tried.size < MAX_ATTEMPTS
        state.busy = false
        this.stats.active = Math.max(0, this.stats.active - 1)

        if (canRetry) {
          retryNotes.push(`failover ${tried.size}: ${ae.message.slice(0, 70)}`)
          lastAttemptErr = ae
          this.wakeWaiters()
          continue
        }

        outcomeStatus = ae.status
        outcomeNote = [...retryNotes, ae.message].join(' | ')
        this.stats.errors++
        respondFinal(ae.status, ae.code, ae.message)
        this.wakeWaiters()
        break
      }
    } finally {
      finished = true
      if (pingTimer) clearInterval(pingTimer)
      this.pushEvent(lastAccount?.id ?? null, lastAccount?.label ?? null, outcomeStatus, t0, outcomeNote, key.label)
      this.onChange()
      this.wakeWaiters()
    }
  }

  /**
   * Tanya SATU akun tertentu (dipakai orkestrator Ruang Grup). Nunggu giliran pacing akun itu
   * (jeda minIntervalMs / sibuk), nggak failover ke akun lain. Throw GatewayError kalau gagal.
   */
  async askAccount(accountId: string, messages: ChatMessage[], signal?: AbortSignal): Promise<{ text: string; ms: number }> {
    const t0 = Date.now()
    const acc = this.listAccounts().find((a) => a.id === accountId)
    if (!acc) throw new GatewayError(404, 'account_not_found', 'Akun peserta nggak ketemu.')
    if (!acc.loggedIn) throw new GatewayError(503, 'account_logged_out', `Akun "${acc.label}" belum login.`)
    if (!acc.allowApi) throw new GatewayError(503, 'account_not_allowed', `Akun "${acc.label}" dimatiin buat API.`)
    const st = this.st(acc.id)
    const deadline = t0 + Math.max(this.cfg.queueWaitMs, 30000)

    // tunggu giliran: cooldown / limit jam → gagal cepat; sibuk / jeda pacing → tunggu sebentar
    while (true) {
      if (signal?.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
      const now = Date.now()
      if (now < st.cooldownUntil) {
        throw new GatewayError(429, 'account_cooldown', `Akun "${acc.label}" lagi istirahat ${Math.ceil((st.cooldownUntil - now) / 1000)} dtk.`)
      }
      if (st.hourly.length >= this.cfg.hourlyLimit) {
        throw new GatewayError(429, 'rate_limited', `Akun "${acc.label}" udah kena limit ${this.cfg.hourlyLimit} req/jam.`)
      }
      if (!st.busy && now >= st.nextAllowedAt) break
      const remain = deadline - now
      if (remain <= 0) throw new GatewayError(429, 'rate_limited', `Akun "${acc.label}" belum bisa dipake (sibuk/jeda).`)
      const waitFor = st.busy ? BUSY_RETRY_MS : Math.max(50, st.nextAllowedAt - now)
      await this.waitForChange(Math.min(waitFor, remain, BUSY_RETRY_MS))
    }

    st.busy = true
    st.requests++
    this.stats.requests++
    this.stats.active++
    let text = ''
    let failed: unknown = null
    const ctrl = new AbortController()
    const onAbort = (): void => ctrl.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      for await (const piece of this.transport.chat(acc.id, messages, ctrl.signal)) text += piece
    } catch (err) {
      failed = err
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
    st.busy = false
    this.stats.active = Math.max(0, this.stats.active - 1)

    if (failed === null) {
      this.onSuccess(st)
      this.wakeWaiters()
      this.onChange()
      return { text, ms: Date.now() - t0 }
    }
    const msg = failed instanceof Error ? failed.message : String(failed)
    this.onFailure(acc, st, msg)
    this.wakeWaiters()
    this.onChange()
    if (failed instanceof GatewayError) throw failed
    throw new GatewayError(502, 'upstream_error', msg)
  }

  /**
   * Ruang Grup: diskusi bergiliran antar akun Muse. Peserta disebut pakai id ATAU label akun.
   * Dipakai UI (IPC) dan endpoint HTTP POST /v1/groupchat.
   */
  async groupChat(
    input: GroupChatStartInput & {
      signal?: AbortSignal
      onTurn?: (turn: GroupChatTurn) => void
      onFinal?: (final: GroupChatFinal) => void
    }
  ): Promise<GroupChatResult> {
    let opts: ReturnType<typeof cleanGroupOptions>
    try {
      opts = cleanGroupOptions({ topic: input?.topic ?? '', rounds: Number(input?.rounds ?? 1), summarize: input?.summarize, system: input?.system })
    } catch (err) {
      throw new GatewayError(400, 'invalid_request_error', err instanceof Error ? err.message : 'Input nggak valid')
    }
    const all = this.listAccounts()
    const refs = Array.isArray(input?.accountIds) ? input.accountIds : []
    const picked: GatewayAccount[] = []
    const seen = new Set<string>()
    for (const ref of refs) {
      const k = String(ref ?? '').trim()
      if (!k) continue
      const found = all.find((a) => a.id === k) ?? all.find((a) => a.label.toLowerCase() === k.toLowerCase())
      if (!found) throw new GatewayError(404, 'account_not_found', `Akun "${k}" nggak ketemu.`)
      if (seen.has(found.id)) continue
      seen.add(found.id)
      picked.push(found)
    }
    if (picked.length === 0) throw new GatewayError(400, 'invalid_request_error', 'Pilih minimal 1 akun peserta (accounts: [id atau label]).')
    if (picked.length > GROUP_MAX_PARTICIPANTS) {
      throw new GatewayError(400, 'invalid_request_error', `Maksimal ${GROUP_MAX_PARTICIPANTS} peserta per diskusi.`)
    }
    for (const a of picked) {
      if (!a.loggedIn) throw new GatewayError(503, 'account_logged_out', `Akun "${a.label}" belum login — login dulu di app.`)
      if (!a.allowApi) throw new GatewayError(503, 'account_not_allowed', `Akun "${a.label}" dimatiin buat API (Edit akun → "Boleh dipakai API").`)
    }
    return runGroupChat(
      { topic: opts.topic, rounds: opts.rounds, summarize: opts.summarize, system: opts.system, images: opts.images },
      {
        participants: picked.map((a) => ({ id: a.id, label: a.label })),
        ask: (id, msgs, sig) => this.askAccount(id, msgs, sig),
        onTurn: input.onTurn,
        onFinal: input.onFinal,
        signal: input.signal
      }
    )
  }

  private async groupChatHttp(req: IncomingMessage, res: ServerResponse, key: GatewayKeyCfg): Promise<void> {
    type Body = { topic?: unknown; accounts?: unknown; accountIds?: unknown; rounds?: unknown; summarize?: unknown; system?: unknown; images?: unknown }
    let body: Body
    try {
      body = JSON.parse(await readBody(req, MAX_BODY)) as Body
    } catch (err) {
      jsonError(res, 400, 'invalid_request_error', err instanceof GatewayError ? err.message : 'Body harus JSON valid.', CORS)
      return
    }
    if (!body || typeof body !== 'object') {
      jsonError(res, 400, 'invalid_request_error', 'Body harus objek JSON.', CORS)
      return
    }
    const refs = (Array.isArray(body.accounts) ? body.accounts : Array.isArray(body.accountIds) ? body.accountIds : []) as string[]
    const images = Array.isArray(body.images) ? body.images.filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, MAX_IMAGES) : undefined
    try {
      const result = await this.groupChat({
        topic: String(body.topic ?? ''),
        accountIds: refs,
        rounds: Number(body.rounds ?? 1),
        summarize: body.summarize !== false,
        system: typeof body.system === 'string' ? body.system : undefined,
        images
      })
      json(res, 200, { id: `group-${randomBytes(8).toString('hex')}`, object: 'groupchat', keyLabel: key.label, ...result }, CORS)
    } catch (err) {
      const ge = err instanceof GatewayError ? err : null
      jsonError(res, ge?.status ?? 502, ge?.code ?? 'upstream_error', err instanceof Error ? err.message : 'Diskusi grup gagal', CORS)
    }
  }

  /**
   * Panel / Best-of-N: kirim prompt (boleh + gambar) yang SAMA ke beberapa akun Muse (maks 4),
   * semua jawaban dikumpulin buat dibandingin. Endpoint HTTP POST /v1/panel.
   */
  async panelChat(input: {
    messages: ChatMessage[]
    accounts?: string[]
    signal?: AbortSignal
    onAnswer?: (answer: PanelAnswer) => void
    judge?: boolean
    judgeAccount?: string
    onJudge?: (judge: PanelAnswer) => void
  }): Promise<PanelResult> {
    const started = Date.now()
    const all = this.listAccounts()
    const refs = Array.isArray(input.accounts) ? input.accounts.map((x) => String(x ?? '').trim()).filter(Boolean) : []
    let picked: GatewayAccount[] = []
    if (refs.length > 0) {
      const seen = new Set<string>()
      for (const k of refs) {
        const found = all.find((a) => a.id === k) ?? all.find((a) => a.label.toLowerCase() === k.toLowerCase())
        if (!found) throw new GatewayError(404, 'account_not_found', `Akun "${k}" nggak ketemu.`)
        if (seen.has(found.id)) continue
        seen.add(found.id)
        picked.push(found)
      }
    } else {
      picked = all.filter((a) => a.loggedIn && a.allowApi).slice(0, PANEL_MAX_ACCOUNTS)
    }
    if (picked.length === 0) {
      throw new GatewayError(400, 'invalid_request_error', 'Nggak ada akun peserta (accounts: [id atau label]) / akun login yang bisa dipakai.')
    }
    if (picked.length > PANEL_MAX_ACCOUNTS) {
      throw new GatewayError(400, 'invalid_request_error', `Maksimal ${PANEL_MAX_ACCOUNTS} akun per panel.`)
    }
    const answers: PanelAnswer[] = []
    for (const a of picked) {
      if (input.signal?.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
      const t0 = Date.now()
      try {
        const res = await this.askAccount(a.id, input.messages, input.signal)
        const answer: PanelAnswer = { accountId: a.id, label: a.label, text: res.text.trim(), ms: res.ms, ok: true }
        answers.push(answer)
        input.onAnswer?.(answer)
      } catch (err) {
        const msg = err instanceof GatewayError ? err.message : err instanceof Error ? err.message : String(err)
        const answer: PanelAnswer = { accountId: a.id, label: a.label, text: '', ms: Date.now() - t0, ok: false, error: msg }
        answers.push(answer)
        input.onAnswer?.(answer)
      }
    }
    if (answers.every((x) => !x.ok)) {
      throw new GatewayError(503, 'no_accounts', `Semua akun gagal jawab: ${answers.map((x) => `${x.label}: ${x.error}`).join('; ')}`)
    }
    let judge: PanelAnswer | undefined
    if (input.judge) {
      const okAnswers = answers.filter((a) => a.ok && a.text)
      const ref = input.judgeAccount?.trim()
      const judgeAcc = ref
        ? all.find((a) => a.id === ref) ?? all.find((a) => a.label.toLowerCase() === ref.toLowerCase())
        : picked.find((a) => okAnswers.some((x) => x.accountId === a.id)) ?? picked.find((a) => a.loggedIn && a.allowApi)
      const t0 = Date.now()
      if (!judgeAcc || !judgeAcc.loggedIn) {
        judge = {
          accountId: judgeAcc?.id ?? '',
          label: judgeAcc?.label ?? (ref || 'Juri'),
          text: '',
          ms: 0,
          ok: false,
          error: ref ? `Akun juri "${ref}" nggak ketemu / belum login.` : 'Nggak ada akun juri yang bisa dipakai.'
        }
      } else {
        const systemMsgs = input.messages.filter((m) => m.role === 'system')
        const transcript = okAnswers.map((a, i) => `### Jawaban ${i + 1} — ${a.label}\n${a.text}`).join('\n\n')
        const judgePrompt = `Kamu juri panel MuseMux. Ada ${okAnswers.length} jawaban dari akun berbeda untuk permintaan yang sama (lihat percakapan/taste di atas).\n\n${transcript}\n\nTugasmu menilai dengan kritis terhadap permintaan & taste tersebut:\n1. Skor tiap jawaban (1–10) + alasan singkat 1 baris.\n2. Pemenang: Jawaban N (label) + alasan utama.\n3. 1 saran revisi konkret yang bisa langsung dipakai.\nJawab ringkas, langsung isi, bahasa yang sama dengan permintaan.`
        const judgeMsgs: ChatMessage[] = [...systemMsgs, { role: 'user', content: judgePrompt }]
        try {
          const res = await this.askAccount(judgeAcc.id, judgeMsgs, input.signal)
          judge = { accountId: judgeAcc.id, label: judgeAcc.label, text: res.text.trim(), ms: res.ms, ok: true }
        } catch (err) {
          const msg = err instanceof GatewayError ? err.message : err instanceof Error ? err.message : String(err)
          judge = { accountId: judgeAcc.id, label: judgeAcc.label, text: '', ms: Date.now() - t0, ok: false, error: msg }
        }
      }
      try {
        input.onJudge?.(judge)
      } catch {
        /* noop */
      }
    }
    return judge ? { answers, judge, ms: Date.now() - started } : { answers, ms: Date.now() - started }
  }

  private async panelHttp(req: IncomingMessage, res: ServerResponse, key: GatewayKeyCfg): Promise<void> {
    type Body = { messages?: unknown; accounts?: unknown; system?: unknown; taste?: unknown; judge?: unknown; judgeAccount?: unknown }
    let body: Body
    try {
      body = JSON.parse(await readBody(req, MAX_BODY)) as Body
    } catch (err) {
      jsonError(res, 400, 'invalid_request_error', err instanceof GatewayError ? err.message : 'Body harus JSON valid.', CORS)
      return
    }
    let messages: ChatMessage[]
    try {
      messages = normalizeMessages(body?.messages)
    } catch (err) {
      const ge = err instanceof GatewayError ? err : null
      jsonError(res, ge?.status ?? 400, ge?.code ?? 'invalid_request_error', err instanceof Error ? err.message : 'messages nggak valid', CORS)
      return
    }
    if (messages.length === 0) {
      jsonError(res, 400, 'invalid_request_error', 'messages wajib diisi (array role+content).', CORS)
      return
    }
    const imageCount = messages.reduce((n, m) => n + (m.images?.length ?? 0), 0)
    if (imageCount > MAX_IMAGES) {
      jsonError(res, 400, 'invalid_image', `Maksimal ${MAX_IMAGES} gambar per request (kepake ${imageCount}).`, CORS)
      return
    }
    const tasteRef = typeof body.taste === 'string' ? body.taste.trim() : ''
    if (tasteRef) {
      const tastePrompt = this.cfg.resolveTaste?.(tasteRef) ?? null
      if (!tastePrompt) {
        jsonError(res, 400, 'taste_not_found', `Taste "${tasteRef}" nggak ketemu.`, CORS)
        return
      }
      messages = [{ role: 'system', content: tastePrompt }, ...messages]
    }
    if (typeof body.system === 'string' && body.system.trim()) {
      messages = [{ role: 'system', content: body.system.trim() }, ...messages]
    }
    const accounts = Array.isArray(body.accounts) ? (body.accounts as string[]) : undefined
    const judge = body.judge === true || (typeof body.judge === 'string' && body.judge.trim() !== '')
    const judgeAccount =
      typeof body.judge === 'string' && body.judge.trim()
        ? body.judge.trim()
        : typeof body.judgeAccount === 'string' && body.judgeAccount.trim()
          ? body.judgeAccount.trim()
          : undefined
    try {
      const result = await this.panelChat({ messages, accounts, judge, judgeAccount })
      json(res, 200, { id: `panel-${randomBytes(8).toString('hex')}`, object: 'panel', keyLabel: key.label, ...result }, CORS)
    } catch (err) {
      const ge = err instanceof GatewayError ? err : null
      jsonError(res, ge?.status ?? 502, ge?.code ?? 'upstream_error', err instanceof Error ? err.message : 'Panel gagal', CORS)
    }
  }

  private wakeWaiters(): void {
    if (this.waiters.length === 0) return
    const list = this.waiters
    this.waiters = []
    for (const w of list) {
      try {
        w()
      } catch {
        /* noop */
      }
    }
  }

  private waitForChange(ms: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false
      const finish = (): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(finish, Math.max(50, ms))
      this.waiters.push(finish)
    })
  }

  private onSuccess(state: RtState): void {
    const now = Date.now()
    state.failures = 0
    state.lastError = null
    state.lastUsedAt = now
    this.stats.ok++
    this.prune(state)
    state.hourly.push(now)
    state.nextAllowedAt = now + this.cfg.minIntervalMs + Math.floor(Math.random() * Math.min(2000, this.cfg.minIntervalMs * 0.5))
  }

  private onFailure(account: GatewayAccount, state: RtState, message: string): void {
    const now = Date.now()
    state.failures++
    state.lastError = message.slice(0, 200)
    state.lastUsedAt = now
    this.prune(state)
    state.hourly.push(now)
    if (state.failures >= FAILURE_THRESHOLD) {
      state.failures = 0
      state.cooldownUntil = now + FAILURE_COOLDOWN_MS
      try {
        this.onCooldown?.({ accountId: account.id, label: account.label, until: state.cooldownUntil, error: message.slice(0, 160) })
      } catch {
        /* noop */
      }
    } else {
      state.nextAllowedAt = now + this.cfg.minIntervalMs
    }
  }

  private pushEvent(accountId: string | null, label: string | null, status: number, t0: number, note: string | null, keyLabel?: string | null): void {
    this.recent.unshift({
      ts: Date.now(),
      accountId,
      label,
      status,
      ms: Date.now() - t0,
      note: note ? note.slice(0, 140) : null,
      keyLabel: keyLabel ?? null
    })
    if (this.recent.length > MAX_RECENT) this.recent.length = MAX_RECENT
  }

  private st(id: string): RtState {
    let s = this.states.get(id)
    if (!s) {
      s = { busy: false, nextAllowedAt: 0, cooldownUntil: 0, failures: 0, hourly: [], lastUsedAt: 0, lastError: null, requests: 0 }
      this.states.set(id, s)
    }
    return this.prune(s)
  }

  private prune(s: RtState): RtState {
    const cutoff = Date.now() - HOUR_MS
    if (s.hourly.length > 0 && s.hourly[0] < cutoff) s.hourly = s.hourly.filter((t) => t > cutoff)
    return s
  }

  private pickAccount(exclude?: Set<string>, onlyAccountId?: string | null): PickResult {
    const now = Date.now()
    const all = this.listAccounts().filter((a) => a.allowApi)
    if (all.length === 0) {
      return { status: 503, code: 'no_accounts', message: 'Nggak ada akun yang diizinkan buat API (Edit akun → "Boleh dipakai API").' }
    }
    const loggedIn = all.filter((a) => a.loggedIn)
    if (loggedIn.length === 0) {
      return { status: 503, code: 'no_accounts', message: 'Belum ada akun yang login. Login dulu di app-nya.' }
    }

    let soonest = Infinity
    let reserveSkipped = 0
    const eligible: GatewayAccount[] = []
    for (const a of loggedIn) {
      if (onlyAccountId && a.id !== onlyAccountId) continue
      if (exclude?.has(a.id)) continue
      const s = this.st(a.id)
      const reserve = this.cfg.reservePct ?? 0
      if (reserve > 0 && a.quotaPct != null && a.quotaPct >= 100 - reserve) {
        reserveSkipped++
        continue
      }
      if (now < s.cooldownUntil) {
        soonest = Math.min(soonest, s.cooldownUntil)
        continue
      }
      if (s.hourly.length >= this.cfg.hourlyLimit) {
        soonest = Math.min(soonest, (s.hourly[0] ?? now) + HOUR_MS)
        continue
      }
      if (s.busy) {
        soonest = Math.min(soonest, now + BUSY_RETRY_MS)
        continue
      }
      if (now < s.nextAllowedAt) {
        soonest = Math.min(soonest, s.nextAllowedAt)
        continue
      }
      eligible.push(a)
    }

    if (eligible.length === 0) {
      if (reserveSkipped > 0 && !Number.isFinite(soonest)) {
        const reserve = this.cfg.reservePct ?? 0
        return {
          status: 503,
          code: 'no_accounts',
          message: `Semua akun disisihkan buat pemakaian manual (kuota ≥ ${100 - reserve}%; sisihan ${reserve}%).`
        }
      }
      const retry = Number.isFinite(soonest) ? Math.max(1, Math.ceil((soonest - now) / 1000)) : 5
      return {
        status: 429,
        code: 'rate_limited',
        message: `Semua akun lagi jeda/istirahat. Coba lagi ${retry} dtk lagi.`,
        retryAfterSec: retry
      }
    }

    const notUi = eligible.filter((a) => !a.uiActive)
    const pool = notUi.length > 0 ? notUi : eligible
    pool.sort((a, b) => {
      const sa = this.st(a.id)
      const sb = this.st(b.id)
      const pa = a.quotaPct ?? 30
      const pb = b.quotaPct ?? 30
      if (pa !== pb) return pa - pb
      if (sa.hourly.length !== sb.hourly.length) return sa.hourly.length - sb.hourly.length
      return sa.lastUsedAt - sb.lastUsedAt
    })
    const chosen = pool[0]
    return { account: chosen, state: this.st(chosen.id) }
  }
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > limit) {
        reject(new GatewayError(413, 'payload_too_large', `Body kegedean (maks ${Math.round(limit / (1024 * 1024))}MB).`))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', (err) => reject(err))
  })
}

function json(res: ServerResponse, status: number, body: unknown, cors: JsonHeaders): void {
  if (res.headersSent) {
    try {
      res.end()
    } catch {
      /* noop */
    }
    return
  }
  const payload = JSON.stringify(body)
  res.writeHead(status, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(payload) })
  res.end(payload)
}

function jsonError(res: ServerResponse, status: number, code: string, message: string, cors: JsonHeaders): void {
  json(res, status, { error: { message, type: code, code } }, cors)
}

function sse(res: ServerResponse, obj: unknown): void {
  res.write(`data: ${JSON.stringify(obj)}\n\n`)
}

function normalizeMessages(input: unknown): ChatMessage[] {
  if (!Array.isArray(input)) return []
  const out: ChatMessage[] = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const m = raw as { role?: unknown; content?: unknown; images?: unknown }
    const role: ChatMessage['role'] = m.role === 'system' || m.role === 'assistant' ? m.role : 'user'
    let text = ''
    const images: string[] = []
    if (typeof m.content === 'string') {
      text = m.content
    } else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (typeof part === 'string') {
          text += part
          continue
        }
        if (!part || typeof part !== 'object') continue
        const p = part as { type?: unknown; text?: unknown; image_url?: unknown; url?: unknown; source?: unknown }
        const type = typeof p.type === 'string' ? p.type.toLowerCase() : ''
        // Bagian gambar (vision): OpenAI {type:'image_url', image_url:{url}|string}, Responses {type:'input_image'},
        // Anthropic-ish {type:'image', source:{type:'base64', media_type, data}}, atau {type:'image', url}.
        if (type === 'image_url' || type === 'input_image' || type === 'image') {
          let url = ''
          if (typeof p.image_url === 'string') url = p.image_url
          else if (p.image_url && typeof p.image_url === 'object' && typeof (p.image_url as { url?: unknown }).url === 'string') {
            url = (p.image_url as { url: string }).url
          } else if (typeof p.url === 'string') url = p.url
          else if (p.source && typeof p.source === 'object') {
            const s = p.source as { type?: unknown; media_type?: unknown; data?: unknown }
            if (typeof s.data === 'string' && s.data) url = `data:${typeof s.media_type === 'string' ? s.media_type : 'image/png'};base64,${s.data}`
          }
          url = url.trim()
          if (!url) throw new GatewayError(400, 'invalid_image', 'Bagian gambar nggak ada url/data-nya.')
          if (url.startsWith('data:')) {
            if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) {
              throw new GatewayError(400, 'invalid_image', 'Data URL gambar mesti bentuknya data:image/<tipe>;base64,…')
            }
            if (url.length > MAX_IMAGE_DATAURL) {
              throw new GatewayError(400, 'invalid_image', `Gambar base64 kegedean (maks ${Math.round(MAX_IMAGE_DATAURL / 1_000_000)} juta karakter ≈ 7,5MB file).`)
            }
          } else if (!/^https?:\/\//i.test(url)) {
            throw new GatewayError(400, 'invalid_image', 'URL gambar mesti data URL (data:image/…;base64,…) atau http(s)://…')
          }
          images.push(url)
          continue
        }
        // Bagian teks ({type:'text'|'input_text', text}) atau part lain yang punya .text
        if (typeof p.text === 'string') {
          text += p.text
          continue
        }
        // tipe part lain (audio dsb.) diabaikan kayak sebelumnya
      }
    }
    // Shorthand: { role, content, images: ["data:image/…;base64,…", "https://…"] }
    if (Array.isArray(m.images)) {
      for (const u of m.images) {
        if (typeof u !== 'string') continue
        const url = u.trim()
        if (!/^(data:image\/[a-z0-9.+-]+;base64,|https?:\/\/)/i.test(url)) {
          throw new GatewayError(400, 'invalid_image', 'Item images mesti data URL (data:image/…;base64,…) atau http(s)://…')
        }
        if (url.startsWith('data:') && url.length > MAX_IMAGE_DATAURL) {
          throw new GatewayError(400, 'invalid_image', `Gambar base64 kegedean (maks ${Math.round(MAX_IMAGE_DATAURL / 1_000_000)} juta karakter).`)
        }
        images.push(url)
      }
    }
    if (text.trim() === '' && images.length === 0 && role !== 'assistant') continue
    out.push(images.length > 0 ? { role, content: text, images } : { role, content: text })
  }
  return out
}

function estimateUsage(messages: ChatMessage[], completion: string): { prompt_tokens: number; completion_tokens: number; total_tokens: number } {
  const imgTokens = messages.reduce((n, m) => n + (m.images?.length ?? 0) * 256, 0)
  const prompt = Math.max(1, Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4) + imgTokens)
  const comp = Math.max(1, Math.ceil(completion.length / 4))
  return { prompt_tokens: prompt, completion_tokens: comp, total_tokens: prompt + comp }
}
