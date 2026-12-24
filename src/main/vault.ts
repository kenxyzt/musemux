import { app, safeStorage } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { AccountInput, AccountRuntime, PanelAnswer, PanelHistoryEntry, ProxyConfig, PublicAccount, QuotaPoint, QuotaSnapshot, TasteInput, TastePreset } from '../shared/types'
import { parseProxyUrl } from './proxy'
import { parseTotpInput, type TotpParams } from './totp'
import type { PortableAccount } from './vaultfile'

interface StoredSecret {
  enc: boolean
  v: string
}

interface StoredTotp {
  secret: StoredSecret
  digits: number
  period: number
  label: string | null
}

export interface StoredAccount {
  id: string
  label: string
  email: string
  password?: StoredSecret
  totp?: StoredTotp
  proxy: ProxyConfig
  tags: string[]
  notes: string
  createdAt: number
  updatedAt: number
  lastOpenedAt?: number
  quota?: QuotaSnapshot
  /** riwayat kuota: [{at, pct, resetText}] — diisi tiap setQuota yang sukses (dedupe 20 mnt, prune 60 hari, maks 240) */
  quotaHistory?: QuotaPoint[]
  /** default true kalau nggak ada */
  allowApi?: boolean
  /** disematkan ke atas daftar akun */
  pinned?: boolean
  /** disisihkan buat pemakaian manual — nggak dipakai API gateway */
  reservedManual?: boolean
  /** URL terakhir yang kebuka di view akun ini (biar balik ke halaman yang sama) */
  lastUrl?: string
  /** thread muse.ai yang dipakai ulang buat API gateway (mode reuseThread) */
  apiThreadUrl?: string
}

export interface WindowBoundsSetting {
  x?: number
  y?: number
  width: number
  height: number
}

export interface VaultSettings {
  defaultProxy: string
  lastActiveId: string | null
  windowBounds: WindowBoundsSetting | null
  gateway: GatewaySettings
  /** cek kuota otomatis terjadwal (default nyala, tiap 6 jam) */
  autoQuotaEnabled: boolean
  autoQuotaHours: number
  autoQuotaLastAt: number | null
  /** notifikasi native Windows buat event penting (logout, relogin, cooldown, kuota ≥90%) */
  desktopNotifications: boolean
  /** preset taste / gaya kritik tersimpan */
  tastes: TastePreset[]
  /** bahasa UI: Indonesia (default) atau English */
  language: 'id' | 'en'
  /** tema UI: gelap (default) / terang */
  theme: 'dark' | 'light'
  /** warna aksen UI */
  accent: 'amber' | 'blue' | 'violet' | 'emerald' | 'rose'
  /** mulai otomatis saat login Windows */
  launchAtLogin: boolean
  /** tutup jendela → tray */
  closeToTray: boolean
}

function cleanTastes(raw: unknown): TastePreset[] {
  if (!Array.isArray(raw)) return []
  const out: TastePreset[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const t = x as { id?: unknown; name?: unknown; prompt?: unknown; createdAt?: unknown; updatedAt?: unknown }
    const name = typeof t.name === 'string' ? t.name.trim().slice(0, 60) : ''
    const prompt = typeof t.prompt === 'string' ? t.prompt.trim().slice(0, 8000) : ''
    if (!name || !prompt) continue
    const now = Date.now()
    out.push({
      id: typeof t.id === 'string' && t.id ? t.id : randomUUID(),
      name,
      prompt,
      createdAt: typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : now,
      updatedAt: typeof t.updatedAt === 'number' && Number.isFinite(t.updatedAt) ? t.updatedAt : now
    })
    if (out.length >= 30) break
  }
  return out
}

/** Satu kunci API gateway per bot (sub-key). Hash buat verifikasi, secret terenkripsi buat Copy. */
export interface StoredGatewayKey {
  id: string
  label: string
  /** 4 huruf terakhir kunci */
  hint: string
  /** sha256 hex */
  hash: string
  secret?: StoredSecret
  createdAt: number
  /** limit req/jam khusus key ini; 0 = tanpa batas tambahan */
  hourlyLimit: number
  /** limit req/hari khusus key ini; 0 = tanpa batas tambahan */
  dailyLimit: number
  /** counter harian persisten (YYYY-MM-DD lokal) */
  day?: string
  dayCount?: number
  /** total request lewat key ini */
  requests: number
  lastUsedAt: number | null
  /** kalau diisi: request key ini selalu dipilihkan ke akun ini */
  accountId?: string | null
}

