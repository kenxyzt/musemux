import { useEffect } from 'react'
import { makeT } from '../i18n'
import { Icon } from './icons'

const L = makeT({
  'Ganti ke akun ke-1…9': 'Switch to account 1…9',
  'Quick switcher — cari akun / buka Ruang Grup, Panel & Pengaturan': 'Quick switcher — find accounts / open Group Chat, Panel & Settings',
  'Reload halaman akun aktif': 'Reload the active account page',
  'Back / forward di halaman akun aktif': 'Back / forward on the active account page',
  'Sembunyiin / munculin jendela MuseMux (global, jalan walau lagi di app lain)': 'Hide / show the MuseMux window (global, works even from other apps)',
  'Buka daftar shortcut ini': 'Open this shortcut list',
  'Tutup modal / panel': 'Close modal / panel',
  'Jalankan Panel / Ruang Grup dari kotak prompt': 'Run Panel / Group Chat from the prompt box',
  'Tidak — semua aksi ada di menu ⋮ kartu akun (termasuk Sematkan ke atas)': 'No — all actions live in the account card ⋮ menu (including Pin to top)',
  'Ubah urutan akun di sidebar (filter Semua + pencarian kosong)': 'Reorder accounts in the sidebar (All filter + empty search)',
  'Tulis “panel” / “grup” / “pengaturan” lalu Enter buat lompat cepat': 'Type “panel” / “group” / “settings” then Enter to jump quickly',
  'Shortcut & trik cepat': 'Shortcuts & quick tips',
  'Tekan ? kapan aja waktu jendela MuseMux aktif buat buka ini lagi.': 'Press ? anytime the MuseMux window is focused to open this again.',
  Umum: 'General',
  'Panel, Ruang Grup & sidebar': 'Panel, Group Chat & sidebar',
  'Daftar shortcut': 'Shortcut list',
  Tutup: 'Close'
})

const G_MAIN: Array<[string[], string]> = [
  [['Ctrl', '1…9'], 'Ganti ke akun ke-1…9'],
  [['Ctrl', 'K'], 'Quick switcher — cari akun / buka Ruang Grup, Panel & Pengaturan'],
  [['Ctrl', 'R'], 'Reload halaman akun aktif'],
  [['Alt', '← / →'], 'Back / forward di halaman akun aktif'],
  [['Ctrl', 'Alt', 'M'], 'Sembunyiin / munculin jendela MuseMux (global, jalan walau lagi di app lain)'],
  [['?'], 'Buka daftar shortcut ini'],
  [['Esc'], 'Tutup modal / panel']
]

const G_FLOW: Array<[string[], string]> = [
  [['Ctrl', 'Enter'], 'Jalankan Panel / Ruang Grup dari kotak prompt'],
  [['Klik kanan?'], 'Tidak — semua aksi ada di menu ⋮ kartu akun (termasuk Sematkan ke atas)'],
  [['Drag kartu'], 'Ubah urutan akun di sidebar (filter Semua + pencarian kosong)'],
  [['Ctrl', 'K → ?'], 'Tulis “panel” / “grup” / “pengaturan” lalu Enter buat lompat cepat']
]

function Row({ keys, desc }: { keys: string[]; desc: string }) {
  return (
    <div className="sc-row">
      <span className="sc-keys">
        {keys.map((k, i) => (
          <span key={i}>
            <kbd>{k}</kbd>
            {i < keys.length - 1 && <span className="sc-plus">+</span>}
          </span>
        ))}
      </span>
      <span className="sc-desc">{L(desc)}</span>
    </div>
  )
}

export function ShortcutsModal({ onClose }: { onClose(): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal scmodal" role="dialog" aria-modal="true" aria-label={L('Daftar shortcut')}>
        <header className="modal-head">
          <div className="gmodal-title">
            <span className="gmodal-badge" aria-hidden="true">
              <Icon name="keyboard" size={17} />
            </span>
            <div>
              <h2>{L('Shortcut & trik cepat')}</h2>
              <p className="gmodal-sub">{L('Tekan ? kapan aja waktu jendela MuseMux aktif buat buka ini lagi.')}</p>
            </div>
          </div>
          <button type="button" className="iconbtn" aria-label={L('Tutup')} onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </header>
        <div className="sc-body">
          <span className="field-label">{L('Umum')}</span>
          {G_MAIN.map(([keys, desc], i) => (
            <Row key={`m${i}`} keys={keys} desc={desc} />
          ))}
          <span className="field-label" style={{ marginTop: 8 }}>
            {L('Panel, Ruang Grup & sidebar')}
          </span>
          {G_FLOW.map(([keys, desc], i) => (
            <Row key={`f${i}`} keys={keys} desc={desc} />
          ))}
        </div>
      </div>
    </div>
  )
}
