import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  net,
  Notification,
  screen,
  session,
  shell,
  type Input
} from 'electron'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { basename, extname, join } from 'node:path'
import { detectWinner } from '../shared/winner'
import type {
  AccountInput,
  AlertTestResult,
  AppState,
  BatchEvent,
  BatchFileInfo,
  BatchSceneResult,
  BatchStartInput,
  CopyField,
  CopyResult,
  GatewayKeyCreated,
  GatewayKeyInput,
  GatewayPublic,
  GatewayUpdatePatch,
  GroupChatEvent,
  GroupChatResult,
  GroupChatStartInput,
  NavAction,
  PanelAnswer,
  PanelHistoryEntry,
  PanelResult,
  TailscaleStatus,
  PanelRunInput,
  ProxyTestResult,
  PublicAccount,
  PublicSettings,
  QuotaCheckResult,
  QuotaSnapshot,
  ReloginResult,
  TotpResult,
  VaultExportResult,
  VaultImportResult,
  ViewBounds,
  TasteInput
} from '../shared/types'
import { migrateLegacyUserData } from './migrate'
import { registerUpdater } from './updater'
import { Vault, resolveDataDir } from './vault'
import { ViewManager, partitionOf } from './views'
import { probeQuota } from './quota'
import { ApiGateway, MockTransport, type ChatMessage, type GatewayKeyCfg, type MuseTransport } from './gateway'
import { WebSessionTransport } from './museWebTransport'
import { attemptRelogin } from './relogin'
import { AlertBus, postAlert, type AlertPayload, type AlertResult } from './alerts'
import { decryptVaultPayload, encryptVaultPayload, type PortableAccount, type VaultPayload } from './vaultfile'
import { parseProxyUrl } from './proxy'
import { generateTotp } from './totp'

const isDev = !app.isPackaged

  /** Baca env baru (MUSEMUX_*) dengan fallback nama lama (MUSEHUB_*) biar skrip lama tetap jalan. */
function envCompat(name: string): string | undefined {
  const v = (process.env[`MUSEMUX_${name}`] ?? process.env[`MUSEHUB_${name}`] ?? '').trim()
  return v || undefined
}

// Dev/bedah otomatis: buka CDP di port lokal kalau MUSEMUX_DEBUG_PORT (atau MUSEHUB_DEBUG_PORT) di-set (mis. 9222).
const debugPort = envCompat('DEBUG_PORT')
if (debugPort && /^\d+$/.test(debugPort)) {
  app.commandLine.appendSwitch('remote-debugging-port', debugPort)
}

// Override folder data (dipakai buat demo/test): pindahin userData sekalian biar partisi browser ikut pindah.
const dataDirOverride = envCompat('DATA_DIR')
if (dataDirOverride) {
  mkdirSync(dataDirOverride, { recursive: true })
  app.setPath('userData', dataDirOverride)
}

// Migrasi sekali jalan dari nama app lama (MuseHub → MuseMux): userData baru = %APPDATA%\MuseMux.
if (!dataDirOverride) {
  const mig = migrateLegacyUserData(join(app.getPath('appData'), 'MuseHub'), app.getPath('userData'))
  if (mig !== 'skipped') console.log('[migrasi] userData MuseHub → MuseMux:', mig)
}

// Windows toast butuh AppUserModelID yang konsisten (Windows-only API).
if (process.platform === 'win32') app.setAppUserModelId('dev.kenxyzt.musemux')

function sanitizeUserAgent(): void {
  app.userAgentFallback = app.userAgentFallback
    .split(' ')
    .filter((token) => !/^electron\//i.test(token) && !/^muse-?hub(\/|$)/i.test(token))
    .join(' ')
}
sanitizeUserAgent()

let mainWindow: BrowserWindow | null = null
let vault: Vault
let views: ViewManager
let gateway: ApiGateway
let transport: MuseTransport
let alerts: AlertBus
const quotaBusy = new Set<string>()
let quotaAllRunning = false
let pushTimer: NodeJS.Timeout | null = null
let proxyTestCreds: { username: string; password: string } | null = null
const reloginBusy = new Map<string, Promise<ReloginResult>>()
const autoReloginAt = new Map<string, number>()
const AUTO_RELOGIN_COOLDOWN_MS = 10 * 60 * 1000
/** AbortController diskusi Ruang Grup yang lagi jalan (biar bisa di-Stop dari UI). */
let groupAbort: AbortController | null = null
/** AbortController batch scene yang lagi jalan. */
let batchAbort: AbortController | null = null
const BATCH_MAX_FILES = 40
const BATCH_MAX_IMAGE_BYTES = 7 * 1024 * 1024
const BATCH_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'])

function batchMimeOf(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    case '.gif':
      return 'image/gif'
    case '.bmp':
      return 'image/bmp'
    default:
      return 'image/png'
  }
}

function batchFileInfo(filePath: string): BatchFileInfo {
  let size = 0
  try {
    size = statSync(filePath).size
  } catch {
    /* noop */
  }
  return { name: basename(filePath), path: filePath, size }
}

async function batchPick(folder: boolean): Promise<{ files: BatchFileInfo[] }> {
  const win = getWin()
  const opts: Electron.OpenDialogOptions = folder
    ? { title: 'Pilih folder scene', properties: ['openDirectory'] }
    : {
        title: 'Pilih gambar scene',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]
      }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled || res.filePaths.length === 0) return { files: [] }
  let files: string[] = []
  if (folder) {
    try {
      files = readdirSync(res.filePaths[0])
        .filter((f) => BATCH_IMAGE_EXT.has(extname(f).toLowerCase()))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((f) => join(res.filePaths[0], f))
    } catch {
      files = []
    }
  } else {
    files = res.filePaths.filter((f) => BATCH_IMAGE_EXT.has(extname(f).toLowerCase()))
  }
  return { files: files.slice(0, BATCH_MAX_FILES).map(batchFileInfo) }
}
let autoQuotaTimer: NodeJS.Timeout | null = null
const notifLast = new Map<string, number>()

/** Login ulang akun pakai password (dan TOTP kalau ada) yang tersimpan di vault. Satu jalan per akun. */
async function runRelogin(accountId: string): Promise<ReloginResult> {
  const running = reloginBusy.get(accountId)
  if (running) return running
  const task = (async (): Promise<ReloginResult> => {
    if (!vault.get(accountId)) return { ok: false, reason: 'error', message: 'Akun nggak ketemu' }
    const creds = await vault.getCredentials(accountId).catch(() => null)
    if (!creds?.password) return { ok: false, reason: 'no_password_saved', message: 'Password akun belum disimpan di vault' }
    const res = await attemptRelogin({
      accountId,
      email: creds.email,
      password: creds.password,
      totp: creds.totp ?? null
    })
    if (res.ok) {
      await views.reloadAccount(accountId).catch(() => {})
      pushState(true)
    }
    return res
  })()
  reloginBusy.set(accountId, task)
  try {
    return await task
  } finally {
    reloginBusy.delete(accountId)
  }
}

/** Dipanggil waktu sesi akun kebaca habis (flip login true→false). */
async function autoRelogin(accountId: string): Promise<void> {
  const acc = vault.get(accountId)
  if (!acc) return
  const creds = await vault.getCredentials(accountId).catch(() => null)
  if (!creds?.password) return
  const last = autoReloginAt.get(accountId) ?? 0
  if (Date.now() - last < AUTO_RELOGIN_COOLDOWN_MS) return
  autoReloginAt.set(accountId, Date.now())
  const res = await runRelogin(accountId)
  if (res.ok) {
    await raiseAlert(
      {
        event: 'relogin_ok',
        text: `✅ MuseMux: akun "${acc.label}" berhasil login ulang otomatis.`,
        data: { accountId, label: acc.label, ms: res.ms }
      },
      'reloginok:' + accountId,
      10 * 60 * 1000
    )
  } else {
    await raiseAlert(
      {
        event: 'relogin_failed',
        text: `⚠️ MuseMux: auto re-login "${acc.label}" gagal (${res.reason}${res.message ? ' — ' + res.message : ''}). Login manual di tab akunnya.`,
        data: { accountId, label: acc.label, reason: res.reason }
      },
      'reloginfail:' + accountId,
      30 * 60 * 1000
    )
  }
}

