export interface ParsedProxy {
  /** Aturan proxy tanpa kredensial, siap dipakai session.setProxy */
  rules: string
  username?: string
  password?: string
  key: string
}

export interface ResolvedProxy {
  mode: 'direct' | 'fixed'
  rules?: string
  username?: string
  password?: string
  source: 'default' | 'custom' | 'none'
  key: string
}

/** Terima "host:port", "http://host:port", "socks5://user:pass@host:port", dll. */
export function parseProxyUrl(input: string): ParsedProxy | null {
  let s = input.trim()
  if (!s) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s}`
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  let proto = u.protocol.replace(':', '').toLowerCase()
  if (proto === 'socks5h') proto = 'socks5'
  if (proto === 'socks') proto = 'socks5'
  if (!['http', 'https', 'socks4', 'socks5'].includes(proto)) return null
  if (!u.hostname || !u.port) return null
  const port = Number(u.port)
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return null
  const host = u.hostname.includes(':') ? `[${u.hostname}]` : u.hostname
  const username = u.username ? decodeURIComponent(u.username) : undefined
  const password = u.password ? decodeURIComponent(u.password) : undefined
  const rules = `${proto}://${host}:${port}`
  const key = `${rules}|${username ?? ''}|${password ?? ''}`
  return { rules, username, password, key }
}

export function resolveProxyForAccount(
  account: { proxy?: { mode?: string; url?: string } },
  defaultProxy: string
): ResolvedProxy {
  const mode = account.proxy?.mode ?? 'default'

  if (mode === 'custom' && account.proxy?.url) {
    const p = parseProxyUrl(account.proxy.url)
    if (p) {
      return {
        mode: 'fixed',
        rules: p.rules,
        username: p.username,
        password: p.password,
        source: 'custom',
        key: `fixed:${p.key}`
      }
    }
    return { mode: 'direct', source: 'none', key: 'direct' }
  }

  if (mode === 'direct') return { mode: 'direct', source: 'none', key: 'direct' }

  if (defaultProxy && defaultProxy.trim()) {
    const p = parseProxyUrl(defaultProxy)
    if (p) {
      return {
        mode: 'fixed',
        rules: p.rules,
        username: p.username,
        password: p.password,
        source: 'default',
        key: `fixed:${p.key}`
      }
    }
  }
  return { mode: 'direct', source: 'none', key: 'direct' }
}
