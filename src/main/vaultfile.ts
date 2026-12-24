import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

/**
 * Format file export vault MuseMux (.mhvault):
 * amplop JSON (header kebaca) + isi terenkripsi AES-256-GCM, kunci dari passphrase via scrypt.
 * Isinya (PlainPayload) = akun-akun dengan password/secret TOTP yang sudah DIBUKA dari DPAPI,
 * jadi file ini bisa diimport di PC lain selama passphrase-nya sama.
 */
export const VAULT_EXPORT_FORMAT = 'musemux-vault'
export const VAULT_EXPORT_VERSION = 1
const ENVELOPE_FORMAT = 'musemux-vault-export'
const AAD = Buffer.from('musemux-vault-export:v1')
const SCRYPT_PARAMS = { N: 1 << 15, r: 8, p: 1 }

export interface PortableTotp {
  secret: string
  digits: number
  period: number
  label: string | null
}

export interface PortableAccount {
  id: string | null
  label: string
  email: string
  password: string | null
  totp: PortableTotp | null
  proxy: { mode: 'default' | 'direct' | 'custom'; url?: string }
  tags: string[]
  notes: string
  allowApi: boolean
  createdAt: number
  lastUrl: string | null
}

export interface VaultPayload {
  format: typeof VAULT_EXPORT_FORMAT
  version: number
  exportedAt: number
  accounts: PortableAccount[]
  settings: { defaultProxy: string }
}

interface Envelope {
  format: string
  version: number
  createdAt: number
  kdf: { algo: 'scrypt'; N: number; r: number; p: number; salt: string }
  cipher: 'aes-256-gcm'
  iv: string
  tag: string
  data: string
}

function clampInt(n: unknown, min: number, max: number): number {
  const v = Math.floor(Number(n))
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min
}

export function encryptVaultPayload(payload: VaultPayload, passphrase: string): string {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, 32, { ...SCRYPT_PARAMS, maxmem: 128 * 1024 * 1024 })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(AAD)
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  const env: Envelope = {
    format: ENVELOPE_FORMAT,
    version: VAULT_EXPORT_VERSION,
    createdAt: Date.now(),
    kdf: { algo: 'scrypt', ...SCRYPT_PARAMS, salt: salt.toString('base64') },
    cipher: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: data.toString('base64')
  }
  return JSON.stringify(env, null, 2)
}

export function decryptVaultPayload(text: string, passphrase: string): VaultPayload {
  let env: Envelope
  try {
    env = JSON.parse(text) as Envelope
  } catch {
    throw new Error('File bukan export vault MuseMux (JSON nggak valid).')
  }
  if (!env || env.format !== ENVELOPE_FORMAT || env.cipher !== 'aes-256-gcm' || !env.kdf) {
    throw new Error('File bukan export vault MuseMux yang dikenali.')
  }
  let plain: string
  try {
    const salt = Buffer.from(env.kdf.salt, 'base64')
    const iv = Buffer.from(env.iv, 'base64')
    const tag = Buffer.from(env.tag, 'base64')
    const data = Buffer.from(env.data, 'base64')
    const key = scryptSync(passphrase, salt, 32, {
      N: clampInt(env.kdf.N, 1 << 12, 1 << 17),
      r: clampInt(env.kdf.r, 1, 16),
      p: clampInt(env.kdf.p, 1, 4),
      maxmem: 256 * 1024 * 1024
    })
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(AAD)
    decipher.setAuthTag(tag)
    plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  } catch {
    throw new Error('Passphrase salah, atau file vault rusak.')
  }
  let raw: unknown
  try {
    raw = JSON.parse(plain)
  } catch {
    throw new Error('Isi vault nggak valid (JSON rusak).')
  }
  return validateVaultPayload(raw)
}

export function validateVaultPayload(raw: unknown): VaultPayload {
  if (!raw || typeof raw !== 'object') throw new Error('Isi vault nggak valid.')
  const r = raw as Record<string, unknown>
  if (r.format !== VAULT_EXPORT_FORMAT) throw new Error('Isi vault nggak valid (format beda).')
  if (!Array.isArray(r.accounts)) throw new Error('Isi vault nggak valid (daftar akun hilang).')

  const accounts: PortableAccount[] = []
  for (const item of r.accounts) {
    if (!item || typeof item !== 'object') continue
    const a = item as Record<string, unknown>
    const email = typeof a.email === 'string' ? a.email.trim() : ''
    const label = typeof a.label === 'string' ? a.label.trim() : ''
    if (!email || !email.includes('@')) continue

    const p = (a.proxy && typeof a.proxy === 'object' ? a.proxy : {}) as Record<string, unknown>
    const requestedMode: PortableAccount['proxy']['mode'] = p.mode === 'custom' || p.mode === 'direct' ? p.mode : 'default'
    const customUrl = typeof p.url === 'string' ? p.url.trim() : ''
    // custom tanpa URL nggak ada artinya → balik ke 'default' (sama kayak kelakuan resolver proxy)
    const mode: PortableAccount['proxy']['mode'] = requestedMode === 'custom' && !customUrl ? 'default' : requestedMode
    const proxy: PortableAccount['proxy'] = mode === 'custom' && customUrl ? { mode, url: customUrl } : { mode }

    let totp: PortableTotp | null = null
    if (a.totp && typeof a.totp === 'object') {
      const t = a.totp as Record<string, unknown>
      if (typeof t.secret === 'string' && t.secret.trim()) {
        totp = {
          secret: t.secret.trim(),
          digits: clampInt(t.digits ?? 6, 6, 8),
          period: clampInt(t.period ?? 30, 15, 120),
          label: typeof t.label === 'string' ? t.label : null
        }
      }
    }

    accounts.push({
      id: typeof a.id === 'string' && a.id ? a.id : null,
      label: label || email.split('@')[0],
      email,
      password: typeof a.password === 'string' && a.password ? a.password : null,
      totp,
      proxy,
      tags: Array.isArray(a.tags) ? a.tags.map((t) => String(t)) : [],
      notes: typeof a.notes === 'string' ? a.notes : '',
      allowApi: a.allowApi !== false,
      createdAt: Number.isFinite(Number(a.createdAt)) ? Number(a.createdAt) : Date.now(),
      lastUrl: typeof a.lastUrl === 'string' && /^https?:\/\//i.test(a.lastUrl) ? a.lastUrl : null
    })
  }
  if (accounts.length === 0) throw new Error('Isi vault nggak valid (nggak ada akun yang kebaca).')

  const st = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Record<string, unknown>
  return {
    format: VAULT_EXPORT_FORMAT,
    version: VAULT_EXPORT_VERSION,
    exportedAt: Number.isFinite(Number(r.exportedAt)) ? Number(r.exportedAt) : Date.now(),
    accounts,
    settings: { defaultProxy: typeof st.defaultProxy === 'string' ? st.defaultProxy : '' }
  }
}
