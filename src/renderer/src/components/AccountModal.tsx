import { useEffect, useState, type FormEvent } from 'react'
import type { AccountInput, ProxyMode, PublicAccount, QuotaPoint } from '../../../shared/types'
import { formatCode, timeAgo } from '../lib'
import { makeT } from '../i18n'
import { Icon } from './icons'

const EN: Record<string, string> = {
  // QuotaSpark
  'datar': 'flat',
  'naik +{rate}%/hari': 'rising +{rate}%/day',
  'turun {rate}%/hari': 'falling {rate}%/day',
  'perkiraan penuh ±{days} hari lagi': 'est. full in ±{days} days',
  'Grafik riwayat kuota: {n} cek, dari {from}% ke {to}%': 'Quota history chart: {n} checks, from {from}% to {to}%',
  '{n} cek · {from}% → {to}%': '{n} checks · {from}% → {to}%',
  'tren {trend}': 'trend {trend}',

  // Validasi & login ulang
  'Email Muse belum diisi / nggak valid.': 'Muse email is missing / invalid.',
  'URL proxy custom masih kosong. Contoh: socks5://user:pass@host:port': 'Custom proxy URL is still empty. Example: socks5://user:pass@host:port',
  'Login ulang berhasil ✓': 'Re-login successful ✓',
  'Masih login — nggak perlu login ulang': 'Still logged in — no need to re-login',
  'Password belum tersimpan — isi dulu di atas lalu Simpan': 'No password saved — fill it in above, then Save',
  'Muse minta kode lewat email — mesti login manual': 'Muse wants an email code — manual login required',
  'Muse minta kode authenticator — isi secret TOTP dulu': 'Muse wants an authenticator code — enter the TOTP secret first',
  'Muse minta passkey — login manual': 'Muse wants a passkey — log in manually',
  'Password/kode ditolak — cek lagi': 'Password/code rejected — double-check it',
  'Kena captcha — login manual': 'Hit a captcha — log in manually',
  'Form login nggak ketemu (UI Muse berubah?)': 'Login form not found (Muse UI changed?)',
  'Timeout nunggu halaman login': 'Timed out waiting for the login page',
  'Error': 'Error',

  // Header
  'EDIT AKUN': 'EDIT ACCOUNT',
  'AKUN BARU': 'NEW ACCOUNT',
  'Tambah akun Muse': 'Add Muse account',
  'Tutup': 'Close',

  // Field akun
  'Nama akun': 'Account name',
  'Akun 1 — kerja': 'Account 1 — work',
  'Buat ngenalin di sidebar. Kosong = ambil dari email.': 'Shown in the sidebar. Empty = taken from email.',
  'Email Muse': 'Muse email',
  'nama@email.com': 'name@email.com',
  'Email akun Meta yang udah punya akses Muse.': 'Email of the Meta account that already has Muse access.',
  'Password': 'Password',
  'Kosongkan': 'Clear',
  'Batal kosongkan': 'Cancel clear',
  'bakal dihapus': 'will be deleted',
  '•••••••• (nggak diubah)': '•••••••• (unchanged)',
  'belum ada': 'not set',
  'opsional': 'optional',
  'Isi cuma kalau mau ganti password.': 'Only fill in if you want to change the password.',
  'Buat tombol copy cepat di top bar.': 'For the quick copy button in the top bar.',
  'Secret 2FA': '2FA secret',
  '•••••• (nggak diubah)': '•••••• (unchanged)',
  'base32 atau otpauth://…': 'base32 or otpauth://…',
  'Base32 polos atau tempel link otpauth:// dari QR.': 'Plain base32 or paste the otpauth:// link from the QR.',
  'sisa {s}s': '{s}s left',
  'Copy': 'Copy',

  // Proxy
  'Proxy': 'Proxy',
  'Ikuti default global': 'Follow global default',
  'belum diset → langsung (tanpa proxy)': 'not set → direct (no proxy)',
  'Langsung, tanpa proxy': 'Direct, no proxy',
  'koneksi keluar pakai IP mesin ini': "outbound connections use this machine's IP",
  'Custom': 'Custom',
  'satu proxy khusus buat akun ini': 'a dedicated proxy for this account',
  'URL proxy custom': 'Custom proxy URL',

  // Checkbox
  'Boleh dipakai API gateway': 'Can be used by the API gateway',
  '— matiin kalau akun ini cuma buat manual': '— turn off if this account is manual-only',
  'Khusus manual': 'Manual only',
  '— disisihkan, nggak dipakai API gateway (buat jaga kuota cadangan)': '— set aside, not used by the API gateway (keeps a quota reserve)',

  // Tag & catatan
  'Tag': 'Tag',
  'kerja, riset, cadangan': 'work, research, backup',
  'Pisah pakai koma. Ikut kebaca di pencarian.': 'Comma-separated. Also searchable.',
  'Catatan': 'Notes',
  'mis. akun dari email A': 'e.g. account from email A',
  'Bebas, cuma buat lu sendiri.': 'Free-form, just for yourself.',

  // Login ulang otomatis
  'Login ulang otomatis': 'Automatic re-login',
  'Nyoba login…': 'Trying to log in…',
  'Coba login ulang': 'Try re-login',
  'Password tersimpan — kalau sesi muse.ai habis, app coba login ulang sendiri (pakai TOTP kalau ada 2FA).': 'Password saved — if the muse.ai session expires, the app tries to log in again on its own (using TOTP if 2FA is set up).',

  // Kuota terakhir
  'Kuota terakhir': 'Last quota',
  'dicek {when}': 'checked {when}',
  '{pct}% terpakai': '{pct}% used',
  'Angka % nggak kebaca': "Couldn't read % value",
  'Cek kuota gagal': 'Quota check failed',
  'Teks mentah halaman kuota': 'Raw quota page text',

  // Footer
  'Batal': 'Cancel',
  'Nyimpen…': 'Saving…',
  'Simpan perubahan': 'Save changes',
  'Tambah akun': 'Add account'
}

