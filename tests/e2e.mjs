// E2E MuseMux pakai Playwright _electron: launch app beneran (data dir temp + gateway mock),
// lalu jalanin alur: tambah akun → edit → relogin cek → gateway mock (models/401/503) →
// export vault → hapus akun → import vault → verifikasi → bersihin.
// Jalankan: npm run build && npm run test:e2e
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = mkdtempSync(join(tmpdir(), 'musemux-e2e-'))
const vaultFile = join(dataDir, 'roundtrip.mhvault')
const GW_PORT = 18797
const PASS = 'passphrase-e2e-123'

let app = null
let failure = null
const ok = (msg) => console.log('  ✓ ' + msg)

try {
  app = await electron.launch({
    args: [ROOT],
    cwd: ROOT,
    env: {
      ...process.env,
      MUSEMUX_DATA_DIR: dataDir,
      MUSEMUX_GATEWAY_MOCK: '1',
      MUSEMUX_VAULT_PATH: vaultFile,
      MUSEMUX_DEBUG_PORT: ''
    }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => !!(window.musemux && window.musemux.getState), null, { timeout: 20000 })
  assert.match(await page.title(), /MuseMux/i)
  ok('window kebuka (MuseMux)')

  // 0b. quick switcher: Ctrl+K lewat jalur before-input-event (sendInputEvent = keyboard asli)
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('muse.ai')) ?? BrowserWindow.getAllWindows()[0]
    w.focus()
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] })
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] })
  })
  await page.waitForSelector('.palette', { timeout: 5000 })
  const paletteRows = await page.locator('.palette-item').count()
  assert.ok(paletteRows >= 3, `palette mesti punya minimal 3 aksi, dapet ${paletteRows}`)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.palette', { state: 'detached', timeout: 5000 })
  ok('Ctrl+K buka quick switcher (aksi kepanggil), Esc nutup')

  // 1. state awal kosong
  let st = await page.evaluate(() => window.musemux.getState())
  assert.equal(st.accounts.length, 0, 'awal: 0 akun')
  assert.equal(st.gateway.running, false, 'awal: gateway mati')
  ok('state awal: 0 akun, gateway mati')

  // 2. tambah 2 akun (satu pakai password + TOTP)
  const base = { proxy: { mode: 'direct' }, tags: ['e2e'], notes: 'tes', allowApi: true }
  const a1 = await page.evaluate(
    (b) =>
      window.musemux.createAccount({
        ...b,
        label: 'E2E Satu',
        email: 'e2e1@example.com',
        password: 'rahasia-satu',
        totpSecret: 'JBSWY3DPEHPK3PXP'
      }),
    base
  )
  assert.equal(a1.label, 'E2E Satu')
  assert.equal(a1.hasPassword, true)
  assert.equal(a1.hasTotp, true)

  const a2 = await page.evaluate((b) => window.musemux.createAccount({ ...b, label: 'E2E Dua', email: 'e2e2@example.com', allowApi: false }), base)
  assert.equal(a2.hasPassword, false)
  st = await page.evaluate(() => window.musemux.getState())
  assert.equal(st.accounts.length, 2)
  assert.ok(Array.isArray(st.accounts[0].quotaHistory) && st.accounts[0].quotaHistory.length === 0, 'quotaHistory mulai kosong')
  ok('tambah 2 akun (satu dengan password + TOTP)')

  // 2b. health dashboard: cookie per partisi + quotaHistory kebaca dari state
  const hc = await page.evaluate(() => window.musemux.healthCookies())
  assert.deepEqual(Object.keys(hc).sort(), [a1.id, a2.id].sort(), 'healthCookies: 1 entri per akun')
  assert.equal(hc[a1.id].has, false, 'profil temp belum ada cookie hatch_sess')
  assert.equal(hc[a1.id].expiresAt, null)
  ok('healthCookies: entri per akun, cookie kosong di profil temp')

  // 2c. Ruang Grup: akun belum login → ditolak dengan pesan jelas (nggak nyentuh Muse)
  await assert.rejects(page.evaluate((id) => window.musemux.groupStart({ topic: 'tes', accountIds: [id], rounds: 1, summarize: false }), a1.id), /belum login/)
  ok('Ruang Grup: peserta belum login ditolak dengan pesan jelas')

  // 3. vault.json di disk: password & secret TOTP nggak boleh plaintext
  const raw = readFileSync(join(dataDir, 'vault.json'), 'utf8')
  assert.ok(!raw.includes('rahasia-satu'), 'password plaintext bocor di vault.json!')
  assert.ok(!raw.includes('JBSWY3DPEHPK3PXP'), 'secret TOTP plaintext bocor di vault.json!')
  assert.ok(raw.includes('e2e1@example.com'))
  ok('vault.json: password & secret TOTP terenkripsi (nggak plaintext)')

  // 4. edit akun
  const upd = await page.evaluate(
    ([id, b]) =>
      window.musemux.updateAccount(id, {
        ...b,
        label: 'E2E Satu (edit)',
        email: 'e2e1@example.com',
        allowApi: false,
        notes: 'diedit',
        tags: ['e2e', 'edit']
      }),
    [a1.id, base]
  )
  assert.equal(upd.label, 'E2E Satu (edit)')
  assert.equal(upd.allowApi, false)
  assert.equal(upd.hasPassword, true, 'password lama mesti tetap ada')
  ok('edit akun (label, notes, tags, allowApi) — password lama tetap')

  // 5. relogin tanpa password → nolak dengan alasan jelas (nggak nyentuh jaringan)
  const rl = await page.evaluate((id) => window.musemux.relogin(id), a2.id)
  assert.equal(rl.ok, false)
  assert.equal(rl.reason, 'no_password_saved')
  ok('relogin tanpa password → no_password_saved')

  // 6. gateway mock: set port → bikin key per bot → start → /v1/models 200/401 → pemakaian kecatat
  //    → key kedua: update limit, rotate (lama mati), limit 429, hapus → chat 503 no_accounts → stop
  await page.evaluate((port) => window.musemux.gatewaySetPort(port), GW_PORT)
  const created = await page.evaluate(() => window.musemux.gatewayCreateKey({ label: 'e2e-bot', hourlyLimit: 100 }))
  assert.ok(created.key.startsWith('mh_'), 'kunci mh_…')
  const g = await page.evaluate(() => window.musemux.gatewayStart())
  assert.equal(g.running, true, 'gateway mock jalan')
  assert.equal(g.port, GW_PORT)
  assert.equal(g.transport, 'mock')
  assert.equal(g.keys.length, 1)
  assert.equal(g.keys[0].label, 'e2e-bot')
  assert.equal(g.keys[0].hourlyLimit, 100)
  assert.equal(g.keys[0].hint, created.key.slice(-4))

  const r200 = await fetch(`http://127.0.0.1:${GW_PORT}/v1/models`, { headers: { Authorization: 'Bearer ' + created.key } })
  assert.equal(r200.status, 200)
  const mj = await r200.json()
  assert.equal(mj.data[0].id, 'muse')
  const r401 = await fetch(`http://127.0.0.1:${GW_PORT}/v1/models`, { headers: { Authorization: 'Bearer mh_salah' } })
  assert.equal(r401.status, 401)

  st = await page.evaluate(() => window.musemux.getState())
  const k1 = st.gateway.keys.find((k) => k.id === created.id)
  assert.equal(k1.requests, 1)
  assert.equal(k1.hour, 1)
  assert.ok(k1.lastUsedAt, 'lastUsedAt keisi')
  ok('gateway mock: key bot dibuat, models 200/401, pemakaian per key kecatat')

  // key kedua: update limit 7 → rotate (kunci lama mati) → 7x lolos, ke-8 kena 429 key_rate_limited
  const k2 = await page.evaluate(() => window.musemux.gatewayCreateKey({ label: 'e2e-bot-2', hourlyLimit: 0 }))
  let gp = await page.evaluate((id) => window.musemux.gatewayUpdateKey(id, { label: 'e2e-bot-2b', hourlyLimit: 7 }), k2.id)
  assert.equal(gp.keys.find((k) => k.id === k2.id).label, 'e2e-bot-2b')
  assert.equal(gp.keys.find((k) => k.id === k2.id).hourlyLimit, 7)
  const rot = await page.evaluate((id) => window.musemux.gatewayRotateKey(id), k2.id)
  assert.ok(rot.key.startsWith('mh_') && rot.key !== k2.key, 'kunci diganti (beda)')
  const old = await fetch(`http://127.0.0.1:${GW_PORT}/v1/models`, { headers: { Authorization: 'Bearer ' + k2.key } })
  assert.equal(old.status, 401, 'kunci lama langsung mati')
  for (let i = 0; i < 7; i++) {
    const r = await fetch(`http://127.0.0.1:${GW_PORT}/v1/models`, { headers: { Authorization: 'Bearer ' + rot.key } })
    assert.equal(r.status, 200, `panggilan ke-${i + 1} mesti lolos`)
  }
  const limited = await fetch(`http://127.0.0.1:${GW_PORT}/v1/models`, { headers: { Authorization: 'Bearer ' + rot.key } })
  assert.equal(limited.status, 429, 'limit 7/jam kena')
  assert.equal((await limited.json()).error.code, 'key_rate_limited')
  assert.ok(Number(limited.headers.get('retry-after')) >= 1)
  ok('sub-key: update limit, rotate mematikan kunci lama, limit 7/jam → 429 key_rate_limited')

  gp = await page.evaluate((id) => window.musemux.gatewayDeleteKey(id), k2.id)
  assert.equal(gp.keys.length, 1, 'key kedua kehapus')
  await assert.rejects(page.evaluate((id) => window.musemux.gatewayDeleteKey(id), created.id), /Minimal 1 kunci/)
  ok('hapus key: boleh selama ada cadangan; key terakhir ditolak')

  const r503 = await fetch(`http://127.0.0.1:${GW_PORT}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + created.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'muse', messages: [{ role: 'user', content: 'hai' }] })
  })
  assert.equal(r503.status, 503, 'belum ada akun login → 503')
  assert.equal((await r503.json()).error.code, 'no_accounts')
  const gStop = await page.evaluate(() => window.musemux.gatewayStop())
  assert.equal(gStop.running, false)
  ok('chat 503 no_accounts + gateway stop OK')

  // 7. export vault (via MUSEMUX_VAULT_PATH, tanpa dialog)
  const exp = await page.evaluate((p) => window.musemux.vaultExport(p), PASS)
  assert.equal(exp.ok, true, 'export: ' + JSON.stringify(exp))
  assert.ok(existsSync(vaultFile), 'file .mhvault kebuat')
  const et = readFileSync(vaultFile, 'utf8')
  assert.ok(!et.includes('rahasia-satu') && !et.includes('e2e1@example.com'), 'file export mesti ciphertext')
  ok('export vault → file .mhvault (isi terenkripsi)')

  // 8. hapus akun → import balik → data pulih
  await page.evaluate((id) => window.musemux.deleteAccount(id), a1.id)
  st = await page.evaluate(() => window.musemux.getState())
  assert.equal(st.accounts.length, 1)

  const imp = await page.evaluate((p) => window.musemux.vaultImport(p), PASS)
  assert.equal(imp.ok, true, 'import: ' + JSON.stringify(imp))
  st = await page.evaluate(() => window.musemux.getState())
  assert.equal(st.accounts.length, 2, 'akun balik 2')
  const back = st.accounts.find((a) => a.email === 'e2e1@example.com')
  assert.ok(back, 'akun pertama balik')
  assert.equal(back.hasPassword, true)
  assert.equal(back.hasTotp, true)
  assert.equal(back.allowApi, false)
  assert.equal(back.notes, 'diedit')
  ok('hapus akun → import → 2 akun balik lengkap (password, TOTP, allowApi, notes)')

  // 9. passphrase salah → ditolak, akun tetap
  const bad = await page.evaluate(() => window.musemux.vaultImport('passphrase-salah-sekali'))
  assert.equal(bad.ok, false)
  st = await page.evaluate(() => window.musemux.getState())
  assert.equal(st.accounts.length, 2)
  ok('import passphrase salah → ditolak, akun nggak berubah')

  // 10. bersihin semua akun
  for (const acc of st.accounts) await page.evaluate((id) => window.musemux.deleteAccount(id), acc.id)
  st = await page.evaluate(() => window.musemux.getState())
  assert.equal(st.accounts.length, 0)
  ok('hapus semua akun → 0')
} catch (err) {
  failure = err
} finally {
  if (app) await app.close().catch(() => {})
  try {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 })
  } catch {
    /* file masih dikunci bentar — biarin OS yang bersihin tmp */
  }
}

if (failure) {
  console.error('✖ e2e gagal:', failure)
  process.exit(1)
}
console.log('✓ e2e OK semua')
