import { BrowserWindow } from 'electron'
import type { QuotaSnapshot } from '../shared/types'
import { partitionOf } from './views'
import { isLoggedOutPage, pageState, wakeMuse } from './museweb'

export interface QuotaProbePayload {
  url: string
  title: string
  text: string
  bars: { now: string | null; max: string | null; label: string | null }[]
}

interface PageCheck {
  url: string
  title: string
  text: string
}

interface ProbeStage {
  stage?: string
  url?: string
  title?: string
  text?: string
  bars?: unknown
}

const HOME_URL = 'https://muse.ai/'

/**
 * Jalanin di halaman muse.ai:
 * buka dock menu (tombol Settings, data-testid="hatch-dock-more") → klik menuitem "Settings" →
 * tunggu dialog Settings → baca section Usage (dialog.innerText + progressbar) → tutup dialog.
 * Idempotent: kalau dialog Usage-nya udah kebuka, langsung baca.
 */
const OPEN_AND_READ_SCRIPT = `(async () => {
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const poke = (el) => {
    try { el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1 })); } catch {}
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };
  const findDialog = () => [...document.querySelectorAll('[role=dialog]')].find((d) => {
    const t = d.innerText || '';
    return /Usage/i.test(t) && /%\\s*used/i.test(t);
  });
  let dlg = findDialog();
  if (!dlg) {
    const trigger = document.querySelector('[data-testid="hatch-dock-more"]') || [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Settings');
    if (!trigger) return { stage: 'no-trigger', url: location.href, title: document.title, text: clean(document.body.innerText).slice(0, 400), bars: [] };
    poke(trigger);
    for (let i = 0; i < 25 && !document.querySelector('[role=menu]'); i++) await sleep(100);
    const menu = document.querySelector('[role=menu]');
    const item = [...(menu ? menu.querySelectorAll('[role=menuitem]') : [])].find((m) => /^settings/i.test(clean(m.innerText)) || /^settings/i.test(clean(m.textContent)));
    if (!item) return { stage: 'no-menu-item', url: location.href, title: document.title, text: menu ? clean(menu.innerText).slice(0, 300) : clean(document.body.innerText).slice(0, 300), bars: [] };
    poke(item);
    for (let i = 0; i < 40 && !(dlg = findDialog()); i++) await sleep(100);
  }
  if (!dlg) return { stage: 'no-dialog', url: location.href, title: document.title, text: clean(document.body.innerText).slice(0, 400), bars: [] };
  const bars = [...dlg.querySelectorAll('[role="progressbar"]')].map((el) => ({ now: el.getAttribute('aria-valuenow'), max: el.getAttribute('aria-valuemax'), label: el.getAttribute('aria-label') }));
  const payload = { url: location.href, title: document.title, text: (dlg.innerText || '').slice(0, 4000), bars };
  try {
    const closeBtn = [...dlg.querySelectorAll('button')].find((b) => /close/i.test(b.getAttribute('aria-label') || '') || clean(b.textContent) === 'Close');
    if (closeBtn) poke(closeBtn);
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  } catch {}
  await sleep(150);
  return payload;
})()`

const PAGE_CHECK_SCRIPT = `({ url: location.href, title: document.title, text: (document.body && document.body.innerText ? document.body.innerText : '').slice(0, 800) })`

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)))
}

/**
 * Parser buat dialog Settings → General → Usage:
 *   "Usage\nFree plan\nWeekly limit resets on <date>\n0% used\nAdditional tokens\nNever expires\n0% used (1B tokens left)\nUpgrade"
 * + progressbar aria-label "Free plan" / "Additional tokens" (aria-valuenow / aria-valuemax).
 */
export function parseQuotaPayload(
  p: QuotaProbePayload
): Pick<QuotaSnapshot, 'weeklyUsedPct' | 'resetText' | 'extraTokensText' | 'planText'> {
  const text = p.text ?? ''
  let weekly: number | null = null
  let extra: string | null = null
  let plan: string | null = null

  // 1) progress bar — label "Free plan" = kuota mingguan, label "Additional tokens" = token tambahan
  for (const b of p.bars ?? []) {
    if (b.now === null || b.max === null) continue
    const now = Number(b.now)
    const max = Number(b.max)
    if (!Number.isFinite(now) || !Number.isFinite(max) || max <= 0) continue
    const pct = clampPct((now / max) * 100)
    const label = (b.label ?? '').trim()
    if (/additional|extra|bonus/i.test(label)) {
      if (!extra) extra = `${pct}% used`
      continue
    }
    if (weekly === null) {
      weekly = pct
      if (!plan && /\bplan\b/i.test(label)) plan = label
    }
  }

  // 2) teks dialog
  const planM = /\b([A-Z][A-Za-z]+)\s+plan\b/.exec(text)
  if (!plan && planM) plan = planM[0].trim()

  const resetM = /weekly limit resets on\s+([^\n]+)/i.exec(text)
  const resetText = resetM ? resetM[1].trim().slice(0, 60) : null

  if (weekly === null) {
    const weeklyM = /weekly limit resets on[^\n]*\n\s*([0-9]{1,3}(?:[.,][0-9]+)?)\s*%/i.exec(text)
    if (weeklyM) weekly = clampPct(Number(weeklyM[1].replace(',', '.')))
  }
  if (weekly === null) {
    const usedM = /([0-9]{1,3}(?:[.,][0-9]+)?)\s*%\s*used/i.exec(text)
    if (usedM) weekly = clampPct(Number(usedM[1].replace(',', '.')))
  }

  const extraM = /additional tokens\s*\n?\s*[^\n]*\n?\s*([0-9]{1,3}(?:[.,][0-9]+)?)\s*%\s*used\s*(\([^)]*\))?/i.exec(text)
  if (extraM) {
    const exp = /Never expires|Expires[^\n]*/i.exec(text)
    extra = `${extraM[1]}% used${extraM[2] ? ' ' + extraM[2] : ''}${exp ? ' · ' + exp[0] : ''}`.trim()
  }

  return { weeklyUsedPct: weekly, resetText, extraTokensText: extra, planText: plan }
}

