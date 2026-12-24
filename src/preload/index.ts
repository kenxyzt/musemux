import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { MuseMuxApi } from '../shared/api'
import type { AppState, GroupChatEvent } from '../shared/types'
import { translateMainError } from '../shared/errorL10n'

// Bahasa UI aktif disinkronkan dari main lewat channel 'uiLang' (dikirim tiap pushState).
let uiLang: 'id' | 'en' = 'id'
ipcRenderer.on('uiLang', (_event: IpcRendererEvent, lang: unknown) => {
  uiLang = lang === 'en' ? 'en' : 'id'
})

const rawInvoke = ipcRenderer.invoke.bind(ipcRenderer)

/** Semua IPC lewat sini: error reject & hasil { ok:false, error } diterjemahin saat UI = English. */
async function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    const res = await rawInvoke(channel, ...args)
    if (uiLang === 'en' && res && typeof res === 'object') {
      const r = res as { ok?: unknown; error?: unknown }
      if (r.ok === false && typeof r.error === 'string') {
        const tr = translateMainError(r.error, uiLang)
        if (tr !== r.error) return { ...(res as object), error: tr } as T
      }
    }
    return res as T
  } catch (err) {
    if (uiLang === 'en') {
      const raw = err instanceof Error ? err.message : String(err)
      const m = raw.match(/^(Error invoking remote method '[^']+': (?:Error: )?)([\s\S]+)$/)
      const inner = m ? m[2] : raw
      const tr = translateMainError(inner, uiLang)
      if (tr !== inner) throw new Error(m ? m[1] + tr : tr)
    }
    throw err
  }
}

const api: MuseMuxApi = {
  getState: () => invoke('state:get'),
  onState: (cb) => {
    const listener = (_event: IpcRendererEvent, state: AppState): void => cb(state)
    ipcRenderer.on('state', listener)
    return () => {
      ipcRenderer.removeListener('state', listener)
    }
  },

  createAccount: (input) => invoke('accounts:create', input),
  updateAccount: (id, input) => invoke('accounts:update', id, input),
  deleteAccount: (id) => invoke('accounts:delete', id),
  undoDeleteAccount: () => invoke('accounts:undoDelete'),
  copyField: (id, field) => invoke('accounts:copy', id, field),
  copyText: (text) => invoke('app:copyText', text),
  getTotp: (id) => invoke('accounts:totp', id),
  clearSession: (id) => invoke('accounts:clearSession', id),
  setAccountPinned: (id, pinned) => invoke('accounts:pin', id, pinned),
  reorderAccounts: (ids) => invoke('accounts:reorder', ids),

  selectAccount: (id) => invoke('view:select', id),
  setBounds: (bounds) => invoke('view:bounds', bounds),
  setSplit: (id) => invoke('view:split', id),
  setSplitRatio: (ratio) => invoke('view:splitRatio', ratio),
  onTrayAction: (cb) => {
    const listener = (_event: IpcRendererEvent, action: string): void => cb(action)
    ipcRenderer.on('tray:action', listener)
    return () => {
      ipcRenderer.removeListener('tray:action', listener)
    }
  },
  batchPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
  setOverlay: (overlay) => invoke('view:overlay', overlay),
  nav: (action) => invoke('view:nav', action),
  goTo: (url) => invoke('view:goto', url),

  checkQuota: (id) => invoke('quota:check', id),
  checkAllQuotas: () => invoke('quota:checkAll'),

  relogin: (id) => invoke('accounts:relogin', id),
  healthCookies: () => invoke('health:cookies'),

  groupStart: (input) => invoke('group:start', input),
  groupCancel: () => invoke('group:cancel'),
  onGroup: (cb) => {
    const listener = (_event: IpcRendererEvent, ev: GroupChatEvent): void => cb(ev)
    ipcRenderer.on('group', listener)
    return () => {
      ipcRenderer.removeListener('group', listener)
    }
  },
  panelRun: (input) => invoke('panel:run', input),
  onPanel: (cb) => {
    const listener = (_event: IpcRendererEvent, ev: Parameters<typeof cb>[0]): void => cb(ev)
    ipcRenderer.on('panel', listener)
    return () => {
      ipcRenderer.removeListener('panel', listener)
    }
  },
  tasteSave: (input) => invoke('taste:save', input),
  tasteDelete: (id) => invoke('taste:delete', id),
  batchPickFiles: () => invoke('batch:pickFiles'),
  batchPickFolder: () => invoke('batch:pickFolder'),
  batchStart: (input) => invoke('batch:start', input),
  batchCancel: () => invoke('batch:cancel'),
  onBatch: (cb) => {
    const listener = (_event: IpcRendererEvent, ev: Parameters<typeof cb>[0]): void => cb(ev)
    ipcRenderer.on('batch', listener)
    return () => {
      ipcRenderer.removeListener('batch', listener)
    }
  },
  panelHistoryList: () => invoke('panelHistory:list'),
  panelHistoryWinner: (entryId, winnerLabel) => invoke('panelHistory:winner', entryId, winnerLabel),
  panelHistoryDelete: (entryId) => invoke('panelHistory:delete', entryId),
  panelHistoryUpdate: (entryId, patch) => invoke('panelHistory:update', entryId, patch),
  tailscaleStatus: () => invoke('tailscale:status'),
  tailscaleServe: (port) => invoke('tailscale:serve', port),
  updaterStatus: () => invoke('updater:status'),
  updaterCheck: () => invoke('updater:check'),
  updaterDownload: () => invoke('updater:download'),
  updaterInstall: () => invoke('updater:install'),
  onUpdater: (cb) => {
    const listener = (_event: IpcRendererEvent, status: Parameters<typeof cb>[0]): void => cb(status)
    ipcRenderer.on('updater', listener)
    return () => {
      ipcRenderer.removeListener('updater', listener)
    }
  },
  onPalette: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('palette', listener)
    return () => {
      ipcRenderer.removeListener('palette', listener)
    }
  },

  updateSettings: (patch) => invoke('settings:update', patch),
  testProxy: (url) => invoke('proxy:test', url),

  openDataDir: () => invoke('app:openDataDir'),
  openExternal: (url) => invoke('app:openExternal', url),

  vaultExport: (passphrase) => invoke('vault:export', passphrase),
  vaultImport: (passphrase) => invoke('vault:import', passphrase),

  gatewayStart: () => invoke('gateway:start'),
  gatewayStop: () => invoke('gateway:stop'),
  gatewayCreateKey: (input) => invoke('gateway:createKey', input),
  gatewayRotateKey: (id) => invoke('gateway:rotateKey', id),
  gatewayCopyKey: (id) => invoke('gateway:copyKey', id),
  gatewayUpdateKey: (id, patch) => invoke('gateway:updateKey', id, patch),
  gatewayDeleteKey: (id) => invoke('gateway:deleteKey', id),
  gatewaySetPort: (port) => invoke('gateway:setPort', port),
  gatewayUpdate: (patch) => invoke('gateway:update', patch),
  gatewayClearThreads: () => invoke('gateway:clearThreads'),
  alertsTest: () => invoke('alerts:test')
}

contextBridge.exposeInMainWorld('musemux', api)
