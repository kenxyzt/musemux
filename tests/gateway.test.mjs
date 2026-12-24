// Tes otomatis scheduler gateway (antrean + failover) — jalan tanpa Electron & tanpa akun Muse.
// Caranya: compile src/main/gateway.ts pakai tsc ke tests/.tmp, lalu panggil ApiGateway
// dengan transport palsu + daftar akun palsu. Jalankan: npm run test:gateway
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP = join(ROOT, 'tests', '.tmp')

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
execFileSync(
  process.execPath,
  [
    join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
    join(ROOT, 'src', 'main', 'gateway.ts'),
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
    } else if (entry === name) {
      return p
    }
  }
  return null
}

const gatePath = findFile(TMP, 'gateway.js')
assert.ok(gatePath, 'hasil compile gateway.js nggak ketemu')
const require = createRequire(import.meta.url)
const { ApiGateway } = require(gatePath)

const KEY = 'mh_test_key_1234567890'
const KEY_HASH = createHash('sha256').update(KEY).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let nextPort = 18911

function accounts(ids, loggedIn = true) {
  return ids.map((id) => ({ id, label: 'Akun ' + id, allowApi: true, loggedIn, quotaPct: null, uiActive: false }))
}

/** behave(accountId, callIndex) → langkah: { wait?, text?, fail? } */
function makeTransport(behave) {
  const calls = []
  return {
    name: 'test',
    ready: true,
    calls,
    async *chat(accountId, _messages, signal) {
      const idx = calls.push(accountId)
      for (const step of behave(accountId, idx)) {
        if (step.wait) await sleep(step.wait)
        if (signal.aborted) throw new Error('aborted')
        if (step.fail) throw step.fail
        if (step.text !== undefined) yield step.text
      }
    }
  }
}

async function withGateway({ accs, transport, cfg = {}, extra = {} }, fn) {
  const port = nextPort++
  const gw = new ApiGateway({
    port,
    hourlyLimit: cfg.hourlyLimit ?? 30,
    minIntervalMs: cfg.minIntervalMs ?? 100,
    queueWaitMs: cfg.queueWaitMs ?? 0,
    keys: cfg.keys ?? [{ id: 'k1', label: 'Tes', hash: KEY_HASH, hourlyLimit: 0 }],
    reservePct: cfg.reservePct,
    resolveTaste: cfg.resolveTaste,
    transport,
    listAccounts: () => accs,
    onChange: () => {},
    streamCommitMs: cfg.streamCommitMs,
    ...extra
  })
  await gw.start()
  assert.equal(gw.isRunning(), true, 'gateway mesti jalan')
  try {
    return await fn({ gw, port })
  } finally {
    await gw.stop()
  }
}

async function chat(port, content, extra = {}, key = KEY) {
  const t0 = Date.now()
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'muse', messages: [{ role: 'user', content }], ...extra })
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* SSE / bukan JSON */
  }
  return { status: res.status, json, text, ms: Date.now() - t0, retryAfter: res.headers.get('retry-after') }
}

const keyCfg = (id, label, keyStr, hourlyLimit = 0) => ({
  id,
  label,
  hash: createHash('sha256').update(keyStr).digest('hex'),
  hourlyLimit
})

test('antrean: 3 request bareng → semua 200, yang belakangan nunggu giliran (bukan 429)', async () => {
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ wait: 40, text: 'halo' }])
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 600, queueWaitMs: 6000 } }, async ({ gw, port }) => {
    const rs = await Promise.all([chat(port, '1'), chat(port, '2'), chat(port, '3')])
    for (const r of rs) assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(rs[0].json.choices[0].message.content, 'halo')
    const ms = rs.map((r) => r.ms).sort((a, b) => a - b)
    assert.ok(ms[0] < 450, `request pertama harusnya cepat (~50ms), dapet ${ms[0]}ms`)
    assert.ok(ms[1] >= 450, `request kedua harusnya nunggu jeda, dapet ${ms[1]}ms`)
    assert.ok(ms[2] >= 900, `request ketiga harusnya nunggu 2 jeda, dapet ${ms[2]}ms`)
    assert.ok(ms[2] < 5000, `nggak boleh nunggu kelewat lama, dapet ${ms[2]}ms`)
    assert.equal(tr.calls.length, 3, 'akun dipakai 3x berurutan')
    assert.equal(gw.runtime().stats.ok, 3)
    assert.equal(gw.runtime().stats.errors, 0)
  })
})

