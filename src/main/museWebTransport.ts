import { app, BrowserWindow, nativeImage, type WebContents } from 'electron'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GatewayError, type ChatMessage, type MuseTransport } from './gateway'
import { partitionOf } from './views'
import { isLoggedOutPage, MUSE_THREAD_NEW, pageState, wakeMuse, type MusePageState } from './museweb'

/**
 * Transport "web-session": jalanin muse.ai di jendela tersembunyi pakai partisi akun,
 * lalu otomatisasi UI-nya — buka /thread/new, (bangunin VM kalau tidur), ketik prompt di
 * composer, klik Send, terus baca jawaban assistant dari DOM (streaming dengan diff teks).
 *
 * Semua yang dilakuin = hal yang sama kayak orang ngetik di halaman chat (cookie, UA, dan
 * fingerprint = sesi Electron akun itu sendiri). Tiap request = satu thread baru (stateless).
 */

const READY_TIMEOUT_MS = 12000
const ANSWER_TIMEOUT_MS = 1200000
/** berapa lama teks jawaban harus diam (dan tombol Stop udah ilang) sebelum dianggap selesai */
const STILL_MS = 1600
const POLL_MS = 420
const MAX_PROMPT_CHARS = 400000

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function readScript(before: number): string {
  return `(() => {
  const items = [...document.querySelectorAll('[data-message-item]')];
  const asst = items.filter((m) => m.getAttribute('data-message-role') === 'assistant');
  const last = asst.length > ${Math.max(0, Math.floor(before))} ? asst[asst.length - 1] : null;
  let text = '';
  if (last) {
    const body = last.querySelector('[data-hatch-assistant-message-body]');
    text = body ? (body.innerText || '') : (last.innerText || '');
  }
  return { asstCount: asst.length, stop: !!document.querySelector('button[aria-label="Stop"]'), text, url: location.href };
})()`
}

const COUNT_ASST_SCRIPT = `document.querySelectorAll('[data-message-item][data-message-role="assistant"]').length`

