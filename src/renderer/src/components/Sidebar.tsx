import { useState } from 'react'
import type { PublicAccount } from '../../../shared/types'
import { makeT } from '../i18n'
import { avgQuotaPct } from '../lib'
import { AccountCard } from './AccountCard'
import { Icon } from './icons'

const L = makeT({
  AKUN: 'ACCOUNTS',
  Tambah: 'Add',
  'Cari nama, email, tag…': 'Search name, email, tag…',
  'Cari akun': 'Search accounts',
  'Hapus pencarian': 'Clear search',
  'Filter akun': 'Account filter',
  Semua: 'All',
  Login: 'Logged in',
  Belum: 'Logged out',
  'Belum ada akun.': 'No accounts yet.',
  'Klik Tambah buat masukin akun Muse pertama lu.': 'Click Add to add your first Muse account.',
  'Nggak ada akun yang cocok.': 'No matching accounts.',
  'Daftar akun': 'Account list',
  'Jumlah akun yang udah login dan rata-rata kuota mingguan yang kebaca': 'Logged-in accounts and average weekly quota read so far',
  'login': 'logged in',
  'rata-rata {pct}%': 'avg {pct}%',
  'Mengecek semua…': 'Checking all…',
  'Cek semua kuota': 'Check all quotas',
  'Ruang grup': 'Group chat',
  'Ruang grup — diskusi antar akun Muse': 'Group chat — discussion between Muse accounts',
  'Panel — 1 prompt ke beberapa akun, bandingin jawaban': 'Panel — 1 prompt to several accounts, compare answers',
  Pengaturan: 'Settings',
  'Quick switcher — Ctrl+K (cari akun / aksi)': 'Quick switcher — Ctrl+K (find account / action)'
})

export type AccountFilter = 'all' | 'in' | 'out'

export interface SidebarProps {
  accounts: PublicAccount[]
  activeId: string | null
  query: string
  onQuery(value: string): void
  filter: AccountFilter
  onFilter(value: AccountFilter): void
  onSelect(id: string): void
  onAdd(): void
  onEdit(account: PublicAccount): void
  onCheckQuota(account: PublicAccount): void
  onCheckAll(): void
  onOpenQuotaPage(account: PublicAccount): void
  onClearSession(account: PublicAccount): void
  onDelete(account: PublicAccount): void
  onCopyEmail(account: PublicAccount): void
  onTogglePin(account: PublicAccount): void
  onOpenSettings(): void
  onOpenGroup(): void
  onOpenPanel(): void
  onOpenPalette(): void
  quotaBusy: string[]
  quotaAllRunning: boolean
}