test('antrean habis → 429 + Retry-After (nggak nunggu selamanya)', async () => {
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ wait: 40, text: 'x' }])
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 1500, queueWaitMs: 300 } }, async ({ port }) => {
    const [r1, r2] = await Promise.all([chat(port, '1'), chat(port, '2')])
    assert.equal(r1.status, 200)
    assert.equal(r2.status, 429, JSON.stringify(r2.text.slice(0, 120)))
    assert.equal(r2.json?.error?.code, 'rate_limited')
    assert.ok(Number(r2.retryAfter) >= 1, `Retry-After mesti ada, dapet ${r2.retryAfter}`)
    assert.ok(r2.ms < 2000, `mesti cepat nyerah, dapet ${r2.ms}ms`)
  })
})

test('failover: akun a error sebelum ngeluarin teks → akun b yang jawab', async () => {
  const accs = accounts(['a', 'b'])
  const tr = makeTransport((id) => {
    if (id === 'a') return [{ wait: 20, fail: new Error('VM mati') }]
    return [{ wait: 20, text: 'halo dari b' }]
  })
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 60, queueWaitMs: 2000 } }, async ({ gw, port }) => {
    const r = await chat(port, 'tes')
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(r.json.choices[0].message.content, 'halo dari b')
    assert.deepEqual(tr.calls, ['a', 'b'])
    const rt = gw.runtime()
    assert.equal(rt.stats.ok, 1)
    assert.equal(rt.stats.errors, 0)
    assert.match(rt.accounts.a.lastError ?? '', /VM mati/)
    assert.match(rt.recent[0].note ?? '', /failover/)
  })
})

test('failover stream: error cepat sebelum ada teks → pindah akun, SSE 200 lengkap', async () => {
  const accs = accounts(['a', 'b'])
  const tr = makeTransport((id) => {
    if (id === 'a') return [{ wait: 10, fail: new Error('koneksi putus') }]
    return [{ wait: 10, text: 'ok' }]
  })
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 60, queueWaitMs: 2000 } }, async ({ port }) => {
    const r = await chat(port, 'tes', { stream: true })
    assert.equal(r.status, 200)
    assert.match(r.text, /"content":"ok"/)
    assert.match(r.text, /\[DONE\]/)
    assert.deepEqual(tr.calls, ['a', 'b'])
  })
})

test('nggak failover kalau teks udah ke-stream (biar client nggak dapet jawaban dobel)', async () => {
  const accs = accounts(['a', 'b'])
  const tr = makeTransport((id) => {
    if (id === 'a') return [{ wait: 10, text: 'satu' }, { wait: 20, fail: new Error('putus di tengah') }]
    return [{ wait: 10, text: 'dua' }]
  })
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 60, queueWaitMs: 2000 } }, async ({ port }) => {
    const r = await chat(port, 'tes', { stream: true })
    assert.equal(r.status, 200)
    assert.match(r.text, /"content":"satu"/)
    assert.match(r.text, /error/)
    assert.match(r.text, /\[DONE\]/)
    assert.deepEqual(tr.calls, ['a'], 'akun b nggak boleh dipanggil setelah ada teks')
  })
})

test('stream: header SSE di-commit timer kalau teks lama baru dateng', async () => {
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ wait: 260, text: 'telat' }])
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 60, queueWaitMs: 1000, streamCommitMs: 80 } }, async ({ port }) => {
    const r = await chat(port, 'tes', { stream: true })
    assert.equal(r.status, 200)
    assert.match(r.text, /"content":"telat"/)
    assert.match(r.text, /\[DONE\]/)
  })
})