function getWin(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

function publicSettings(): PublicSettings {
  const st = vault.getSettings()
  return {
    defaultProxy: st.defaultProxy,
    dataDir: vault.dataDir,
    appVersion: app.getVersion(),
    autoQuotaEnabled: st.autoQuotaEnabled !== false,
    autoQuotaHours: st.autoQuotaHours || 6,
    autoQuotaLastAt: st.autoQuotaLastAt ?? null,
    desktopNotifications: st.desktopNotifications !== false,
    tastes: st.tastes ?? [],
    language: st.language === 'en' ? 'en' : 'id',
    theme: st.theme === 'light' ? 'light' : 'dark',
    accent: st.accent ?? 'amber',
    launchAtLogin: st.launchAtLogin === true,
    closeToTray: st.closeToTray === true
  }
}

function snapshot(): AppState {
  return {
    accounts: vault.list().map((acc) => vault.toPublic(acc, views.runtimeOf(acc.id))),
    settings: publicSettings(),
    activeId: views.getActiveId(),
    splitId: views.getSplitId(),
    splitRatio: views.getSplitRatio(),
    overlay: views.isOverlay(),
    quotaBusy: [...quotaBusy],
    quotaAllRunning,
    gateway: gatewayPublic()
  }
}

function gatewayPublic(): GatewayPublic {
  const gs = vault.getSettings().gateway
  const rt = gateway.runtime()
  return {
    enabled: gs.enabled,
    running: rt.running,
    port: gs.port,
    baseUrl: rt.running ? `http://127.0.0.1:${rt.port}/v1` : null,
    error: rt.error,
    keys: gs.keys.map((k) => ({
      id: k.id,
      label: k.label,
      hint: k.hint,
      createdAt: k.createdAt,
      hourlyLimit: k.hourlyLimit,
      dailyLimit: k.dailyLimit ?? 0,
      requests: k.requests,
      hour: rt.keys[k.id]?.hour ?? 0,
      day: rt.keys[k.id]?.day ?? 0,
      lastUsedAt: k.lastUsedAt,
      accountId: k.accountId || null
    })),
    transport: transport.name,
    transportReady: transport.ready,
    hourlyLimit: gs.hourlyLimit,
    minIntervalMs: gs.minIntervalMs,
    queueWaitMs: gs.queueWaitMs,
    reservePct: gs.reservePct ?? 0,
    usage24: rt.usage24,
    requests: rt.requests.slice(0, 30),
    usageDaily: [...(gs.usageDaily ?? [])].sort((a, b) => a.day.localeCompare(b.day)),
    reuseThread: gs.reuseThread === true,
    webhookUrl: gs.webhookUrl ? gs.webhookUrl : null,
    stats: rt.stats,
    recent: rt.recent,
    accounts: rt.accounts
  }
}

/** Daftar key dari vault → format yang dipake ApiGateway buat verifikasi + limit per key. */
function gatewayKeysCfg(): GatewayKeyCfg[] {
  return vault.listGatewayKeys().map((k) => ({
    id: k.id,
    label: k.label,
    hash: k.hash,
    hourlyLimit: k.hourlyLimit,
    dailyLimit: k.dailyLimit ?? 0,
    day: k.day ?? '',
    dayCount: k.dayCount ?? 0,
    accountId: k.accountId || null
  }))
}

/** Titik amber kecil buat overlay icon taskbar (PNG 16×16). */
const OVERLAY_DOT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAGUSURBVDhPY2CgJfg0n0fj83xuhy/zuQzQ5XCC//MZOL7O424/Xcvxa0M66//pocxgvDqF5f+WLNbTX+ZzSaDrgQOQTW+mctxansjyf0E08/99xWz/r7VygPGhMnawIRP9mX6dbeIMQtcLtvn1VK6HE/yZ/h+rYv//dR43Vnyzg/N/lxfjn4WxLDYoBnyZxz19SRzL/5M1uDUjG9Lrw/Qexfbj1ey/QAagK8aFQeHT6cHYBLF9PpcByN/4nI6OLzVx/G91YzwHNuDrHM4MkN/vdXNiKMSF383g+l9jx/AdbAAorjs8Gf8/ncSFoRAX/jib+3+lLcMvsAHv5/MLgKLtXD0HhkJcGOTaOgeGG/CA3JrNchsUMOgKceGdeWxvK20Y+uEG3Ovl0u/3Y/r7qI9wOLycyvW/zonxdok9A2qqPFTKVg4yBKQAXRMMgwKv05PxeqUNQwCKZhiYG8MU1+7B+A2UdJFjBeSyY5Xs72sdGB6W2TBEoOtDAfX2DAIdnozrml0YH1fYMPwHYZDGCmuG5ejOBgDNOJxUjm/FywAAAABJRU5ErkJggg=='
let overlayIcon: ReturnType<typeof nativeImage.createFromDataURL> | null = null

/** Badge di ikon taskbar: titik amber kalau ada akun yang belum login. */
function updateOverlay(): void {
  const w = getWin()
  if (!w) return
  try {
    const list = vault.list()
    const out = list.filter((a) => !views.isLoggedIn(a.id)).length
    if (out > 0 && list.length > 0) {
      if (!overlayIcon) overlayIcon = nativeImage.createFromDataURL(OVERLAY_DOT_PNG)
      w.setOverlayIcon(overlayIcon, `${out} dari ${list.length} akun belum login`)
    } else {
      w.setOverlayIcon(null, '')
    }
  } catch {
    /* overlay opsional */
  }
}

function pushState(immediate = false): void {
  if (tray) refreshTray()
  updateOverlay()
  const w = getWin()
  if (!w) return
  const lang = vault.getSettings().language === 'en' ? 'en' : 'id'
  if (immediate) {
    if (pushTimer) {
      clearTimeout(pushTimer)
      pushTimer = null
    }
    w.webContents.send('uiLang', lang)
    w.webContents.send('state', snapshot())
    return
  }
  if (pushTimer) return
  pushTimer = setTimeout(() => {
    pushTimer = null
    const win = getWin()
    if (!win) return
    win.webContents.send('uiLang', vault.getSettings().language === 'en' ? 'en' : 'id')
    win.webContents.send('state', snapshot())
  }, 70)
}

function onShortcut(event: Electron.Event, input: Input): void {
  if (input.type !== 'keyDown') return
  const ctrl = input.control || input.meta
  const key = input.key

  if (ctrl && !input.shift && !input.alt && /^[1-9]$/.test(key)) {
    const acc = vault.list()[Number(key) - 1]
    if (acc) {
      event.preventDefault()
      void selectAccount(acc.id)
    }
    return
  }
  if (ctrl && !input.shift && !input.alt && key.toLowerCase() === 'r') {
    event.preventDefault()
    void views.nav('reload')
    return
  }
  if (ctrl && !input.shift && !input.alt && key.toLowerCase() === 'k') {
    // Quick switcher — berlaku global, termasuk waktu fokus lagi di view akun
    event.preventDefault()
    getWin()?.webContents.send('palette')
    return
  }
  if (input.alt && !ctrl && key === 'ArrowLeft') {
    event.preventDefault()
    void views.nav('back')
    return
  }
  if (input.alt && !ctrl && key === 'ArrowRight') {
    event.preventDefault()
    void views.nav('forward')
    return
  }
  if (key === 'F12') {
    event.preventDefault()
    if (isDev) getWin()?.webContents.toggleDevTools()
  }
}

async function selectAccount(id: string | null): Promise<void> {
  await views.select(id)
  vault.updateSettings({ lastActiveId: id })
  pushState(true)
}

async function checkQuota(id: string): Promise<QuotaCheckResult> {
  if (quotaBusy.has(id)) return { ok: false, error: 'Akun ini lagi dicek' }
  const acc = vault.get(id)
  if (!acc) return { ok: false, error: 'Akun nggak ditemukan' }
  quotaBusy.add(id)
  pushState()
  try {
    await views.ensureSession(id)
    const loggedIn = await views.refreshLogin(id)
    let snap: QuotaSnapshot
    if (!loggedIn) {
      snap = {
        checkedAt: Date.now(),
        ok: false,
        weeklyUsedPct: null,
        resetText: null,
        extraTokensText: null,
        planText: null,
        rawText: null,
        pageUrl: null,
        error: 'Belum login — login dulu di akun ini'
      }
    } else {
      snap = await probeQuota(id)
    }
    vault.setQuota(id, snap)
    if (snap.ok && (snap.weeklyUsedPct ?? 0) >= 90) {
      void raiseAlert(
        {
          event: 'quota_high',
          text: `⚠️ MuseMux: kuota "${acc.label}" udah ${snap.weeklyUsedPct}% terpakai (reset ${snap.resetText ?? '?'}).`,
          data: { accountId: id, pct: snap.weeklyUsedPct, reset: snap.resetText }
        },
        `quota:${id}:${snap.resetText ?? ''}`,
        6 * 60 * 60 * 1000
      )
    }
    return { ok: snap.ok, quota: snap, error: snap.error ?? undefined }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  } finally {
    quotaBusy.delete(id)
    pushState(true)
  }
}

async function checkAllQuotas(): Promise<void> {
  if (quotaAllRunning) return
  quotaAllRunning = true
  pushState(true)
  try {
    for (const acc of vault.list()) await checkQuota(acc.id)
  } finally {
    quotaAllRunning = false
    pushState(true)
  }
}

const execFileP = promisify(execFile)

async function runTailscale(args: string[]): Promise<{ ok: boolean; out: string; err?: string }> {
  const exe = process.platform === 'win32' ? 'tailscale.exe' : 'tailscale'
  try {
    const { stdout } = await execFileP(exe, args, { timeout: 12000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
    return { ok: true, out: String(stdout || '') }
  } catch (err) {
    const e = err as { code?: string; stdout?: string; stderr?: string; message?: string }
    if (e.code === 'ENOENT') return { ok: false, out: '', err: 'Tailscale belum keinstall / nggak ada di PATH.' }
    return { ok: false, out: String(e.stdout || ''), err: String(e.stderr || e.message || 'tailscale gagal') }
  }
}

/** Cek Tailscale (status + apakah gateway sudah di-serve ke tailnet). */
async function tailscaleStatus(portIn?: number): Promise<TailscaleStatus> {
  const port = portIn ?? vault.getSettings().gateway.port ?? 8790
  const base: TailscaleStatus = { installed: false, running: false, state: '', dnsName: '', ip: '', serveUrl: '', served: false }
  const r = await runTailscale(['status', '--json'])
  if (!r.ok) return { ...base, error: r.err ?? 'tailscale nggak bisa dijalanin' }
  let j: { BackendState?: string; Self?: { DNSName?: string; TailscaleIPs?: string[] } } = {}
  try {
    j = JSON.parse(r.out)
  } catch {
    return { ...base, error: 'Output tailscale status nggak kebaca.' }
  }
  const dnsName = String(j.Self?.DNSName ?? '').replace(/\.$/, '')
  const ip = String(j.Self?.TailscaleIPs?.[0] ?? '')
  const state = String(j.BackendState ?? '')
  const serveRes = await runTailscale(['serve', 'status', '--json'])
  const served = serveRes.ok && (serveRes.out.includes(`127.0.0.1:${port}`) || serveRes.out.includes(`localhost:${port}`))
  return {
    installed: true,
    running: state === 'Running',
    state,
    dnsName,
    ip,
    serveUrl: dnsName ? `https://${dnsName}` : '',
    served
  }
}

async function tailscaleServe(portIn?: number): Promise<TailscaleStatus> {
  const port = portIn ?? vault.getSettings().gateway.port ?? 8790
  let r = await runTailscale(['serve', '--bg', `http://127.0.0.1:${port}`])
  if (!r.ok) r = await runTailscale(['serve', '--bg', String(port)])
  const st = await tailscaleStatus(port)
  return r.ok ? st : { ...st, error: r.err ?? 'tailscale serve gagal' }
}

const NOTIF_TITLES: Record<string, string> = {
  relogin_ok: 'Login ulang berhasil',
  relogin_failed: 'Login ulang gagal',
  account_logged_out: 'Akun logout',
  quota_high: 'Kuota hampir penuh',
  gateway_cooldown: 'Akun diistirahatkan',
  key_limited: 'Kunci API kena limit'
}
const NOTIF_TITLES_EN: Record<string, string> = {
  relogin_ok: 'Re-login succeeded',
  relogin_failed: 'Re-login failed',
  account_logged_out: 'Account logged out',
  quota_high: 'Quota almost full',
  gateway_cooldown: 'Account put on cooldown',
  key_limited: 'API key hit its limit'
}

/** Notifikasi native Windows (toast) kalau diaktifkan di Pengaturan; dedupe per key. */
function notifyDesktop(title: string, body: string, dedupeKey?: string, dedupeMs = 60 * 1000): void {
  try {
    if (vault.getSettings().desktopNotifications === false) return
    if (!Notification.isSupported()) return
    const key = dedupeKey ?? body.slice(0, 48)
    const now = Date.now()
    if ((notifLast.get(key) ?? 0) + dedupeMs > now) return
    notifLast.set(key, now)
    new Notification({ title, body: body.slice(0, 220) }).show()
  } catch {
    /* notifikasi opsional */
  }
}

/** alerts.emit (webhook) + notifikasi desktop sekaligus buat event penting. */
async function raiseAlert(payload: AlertPayload, dedupeKey?: string, dedupeMs = 5 * 60 * 1000): Promise<AlertResult | null> {
  if (payload.event !== 'test') {
    const clean = payload.text.replace(/^[^\p{L}\p{N}]+/u, '')
    const titles = vault.getSettings().language === 'en' ? NOTIF_TITLES_EN : NOTIF_TITLES
    notifyDesktop(`MuseMux — ${titles[payload.event] ?? (vault.getSettings().language === 'en' ? 'Info' : 'Info')}`, clean, dedupeKey ?? payload.event, dedupeMs)
  }
  return alerts.emit(payload, dedupeKey, dedupeMs).catch(() => null)
}

/** Cek apakah udah waktunya auto-cek kuota terjadwal; kalau iya jalanin checkAllQuotas di background. */
function autoQuotaTick(): void {
  try {
    const st = vault.getSettings()
    if (st.autoQuotaEnabled === false) return
    const hours = Math.min(24, Math.max(1, st.autoQuotaHours || 6))
    const last = st.autoQuotaLastAt ?? 0
    if (Date.now() - last < hours * 3600 * 1000) return
    if (quotaAllRunning || quotaBusy.size > 0) return
    if (!vault.list().some((a) => views.isLoggedIn(a.id))) return
    vault.touchAutoQuota(Date.now())
    void checkAllQuotas()
  } catch {
    /* scheduler opsional */
  }
}

function startAutoQuotaScheduler(): void {
  if (autoQuotaTimer) return
  autoQuotaTimer = setInterval(autoQuotaTick, 5 * 60 * 1000)
  // cek pertama 45 dtk setelah start (kalau udah lewat interval / belum pernah dicek)
  setTimeout(autoQuotaTick, 45 * 1000).unref?.()
}

async function testProxy(raw: string): Promise<ProxyTestResult> {
  const started = Date.now()
  const value = raw.trim()
  const parsed = value ? parseProxyUrl(value) : null
  if (value && !parsed) return { ok: false, error: 'Format proxy nggak valid. Contoh: socks5://user:pass@host:port' }
  const temp = session.fromPartition(`probe-${Date.now()}`)
  proxyTestCreds = parsed?.username ? { username: parsed.username, password: parsed.password ?? '' } : null
  try {
    if (parsed) await temp.setProxy({ proxyRules: parsed.rules, proxyBypassRules: '<local>' })
    else await temp.setProxy({ mode: 'direct' })
    const status = await new Promise<number>((resolve, reject) => {
      const request = net.request({ url: 'https://muse.ai/', session: temp, method: 'GET' })
      request.setHeader('User-Agent', app.userAgentFallback)
      const timer = setTimeout(() => {
        try {
          request.abort()
        } catch {
          /* noop */
        }
        reject(new Error('Timeout 12 detik'))
      }, 12000)
      request.on('response', (response) => {
        clearTimeout(timer)
        response.on('data', () => {
          /* drain */
        })
        resolve(response.statusCode)
      })
      request.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      request.end()
    })
    return { ok: status > 0 && status < 500, status, ms: Date.now() - started }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  } finally {
    proxyTestCreds = null
    try {
      await temp.clearStorageData()
    } catch {
      /* noop */
    }
  }
}

function registerIpc(): void {
  ipcMain.handle('state:get', () => snapshot())

  ipcMain.handle('accounts:create', async (_e, input: AccountInput): Promise<PublicAccount> => {
    const acc = await vault.create(input)
    await views.refreshLogin(acc.id)
    pushState(true)
    return vault.toPublic(acc, views.runtimeOf(acc.id))
  })

  ipcMain.handle('accounts:update', async (_e, id: string, input: AccountInput): Promise<PublicAccount> => {
    const acc = await vault.update(id, input)
    await views.reapplyProxy(id)
    await views.refreshLogin(id)
    pushState(true)
    return vault.toPublic(acc, views.runtimeOf(id))
  })

  ipcMain.handle('accounts:delete', async (_e, id: string): Promise<void> => {
    if (views.getActiveId() === id) await selectAccount(null)
    await views.deleteAccount(id)
    vault.remove(id)
    if (vault.getSettings().lastActiveId === id) vault.updateSettings({ lastActiveId: null })
    pushState(true)
  })

  ipcMain.handle('accounts:undoDelete', async (): Promise<{ ok: boolean; label?: string }> => {
    const acc = vault.restoreLastDeleted()
    if (!acc) return { ok: false }
    pushState(true)
    return { ok: true, label: acc.label }
  })

  ipcMain.handle('accounts:copy', async (_e, id: string, field: CopyField): Promise<CopyResult> => {
    const creds = await vault.getCredentials(id)
    if (!creds) return { ok: false, error: 'Akun nggak ditemukan' }
    if (field === 'email') {
      clipboard.writeText(creds.email)
      return { ok: true, text: creds.email }
    }
    if (field === 'password') {
      if (!creds.password) return { ok: false, error: 'Password belum disimpan' }
      clipboard.writeText(creds.password)
      return { ok: true }
    }
    if (field === 'totp') {
      if (!creds.totp) return { ok: false, error: 'Secret 2FA belum disimpan' }
      const t = generateTotp(creds.totp.secret, creds.totp)
      clipboard.writeText(t.code)
      return { ok: true, text: t.code }
    }
    return { ok: false, error: 'Field nggak dikenal' }
  })

  ipcMain.handle('accounts:totp', async (_e, id: string): Promise<TotpResult> => {
    const creds = await vault.getCredentials(id)
    if (!creds?.totp) return { ok: false, error: 'Secret 2FA belum disimpan' }
    try {
      const t = generateTotp(creds.totp.secret, creds.totp)
      return { ok: true, code: t.code, remaining: t.remaining }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('accounts:clearSession', async (_e, id: string): Promise<void> => {
    await views.clearSession(id)
    pushState(true)
  })

  ipcMain.handle('view:select', async (_e, id: string | null): Promise<void> => {
    await selectAccount(id)
  })

  ipcMain.handle('view:bounds', (_e, bounds: ViewBounds): void => {
    views.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
  })

  ipcMain.handle('view:split', async (_e, id: string | null): Promise<string | null> => {
    const next = typeof id === 'string' && vault.get(id) ? id : null
    await views.setSplit(next)
    pushState(true)
    return views.getSplitId()
  })

  ipcMain.handle('view:splitRatio', async (_e, ratio: number): Promise<number> => {
    views.setSplitRatio(ratio)
    pushState()
    return views.getSplitRatio()
  })

  ipcMain.handle('view:overlay', (_e, overlay: boolean): void => {
    views.setOverlay(Boolean(overlay))
  })

  ipcMain.handle('view:nav', async (_e, action: NavAction): Promise<void> => {
    await views.nav(action)
  })

  ipcMain.handle('view:goto', async (_e, url: string): Promise<void> => {
    if (/^https?:\/\//i.test(url)) await views.goTo(url)
  })

  ipcMain.handle('quota:check', async (_e, id: string): Promise<QuotaCheckResult> => checkQuota(id))

  ipcMain.handle('quota:checkAll', async (): Promise<void> => {
    await checkAllQuotas()
  })

  ipcMain.handle('accounts:relogin', async (_e, id: string): Promise<ReloginResult> => runRelogin(id))

  ipcMain.handle('accounts:pin', async (_e, id: string, pinned: boolean): Promise<void> => {
    vault.setAccountPinned(id, pinned === true)
    pushState(true)
  })

  ipcMain.handle('accounts:reorder', async (_e, ids: string[]): Promise<void> => {
    if (Array.isArray(ids)) vault.reorderAccounts(ids.filter((x): x is string => typeof x === 'string'))
    pushState(true)
  })

  // Ruang Grup: diskusi antar akun Muse (1 giliran = 1 request Muse lewat scheduler gateway).
  ipcMain.handle('group:start', async (_e, input: GroupChatStartInput): Promise<GroupChatResult> => {
    if (groupAbort) throw new Error('Masih ada diskusi grup yang jalan — tunggu selesai atau klik Stop dulu.')
    const ctrl = new AbortController()
    groupAbort = ctrl
    const emit = (ev: GroupChatEvent): void => {
      getWin()?.webContents.send('group', ev)
    }
    try {
      return await gateway.groupChat({
        topic: String(input?.topic ?? ''),
        accountIds: Array.isArray(input?.accountIds) ? input.accountIds : [],
        rounds: Number(input?.rounds ?? 1),
        summarize: input?.summarize !== false,
        system: typeof input?.system === 'string' ? input.system : undefined,
        images: Array.isArray(input?.images) ? input.images.filter((x): x is string => typeof x === 'string').slice(0, 4) : undefined,
        signal: ctrl.signal,
        onTurn: (turn) => emit({ type: 'turn', turn }),
        onFinal: (final) => emit({ type: 'final', final })
      })
    } finally {
      groupAbort = null
    }
  })

  ipcMain.handle('group:cancel', async (): Promise<{ ok: boolean }> => {
    if (groupAbort) groupAbort.abort()
    return { ok: true }
  })

  // Preset taste (system prompt bernama) + Panel Best-of-N (1 prompt + gambar → beberapa akun).
  ipcMain.handle('taste:save', async (_e, input: TasteInput): Promise<PublicSettings> => {
    vault.saveTaste(input)
    pushState(true)
    return publicSettings()
  })

  ipcMain.handle('taste:delete', async (_e, id: string): Promise<PublicSettings> => {
    vault.deleteTaste(String(id ?? ''))
    pushState(true)
    return publicSettings()
  })

  ipcMain.handle('panel:run', async (_e, input: PanelRunInput): Promise<PanelResult> => {
    const prompt = String(input?.prompt ?? '').trim()
    const images = Array.isArray(input?.images) ? input.images.filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, 4) : []
    if (!prompt && images.length === 0) throw new Error('Prompt atau gambar wajib diisi')
    const system = typeof input?.system === 'string' ? input.system.trim() : ''
    const accounts = Array.isArray(input?.accounts) ? input.accounts.filter((x): x is string => typeof x === 'string') : []
    if (accounts.length === 0) throw new Error('Pilih minimal 1 akun')
    const messages: ChatMessage[] = []
    if (system) messages.push({ role: 'system', content: system })
    messages.push(images.length > 0 ? { role: 'user', content: prompt, images } : { role: 'user', content: prompt })
    const result = await gateway.panelChat({
      messages,
      accounts,
      judge: input?.judge === true,
      judgeAccount: typeof input?.judgeAccount === 'string' ? input.judgeAccount : undefined,
      onAnswer: (answer: PanelAnswer) => getWin()?.webContents.send('panel', { type: 'answer', answer }),
      onJudge: (answer: PanelAnswer) => getWin()?.webContents.send('panel', { type: 'judge', answer })
    })
    const detected = result.judge?.ok
      ? detectWinner(result.judge.text, result.answers.filter((a) => a.ok).map((a) => a.label))
      : null
    const entry = vault.addPanelHistory({
      prompt: prompt || '(gambar aja)',
      tasteName: typeof input?.tasteName === 'string' && input.tasteName.trim() ? input.tasteName.trim() : null,
      accounts: result.answers.map((a) => a.label),
      answers: result.answers,
      judge: result.judge,
      winnerLabel: detected,
      favorite: false,
      note: null,
      imageCount: images.length,
      source: 'panel',
      sceneName: null,
      scenePath: null
    })
    pushState()
    return { ...result, historyId: entry.id, winnerLabel: detected }
  })

  // Riwayat Panel & pemenang manual (buat leaderboard akun).
  ipcMain.handle('panelHistory:list', async (): Promise<PanelHistoryEntry[]> => vault.listPanelHistory())

  ipcMain.handle('panelHistory:winner', async (_e, entryId: string, winnerLabel: string | null): Promise<PanelHistoryEntry[]> => {
    vault.setPanelWinner(String(entryId ?? ''), winnerLabel === null ? null : String(winnerLabel))
    pushState()
    return vault.listPanelHistory()
  })

  ipcMain.handle('panelHistory:delete', async (_e, entryId: string): Promise<PanelHistoryEntry[]> => {
    vault.deletePanelHistory(String(entryId ?? ''))
    pushState()
    return vault.listPanelHistory()
  })

  ipcMain.handle('panelHistory:update', async (_e, entryId: string, patch: { favorite?: boolean; note?: string | null }): Promise<PanelHistoryEntry[]> => {
    vault.updatePanelHistory(String(entryId ?? ''), {
      favorite: typeof patch?.favorite === 'boolean' ? patch.favorite : undefined,
      note: patch?.note === undefined ? undefined : patch.note === null ? null : String(patch.note)
    })
    pushState()
    return vault.listPanelHistory()
  })

  ipcMain.handle('tailscale:status', async (): Promise<TailscaleStatus> => tailscaleStatus())
  ipcMain.handle('tailscale:serve', async (_e, port?: number): Promise<TailscaleStatus> => tailscaleServe(typeof port === 'number' ? port : undefined))

  // Batch scene: banyak gambar dikritik berurutan (Panel + Juri per gambar), hasil bisa diexport.
  ipcMain.handle('batch:pickFiles', async (): Promise<{ files: BatchFileInfo[] }> => batchPick(false))
  ipcMain.handle('batch:pickFolder', async (): Promise<{ files: BatchFileInfo[] }> => batchPick(true))

  ipcMain.handle('batch:cancel', async (): Promise<{ ok: boolean }> => {
    if (batchAbort) batchAbort.abort()
    return { ok: true }
  })

  ipcMain.handle('batch:start', async (_e, input: BatchStartInput): Promise<{ scenes: BatchSceneResult[]; aborted: boolean }> => {
    if (batchAbort) throw new Error('Masih ada batch yang jalan — tunggu selesai atau klik Stop dulu.')
    const prompt = String(input?.prompt ?? '').trim()
    if (!prompt) throw new Error('Prompt batch wajib diisi')
    const accounts = Array.isArray(input?.accounts) ? input.accounts.filter((x): x is string => typeof x === 'string') : []
    if (accounts.length === 0) throw new Error('Pilih minimal 1 akun')
    const rawFiles = Array.isArray(input?.files) ? input.files.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
    const files = [...new Set(rawFiles)].slice(0, BATCH_MAX_FILES)
    if (files.length === 0) throw new Error('Pilih minimal 1 gambar buat batch')
    const baseTaste = typeof input?.tasteId === 'string' && input.tasteId ? vault.listTastes().find((t) => t.id === input.tasteId) : null
    const overrides = input?.overrides && typeof input.overrides === 'object' ? input.overrides : {}
    const judge = input?.judge === true
    const judgeAccount = typeof input?.judgeAccount === 'string' && input.judgeAccount.trim() ? input.judgeAccount.trim() : undefined
    const emit = (ev: BatchEvent): void => {
      getWin()?.webContents.send('batch', ev)
    }
    const ctrl = new AbortController()
    batchAbort = ctrl
    const scenes: BatchSceneResult[] = []
    let aborted = false
    try {
      for (let i = 0; i < files.length; i++) {
        const filePath = files[i]
        const name = basename(filePath)
        if (ctrl.signal.aborted) {
          aborted = true
          break
        }
        emit({ type: 'scene-start', index: i, total: files.length, name })
        try {
          const buf = readFileSync(filePath)
          if (buf.length === 0) throw new Error('File kosong / nggak kebaca')
          if (buf.length > BATCH_MAX_IMAGE_BYTES) throw new Error('Gambar kegedean (maks 7MB buat batch).')
          const dataUrl = `data:${batchMimeOf(filePath)};base64,${buf.toString('base64')}`
          const ov = overrides[filePath] && typeof overrides[filePath] === 'object' ? overrides[filePath] : {}
          const scenePrompt = typeof ov.prompt === 'string' && ov.prompt.trim() ? ov.prompt.trim() : prompt
          const ovTaste = typeof ov.tasteId === 'string' && ov.tasteId ? vault.listTastes().find((t) => t.id === ov.tasteId) : null
          const sceneTaste = ovTaste ?? baseTaste
          const system = sceneTaste ? sceneTaste.prompt : ''
          const tasteName = sceneTaste ? sceneTaste.name : null
          const messages: ChatMessage[] = []
          if (system) messages.push({ role: 'system', content: system })
          messages.push({ role: 'user', content: scenePrompt, images: [dataUrl] })
          const result = await gateway.panelChat({
            messages,
            accounts,
            judge,
            judgeAccount,
            signal: ctrl.signal,
            onAnswer: (answer: PanelAnswer) => emit({ type: 'answer', index: i, answer }),
            onJudge: (answer: PanelAnswer) => emit({ type: 'judge', index: i, judge: answer })
          })
          const detected = result.judge?.ok
            ? detectWinner(result.judge.text, result.answers.filter((a) => a.ok).map((a) => a.label))
            : null
          const entry = vault.addPanelHistory({
            prompt: scenePrompt,
            tasteName,
            accounts: result.answers.map((a) => a.label),
            answers: result.answers,
            judge: result.judge,
            winnerLabel: detected,
            favorite: false,
            note: null,
            imageCount: 1,
            source: 'batch',
            sceneName: name,
            scenePath: filePath
          })
          const scene: BatchSceneResult = { name, path: filePath, result: { ...result, historyId: entry.id, winnerLabel: detected } }
          scenes.push(scene)
          emit({ type: 'scene-done', index: i, scene })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          const scene: BatchSceneResult = { name, path: filePath, error: ctrl.signal.aborted ? 'Dibatalkan' : msg }
          scenes.push(scene)
          emit({ type: 'scene-done', index: i, scene })
        }
      }
    } finally {
      if (batchAbort === ctrl) batchAbort = null
    }
    if (ctrl.signal.aborted) aborted = true
    emit({ type: 'done', scenes, aborted })
    pushState()
    return { scenes, aborted }
  })

  // Health dashboard: perkiraan umur sesi dari cookie hatch_sess tiap partisi akun.
  ipcMain.handle('health:cookies', async (): Promise<Record<string, { has: boolean; expiresAt: number | null }>> => {
    const out: Record<string, { has: boolean; expiresAt: number | null }> = {}
    for (const acc of vault.list()) {
      try {
        const ses = session.fromPartition(partitionOf(acc.id))
        const list = await ses.cookies.get({ name: 'hatch_sess' })
        const c = list[0]
        out[acc.id] = { has: Boolean(c), expiresAt: typeof c?.expirationDate === 'number' ? c.expirationDate : null }
      } catch {
        out[acc.id] = { has: false, expiresAt: null }
      }
    }
    return out
  })

  ipcMain.handle('settings:update', async (_e, patch: { defaultProxy?: string; autoQuotaEnabled?: boolean; autoQuotaHours?: number; desktopNotifications?: boolean; language?: 'id' | 'en'; theme?: 'dark' | 'light'; accent?: 'amber' | 'blue' | 'violet' | 'emerald' | 'rose'; launchAtLogin?: boolean; closeToTray?: boolean }): Promise<PublicSettings> => {
    if (patch && typeof patch.defaultProxy === 'string') vault.updateSettings({ defaultProxy: patch.defaultProxy.trim() })
    if (patch && typeof patch.autoQuotaEnabled === 'boolean') vault.updateSettings({ autoQuotaEnabled: patch.autoQuotaEnabled })
    if (patch && patch.autoQuotaHours !== undefined) {
      const h = Math.round(Number(patch.autoQuotaHours))
      if (Number.isFinite(h)) vault.updateSettings({ autoQuotaHours: Math.min(24, Math.max(1, h)) })
    }
    if (patch && typeof patch.desktopNotifications === 'boolean') vault.updateSettings({ desktopNotifications: patch.desktopNotifications })
    if (patch && (patch.language === 'en' || patch.language === 'id')) vault.updateSettings({ language: patch.language })
    if (patch && (patch.theme === 'dark' || patch.theme === 'light')) vault.updateSettings({ theme: patch.theme })
    if (patch && ['amber', 'blue', 'violet', 'emerald', 'rose'].includes(patch.accent as string)) vault.updateSettings({ accent: patch.accent as 'amber' | 'blue' | 'violet' | 'emerald' | 'rose' })
    if (patch && typeof patch.launchAtLogin === 'boolean') {
      vault.updateSettings({ launchAtLogin: patch.launchAtLogin })
      try {
        app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin, path: process.execPath, args: ['--hidden'] })
      } catch {
        /* opsional */
      }
    }
    if (patch && typeof patch.closeToTray === 'boolean') vault.updateSettings({ closeToTray: patch.closeToTray })
    for (const acc of vault.list()) {
      if ((acc.proxy?.mode ?? 'default') === 'default') await views.reapplyProxy(acc.id)
    }
    pushState(true)
    return publicSettings()
  })

  ipcMain.handle('proxy:test', async (_e, url: string): Promise<ProxyTestResult> => testProxy(url))

  ipcMain.handle('app:openDataDir', async (): Promise<void> => {
    await shell.openPath(vault.dataDir)
  })

  ipcMain.handle('app:copyText', async (_e, text: string): Promise<{ ok: boolean }> => {
    clipboard.writeText(String(text ?? ''))
    return { ok: true }
  })

  ipcMain.handle('app:openExternal', async (_e, url: string): Promise<void> => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url)
  })

  // Dev/CLI/test: kalau MUSEMUX_VAULT_PATH di-set, lewatin dialog file dan pakai path itu.
  const vaultPathOverride = (): string => envCompat('VAULT_PATH') ?? ''

  ipcMain.handle('vault:export', async (_e, passphrase: string): Promise<VaultExportResult> => {
    const pass = String(passphrase ?? '')
    if (pass.length < 8) return { ok: false, error: 'Passphrase minimal 8 karakter.' }
    try {
      const win = getWin()
      const opts: Electron.SaveDialogOptions = {
        title: 'Export vault MuseMux',
        defaultPath: join(vault.dataDir, `musemux-vault-${new Date().toISOString().slice(0, 10)}.mhvault`),
        filters: [{ name: 'MuseMux vault', extensions: ['mhvault'] }]
      }
      let filePath = vaultPathOverride()
      if (!filePath) {
        const picked = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
        if (picked.canceled || !picked.filePath) return { ok: false, canceled: true }
        filePath = picked.filePath
      }
      const accounts: PortableAccount[] = []
      for (const acc of vault.list()) {
        const creds = await vault.getCredentials(acc.id)
        accounts.push({
          id: acc.id,
          label: acc.label,
          email: acc.email,
          password: creds?.password ?? null,
          totp: creds?.totp
            ? { secret: creds.totp.secret, digits: creds.totp.digits, period: creds.totp.period, label: creds.totp.label }
            : null,
          proxy: acc.proxy,
          tags: acc.tags,
          notes: acc.notes,
          allowApi: acc.allowApi !== false,
          createdAt: acc.createdAt,
          lastUrl: acc.lastUrl ?? null
        })
      }
      const payload: VaultPayload = {
        format: 'musemux-vault',
        version: 1,
        exportedAt: Date.now(),
        accounts,
        settings: { defaultProxy: vault.getSettings().defaultProxy }
      }
      writeFileSync(filePath, encryptVaultPayload(payload, pass), 'utf8')
      return { ok: true, path: filePath }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('vault:import', async (_e, passphrase: string): Promise<VaultImportResult> => {
    const pass = String(passphrase ?? '')
    if (pass.length < 8) return { ok: false, error: 'Passphrase minimal 8 karakter.' }
    try {
      const win = getWin()
      let filePath = vaultPathOverride()
      if (!filePath) {
        const opts: Electron.OpenDialogOptions = {
          title: 'Import vault MuseMux',
          properties: ['openFile'],
          filters: [{ name: 'MuseMux vault', extensions: ['mhvault', 'json'] }]
        }
        const picked = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
        if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true }
        filePath = picked.filePaths[0]
      }
      const text = readFileSync(filePath, 'utf8')
      if (text.length > 8 * 1024 * 1024) return { ok: false, error: 'File kegedean (maks 8MB).' }
      const payload = decryptVaultPayload(text, pass)
      const prevActive = views.getActiveId()
      const oldIds = vault.list().map((a) => a.id)
      const count = await vault.importAccounts(payload.accounts, payload.settings.defaultProxy)
      const newIds = new Set(vault.list().map((a) => a.id))
      if (prevActive && !newIds.has(prevActive)) await selectAccount(null)
      for (const id of oldIds) {
        if (!newIds.has(id)) await views.deleteAccount(id)
      }
      for (const acc of vault.list()) {
        await views.reapplyProxy(acc.id)
        await views.refreshLogin(acc.id)
      }
      pushState(true)
      return { ok: true, accounts: count }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('gateway:start', async (): Promise<GatewayPublic> => {
    const gs = vault.getSettings().gateway
    if (gs.keys.length === 0) await vault.addGatewayKey('Kunci utama', 0)
    vault.updateGateway({ enabled: true })
    gateway.configure({ keys: gatewayKeysCfg(), port: gs.port, hourlyLimit: gs.hourlyLimit, minIntervalMs: gs.minIntervalMs, queueWaitMs: gs.queueWaitMs })
    await gateway.start()
    pushState(true)
    return gatewayPublic()
  })

  ipcMain.handle('gateway:stop', async (): Promise<GatewayPublic> => {
    vault.updateGateway({ enabled: false })
    await gateway.stop()
    pushState(true)
    return gatewayPublic()
  })

  ipcMain.handle('gateway:createKey', async (_e, input: GatewayKeyInput): Promise<GatewayKeyCreated> => {
    const label = String(input?.label ?? '').trim().slice(0, 40)
    if (!label) throw new Error('Nama key wajib diisi (mis. nama bot)')
    const lim = Math.floor(Number(input?.hourlyLimit ?? 0))
    if (!Number.isFinite(lim) || lim < 0 || lim > 5000) throw new Error('Limit key harus 0–5000 req/jam')
    const daily = Math.floor(Number(input?.dailyLimit ?? 0))
    if (!Number.isFinite(daily) || daily < 0 || daily > 50000) throw new Error('Limit harian key harus 0–50000 req/hari')
    const accRef = typeof input?.accountId === 'string' && input.accountId ? input.accountId : null
    if (accRef && !vault.list().some((a) => a.id === accRef)) throw new Error('Akun binding nggak ketemu')
    const created = await vault.addGatewayKey(label, lim, accRef)
    if (daily > 0) vault.updateGatewayKey(created.id, { dailyLimit: daily })
    gateway.configure({ keys: gatewayKeysCfg() })
    clipboard.writeText(created.key)
    pushState(true)
    return { id: created.id, key: created.key }
  })

  ipcMain.handle('gateway:rotateKey', async (_e, id: string): Promise<GatewayKeyCreated> => {
    const r = await vault.rotateGatewayKeySecret(id)
    if (!r) throw new Error('Key nggak ketemu')
    gateway.configure({ keys: gatewayKeysCfg() })
    clipboard.writeText(r.key)
    pushState(true)
    return { id, key: r.key }
  })

  ipcMain.handle('gateway:copyKey', async (_e, id: string): Promise<CopyResult> => {
    const key = await vault.getGatewayKeySecret(id)
    if (!key) return { ok: false, error: 'Key nggak ketemu / belum ada kuncinya' }
    clipboard.writeText(key)
    return { ok: true }
  })

  ipcMain.handle('gateway:updateKey', async (_e, id: string, patch: { label?: string; hourlyLimit?: number; dailyLimit?: number; accountId?: string | null }): Promise<GatewayPublic> => {
    const upd: { label?: string; hourlyLimit?: number; dailyLimit?: number; accountId?: string | null } = {}
    if (patch?.label !== undefined) {
      const l = String(patch.label).trim().slice(0, 40)
      if (!l) throw new Error('Nama key nggak boleh kosong')
      upd.label = l
    }
    if (patch?.hourlyLimit !== undefined) {
      const n = Math.floor(Number(patch.hourlyLimit))
      if (!Number.isFinite(n) || n < 0 || n > 5000) throw new Error('Limit key harus 0–5000 req/jam')
      upd.hourlyLimit = n
    }
    if (patch?.dailyLimit !== undefined) {
      const n = Math.floor(Number(patch.dailyLimit))
      if (!Number.isFinite(n) || n < 0 || n > 50000) throw new Error('Limit harian key harus 0–50000 req/hari')
      upd.dailyLimit = n
    }
    if (patch?.accountId !== undefined) {
      const acc = patch.accountId === null ? '' : String(patch.accountId || '')
      if (acc && !vault.list().some((a) => a.id === acc)) throw new Error('Akun binding nggak ketemu')
      upd.accountId = acc || null
    }
    if (!vault.updateGatewayKey(id, upd)) throw new Error('Key nggak ketemu')
    gateway.configure({ keys: gatewayKeysCfg() })
    pushState(true)
    return gatewayPublic()
  })

  ipcMain.handle('gateway:deleteKey', async (_e, id: string): Promise<GatewayPublic> => {
    if (vault.listGatewayKeys().length <= 1) throw new Error('Minimal 1 kunci harus ada — bikin kunci baru dulu sebelum hapus yang terakhir')
    if (!vault.deleteGatewayKey(id)) throw new Error('Key nggak ketemu')
    gateway.configure({ keys: gatewayKeysCfg() })
    pushState(true)
    return gatewayPublic()
  })

  ipcMain.handle('gateway:setPort', async (_e, port: number): Promise<GatewayPublic> => {
    const p = Math.floor(Number(port))
    if (!Number.isFinite(p) || p < 1024 || p > 65535) throw new Error('Port harus 1024–65535')
    const wasRunning = gateway.isRunning()
    if (wasRunning) await gateway.stop()
    vault.updateGateway({ port: p })
    gateway.configure({ port: p })
    if (wasRunning) await gateway.start()
    pushState(true)
    return gatewayPublic()
  })

  ipcMain.handle('gateway:update', async (_e, patch: GatewayUpdatePatch): Promise<GatewayPublic> => {
    const p = patch ?? {}
    const upd: { hourlyLimit?: number; minIntervalMs?: number; queueWaitMs?: number; reuseThread?: boolean; webhookUrl?: string; reservePct?: number } = {}
    if (p.hourlyLimit !== undefined) {
      const n = Math.floor(Number(p.hourlyLimit))
      if (!Number.isFinite(n) || n < 1 || n > 500) throw new Error('Batas per jam harus 1–500')
      upd.hourlyLimit = n
    }
    if (p.minIntervalMs !== undefined) {
      const n = Math.floor(Number(p.minIntervalMs))
      if (!Number.isFinite(n) || n < 500 || n > 600000) throw new Error('Jeda harus 0,5–600 dtk')
      upd.minIntervalMs = n
    }
    if (p.queueWaitMs !== undefined) {
      const n = Math.floor(Number(p.queueWaitMs))
      if (!Number.isFinite(n) || n < 0 || n > 120000) throw new Error('Antrean harus 0–120 dtk')
      upd.queueWaitMs = n
    }
    if (p.reuseThread !== undefined) upd.reuseThread = p.reuseThread === true
    if (p.reservePct !== undefined) {
      const n = Math.round(Number(p.reservePct))
      if (!Number.isFinite(n) || n < 0 || n > 90) throw new Error('Sisihan kuota harus 0–90%')
      upd.reservePct = n
    }
    if (p.webhookUrl !== undefined) {
      const u = String(p.webhookUrl).trim()
      if (u && !/^https?:\/\//i.test(u)) throw new Error('Webhook URL harus mulai http(s)://')
      upd.webhookUrl = u
    }
    vault.updateGateway(upd)
    gateway.configure({ hourlyLimit: upd.hourlyLimit, minIntervalMs: upd.minIntervalMs, queueWaitMs: upd.queueWaitMs, reservePct: upd.reservePct })
    if (upd.webhookUrl !== undefined) alerts.configure(upd.webhookUrl)
    pushState(true)
    return gatewayPublic()
  })

  ipcMain.handle('gateway:clearThreads', async (): Promise<{ cleared: number }> => {
    const cleared = vault.clearApiThreads()
    pushState(true)
    return { cleared }
  })

  ipcMain.handle('alerts:test', async (): Promise<AlertTestResult> => {
    const url = vault.getSettings().gateway.webhookUrl
    if (!url) return { ok: false, error: 'Webhook URL belum diisi / disimpan' }
    return postAlert(url, { event: 'test', text: '✅ MuseMux: tes webhook alert berhasil.' })
  })
}

function isVisibleOnSomeDisplay(x: number, y: number, w: number, h: number): boolean {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea
    return x + w > a.x + 40 && x < a.x + a.width - 40 && y + h > a.y + 20 && y < a.y + a.height - 20
  })
}

function saveWindowBounds(): void {
  const w = getWin()
  if (!w || w.isMinimized() || w.isMaximized()) return
  const b = w.getBounds()
  vault.updateSettings({ windowBounds: { x: b.x, y: b.y, width: b.width, height: b.height } })
}

let tray: Tray | null = null
let isQuitting = false
let trayMenuSig = ''

function trayTooltip(): string {
  const list = vault.list()
  const logged = list.filter((a) => views.isLoggedIn(a.id)).length
  const rt = gateway?.runtime()
  const gw = rt?.running ? `gateway :${rt.port}` : 'gateway mati'
  return `MuseMux — ${logged}/${list.length} login · ${gw}`
}

/** Update tooltip tray tiap state berubah; menu cuma di-rebuild kalau status gateway berubah. */
function refreshTray(forceMenu = false): void {
  if (!tray) return
  try {
    tray.setToolTip(trayTooltip())
    const rt = gateway?.runtime()
    const sig = `${rt?.running ? 'on' : 'off'}:${rt?.port ?? 0}`
    const en = vault.getSettings().language === 'en'
    const sig2 = `${sig}:${en ? 'en' : 'id'}`
    if (!forceMenu && sig2 === trayMenuSig) return
    trayMenuSig = sig2
    const sendAction = (action: string): void => {
      showMainWindow()
      getWin()?.webContents.send('tray:action', action)
    }
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: en ? 'Open MuseMux' : 'Buka MuseMux', click: () => showMainWindow() },
        { label: en ? 'Check all quotas' : 'Cek semua kuota', click: () => void checkAllQuotas() },
        { label: en ? 'Open Panel (Best-of-N)' : 'Buka Panel (Best-of-N)', click: () => sendAction('panel') },
        { label: en ? 'Open Settings' : 'Buka Pengaturan', click: () => sendAction('settings') },
        { label: en ? 'Hide to tray (Ctrl+Alt+M)' : 'Sembunyikan ke tray (Ctrl+Alt+M)', click: () => getWin()?.hide() },
        { type: 'separator' },
        { label: rt?.running ? `${en ? 'Gateway running' : 'Gateway jalan'} · 127.0.0.1:${rt.port}` : en ? 'Gateway off' : 'Gateway mati', enabled: false },
        { type: 'separator' },
        { label: en ? 'Quit' : 'Keluar', click: () => app.quit() }
      ])
    )
  } catch {
    /* tray opsional */
  }
}

function showMainWindow(): void {
  const w = getWin()
  if (!w) return
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
}

function toggleMainWindow(): void {
  const w = getWin()
  if (!w) return
  if (w.isVisible() && !w.isMinimized()) w.hide()
  else showMainWindow()
}

function setupTray(): void {
  if (tray) return
  try {
    const img = nativeImage.createFromPath(join(__dirname, '../../build/icon.png'))
    if (img.isEmpty()) return
    tray = new Tray(img.resize({ width: 16, height: 16 }))
    tray.setToolTip(trayTooltip())
    tray.on('click', () => showMainWindow())
    tray.on('double-click', () => showMainWindow())
    refreshTray(true)
  } catch (err) {
    console.error('[musemux] tray nggak bisa dibuat', err)
  }
}

function createWindow(): void {
  const saved = vault.getSettings().windowBounds
  const width = saved?.width && saved.width >= 1000 ? Math.round(saved.width) : 1400
  const height = saved?.height && saved.height >= 640 ? Math.round(saved.height) : 880
  const pos: { x?: number; y?: number } = {}
  if (saved && typeof saved.x === 'number' && typeof saved.y === 'number' && isVisibleOnSomeDisplay(saved.x, saved.y, width, height)) {
    pos.x = Math.round(saved.x)
    pos.y = Math.round(saved.y)
  }

  mainWindow = new BrowserWindow({
    width,
    height,
    ...pos,
    minWidth: 1040,
    minHeight: 660,
    show: false,
    backgroundColor: '#0c0e12',
    title: 'MuseMux',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0e12', symbolColor: '#c8cfdb', height: 40 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  const w = mainWindow
  w.once('ready-to-show', () => {
    // --hidden (autostart): jangan tampilkan window, tetap ke tray
    if (!process.argv.includes('--hidden')) w.show()
  })
  w.on('close', (e) => {
    if (!isQuitting && vault.getSettings().closeToTray) {
      e.preventDefault()
      w.hide()
    }
  })
  w.on('closed', () => {
    mainWindow = null
  })
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('before-input-event', onShortcut)

  let boundsTimer: NodeJS.Timeout | null = null
  const scheduleSave = (): void => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(saveWindowBounds, 350)
  }
  w.on('resize', scheduleSave)
  w.on('move', scheduleSave)

  w.webContents.once('did-finish-load', () => {
    const lastId = vault.getSettings().lastActiveId
    if (lastId && vault.get(lastId)) void views.select(lastId)
    pushState(true)
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void w.loadURL(devUrl)
  else void w.loadFile(join(__dirname, '../renderer/index.html'))
}

async function bootstrap(): Promise<void> {
  vault = new Vault(resolveDataDir())
  vault.autoBackup()
  alerts = new AlertBus()
  alerts.configure(vault.getSettings().gateway.webhookUrl)
  views = new ViewManager({
    vault,
    getWindow: () => getWin(),
    onChange: () => pushState(),
    onViewCreated: (wc) => wc.on('before-input-event', onShortcut),
    onEvent: (evt) => {
      if (evt.type !== 'account_logged_out') return
      const acc = vault.get(evt.accountId)
      if (!acc) return
      void raiseAlert(
        {
          event: 'account_logged_out',
          text: `⚠️ MuseMux: akun "${acc.label}" (${acc.email}) logout — sesi muse.ai-nya habis, login ulang di app.`,
          data: { accountId: acc.id, label: acc.label }
        },
        'loggedout:' + acc.id,
        30 * 60 * 1000
      )
      // Kalau password tersimpan: coba login ulang otomatis (hasilnya di-alert relogin_ok / relogin_failed).
      void autoRelogin(acc.id)
    }
  })

  transport =
    envCompat('GATEWAY_MOCK') === '1'
      ? new MockTransport()
      : new WebSessionTransport({
          reuseThread: () => vault.getSettings().gateway.reuseThread === true,
          threadUrlOf: (id) => vault.get(id)?.apiThreadUrl ?? null,
          rememberThreadUrl: (id, url) => vault.setApiThread(id, url || null)
        })
  const gs = vault.getSettings().gateway
  gateway = new ApiGateway({
    port: gs.port,
    hourlyLimit: gs.hourlyLimit,
    minIntervalMs: gs.minIntervalMs,
    queueWaitMs: gs.queueWaitMs,
    keys: gatewayKeysCfg(),
    reservePct: gs.reservePct ?? 0,
    resolveTaste: (ref) => {
      const list = vault.listTastes()
      const t = list.find((x) => x.id === ref) ?? list.find((x) => x.name.toLowerCase() === ref.toLowerCase())
      return t ? t.prompt : null
    },
    transport,
    onKeyUsed: (keyId) => vault.bumpGatewayKeyUsage(keyId),
    onKeyLimited: (info) => {
      void raiseAlert(
        {
          event: 'key_limited',
          text:
            info.kind === 'daily'
              ? `⚠️ MuseMux: kunci API "${info.label}" kena batas harian — request ditolak ${info.retryAfterSec} dtk lagi (reset tengah malam).`
              : `⚠️ MuseMux: kunci API "${info.label}" kena batas per jam — request ditolak ${info.retryAfterSec} dtk lagi.`,
          data: info
        },
        `keylimit:${info.keyId}:${info.kind}`,
        15 * 60 * 1000
      )
    },
    onAccountCooldown: (info) => {
      void raiseAlert(
        {
          event: 'gateway_cooldown',
          text: `⚠️ MuseMux: akun "${info.label}" diistirahatkan 30 menit (3x error beruntun di gateway). Error terakhir: ${info.error}`,
          data: info
        },
        'cooldown:' + info.accountId,
        10 * 60 * 1000
      )
    },
    listAccounts: () =>
      vault.list().map((acc) => ({
        id: acc.id,
        label: acc.label,
        allowApi: acc.allowApi !== false && acc.reservedManual !== true,
        loggedIn: views.isLoggedIn(acc.id),
        quotaPct: acc.quota?.weeklyUsedPct ?? null,
        uiActive: views.getActiveId() === acc.id
      })),
    onChange: () => pushState()
  })

  Menu.setApplicationMenu(null)
  registerIpc()
  registerUpdater(getWin)
  try {
    app.setLoginItemSettings({ openAtLogin: vault.getSettings().launchAtLogin === true, path: process.execPath, args: ['--hidden'] })
  } catch {
    /* opsional */
  }
  createWindow()
  setupTray()
  try {
    globalShortcut.register('CommandOrControl+Alt+M', toggleMainWindow)
  } catch {
    /* shortcut global opsional */
  }
  await views.init()
  startAutoQuotaScheduler()
  if (gs.enabled) await gateway.start()
  refreshTray(true)
  pushState(true)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const w = getWin()
    if (!w) return
    if (w.isMinimized()) w.restore()
    w.focus()
  })

  app.on('login', (event, webContents, _details, authInfo, callback) => {
    if (!authInfo.isProxy) return
    let creds: { username: string; password: string } | null = null
    try {
      if (webContents && views) creds = views.proxyCredsForSession(webContents.session)
    } catch {
      /* noop */
    }
    if (!creds && proxyTestCreds) creds = proxyTestCreds
    if (creds) {
      event.preventDefault()
      callback(creds.username, creds.password)
    }
  })

  app
    .whenReady()
    .then(bootstrap)
    .catch((err) => {
      console.error('[musemux] bootstrap gagal', err)
      app.quit()
    })

  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => {
    isQuitting = true
    try {
      globalShortcut.unregisterAll()
    } catch {
      /* noop */
    }
    try {
      tray?.destroy()
      tray = null
    } catch {
      /* noop */
    }
    try {
      saveWindowBounds()
    } catch {
      /* noop */
    }
    try {
      void gateway?.stop()
    } catch {
      /* noop */
    }
  })
}
