import { app, ipcMain, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdaterStatus } from '../shared/types'

let getWinFn: (() => BrowserWindow | null) | null = null
let current: UpdaterStatus = {
  state: 'idle',
  currentVersion: app.getVersion(),
  packaged: app.isPackaged,
  version: null,
  percent: null,
  transferred: null,
  total: null,
  message: null
}

function emit(patch: Partial<UpdaterStatus>): void {
  current = { ...current, ...patch, currentVersion: app.getVersion(), packaged: app.isPackaged }
  try {
    getWinFn?.()?.webContents.send('updater', current)
  } catch {
    /* optional */
  }
}

/** Auto-update lewat GitHub Releases (electron-updater). Aman: no-op di dev / non-installer. */
export function registerUpdater(getWin: () => BrowserWindow | null): void {
  getWinFn = getWin
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  try {
    autoUpdater.allowPrerelease = false
    autoUpdater.allowDowngrade = false
  } catch {
    /* noop */
  }

  autoUpdater.on('checking-for-update', () => emit({ state: 'checking', message: null }))
  autoUpdater.on('update-available', (info) =>
    emit({ state: 'available', version: info?.version ?? null, percent: null, transferred: null, total: null, message: null })
  )
  autoUpdater.on('update-not-available', (info) => emit({ state: 'not-available', version: info?.version ?? null, message: null }))
  autoUpdater.on('download-progress', (p) =>
    emit({ state: 'downloading', percent: Math.round(Number(p?.percent) || 0), transferred: p?.transferred ?? null, total: p?.total ?? null, message: null })
  )
  autoUpdater.on('update-downloaded', (info) => emit({ state: 'downloaded', version: info?.version ?? null, percent: 100, message: null }))
  autoUpdater.on('error', (err) => emit({ state: 'error', message: err instanceof Error ? err.message : String(err) }))

  ipcMain.handle('updater:status', async (): Promise<UpdaterStatus> => ({ ...current, currentVersion: app.getVersion(), packaged: app.isPackaged }))

  ipcMain.handle('updater:check', async (): Promise<UpdaterStatus> => {
    if (!app.isPackaged) return { ...current, state: 'dev-only', packaged: false, currentVersion: app.getVersion(), message: null }
    emit({ state: 'checking', message: null })
    try {
      await autoUpdater.checkForUpdates()
    } catch (err) {
      emit({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    }
    return current
  })

  ipcMain.handle('updater:download', async (): Promise<UpdaterStatus> => {
    if (!app.isPackaged) return { ...current, state: 'dev-only', packaged: false, currentVersion: app.getVersion() }
    try {
      emit({ state: 'downloading', percent: 0 })
      await autoUpdater.downloadUpdate()
    } catch (err) {
      emit({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    }
    return current
  })

  ipcMain.handle('updater:install', async (): Promise<{ ok: boolean }> => {
    if (!app.isPackaged || current.state !== 'downloaded') return { ok: false }
    setImmediate(() => {
      try {
        autoUpdater.quitAndInstall(false, true)
      } catch {
        /* noop */
      }
    })
    return { ok: true }
  })

  // Cek otomatis sekali beberapa detik setelah start (cuma di app hasil installer).
  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {})
    }, 6000)
  }
}
