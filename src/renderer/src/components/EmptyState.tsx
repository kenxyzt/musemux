import { makeT } from '../i18n'
import { Icon } from './icons'

const L = makeT({
  'WORKSPACE MULTI-AKUN': 'MULTI-ACCOUNT WORKSPACE',
  'Pilih akun di kiri.': 'Pick an account on the left.',
  'Satu jendela, banyak akun Muse.': 'One window, many Muse accounts.',
  'Tiap akun punya sesi browser sendiri — cookie, tab, dan login-nya nggak kecampur. Klik kartu akun buat buka muse.ai-nya, atau tambah akun baru.':
    'Every account has its own browser session — cookies, tabs and logins never mix. Click an account card to open its muse.ai, or add a new account.',
  'Tambah akun Muse lu di sini. Tiap akun dapet sesi browser terisolasi, kredensial disimpan terenkripsi, dan kuota mingguan bisa dipantau dari satu layar.':
    'Add your Muse accounts here. Each account gets an isolated browser session, credentials are stored encrypted, and weekly quotas can be tracked from one screen.',
  'Tambah akun': 'Add account',
  'Ruang Grup': 'Group Chat',
  'Panel Best-of-N': 'Panel Best-of-N',
  'ganti akun sesuai urutan di sidebar': 'switch account in sidebar order',
  'muat ulang halaman akun yang aktif': 'reload the active account page',
  'back / forward di halaman akun': 'back / forward on the account page',
  'quick switcher — cari akun / buka Ruang Grup & Pengaturan': 'quick switcher — find accounts / open Group Chat & Settings',
  'sembunyiin / munculin jendela (global, ada juga di tray)': 'hide / show the window (global, also in tray)',
  'Alur pakai': 'How to use',
  'ALUR PAKAI': 'HOW TO USE',
  'Isi email, password, secret 2FA (opsional), dan proxy kalau perlu.': 'Fill in email, password, 2FA secret (optional), and a proxy if needed.',
  'Login sekali di tab akun': 'Log in once in the account tab',
  'Halaman muse.ai kebuka di panel ini. Tombol': 'The muse.ai page opens in this panel. The',
  'Sandi': 'Password',
  'dan kode 2FA di kanan atas tinggal diklik': 'and 2FA code buttons at top right are one click',
  'buat copy.': 'to copy.',
  'Cek kuota': 'Check quota',
  'Kartu akun nunjukin persentase pemakaian mingguan. “Cek semua kuota” jalanin semuanya sekaligus.':
    'Account cards show weekly usage percentage. “Check all quotas” runs every account at once.',
  'Cookie, tab, dan login tiap akun disimpan terpisah — ganti akun nggak perlu logout.':
    'Cookies, tabs and logins are stored separately per account — switching accounts never needs a logout.'
})

export function EmptyState({
  hasAccounts,
  onAdd,
  onOpenGroup,
  onOpenPanel
}: {
  hasAccounts: boolean
  onAdd(): void
  onOpenGroup(): void
  onOpenPanel(): void
}) {
  return (
    <div className="empty">
      <div className="empty-main">
        <p className="eyebrow">{L('WORKSPACE MULTI-AKUN')}</p>
        <h2>{hasAccounts ? L('Pilih akun di kiri.') : L('Satu jendela, banyak akun Muse.')}</h2>
        <p className="empty-copy">
          {hasAccounts
            ? L('Tiap akun punya sesi browser sendiri — cookie, tab, dan login-nya nggak kecampur. Klik kartu akun buat buka muse.ai-nya, atau tambah akun baru.')
            : L('Tambah akun Muse lu di sini. Tiap akun dapet sesi browser terisolasi, kredensial disimpan terenkripsi, dan kuota mingguan bisa dipantau dari satu layar.')}
        </p>
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={onAdd}>
            <Icon name="plus" size={15} /> {L('Tambah akun')}
          </button>
          {hasAccounts && (
            <>
              <button type="button" className="btn btn-ghost" onClick={onOpenGroup}>
                <Icon name="chat" size={15} /> {L('Ruang Grup')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onOpenPanel}>
                <Icon name="columns" size={15} /> {L('Panel Best-of-N')}
              </button>
            </>
          )}
        </div>
        <dl className="shortcuts">
          <div>
            <dt>
              <kbd>Ctrl</kbd>+<kbd>1…9</kbd>
            </dt>
            <dd>{L('ganti akun sesuai urutan di sidebar')}</dd>
          </div>
          <div>
            <dt>
              <kbd>Ctrl</kbd>+<kbd>R</kbd>
            </dt>
            <dd>{L('muat ulang halaman akun yang aktif')}</dd>
          </div>
          <div>
            <dt>
              <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd>
            </dt>
            <dd>{L('back / forward di halaman akun')}</dd>
          </div>
          <div>
            <dt>
              <kbd>Ctrl</kbd>+<kbd>K</kbd>
            </dt>
            <dd>{L('quick switcher — cari akun / buka Ruang Grup & Pengaturan')}</dd>
          </div>
          <div>
            <dt>
              <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd>
            </dt>
            <dd>{L('sembunyiin / munculin jendela (global, ada juga di tray)')}</dd>
          </div>
        </dl>
      </div>

      <aside className="empty-steps" aria-label={L('Alur pakai')}>
        <p className="eyebrow eyebrow-muted">{L('ALUR PAKAI')}</p>
        <ol>
          <li>
            <span className="step-n">1</span>
            <div>
              <strong>{L('Tambah akun')}</strong>
              <p>{L('Isi email, password, secret 2FA (opsional), dan proxy kalau perlu.')}</p>
            </div>
          </li>
          <li>
            <span className="step-n">2</span>
            <div>
              <strong>{L('Login sekali di tab akun')}</strong>
              <p>
                {L('Halaman muse.ai kebuka di panel ini. Tombol')} <em>Email</em>, <em>{L('Sandi')}</em>, {L('dan kode 2FA di kanan atas tinggal diklik')}{' '}
                {L('buat copy.')}
              </p>
            </div>
          </li>
          <li>
            <span className="step-n">3</span>
            <div>
              <strong>{L('Cek kuota')}</strong>
              <p>{L('Kartu akun nunjukin persentase pemakaian mingguan. “Cek semua kuota” jalanin semuanya sekaligus.')}</p>
            </div>
          </li>
        </ol>
        <p className="empty-foot">{L('Cookie, tab, dan login tiap akun disimpan terpisah — ganti akun nggak perlu logout.')}</p>
      </aside>
    </div>
  )
}