test('semua akun gagal → 502, pesan error terakhir, akun yang dicoba cuma 2', async () => {
  const accs = accounts(['a', 'b', 'c'])
  const tr = makeTransport((id) => [{ wait: 10, fail: new Error('err ' + id) }])
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 60, queueWaitMs: 1000 } }, async ({ gw, port }) => {
    const r = await chat(port, 'tes')
    assert.equal(r.status, 502, JSON.stringify(r.json))
    assert.equal(r.json.error.message, 'err b')
    assert.deepEqual(tr.calls, ['a', 'b'], 'maksimal 2 akun dicoba')
    const rt = gw.runtime()
    assert.equal(rt.stats.errors, 1)
    assert.equal(rt.stats.ok, 0)
  })
})

test('akun belum login nggak dippake + nggak ada akun siap → 503/429 jelas', async () => {
  const accs = [...accounts(['a'], false)]
  const tr = makeTransport(() => [{ wait: 10, text: 'x' }])
  await withGateway({ accs, transport: tr, cfg: { queueWaitMs: 500 } }, async ({ port }) => {
    const r = await chat(port, 'tes')
    assert.equal(r.status, 503)
    assert.equal(r.json.error.code, 'no_accounts')
    assert.equal(tr.calls.length, 0)
  })
})

test('key salah → 401, nggak nyentuh akun', async () => {
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ wait: 10, text: 'x' }])
  await withGateway({ accs, transport: tr }, async ({ port }) => {
    const res = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers: { Authorization: 'Bearer salah' } })
    assert.equal(res.status, 401)
    const res2 = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers: { Authorization: `Bearer ${KEY}` } })
    assert.equal(res2.status, 200)
    assert.equal(tr.calls.length, 0)
  })
})

test('sub-key: limit per key terpisah — key A kena 429 key_rate_limited, key B tetap jalan', async () => {
  const KEY_B = 'mh_key_b_9999'
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ wait: 10, text: 'ok' }])
  const keys = [keyCfg('ka', 'bot-a', KEY, 2), keyCfg('kb', 'bot-b', KEY_B, 0)]
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 20, queueWaitMs: 1000, keys } }, async ({ gw, port }) => {
    assert.equal((await chat(port, '1')).status, 200)
    assert.equal((await chat(port, '2')).status, 200)
    const third = await chat(port, '3')
    assert.equal(third.status, 429, JSON.stringify(third.text.slice(0, 120)))
    assert.equal(third.json?.error?.code, 'key_rate_limited')
    assert.match(third.json.error.message, /bot-a/)
    assert.ok(Number(third.retryAfter) >= 1, 'Retry-After mesti ada')

    // key B masih boleh walau key A abis
    const b = await chat(port, '4', {}, KEY_B)
    assert.equal(b.status, 200, JSON.stringify(b.json))

    const rt = gw.runtime()
    assert.equal(rt.keys.ka.hour, 2)
    assert.equal(rt.keys.kb.hour, 1)
    assert.equal(rt.stats.errors, 1, 'penolakan limit key kehitung error')
    assert.equal(rt.recent.length, 3, 'request yang ditolak limit key nggak nyentuh akun/log akun')
    assert.equal(rt.recent[0].keyLabel, 'bot-b', 'log request nyatet nama key (tanpa isi prompt)')
    assert.equal(rt.recent[1].keyLabel, 'bot-a')
  })
})