const L = makeT(EN)

export interface AccountModalProps {
  account: PublicAccount | null
  defaultProxy: string
  onClose(): void
  onSave(input: AccountInput): Promise<void>
}

function cleanIpcError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

/** Grafik kecil riwayat kuota + tren (perkiraan penuh berapa hari lagi). */
function QuotaSpark({ history }: { history: QuotaPoint[] }) {
  const W = 280
  const H = 46
  const P = 5
  const pts = history.slice(-60)
  if (pts.length < 2) return null
  const t0 = pts[0].at
  const t1 = Math.max(pts[pts.length - 1].at, t0 + 1)
  const x = (t: number): number => P + ((t - t0) / (t1 - t0)) * (W - P * 2)
  const y = (p: number): number => H - P - (Math.max(0, Math.min(100, p)) / 100) * (H - P * 2)
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.at).toFixed(1)},${y(p.pct).toFixed(1)}`).join(' ')
  const first = pts[0]
  const last = pts[pts.length - 1]
  const days = Math.max(0.02, (last.at - first.at) / 86400000)
  const slope = (last.pct - first.pct) / days
  let trend = L('datar')
  let eta: string | null = null
  if (slope > 0.05) {
    trend = L('naik +{rate}%/hari', { rate: slope.toFixed(1) })
    const rem = 100 - last.pct
    if (rem > 0) eta = L('perkiraan penuh ±{days} hari lagi', { days: Math.max(1, Math.ceil(rem / slope)) })
  } else if (slope < -0.05) {
    trend = L('turun {rate}%/hari', { rate: slope.toFixed(1) })
  }
  return (
    <div className="quota-spark">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        className="qs-svg"
        role="img"
        aria-label={L('Grafik riwayat kuota: {n} cek, dari {from}% ke {to}%', { n: pts.length, from: first.pct, to: last.pct })}
      >
        <line x1={P} x2={W - P} y1={y(100)} y2={y(100)} className="qs-grid" />
        <line x1={P} x2={W - P} y1={y(50)} y2={y(50)} className="qs-grid" />
        <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} className="qs-grid" />
        <path d={d} className="qs-line" fill="none" />
        {pts.map((p, i) => (
          <circle key={`${p.at}:${i}`} cx={x(p.at)} cy={y(p.pct)} r={i === pts.length - 1 ? 2.8 : 1.5} className="qs-dot" />
        ))}
      </svg>
      <div className="qs-meta">
        <span>{L('{n} cek · {from}% → {to}%', { n: pts.length, from: first.pct, to: last.pct })}</span>
        <span>
          {L('tren {trend}', { trend })}
          {eta ? ` · ${eta}` : ''}
        </span>
      </div>
    </div>
  )
}

export function AccountModal({ account, defaultProxy, onClose, onSave }: AccountModalProps) {
  const isEdit = account !== null
  const [label, setLabel] = useState(account?.label ?? '')
  const [email, setEmail] = useState(account?.email ?? '')
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [totpSecret, setTotpSecret] = useState('')
  const [clearTotp, setClearTotp] = useState(false)
  const [proxyMode, setProxyMode] = useState<ProxyMode>(account?.proxy.mode ?? 'default')
  const [proxyUrl, setProxyUrl] = useState(account?.proxy.url ?? '')
  const [allowApi, setAllowApi] = useState(account?.allowApi ?? true)
  const [reservedManual, setReservedManual] = useState(account?.reservedManual ?? false)
  const [notes, setNotes] = useState(account?.notes ?? '')
  const [tags, setTags] = useState((account?.tags ?? []).join(', '))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [totpNow, setTotpNow] = useState<{ code: string; remaining: number } | null>(null)
  const [reloginBusy, setReloginBusy] = useState(false)
  const [reloginMsg, setReloginMsg] = useState<string | null>(null)
  const [reloginOk, setReloginOk] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const showTotpPreview = isEdit && account.hasTotp && !clearTotp
  useEffect(() => {
    if (!showTotpPreview || !account) {
      setTotpNow(null)
      return
    }
    let alive = true
    const tick = async (): Promise<void> => {
      const res = await window.musemux.getTotp(account.id).catch(() => null)
      if (alive) setTotpNow(res && res.ok && res.code ? { code: res.code, remaining: res.remaining ?? 0 } : null)
    }
    void tick()
    const timer = window.setInterval(() => {
      void tick()
    }, 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [showTotpPreview, account])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    const mail = email.trim()
    if (!mail || !mail.includes('@')) {
      setError(L('Email Muse belum diisi / nggak valid.'))
      return
    }
    if (proxyMode === 'custom' && proxyUrl.trim() === '') {
      setError(L('URL proxy custom masih kosong. Contoh: socks5://user:pass@host:port'))
      return
    }

    const input: AccountInput = {
      label: label.trim(),
      email: mail,
      proxy: { mode: proxyMode, url: proxyMode === 'custom' ? proxyUrl.trim() : undefined },
      allowApi,
      reservedManual,
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      notes: notes.trim()
    }
    if (clearPassword) input.password = ''
    else if (password !== '') input.password = password
    if (clearTotp) input.totpSecret = ''
    else if (totpSecret.trim() !== '') input.totpSecret = totpSecret.trim()

    setSaving(true)
    try {
      await onSave(input)
      onClose()
    } catch (err) {
      setError(cleanIpcError(err))
    } finally {
      setSaving(false)
    }
  }

  const testRelogin = async (): Promise<void> => {
    if (!account) return
    setReloginBusy(true)
    setReloginMsg(null)
    setReloginOk(false)
    try {
      const r = await window.musemux.relogin(account.id)
      const text: Record<string, string> = {
        ok: L('Login ulang berhasil ✓'),
        already_logged_in: L('Masih login — nggak perlu login ulang'),
        no_password_saved: L('Password belum tersimpan — isi dulu di atas lalu Simpan'),
        needs_email_code: L('Muse minta kode lewat email — mesti login manual'),
        needs_2fa: L('Muse minta kode authenticator — isi secret TOTP dulu'),
        needs_passkey: L('Muse minta passkey — login manual'),
        bad_credentials: L('Password/kode ditolak — cek lagi'),
        captcha: L('Kena captcha — login manual'),
        form_not_found: L('Form login nggak ketemu (UI Muse berubah?)'),
        timeout: L('Timeout nunggu halaman login'),
        error: L('Error')
      }
      setReloginMsg(text[r.reason] ?? r.reason)
      setReloginOk(r.reason === 'ok' || r.reason === 'already_logged_in')
    } catch (err) {
      setReloginMsg(cleanIpcError(err))
    } finally {
      setReloginBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="acct-modal-title">
        <header className="modal-head">
          <div>
            <p className="eyebrow">{isEdit ? L('EDIT AKUN') : L('AKUN BARU')}</p>
            <h2 id="acct-modal-title">{isEdit ? account.label : L('Tambah akun Muse')}</h2>
          </div>
          <button type="button" className="iconbtn" onClick={onClose} aria-label={L('Tutup')}>
            <Icon name="x" size={16} />
          </button>
        </header>

        <form className="modal-body" onSubmit={submit} noValidate>
          <div className="grid2">
            <div className="field">
              <label className="field-label" htmlFor="acct-label">
                {L('Nama akun')}
              </label>
              <input
                id="acct-label"
                className="input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={L('Akun 1 — kerja')}
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
              <span className="field-hint">{L('Buat ngenalin di sidebar. Kosong = ambil dari email.')}</span>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="acct-email">
                {L('Email Muse')}
              </label>
              <input
                id="acct-email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={L('nama@email.com')}
                inputMode="email"
                autoComplete="off"
                spellCheck={false}
              />
              <span className="field-hint">{L('Email akun Meta yang udah punya akses Muse.')}</span>
            </div>
          </div>

          <div className="grid2">
            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="acct-password">
                  {L('Password')}
                </label>
                {isEdit && account.hasPassword && !clearPassword && (
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={() => {
                      setClearPassword(true)
                      setPassword('')
                    }}
                  >
                    {L('Kosongkan')}
                  </button>
                )}
                {clearPassword && (
                  <button type="button" className="linkbtn" onClick={() => setClearPassword(false)}>
                    {L('Batal kosongkan')}
                  </button>
                )}
              </div>
              <input
                id="acct-password"
                className="input"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (e.target.value !== '') setClearPassword(false)
                }}
                placeholder={
                  clearPassword
                    ? L('bakal dihapus')
                    : isEdit
                      ? account.hasPassword
                        ? L('•••••••• (nggak diubah)')
                        : L('belum ada')
                      : L('opsional')
                }
                autoComplete="new-password"
                disabled={clearPassword}
              />
              <span className="field-hint">
                {isEdit ? L('Isi cuma kalau mau ganti password.') : L('Buat tombol copy cepat di top bar.')}
              </span>
            </div>
            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="acct-totp">
                  {L('Secret 2FA')}
                </label>
                {isEdit && account.hasTotp && !clearTotp && (
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={() => {
                      setClearTotp(true)
                      setTotpSecret('')
                    }}
                  >
                    {L('Kosongkan')}
                  </button>
                )}
                {clearTotp && (
                  <button type="button" className="linkbtn" onClick={() => setClearTotp(false)}>
                    {L('Batal kosongkan')}
                  </button>
                )}
              </div>
              <input
                id="acct-totp"
                className="input"
                value={totpSecret}
                onChange={(e) => {
                  setTotpSecret(e.target.value)
                  if (e.target.value.trim() !== '') setClearTotp(false)
                }}
                placeholder={
                  clearTotp
                    ? L('bakal dihapus')
                    : isEdit
                      ? account.hasTotp
                        ? L('•••••• (nggak diubah)')
                        : L('belum ada')
                      : L('base32 atau otpauth://…')
                }
                autoComplete="off"
                spellCheck={false}
                disabled={clearTotp}
              />
              <span className="field-hint">{L('Base32 polos atau tempel link otpauth:// dari QR.')}</span>
            </div>
          </div>

          {showTotpPreview && totpNow && (
            <div className="totp-preview">
              <span className="totp-code">{formatCode(totpNow.code)}</span>
              <span className="totp-rem">{L('sisa {s}s', { s: totpNow.remaining })}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  if (account) void window.musemux.copyField(account.id, 'totp')
                }}
              >
                <Icon name="copy" size={12} /> {L('Copy')}
              </button>
            </div>
          )}

          <fieldset className="proxy-field">
            <legend>{L('Proxy')}</legend>
            <label className="radio">
              <input type="radio" name="proxy-mode" checked={proxyMode === 'default'} onChange={() => setProxyMode('default')} />
              <span>
                <strong>{L('Ikuti default global')}</strong>
                <em>{defaultProxy || L('belum diset → langsung (tanpa proxy)')}</em>
              </span>
            </label>
            <label className="radio">
              <input type="radio" name="proxy-mode" checked={proxyMode === 'direct'} onChange={() => setProxyMode('direct')} />
              <span>
                <strong>{L('Langsung, tanpa proxy')}</strong>
                <em>{L('koneksi keluar pakai IP mesin ini')}</em>
              </span>
            </label>
            <label className="radio">
              <input type="radio" name="proxy-mode" checked={proxyMode === 'custom'} onChange={() => setProxyMode('custom')} />
              <span>
                <strong>{L('Custom')}</strong>
                <em>{L('satu proxy khusus buat akun ini')}</em>
              </span>
            </label>
            {proxyMode === 'custom' && (
              <input
                className="input"
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="socks5://user:pass@host:port"
                spellCheck={false}
                aria-label={L('URL proxy custom')}
              />
            )}
          </fieldset>

          <label className="checkline">
            <input type="checkbox" checked={allowApi} onChange={(e) => setAllowApi(e.target.checked)} />
            <span>
              {L('Boleh dipakai API gateway')} <em>{L('— matiin kalau akun ini cuma buat manual')}</em>
            </span>
          </label>

          <label className="checkline">
            <input type="checkbox" checked={reservedManual} onChange={(e) => setReservedManual(e.target.checked)} />
            <span>
              {L('Khusus manual')} <em>{L('— disisihkan, nggak dipakai API gateway (buat jaga kuota cadangan)')}</em>
            </span>
          </label>

          <div className="grid2">
            <div className="field">
              <label className="field-label" htmlFor="acct-tags">
                {L('Tag')}
              </label>
              <input
                id="acct-tags"
                className="input"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder={L('kerja, riset, cadangan')}
                spellCheck={false}
              />
              <span className="field-hint">{L('Pisah pakai koma. Ikut kebaca di pencarian.')}</span>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="acct-notes">
                {L('Catatan')}
              </label>
              <input
                id="acct-notes"
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={L('mis. akun dari email A')}
                autoComplete="off"
              />
              <span className="field-hint">{L('Bebas, cuma buat lu sendiri.')}</span>
            </div>
          </div>

          {isEdit && account.hasPassword && (
            <section className="quota-box" aria-label={L('Login ulang otomatis')}>
              <div className="quota-box-head">
                <span className="field-label">{L('Login ulang otomatis')}</span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={reloginBusy} onClick={() => void testRelogin()}>
                  {reloginBusy ? L('Nyoba login…') : L('Coba login ulang')}
                </button>
              </div>
              <p className="quota-line">
                {L('Password tersimpan — kalau sesi muse.ai habis, app coba login ulang sendiri (pakai TOTP kalau ada 2FA).')}
              </p>
              {reloginMsg && <p className={`quota-line${reloginOk ? '' : ' err'}`}>{reloginMsg}</p>}
            </section>
          )}

          {isEdit && account.quota && (
            <section className="quota-box" aria-label={L('Kuota terakhir')}>
              <div className="quota-box-head">
                <span className="field-label">{L('Kuota terakhir')}</span>
                <span className="quota-time">{L('dicek {when}', { when: timeAgo(account.quota.checkedAt) })}</span>
              </div>
              {account.quota.ok ? (
                <p className="quota-line">
                  {account.quota.weeklyUsedPct != null
                    ? L('{pct}% terpakai', { pct: account.quota.weeklyUsedPct })
                    : L('Angka % nggak kebaca')}
                  {account.quota.resetText ? ` · ${account.quota.resetText}` : ''}
                  {account.quota.planText ? ` · plan ${account.quota.planText}` : ''}
                </p>
              ) : (
                <p className="quota-line err">{account.quota.error ?? L('Cek kuota gagal')}</p>
              )}
              {account.quota.extraTokensText && <p className="quota-line">{account.quota.extraTokensText}</p>}
              {account.quotaHistory.length >= 2 && <QuotaSpark history={account.quotaHistory} />}
              {account.quota.rawText && (
                <details className="quota-raw">
                  <summary>{L('Teks mentah halaman kuota')}</summary>
                  <pre>{account.quota.rawText}</pre>
                </details>
              )}
            </section>
          )}

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <footer className="modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {L('Batal')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? L('Nyimpen…') : isEdit ? L('Simpan perubahan') : L('Tambah akun')}
            </button>
          </footer>
        </form>
      </div>
    </div>
  )
}
