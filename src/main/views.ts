import { BrowserWindow, WebContentsView, session, type Rectangle, type Session, type WebContents } from 'electron'
import type { AccountRuntime, NavAction } from '../shared/types'
import { resolveProxyForAccount } from './proxy'
import type { Vault } from './vault'
import { isLoggedOutPage, pageState, wakeMuse } from './museweb'

export const HOME_URL = 'https://muse.ai/'
const LOGIN_COOKIE = 'hatch_sess'

export function partitionOf(accountId: string): string {
  return `persist:muse-${accountId}`
}

interface ManagedView {
  accountId: string
  view: WebContentsView
  runtime: AccountRuntime
  visible: boolean
  /** URL terakhir yang udah disimpan ke vault (biar nggak nulis vault tiap navigasi) */
  savedUrl?: string
  urlTimer?: NodeJS.Timeout
  recoverTimer?: NodeJS.Timeout
}

function emptyRuntime(): AccountRuntime {
  return { loggedIn: false, loading: false, url: HOME_URL, title: 'Muse', canGoBack: false, canGoForward: false, error: null }
}

export interface ViewManagerOptions {
  vault: Vault
  getWindow: () => BrowserWindow | null
  onChange: () => void
  onViewCreated?: (wc: WebContents) => void
  /** event penting: akun yang tadinya login tiba-tiba logout */
  onEvent?: (evt: { type: 'account_logged_out'; accountId: string }) => void
}

/**
 * Satu WebContentsView per akun, masing-masing pakai partition `persist:muse-<id>`.
 * View dibuat lazy saat akun pertama kali dibuka, lalu dibiarkan hidup supaya switch-nya instan.
 */
export class ViewManager {
  private vault: Vault
  private getWindow: () => BrowserWindow | null
  private onChange: () => void
  private onViewCreated?: (wc: WebContents) => void
  private onEvent?: (evt: { type: 'account_logged_out'; accountId: string }) => void

