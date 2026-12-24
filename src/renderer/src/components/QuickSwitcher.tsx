import { useEffect, useMemo, useRef, useState } from 'react'
import type { PublicAccount } from '../../../shared/types'
import { makeT } from '../i18n'
import { hueFor } from '../lib'
import { Icon } from './icons'
import { MuseAvatar } from './MuseAvatar'

const L = makeT({
  aktif: 'active',
  buka: 'open',
  'Tambah akun baru': 'Add new account',
  'Bikin akun Muse baru di vault': 'Create a new Muse account in the vault',
  'Buka Ruang Grup': 'Open Group Chat',
  'Diskusi bergiliran antar akun Muse': 'Turn-based discussion between Muse accounts',
  'Buka Panel (Best-of-N)': 'Open Panel (Best-of-N)',
  '1 prompt + gambar → beberapa akun, bandingin jawaban': '1 prompt + image → several accounts, compare answers',
  'Buka Batch scene': 'Open Batch scenes',
  'Banyak gambar dikritik berurutan (Panel + Juri per gambar)': 'Many images critiqued in sequence (Panel + Judge per image)',
  'Riwayat Panel & leaderboard': 'Panel history & leaderboard',
  'Arsip hasil Panel/Batch, pilih pemenang, leaderboard akun': 'Panel/Batch archive, pick winners, account leaderboard',
  'Buka Pengaturan': 'Open Settings',
  'Proxy, gateway, kunci API, backup': 'Proxy, gateway, API keys, backup',
  'Cari akun… atau aksi (tambah, ruang grup, pengaturan)': 'Search accounts… or actions (add, group chat, settings)',
  'Cari akun atau aksi': 'Search accounts or actions',
  Hasil: 'Results',
  'Nggak ada yang cocok sama “{q}”.': 'Nothing matches “{q}”.',
  'belum login': 'not logged in',
  aksi: 'action',
  pilih: 'select',
  'tutup/buka': 'toggle'
})

interface QuickSwitcherProps {
  accounts: PublicAccount[]
  activeId: string | null
  onPickAccount(id: string): void
  onAdd(): void
  onOpenGroup(): void
  onOpenPanel(): void
  onOpenBatch(): void
  onOpenHistory(): void
  onOpenSettings(): void
  onClose(): void
}

type Item =
  | { key: string; kind: 'account'; label: string; sub: string; hint: string; hue: number; logged: boolean; run(): void }
  | { key: string; kind: 'command'; label: string; sub: string; icon: 'plus' | 'chat' | 'columns' | 'sliders' | 'stack' | 'history'; run(): void }

/** Quick switcher (Ctrl+K) — cari akun & aksi cepet. Panah atas/bawah, Enter, Esc. */
export function QuickSwitcher({ accounts, activeId, onPickAccount, onAdd, onOpenGroup, onOpenPanel, onOpenBatch, onOpenHistory, onOpenSettings, onClose }: QuickSwitcherProps) {
  const [query, setQuery] = useState('')
  const [idx, setIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])
  useEffect(() => {
    setIdx(0)
  }, [query])

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase()
    const accs: Item[] = accounts
      .filter((a) => !q || `${a.label} ${a.email} ${a.tags.join(' ')}`.toLowerCase().includes(q))
      .map((a) => ({
        key: `acc:${a.id}`,
        kind: 'account' as const,
        label: a.label,
        sub: a.email,
        hint: a.id === activeId ? L('aktif') : L('buka'),
        hue: hueFor(a.id),
        logged: a.runtime.loggedIn,
        run: () => onPickAccount(a.id)
      }))
    const cmds: Item[] = (
      [
        { key: 'cmd:add', label: L('Tambah akun baru'), sub: L('Bikin akun Muse baru di vault'), icon: 'plus' as const, run: onAdd },
        { key: 'cmd:group', label: L('Buka Ruang Grup'), sub: L('Diskusi bergiliran antar akun Muse'), icon: 'chat' as const, run: onOpenGroup },
        { key: 'cmd:panel', label: L('Buka Panel (Best-of-N)'), sub: L('1 prompt + gambar → beberapa akun, bandingin jawaban'), icon: 'columns' as const, run: onOpenPanel },
        { key: 'cmd:batch', label: L('Buka Batch scene'), sub: L('Banyak gambar dikritik berurutan (Panel + Juri per gambar)'), icon: 'stack' as const, run: onOpenBatch },
        { key: 'cmd:history', label: L('Riwayat Panel & leaderboard'), sub: L('Arsip hasil Panel/Batch, pilih pemenang, leaderboard akun'), icon: 'history' as const, run: onOpenHistory },
        { key: 'cmd:settings', label: L('Buka Pengaturan'), sub: L('Proxy, gateway, kunci API, backup'), icon: 'sliders' as const, run: onOpenSettings }
      ] as const
    )
      .filter((c) => !q || `${c.label} ${c.sub}`.toLowerCase().includes(q))
      .map((c) => ({ key: c.key, kind: 'command' as const, label: c.label, sub: c.sub, icon: c.icon, run: c.run }))
    return [...accs, ...cmds]
  }, [accounts, activeId, query, onPickAccount, onAdd, onOpenGroup, onOpenPanel, onOpenBatch, onOpenHistory, onOpenSettings])

  const active = Math.min(idx, Math.max(0, items.length - 1))

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const run = (item: Item | undefined): void => {
    if (!item) return
    onClose()
    item.run()
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIdx((i) => (items.length ? (i + 1) % items.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(items[active])
    }
  }

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Quick switcher" onKeyDown={onKeyDown}>
        <div className="palette-input-row">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={L('Cari akun… atau aksi (tambah, ruang grup, pengaturan)')}
            spellCheck={false}
            aria-label={L('Cari akun atau aksi')}
          />
          <kbd className="kbd">Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox" aria-label={L('Hasil')}>
          {items.length === 0 && <p className="palette-empty">{L('Nggak ada yang cocok sama “{q}”.', { q: query.trim() })}</p>}
          {items.map((item, i) => (
            <button
              key={item.key}
              type="button"
              data-idx={i}
              role="option"
              aria-selected={i === active}
              className={`palette-item${i === active ? ' is-active' : ''}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => run(item)}
            >
              {item.kind === 'account' ? (
                <>
                  <MuseAvatar hue={item.hue} className="palette-avatar" />
                  <span className="palette-main">
                    <span className="palette-label">
                      {item.label}
                      {!item.logged && <em className="palette-badge">{L('belum login')}</em>}
                    </span>
                    <span className="palette-sub">{item.sub}</span>
                  </span>
                  <span className="palette-hint">{item.hint}</span>
                </>
              ) : (
                <>
                  <span className="palette-cmd-ico">
                    <Icon name={item.icon} size={15} />
                  </span>
                  <span className="palette-main">
                    <span className="palette-label">{item.label}</span>
                    <span className="palette-sub">{item.sub}</span>
                  </span>
                  <span className="palette-hint">{L('aksi')}</span>
                </>
              )}
            </button>
          ))}
        </div>
        <div className="palette-foot">
          <span>
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd> {L('pilih')}
          </span>
          <span>
            <kbd className="kbd">Enter</kbd> {L('buka')}
          </span>
          <span>
            <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">K</kbd> {L('tutup/buka')}
          </span>
        </div>
      </div>
    </div>
  )
}
