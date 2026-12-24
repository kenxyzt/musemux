import type { PublicSettings } from '../../../shared/types'
import { makeT } from '../i18n'
import { Icon } from './icons'
import { LogoMark } from './Logo'

const L = makeT({
  'Selamat datang di MuseMux': 'Welcome to MuseMux',
  'Satu app lokal buat banyak akun muse.ai — atur akun, kuota, Panel & gateway API dari satu tempat.':
    'One local app for many muse.ai accounts — manage accounts, quotas, Panel & API gateway in one place.',
  Bahasa: 'Language',
  Tema: 'Theme',
  Gelap: 'Dark',
  Terang: 'Light',
  'Warna aksen': 'Accent color',
  'Tambah akun pertama': 'Add your first account',
  'Nanti aja': 'Later',
  '1. Tambah akun + login sekali di tab akunnya (password & 2FA opsional, terenkripsi di vault).':
    '1. Add an account + log in once on its account tab (password & 2FA optional, encrypted in the vault).',
  '2. Cek kuota manual atau otomatis; akun siap dipakai Panel, Batch, Ruang Grup.':
    '2. Check quotas manually or on schedule; accounts are ready for Panel, Batch and Group Chat.',
  '3. Opsional: nyalain API gateway (127.0.0.1:8790) + Tailscale buat bot di luar.':
    '3. Optional: turn on the API gateway (127.0.0.1:8790) + Tailscale for remote bots.'
})

const ACCENTS: Array<[PublicSettings['accent'], string, string]> = [
  ['amber', '#f5a524', 'Amber'],
  ['blue', '#4c8dff', 'Blue'],
  ['violet', '#a78bfa', 'Violet'],
  ['emerald', '#34d399', 'Green'],
  ['rose', '#fb7185', 'Pink']
]

/** Kartu onboarding first-run (muncul kalau belum ada akun & belum pernah ditutup). */
export function Onboarding({ settings, onAdd, onClose }: { settings: PublicSettings; onAdd(): void; onClose(): void }) {
  return (
    <div className="onboard-card" role="region" aria-label={L('Selamat datang di MuseMux')}>
      <div className="onboard-head">
        <LogoMark size={36} />
        <div>
          <h2>{L('Selamat datang di MuseMux')}</h2>
          <p>{L('Satu app lokal buat banyak akun muse.ai — atur akun, kuota, Panel & gateway API dari satu tempat.')}</p>
        </div>
      </div>
      <div className="onboard-grid">
        <label className="onboard-field">
          <span>{L('Bahasa')}</span>
          <select
            className="input"
            value={settings.language === 'en' ? 'en' : 'id'}
            onChange={(e) => void window.musemux.updateSettings({ language: e.target.value === 'en' ? 'en' : 'id' })}
          >
            <option value="id">Bahasa Indonesia</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="onboard-field">
          <span>{L('Tema')}</span>
          <select
            className="input"
            value={settings.theme === 'light' ? 'light' : 'dark'}
            onChange={(e) => void window.musemux.updateSettings({ theme: e.target.value === 'light' ? 'light' : 'dark' })}
          >
            <option value="dark">{L('Gelap')}</option>
            <option value="light">{L('Terang')}</option>
          </select>
        </label>
      </div>
      <div className="onboard-accents" role="group" aria-label={L('Warna aksen')}>
        {ACCENTS.map(([id, color, label]) => (
          <button
            key={id}
            type="button"
            className={`accent-dot${(settings.accent ?? 'amber') === id ? ' is-on' : ''}`}
            style={{ background: color }}
            title={label}
            aria-label={label}
            onClick={() => void window.musemux.updateSettings({ accent: id })}
          />
        ))}
      </div>
      <ul className="onboard-steps">
        <li>{L('1. Tambah akun + login sekali di tab akunnya (password & 2FA opsional, terenkripsi di vault).')}</li>
        <li>{L('2. Cek kuota manual atau otomatis; akun siap dipakai Panel, Batch, Ruang Grup.')}</li>
        <li>{L('3. Opsional: nyalain API gateway (127.0.0.1:8790) + Tailscale buat bot di luar.')}</li>
      </ul>
      <div className="onboard-actions">
        <button type="button" className="btn btn-primary" onClick={onAdd}>
          <Icon name="plus" size={14} /> {L('Tambah akun pertama')}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {L('Nanti aja')}
        </button>
      </div>
    </div>
  )
}
