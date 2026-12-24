// Bikin build/icon.ico + build/icon.png (256px) buat packaging — render SVG lewat Electron,
// lalu packing PNG ke dalam ICO (format PNG-in-ICO, didukung Windows Vista+ & NSIS).
// Jalankan sekali: node scripts/make-icon.mjs (butuh electron di node_modules)
import { app, BrowserWindow } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'build')
mkdirSync(OUT, { recursive: true })

const SIZES = [16, 24, 32, 48, 64, 128, 256]

const html = `<!doctype html><html><head><style>html,body{margin:0;background:transparent;width:100%;height:100%;overflow:hidden}</style></head><body>
<svg width="100%" height="100%" viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1d2333"/>
      <stop offset="1" stop-color="#0c0e13"/>
    </linearGradient>
    <linearGradient id="amber" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffc46b"/>
      <stop offset="1" stop-color="#ff7a1a"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="40%" r="65%">
      <stop offset="0" stop-color="#ff9a2e" stop-opacity="0.38"/>
      <stop offset="1" stop-color="#ff9a2e" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="58" fill="url(#bg)"/>
  <rect x="8" y="8" width="240" height="240" rx="58" fill="url(#glow)"/>
  <rect x="9.5" y="9.5" width="237" height="237" rx="56.5" fill="none" stroke="#ffffff" stroke-opacity="0.09" stroke-width="3"/>
  <path d="M76 173 V 92 Q 76 80 87 80 Q 94 80 99 87 L128 131 L157 87 Q162 80 169 80 Q180 80 180 92 V 173"
        fill="none" stroke="url(#amber)" stroke-width="21" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="128" cy="186" r="8.5" fill="url(#amber)"/>
</svg>
</body></html>`

app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.commandLine.appendSwitch('disable-gpu')

/** Bungkus daftar PNG jadi satu .ico (entry PNG-compressed, width/height 0 = 256). */
function packIco(pngs) {
  const count = pngs.length
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(count, 4)
  const entries = []
  let offset = 6 + count * 16
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0)
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt8(0, 2) // colors
    e.writeUInt8(0, 3) // reserved
    e.writeUInt16LE(1, 4) // planes
    e.writeUInt16LE(32, 6) // bpp
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    entries.push(e)
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)])
}

app.whenReady().then(async () => {
  // Render sekali di 256px, lalu resize ke semua ukuran (lebih gampang & konsisten warnanya)
  const win = new BrowserWindow({
    width: 256,
    height: 256,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: false }
  })
  const htmlFile = join(tmpdir(), `musemux-icon-${process.pid}.html`)
  writeFileSync(htmlFile, html, 'utf8')
  await win.loadFile(htmlFile)
  await new Promise((r) => setTimeout(r, 450))
  const shot = await win.webContents.capturePage()
  win.destroy()
  rmSync(htmlFile, { force: true })
  console.log('capture', shot.getSize().width + 'x' + shot.getSize().height)

  const pngs = SIZES.map((size) => {
    const data = size === shot.getSize().width ? shot.toPNG() : shot.resize({ width: size, height: size, quality: 'best' }).toPNG()
    console.log('icon', size, data.length, 'bytes')
    return { size, data }
  })
  const ico = packIco(pngs)
  writeFileSync(join(OUT, 'icon.ico'), ico)
  writeFileSync(join(OUT, 'icon.png'), pngs[pngs.length - 1].data)
  console.log('OK build/icon.ico', ico.length, 'bytes · build/icon.png', pngs[pngs.length - 1].data.length, 'bytes')
  app.quit()
}).catch((e) => {
  console.error('FATAL', e)
  app.exit(1)
})
setTimeout(() => app.quit(), 60000)
