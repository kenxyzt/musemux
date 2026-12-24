/**
 * Alert webhook minimalis: POST JSON ke satu URL (cocok buat Discord / Slack incoming webhook /
 * receiver generic). Body: { content, text, event, ts, ...data } — Discord baca `content`,
 * Slack baca `text`, sisanya buat debugging.
 *
 * Dedupe: event + key yang sama nggak dikirim lagi dalam `dedupeMs` (default 5 menit).
 */

export interface AlertPayload {
  event: string
  text: string
  data?: Record<string, unknown>
}

export interface AlertResult {
  ok: boolean
  status?: number
  error?: string
}

export async function postAlert(url: string, payload: AlertPayload): Promise<AlertResult> {
  const u = (url ?? '').trim()
  if (!/^https?:\/\//i.test(u)) return { ok: false, error: 'Webhook URL kosong / nggak valid' }
  try {
    const res = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: payload.text, text: payload.text, event: payload.event, ts: Date.now(), ...(payload.data ?? {}) }),
      signal: AbortSignal.timeout(6000)
    })
    return { ok: res.ok, status: res.status, error: res.ok ? undefined : `HTTP ${res.status}` }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export class AlertBus {
  private url = ''
  private lastSent = new Map<string, number>()

  configure(url: string): void {
    this.url = (url ?? '').trim()
    if (!/^https?:\/\//i.test(this.url)) this.url = ''
  }

  get hasUrl(): boolean {
    return this.url !== ''
  }

  /** Kirim alert kalau URL di-set & belum kena dedupe. Return null kalau di-skip. */
  async emit(payload: AlertPayload, dedupeKey?: string, dedupeMs = 5 * 60 * 1000): Promise<AlertResult | null> {
    if (!this.hasUrl) return null
    const key = dedupeKey ?? payload.event
    const now = Date.now()
    if ((this.lastSent.get(key) ?? 0) + dedupeMs > now) return null
    this.lastSent.set(key, now)
    const res = await postAlert(this.url, payload)
    if (!res.ok) console.warn('[alerts] gagal kirim', payload.event, res.error)
    return res
  }
}