/**
 * Buka beranda muse.ai di jendela tersembunyi pakai session akun, buka Settings → Usage,
 * baca kuota mingguan + token tambahan, lalu tutup dialognya.
 */
export async function probeQuota(accountId: string): Promise<QuotaSnapshot> {
  const startedAt = Date.now()
  const base: QuotaSnapshot = {
    checkedAt: startedAt,
    ok: false,
    weeklyUsedPct: null,
    resetText: null,
    extraTokensText: null,
    planText: null,
    rawText: null,
    pageUrl: null,
    error: null
  }

  let probe: BrowserWindow | null = null
  try {
    probe = new BrowserWindow({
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
    const wc = probe.webContents
    await wc.loadURL(HOME_URL).catch((err: unknown) => {
      throw new Error(`Halaman Muse gagal dibuka: ${err instanceof Error ? err.message : String(err)}`)
    })

    // VM Muse bisa lagi tidur → halaman berhenti di shell kosong (dock Settings nggak ada).
    // Bangunin VM-nya, reload, baru lanjut buka dialog Settings → Usage.
    for (let attempt = 0; attempt < 3; attempt++) {
      const st = await pageState(wc)
      if (isLoggedOutPage(st.url, st.text)) {
        return { ...base, pageUrl: st.url || null, error: 'Sesi belum login (diarahkan ke halaman login)' }
      }
      if (st.ready) break
      await wakeMuse(wc, attempt)
      await delay(1200 + attempt * 700)
      await wc.loadURL(HOME_URL).catch(() => {
        /* biar loop bawah yang nilai */
      })
    }

    const deadline = Date.now() + 25000
    let payload: QuotaProbePayload | null = null
    let stage = ''
    let lastCheck: PageCheck | null = null

    while (Date.now() < deadline) {
      await delay(700)
      const check = (await wc.executeJavaScript(PAGE_CHECK_SCRIPT).catch(() => null)) as PageCheck | null
      if (check) lastCheck = check
      if (check && isLoggedOutPage(check.url ?? '', check.text ?? '')) {
        return { ...base, pageUrl: check.url ?? null, error: 'Sesi belum login (diarahkan ke halaman login)' }
      }
      const raw = (await wc
        .executeJavaScript(OPEN_AND_READ_SCRIPT)
        .catch((err: unknown) => ({ stage: 'err:' + (err instanceof Error ? err.message : String(err)) }))) as QuotaProbePayload | ProbeStage | null
      const st = raw as ProbeStage | null
      if (raw && Array.isArray((raw as QuotaProbePayload).bars) && st && st.stage === undefined) {
        payload = raw as QuotaProbePayload
        break
      }
      if (st && typeof st.stage === 'string') stage = st.stage
    }

    if (!payload) {
      const lc: PageCheck | null = lastCheck
      return {
        ...base,
        pageUrl: lc?.url ?? null,
        rawText: lc?.text ? lc.text.slice(0, 600) : null,
        error: stage && stage !== 'no-trigger' ? `Panel kuota (Settings → Usage) nggak kebuka (${stage})` : 'Panel kuota (Settings → Usage) nggak ketemu di halaman'
      }
    }

    const parsed = parseQuotaPayload(payload)
    const ok = parsed.weeklyUsedPct !== null || parsed.resetText !== null || parsed.extraTokensText !== null
    return {
      ...base,
      ...parsed,
      ok,
      error: ok ? null : 'Data kuota nggak ketemu di dialog Settings → Usage',
      pageUrl: payload.url ?? null,
      rawText: (payload.text ?? '').slice(0, 2000)
    }
  } catch (err) {
    return { ...base, error: err instanceof Error ? err.message : String(err) }
  } finally {
    try {
      probe?.destroy()
    } catch {
      /* noop */
    }
  }
}
