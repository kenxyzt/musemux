/**
 * Auto re-login Muse: otomasi form login muse.ai di window tersembunyi (partisi akun).
 *
 * Alur yang ketemu dari probe:
 *   layar 1: input "Mobile number or email" (autocomplete=username webauthn) + tombol Continue (submit)
 *   layar 2: "Enter your password" (akun yg udah punya password)
 *            ATAU "Enter your code to ... code we sent to <email>" (passwordless / sign up) → butuh inbox → 'needs_email_code'
 *            ATAU two-factor authenticator (input one-time-code) → isi pakai TOTP tersimpan
 *            ATAU passkey → 'needs_passkey'
 *   sukses  : halaman punya composer + dock (pageState.ready) → cookie sesi kebaharui di partisi akun.
 *
 * Prinsip: satu percobaan bersih, nggak pernah retry password berkali-kali (biar akun nggak kekunci);
 * pemanggil (index.ts) yang ngatur jeda + alert.
 */
import { BrowserWindow, type WebContents } from 'electron'
import { partitionOf } from './views'
import { generateTotp, type TotpParams } from './totp'
import { MUSE_HOME, pageState } from './museweb'
import type { ReloginReason, ReloginResult } from '../shared/types'

type FieldKind = 'email' | 'password' | 'code'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Snap {
  url: string
  text: string
  email: boolean
  password: boolean
  code: boolean
  codeSentToEmail: boolean
  authenticator: boolean
  passkey: boolean
  wrong: boolean
  captcha: boolean
  buttons: string[]
}

const FIELD_JS = `
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const kind = %KIND%;
  const inputs = [...document.querySelectorAll('input')].filter(vis);
  let inp = null;
  if (kind === 'email') inp = inputs.find((i) => i.autocomplete === 'username webauthn' || /mobile number or email/i.test(i.placeholder || ''));
  else if (kind === 'password') inp = inputs.find((i) => i.type === 'password');
  else inp = inputs.find((i) => i.autocomplete === 'one-time-code' || /\\bcode\\b/i.test(i.placeholder || '') || (i.inputMode === 'numeric' && i.type !== 'checkbox'));
`