  private views = new Map<string, ManagedView>()
  private loginState = new Map<string, boolean>()
  private wired = new Set<string>()
  private proxyKeys = new Map<string, string>()
  private recoverTries = new Map<string, number>()
  private activeId: string | null = null
  private splitId: string | null = null
  private splitRatio = 0.5
  private overlay = false
  private bounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 }

  constructor(opts: ViewManagerOptions) {
    this.vault = opts.vault
    this.getWindow = opts.getWindow
    this.onChange = opts.onChange
    this.onViewCreated = opts.onViewCreated
    this.onEvent = opts.onEvent
  }

  getActiveId(): string | null {
    return this.activeId
  }

  getSplitId(): string | null {
    return this.splitId
  }

  getSplitRatio(): number {
    return this.splitRatio
  }

  setSplitRatio(ratio: number): void {
    const r = Number(ratio)
    if (!Number.isFinite(r)) return
    this.splitRatio = Math.min(0.75, Math.max(0.25, Math.round(r * 1000) / 1000))
    this.applyBounds()
  }

  private rectFor(slot: 'left' | 'right', hasSplit: boolean): Rectangle {
    const b = this.bounds
    if (!hasSplit) return b
    const gap = 6
    const w = Math.max(0, Math.floor((b.width - gap) * this.splitRatio))
    if (slot === 'left') return { x: b.x, y: b.y, width: w, height: b.height }
    return { x: b.x + w + gap, y: b.y, width: Math.max(0, b.width - w - gap), height: b.height }
  }

  /** Terapin bounds tergantung split view: 1 layar penuh, atau 2 akun kiri-kanan. */
  private applyBounds(): void {
    if (this.bounds.width <= 0 || this.bounds.height <= 0) return
    const active = this.activeId ? this.views.get(this.activeId) : undefined
    const split = this.splitId && this.splitId !== this.activeId ? this.views.get(this.splitId) : undefined
    if (active) {
      active.view.setBounds(this.rectFor('left', Boolean(split)))
      this.setViewVisible(active, !this.overlay)
    }
    if (split) {
      split.view.setBounds(this.rectFor('right', true))
      this.setViewVisible(split, !this.overlay)
    }
  }

  /** Tampilin akun kedua di sebelah kanan (null = matiin split). */
  async setSplit(accountId: string | null): Promise<void> {
    const next = accountId && accountId !== this.activeId ? accountId : null
    if (this.splitId && this.splitId !== next) {
      const prev = this.views.get(this.splitId)
      if (prev) this.setViewVisible(prev, false)
    }
    this.splitId = next
    if (next) {
      const m = await this.ensure(next)
      if (!m) {
        this.splitId = null
        this.applyBounds()
        this.onChange()
        return
      }
      if (this.splitId !== next) return
      m.view.setBounds(this.rectFor('right', true))
      this.setViewVisible(m, !this.overlay)
      this.vault.touchOpened(next)
    }
    this.applyBounds()
    this.onChange()
  }

  isOverlay(): boolean {
    return this.overlay
  }

  isLoggedIn(accountId: string): boolean {
    return this.loginState.get(accountId) ?? false
  }

  runtimeOf(accountId: string): AccountRuntime {
    const m = this.views.get(accountId)
    const runtime = m ? { ...m.runtime } : emptyRuntime()
    runtime.loggedIn = this.isLoggedIn(accountId)
    return runtime
  }

  async init(): Promise<void> {
    for (const acc of this.vault.list()) {
      this.wireSession(acc.id)
      await this.refreshLogin(acc.id)
    }
  }

  private wireSession(accountId: string): void {
    if (this.wired.has(accountId)) return
    this.wired.add(accountId)
    const ses = session.fromPartition(partitionOf(accountId))
    const check = (): void => {
      void this.refreshLogin(accountId)
    }
    // Event 'changed' juga kepicu waktu cookie dihapus (argumen removed = true).
    ses.cookies.on('changed', check)
  }

  async refreshLogin(accountId: string): Promise<boolean> {
    let ok = false
    try {
      const ses = session.fromPartition(partitionOf(accountId))
      const cookies = await ses.cookies.get({ name: LOGIN_COOKIE })
      const nowSec = Date.now() / 1000
      ok = cookies.some((c) => !c.expirationDate || c.expirationDate > nowSec)
    } catch {
      ok = false
    }
    const prev = this.loginState.get(accountId) ?? false
    this.loginState.set(accountId, ok)
    if (prev !== ok) {
      this.onChange()
      if (prev && !ok) {
        try {
          this.onEvent?.({ type: 'account_logged_out', accountId })
        } catch {
          /* noop */
        }
      }
    }
    return ok
  }

  private resolvedProxy(accountId: string) {
    const acc = this.vault.get(accountId)
    if (!acc) return null
    return resolveProxyForAccount(acc, this.vault.getSettings().defaultProxy)
  }

  private async applyProxy(accountId: string): Promise<void> {
    const resolved = this.resolvedProxy(accountId)
    if (!resolved) return
    if (this.proxyKeys.get(accountId) === resolved.key) return
    const ses = session.fromPartition(partitionOf(accountId))
    try {
      if (resolved.mode === 'fixed' && resolved.rules) {
        await ses.setProxy({ proxyRules: resolved.rules, proxyBypassRules: '<local>' })
      } else {
        await ses.setProxy({ mode: 'direct' })
      }
      await ses.closeAllConnections()
      this.proxyKeys.set(accountId, resolved.key)
    } catch (err) {
      console.error('[proxy] gagal pasang proxy', accountId, err)
    }
  }

  /** Pastikan session akun siap (cookie listener + proxy) tanpa bikin view. */
  async ensureSession(accountId: string): Promise<void> {
    this.wireSession(accountId)
    await this.applyProxy(accountId)
  }

  async reapplyProxy(accountId: string): Promise<void> {
    this.proxyKeys.delete(accountId)
    await this.ensureSession(accountId)
  }

  proxyCredsForSession(ses: Session): { username: string; password: string } | null {
    for (const acc of this.vault.list()) {
      let accSession: Session
      try {
        accSession = session.fromPartition(partitionOf(acc.id))
      } catch {
        continue
      }
      if (accSession !== ses) continue
      const resolved = resolveProxyForAccount(acc, this.vault.getSettings().defaultProxy)
      if (resolved.mode === 'fixed' && resolved.username) {
        return { username: resolved.username, password: resolved.password ?? '' }
      }
    }
    return null
  }

  private async ensure(accountId: string): Promise<ManagedView | null> {
    const existing = this.views.get(accountId)
    if (existing) return existing
    const win = this.getWindow()
    if (!win || !this.vault.get(accountId)) return null
    await this.ensureSession(accountId)

    const view = new WebContentsView({
      webPreferences: {
        partition: partitionOf(accountId),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    })
    try {
      view.setBackgroundColor('#0b0c0f')
    } catch {
      /* versi Electron lama */
    }

    const managed: ManagedView = { accountId, view, runtime: emptyRuntime(), visible: false }
    const accNow = this.vault.get(accountId)
    const startUrl = accNow?.lastUrl && /^https?:\/\//i.test(accNow.lastUrl) ? accNow.lastUrl : HOME_URL
    managed.savedUrl = startUrl
    managed.runtime.url = startUrl
    this.views.set(accountId, managed)
    this.wireView(managed)

    try {
      if (this.bounds.width > 0 && this.bounds.height > 0) view.setBounds(this.bounds)
      win.contentView.addChildView(view)
    } catch (err) {
      console.error('[view] gagal attach view', err)
    }
    this.setViewVisible(managed, false)
    void view.webContents.loadURL(startUrl).catch(() => {
      /* error ditangkap lewat event did-fail-load */
    })
    this.onChange()
    return managed
  }

  private setViewVisible(m: ManagedView, visible: boolean): void {
    const v = m.view as WebContentsView & { setVisible?: (visible: boolean) => void }
    if (typeof v.setVisible === 'function') {
      try {
        v.setVisible(visible)
        m.visible = visible
        return
      } catch (err) {
        console.error('[view] setVisible gagal', err)
      }
    }
    const win = this.getWindow()
    if (!win) return
    try {
      if (visible) {
        win.contentView.addChildView(m.view)
        m.visible = true
      } else {
        win.contentView.removeChildView(m.view)
        m.visible = false
      }
    } catch (err) {
      console.error('[view] attach/detach gagal', err)
    }
  }

  private scheduleRecover(m: ManagedView): void {
    if (m.recoverTimer) clearTimeout(m.recoverTimer)
    m.recoverTimer = setTimeout(() => {
      m.recoverTimer = undefined
      void this.recoverIfBlank(m)
    }, 4500)
  }

  /**
   * Halaman muse.ai bisa berhenti di shell kosong (prehydration) kalau VM-nya lagi tidur — shell
   * itu nggak hydrate sendiri walau di-reload. Kalau kebaca "belum siap" & bukan halaman login:
   * bangunin VM, terus bikin ulang WebContentsView-nya (partisi sama → cookie aman).
   * Maks 3 percobaan per pilihan akun; user milih akun lagi boleh coba dari awal.
   */
  private async recoverIfBlank(m: ManagedView): Promise<void> {
    if (this.views.get(m.accountId) !== m) return
    const wc = m.view.webContents
    if (wc.isDestroyed() || m.runtime.loading) return
    const st = await pageState(wc)
    if (st.ready || isLoggedOutPage(st.url, st.text)) {
      this.recoverTries.delete(m.accountId)
      return
    }
    if (m.runtime.error) return
    const tries = this.recoverTries.get(m.accountId) ?? 0
    if (tries >= 3) return
    this.recoverTries.set(m.accountId, tries + 1)
    await wakeMuse(wc, tries)
    await new Promise((r) => setTimeout(r, 1300 + tries * 700))
    if (this.views.get(m.accountId) !== m) return
    this.recreate(m)
  }

  private recreate(m: ManagedView): void {
    const accountId = m.accountId
    if (m.recoverTimer) clearTimeout(m.recoverTimer)
    m.recoverTimer = undefined
    try {
      this.getWindow()?.contentView.removeChildView(m.view)
    } catch {
      /* noop */
    }
    try {
      m.view.webContents.close()
    } catch {
      /* noop */
    }
    this.views.delete(accountId)
    if (this.activeId === accountId) void this.select(accountId)
  }

  private wireView(m: ManagedView): void {
    const wc = m.view.webContents
    const syncNav = (): void => {
      m.runtime.url = wc.getURL() || HOME_URL
      try {
        m.runtime.title = wc.getTitle() || 'Muse'
        m.runtime.canGoBack = wc.navigationHistory.canGoBack()
        m.runtime.canGoForward = wc.navigationHistory.canGoForward()
      } catch {
        /* noop */
      }
    }

    const rememberUrl = (): void => {
      const u = m.runtime.url
      if (!/^https?:\/\//i.test(u) || u === m.savedUrl) return
      if (m.urlTimer) clearTimeout(m.urlTimer)
      m.urlTimer = setTimeout(() => {
        m.urlTimer = undefined
        if (m.savedUrl === u) return
        m.savedUrl = u
        try {
          this.vault.setLastUrl(m.accountId, u)
        } catch {
          /* noop */
        }
      }, 700)
    }

    wc.on('did-start-loading', () => {
      m.runtime.loading = true
      m.runtime.error = null
      this.onChange()
    })
    wc.on('did-stop-loading', () => {
      m.runtime.loading = false
      syncNav()
      rememberUrl()
      this.scheduleRecover(m)
      void this.refreshLogin(m.accountId)
      this.onChange()
    })
    wc.on('did-navigate', () => {
      syncNav()
      rememberUrl()
      this.onChange()
    })
    wc.on('did-navigate-in-page', () => {
      syncNav()
      rememberUrl()
      this.onChange()
    })
    wc.on('page-title-updated', () => {
      try {
        m.runtime.title = wc.getTitle() || 'Muse'
      } catch {
        /* noop */
      }
      this.onChange()
    })
    wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return // -3 = ERR_ABORTED, cuma navigasi yang diganti
      m.runtime.error = `${desc} (${code})`
      this.onChange()
    })

    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) this.openPopup(m.accountId, url)
      return { action: 'deny' }
    })

    this.onViewCreated?.(wc)
  }

  private openPopup(accountId: string, url: string): void {
    const win = this.getWindow()
    if (!win) return
    const popup = new BrowserWindow({
      width: 540,
      height: 760,
      autoHideMenuBar: true,
      backgroundColor: '#0c0e12',
      parent: win,
      webPreferences: {
        partition: partitionOf(accountId),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false
      }
    })
    popup.webContents.setWindowOpenHandler(({ url: next }) => {
      if (/^https?:\/\//i.test(next)) void popup.loadURL(next).catch(() => {})
      return { action: 'deny' }
    })
    void popup.loadURL(url).catch(() => {})
  }

  async select(accountId: string | null): Promise<void> {
    if (accountId && accountId !== this.activeId) this.recoverTries.delete(accountId)
    if (this.splitId && (accountId === null || accountId === this.splitId)) {
      const sPrev = this.views.get(this.splitId)
      if (sPrev) this.setViewVisible(sPrev, false)
      this.splitId = null
    }
    if (this.activeId && this.activeId !== accountId) {
      const prev = this.views.get(this.activeId)
      if (prev) this.setViewVisible(prev, false)
    }
    this.activeId = accountId
    if (!accountId) {
      this.onChange()
      return
    }
    const m = await this.ensure(accountId)
    if (!m) {
      this.onChange()
      return
    }
    if (this.activeId !== accountId) return
    this.applyBounds()
    this.vault.touchOpened(accountId)
    this.onChange()
  }

  setBounds(rect: Rectangle): void {
    this.bounds = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height))
    }
    this.applyBounds()
  }

  setOverlay(overlay: boolean): void {
    if (this.overlay === overlay) return
    this.overlay = overlay
    this.applyBounds()
    this.onChange()
  }

  async nav(action: NavAction): Promise<void> {
    const m = this.activeId ? this.views.get(this.activeId) : undefined
    if (!m) return
    const wc = m.view.webContents
    const h = wc.navigationHistory
    if (action === 'back') {
      if (h.canGoBack()) h.goBack()
    } else if (action === 'forward') {
      if (h.canGoForward()) h.goForward()
    } else if (action === 'reload') {
      wc.reload()
    } else if (action === 'stop') {
      wc.stop()
    } else if (action === 'home') {
      await wc.loadURL(HOME_URL).catch(() => {})
    }
  }

  async goTo(url: string): Promise<void> {
    const m = this.activeId ? this.views.get(this.activeId) : undefined
    if (!m) return
    await m.view.webContents.loadURL(url).catch(() => {})
  }

  /** Setelah login ulang sukses: muat ulang view akun (kalau ada) ke beranda & refresh status login. */
  async reloadAccount(accountId: string): Promise<void> {
    const m = this.views.get(accountId)
    if (m) {
      try {
        await m.view.webContents.loadURL(HOME_URL)
      } catch {
        /* noop */
      }
    }
    await this.refreshLogin(accountId)
  }

  async clearSession(accountId: string): Promise<void> {
    const m = this.views.get(accountId)
    try {
      const ses = session.fromPartition(partitionOf(accountId))
      await ses.clearStorageData()
      await ses.clearCache()
    } catch (err) {
      console.error('[view] clearSession gagal', err)
    }
    this.vault.setLastUrl(accountId, null)
    await this.refreshLogin(accountId)
    if (m) {
      if (m.urlTimer) clearTimeout(m.urlTimer)
      m.urlTimer = undefined
      m.savedUrl = HOME_URL
      await m.view.webContents.loadURL(HOME_URL).catch(() => {})
    }
    this.onChange()
  }

  async deleteAccount(accountId: string): Promise<void> {
    if (this.activeId === accountId) this.activeId = null
    if (this.splitId === accountId) this.splitId = null
    const m = this.views.get(accountId)
    if (m) {
      if (m.urlTimer) clearTimeout(m.urlTimer)
      m.urlTimer = undefined
      if (m.recoverTimer) clearTimeout(m.recoverTimer)
      m.recoverTimer = undefined
      try {
        this.getWindow()?.contentView.removeChildView(m.view)
      } catch {
        /* noop */
      }
      try {
        m.view.webContents.close()
      } catch {
        /* noop */
      }
      this.views.delete(accountId)
    }
    this.loginState.delete(accountId)
    this.wired.delete(accountId)
    this.proxyKeys.delete(accountId)
    try {
      const ses = session.fromPartition(partitionOf(accountId))
      await ses.clearStorageData()
      await ses.clearCache()
    } catch {
      /* noop */
    }
    this.onChange()
  }
}