export interface GatewaySettings {
  enabled: boolean
  port: number
  /** batas request per akun per jam (safety) */
  hourlyLimit: number
  /** jeda minimum antar request per akun (ms) */
  minIntervalMs: number
  /** lama request nunggu antrean slot akun sebelum dibales 429 (ms); 0 = langsung 429 */
  queueWaitMs: number
  /** kunci API per bot (satu bot satu kunci, limit & pemakaian sendiri) */
  keys: StoredGatewayKey[]
  /** true = pakai 1 thread Muse yang sama per akun (default: thread baru tiap request) */
  reuseThread: boolean
  /** webhook alert (Discord/Slack/generic) */
  webhookUrl: string
  /** sisihkan X% kuota akun buat manual: akun yang kuota terpakainya ≥ (100 - reserve) nggak dipakai API (0 = mati) */
  reservePct: number
  /** total request gateway per hari lokal (persisten, buat grafik 7/30 hari) */
  usageDaily: Array<{ day: string; count: number }>
}

function localDay(now = Date.now()): string {
  const d = new Date(now)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function cleanUsageDaily(raw: unknown): Array<{ day: string; count: number }> {
  if (!Array.isArray(raw)) return []
  const map = new Map<string, number>()
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const it = x as { day?: unknown; count?: unknown }
    if (typeof it.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(it.day)) continue
    const n = Math.max(0, Math.floor(Number(it.count) || 0))
    if (n > 0) map.set(it.day, (map.get(it.day) ?? 0) + n)
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-120)
    .map(([day, count]) => ({ day, count }))
}

interface VaultFile {
  version: 1
  accounts: StoredAccount[]
  settings: VaultSettings
  panelHistory?: PanelHistoryEntry[]
}

function cleanPanelAnswers(raw: unknown): PanelAnswer[] {
  if (!Array.isArray(raw)) return []
  const out: PanelAnswer[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const a = x as Partial<PanelAnswer>
    if (typeof a.label !== 'string' || !a.label) continue
    out.push({
      accountId: typeof a.accountId === 'string' ? a.accountId : '',
      label: a.label.slice(0, 80),
      text: typeof a.text === 'string' ? a.text.slice(0, 20000) : '',
      ms: Number.isFinite(Number(a.ms)) ? Math.max(0, Math.floor(Number(a.ms))) : 0,
      ok: a.ok === true,
      ...(typeof a.error === 'string' ? { error: a.error.slice(0, 500) } : {})
    })
  }
  return out
}

function cleanPanelHistory(raw: unknown): PanelHistoryEntry[] {
  if (!Array.isArray(raw)) return []
  const out: PanelHistoryEntry[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const e = x as Partial<PanelHistoryEntry>
    if (typeof e.id !== 'string' || !e.id) continue
    if (typeof e.prompt !== 'string') continue
    const answers = cleanPanelAnswers(e.answers)
    if (answers.length === 0 && !e.judge) continue
    const judgeRaw = e.judge && typeof e.judge === 'object' ? cleanPanelAnswers([e.judge])[0] : undefined
    out.push({
      id: e.id,
      at: Number.isFinite(Number(e.at)) ? Number(e.at) : Date.now(),
      prompt: e.prompt.slice(0, 4000),
      tasteName: typeof e.tasteName === 'string' && e.tasteName ? e.tasteName.slice(0, 60) : null,
      accounts: Array.isArray(e.accounts) ? e.accounts.filter((a): a is string => typeof a === 'string').slice(0, 8) : [],
      answers,
      ...(judgeRaw ? { judge: judgeRaw } : {}),
      winnerLabel: typeof e.winnerLabel === 'string' && e.winnerLabel ? e.winnerLabel.slice(0, 80) : null,
      favorite: e.favorite === true,
      note: typeof e.note === 'string' && e.note ? e.note.slice(0, 1000) : null,
      imageCount: Number.isFinite(Number(e.imageCount)) ? Math.max(0, Math.floor(Number(e.imageCount))) : 0,
      source: e.source === 'batch' ? 'batch' : 'panel',
      sceneName: typeof e.sceneName === 'string' ? e.sceneName.slice(0, 200) : null,
      scenePath: typeof e.scenePath === 'string' ? e.scenePath.slice(0, 1000) : null
    })
    if (out.length >= 100) break
  }
  return out.sort((a, b) => b.at - a.at)
}

export function resolveDataDir(): string {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  return dir
}

async function encryptSecret(plain: string): Promise<StoredSecret> {
  try {
    if (await safeStorage.isAsyncEncryptionAvailable()) {
      return { enc: true, v: (await safeStorage.encryptStringAsync(plain)).toString('base64') }
    }
  } catch (err) {
    console.error('[vault] enkripsi gagal, nilai disimpan apa adanya', err)
  }
  return { enc: false, v: plain }
}

