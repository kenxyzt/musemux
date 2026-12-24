import { makeT } from '../i18n'
import { Icon } from './icons'

const L = makeT({
  'Ada yang baru di v{version}': "What's new in v{version}",
  Oke: 'Got it',
  'Settings jadi halaman terpisah per kategori + modal lebih lebar': 'Settings is now paginated per category with a wider modal',
  'Split view bisa di-resize (drag divider) & tukar kiri/kanan': 'Split view is resizable (drag divider) & can swap left/right',
  'Batch scene bisa drag & drop gambar': 'Batch scenes support drag & drop images',
  'Onboarding ramah buat first-run + pilihan tema/aksen': 'Friendly first-run onboarding + theme/accent picks',
  'Tray & startup: autostart Windows, sembunyi ke tray, aksi cepat dari tray': 'Tray & startup: Windows autostart, hide to tray, quick tray actions',
  'Riwayat Panel bisa bandingin 2 arsip side-by-side': 'Panel history can compare 2 archive entries side-by-side'
})

export function WhatsNew({ version, onClose }: { version: string; onClose(): void }) {
  return (
    <aside className="whatsnew" role="status" aria-label={L('Ada yang baru di v{version}', { version })}>
      <header className="whatsnew-head">
        <strong>{L('Ada yang baru di v{version}', { version })}</strong>
        <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon name="x" size={13} />
        </button>
      </header>
      <ul className="whatsnew-list">
        <li>{L('Settings jadi halaman terpisah per kategori + modal lebih lebar')}</li>
        <li>{L('Split view bisa di-resize (drag divider) & tukar kiri/kanan')}</li>
        <li>{L('Batch scene bisa drag & drop gambar')}</li>
        <li>{L('Tray & startup: autostart Windows, sembunyi ke tray, aksi cepat dari tray')}</li>
        <li>{L('Riwayat Panel bisa bandingin 2 arsip side-by-side')}</li>
      </ul>
      <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
        {L('Oke')}
      </button>
    </aside>
  )
}