test('ruang grup: /v1/groupchat — giliran a→b→rangkuman, validasi & error', async () => {
  const accs = [...accounts(['a', 'b']), { id: 'off', label: 'Off', allowApi: true, loggedIn: false, quotaPct: null, uiActive: false }]
  const seen = []
  const tr = {
    name: 'test',
    ready: true,
    async *chat(accountId, messages) {
      seen.push({ accountId, prompt: messages[messages.length - 1].content })
      yield `${accountId} jawab ${seen.length}`
    }
  }
  const post = (port, body, key = KEY) =>
    fetch(`http://127.0.0.1:${port}/v1/groupchat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 50, queueWaitMs: 4000 } }, async ({ gw, port }) => {
    const res = await post(port, { topic: 'Ide konten', accounts: ['a', 'b'], rounds: 1, summarize: true })
    assert.equal(res.status, 200, await res.clone().text())
    const j = await res.json()
    assert.equal(j.object, 'groupchat')
    assert.equal(j.topic, 'Ide konten')
    assert.deepEqual(j.turns.map((t) => t.accountId), ['a', 'b'])
    assert.equal(j.turns[0].text, 'a jawab 1')
    assert.equal(j.turns[1].text, 'b jawab 2')
    assert.ok(j.final, 'rangkuman ada')
    assert.equal(j.final.accountId, 'a')
    assert.equal(j.final.text, 'a jawab 3')
    assert.equal(seen.length, 3, '2 giliran + 1 rangkuman')
    assert.match(seen[0].prompt, /Ide konten/)
    assert.match(seen[1].prompt, /a jawab 1/, 'giliran b mesti bawa jawaban a')
    assert.match(seen[2].prompt, /transkrip/i)

    const r404 = await post(port, { topic: 'x', accounts: ['zzz'], rounds: 1 })
    assert.equal(r404.status, 404)
    assert.equal((await r404.json()).error.code, 'account_not_found')
    const r400 = await post(port, { topic: 'x', accounts: [], rounds: 1 })
    assert.equal(r400.status, 400)
    assert.equal((await r400.json()).error.code, 'invalid_request_error')
    const rNoTopic = await post(port, { topic: '   ', accounts: ['a'], rounds: 1 })
    assert.equal(rNoTopic.status, 400)
    const rOff = await post(port, { topic: 'x', accounts: ['off'], rounds: 1 })
    assert.equal(rOff.status, 503)
    assert.equal((await rOff.json()).error.code, 'account_logged_out')
    const r401 = await post(port, { topic: 'x', accounts: ['a'], rounds: 1 }, 'mh_salah')
    assert.equal(r401.status, 401)

    const rt = gw.runtime()
    assert.equal(rt.stats.ok, 3, '3 giliran sukses (2 diskusi + 1 rangkuman)')
    assert.equal(rt.accounts.a.hourly, 2, 'akun a kepake 2x (giliran + rangkuman)')
    assert.equal(rt.accounts.b.hourly, 1)
  })
})

test('input gambar (vision): content parts image_url diterusin ke transport + validasi 400', async () => {
  const accs = accounts(['a'])
  const seen = []
  const tr = {
    name: 'test',
    ready: true,
    async *chat(_accountId, messages) {
      seen.push(messages)
      yield 'ok'
    }
  }
  const DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const post = (port, messages) =>
    fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'muse', messages })
    }).then(async (r) => ({ status: r.status, json: await r.json() }))
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 20, queueWaitMs: 1000 } }, async ({ port }) => {
    // 1) format OpenAI: content parts [{type:'text'}, {type:'image_url', image_url:{url}}]
    let r = await post(port, [{ role: 'user', content: [{ type: 'text', text: 'kritik gambar ini' }, { type: 'image_url', image_url: { url: DATA } }] }])
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(seen[0][0].content, 'kritik gambar ini')
    assert.deepEqual(seen[0][0].images, [DATA])
    assert.ok(r.json.usage.prompt_tokens >= 256, 'usage ngitung gambar')
    // 2) shorthand images[] + input_image string + anthropic-style source base64
    r = await post(port, [{ role: 'user', content: 'liat', images: [DATA] }])
    assert.equal(r.status, 200)
    assert.deepEqual(seen[1][0].images, [DATA])
    r = await post(port, [{ role: 'user', content: [{ type: 'input_image', image_url: DATA }, { type: 'text', text: 'x' }] }])
    assert.equal(r.status, 200)
    assert.deepEqual(seen[2][0].images, [DATA])
    assert.equal(seen[2][0].content, 'x')
    r = await post(port, [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }] }])
    assert.equal(r.status, 200)
    assert.equal(seen[3][0].images[0], 'data:image/jpeg;base64,AAAA')
    // 3) error 400: bagian gambar tanpa url
    r = await post(port, [{ role: 'user', content: [{ type: 'image_url', image_url: {} }, { type: 'text', text: 'a' }] }])
    assert.equal(r.status, 400)
    assert.equal(r.json.error.code, 'invalid_image')
    // 4) error 400: bukan data:image
    r = await post(port, [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:text/html;base64,AAAA' } }, { type: 'text', text: 'a' }] }])
    assert.equal(r.status, 400)
    assert.equal(r.json.error.code, 'invalid_image')
    // 5) error 400: lebih dari 4 gambar
    const five = Array.from({ length: 5 }, () => ({ type: 'image_url', image_url: { url: DATA } }))
    r = await post(port, [{ role: 'user', content: [...five, { type: 'text', text: 'a' }] }])
    assert.equal(r.status, 400)
    assert.equal(r.json.error.code, 'invalid_image')
    // 6) pesan teks biasa tetap tanpa field images
    r = await post(port, [{ role: 'user', content: 'halo' }])
    assert.equal(r.status, 200)
    assert.equal(seen[4][0].images, undefined)
  })
})

test('panel / best-of-N: prompt sama ke 2 akun → answers terurut, gambar & system ikut, validasi 400/404/401', async () => {
  const accs = accounts(['a', 'b'])
  const seen = []
  const tr = {
    name: 'test',
    ready: true,
    async *chat(accountId, messages) {
      seen.push({ accountId, messages })
      yield `jawaban-${accountId}`
    }
  }
  const post = (port, body, key = KEY) =>
    fetch(`http://127.0.0.1:${port}/v1/panel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(async (r) => ({ status: r.status, json: await r.json() }))
  const DATA = 'data:image/png;base64,AAAA'
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 10, queueWaitMs: 1000 } }, async ({ port }) => {
    // 1) 2 akun disebut + gambar
    let r = await post(port, {
      messages: [{ role: 'user', content: [{ type: 'text', text: 'kritik' }, { type: 'image_url', image_url: { url: DATA } }] }],
      accounts: ['a', 'b']
    })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(r.json.object, 'panel')
    assert.deepEqual(
      r.json.answers.map((x) => [x.accountId, x.ok, x.text]),
      [
        ['a', true, 'jawaban-a'],
        ['b', true, 'jawaban-b']
      ]
    )
    assert.equal(seen.length, 2)
    assert.equal(seen[0].accountId, 'a')
    assert.deepEqual(seen[0].messages[0].images, [DATA])
    assert.deepEqual(seen[1].messages[0].images, [DATA])
    assert.equal(seen[1].messages[0].content, 'kritik')
    // 2) accounts nggak disebut → default semua yang login (2)
    r = await post(port, { messages: [{ role: 'user', content: 'halo' }] })
    assert.equal(r.status, 200)
    assert.equal(r.json.answers.length, 2)
    // 3) system ditambahin di depan
    r = await post(port, { system: 'taste gw', messages: [{ role: 'user', content: 'halo' }], accounts: ['b'] })
    assert.equal(r.status, 200)
    assert.equal(seen[4].accountId, 'b')
    assert.equal(seen[4].messages[0].role, 'system')
    assert.equal(seen[4].messages[0].content, 'taste gw')
    // 4) akun nggak ketemu → 404
    r = await post(port, { messages: [{ role: 'user', content: 'x' }], accounts: ['zzz'] })
    assert.equal(r.status, 404)
    assert.equal(r.json.error.code, 'account_not_found')
    // 5) >4 akun → 400
    {
      const many = accounts(['a', 'b', 'c', 'd', 'e'])
      const tr2 = {
        name: 'test',
        ready: true,
        async *chat() {
          yield 'x'
        }
      }
      await withGateway({ accs: many, transport: tr2, cfg: { minIntervalMs: 5, queueWaitMs: 500 } }, async ({ port: p2 }) => {
        const r5 = await post(p2, { messages: [{ role: 'user', content: 'x' }], accounts: ['a', 'b', 'c', 'd', 'e'] })
        assert.equal(r5.status, 400)
        assert.equal(r5.json.error.code, 'invalid_request_error')
      })
    }
    // 6) messages kosong → 400
    r = await post(port, { messages: [] })
    assert.equal(r.status, 400)
    // 7) key salah → 401
    r = await post(port, { messages: [{ role: 'user', content: 'x' }] }, 'salah')
    assert.equal(r.status, 401)
  })
})

