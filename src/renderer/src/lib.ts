import { makeT } from './i18n'

export function formatCode(code: string): string {
  const mid = Math.ceil(code.length / 2)
  return `${code.slice(0, mid)} ${code.slice(mid)}`
}

export function initials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function hueFor(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h) % 360
}

/** "Resets in 3 days" → "reset 3d" biar muat di kartu akun. */
export function shortReset(resetText: string | null | undefined): string {
  if (!resetText) return ''
  const t = resetText.trim()
  let m = /(\d+)\s*day/i.exec(t)
  if (m) return `reset ${m[1]}d`
  m = /(\d+)\s*hour/i.exec(t)
  if (m) return L('reset {n}j', { n: m[1] })
  m = /(\d+)\s*week/i.exec(t)
  if (m) return `reset ${m[1]}mgg`
  m = /(\d+)\s*min/i.exec(t)
  if (m) return `reset ${m[1]}mnt`
  return truncate(t, 16)
}

const L = makeT({
  'baru aja': 'just now',
  '{n} mnt lalu': '{n}m ago',
  '{n} jam lalu': '{n}h ago',
  '{n} hari lalu': '{n}d ago'
})

export function timeAgo(ts: number, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 45) return L('baru aja')
  const m = Math.round(s / 60)
  if (m < 60) return L('{n} mnt lalu', { n: m })
  const h = Math.round(m / 60)
  if (h < 24) return L('{n} jam lalu', { n: h })
  return L('{n} hari lalu', { n: Math.round(h / 24) })
}

export function hostOf(url: string): string {
  try {
    const u = new URL(url)
    return u.host + (u.pathname === '/' ? '' : u.pathname)
  } catch {
    return url
  }
}

export function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

export function avgQuotaPct(quotas: (number | null | undefined)[]): number | null {
  const nums = quotas.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
  if (nums.length === 0) return null
  return Math.round(nums.reduce((a, b) => a + b, 0) / nums.length)
}

/** Baca File dari input jadi data URL (buat lampiran gambar Panel / Ruang Grup). */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error ?? new Error('Gagal baca file'))
    r.readAsDataURL(file)
  })
}

/** Download teks (mis. transkrip Markdown) sebagai file lewat anchor blob. */
export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

/** Cap waktu buat nama file: 2026-12-22-2145 */
export function fileStamp(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}
