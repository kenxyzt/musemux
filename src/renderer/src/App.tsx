import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountInput, AppState, CopyResult, NavAction, PublicAccount, QuotaCheckResult } from '../../shared/types'
import { AccountModal } from './components/AccountModal'
import { BatchModal } from './components/BatchModal'
import type { BatchFileInfo } from '../../shared/types'
import { EmptyState } from './components/EmptyState'
import { GroupChatModal } from './components/GroupChatModal'
import { Onboarding } from './components/Onboarding'
import { HistoryModal } from './components/HistoryModal'
import { LogoMark } from './components/Logo'
import { PanelModal } from './components/PanelModal'
import { QuickSwitcher } from './components/QuickSwitcher'
import { ShortcutsModal } from './components/ShortcutsModal'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar, type AccountFilter } from './components/Sidebar'
import { Toasts, type ToastItem } from './components/Toasts'
import { WhatsNew } from './components/WhatsNew'
import { TopBar } from './components/TopBar'
import { formatCode } from './lib'
import { makeT, setLang } from './i18n'

const L = makeT({
  'Menyiapkan vault…': 'Preparing vault…',
  LOKAL: 'LOCAL',
  'Workspace multi-akun Muse': 'Muse multi-account workspace',
  'Gagal copy': 'Copy failed',
  'Email dicopy · {email}': 'Email copied · {email}',
  'Password {label} dicopy': 'Password for {label} copied',
  'Kode 2FA dicopy · {code}': '2FA code copied · {code}',
  'Kuota {label}: {pct}% terpakai': 'Quota {label}: {pct}% used',
  'Kuota {label} kebaca, tapi angka % nggak ketemu — lihat detail di Edit akun': 'Quota {label} read, but no % value found — see details in Edit account',
  'Gagal cek kuota': 'Quota check failed',
  'Selesai cek kuota semua akun': 'Finished checking all account quotas',
  'Sesi {label} dihapus — statusnya jadi belum login': 'Session {label} cleared — now logged out',
  'Akun {label} dihapus': 'Account {label} deleted',
  'Akun {label} dikembalikan': 'Account {label} restored',
  'Nggak bisa di-undo (udah lewat 60 dtk / udah diedit)': "Can't undo anymore (past 60s / account edited)",
  'Gagal undo': 'Undo failed',
  'Perubahan disimpan': 'Changes saved',
  'Akun {label} ditambah': 'Account {label} added'
})

type ModalState = { mode: 'add' } | { mode: 'edit'; accountId: string } | null
type CopyField = 'email' | 'password' | 'totp'