test('panel: 1 akun error → ok:false dicatat, akun lain tetap jawab', async () => {
  const accs = accounts(['a', 'b'])
  const tr = {
    name: 'test',
    ready: true,
    async *chat(accountId) {
      if (accountId === 'a') throw new Error('boom')
      yield 'baik'
    }
  }
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 10, queueWaitMs: 1000 } }, async ({ port }) => {
    const res = await fetch(`http://127.0.0.1:${port}/v1/panel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }], accounts: ['a', 'b'] })
    })
    const j = await res.json()
    assert.equal(res.status, 200)
    assert.equal(j.answers[0].ok, false)
    assert.match(String(j.answers[0].error), /boom/)
    assert.equal(j.answers[1].ok, true)
    assert.equal(j.answers[1].text, 'baik')
  })
})

test('limit harian per key: key dailyLimit 2 → 2 lolos, ke-3 429 key_daily_limited + onKeyLimited; key lain aman', async () => {
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ text: 'ok' }])
  const limited = []
  const keyCfgDaily = (id, label, keyStr, hourlyLimit, dailyLimit) => ({ ...keyCfg(id, label, keyStr, hourlyLimit), dailyLimit })
  const KB = 'mh_key_b_daily_123'
  await withGateway(
    {
      accs,
      transport: tr,
      cfg: {
        minIntervalMs: 10,
        queueWaitMs: 1000,
        keys: [keyCfgDaily('ka', 'bot-a', KEY, 0, 2), keyCfgDaily('kb', 'bot-b', KB, 0, 0)]
      },
      extra: { onKeyLimited: (info) => limited.push(info) }
    },
    async ({ gw, port }) => {
      let r = await chat(port, '1')
      assert.equal(r.status, 200, JSON.stringify(r.json))
      r = await chat(port, '2')
      assert.equal(r.status, 200)
      r = await chat(port, '3')
      assert.equal(r.status, 429, r.text.slice(0, 160))
      assert.equal(r.json?.error?.code, 'key_daily_limited')
      assert.ok(Number(r.retryAfter) >= 1, 'Retry-After mesti ada')
      assert.equal(limited.length, 1)
      assert.equal(limited[0].kind, 'daily')
      assert.equal(limited[0].label, 'bot-a')
      // key lain nggak kena limit harian
      r = await chat(port, '4', {}, KB)
      assert.equal(r.status, 200, JSON.stringify(r.json))
      const rt = gw.runtime()
      assert.equal(rt.keys.ka.day, 2)
      assert.equal(rt.keys.kb.day, 1)
      assert.equal(rt.usage24.length, 24)
      assert.ok(rt.usage24[23] >= 3, `jam ini mesti ≥3, dapet ${rt.usage24[23]}`)
    }
  )
})

test('taste preset: chat + panel dengan taste → system prompt di-prepend; taste nggak ketemu 400', async () => {
  const accs = accounts(['a'])
  const seen = []
  const tr = {
    name: 'test',
    ready: true,
    async *chat(accountId, messages) {
      seen.push({ accountId, messages })
      yield 'ok'
    }
  }
  const resolveTaste = (ref) => (ref.toLowerCase() === 'strict' || ref === 't1' ? 'PROMPT-TASTE-STRICT' : null)
  const post = (port, path, body) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(async (r) => ({ status: r.status, json: await r.json() }))
  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 10, queueWaitMs: 1000, resolveTaste } }, async ({ port }) => {
    let r = await post(port, '/v1/chat/completions', { messages: [{ role: 'user', content: 'halo' }], taste: 'Strict' })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(seen[0].messages[0].role, 'system')
    assert.equal(seen[0].messages[0].content, 'PROMPT-TASTE-STRICT')
    assert.equal(seen[0].messages[1].content, 'halo')
    r = await post(port, '/v1/chat/completions', { messages: [{ role: 'user', content: 'halo' }], taste: 'ngasal' })
    assert.equal(r.status, 400)
    assert.equal(r.json.error.code, 'taste_not_found')
    r = await post(port, '/v1/panel', { messages: [{ role: 'user', content: 'kritik' }], accounts: ['a'], taste: 't1' })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(seen[1].messages[0].content, 'PROMPT-TASTE-STRICT')
  })
})

test('reservePct: akun dengan kuota ≥ (100-reserve) dilewati API; kalau semua disisihkan → 503 no_accounts', async () => {
  const accs = [
    { id: 'a', label: 'Akun a', allowApi: true, loggedIn: true, quotaPct: 95, uiActive: false },
    { id: 'b', label: 'Akun b', allowApi: true, loggedIn: true, quotaPct: 50, uiActive: false }
  ]
  const tr = makeTransport(() => [{ text: 'ok' }])
  await withGateway({ accs, transport: tr, cfg: { reservePct: 20, minIntervalMs: 10, queueWaitMs: 500 } }, async ({ port }) => {
    const r = await chat(port, 'halo')
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(tr.calls.length, 1)
    assert.equal(tr.calls[0], 'b', 'akun 95% mesti dilewati, yang kepake akun 50%')
  })
  const only = [{ id: 'a', label: 'Akun a', allowApi: true, loggedIn: true, quotaPct: 95, uiActive: false }]
  const tr2 = makeTransport(() => [{ text: 'ok' }])
  await withGateway({ accs: only, transport: tr2, cfg: { reservePct: 20, minIntervalMs: 10, queueWaitMs: 0 } }, async ({ port }) => {
    const r = await chat(port, 'halo')
    assert.equal(r.status, 503, r.text.slice(0, 160))
    assert.equal(r.json?.error?.code, 'no_accounts')
    assert.match(r.json?.error?.message ?? '', /disisihkan/)
    assert.equal(tr2.calls.length, 0)
  })
})

test('panel judge: transcript + system/taste dikirim ke akun juri; akun juri eksplisit; juri gagal → ok:false (panel tetap 200)', async () => {
  const accs = accounts(['a', 'b', 'j'])
  const calls = []
  const tr = {
    name: 'test',
    ready: true,
    async *chat(accountId, messages) {
      calls.push({ accountId, messages })
      const isJudge = messages.some((m) => typeof m.content === 'string' && m.content.includes('juri panel MuseMux'))
      if (isJudge && accountId === 'b') throw new Error('juri ngambek')
      if (isJudge) {
        yield 'Skor: Jawaban 1 (Akun a) 9/10 — pemenang Jawaban 1 (Akun a)'
        return
      }
      yield `jawaban ${accountId}`
    }
  }
  const postPanel = (port, body) =>
    fetch(`http://127.0.0.1:${port}/v1/panel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(async (r) => ({ status: r.status, json: await r.json() }))

  await withGateway({ accs, transport: tr, cfg: { minIntervalMs: 10, queueWaitMs: 1000 } }, async ({ port }) => {
    // 1) judge otomatis = peserta pertama yang sukses ('a')
    let r = await postPanel(port, { messages: [{ role: 'user', content: 'kritik scene' }], accounts: ['a', 'j'], system: 'TASTE-STRICT', judge: true })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(r.json.answers.length, 2)
    assert.equal(r.json.judge?.ok, true)
    assert.equal(r.json.judge?.accountId, 'a')
    assert.match(r.json.judge?.text ?? '', /pemenang Jawaban 1/)
    const judgeCall = calls[calls.length - 1]
    assert.equal(judgeCall.accountId, 'a')
    assert.equal(judgeCall.messages[0].role, 'system')
    assert.equal(judgeCall.messages[0].content, 'TASTE-STRICT')
    const jp = judgeCall.messages[judgeCall.messages.length - 1]
    assert.equal(jp.role, 'user')
    assert.match(jp.content, /juri panel MuseMux/)
    assert.match(jp.content, /jawaban a/)
    assert.match(jp.content, /jawaban j/)
    assert.match(jp.content, /Jawaban 1 — Akun a/)

    // 2) juri eksplisit = 'b', tapi 'b' error waktu jadi juri → judge.ok=false, jawaban tetap ada
    r = await postPanel(port, { messages: [{ role: 'user', content: 'kritik' }], accounts: ['a', 'b'], judge: 'b' })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(r.json.answers.every((x) => x.ok), true)
    assert.equal(r.json.judge?.ok, false)
    assert.equal(r.json.judge?.accountId, 'b')
    assert.match(r.json.judge?.error ?? '', /ngambek/)

    // 3) judge nama akun nggak ketemu → judge.ok=false, 200
    r = await postPanel(port, { messages: [{ role: 'user', content: 'kritik' }], accounts: ['a'], judge: 'zzz' })
    assert.equal(r.status, 200)
    assert.equal(r.json.judge?.ok, false)
    assert.match(r.json.judge?.error ?? '', /nggak ketemu/)
  })
})

