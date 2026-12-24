#!/usr/bin/env node
// MuseMux MCP server (stdio) — tipis di atas gateway OpenAI-compatible MuseMux.
// Biar Hermes / Claude Code / Codex bisa "tanya Muse" lewat pool akun MuseMux.
//
// Env:
//   MUSEMUX_URL        base URL gateway (default http://127.0.0.1:8790/v1)
//   MUSEMUX_KEY        kunci API dari MuseMux → Pengaturan → Kunci API per bot (wajib)
//   MUSEMUX_MODEL      model id (default "muse")
//   MUSEMUX_TIMEOUT_MS timeout per panggilan (default 180000)
//
// Protokol: MCP stdio (JSON-RPC 2.0, satu objek JSON per baris di stdin/stdout).
// Tool: muse_ask { prompt, system? } → nanya ke Muse lewat gateway.
// Semua log ke stderr — stdout cuma buat protokol.
import { createInterface } from 'node:readline'

const BASE = (process.env.MUSEMUX_URL || process.env.MUSEHUB_URL || 'http://127.0.0.1:8790/v1').replace(/\/+$/, '')
const KEY = (process.env.MUSEMUX_KEY || process.env.MUSEHUB_KEY || '').trim()
const MODEL = process.env.MUSEMUX_MODEL || process.env.MUSEHUB_MODEL || 'muse'
const timeoutEnv = Number(process.env.MUSEMUX_TIMEOUT_MS || process.env.MUSEHUB_TIMEOUT_MS)
const TIMEOUT_MS = timeoutEnv > 0 ? timeoutEnv : 180000
const VERSION = '0.14.0'
const DEFAULT_PROTOCOL = '2024-11-05'

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n')
}

function log(msg) {
  process.stderr.write(`[musemux-mcp] ${msg}\n`)
}

const TOOLS = [
  {
    name: 'muse_ask',
    description:
      'Tanya Muse (pool akun MuseMux) lewat API gateway lokal yang OpenAI-compatible. Cocok buat pertanyaan/riset yang mau dilempar ke model Muse; tiap panggilan = satu thread baru di Muse (kecuali mode reuse thread nyala). Bisa lampirin gambar lewat `images` — Muse bakal ngeliat gambarnya (vision).',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Pertanyaan / instruksi buat Muse' },
        system: { type: 'string', description: 'Opsional: instruksi sistem buat percakapan ini' },
        images: {
          type: 'array',
          items: { type: 'string' },
          description: 'Opsional: URL / data URL gambar (data:image/png;base64,… atau https://…) yang ikut dilampirin; maks 4.'
        },
        taste: {
          type: 'string',
          description: 'Opsional: nama preset taste (system prompt tersimpan di MuseMux) buat gaya jawaban.'
        }
      },
      required: ['prompt']
    }
  },
  {
    name: 'muse_panel',
    description: 'Panel Best-of-N: kirim 1 prompt (+ gambar opsional) ke beberapa akun Muse sekaligus, jawaban ditampilin berdampingan; opsional minta 1 akun Juri nilai semuanya.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Prompt buat semua akun' },
        system: { type: 'string', description: 'Opsional: instruksi sistem' },
        images: { type: 'array', items: { type: 'string' }, description: 'Opsional: maks 4 URL/data URL gambar' },
        accounts: { type: 'array', items: { type: 'string' }, description: 'Opsional: id/label akun (maks 4; kosong = otomatis)' },
        taste: { type: 'string', description: 'Opsional: nama taste preset' },
        judge: { type: 'boolean', description: 'true = minta 1 akun juri menilai jawaban' },
        judgeAccount: { type: 'string', description: 'Opsional: id/label akun juri' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'muse_groupchat',
    description: 'Ruang Grup: diskusi bergiliran (round-robin) antar 1–6 akun Muse tentang satu topik; opsional dengan gambar & rangkuman akhir.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topik diskusi' },
        accounts: { type: 'array', items: { type: 'string' }, description: 'Opsional: id/label akun peserta (maks 6)' },
        rounds: { type: 'number', description: 'Opsional: jumlah putaran 1–4 (default 1)' },
        summarize: { type: 'boolean', description: 'Opsional: minta rangkuman akhir (default true)' },
        system: { type: 'string', description: 'Opsional: instruksi sistem' },
        images: { type: 'array', items: { type: 'string' }, description: 'Opsional: maks 4 gambar' }
      },
      required: ['topic']
    }
  },
  {
    name: 'muse_usage',
    description: 'Info kuota key ini (limit per jam/hari, sisa, pool akun) + 24 jam usage + log request gateway terakhir.',
    inputSchema: { type: 'object', properties: {} }
  }
]

