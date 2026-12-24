// Tes logika murni: errorL10n (translator error main) + winner.detectWinner.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP = join(ROOT, 'tests', '.tmp-logic')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
execFileSync(process.execPath, [
  join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
  join(ROOT, 'src', 'shared', 'errorL10n.ts'),
  join(ROOT, 'src', 'shared', 'winner.ts'),
  '--outDir',
  TMP,
  '--module',
  'commonjs',
  '--target',
  'es2020',
  '--skipLibCheck'
])
const require = createRequire(import.meta.url)
const { translateMainError } = require(join(TMP, 'errorL10n.js'))
const { detectWinner } = require(join(TMP, 'winner.js'))

test('errorL10n: terjemah pesan statis & dinamis, hormati bahasa', () => {
  assert.equal(translateMainError('Prompt batch wajib diisi', 'en'), 'Batch prompt is required')
  assert.equal(translateMainError('Prompt batch wajib diisi', 'id'), 'Prompt batch wajib diisi')
  assert.equal(translateMainError('Nama key wajib diisi (mis. nama bot)', 'en'), 'Key name is required (e.g. a bot name)')
  assert.equal(translateMainError('Akun "Studio A" belum login.', 'en'), 'Account "Studio A" is not logged in.')
  assert.equal(
    translateMainError('Akun "Studio A" lagi istirahat 12 dtk.', 'en'),
    'Account "Studio A" is resting for 12 s.'
  )
  assert.equal(
    translateMainError('Body kegedean (maks 44MB).', 'en'),
    'Body too large (max 44MB).'
  )
  // pesan tak dikenal dibiarkan apa adanya (tidak pernah mengarang)
  assert.equal(translateMainError('Pesan aneh yang belum dipetakan', 'en'), 'Pesan aneh yang belum dipetakan')
})

test('winner: deteksi pemenang dari format Juri Indonesia & Inggris', () => {
  const labels = ['Studio Alpha', 'Studio Beta']
  assert.equal(detectWinner('1. Skor...\nPemenang: Jawaban 2 (Studio Beta) — paling tajam', labels), 'Studio Beta')
  assert.equal(detectWinner('Winner: Jawaban 1 (Studio Alpha)', labels), 'Studio Alpha')
  assert.equal(detectWinner('Pemenang: Jawaban 1', labels), 'Studio Alpha')
  assert.equal(detectWinner('Tidak ada pemenang jelas', labels), null)
  assert.equal(detectWinner('', labels), null)
  assert.equal(detectWinner('Winner: Studio Alpha', []), null)
})
