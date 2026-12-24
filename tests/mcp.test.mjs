// Tes MCP server stdio (mcp/musemux-mcp.mjs) pakai gateway palsu — tanpa Electron, tanpa akun Muse.
// Jalankan: npm run test:mcp
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = join(ROOT, 'mcp', 'musemux-mcp.mjs')

function startFakeGateway() {
  const seen = []
  const srv = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      let parsed = null
      try {
        parsed = JSON.parse(body || '{}')
      } catch {
        /* biarin null */
      }
      seen.push({ url: req.url, auth: req.headers.authorization ?? null, body: parsed })
      if (req.headers.authorization !== 'Bearer mh_test') {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { code: 'invalid_api_key', message: 'API key nggak valid.' } }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          id: 'x',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: 'halo dari muse' } }]
        })
      )
    })
  })
  return new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, seen }))
  })
}

/** Buka sesi MCP stdio: kirim JSON-RPC, tunggu balasan sesuai id. */
function openSession(env) {
  const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = new Map()
  const notifications = []
  const stderr = []
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      if (msg.id === undefined) {
        notifications.push(msg)
        continue
      }
      const p = pending.get(msg.id)
      if (p) {
        pending.delete(msg.id)
        p(msg)
      }
    }
  })
  child.stderr.on('data', (c) => stderr.push(c))
  let seq = 0
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => reject(new Error(`timeout nunggu balasan ${method}`)), 8000)
      pending.set(id, (msg) => {
        clearTimeout(timer)
        resolve(msg)
      })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
  const close = () =>
    new Promise((resolve) => {
      child.on('exit', resolve)
      child.stdin.end()
      setTimeout(() => {
        child.kill()
        resolve()
      }, 1500)
    })
  return { request, notify, close, notifications, stderr }
}

test('mcp: initialize → tools/list → tools/call muse_ask lewat gateway', async () => {
  const gw = await startFakeGateway()
  const s = openSession({ MUSEMUX_URL: `http://127.0.0.1:${gw.port}/v1`, MUSEMUX_KEY: 'mh_test' })
  try {
    const init = await s.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
    assert.equal(init.result.protocolVersion, '2024-11-05')
    assert.equal(init.result.serverInfo.name, 'musemux-mcp')
    assert.ok(init.result.capabilities.tools, 'capabilities.tools ada')
    s.notify('notifications/initialized')

    const list = await s.request('tools/list', {})
    assert.equal(list.result.tools.length, 4)
    assert.deepEqual(
      list.result.tools.map((t) => t.name),
      ['muse_ask', 'muse_panel', 'muse_groupchat', 'muse_usage']
    )
    assert.equal(list.result.tools[0].name, 'muse_ask')
    assert.deepEqual(list.result.tools[0].inputSchema.required, ['prompt'])

    const call = await s.request('tools/call', {
      name: 'muse_ask',
      arguments: { prompt: 'halo muse', system: 'jawab singkat' }
    })
    assert.equal(call.result.isError, undefined)
    assert.equal(call.result.content[0].text, 'halo dari muse')
    assert.equal(gw.seen.length, 1)
    assert.equal(gw.seen[0].url, '/v1/chat/completions')
    assert.equal(gw.seen[0].auth, 'Bearer mh_test')
    assert.equal(gw.seen[0].body.model, 'muse')
    assert.deepEqual(gw.seen[0].body.messages, [
      { role: 'system', content: 'jawab singkat' },
      { role: 'user', content: 'halo muse' }
    ])
  } finally {
    await s.close()
    gw.srv.close()
  }
})

test('mcp: error gateway 401 & key kosong → isError + pesan jelas; method asing → -32601', async () => {
  const gw = await startFakeGateway()
  const bad = openSession({ MUSEMUX_URL: `http://127.0.0.1:${gw.port}/v1`, MUSEMUX_KEY: 'mh_salah' })
  try {
    const call = await bad.request('tools/call', { name: 'muse_ask', arguments: { prompt: 'hai' } })
    assert.equal(call.result.isError, true)
    assert.match(call.result.content[0].text, /401 invalid_api_key/)
  } finally {
    await bad.close()
  }

  const nokey = openSession({ MUSEMUX_URL: `http://127.0.0.1:${gw.port}/v1`, MUSEMUX_KEY: '' })
  try {
    const call = await nokey.request('tools/call', { name: 'muse_ask', arguments: { prompt: 'hai' } })
    assert.equal(call.result.isError, true)
    assert.match(call.result.content[0].text, /MUSEMUX_KEY belum diset/)
    const unknown = await nokey.request('tools/call', { name: 'tool_aneh', arguments: {} })
    assert.equal(unknown.result.isError, true)
    assert.match(unknown.result.content[0].text, /Tool nggak dikenal/)
    const nf = await nokey.request('resources/list', {})
    assert.equal(nf.error.code, -32601)
    const ping = await nokey.request('ping', {})
    assert.deepEqual(ping.result, {})
  } finally {
    await nokey.close()
    gw.srv.close()
  }
})

test('mcp: muse_ask + images + taste → content parts image_url & taste diterusin ke gateway', async () => {
  const gw = await startFakeGateway()
  const s = openSession({ MUSEMUX_URL: `http://127.0.0.1:${gw.port}/v1`, MUSEMUX_KEY: 'mh_test' })
  try {
    const call = await s.request('tools/call', {
      name: 'muse_ask',
      arguments: { prompt: 'kritik gambar ini', images: ['data:image/png;base64,AAAA'], taste: 'strict' }
    })
    assert.equal(call.result.isError, undefined)
    const content = gw.seen[0].body.messages[0].content
    assert.ok(Array.isArray(content), 'content mesti array parts')
    assert.deepEqual(content[0], { type: 'text', text: 'kritik gambar ini' })
    assert.deepEqual(content[1], { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } })
    assert.equal(gw.seen[0].body.taste, 'strict')
  } finally {
    await s.close()
    gw.srv.close()
  }
})