async function ask(args) {
  if (!KEY) throw new Error('MUSEMUX_KEY belum diset di environment MCP server ini')
  const prompt = typeof args?.prompt === 'string' ? args.prompt : ''
  if (!prompt.trim()) throw new Error('prompt kosong')
  const messages = []
  if (typeof args?.system === 'string' && args.system.trim()) messages.push({ role: 'system', content: args.system })
  const images = Array.isArray(args?.images) ? args.images.filter((u) => typeof u === 'string' && u.trim()).slice(0, 4) : []
  const userContent = images.length
    ? [{ type: 'text', text: prompt }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
    : prompt
  messages.push({ role: 'user', content: userContent })
  const taste = typeof args?.taste === 'string' && args.taste.trim() ? args.taste.trim() : ''
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, ...(taste ? { taste } : {}) }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    /* bukan JSON (mis. halaman error proxy) */
  }
  if (!res.ok) {
    const code = data?.error?.code || `http_${res.status}`
    const msg = data?.error?.message || text.slice(0, 200)
    const retry = res.headers.get('retry-after')
    throw new Error(`gateway ${res.status} ${code}: ${msg}${retry ? ` (coba lagi ${retry} dtk lagi)` : ''}`)
  }
  const content = data?.choices?.[0]?.message?.content
  if (typeof content !== 'string') throw new Error('jawaban gateway nggak ada isinya')
  return content
}

async function apiJson(path, body) {
  if (!KEY) throw new Error('MUSEMUX_KEY belum diset di environment MCP server ini')
  const res = await fetch(`${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${KEY}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    /* bukan JSON */
  }
  if (!res.ok) throw new Error(`gateway ${res.status} ${data?.error?.code || ''}: ${data?.error?.message || text.slice(0, 240)}`)
  return data
}

async function panel(args) {
  const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
  if (!prompt) throw new Error('prompt kosong')
  const messages = []
  if (typeof args?.system === 'string' && args.system.trim()) messages.push({ role: 'system', content: args.system })
  const images = Array.isArray(args?.images) ? args.images.filter((u) => typeof u === 'string' && u.trim()).slice(0, 4) : []
  messages.push({ role: 'user', content: images.length ? [{ type: 'text', text: prompt }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))] : prompt })
  const body = { messages }
  if (Array.isArray(args?.accounts) && args.accounts.length) body.accounts = args.accounts
  if (typeof args?.taste === 'string' && args.taste.trim()) body.taste = args.taste.trim()
  if (args?.judge === true) body.judge = true
  if (typeof args?.judgeAccount === 'string' && args.judgeAccount.trim()) body.judgeAccount = args.judgeAccount.trim()
  return apiJson('/panel', body)
}

async function groupchat(args) {
  const topic = typeof args?.topic === 'string' ? args.topic.trim() : ''
  if (!topic) throw new Error('topic kosong')
  const body = { topic }
  if (Array.isArray(args?.accounts) && args.accounts.length) body.accounts = args.accounts
  if (args?.rounds != null) body.rounds = Number(args.rounds)
  if (typeof args?.summarize === 'boolean') body.summarize = args.summarize
  if (typeof args?.system === 'string' && args.system.trim()) body.system = args.system
  if (Array.isArray(args?.images) && args.images.length) body.images = args.images.slice(0, 4)
  return apiJson('/groupchat', body)
}

async function usage() {
  return apiJson('/usage')
}

async function handle(msg) {
  const { id, method, params } = msg || {}
  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'musemux-mcp', version: VERSION }
      }
    })
    return
  }
  if (typeof method === 'string' && method.startsWith('notifications/')) return
  if (method === 'ping') {
    send({ jsonrpc: '2.0', id, result: {} })
    return
  }
  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
    return
  }
  if (method === 'tools/call') {
    const name = params?.name
    const args = params?.arguments ?? {}
    try {
      let textAnswer = ''
      if (name === 'muse_ask') textAnswer = await ask(args)
      else if (name === 'muse_panel') textAnswer = JSON.stringify(await panel(args), null, 2)
      else if (name === 'muse_groupchat') textAnswer = JSON.stringify(await groupchat(args), null, 2)
      else if (name === 'muse_usage') textAnswer = JSON.stringify(await usage(), null, 2)
      else {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `Tool nggak dikenal: ${String(name)}` }], isError: true } })
        return
      }
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: textAnswer }] } })
    } catch (err) {
      send({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }], isError: true }
      })
    }
    return
  }
  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } })
  }
}

if (process.argv.includes('--selftest')) {
  log(`base=${BASE} key=${KEY ? 'ada' : 'KOSONG'} model=${MODEL}`)
  process.exit(KEY ? 0 : 1)
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
let inFlight = 0
let inputClosed = false
const maybeExit = () => {
  if (inputClosed && inFlight === 0) process.exit(0)
}
rl.on('line', (line) => {
  const t = line.trim()
  if (!t) return
  let msg
  try {
    msg = JSON.parse(t)
  } catch {
    log('baris bukan JSON, di-skip')
    return
  }
  inFlight++
  handle(msg)
    .catch((err) => log(err instanceof Error ? err.stack || err.message : String(err)))
    .finally(() => {
      inFlight--
      maybeExit()
    })
})
rl.on('close', () => {
  inputClosed = true
  maybeExit()
})