async function decryptSecret(s?: StoredSecret): Promise<string | undefined> {
  if (!s) return undefined
  if (!s.enc) return s.v
  try {
    const out = await safeStorage.decryptStringAsync(Buffer.from(s.v, 'base64'))
    return out.result
  } catch {
    return undefined
  }
}

function normalizeProxy(p?: ProxyConfig | null): ProxyConfig {
  const mode = p?.mode === 'custom' || p?.mode === 'direct' ? p.mode : 'default'
  if (mode !== 'custom') return { mode }
  const url = (p?.url ?? '').trim()
  if (!url) throw new Error('URL proxy custom masih kosong')
  if (!parseProxyUrl(url)) throw new Error('Format URL proxy nggak valid (contoh: socks5://user:pass@host:port)')
  return { mode, url }
}

function cleanTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return []
  return [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 12)
}

function isAccountLike(a: unknown): a is StoredAccount {
  if (!a || typeof a !== 'object') return false
  const r = a as Record<string, unknown>
  return typeof r.id === 'string' && typeof r.email === 'string' && typeof r.label === 'string'
}

export class Vault {
  readonly dataDir: string
  readonly file: string
  private data: VaultFile
  private totpCache = new Map<string, TotpParams | null>()

  constructor(dataDir: string) {
    this.dataDir = dataDir
    this.file = join(dataDir, 'vault.json')
    this.data = this.load()
  }

  private defaultData(): VaultFile {
    return {
      version: 1,
      accounts: [],
      settings: {
        defaultProxy: '',
        lastActiveId: null,
        windowBounds: null,
        autoQuotaEnabled: true,
        autoQuotaHours: 6,
        autoQuotaLastAt: null,
        desktopNotifications: true,
        tastes: [],
        language: 'id',
        theme: 'dark',
        accent: 'amber',
        launchAtLogin: false,
        closeToTray: false,
        gateway: { enabled: false, port: 8790, hourlyLimit: 30, minIntervalMs: 4000, queueWaitMs: 15000, keys: [], reuseThread: false, webhookUrl: '', reservePct: 0, usageDaily: [] }
      },
      panelHistory: []
    }
  }

