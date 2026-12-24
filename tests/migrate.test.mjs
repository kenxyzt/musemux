// Tes migrasi userData lama (MuseHub → MuseMux) — jalan tanpa Electron.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP = join(ROOT, 'tests', '.tmp-migrate')

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
execFileSync(
  process.execPath,
  [
    join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
    join(ROOT, 'src', 'main', 'migrate.ts'),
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
const require = createRequire(import.meta.url)
const { migrateLegacyUserData } = require(join(TMP, 'migrate.js'))

function makeLegacy() {
  const base = mkdtempSync(join(tmpdir(), 'mm-mig-'))
  const legacy = join(base, 'MuseHub')
  mkdirSync(join(legacy, 'backups'), { recursive: true })
  mkdirSync(join(legacy, 'Partitions', 'muse-1'), { recursive: true })
  writeFileSync(join(legacy, 'vault.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a' }], settings: {} }))
  writeFileSync(join(legacy, 'backups', 'vault-1.json'), '{"backup":true}')
  writeFileSync(join(legacy, 'Partitions', 'muse-1', 'Cookies'), 'cookie-jar')
  return { base, legacy, target: join(base, 'MuseMux') }
}

test('migrate: folder lama ada + folder baru kosong → disalin lengkap (vault, backups, Partitions)', () => {
  const { base, legacy, target } = makeLegacy()
  try {
    assert.equal(migrateLegacyUserData(legacy, target), 'copied')
    assert.deepEqual(JSON.parse(readFileSync(join(target, 'vault.json'), 'utf8')), { version: 1, accounts: [{ id: 'a' }], settings: {} })
    assert.equal(readFileSync(join(target, 'backups', 'vault-1.json'), 'utf8'), '{"backup":true}')
    assert.equal(readFileSync(join(target, 'Partitions', 'muse-1', 'Cookies'), 'utf8'), 'cookie-jar')
    // panggilan kedua: vault baru udah ada → skip, isi nggak ketimpa
    writeFileSync(join(target, 'vault.json'), '{"baru":1}')
    assert.equal(migrateLegacyUserData(legacy, target), 'skipped')
    assert.equal(readFileSync(join(target, 'vault.json'), 'utf8'), '{"baru":1}')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('migrate: folder lama nggak ada / nggak ada vault.json → skipped, folder baru nggak dibikin', () => {
  const base = mkdtempSync(join(tmpdir(), 'mm-mig-'))
  try {
    const legacy = join(base, 'MuseHub')
    const target = join(base, 'MuseMux')
    assert.equal(migrateLegacyUserData(legacy, target), 'skipped')
    assert.equal(existsSync(target), false)
    mkdirSync(legacy, { recursive: true })
    assert.equal(migrateLegacyUserData(legacy, target), 'skipped')
    assert.equal(existsSync(target), false)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
