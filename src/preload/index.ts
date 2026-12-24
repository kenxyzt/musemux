import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { MuseMuxApi } from '../shared/api'
import type { AppState, GroupChatEvent } from '../shared/types'

const api: MuseMuxApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (cb) => {
    const listener = (_event: IpcRendererEvent, state: AppState): void => cb(state)
    ipcRenderer.on('state', listener)
    return () => {
      ipcRenderer.removeListener('state', listener)
    }
  },

  createAccount: (input) => ipcRenderer.invoke('accounts:create', input),
  updateAccount: (id, input) => ipcRenderer.invoke('accounts:update', id, input),
  deleteAccount: (id) => ipcRenderer.invoke('accounts:delete', id),
  undoDeleteAccount: () => ipcRenderer.invoke('accounts:undoDelete'),
  copyField: (id, field) => ipcRenderer.invoke('accounts:copy', id, field),
  copyText: (text) => ipcRenderer.invoke('app:copyText', text),
  getTotp: (id) => ipcRenderer.invoke('accounts:totp', id),
  clearSession: (id) => ipcRenderer.invoke('accounts:clearSession', id),
  setAccountPinned: (id, pinned) => ipcRenderer.invoke('accounts:pin', id, pinned),
  reorderAccounts: (ids) => ipcRenderer.invoke('accounts:reorder', ids),

  selectAccount: (id) => ipcRenderer.invoke('view:select', id),
  setBounds: (bounds) => ipcRenderer.invoke('view:bounds', bounds),
  setOverlay: (overlay) => ipcRenderer.invoke('view:overlay', overlay),
  nav: (action) => ipcRenderer.invoke('view:nav', action),
  goTo: (url) => ipcRenderer.invoke('view:goto', url),

  checkQuota: (id) => ipcRenderer.invoke('quota:check', id),
  checkAllQuotas: () => ipcRenderer.invoke('quota:checkAll'),

  relogin: (id) => ipcRenderer.invoke('accounts:relogin', id),
  healthCookies: () => ipcRenderer.invoke('health:cookies'),

  groupStart: (input) => ipcRenderer.invoke('group:start', input),
  groupCancel: () => ipcRenderer.invoke('group:cancel'),
  onGroup: (cb) => {
    const listener = (_event: IpcRendererEvent, ev: GroupChatEvent): void => cb(ev)
    ipcRenderer.on('group', listener)
    return () => {
      ipcRenderer.removeListener('group', listener)
    }
  },
  panelRun: (input) => ipcRenderer.invoke('panel:run', input),
  onPanel: (cb) => {
    const listener = (_event: IpcRendererEvent, ev: Parameters<typeof cb>[0]): void => cb(ev)
    ipcRenderer.on('panel', listener)
    return () => {
      ipcRenderer.removeListener('panel', listener)
    }
  },
  tasteSave: (input) => ipcRenderer.invoke('taste:save', input),
  tasteDelete: (id) => ipcRenderer.invoke('taste:delete', id),
  batchPickFiles: () => ipcRenderer.invoke('batch:pickFiles'),
  batchPickFolder: () => ipcRenderer.invoke('batch:pickFolder'),
  batchStart: (input) => ipcRenderer.invoke('batch:start', input),
  batchCancel: () => ipcRenderer.invoke('batch:cancel'),
  onBatch: (cb) => {
    const listener = (_event: IpcRendererEvent, ev: Parameters<typeof cb>[0]): void => cb(ev)
    ipcRenderer.on('batch', listener)
    return () => {
      ipcRenderer.removeListener('batch', listener)
    }
  },
  panelHistoryList: () => ipcRenderer.invoke('panelHistory:list'),
  panelHistoryWinner: (entryId, winnerLabel) => ipcRenderer.invoke('panelHistory:winner', entryId, winnerLabel),
  panelHistoryDelete: (entryId) => ipcRenderer.invoke('panelHistory:delete', entryId),
  onPalette: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('palette', listener)
    return () => {
      ipcRenderer.removeListener('palette', listener)
    }
  },

  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  testProxy: (url) => ipcRenderer.invoke('proxy:test', url),

  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),

  vaultExport: (passphrase) => ipcRenderer.invoke('vault:export', passphrase),
  vaultImport: (passphrase) => ipcRenderer.invoke('vault:import', passphrase),

  gatewayStart: () => ipcRenderer.invoke('gateway:start'),
  gatewayStop: () => ipcRenderer.invoke('gateway:stop'),
  gatewayCreateKey: (input) => ipcRenderer.invoke('gateway:createKey', input),
  gatewayRotateKey: (id) => ipcRenderer.invoke('gateway:rotateKey', id),
  gatewayCopyKey: (id) => ipcRenderer.invoke('gateway:copyKey', id),
  gatewayUpdateKey: (id, patch) => ipcRenderer.invoke('gateway:updateKey', id, patch),
  gatewayDeleteKey: (id) => ipcRenderer.invoke('gateway:deleteKey', id),
  gatewaySetPort: (port) => ipcRenderer.invoke('gateway:setPort', port),
  gatewayUpdate: (patch) => ipcRenderer.invoke('gateway:update', patch),
  gatewayClearThreads: () => ipcRenderer.invoke('gateway:clearThreads'),
  alertsTest: () => ipcRenderer.invoke('alerts:test')
}

contextBridge.exposeInMainWorld('musemux', api)