  private load(): VaultFile {
    try {
      if (!existsSync(this.file)) return this.defaultData()
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<VaultFile>
      const base = this.defaultData()
      const accounts = Array.isArray(raw.accounts) ? raw.accounts.filter(isAccountLike) : []
      const wb = raw.settings?.windowBounds
      type LegacyGw = Partial<GatewaySettings> & { apiKey?: StoredSecret; apiKeyHash?: string | null; apiKeyHint?: string | null }
      const gwRaw = raw.settings?.gateway as LegacyGw | undefined
      const gwBase = base.settings.gateway
      const portNum = Number(gwRaw?.port)
      const hourlyNum = Number(gwRaw?.hourlyLimit)
      const intervalNum = Number(gwRaw?.minIntervalMs)
      const queueNum = Number(gwRaw?.queueWaitMs)
      const keys: StoredGatewayKey[] = []
      if (Array.isArray(gwRaw?.keys)) {
        for (const k of gwRaw.keys as Partial<StoredGatewayKey>[]) {
          if (!k || typeof k.id !== 'string' || typeof k.hash !== 'string' || !k.id || !k.hash) continue
          const lim = Number(k.hourlyLimit)
          keys.push({
            id: k.id,
            label: String(k.label ?? 'Kunci').slice(0, 40) || 'Kunci',
            hint: String(k.hint ?? '').slice(0, 8),
            hash: k.hash,
            secret: k.secret,
            createdAt: Number.isFinite(Number(k.createdAt)) ? Number(k.createdAt) : Date.now(),
            hourlyLimit: Number.isFinite(lim) && lim >= 0 && lim <= 5000 ? Math.floor(lim) : 0,
            dailyLimit: Number.isFinite(Number(k.dailyLimit)) && Number(k.dailyLimit) >= 0 && Number(k.dailyLimit) <= 50000 ? Math.floor(Number(k.dailyLimit)) : 0,
            day: typeof k.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k.day) ? k.day : '',
            dayCount: Number.isFinite(Number(k.dayCount)) && Number(k.dayCount) >= 0 ? Math.floor(Number(k.dayCount)) : 0,
            requests: Number.isFinite(Number(k.requests)) ? Math.max(0, Math.floor(Number(k.requests))) : 0,
            lastUsedAt: Number.isFinite(Number(k.lastUsedAt)) ? Number(k.lastUsedAt) : null,
            accountId: typeof k.accountId === 'string' && k.accountId ? k.accountId : null
          })
        }
      }
      // migrasi dari format lama: satu kunci utama (apiKeyHash/apiKeyHint/apiKey) → jadi entri 'utama'
      if (keys.length === 0 && typeof gwRaw?.apiKeyHash === 'string' && gwRaw.apiKeyHash) {
        keys.push({
          id: 'utama',
          label: 'Kunci utama',
          hint: typeof gwRaw.apiKeyHint === 'string' ? gwRaw.apiKeyHint.slice(0, 8) : '',
          hash: gwRaw.apiKeyHash,
          secret: gwRaw.apiKey,
          createdAt: Date.now(),
          hourlyLimit: 0,
          dailyLimit: 0,
          requests: 0,
          lastUsedAt: null
        })
      }
      const gateway: GatewaySettings = {
        enabled: gwRaw?.enabled === true,
        port: Number.isFinite(portNum) && portNum >= 1024 && portNum <= 65535 ? Math.floor(portNum) : gwBase.port,
        hourlyLimit: Number.isFinite(hourlyNum) && hourlyNum >= 1 && hourlyNum <= 500 ? Math.floor(hourlyNum) : gwBase.hourlyLimit,
        minIntervalMs: Number.isFinite(intervalNum) && intervalNum >= 500 && intervalNum <= 600000 ? Math.floor(intervalNum) : gwBase.minIntervalMs,
        queueWaitMs: Number.isFinite(queueNum) && queueNum >= 0 && queueNum <= 120000 ? Math.floor(queueNum) : gwBase.queueWaitMs,
        keys,
        reuseThread: gwRaw?.reuseThread === true,
        webhookUrl: typeof gwRaw?.webhookUrl === 'string' ? gwRaw.webhookUrl : '',
        reservePct: Number.isFinite(Number(gwRaw?.reservePct)) ? Math.min(100, Math.max(0, Math.round(Number(gwRaw?.reservePct)))) : 0,
        usageDaily: cleanUsageDaily(gwRaw?.usageDaily)
      }
      return {
        version: 1,
        accounts,
        settings: {
          defaultProxy: typeof raw.settings?.defaultProxy === 'string' ? raw.settings.defaultProxy : base.settings.defaultProxy,
          lastActiveId: typeof raw.settings?.lastActiveId === 'string' ? raw.settings.lastActiveId : null,
          autoQuotaEnabled: raw.settings?.autoQuotaEnabled !== false,
          autoQuotaHours:
            Number.isFinite(Number(raw.settings?.autoQuotaHours)) && Number(raw.settings?.autoQuotaHours) >= 1
              ? Math.min(24, Math.round(Number(raw.settings?.autoQuotaHours)))
              : base.settings.autoQuotaHours,
          autoQuotaLastAt:
            typeof raw.settings?.autoQuotaLastAt === 'number' && Number.isFinite(raw.settings.autoQuotaLastAt)
              ? raw.settings.autoQuotaLastAt
              : null,
          desktopNotifications: raw.settings?.desktopNotifications !== false,
          tastes: cleanTastes(raw.settings?.tastes),
          language: raw.settings?.language === 'en' ? 'en' : 'id',
          theme: raw.settings?.theme === 'light' ? 'light' : 'dark',
          accent: (['amber', 'blue', 'violet', 'emerald', 'rose'] as const).includes(raw.settings?.accent as never) ? (raw.settings!.accent as 'amber' | 'blue' | 'violet' | 'emerald' | 'rose') : 'amber',
          launchAtLogin: raw.settings?.launchAtLogin === true,
          closeToTray: raw.settings?.closeToTray === true,
          windowBounds:
            wb && typeof wb.width === 'number' && typeof wb.height === 'number'
              ? { x: typeof wb.x === 'number' ? wb.x : undefined, y: typeof wb.y === 'number' ? wb.y : undefined, width: wb.width, height: wb.height }
              : null,
          gateway
        },
        panelHistory: cleanPanelHistory((raw as { panelHistory?: unknown }).panelHistory)
      }
    } catch (err) {
      console.error('[vault] gagal baca vault.json, backup lalu mulai baru', err)
      try {
        if (existsSync(this.file)) renameSync(this.file, `${this.file}.corrupt-${Date.now()}`)
      } catch {
        /* noop */
      }
      return this.defaultData()
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
    renameSync(tmp, this.file)
  }

  list(): StoredAccount[] {
    return this.data.accounts
  }

