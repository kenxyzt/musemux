// Tes TOTP (src/main/totp.ts) — RFC 6238 test vector SHA-1 + parsing otpauth/base32.
// Compile totp.ts sendiri ke tests/.tmp-totp (dipisah dari tests/.tmp punya tes gateway).
// Jalankan: npm run test:totp
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP = join(ROOT, 'tests', '.tmp-totp')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
execFileSync(
  process.execPath,
  [
    join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
    join(ROOT, 'src', 'main', 'totp.ts'),
    '--outDir',
    TMP,
    '--module',
    'commonjs',
    '--target',
    'es2022',
    '--moduleResolution',
    'node',
    '--skipLibCheck',
    '--esModuleInterop'
  ],
  { cwd: ROOT, stdio: 'pipe' }
)
const require = createRequire(import.meta.url)
const { generateTotp, parseTotpInput, normalizeBase32, decodeBase32, formatTotpCode } = require(join(TMP, 'totp.js'))

// RFC 6238 Appendix B: secret ASCII "12345678901234567890" (base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ)
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

test('totp: cocok vektor RFC 6238 (SHA-1, 8 digit)', () => {
  assert.equal(generateTotp(RFC_SECRET, { digits: 8, period: 30, now: 59 * 1000 }).code, '94287082')
  assert.equal(generateTotp(RFC_SECRET, { digits: 8, period: 30, now: 1111111109 * 1000 }).code, '07081804')
  assert.equal(generateTotp(RFC_SECRET, { digits: 8, period: 30, now: 1234567890 * 1000 }).code, '89005924')
  // 6 digit default = 6 digit terakhir dari 8 digit vektor yang sama
  assert.equal(generateTotp(RFC_SECRET, { digits: 6, period: 30, now: 59 * 1000 }).code, '287082')
})

test('totp: sisa waktu & code berubah tiap periode', () => {
  const a = generateTotp(RFC_SECRET, { now: 59000 })
  assert.equal(a.remaining, 1, 'di detik ke-59, sisa 1 dtk')
  assert.equal(a.code.length, 6)
  const b = generateTotp(RFC_SECRET, { now: 60000 })
  assert.equal(b.remaining, 30, 'awal periode baru, sisa 30 dtk')
  assert.notEqual(a.code, b.code)
})

test('totp: normalisasi base32, decode, format tampilan', () => {
  assert.equal(normalizeBase32('jbsw y3dp ehpk 3pxp'), 'JBSWY3DPEHPK3PXP')
  assert.equal(normalizeBase32('jbsw-y3dp'), 'JBSWY3DP')
  assert.deepEqual(decodeBase32('JBSWY3DPEHPK3PXP'), Buffer.from('48656c6c6f21deadbeef', 'hex'))
  assert.equal(formatTotpCode('123456'), '123 456')
  assert.equal(formatTotpCode('12345678'), '1234 5678')
})

test('totp: parse otpauth:// & secret polos; input ngaco ditolak; digits/period aneh fallback aman', () => {
  const fromUri = parseTotpInput(
    'otpauth://totp/Muse:demo.user%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Muse&digits=8&period=60'
  )
  assert.equal(fromUri.secret, 'JBSWY3DPEHPK3PXP')
  assert.equal(fromUri.digits, 8)
  assert.equal(fromUri.period, 60)
  assert.equal(fromUri.label, 'Muse · Muse:demo.user@example.com')

  const fromPlain = parseTotpInput('jbsw y3dp ehpk 3pxp')
  assert.equal(fromPlain.secret, 'JBSWY3DPEHPK3PXP')
  assert.equal(fromPlain.digits, 6)
  assert.equal(fromPlain.period, 30)
  assert.equal(fromPlain.label, null)

  // digits/period di luar batas → fallback ke default, bukan error
  const odd = parseTotpInput('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=12&period=0')
  assert.equal(odd.digits, 6)
  assert.equal(odd.period, 30)

  assert.throws(() => parseTotpInput(''), /kosong/i)
  assert.throws(() => parseTotpInput('bukan base32!!'), /base32/i)
  assert.throws(() => parseTotpInput('otpauth://totp/x'), /secret/i)
})