function composePrompt(messages: ChatMessage[]): string {
  const clean = messages.filter((m) => m.content.trim() !== '' || (m.images?.length ?? 0) > 0)
  let prompt: string
  if (clean.length === 1 && clean[0].role === 'user') {
    prompt = clean[0].content
  } else {
    prompt = clean
      .map((m) => `${m.role === 'system' ? 'System' : m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
      .join('\n\n')
  }
  if (prompt.length > MAX_PROMPT_CHARS) prompt = `${prompt.slice(0, MAX_PROMPT_CHARS)}\n…(dipotong)`
  return prompt
}

function sendScript(prompt: string): string {
  const lit = JSON.stringify(prompt)
  return `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const ta = document.querySelector('textarea[placeholder="Message"]');
    if (!ta) return { ok: false, why: 'no-textarea' };
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    for (let i = 0; i < 10; i++) {
      ta.focus();
      setter.call(ta, ${lit});
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(260);
      const btn = document.querySelector('button[aria-label="Send"]');
      if (btn) { btn.click(); return { ok: true }; }
      await sleep(300);
    }
    return { ok: false, why: 'send-button-missing' };
  })()`
}

/** Tunggu jumlah pesan assistant stabil (histori thread lama sering render belakangan). */
async function stableAssistantCount(wc: WebContents): Promise<number> {
  let last = -1
  let equal = 0
  for (let i = 0; i < 16; i++) {
    const n = (await wc.executeJavaScript(COUNT_ASST_SCRIPT).catch(() => last)) as number
    if (n === last) {
      equal++
      if (equal >= 2) return n
    } else {
      equal = 0
      last = n
    }
    await delay(400)
  }
  return last < 0 ? 0 : last
}

/** potongan baru dari teks yang berubah (delta non-negatif biar client nggak dapat teks dobel) */
function suffixDiff(prev: string, next: string): string {
  if (next.startsWith(prev)) return next.slice(prev.length)
  let i = 0
  const max = Math.min(prev.length, next.length)
  while (i < max && prev[i] === next[i]) i++
  return next.slice(i)
}

async function waitReady(wc: WebContents, ms: number, signal: AbortSignal): Promise<MusePageState> {
  const end = Date.now() + ms
  let st = await pageState(wc)
  while (!st.ready && Date.now() < end) {
    if (signal.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
    await delay(450)
    st = await pageState(wc)
    if (isLoggedOutPage(st.url, st.text)) return st
  }
  return st
}

const ATTACH_DATA_URL_RE = /^data:image\/([a-z0-9.+-]+);base64,([\s\S]+)$/i
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_MAX_DIM = 1600
const IMAGE_COMPRESS_ABOVE = Math.round(1.5 * 1024 * 1024)

/** Kecilin gambar (maks 1600px sisi terpanjang, JPEG q85) biar upload ke Muse lebih cepat. Gagal → file asli. */
function optimizeImage(buf: Buffer): { buf: Buffer; jpeg: boolean } {
  try {
    if (buf.length <= IMAGE_COMPRESS_ABOVE) {
      const probe = nativeImage.createFromBuffer(buf)
      if (probe.isEmpty()) return { buf, jpeg: false }
      const { width, height } = probe.getSize()
      if (Math.max(width, height) <= IMAGE_MAX_DIM) return { buf, jpeg: false }
      const scale = IMAGE_MAX_DIM / Math.max(width, height)
      const out = probe
        .resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' })
        .toJPEG(85)
      return out.length > 0 ? { buf: out, jpeg: true } : { buf, jpeg: false }
    }
    const img = nativeImage.createFromBuffer(buf)
    if (img.isEmpty()) return { buf, jpeg: false }
    const { width, height } = img.getSize()
    const scale = Math.min(1, IMAGE_MAX_DIM / Math.max(width, height))
    const sized = scale < 1 ? img.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' }) : img
    const out = sized.toJPEG(85)
    return out.length > 0 && out.length < buf.length ? { buf: out, jpeg: true } : { buf, jpeg: false }
  } catch {
    return { buf, jpeg: false }
  }
}

/** Gambar (data URL / http URL) → file temp di disk, biar bisa dipilih lewat input[type=file] Muse. */
async function imageToTempFile(src: string, idx: number, dir: string): Promise<string> {
  const s = src.trim()
  const m = ATTACH_DATA_URL_RE.exec(s)
  if (m) {
    const raw = m[1].toLowerCase()
    const ext = raw === 'jpeg' ? 'jpg' : raw.replace(/[^a-z0-9]/g, '') || 'png'
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0) throw new GatewayError(400, 'invalid_image', 'Data gambar kosong / base64-nya rusak.')
    if (buf.length > MAX_IMAGE_BYTES) throw new GatewayError(400, 'invalid_image', 'Gambar kegedean (maks 8MB).')
    const opt = optimizeImage(buf)
    const p = join(dir, `img-${Date.now()}-${idx}.${opt.jpeg ? 'jpg' : ext}`)
    writeFileSync(p, opt.buf)
    return p
  }
  if (/^https?:\/\//i.test(s)) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 20000)
    try {
      const res = await fetch(s, { signal: ctrl.signal })
      if (!res.ok) throw new GatewayError(400, 'invalid_image', `Gagal ngambil gambar dari URL (HTTP ${res.status}).`)
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      if (!type.startsWith('image/')) throw new GatewayError(400, 'invalid_image', `URL itu bukan gambar (content-type: ${type || 'kosong'}).`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > MAX_IMAGE_BYTES) throw new GatewayError(400, 'invalid_image', 'Gambar dari URL kegedean (maks 8MB).')
      const ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'png'
      const opt = optimizeImage(buf)
      const p = join(dir, `img-${Date.now()}-${idx}.${opt.jpeg ? 'jpg' : ext}`)
      writeFileSync(p, opt.buf)
      return p
    } finally {
      clearTimeout(timer)
    }
  }
  throw new GatewayError(400, 'invalid_image', 'Format gambar nggak didukung (pakai data URL atau http/https).')
}

/** Hitung thumbnail lampiran (blob:) di komposer + file yang masih nunggu di input. */
const ATTACH_STATE_SCRIPT = `(() => {
  const root = document.querySelector('[data-hatch-composer-root]');
  const scope = root || document.body;
  const thumbs = [...scope.querySelectorAll('img')].filter((i) => (i.src || '').startsWith('blob:')).length;
  const inp = document.querySelector('input[type=file]');
  return { thumbs, pending: inp && inp.files ? inp.files.length : 0 };
})()`

/**
 * Tempelin file ke input[type=file] Muse lewat CDP DOM.setFileInputFiles (sama kayak user milih file).
 * Halaman kadang belum mature (VM baru bangun) → input ke-ignore; deteksi lewat thumbnail blob:
 * dan coba ulang beberapa kali.
 */
async function attachFiles(wc: WebContents, files: string[], signal: AbortSignal): Promise<void> {
  let lastErr = ''
  for (let attempt = 0; attempt < 4; attempt++) {
    if (signal.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
    let set = false
    try {
      wc.debugger.attach('1.3')
      try {
        await wc.debugger.sendCommand('DOM.enable')
        const doc = (await wc.debugger.sendCommand('DOM.getDocument', { depth: 1 })) as { root?: { nodeId?: number } }
        const rootId = doc.root?.nodeId
        const q = rootId
          ? ((await wc.debugger.sendCommand('DOM.querySelector', { nodeId: rootId, selector: 'input[type=file]' })) as { nodeId?: number })
          : null
        if (q && q.nodeId) {
          await wc.debugger.sendCommand('DOM.setFileInputFiles', { files, nodeId: q.nodeId })
          set = true
        } else {
          lastErr = 'input file nggak ketemu'
        }
      } finally {
        try {
          wc.debugger.detach()
        } catch {
          /* noop */
        }
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err)
      set = false
    }
    if (!set) {
      await delay(800)
      continue
    }
    const end = Date.now() + 9000
    while (Date.now() < end) {
      if (signal.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
      await delay(400)
      const st = (await wc.executeJavaScript(ATTACH_STATE_SCRIPT).catch(() => null)) as { thumbs: number; pending: number } | null
      if (st && st.thumbs >= files.length) {
        await delay(350)
        return
      }
    }
    lastErr = 'thumbnail lampiran nggak muncul'
    await wc.executeJavaScript(`(() => { const i = document.querySelector('input[type=file]'); if (i) { try { i.value = '' } catch {} } return 1 })()`).catch(() => 0)
  }
  throw new GatewayError(502, 'attach_failed', `Gagal nempelin gambar ke composer Muse${lastErr ? ` (${lastErr})` : ''}.`)
}

export interface WebSessionTransportDeps {
  /** true = pakai 1 thread Muse per akun (disimpan di vault), bukan thread baru tiap request */
  reuseThread(): boolean
  threadUrlOf(accountId: string): string | null
  /** url '' = hapus thread tersimpan */
  rememberThreadUrl(accountId: string, url: string): void
}

export class WebSessionTransport implements MuseTransport {
  name = 'muse-web'
  ready = true
  private deps: WebSessionTransportDeps

  constructor(deps: WebSessionTransportDeps) {
    this.deps = deps
  }

  async *chat(accountId: string, messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string> {
    const images = messages.flatMap((m) => m.images ?? [])
    let prompt = composePrompt(messages)
    if (!prompt.trim() && images.length > 0) prompt = 'Tolong lihat gambar yang aku lampirkan.'
    const tempFiles: string[] = []
    const reuse = this.deps.reuseThread()
    const savedThread = reuse ? this.deps.threadUrlOf(accountId) : null
    const startUrl = savedThread && /^https?:\/\/muse\.ai\/thread\//i.test(savedThread) ? savedThread : MUSE_THREAD_NEW
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        partition: partitionOf(accountId),
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
        spellcheck: false
      }
    })
    const wc = win.webContents
    const onAbort = (): void => {
      try {
        win.destroy()
      } catch {
        /* noop */
      }
    }

    try {
      if (signal.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
      signal.addEventListener('abort', onAbort, { once: true })

      await wc.loadURL(startUrl).catch((err: unknown) => {
        throw new GatewayError(502, 'upstream_error', `Halaman Muse gagal dibuka: ${err instanceof Error ? err.message : String(err)}`)
      })

      let st = await pageState(wc)
      if (isLoggedOutPage(st.url, st.text)) {
        throw new GatewayError(503, 'account_not_logged_in', 'Akun ini belum login di muse.ai — login dulu di tab akunnya.')
      }

      // VM Muse bisa lagi tidur: halaman berhenti di shell kosong sampai gateway-nya nyambung.
      // Bangunin VM-nya, reload, tunggu composer + dock muncul.
      for (let attempt = 0; attempt < 3 && !st.ready; attempt++) {
        await wakeMuse(wc, attempt)
        await delay(1200 + attempt * 700)
        if (signal.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
        await wc.loadURL(startUrl).catch(() => {
          /* biar waitReady yang nilai */
        })
        st = await waitReady(wc, READY_TIMEOUT_MS, signal)
        if (isLoggedOutPage(st.url, st.text)) {
          throw new GatewayError(503, 'account_not_logged_in', 'Akun ini belum login di muse.ai — login dulu di tab akunnya.')
        }
      }
      if (!st.ready) {
        throw new GatewayError(502, 'vm_unavailable', 'VM Muse belum siap (wake gagal atau makan waktu). Coba lagi sebentar lagi.')
      }

      // Thread lama udah nggak valid (di-redirect ke beranda dll) → lupain, bikin thread baru
      if (reuse && savedThread && !/\/thread\/[0-9a-z-]+/i.test(st.url)) {
        this.deps.rememberThreadUrl(accountId, '')
        await wc.loadURL(MUSE_THREAD_NEW).catch(() => {
          /* biar waitReady yang nilai */
        })
        st = await waitReady(wc, READY_TIMEOUT_MS, signal)
        if (!st.ready) throw new GatewayError(502, 'vm_unavailable', 'Halaman thread baru Muse belum siap.')
      }

      const before = await stableAssistantCount(wc)

      // Lampirin gambar ke composer Muse (kalau ada) sebelum kirim
      if (images.length > 0) {
        const dir = join(app.getPath('temp'), 'musemux-attach')
        mkdirSync(dir, { recursive: true })
        for (let i = 0; i < images.length; i++) tempFiles.push(await imageToTempFile(images[i], i, dir))
        await attachFiles(wc, tempFiles, signal)
      }

      const sent = (await wc
        .executeJavaScript(sendScript(prompt))
        .catch((err: unknown) => ({ ok: false, why: err instanceof Error ? err.message : String(err) }))) as { ok: boolean; why?: string }
      if (!sent.ok) {
        throw new GatewayError(502, 'send_failed', `Gagal ngirim pesan ke Muse (${sent.why ?? 'unknown'})`)
      }

      let prev = ''
      let lastChange = Date.now()
      let done = false
      let remembered = savedThread ?? ''
      const t0 = Date.now()
      while (Date.now() - t0 < ANSWER_TIMEOUT_MS) {
        if (signal.aborted) throw new GatewayError(499, 'aborted', 'Dibatalkan')
        await delay(POLL_MS)
        const s = (await wc.executeJavaScript(readScript(before)).catch(() => null)) as { asstCount: number; stop: boolean; text: string; url?: string } | null
        if (!s) continue
        if (reuse && s.url) {
          const cleanUrl = String(s.url).split(/[?#]/)[0]
          if (/^https:\/\/muse\.ai\/thread\/[0-9a-z-]+$/i.test(cleanUrl) && cleanUrl !== remembered) {
            remembered = cleanUrl
            this.deps.rememberThreadUrl(accountId, cleanUrl)
          }
        }
        const text = s.text || ''
        if (text !== prev) {
          const diff = suffixDiff(prev, text)
          if (diff) yield diff
          prev = text
          lastChange = Date.now()
        }
        if (s.asstCount > before && prev.trim().length > 0 && !s.stop && Date.now() - lastChange > STILL_MS) {
          done = true
          break
        }
      }
      if (!done) throw new GatewayError(504, 'upstream_timeout', 'Muse belum selesai jawab dalam batas waktu.')
    } finally {
      signal.removeEventListener('abort', onAbort)
      for (const f of tempFiles) {
        try {
          unlinkSync(f)
        } catch {
          /* noop */
        }
      }
      try {
        win.destroy()
      } catch {
        /* noop */
      }
    }
  }
}