  get(id: string): StoredAccount | undefined {
    return this.data.accounts.find((a) => a.id === id)
  }

  getSettings(): VaultSettings {
    return this.data.settings
  }

  updateSettings(patch: Partial<VaultSettings>): VaultSettings {
    Object.assign(this.data.settings, patch)
    this.save()
    return this.data.settings
  }

  updateGateway(patch: Partial<GatewaySettings>): GatewaySettings {
    Object.assign(this.data.settings.gateway, patch)
    this.save()
    return this.data.settings.gateway
  }

  /** Daftar kunci API gateway (urut sesuai dibuat). */
  listGatewayKeys(): StoredGatewayKey[] {
    return this.data.settings.gateway.keys
  }

  /** Bikin kunci API baru buat satu bot. Plaintext cuma dikembaliin di sini. */
  async addGatewayKey(label: string, hourlyLimit: number, accountId: string | null = null): Promise<{ id: string; key: string; hint: string }> {
    const gw = this.data.settings.gateway
    const key = `mh_${randomBytes(24).toString('base64url')}`
    const entry: StoredGatewayKey = {
      id: `k-${randomBytes(4).toString('hex')}`,
      label: label.slice(0, 40) || 'Bot',
      hint: key.slice(-4),
      hash: createHash('sha256').update(key).digest('hex'),
      secret: await encryptSecret(key),
      createdAt: Date.now(),
      hourlyLimit,
      dailyLimit: 0,
      requests: 0,
      lastUsedAt: null,
      accountId: accountId || null
    }
    gw.keys.push(entry)
    this.save()
    return { id: entry.id, key, hint: entry.hint }
  }

  /** Ganti isi kunci (yang lama langsung nggak berlaku). */
  async rotateGatewayKeySecret(id: string): Promise<{ key: string; hint: string } | null> {
    const entry = this.data.settings.gateway.keys.find((k) => k.id === id)
    if (!entry) return null
    const key = `mh_${randomBytes(24).toString('base64url')}`
    entry.secret = await encryptSecret(key)
    entry.hash = createHash('sha256').update(key).digest('hex')
    entry.hint = key.slice(-4)
    this.save()
    return { key, hint: entry.hint }
  }

  async getGatewayKeySecret(id: string): Promise<string | null> {
    const entry = this.data.settings.gateway.keys.find((k) => k.id === id)
    return (await decryptSecret(entry?.secret)) ?? null
  }

  updateGatewayKey(id: string, patch: { label?: string; hourlyLimit?: number; dailyLimit?: number; accountId?: string | null }): boolean {
    const entry = this.data.settings.gateway.keys.find((k) => k.id === id)
    if (!entry) return false
    if (patch.label !== undefined) entry.label = patch.label
    if (patch.hourlyLimit !== undefined) entry.hourlyLimit = patch.hourlyLimit
    if (patch.dailyLimit !== undefined) entry.dailyLimit = patch.dailyLimit
    if (patch.accountId !== undefined) entry.accountId = patch.accountId || null
    this.save()
    return true
  }

  deleteGatewayKey(id: string): boolean {
    const gw = this.data.settings.gateway
    const idx = gw.keys.findIndex((k) => k.id === id)
    if (idx < 0) return false
    gw.keys.splice(idx, 1)
    this.save()
    return true
  }

  /** Tambah counter pemakaian key (dipanggil tiap request yang lewat key ini). */
  bumpGatewayKeyUsage(id: string): void {
    const entry = this.data.settings.gateway.keys.find((k) => k.id === id)
    if (!entry) return
    const now = Date.now()
    const today = localDay(now)
    entry.requests += 1
    entry.lastUsedAt = now
    if (entry.day !== today) {
      entry.day = today
      entry.dayCount = 0
    }
    entry.dayCount = (entry.dayCount ?? 0) + 1
    const gw = this.data.settings.gateway
    const daily = gw.usageDaily ?? (gw.usageDaily = [])
    const idx = daily.findIndex((d) => d.day === today)
    if (idx >= 0) daily[idx].count += 1
    else daily.push({ day: today, count: 1 })
    if (daily.length > 120) daily.splice(0, daily.length - 120)
    this.save()
  }

  touchOpened(id: string): void {
    const acc = this.get(id)
    if (!acc) return
    acc.lastOpenedAt = Date.now()
    this.save()
  }

  setLastUrl(id: string, url: string | null): void {
    const acc = this.get(id)
    if (!acc) return
    const next = url && /^https?:\/\//i.test(url) ? url : undefined
    if (acc.lastUrl === next) return
    if (next) acc.lastUrl = next
    else delete acc.lastUrl
    this.save()
  }