test('GET /v1/usage: sisa limit jam/hari key + pool + usage24, nggak dihitung request, tetap kebaca pas kena limit', async () => {
  const accs = accounts(['a'])
  const tr = makeTransport(() => [{ text: 'ok' }])
  const keyCfgDaily = (id, label, keyStr, hourlyLimit, dailyLimit) => ({ ...keyCfg(id, label, keyStr, hourlyLimit), dailyLimit })
  await withGateway(
    {
      accs,
      transport: tr,
      cfg: { minIntervalMs: 10, queueWaitMs: 1000, keys: [keyCfgDaily('ku', 'bot-usage', KEY, 0, 2)] }
    },
    async ({ port }) => {
      const usage = () =>
        fetch(`http://127.0.0.1:${port}/v1/usage`, { headers: { Authorization: `Bearer ${KEY}` } }).then(async (r) => ({ status: r.status, json: await r.json() }))
      let u = await usage()
      assert.equal(u.status, 200, JSON.stringify(u.json))
      assert.equal(u.json.object, 'usage')
      assert.equal(u.json.key.label, 'bot-usage')
      assert.equal(u.json.limits.dayUsed, 0)
      assert.equal(u.json.limits.dailyRemaining, 2)
      assert.equal(u.json.limits.hourlyRemaining, null)
      assert.equal(u.json.limits.limited, null)
      assert.equal(u.json.pool.accountsLoggedIn, 1)
      assert.equal(u.json.pool.accountsAllowed, 1)
      assert.equal(u.json.usage24.length, 24)
      let r = await chat(port, 'satu')
      assert.equal(r.status, 200)
      r = await chat(port, 'dua')
      assert.equal(r.status, 200)
      r = await chat(port, 'tiga')
      assert.equal(r.status, 429)
      assert.equal(r.json?.error?.code, 'key_daily_limited')
      u = await usage()
      assert.equal(u.status, 200)
      assert.equal(u.json.limits.dayUsed, 2)
      assert.equal(u.json.limits.dailyRemaining, 0)
      assert.equal(u.json.limits.limited, 'daily')
      assert.ok(u.json.limits.retryAfterSec >= 1)
      assert.equal(tr.calls.length, 2, 'GET /v1/usage nggak boleh nambah request ke akun')
      assert.equal(u.json.usage24[23], 2)
    }
  )
})
