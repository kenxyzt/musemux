import { createHmac } from 'node:crypto'

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export interface TotpParams {
  secret: string
  digits: number
  period: number
  label: string | null
}

export interface TotpCode {
  code: string
  remaining: number
}

export function normalizeBase32(raw: string): string {
  return raw.replace(/[\s-]/g, '').replace(/=+$/g, '').toUpperCase()
}

export function decodeBase32(raw: string): Buffer {
  const clean = normalizeBase32(raw)
  if (!clean) throw new Error('Secret 2FA kosong')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch)
    if (idx === -1) throw new Error(`Karakter base32 nggak valid: "${ch}"`)
    value = ((value << 5) | idx) >>> 0
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  if (out.length === 0) throw new Error('Secret 2FA nggak bisa dibaca')
  return Buffer.from(out)
}

/** Terima base32 polos atau link otpauth://totp/... */
export function parseTotpInput(raw: string): TotpParams {
  const input = raw.trim()
  if (!input) throw new Error('Secret 2FA kosong')

  if (input.toLowerCase().startsWith('otpauth://')) {
    let url: URL
    try {
      url = new URL(input)
    } catch {
      throw new Error('Link otpauth:// nggak bisa dibaca')
    }
    const secret = url.searchParams.get('secret') ?? ''
    if (!secret) throw new Error('Link otpauth:// nggak punya parameter secret')
    decodeBase32(secret)
    const digitsRaw = Number(url.searchParams.get('digits') ?? '6')
    const periodRaw = Number(url.searchParams.get('period') ?? '30')
    const digits = Number.isFinite(digitsRaw) && digitsRaw >= 6 && digitsRaw <= 10 ? Math.floor(digitsRaw) : 6
    const period = Number.isFinite(periodRaw) && periodRaw > 0 ? Math.floor(periodRaw) : 30
    const pathLabel = decodeURIComponent(url.pathname.replace(/^\/\/totp\//i, '').replace(/^\/+/, ''))
    const issuer = url.searchParams.get('issuer') ?? ''
    const label = [issuer, pathLabel].filter(Boolean).join(' · ') || null
    return { secret: normalizeBase32(secret), digits, period, label }
  }

  const secret = normalizeBase32(input)
  decodeBase32(secret) // validasi
  return { secret, digits: 6, period: 30, label: null }
}

export function generateTotp(secret: string, opts?: { digits?: number; period?: number; now?: number }): TotpCode {
  const digits = opts?.digits ?? 6
  const period = opts?.period ?? 30
  const nowMs = opts?.now ?? Date.now()
  const counter = Math.floor(nowMs / 1000 / period)
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0)
  buf.writeUInt32BE(counter >>> 0, 4)
  const hmac = createHmac('sha1', decodeBase32(secret)).update(buf).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary =
    ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
  const code = String(binary % 10 ** digits).padStart(digits, '0')
  const remaining = period - (Math.floor(nowMs / 1000) % period)
  return { code, remaining }
}

/** "123456" -> "123 456" buat ditampilin */
export function formatTotpCode(code: string): string {
  const mid = Math.ceil(code.length / 2)
  return `${code.slice(0, mid)} ${code.slice(mid)}`
}
