import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { PublicAccount } from '../../../shared/types'
import { makeT } from '../i18n'
import { hueFor, shortReset } from '../lib'
import { Icon } from './icons'
import { MuseAvatar } from './MuseAvatar'

const L = makeT({
  'Mengecek kuota…': 'Checking quota…',
  'Kuota belum kebaca': 'Quota not read yet',
  'Kuota belum dicek': 'Quota not checked yet',
  'Belum login': 'Not logged in',
  'Disematkan di atas': 'Pinned to top',
  Disematkan: 'Pinned',
  'Udah login': 'Logged in',
  'Menu {label}': 'Menu {label}',
  'Lepas sematan': 'Unpin',
  'Sematkan ke atas': 'Pin to top',
  'Edit akun': 'Edit account',
  'Lagi ngecek kuota…': 'Checking quota…',
  'Cek kuota sekarang': 'Check quota now',
  'Copy email': 'Copy email',
  'Buka halaman kuota': 'Open quota page',
  'Hapus sesi (logout)': 'Clear session (logout)',
  'Yakin? Klik lagi buat hapus': 'Sure? Click again to delete',
  'Hapus akun': 'Delete account'
})

export interface AccountCardProps {
  account: PublicAccount
  active: boolean
  busy: boolean
  onSelect(): void
  onEdit(): void
  onCheckQuota(): void
  onOpenQuotaPage(): void
  onClearSession(): void
  onDelete(): void
  onCopyEmail(): void
  onTogglePin(): void
}

interface MenuPos {
  top: number
  left: number
}

const MENU_W = 224
const MENU_H = 318

export function AccountCard(props: AccountCardProps) {
  const { account, active, busy } = props
  const [menu, setMenu] = useState<MenuPos | null>(null)
  const [armed, setArmed] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return
      setMenu(null)
      setArmed(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setMenu(null)
        setArmed(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const toggleMenu = (e: ReactMouseEvent): void => {
    e.stopPropagation()
    if (menu) {
      setMenu(null)
      return
    }
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    setMenu({
      top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - MENU_H - 8)),
      left: Math.max(8, Math.min(r.left - MENU_W + r.width, window.innerWidth - MENU_W - 8))
    })
    setArmed(false)
  }

  const run = (fn: () => void) => (e: ReactMouseEvent): void => {
    e.stopPropagation()
    setMenu(null)
    setArmed(false)
    fn()
  }

  const loggedIn = account.runtime.loggedIn
  const pct = account.quota?.weeklyUsedPct ?? null
  const hue = hueFor(account.id)
  const reset = shortReset(account.quota?.resetText)
  const sparkPts = (account.quotaHistory ?? []).slice(-24)
  const sparkEl =
    pct != null && sparkPts.length >= 2 ? (
      <svg className="acct-spark" viewBox="0 0 38 12" preserveAspectRatio="none" aria-hidden="true">
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={sparkPts
            .map((pt, i) => {
              const v = Math.max(0, Math.min(100, pt.pct ?? 0))
              return `${((i / (sparkPts.length - 1)) * 36 + 1).toFixed(1)},${(11 - (v / 100) * 10).toFixed(1)}`
            })
            .join(' ')}
        />
      </svg>
    ) : null

  let statusLine
  if (pct != null) {
    statusLine = (
      <>
        <span className={`bar ${busy ? 'is-busy' : ''}`}>
          <span className={`bar-fill ${pct >= 85 ? 'is-bad' : ''}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="acct-quota-text">
          {pct}%{reset ? ` · ${reset}` : ''}
        </span>
        {sparkEl}
      </>
    )
  } else if (busy) {
    statusLine = <span className="acct-status muted">{L('Mengecek kuota…')}</span>
  } else if (loggedIn) {
    statusLine = (
      <span className="acct-status muted" title={account.quota?.error ?? undefined}>
        {account.quota?.error ? L('Kuota belum kebaca') : L('Kuota belum dicek')}
      </span>
    )
  } else {
    statusLine = <span className="acct-status">{L('Belum login')}</span>
  }

  return (
    <div className={`acct ${active ? 'is-active' : ''}`}>
      <button
        type="button"
        className="acct-hit"
        onClick={props.onSelect}
        aria-current={active ? 'true' : undefined}
      >
        <MuseAvatar hue={hue} className="acct-avatar" />
        <span className="acct-main">
          <span className="acct-top">
            <span className="acct-label">{account.label}</span>
            {account.pinned && (
              <span className="acct-pin" title={L('Disematkan di atas')} aria-label={L('Disematkan')}>
                <Icon name="pin" size={11} />
              </span>
            )}
            {loggedIn && <span className="dot dot-ok" aria-label={L('Udah login')} />}
          </span>
          <span className="acct-email" title={account.email}>
            {account.email}
          </span>
          <span className="acct-quota">{statusLine}</span>
        </span>
      </button>

      <button
        ref={btnRef}
        type="button"
        className="iconbtn acct-menu-btn"
        aria-label={L('Menu {label}', { label: account.label })}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={toggleMenu}
      >
        <Icon name="more-vertical" size={16} />
      </button>

      {menu && (
        <div ref={menuRef} className="menu" role="menu" style={{ top: menu.top, left: menu.left }}>
          <button type="button" role="menuitem" onClick={run(props.onTogglePin)}>
            <Icon name="pin" size={14} /> {account.pinned ? L('Lepas sematan') : L('Sematkan ke atas')}
          </button>
          <button type="button" role="menuitem" onClick={run(props.onEdit)}>
            <Icon name="sliders" size={14} /> {L('Edit akun')}
          </button>
          <button type="button" role="menuitem" onClick={run(props.onCheckQuota)} disabled={busy}>
            <Icon name="activity" size={14} /> {busy ? L('Lagi ngecek kuota…') : L('Cek kuota sekarang')}
          </button>
          <button type="button" role="menuitem" onClick={run(props.onCopyEmail)}>
            <Icon name="copy" size={14} /> {L('Copy email')}
          </button>
          <button type="button" role="menuitem" onClick={run(props.onOpenQuotaPage)}>
            <Icon name="external-link" size={14} /> {L('Buka halaman kuota')}
          </button>
          <hr />
          <button type="button" role="menuitem" onClick={run(props.onClearSession)}>
            <Icon name="log-out" size={14} /> {L('Hapus sesi (logout)')}
          </button>
          {armed ? (
            <button type="button" role="menuitem" className="danger" onClick={run(props.onDelete)}>
              <Icon name="trash-2" size={14} /> {L('Yakin? Klik lagi buat hapus')}
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={(e) => {
                e.stopPropagation()
                setArmed(true)
              }}
            >
              <Icon name="trash-2" size={14} /> {L('Hapus akun')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
