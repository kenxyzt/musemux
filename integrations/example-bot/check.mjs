#!/usr/bin/env node
// Cek cepat integrasi bot ↔ MuseMux gateway.
// Pemakaian:
//   MUSEMUX_KEY=mh_... node integrations/example-bot/check.mjs
//   MUSEMUX_URL=http://127.0.0.1:8790/v1 MUSEMUX_KEY=mh_... node check.mjs "halo muse"
// Nggak pernah nge-print API key. GET /v1/usage nggak dihitung request; chat iya (1 request).

const BASE = (process.env.MUSEMUX_URL || 'http://127.0.0.1:8790/v1').replace(/\/+$/, '')
const KEY = (process.env.MUSEMUX_KEY || process.env.MUSEMUX_API_KEY || '').trim()
const PROMPT = process.argv.slice(2).join(' ').trim() || 'Tes koneksi: balas satu kata "siap".'

if (!KEY) {
  console.error('MUSEMUX_KEY belum diset. Ambil dari MuseMux → Pengaturan → Kunci API per bot (mh_…).')
  process.exit(2)
}
const headers = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }

async function main() {
  let r = await fetch(`${BASE}/v1/usage`, { headers, signal: AbortSignal.timeout(15000) })
  let j = await r.json().catch(() => ({}))
  if (!r.ok) {
    console.error(`GET /v1/usage gagal: HTTP ${r.status}`, j?.error?.code || '', j?.error?.message || '')
    process.exit(1)
  }
  console.log(`key "${j.key?.label}" · jam ${j.limits.hourUsed}/${j.limits.hourlyLimit || '∞'} · hari ini ${j.limits.dayUsed}/${j.limits.dailyLimit || '∞'}`)
  console.log(`pool: ${j.pool.accountsLoggedIn}/${j.pool.accounts} login · ${j.pool.accountsAllowed} boleh API`)
  if (j.limits.limited) {
    console.log(`⚠ key kena limit ${j.limits.limited} — coba lagi ${j.limits.retryAfterSec} dtk lagi. Chat dilewati.`)
    return
  }

  const t0 = Date.now()
  r = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: 'muse', messages: [{ role: 'user', content: PROMPT }], stream: false }),
    signal: AbortSignal.timeout(190000)
  })
  j = await r.json().catch(() => ({}))
  if (!r.ok) {
    console.error(`POST /v1/chat/completions gagal: HTTP ${r.status}`, j?.error?.code || '', j?.error?.message || '')
    process.exit(1)
  }
  const ms = Date.now() - t0
  const text = String(j?.choices?.[0]?.message?.content || '').trim()
  console.log(`chat OK (${ms} ms, model ${j.model || 'muse'}): ${text.slice(0, 400)}`)
}

main().catch((e) => {
  console.error('gagal:', e?.message || e)
  process.exit(1)
})
