import type { NavAction, PublicAccount } from '../../../shared/types'
import { makeT } from '../i18n'
import { formatCode, hostOf } from '../lib'
import { Icon } from './icons'

const L = makeT({
  Kembali: 'Back',
  'Kembali (Alt+←)': 'Back (Alt+←)',
  Maju: 'Forward',
  'Maju (Alt+→)': 'Forward (Alt+→)',
  'Muat ulang': 'Reload',
  'Muat ulang (Ctrl+R)': 'Reload (Ctrl+R)',
  'Pilih akun di kiri buat buka muse.ai': 'Pick an account on the left to open muse.ai',
  'Bahan login': 'Login helpers',
  'Login:': 'Login:',
  'Copy email {email}': 'Copy email {email}',
  'Copy password': 'Copy password',
  'Copy kode 2FA (TOTP)': 'Copy 2FA code (TOTP)',
  Sandi: 'Password',
  'Cek kuota sekarang': 'Check quota now',
  'Ngecek…': 'Checking…',
  'Cek kuota': 'Check quota',
  'Buka halaman kuota': 'Open quota page',
  'Buka muse.ai/subscriptions di tab ini': 'Open muse.ai/subscriptions in this tab',
  'Split view': 'Split view',
  'Split: off': 'Split: off',
  'Tampilkan 2 akun berdampingan': 'Show 2 accounts side by side',
  'Tukar kiri/kanan': 'Swap left/right'
})

export interface TopBarProps {
  account: PublicAccount | null
  accounts: PublicAccount[]
  splitId: string | null
  onSplit(id: string | null): void
  onSwapSplit(): void
  totp: { code: string; remaining: number } | null
  busy: boolean
  onNav(action: NavAction): void
  onCopy(field: 'email' | 'password' | 'totp'): void
  onCheckQuota(): void
  onOpenQuotaPage(): void
}

export function TopBar({ account, accounts, splitId, onSplit, onSwapSplit, totp, busy, onNav, onCopy, onCheckQuota, onOpenQuotaPage }: TopBarProps) {
  const rt = account?.runtime
  const pct = account?.quota?.weeklyUsedPct ?? null

  return (
    <header className="topbar">
      <div className="nav">
        <button
          type="button"
          className="iconbtn"
          disabled={!rt || !rt.canGoBack}
          onClick={() => onNav('back')}
          aria-label={L('Kembali')}
          title={L('Kembali (Alt+←)')}
        >
          <Icon name="arrow-left" size={16} />
        </button>
        <button
          type="button"
          className="iconbtn"
          disabled={!rt || !rt.canGoForward}
          onClick={() => onNav('forward')}
          aria-label={L('Maju')}
          title={L('Maju (Alt+→)')}
        >
          <Icon name="arrow-right" size={16} />
        </button>
        <button
          type="button"
          className="iconbtn"
          disabled={!account}
          onClick={() => onNav(rt?.loading ? 'stop' : 'reload')}
          aria-label={rt?.loading ? 'Stop' : L('Muat ulang')}
          title={rt?.loading ? 'Stop' : L('Muat ulang (Ctrl+R)')}
        >
          <Icon name={rt?.loading ? 'x' : 'refresh-cw'} size={15} />
        </button>
      </div>

      {!account ? (
        <div className="urlchip is-empty">
          <span>{L('Pilih akun di kiri buat buka muse.ai')}</span>
        </div>
      ) : rt?.error ? (
        <div className="urlchip is-error" role="alert" title={rt.error}>
          <Icon name="alert-triangle" size={12} />
          <span>{rt.error}</span>
        </div>
      ) : (
        <div className="urlchip" title={rt?.url ?? ''}>
          <Icon name="lock" size={11} />
          <span>{hostOf(rt?.url ?? 'https://muse.ai/')}</span>
        </div>
      )}

      <div className="topbar-spacer" />

      {account && (
        <div className="helper" aria-label={L('Bahan login')}>
          {!account.runtime.loggedIn && <span className="helper-hint">{L('Login:')}</span>}
          <button type="button" className="chip" onClick={() => onCopy('email')} title={L('Copy email {email}', { email: account.email })}>
            <Icon name="at-sign" size={12} />
            <span>Email</span>
          </button>
          {account.hasPassword && (
            <button type="button" className="chip" onClick={() => onCopy('password')} title={L('Copy password')}>
              <Icon name="key" size={12} />
              <span>{L('Sandi')}</span>
            </button>
          )}
          {account.hasTotp &&
            (totp ? (
              <button type="button" className="chip chip-totp" onClick={() => onCopy('totp')} title={L('Copy kode 2FA (TOTP)')}>
                <span className="chip-code">{formatCode(totp.code)}</span>
                <span className="chip-rem">{totp.remaining}s</span>
              </button>
            ) : (
              <span className="chip is-off">2FA —</span>
            ))}
          <span className="helper-sep" aria-hidden="true" />
          <button
            type="button"
            className={`chip chip-quota ${busy ? 'is-busy' : ''}`}
            onClick={onCheckQuota}
            disabled={busy}
            title={L('Cek kuota sekarang')}
          >
            <Icon name="activity" size={12} />
            <span>{busy ? L('Ngecek…') : pct != null ? `${pct}%` : L('Cek kuota')}</span>
          </button>
          <button
            type="button"
            className="iconbtn"
            onClick={onOpenQuotaPage}
            aria-label={L('Buka halaman kuota')}
            title={L('Buka muse.ai/subscriptions di tab ini')}
          >
            <Icon name="external-link" size={14} />
          </button>
        </div>
      )}

      <label className="split-pick" title={L('Tampilkan 2 akun berdampingan')}>
        <Icon name="columns" size={13} />
        <select
          value={splitId ?? ''}
          onChange={(e) => onSplit(e.target.value || null)}
          disabled={!account}
          aria-label={L('Split view')}
        >
          <option value="">{L('Split: off')}</option>
          {accounts
            .filter((a) => a.id !== account?.id)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
        </select>
        {splitId && (
          <button type="button" className="iconbtn split-swap" onClick={onSwapSplit} title={L('Tukar kiri/kanan')} aria-label={L('Tukar kiri/kanan')}>
            <Icon name="refresh-cw" size={13} />
          </button>
        )}
      </label>

      {rt?.loading && <div className="loadbar" aria-hidden="true" />}
    </header>
  )
}
