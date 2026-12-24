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
  PanelEvent,
  PanelHistoryEntry,
  PanelResult,
  PanelRunInput,
  TailscaleStatus,
  UpdaterStatus,
  ProxyTestResult,
  PublicAccount,
  PublicSettings,
  QuotaCheckResult,
  ReloginResult,
  TasteInput,
  TotpResult,
  VaultExportResult,
  VaultImportResult,
  ViewBounds
} from './types'

export interface MuseMuxApi {
  getState(): Promise<AppState>
  onState(cb: (state: AppState) => void): () => void

  createAccount(input: AccountInput): Promise<PublicAccount>
  updateAccount(id: string, input: AccountInput): Promise<PublicAccount>
  deleteAccount(id: string): Promise<void>
  undoDeleteAccount(): Promise<{ ok: boolean; label?: string }>
  copyField(id: string, field: CopyField): Promise<CopyResult>
  copyText(text: string): Promise<{ ok: boolean }>
  getTotp(id: string): Promise<TotpResult>
  clearSession(id: string): Promise<void>
  setAccountPinned(id: string, pinned: boolean): Promise<void>
  reorderAccounts(ids: string[]): Promise<void>

  selectAccount(id: string | null): Promise<void>
  setBounds(bounds: ViewBounds): Promise<void>
  setSplit(id: string | null): Promise<string | null>
  setSplitRatio(ratio: number): Promise<number>
  /** Path absolut file hasil drag-drop (Electron webUtils), '' kalau bukan file lokal. */
  batchPathForFile(file: File): string
  setOverlay(overlay: boolean): Promise<void>
  nav(action: NavAction): Promise<void>
  goTo(url: string): Promise<void>

  checkQuota(id: string): Promise<QuotaCheckResult>
  checkAllQuotas(): Promise<void>
  relogin(id: string): Promise<ReloginResult>
  healthCookies(): Promise<Record<string, { has: boolean; expiresAt: number | null }>>

  groupStart(input: GroupChatStartInput): Promise<GroupChatResult>
  groupCancel(): Promise<{ ok: boolean }>
  onGroup(cb: (ev: GroupChatEvent) => void): () => void
  panelRun(input: PanelRunInput): Promise<PanelResult>
  onPanel(cb: (ev: PanelEvent) => void): () => void

  /** Batch scene: banyak gambar dikritik berurutan (Panel + Juri per gambar). */
  batchPickFiles(): Promise<{ files: BatchFileInfo[] }>
  batchPickFolder(): Promise<{ files: BatchFileInfo[] }>
  batchStart(input: BatchStartInput): Promise<{ scenes: BatchSceneResult[]; aborted: boolean }>
  batchCancel(): Promise<{ ok: boolean }>
  onBatch(cb: (ev: BatchEvent) => void): () => void

  /** Arsip Panel & pemenang manual (leaderboard dihitung dari sini). */
  panelHistoryList(): Promise<PanelHistoryEntry[]>
  panelHistoryWinner(entryId: string, winnerLabel: string | null): Promise<PanelHistoryEntry[]>
  panelHistoryDelete(entryId: string): Promise<PanelHistoryEntry[]>
  panelHistoryUpdate(entryId: string, patch: { favorite?: boolean; note?: string | null }): Promise<PanelHistoryEntry[]>

  /** preset taste (system prompt bernama) */
  tasteSave(input: TasteInput): Promise<PublicSettings>
  tasteDelete(id: string): Promise<PublicSettings>

  /** Ctrl+K dari main process (termasuk waktu fokus di view akun) → toggle quick switcher. */
  onPalette(cb: () => void): () => void

  updateSettings(patch: { defaultProxy?: string; autoQuotaEnabled?: boolean; autoQuotaHours?: number; desktopNotifications?: boolean; language?: 'id' | 'en'; theme?: 'dark' | 'light'; accent?: 'amber' | 'blue' | 'violet' | 'emerald' | 'rose'; launchAtLogin?: boolean; closeToTray?: boolean }): Promise<PublicSettings>
  onTrayAction(cb: (action: string) => void): () => void
  testProxy(url: string): Promise<ProxyTestResult>

  openDataDir(): Promise<void>
  openExternal(url: string): Promise<void>

  vaultExport(passphrase: string): Promise<VaultExportResult>
  vaultImport(passphrase: string): Promise<VaultImportResult>

  gatewayStart(): Promise<GatewayPublic>
  gatewayStop(): Promise<GatewayPublic>
  gatewayCreateKey(input: GatewayKeyInput): Promise<GatewayKeyCreated>
  gatewayRotateKey(id: string): Promise<GatewayKeyCreated>
  gatewayCopyKey(id: string): Promise<CopyResult>
  gatewayUpdateKey(id: string, patch: { label?: string; hourlyLimit?: number; dailyLimit?: number; accountId?: string | null }): Promise<GatewayPublic>
  gatewayDeleteKey(id: string): Promise<GatewayPublic>
  gatewaySetPort(port: number): Promise<GatewayPublic>
  gatewayUpdate(patch: GatewayUpdatePatch): Promise<GatewayPublic>
  gatewayClearThreads(): Promise<{ cleared: number }>
  alertsTest(): Promise<AlertTestResult>

  /** Wizard Tailscale: status & aktifkan serve gateway ke tailnet. */
  tailscaleStatus(): Promise<TailscaleStatus>
  tailscaleServe(port?: number): Promise<TailscaleStatus>

  /** Auto-update via GitHub Releases. */
  updaterStatus(): Promise<UpdaterStatus>
  updaterCheck(): Promise<UpdaterStatus>
  updaterDownload(): Promise<UpdaterStatus>
  updaterInstall(): Promise<{ ok: boolean }>
  onUpdater(cb: (status: UpdaterStatus) => void): () => void
}
