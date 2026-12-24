import type { WebContents } from 'electron'

/**
 * Helper kecil buat ngobrol sama app web muse.ai dari dalam halaman (lewat executeJavaScript).
 * Halaman muse.ai (walau masih blank/prehydration) tetap asal-origin muse.ai, jadi fetch('/api/...')
 * otomatis bawa cookie sesi akun.
 */

export const MUSE_HOME = 'https://muse.ai/'
export const MUSE_THREAD_NEW = 'https://muse.ai/thread/new'

export interface MuseWakeResult {
  vmId: string | null
  vmState: string | null
  wakeStatus: number | null
  error: string | null
}

export interface MusePageState {
  url: string
  title: string
  /** true kalau app-nya udah kebuka penuh (composer + dock kelihatan), bukan shell prehydration kosong */
  ready: boolean
  text: string
}

export const PAGE_STATE_SCRIPT = `(() => {
  const vis = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };
  const ta = document.querySelector('textarea[placeholder="Message"]');
  const dock = document.querySelector('[data-testid="hatch-chat-switcher-trigger"], [data-testid="hatch-dock-more"]');
  return { url: location.href, title: document.title, ready: !!(vis(ta) && dock), text: ((document.body && document.body.innerText) || '').slice(0, 400) };
})()`

export async function pageState(wc: WebContents): Promise<MusePageState> {
  const res = (await wc.executeJavaScript(PAGE_STATE_SCRIPT).catch(() => null)) as MusePageState | null
  return res ?? { url: '', title: '', ready: false, text: '' }
}

function isLoggedOutUrl(url: string): boolean {
  return /\/(join|login|signin|sign-in|auth)(\/|\?|$)/i.test(url)
}

/**
 * "Belum login" kelihatan dari dua tanda: URL dilempar ke halaman login
 * (muse.ai/?return_to=..., /join, /login, ...) atau teksnya form login standarnya.
 */
export function isLoggedOutPage(url: string, text: string): boolean {
  const u = url || ''
  if (isLoggedOutUrl(u)) return true
  if (/[?&]return_to=/i.test(u)) return true
  if (/log in or create an account/i.test(text || '')) return true
  if (/mobile number or email \(required\)/i.test(text || '')) return true
  return false
}

/**
 * Bangunin VM Muse yang lagi tidur. Payload sengaja lengkap ala app-nya
 * (connect_attempt_id + wake_trigger + open_id + away_ms) — tanpa itu server cuma balas
 * wake_requested tanpa VM-nya beneran naik (ketes: dial WS tetep gagal).
 */
export async function wakeMuse(wc: WebContents, retryCount = 0): Promise<MuseWakeResult> {
  const script = `(async () => {
    try {
      const s = await fetch('/api/session', { cache: 'no-store' }).then((r) => r.json());
      const vm = s.vm_id || (s.vms && s.vms[0] && s.vms[0].id) || null;
      if (!vm) return { vmId: null, vmState: s.vm_state || null, wakeStatus: null, error: 'vm_id nggak ketemu di /api/session' };
      const r = await fetch('/api/hatch/vm/wake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          vm_id: vm,
          retry_count: ${Math.max(0, Math.floor(retryCount))},
          connect_attempt_id: crypto.randomUUID(),
          wake_trigger: 'foreground',
          open_id: crypto.randomUUID(),
          away_ms: 0
        })
      });
      return { vmId: vm, vmState: s.vm_state || null, wakeStatus: r.status, error: r.ok ? null : 'HTTP ' + r.status };
    } catch (e) {
      return { vmId: null, vmState: null, wakeStatus: null, error: String(e) };
    }
  })()`
  const res = (await wc.executeJavaScript(script).catch((e: unknown) => ({
    vmId: null,
    vmState: null,
    wakeStatus: null,
    error: e instanceof Error ? e.message : String(e)
  }))) as MuseWakeResult | null
  return res ?? { vmId: null, vmState: null, wakeStatus: null, error: 'script wake kosong' }
}