export function Sidebar(props: SidebarProps) {
  const { accounts, activeId, query, filter } = props
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const loggedIn = accounts.filter((a) => a.runtime.loggedIn).length
  const out = accounts.length - loggedIn
  const q = query.trim().toLowerCase()
  const visible = accounts.filter((a) => {
    if (filter === 'in' && !a.runtime.loggedIn) return false
    if (filter === 'out' && a.runtime.loggedIn) return false
    if (!q) return true
    return [a.label, a.email, ...(a.tags ?? [])].some((s) => s.toLowerCase().includes(q))
  })
  // Yang disematkan (pinned) selalu di atas; sisanya ikut urutan vault (bisa di-drag).
  const ordered = [...visible].sort((a, b) => Number(b.pinned) - Number(a.pinned))
  const canReorder = filter === 'all' && q === ''
  const avg = avgQuotaPct(accounts.map((a) => a.quota?.weeklyUsedPct))

  const handleDrop = (targetId: string): void => {
    const fromId = dragId
    setDragId(null)
    setOverId(null)
    if (!fromId || fromId === targetId) return
    const ids = ordered.map((a) => a.id)
    const from = ids.indexOf(fromId)
    const to = ids.indexOf(targetId)
    if (from < 0 || to < 0) return
    ids.splice(from, 1)
    ids.splice(to, 0, fromId)
    const rest = accounts.map((a) => a.id).filter((id) => !ids.includes(id))
    void window.musemux.reorderAccounts([...ids, ...rest])
  }

  return (
    <aside className="sidebar" aria-label={L('Daftar akun')}>
      <div className="side-head">
        <div className="side-head-row">
          <h1 className="side-title">
            {L('AKUN')} <span className="count">{accounts.length}</span>
          </h1>
          <button type="button" className="btn btn-primary btn-sm" onClick={props.onAdd}>
            <Icon name="plus" size={13} /> {L('Tambah')}
          </button>
        </div>

        <div className="search">
          <Icon name="search" size={14} />
          <input
            value={query}
            onChange={(e) => props.onQuery(e.target.value)}
            placeholder={L('Cari nama, email, tag…')}
            spellCheck={false}
            aria-label={L('Cari akun')}
          />
          {query !== '' && (
            <button type="button" className="search-clear" onClick={() => props.onQuery('')} aria-label={L('Hapus pencarian')}>
              <Icon name="x" size={11} />
            </button>
          )}
        </div>

        <div className="seg" role="group" aria-label={L('Filter akun')}>
          <button type="button" aria-pressed={filter === 'all'} onClick={() => props.onFilter('all')}>
            {L('Semua')} <b>{accounts.length}</b>
          </button>
          <button type="button" aria-pressed={filter === 'in'} onClick={() => props.onFilter('in')}>
            {L('Login')} <b>{loggedIn}</b>
          </button>
          <button type="button" aria-pressed={filter === 'out'} onClick={() => props.onFilter('out')}>
            {L('Belum')} <b>{out}</b>
          </button>
        </div>
      </div>

      <div className="side-list">
        {accounts.length === 0 && (
          <div className="side-empty">
            <p>{L('Belum ada akun.')}</p>
            <p className="muted">{L('Klik Tambah buat masukin akun Muse pertama lu.')}</p>
          </div>
        )}
        {accounts.length > 0 && visible.length === 0 && (
          <div className="side-empty">
            <p className="muted">{L('Nggak ada akun yang cocok.')}</p>
          </div>
        )}
        {ordered.map((acc) => (
          <div
            key={acc.id}
            className={`side-item ${dragId === acc.id ? 'is-dragging' : ''} ${overId === acc.id && dragId !== acc.id ? 'is-over' : ''}`}
            draggable={canReorder}
            onDragStart={(e) => {
              if (!canReorder) return
              setDragId(acc.id)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', acc.id)
            }}
            onDragEnd={() => {
              setDragId(null)
              setOverId(null)
            }}
            onDragOver={(e) => {
              if (!canReorder || !dragId || dragId === acc.id) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (overId !== acc.id) setOverId(acc.id)
            }}
            onDragLeave={() => {
              if (overId === acc.id) setOverId(null)
            }}
            onDrop={(e) => {
              if (!canReorder) return
              e.preventDefault()
              handleDrop(acc.id)
            }}
          >
            <AccountCard
              account={acc}
              active={acc.id === activeId}
              busy={props.quotaBusy.includes(acc.id)}
              onSelect={() => props.onSelect(acc.id)}
              onEdit={() => props.onEdit(acc)}
              onCheckQuota={() => props.onCheckQuota(acc)}
              onOpenQuotaPage={() => props.onOpenQuotaPage(acc)}
              onClearSession={() => props.onClearSession(acc)}
              onDelete={() => props.onDelete(acc)}
              onCopyEmail={() => props.onCopyEmail(acc)}
              onTogglePin={() => props.onTogglePin(acc)}
            />
          </div>
        ))}
      </div>

      <footer className="side-foot">
        <div className="side-stats" title={L('Jumlah akun yang udah login dan rata-rata kuota mingguan yang kebaca')}>
          <span className="dot dot-ok" aria-hidden="true" />
          <span>
            {loggedIn}/{accounts.length} {L('login')}
          </span>
          {avg != null && (
            <>
              <span className="sep">·</span>
              <span>{L('rata-rata {pct}%', { pct: avg })}</span>
            </>
          )}
        </div>
        <div className="side-foot-row">
          <button
            type="button"
            className="btn btn-ghost btn-sm side-checkall"
            onClick={props.onCheckAll}
            disabled={props.quotaAllRunning || accounts.length === 0}
          >
            <Icon name="activity" size={13} /> {props.quotaAllRunning ? L('Mengecek semua…') : L('Cek semua kuota')}
          </button>
          <button
            type="button"
            className="iconbtn"
            onClick={props.onOpenPalette}
            aria-label="Quick switcher (Ctrl+K)"
            title={L('Quick switcher — Ctrl+K (cari akun / aksi)')}
          >
            <Icon name="search" size={15} />
          </button>
          <button
            type="button"
            className="iconbtn"
            onClick={props.onOpenGroup}
            aria-label={L('Ruang grup')}
            title={L('Ruang grup — diskusi antar akun Muse')}
          >
            <Icon name="chat" size={16} />
          </button>
          <button
            type="button"
            className="iconbtn"
            onClick={props.onOpenPanel}
            aria-label="Panel Best-of-N"
            title={L('Panel — 1 prompt ke beberapa akun, bandingin jawaban')}
          >
            <Icon name="columns" size={16} />
          </button>
          <button type="button" className="iconbtn" onClick={props.onOpenSettings} aria-label={L('Pengaturan')}>
            <Icon name="sliders" size={16} />
          </button>
        </div>
      </footer>
    </aside>
  )
}
