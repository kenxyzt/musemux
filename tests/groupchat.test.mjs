// Tes orkestrator Ruang Grup (src/main/groupchat.ts) — modul murni, tanpa Electron & tanpa akun Muse.
// Jalankan: npm run test:groupchat
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP = join(ROOT, 'tests', '.tmp-groupchat')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
execFileSync(
  process.execPath,
  [
    join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
    join(ROOT, 'src', 'main', 'groupchat.ts'),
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
function findFile(dir, name) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) {
      const hit = findFile(p, name)
      if (hit) return hit
    } else if (entry === name) {
      return p
    }
  }
  return null
}
const built = findFile(TMP, 'groupchat.js')
assert.ok(built, 'hasil compile groupchat.js nggak ketemu')
const { runGroupChat, cleanGroupOptions, GROUP_MAX_PARTICIPANTS, GROUP_MAX_ROUNDS } = require(built)

const P = [
  { id: 'a', label: 'Akun A' },
  { id: 'b', label: 'Akun B' }
]

test('groupchat: 2 akun × 2 putaran → urutan giliran a,b,a,b; akun kedua liat transkrip', async () => {
  const asks = []
  const events = []
  const res = await runGroupChat(
    { topic: 'Ide konten', rounds: 2, summarize: false },
    {
      participants: P,
      ask: async (id, messages) => {
        asks.push({ id, prompt: messages[messages.length - 1].content })
        return { text: `${id} jawab #${asks.length}`, ms: 123 }
      },
      onTurn: (t) => events.push(t)
    }
  )
  assert.deepEqual(asks.map((x) => x.id), ['a', 'b', 'a', 'b'])
  assert.equal(res.turns.length, 4)
  assert.deepEqual(res.participants.map((p) => p.label), ['Akun A', 'Akun B'])
  assert.equal(res.final, null, 'tanpa summarize → nggak ada rangkuman')
  assert.equal(events.length, 4, 'onTurn kepanggil tiap giliran')
  assert.ok(res.ms >= 0)
  // prompt: giliran pertama cuma topik; giliran kedua udah bawa jawaban pertama
  assert.match(asks[0].prompt, /Ide konten/)
  assert.match(asks[1].prompt, /a jawab #1/)
  assert.match(asks[2].prompt, /\[Putaran 1\] Akun A: a jawab #1/)
  assert.match(asks[3].prompt, /\[Putaran 2\] Akun A: a jawab #3/)
  assert.match(asks[3].prompt, /putaran 2 dari 2/)
  assert.equal(res.turns[0].round, 1)
  assert.equal(res.turns[3].round, 2)
  assert.equal(res.turns[1].ms, 123)
})

test('groupchat: rangkuman dikerjain peserta pertama yang sukses; error peserta → skip putaran berikutnya', async () => {
  const asks = []
  const res = await runGroupChat(
    { topic: 'Topik', rounds: 2, summarize: true },
    {
      participants: P,
      ask: async (id, messages) => {
        asks.push({ id, prompt: messages[messages.length - 1].content })
        if (id === 'b') throw new Error('Akun "Akun B" belum login.')
        return { text: `jawaban ${id} ${asks.length}`, ms: 10 }
      }
    }
  )
  // putaran 1: a ok, b gagal → putaran 2: b di-skip, cuma a → rangkuman oleh a
  assert.deepEqual(asks.map((x) => x.id), ['a', 'b', 'a', 'a'])
  assert.equal(res.turns.length, 3)
  assert.equal(res.turns[1].ok, false)
  assert.match(res.turns[1].error, /belum login/)
  assert.ok(res.final)
  assert.equal(res.final.accountId, 'a')
  assert.match(asks[3].prompt, /rangkuman|Rangkuman/)
  assert.match(asks[3].prompt, /\(gagal: Akun "Akun B" belum login\.\)/)
})

test('groupchat: semua gagal → berhenti, nggak ada rangkuman; abort → nggak nanya siapa-siapa', async () => {
  let calls = 0
  const res = await runGroupChat(
    { topic: 'x', rounds: 3, summarize: true },
    {
      participants: P,
      ask: async () => {
        calls++
        throw new Error('cooldown')
      }
    }
  )
  assert.equal(calls, 2, 'tiap peserta dicoba sekali lalu berhenti')
  assert.equal(res.turns.length, 2)
  assert.equal(res.final, null)
  assert.equal(res.summaryError ?? null, null)
  assert.equal(res.turns.every((t) => !t.ok), true)

  const ctrl = new AbortController()
  ctrl.abort()
  let calls2 = 0
  const res2 = await runGroupChat(
    { topic: 'y', rounds: 2 },
    {
      participants: P,
      signal: ctrl.signal,
      ask: async () => {
        calls2++
        return { text: 'nggak bakal', ms: 1 }
      }
    }
  )
  assert.equal(calls2, 0)
  assert.equal(res2.aborted, true)
  assert.equal(res2.turns.length, 0)
})

test('groupchat: validasi opsi (topik wajib, putaran di-clamp 1..4, system ikut dikirim)', async () => {
  assert.throws(() => cleanGroupOptions({ topic: '   ', rounds: 1 }), /Topik/)
  assert.equal(cleanGroupOptions({ topic: 'x', rounds: 99 }).rounds, GROUP_MAX_ROUNDS)
  assert.equal(cleanGroupOptions({ topic: 'x', rounds: 0 }).rounds, 1)
  assert.equal(cleanGroupOptions({ topic: 'x', rounds: 2 }).summarize, true)
  assert.equal(GROUP_MAX_PARTICIPANTS, 6)

  const msgs = []
  await runGroupChat(
    { topic: 'z', rounds: 1, summarize: false, system: 'Jawab singkat.' },
    {
      participants: [{ id: 'a', label: 'A' }],
      ask: async (_id, messages) => {
        msgs.push(messages)
        return { text: 'ok', ms: 1 }
      }
    }
  )
  assert.equal(msgs[0][0].role, 'system')
  assert.equal(msgs[0][0].content, 'Jawab singkat.')
  assert.equal(msgs[0][1].role, 'user')
})
