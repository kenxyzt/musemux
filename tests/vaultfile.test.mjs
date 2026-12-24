// Tes unit export/import vault (.mhvault): scrypt + AES-256-GCM + validasi payload.
// Jalankan: npm run test:vaultfile
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP = join(ROOT, 'tests', '.tmp-vaultfile')

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
execFileSync(
  process.execPath,
  [
    join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
    join(ROOT, 'src', 'main', 'vaultfile.ts'),
    '--outDir',
    TMP,
    '--module',
    'commonjs',
    '--target',
    'es2022',
    '--moduleResolution',
    'node',
    '--skipLibCheck'
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] }
)
function findFile(dir, name) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) {
      const hit = findFile(p, name)
      if (hit) return hit
    } else if (entry === name) return p
  }
  return null
}
const modPath = findFile(TMP, 'vaultfile.js')
assert.ok(modPath, 'vaultfile.js hasil compile nggak ketemu')
const { encryptVaultPayload, decryptVaultPayload, validateVaultPayload } = createRequire(import.meta.url)(modPath)

const PASS = 'passphrase-uji-123'
const payload = {
  format: 'musemux-vault',
  version: 1,
  exportedAt: Date.now(),
  accounts: [
    {
      id: 'acc-1',
      label: 'Kerja',
      email: 'kerja@example.com',
      password: 'rahasia-kerja-123',
      totp: { secret: 'JBSWY3DPEHPK3PXP', digits: 6, period: 30, label: 'Muse' },
      proxy: { mode: 'custom', url: 'socks5://u:p@127.0.0.1:9050' },
      tags: ['kerja', 'utama'],
      notes: 'catatan',
      allowApi: true,
      createdAt: 1700000000000,
      lastUrl: 'https://muse.ai/thread/abc'
    },
    {
      id: null,
      label: 'Cadangan',
      email: 'cadangan@example.com',
      password: null,
      totp: null,
      proxy: { mode: 'direct' },
      tags: [],
      notes: '',
      allowApi: false,
      createdAt: 1700000000001,
      lastUrl: null
    }
  ]
}

test('roundtrip: encrypt → decrypt balik payload-nya utuh', () => {
  const text = encryptVaultPayload(payload, PASS)
  const env = JSON.parse(text)
  assert.equal(env.format, 'musemux-vault-export')
  assert.equal(env.cipher, 'aes-256-gcm')
  assert.equal(env.kdf.algo, 'scrypt')
  assert.ok(env.kdf.salt && env.kdf.N >= 1 << 12)
  assert.ok(env.iv && env.tag && env.data)

  const out = decryptVaultPayload(text, PASS)
  assert.equal(out.format, 'musemux-vault')
  assert.equal(out.accounts.length, 2)
  assert.deepEqual(out.accounts[0].password, 'rahasia-kerja-123')
  assert.equal(out.accounts[0].totp.secret, 'JBSWY3DPEHPK3PXP')
  assert.equal(out.accounts[0].proxy.url, 'socks5://u:p@127.0.0.1:9050')
  assert.equal(out.accounts[0].tags.join(','), 'kerja,utama')
  assert.equal(out.accounts[0].lastUrl, 'https://muse.ai/thread/abc')
  assert.equal(out.accounts[1].password, null)
  assert.equal(out.accounts[1].allowApi, false)
})

test('file ciphertext nggak bocorin password / email (plaintext)', () => {
  const text = encryptVaultPayload(payload, PASS)
  assert.ok(!text.includes('rahasia-kerja-123'), 'password nggak boleh kelihatan')
  assert.ok(!text.includes('kerja@example.com'), 'email nggak boleh kelihatan')
  assert.ok(!text.includes('JBSWY3DPEHPK3PXP'), 'secret TOTP nggak boleh kelihatan')
})

test('passphrase salah → ditolak, nggak balikin data apa pun', () => {
  const text = encryptVaultPayload(payload, PASS)
  assert.throws(() => decryptVaultPayload(text, 'passphrase-salah'), /Passphrase salah|vault rusak/i)
})

test('file diubah (tamper 1 byte ciphertext) → ditolak (GCM auth tag)', () => {
  const env = JSON.parse(encryptVaultPayload(payload, PASS))
  const buf = Buffer.from(env.data, 'base64')
  buf[0] ^= 0x01
  env.data = buf.toString('base64')
  assert.throws(() => decryptVaultPayload(JSON.stringify(env), PASS), /Passphrase salah|vault rusak/i)
})

test('bukan file export MuseMux / JSON rusak → pesan jelas', () => {
  assert.throws(() => decryptVaultPayload('bukan json', PASS), /bukan export vault/i)
  assert.throws(() => decryptVaultPayload(JSON.stringify({ format: 'lain' }), PASS), /bukan export vault/i)
})

test('dump ulang tiap enkripsi beda (salt + iv acak)', () => {
  const a = JSON.parse(encryptVaultPayload(payload, PASS))
  const b = JSON.parse(encryptVaultPayload(payload, PASS))
  assert.notEqual(a.kdf.salt, b.kdf.salt)
  assert.notEqual(a.iv, b.iv)
  assert.notEqual(a.data, b.data)
})

test('validateVaultPayload: buang akun invalid, clamp field aneh', () => {
  const cleaned = validateVaultPayload({
    format: 'musemux-vault',
    accounts: [
      { label: 'Valid', email: 'ok@example.com', extra: 'diabaikan', allowApi: true, tags: ['a', 5, 'b'] },
      { label: 'Tanpa email', email: '' },
      { label: 'Email ngaco', email: 'bukan-email' },
      null,
      { label: 'Proxy aneh', email: 'dua@example.com', proxy: { mode: 'custom', url: '' } }
    ]
  })
  assert.equal(cleaned.accounts.length, 2)
  assert.equal(cleaned.accounts[0].email, 'ok@example.com')
  assert.deepEqual(cleaned.accounts[0].tags, ['a', '5', 'b']) // angka di-coerce jadi string, item lain dibiarin
  assert.equal(cleaned.accounts[1].proxy.mode, 'default')
  assert.throws(() => validateVaultPayload({ format: 'salah', accounts: [] }), /format beda|nggak valid/i)
})