  /** Simpan / hapus thread Muse per akun buat mode reuseThread. */
  setApiThread(id: string, url: string | null): void {
    const acc = this.get(id)
    if (!acc) return
    const next = url && /^https:\/\/muse\.ai\/thread\/[0-9a-z-]+/i.test(url) ? url : undefined
    if (acc.apiThreadUrl === next) return
    if (next) acc.apiThreadUrl = next
    else delete acc.apiThreadUrl
    this.save()
  }

  clearApiThreads(): number {
    let n = 0
    for (const acc of this.data.accounts) {
      if (acc.apiThreadUrl) {
        delete acc.apiThreadUrl
        n++
      }
    }
    if (n > 0) this.save()
    return n
  }

  /** Salinan vault harian di <data>/backups (rolling, simpan `keep` file terakhir). Terikat DPAPI mesin ini. */
  autoBackup(keep = 8): string | null {
    try {
      if (!existsSync(this.file)) return null
      const dir = join(this.dataDir, 'backups')
      mkdirSync(dir, { recursive: true })
      const day = new Date().toISOString().slice(0, 10)
      const target = join(dir, `vault-${day}.json`)
      if (!existsSync(target)) copyFileSync(this.file, target)
      const files = readdirSync(dir)
        .filter((f) => /^vault-\d{4}-\d{2}-\d{2}\.json$/.test(f))
        .sort()
      while (files.length > keep) {
        const old = files.shift()
        if (old) {
          try {
            unlinkSync(join(dir, old))
          } catch {
            /* noop */
          }
        }
      }
      return target
    } catch (err) {
      console.error('[vault] auto-backup gagal', err)
      return null
    }
  }

  /**
   * Ganti seluruh akun dengan isi file export (passphrase sudah dibuka di vaultfile.ts).
   * Secret dienkripsi ulang pakai DPAPI mesin ini. Kunci gateway & window bounds tetap milik lokal.
   */
  async importAccounts(accounts: PortableAccount[], defaultProxy: string): Promise<number> {
    const now = Date.now()
    const seen = new Set<string>()
    const next: StoredAccount[] = []
    for (const p of accounts) {
      const id = p.id && !seen.has(p.id) ? p.id : randomUUID()
      seen.add(id)
      let proxy: ProxyConfig
      try {
        proxy = normalizeProxy(p.proxy as ProxyConfig)
      } catch {
        proxy = { mode: 'default' }
      }
      const acc: StoredAccount = {
        id,
        label: p.label.slice(0, 80),
        email: p.email,
        proxy,
        tags: cleanTags(p.tags),
        notes: p.notes.trim(),
        createdAt: p.createdAt,
        updatedAt: now,
        allowApi: p.allowApi !== false,
        reservedManual: (p as { reservedManual?: boolean }).reservedManual === true
      }
      if (p.password) acc.password = await encryptSecret(p.password)
      if (p.totp) {
        acc.totp = {
          secret: await encryptSecret(p.totp.secret),
          digits: p.totp.digits,
          period: p.totp.period,
          label: p.totp.label
        }
      }
      if (p.lastUrl) acc.lastUrl = p.lastUrl
      next.push(acc)
    }
    this.data.accounts = next
    this.totpCache.clear()
    if (typeof defaultProxy === 'string') this.data.settings.defaultProxy = defaultProxy.trim()
    if (!this.data.settings.lastActiveId || !seen.has(this.data.settings.lastActiveId)) this.data.settings.lastActiveId = null
    this.save()
    return next.length
  }

  private async buildTotp(raw: string): Promise<StoredTotp> {
    const p = parseTotpInput(raw)
    return { secret: await encryptSecret(p.secret), digits: p.digits, period: p.period, label: p.label }
  }

  async create(input: AccountInput): Promise<StoredAccount> {
    const email = (input.email ?? '').trim()
    if (!email || !email.includes('@')) throw new Error('Email Muse belum diisi / nggak valid')
    const now = Date.now()
    const label = (input.label ?? '').trim() || email.split('@')[0] || `Akun ${this.data.accounts.length + 1}`
    const acc: StoredAccount = {
      id: randomUUID(),
      label,
      email,
      proxy: normalizeProxy(input.proxy),
      tags: cleanTags(input.tags),
      notes: (input.notes ?? '').trim(),
      createdAt: now,
      updatedAt: now,
      allowApi: input.allowApi !== false,
      reservedManual: input.reservedManual === true
    }
    if (input.password !== undefined && input.password !== '') acc.password = await encryptSecret(input.password)
    if (input.totpSecret !== undefined && input.totpSecret.trim() !== '') acc.totp = await this.buildTotp(input.totpSecret)
    this.data.accounts.push(acc)
    this.save()
    return acc
  }