const SNAP_SCRIPT = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const txt = document.body ? (document.body.innerText || '') : '';
  const text = txt.replace(/\\s+/g, ' ');
  const inputs = [...document.querySelectorAll('input')].filter(vis);
  const email = inputs.some((i) => i.autocomplete === 'username webauthn' || /mobile number or email/i.test(i.placeholder || ''));
  const password = inputs.some((i) => i.type === 'password');
  const codeEl = inputs.some((i) => i.autocomplete === 'one-time-code' || /\\bcode\\b/i.test(i.placeholder || '') || (i.inputMode === 'numeric' && i.type !== 'checkbox'));
  return {
    url: location.href,
    text: text.slice(0, 600),
    email,
    password,
    code: codeEl,
    codeSentToEmail: /code we sent to/i.test(text),
    authenticator: /authenticator|two-factor|2fa|authentication app/i.test(text),
    passkey: /passkey|security key/i.test(text),
    wrong: /incorrect|wrong password|invalid password|doesn['’]t match|password you entered/i.test(text),
    captcha: /captcha|verify you are human|security check/i.test(text) || !!document.querySelector('iframe[src*="challenges.cloudflare.com"], iframe[src*="captcha"], iframe[src*="hcaptcha"]'),
    buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 8),
  };
})()`

function fillScript(kind: FieldKind, value: string): string {
  return `(() => {
    ${FIELD_JS.replace('%KIND%', JSON.stringify(kind))}
    if (!inp) return false;
    inp.focus();
    const proto = inp instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(inp, ${JSON.stringify(value)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`
}

/**
 * Klik tombol utama: submit di form yang sama dengan input (Continue/Confirm/Log in),
 * baru fallback ke tombol yang teksnya cocok regex. Jangan klik tombol "Log in" di header.
 */
function clickScript(kind: FieldKind, textRe: string): string {
  return `(() => {
    ${FIELD_JS.replace('%KIND%', JSON.stringify(kind))}
    const usable = (b) => vis(b) && !b.disabled && !/^(back|resend|google|apple|passkey|security key|learn more)/i.test((b.innerText || '').trim());
    if (inp && inp.form) {
      const subs = [...inp.form.querySelectorAll('button')].filter((b) => usable(b) && b.type === 'submit');
      if (subs.length) { subs[0].click(); return 'form-submit:' + (subs[0].innerText || '').trim(); }
    }
    const re = new RegExp(${JSON.stringify(textRe)}, 'i');
    const all = [...document.querySelectorAll('button')].filter(usable);
    const named = all.find((b) => b.type === 'submit' && re.test((b.innerText || '').trim())) || all.find((b) => re.test((b.innerText || '').trim()));
    if (named) { named.click(); return 'named:' + (named.innerText || '').trim(); }
    return 'none';
  })()`
}

async function snap(wc: WebContents): Promise<Snap | null> {
  try {
    return (await wc.executeJavaScript(SNAP_SCRIPT)) as Snap
  } catch {
    return null
  }
}

async function isLoggedIn(wc: WebContents): Promise<boolean> {
  const st = await pageState(wc)
  return st.ready
}

/** Tunggu sampai muncul layar yang diharapkan, atau ternyata udah login. */
async function waitStep(wc: WebContents, ms: number, pred: (s: Snap) => boolean): Promise<{ snap: Snap | null; loggedIn: boolean }> {
  const t0 = Date.now()
  let last: Snap | null = null
  while (Date.now() - t0 < ms) {
    if (await isLoggedIn(wc)) return { snap: last, loggedIn: true }
    const s = await snap(wc)
    if (s) {
      last = s
      if (pred(s)) return { snap: s, loggedIn: await isLoggedIn(wc) }
    }
    await sleep(400)
  }
  return { snap: last, loggedIn: await isLoggedIn(wc) }
}

export interface ReloginInput {
  accountId: string
  email: string
  password: string
  totp: TotpParams | null
}

export async function attemptRelogin(input: ReloginInput): Promise<ReloginResult> {
  const t0 = Date.now()
  const done = (reason: ReloginReason, message?: string): ReloginResult => ({
    ok: reason === 'ok' || reason === 'already_logged_in',
    reason,
    message,
    ms: Date.now() - t0
  })

  let win: BrowserWindow | null = null
  try {
    win = new BrowserWindow({
      show: false,
      width: 1010,
      height: 780,
      webPreferences: {
        partition: partitionOf(input.accountId),
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false
      }
    })
    const wc = win.webContents
    await wc.loadURL(MUSE_HOME).catch(() => {
      /* dibiarin: waitStep yang nentuin */
    })
    if (await isLoggedIn(wc)) return done('already_logged_in')

    // ---- layar 1: email ----
    let step = await waitStep(wc, 15000, (x) => x.email || x.password || x.code)
    if (step.loggedIn) return done('already_logged_in')
    if (!step.snap) return done('form_not_found', 'Form login nggak muncul (halaman kosong/timeout)')
    if (step.snap.captcha) return done('captcha', 'Muse minta captcha/security check')
    if (!step.snap.email) return done('form_not_found', `Input email nggak ketemu. Layar: ${step.snap.text.slice(0, 90)}`)

    if (!(await wc.executeJavaScript(fillScript('email', input.email)).catch(() => false))) {
      return done('form_not_found', 'Gagal isi email')
    }
    const clickRes = await wc.executeJavaScript(clickScript('email', '^(continue|next)$')).catch((e) => `err:${String(e)}`)
    console.log('[relogin] step1', JSON.stringify({ url: step.snap.url, btns: step.snap.buttons, clickRes }))

    // ---- layar 2: password / kode / langsung masuk ----
    step = await waitStep(wc, 15000, (x) => x.password || x.code || x.wrong || x.captcha)
    console.log(
      '[relogin] step2',
      JSON.stringify({
        loggedIn: step.loggedIn,
        snap: step.snap && {
          url: step.snap.url,
          email: step.snap.email,
          password: step.snap.password,
          code: step.snap.code,
          sentEmail: step.snap.codeSentToEmail,
          auth: step.snap.authenticator,
          passkey: step.snap.passkey,
          wrong: step.snap.wrong,
          captcha: step.snap.captcha,
          btns: step.snap.buttons,
          text: step.snap.text.slice(0, 160)
        }
      })
    )
    if (step.loggedIn) return done('ok')
    if (!step.snap) return done('timeout', 'Layar setelah email nggak muncul')
    if (step.snap.captcha) return done('captcha', 'Muse minta captcha/security check')

    if (step.snap.password) {
      if (!(await wc.executeJavaScript(fillScript('password', input.password)).catch(() => false))) {
        return done('form_not_found', 'Gagal isi password')
      }
      await wc.executeJavaScript(clickScript('password', '^(continue|log in|sign in|next|verify)$')).catch(() => {})
      step = await waitStep(wc, 20000, (x) => x.code || x.passkey || x.wrong || x.captcha)
      if (step.loggedIn) return done('ok')
      if (step.snap?.captcha) return done('captcha', 'Muse minta captcha/security check')
      if (step.snap?.wrong) return done('bad_credentials', 'Password ditolak')
      if (step.snap?.password && !step.snap.code && !step.snap.authenticator && !step.snap.passkey) {
        return done('bad_credentials', 'Masih di layar password (login nggak maju)')
      }
      if (!step.snap) return done('timeout', 'Layar setelah password nggak muncul')
    }

    // ---- layar 3: kode (email code / authenticator TOTP / passkey) ----
    const cur = step.snap
    if (cur && (cur.code || cur.authenticator || cur.passkey)) {
      if (cur.codeSentToEmail) return done('needs_email_code', 'Muse minta kode yang dikirim ke email — login manual')
      if (!cur.code) {
        if (cur.passkey) return done('needs_passkey', 'Muse minta passkey/security key — login manual')
        return done('needs_2fa', 'Muse minta langkah 2FA yang nggak dikenali — login manual')
      }
      if (!input.totp) return done('needs_2fa', 'Muse minta kode authenticator, tapi TOTP belum disimpan di akun')
      if (cur.authenticator === false && cur.passkey) return done('needs_passkey', 'Muse minta passkey/security key — login manual')

      const totp = generateTotp(input.totp.secret, { digits: input.totp.digits, period: input.totp.period, now: Date.now() + 1500 })
      if (!(await wc.executeJavaScript(fillScript('code', totp.code)).catch(() => false))) {
        return done('form_not_found', 'Gagal isi kode 2FA')
      }
      await wc.executeJavaScript(clickScript('code', '^(confirm|verify|continue|submit|log in|sign in)$')).catch(() => {})
      step = await waitStep(wc, 20000, (x) => x.wrong || x.captcha)
      if (step.loggedIn) return done('ok')
      if (step.snap?.captcha) return done('captcha', 'Muse minta captcha/security check')
      if (step.snap?.wrong) return done('bad_credentials', 'Kode 2FA ditolak')
      if (step.snap?.code) return done('bad_credentials', 'Kode 2FA masih diminta (mungkin kadaluarsa)')
      return done('timeout', `Login belum selesai setelah kode 2FA${step.snap ? ': ' + step.snap.text.slice(0, 80) : ''}`)
    }

    if (await isLoggedIn(wc)) return done('ok')
    return done('timeout', `Layar tak dikenal${cur ? ': ' + cur.text.slice(0, 90) : ''}`)
  } catch (err) {
    return done('error', err instanceof Error ? err.message : String(err))
  } finally {
    try {
      win?.destroy()
    } catch {
      /* noop */
    }
  }
}