export function App() {
  const [state, setState] = useState<AppState | null>(null)
  // Bahasa UI ngikutin setelan vault (ID default / EN).
  const uiLang: 'id' | 'en' = state?.settings.language === 'en' ? 'en' : 'id'
  setLang(uiLang)
  useEffect(() => {
    document.documentElement.lang = uiLang
  }, [uiLang])
  const uiTheme = state?.settings.theme === 'light' ? 'light' : 'dark'
  const uiAccent = state?.settings.accent ?? 'amber'
  useEffect(() => {
    document.documentElement.dataset.theme = uiTheme
    document.documentElement.dataset.accent = uiAccent
  }, [uiTheme, uiAccent])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<AccountFilter>('all')
  const [modal, setModal] = useState<ModalState>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchSeed, setBatchSeed] = useState<{ files: BatchFileInfo[]; prompt: string; tasteId?: string; judge?: boolean } | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [totp, setTotp] = useState<{ code: string; remaining: number } | null>(null)
  const [wnDismissed, setWnDismissed] = useState(false)
  useEffect(() => {
    if (!state) return
    try {
      if (localStorage.getItem('whatsnew:' + state.settings.appVersion) === '1') setWnDismissed(true)
    } catch {
      /* noop */
    }
  }, [state?.settings.appVersion])
  useEffect(
    () =>
      window.musemux.onTrayAction((action) => {
        if (action === 'panel') setPanelOpen(true)
        else if (action === 'settings') setSettingsOpen(true)
      }),
    []
  )
  const [onboardDone, setOnboardDone] = useState<boolean>(() => {
    try {
      return localStorage.getItem('musemux:onboarded') === '1'
    } catch {
      return false
    }
  })
  const lastRatioRef = useRef(0.5)
  const dismissOnboarding = (): void => {
    try {
      localStorage.setItem('musemux:onboarded', '1')
    } catch {
      /* noop */
    }
    setOnboardDone(true)
  }
  const swapSplit = async (): Promise<void> => {
    if (!state || !state.activeId || !state.splitId) return
    const prev = state.activeId
    const other = state.splitId
    await window.musemux.selectAccount(other)
    await window.musemux.setSplit(prev)
  }

  // Title bar / taskbar: nama akun aktif + brand.
  const activeTitle = state?.accounts.find((a) => a.id === state.activeId)?.label
  useEffect(() => {
    document.title = activeTitle ? `${activeTitle} — MuseMux` : 'MuseMux'
  }, [activeTitle])
  const stageRef = useRef<HTMLDivElement>(null)
  const toastSeq = useRef(0)

  const toast = useCallback((text: string, tone: 'ok' | 'err' = 'ok', action?: { label: string; run(): void }) => {
    const id = ++toastSeq.current
    setToasts((prev) => [...prev.slice(-2), { id, text, tone, action }])
    window.setTimeout(
      () => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      },
      action ? 6500 : 3200
    )
  }, [])

  useEffect(() => {
    let alive = true
    const off = window.musemux.onState((s) => {
      if (alive) setState(s)
    })
    window.musemux
      .getState()
      .then((s) => {
        if (alive) setState(s)
      })
      .catch(() => {})
    return () => {
      alive = false
      off()
    }
  }, [])

  // Kirim posisi stage ke main process → WebContentsView akun aktif ditaruh pas di atas area ini.
  // Depend ke `hasState`: waktu state belum dateng, layar masih "boot" (stage belum ada di DOM).
  const hasState = state !== null
  useEffect(() => {
    if (!hasState) return
    const el = stageRef.current
    if (!el) return
    const send = (): void => {
      const r = el.getBoundingClientRect()
      void window.musemux.setBounds({
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height)
      })
    }
    send()
    const ro = new ResizeObserver(send)
    ro.observe(el)
    window.addEventListener('resize', send)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', send)
    }
  }, [hasState])

  useEffect(() => {
    return window.musemux.onPalette(() => setPaletteOpen((p) => !p))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== '?') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (modal || settingsOpen || groupOpen || panelOpen || batchOpen || historyOpen || paletteOpen) return
      e.preventDefault()
      setShortcutsOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal, settingsOpen, groupOpen, panelOpen, batchOpen, historyOpen, paletteOpen])

  const overlay = modal !== null || settingsOpen || groupOpen || panelOpen || batchOpen || historyOpen || paletteOpen || shortcutsOpen
  useEffect(() => {
    void window.musemux.setOverlay(overlay)
  }, [overlay])

  const accounts = state?.accounts ?? []
  const active = accounts.find((a) => a.id === state?.activeId) ?? null
  const activeId = active?.id ?? null
  const activeHasTotp = active?.hasTotp ?? false

  // Kode 2FA live buat akun aktif. Renderer nggak pernah pegang secret — main process yang ngitung.
  useEffect(() => {
    if (!activeId || !activeHasTotp) {
      setTotp(null)
      return
    }
    let alive = true
    const tick = async (): Promise<void> => {
      const res = await window.musemux.getTotp(activeId).catch(() => null)
      if (alive) setTotp(res && res.ok && res.code ? { code: res.code, remaining: res.remaining ?? 0 } : null)
    }
    void tick()
    const timer = window.setInterval(() => {
      void tick()
    }, 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [activeId, activeHasTotp])

  const selectAccount = useCallback((id: string | null) => {
    void window.musemux.selectAccount(id)
  }, [])

  const copyField = useCallback(
    async (acc: PublicAccount, field: CopyField) => {
      const res = await window.musemux
        .copyField(acc.id, field)
        .catch((err: unknown): CopyResult => ({ ok: false, error: String(err) }))
      if (!res.ok) {
        toast(res.error ?? L('Gagal copy'), 'err')
        return
      }
      if (field === 'email') toast(L('Email dicopy · {email}', { email: acc.email }))
      else if (field === 'password') toast(L('Password {label} dicopy', { label: acc.label }))
      else toast(L('Kode 2FA dicopy · {code}', { code: formatCode(res.text ?? '') }))
    },
    [toast]
  )

  const checkQuota = useCallback(
    async (acc: PublicAccount) => {
      const res = await window.musemux
        .checkQuota(acc.id)
        .catch((err: unknown): QuotaCheckResult => ({ ok: false, error: String(err) }))
      if (res.ok && res.quota) {
        const pct = res.quota.weeklyUsedPct
        if (pct != null) toast(L('Kuota {label}: {pct}% terpakai', { label: acc.label, pct }))
        else toast(L('Kuota {label} kebaca, tapi angka % nggak ketemu — lihat detail di Edit akun', { label: acc.label }))
      } else {
        toast(res.error ?? L('Gagal cek kuota'), 'err')
      }
    },
    [toast]
  )

  const checkAll = useCallback(async () => {
    await window.musemux.checkAllQuotas().catch(() => undefined)
    toast(L('Selesai cek kuota semua akun'))
  }, [toast])

  const clearSession = useCallback(
    async (acc: PublicAccount) => {
      await window.musemux.clearSession(acc.id).catch(() => undefined)
      toast(L('Sesi {label} dihapus — statusnya jadi belum login', { label: acc.label }))
    },
    [toast]
  )

  const removeAccount = useCallback(
    async (acc: PublicAccount) => {
      await window.musemux.deleteAccount(acc.id).catch(() => undefined)
      toast(L('Akun {label} dihapus', { label: acc.label }), 'ok', {
        label: 'Undo',
        run: () => {
          void window.musemux
            .undoDeleteAccount()
            .then((r) => {
              if (r.ok) toast(L('Akun {label} dikembalikan', { label: r.label ?? acc.label }))
              else toast(L('Nggak bisa di-undo (udah lewat 60 dtk / udah diedit)'), 'err')
            })
            .catch(() => toast(L('Gagal undo'), 'err'))
        }
      })
    },
    [toast]
  )

  const openQuotaPage = useCallback(
    async (acc: PublicAccount) => {
      if (state?.activeId !== acc.id) await window.musemux.selectAccount(acc.id).catch(() => undefined)
      await window.musemux.goTo('https://muse.ai/subscriptions').catch(() => undefined)
    },
    [state?.activeId]
  )

  const modalAccount = modal?.mode === 'edit' ? (accounts.find((a) => a.id === modal.accountId) ?? null) : null

  const handleSave = async (input: AccountInput): Promise<void> => {
    if (modal?.mode === 'edit' && modalAccount) {
      await window.musemux.updateAccount(modalAccount.id, input)
      toast(L('Perubahan disimpan'))
    } else {
      const created = await window.musemux.createAccount(input)
      toast(L('Akun {label} ditambah', { label: created.label }))
      void window.musemux.selectAccount(created.id)
    }
  }

  if (!state) {
    return <div className="boot">{L('Menyiapkan vault…')}</div>
  }

  const onNav = (action: NavAction): void => {
    void window.musemux.nav(action)
  }

  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-brand">
          <LogoMark size={18} className="brand-mark" />
          <span className="brand-name">MuseMux</span>
          <span className="brand-tag">{L('LOKAL')}</span>
        </div>
        <div className="titlebar-center">{active ? active.label : L('Workspace multi-akun Muse')}</div>
        <div aria-hidden="true" />
      </header>

      <div className="app-body">
        <Sidebar
          accounts={accounts}
          activeId={state.activeId}
          query={query}
          onQuery={setQuery}
          filter={filter}
          onFilter={setFilter}
          onSelect={selectAccount}
          onAdd={() => setModal({ mode: 'add' })}
          onEdit={(acc) => setModal({ mode: 'edit', accountId: acc.id })}
          onCheckQuota={(acc) => {
            void checkQuota(acc)
          }}
          onCheckAll={() => {
            void checkAll()
          }}
          onOpenQuotaPage={(acc) => {
            void openQuotaPage(acc)
          }}
          onClearSession={(acc) => {
            void clearSession(acc)
          }}
          onDelete={(acc) => {
            void removeAccount(acc)
          }}
          onCopyEmail={(acc) => {
            void copyField(acc, 'email')
          }}
          onTogglePin={(acc) => {
            void window.musemux.setAccountPinned(acc.id, !acc.pinned)
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenGroup={() => setGroupOpen(true)}
          onOpenPanel={() => setPanelOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
          quotaBusy={state.quotaBusy}
          quotaAllRunning={state.quotaAllRunning}
        />

        <main className="main">
          <TopBar
            account={active}
            accounts={accounts}
            splitId={state.splitId ?? null}
            onSplit={(id) => void window.musemux.setSplit(id)}
            onSwapSplit={() => void swapSplit()}
            totp={totp}
            busy={active ? state.quotaBusy.includes(active.id) : false}
            onNav={onNav}
            onCopy={(field) => {
              if (active) void copyField(active, field)
            }}
            onCheckQuota={() => {
              if (active) void checkQuota(active)
            }}
            onOpenQuotaPage={() => {
              if (active) void openQuotaPage(active)
            }}
          />
          <div className="stage" ref={stageRef}>
            {active && state.splitId && (
              <div
                className="split-divider"
                role="separator"
                aria-orientation="vertical"
                title="Drag buat atur lebar split"
                style={{ left: `calc(${(state.splitRatio ?? 0.5) * 100}% - 3px)` }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (e.buttons !== 1) return
                  const r = stageRef.current?.getBoundingClientRect()
                  if (!r || r.width <= 0) return
                  const ratio = Math.min(0.75, Math.max(0.25, (e.clientX - r.left) / r.width))
                  if (Math.abs(ratio - lastRatioRef.current) < 0.008) return
                  lastRatioRef.current = ratio
                  void window.musemux.setSplitRatio(ratio)
                }}
              >
                <span />
              </div>
            )}
            {!active && state.accounts.length === 0 && !onboardDone && (
              <Onboarding
                settings={state.settings}
                onAdd={() => {
                  dismissOnboarding()
                  setModal({ mode: 'add' })
                }}
                onClose={dismissOnboarding}
              />
            )}
            {!active && !(state.accounts.length === 0 && !onboardDone) && (
              <EmptyState
                hasAccounts={accounts.length > 0}
                onAdd={() => setModal({ mode: 'add' })}
                onOpenGroup={() => setGroupOpen(true)}
                onOpenPanel={() => setPanelOpen(true)}
              />
            )}
          </div>
        </main>
      </div>

      {modal && (
        <AccountModal
          key={modal.mode === 'edit' ? modal.accountId : 'add'}
          account={modalAccount}
          defaultProxy={state.settings.defaultProxy}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={state.settings}
          gateway={state.gateway}
          accountCount={accounts.length}
          accounts={accounts}
          onClose={() => setSettingsOpen(false)}
          onToast={toast}
        />
      )}

      {groupOpen && <GroupChatModal accounts={accounts} onClose={() => setGroupOpen(false)} onToast={toast} />}

      {panelOpen && (
        <PanelModal
          accounts={accounts}
          tastes={state.settings.tastes}
          onClose={() => setPanelOpen(false)}
          onToast={toast}
          onOpenBatch={() => {
            setPanelOpen(false)
            setBatchOpen(true)
          }}
          onOpenHistory={() => {
            setPanelOpen(false)
            setHistoryOpen(true)
          }}
        />
      )}

      {batchOpen && (
        <BatchModal
          accounts={accounts}
          tastes={state.settings.tastes}
          seed={batchSeed}
          onClose={() => {
            setBatchOpen(false)
            setBatchSeed(null)
          }}
          onToast={toast}
        />
      )}

      {historyOpen && (
        <HistoryModal
          onClose={() => setHistoryOpen(false)}
          onToast={toast}
          onReplay={(s) => {
            const tid = state.settings.tastes.find((t) => t.name === s.tasteName)?.id ?? ''
            setHistoryOpen(false)
            setBatchSeed({ files: [{ name: s.name, path: s.path, size: 0 }], prompt: s.prompt, tasteId: tid, judge: true })
            setBatchOpen(true)
          }}
        />
      )}

      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}

      {paletteOpen && (
        <QuickSwitcher
          accounts={accounts}
          activeId={state.activeId}
          onPickAccount={(id) => {
            setPaletteOpen(false)
            selectAccount(id)
          }}
          onAdd={() => {
            setPaletteOpen(false)
            setModal({ mode: 'add' })
          }}
          onOpenGroup={() => {
            setPaletteOpen(false)
            setGroupOpen(true)
          }}
          onOpenPanel={() => {
            setPaletteOpen(false)
            setPanelOpen(true)
          }}
          onOpenBatch={() => {
            setPaletteOpen(false)
            setBatchOpen(true)
          }}
          onOpenHistory={() => {
            setPaletteOpen(false)
            setHistoryOpen(true)
          }}
          onOpenSettings={() => {
            setPaletteOpen(false)
            setSettingsOpen(true)
          }}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {state && !wnDismissed && accounts.length > 0 && (
        <WhatsNew
          version={state.settings.appVersion}
          onClose={() => {
            try {
              localStorage.setItem('whatsnew:' + state.settings.appVersion, '1')
            } catch {
              /* noop */
            }
            setWnDismissed(true)
          }}
        />
      )}
      <Toasts toasts={toasts} />
    </div>
  )
}