  async update(id: string, input: AccountInput): Promise<StoredAccount> {
    const acc = this.get(id)
    if (!acc) throw new Error('Akun nggak ditemukan')
    const email = (input.email ?? '').trim()
    if (!email || !email.includes('@')) throw new Error('Email Muse belum diisi / nggak valid')
    acc.email = email
    acc.label = (input.label ?? '').trim() || email.split('@')[0] || acc.label
    acc.proxy = normalizeProxy(input.proxy)
    acc.tags = cleanTags(input.tags)
    acc.notes = (input.notes ?? '').trim()
    if (typeof input.allowApi === 'boolean') acc.allowApi = input.allowApi
    if (typeof input.reservedManual === 'boolean') acc.reservedManual = input.reservedManual
    if (input.password !== undefined) {
      if (input.password === '') delete acc.password
      else acc.password = await encryptSecret(input.password)
    }
    if (input.totpSecret !== undefined) {
      if (input.totpSecret.trim() === '') delete acc.totp
      else acc.totp = await this.buildTotp(input.totpSecret)
      this.totpCache.delete(id)
    }
    acc.updatedAt = Date.now()
    this.save()
    return acc
  }

  private lastDeleted: { acc: StoredAccount; index: number; at: number } | null = null

  remove(id: string): void {
    const idx = this.data.accounts.findIndex((a) => a.id === id)
    if (idx < 0) return
    const [acc] = this.data.accounts.splice(idx, 1)
    this.lastDeleted = { acc, index: idx, at: Date.now() }
    this.totpCache.delete(id)
    this.save()
  }

  /** Balikin akun yang barusan dihapus (default dalam 60 dtk terakhir) — buat tombol Undo. */
  restoreLastDeleted(maxAgeMs = 60_000): StoredAccount | null {
    const d = this.lastDeleted
    if (!d) return null
    this.lastDeleted = null
    if (Date.now() - d.at > maxAgeMs) return null
    if (this.data.accounts.some((a) => a.id === d.acc.id)) return null
    const idx = Math.min(Math.max(0, d.index), this.data.accounts.length)
    this.data.accounts.splice(idx, 0, d.acc)
    this.save()
    return d.acc
  }

  setQuota(id: string, quota: QuotaSnapshot): void {
    const acc = this.get(id)
    if (!acc) return
    acc.quota = quota
    if (quota.ok && typeof quota.weeklyUsedPct === 'number' && Number.isFinite(quota.weeklyUsedPct)) {
      const hist = (acc.quotaHistory ??= [])
      const point: QuotaPoint = { at: quota.checkedAt || Date.now(), pct: quota.weeklyUsedPct, resetText: quota.resetText ?? null }
      const last = hist[hist.length - 1]
      // dedupe: cek dalam 20 menit dengan angka sama → cukup geser waktu titik terakhir
      if (last && point.at - last.at < 20 * 60 * 1000 && last.pct === point.pct) last.at = point.at
      else hist.push(point)
      const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000
      while (hist.length > 0 && hist[0].at < cutoff) hist.shift()
      if (hist.length > 240) hist.splice(0, hist.length - 240)
    }
    this.save()
  }

  async getCredentials(id: string): Promise<{ email: string; password?: string; totp?: TotpParams } | null> {
    const acc = this.get(id)
    if (!acc) return null
    let totp: TotpParams | undefined
    if (acc.totp) {
      if (!this.totpCache.has(id)) {
        const secret = await decryptSecret(acc.totp.secret)
        this.totpCache.set(id, secret ? { secret, digits: acc.totp.digits, period: acc.totp.period, label: acc.totp.label } : null)
      }
      totp = this.totpCache.get(id) ?? undefined
    }
    return { email: acc.email, password: await decryptSecret(acc.password), totp }
  }

  /** Arsip hasil Panel/Batch (terbaru dulu, maks 100 entri). */
  listPanelHistory(): PanelHistoryEntry[] {
    return (this.data.panelHistory ?? []).map((e) => ({ ...e, answers: e.answers.map((a) => ({ ...a })), judge: e.judge ? { ...e.judge } : undefined }))
  }

  addPanelHistory(input: Omit<PanelHistoryEntry, 'id' | 'at'>): PanelHistoryEntry {
    const entry: PanelHistoryEntry = { ...input, id: `ph-${randomUUID()}`, at: Date.now() }
    const list = this.data.panelHistory ?? (this.data.panelHistory = [])
    list.unshift(entry)
    if (list.length > 100) list.length = 100
    this.save()
    return entry
  }

  setPanelWinner(entryId: string, winnerLabel: string | null): boolean {
    const entry = (this.data.panelHistory ?? []).find((e) => e.id === entryId)
    if (!entry) return false
    entry.winnerLabel = winnerLabel && winnerLabel.trim() ? winnerLabel.trim().slice(0, 80) : null
    this.save()
    return true
  }

  updatePanelHistory(entryId: string, patch: { favorite?: boolean; note?: string | null }): boolean {
    const entry = (this.data.panelHistory ?? []).find((e) => e.id === entryId)
    if (!entry) return false
    if (typeof patch.favorite === 'boolean') entry.favorite = patch.favorite
    if (patch.note !== undefined) entry.note = typeof patch.note === 'string' && patch.note.trim() ? patch.note.trim().slice(0, 1000) : null
    this.save()
    return true
  }

  deletePanelHistory(entryId: string): boolean {
    const list = this.data.panelHistory ?? []
    const next = list.filter((e) => e.id !== entryId)
    if (next.length === list.length) return false
    this.data.panelHistory = next
    this.save()
    return true
  }

  /** Daftar preset taste (copy biar aman dari mutasi luar). */
  listTastes(): TastePreset[] {
    return (this.data.settings.tastes ?? []).map((t) => ({ ...t }))
  }

  /** Simpan taste baru atau update kalau `id` dikasih. */
  saveTaste(input: TasteInput): TastePreset {
    const name = String(input?.name ?? '').trim().slice(0, 60)
    const prompt = String(input?.prompt ?? '').trim().slice(0, 8000)
    if (!name) throw new Error('Nama taste wajib diisi')
    if (!prompt) throw new Error('Prompt taste wajib diisi')
    const now = Date.now()
    const tastes = this.data.settings.tastes ?? (this.data.settings.tastes = [])
    if (input?.id) {
      const t = tastes.find((x) => x.id === input.id)
      if (!t) throw new Error('Taste nggak ketemu')
      t.name = name
      t.prompt = prompt
      t.updatedAt = now
      this.save()
      return { ...t }
    }
    if (tastes.length >= 30) throw new Error('Maksimal 30 taste tersimpan')
    const t: TastePreset = { id: randomUUID(), name, prompt, createdAt: now, updatedAt: now }
    tastes.push(t)
    this.save()
    return { ...t }
  }

  deleteTaste(id: string): boolean {
    const tastes = this.data.settings.tastes ?? []
    const next = tastes.filter((t) => t.id !== id)
    if (next.length === tastes.length) return false
    this.data.settings.tastes = next
    this.save()
    return true
  }

  /** Sematkan akun ke atas daftar (pinned) atau lepas. */
  setAccountPinned(id: string, pinned: boolean): boolean {
    const acc = this.get(id)
    if (!acc) return false
    acc.pinned = pinned === true
    acc.updatedAt = Date.now()
    this.save()
    return true
  }

  /** Ubah urutan akun sesuai daftar id (id yang nggak disebut tetap di belakang dengan urutan lama). */
  reorderAccounts(ids: string[]): void {
    const byId = new Map(this.data.accounts.map((a) => [a.id, a]))
    const ordered: StoredAccount[] = []
    for (const id of ids) {
      const a = byId.get(id)
      if (a && !ordered.includes(a)) ordered.push(a)
    }
    for (const a of this.data.accounts) if (!ordered.includes(a)) ordered.push(a)
    if (ordered.length !== this.data.accounts.length) return
    this.data.accounts = ordered
    this.save()
  }

  /** Catat kapan terakhir cek kuota otomatis jalan. */
  touchAutoQuota(at = Date.now()): void {
    this.updateSettings({ autoQuotaLastAt: at })
  }

  toPublic(acc: StoredAccount, runtime: AccountRuntime): PublicAccount {
    return {
      id: acc.id,
      label: acc.label,
      email: acc.email,
      hasPassword: Boolean(acc.password),
      hasTotp: Boolean(acc.totp),
      totpLabel: acc.totp?.label ?? null,
      proxy: acc.proxy,
      tags: acc.tags,
      notes: acc.notes,
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt,
      lastOpenedAt: acc.lastOpenedAt ?? null,
      quota: acc.quota ?? null,
      quotaHistory: Array.isArray(acc.quotaHistory) ? acc.quotaHistory : [],
      allowApi: acc.allowApi !== false,
      pinned: acc.pinned === true,
      reservedManual: acc.reservedManual === true,
      runtime
    }
  }
}
