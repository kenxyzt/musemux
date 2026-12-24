#!/usr/bin/env node
/**
 * Publish the current (private) repo HEAD as a clean snapshot on the public repo,
 * then build the Windows installer, tag, and create a GitHub Release with the installer asset.
 *
 * Usage (from the private dev clone, working tree must be committed & clean):
 *   node scripts/release-public.mjs              # full release
 *   node scripts/release-public.mjs --dry-run    # prepare + preview diff in a temp clone, publish nothing
 *   node scripts/release-public.mjs --skip-build # reuse dist/MuseMux-Setup-<version>.exe if present
 *
 * Notes:
 * - The public history contains ONLY these release snapshots (no private commits, no secrets).
 * - Public commits use the GitHub noreply identity (override with PUBLIC_AUTHOR_EMAIL / PUBLIC_AUTHOR_NAME).
 * - Release notes come from docs/releases/v<version>.md (optional).
 * - GitHub token is read from the git credential helper (same one `git push` uses).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const DRY = argv.includes('--dry-run')
const SKIP_BUILD = argv.includes('--skip-build')
const PUBLIC_REPO = process.env.PUBLIC_REPO || 'kenxyzt/musemux'
const PUBLIC_URL = `https://github.com/${PUBLIC_REPO}.git`
const AUTHOR_NAME = process.env.PUBLIC_AUTHOR_NAME || 'kenxyzt'
const AUTHOR_EMAIL = process.env.PUBLIC_AUTHOR_EMAIL || '118510397+kenxyzt@users.noreply.github.com'
const PUBLISH_BRANCH = process.env.PUBLIC_BRANCH || 'main'

function git(cwd, args, opts = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', ...opts })
}
function run(cwd, cmd, args) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${r.status}`)
}
function npmRun(script) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', script], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`npm run ${script} exited with ${r.status}`)
}
function tokenFromGit() {
  const r = spawnSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' })
  const m = (r.stdout || '').match(/^password=(.+)$/m)
  if (!m) throw new Error('No GitHub token in git credential helper — run `git fetch` against the public repo first or sign in with git.')
  return m[1].trim()
}
function sha256File(file) {
  const hash = createHash('sha256')
  return new Promise((res, rej) => {
    const s = createReadStream(file)
    s.on('data', (c) => hash.update(c))
    s.on('end', () => res(hash.digest('hex')))
    s.on('error', rej)
  })
}

async function main() {
  if (git(ROOT, ['status', '--porcelain']).trim()) throw new Error('Working tree is not clean — commit or stash your changes first.')
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const version = pkg.version
  const tag = `v${version}`
  const notesFile = join(ROOT, 'docs', 'releases', `${tag}.md`)
  const notes = existsSync(notesFile)
    ? readFileSync(notesFile, 'utf8').trim()
    : `## MuseMux ${tag}\n\nPublic release snapshot of MuseMux ${version}.`
  const installer = join(ROOT, 'dist', `MuseMux-Setup-${version}.exe`)
  console.log(`[release] ${PUBLIC_REPO} · ${tag}${DRY ? ' · DRY RUN' : ''}`)

  // Refuse to reuse a public tag.
  if (!DRY) {
    const existing = git(ROOT, ['ls-remote', '--tags', PUBLIC_URL, `refs/tags/${tag}`]).trim()
    if (existing) throw new Error(`${tag} already exists on ${PUBLIC_REPO} — bump "version" in package.json first.`)
  }

  // Installer is built from the same clean private HEAD (dist/ is gitignored).
  if (DRY) {
    console.log('[dry-run] skipping installer build')
  } else if (SKIP_BUILD) {
    if (!existsSync(installer)) throw new Error(`--skip-build was passed but ${installer} does not exist`)
    console.log('[release] using existing installer', installer)
  } else {
    console.log('[release] building installer…')
    npmRun('dist')
    if (!existsSync(installer)) throw new Error(`Installer was not produced at ${installer}`)
  }

  const tracked = git(ROOT, ['ls-files', '-z']).split('\0').filter(Boolean)
  const work = mkdtempSync(join(tmpdir(), 'musemux-public-'))
  try {
    // Clone the public repo (or init if it is still empty), then replace its tree with this snapshot.
    let cloned = true
    try {
      run(work, 'git', ['clone', '--depth', '1', '--branch', PUBLISH_BRANCH, PUBLIC_URL, '.'])
    } catch {
      cloned = false
    }
    if (!cloned) {
      run(work, 'git', ['init', '-b', PUBLISH_BRANCH])
      run(work, 'git', ['remote', 'add', 'origin', PUBLIC_URL])
    }
    for (const entry of readdirSync(work)) {
      if (entry === '.git') continue
      rmSync(join(work, entry), { recursive: true, force: true })
    }
    for (const f of tracked) {
      const dest = join(work, f)
      mkdirSync(dirname(dest), { recursive: true })
      cpSync(join(ROOT, f), dest)
    }
    run(work, 'git', ['add', '-A'])
    const staged = git(work, ['diff', '--cached', '--stat']).trim()
    if (!staged) {
      console.log('[release] snapshot is identical to public repo — nothing to publish')
      return
    }
    console.log('[release] snapshot diff:\n' + staged)
    const ident = ['-c', `user.name=${AUTHOR_NAME}`, '-c', `user.email=${AUTHOR_EMAIL}`]
    run(work, 'git', [...ident, 'commit', '-q', '-m', `MuseMux ${tag} — public release`])
    const head = git(work, ['rev-parse', '--short', 'HEAD']).trim()
    console.log(`[release] snapshot commit ${head} (${AUTHOR_NAME} <${AUTHOR_EMAIL}>)`)
    if (DRY) {
      console.log('[dry-run] files in snapshot: ' + tracked.length)
      console.log('[dry-run] release notes preview:\n' + notes.slice(0, 400))
      console.log('[dry-run] would push main + tag ' + tag + ', build installer, upload asset. Nothing pushed.')
      return
    }
    run(work, 'git', ['tag', tag])
    console.log('[release] pushing main + tag…')
    run(work, 'git', ['push', 'origin', `${PUBLISH_BRANCH}`])
    run(work, 'git', ['push', 'origin', `refs/tags/${tag}`])

    // GitHub Release + installer asset.
    const token = tokenFromGit()
    const api = async (path, opts = {}) => {
      const res = await fetch('https://api.github.com' + path, {
        ...opts,
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'musemux-release', ...(typeof opts.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) }
      })
      const text = await res.text()
      let json = null
      try {
        json = text ? JSON.parse(text) : null
      } catch {
        /* noop */
      }
      return { status: res.status, json, text }
    }
    const size = statSync(installer).size
    const sha = await sha256File(installer)
    const body = `${notes}\n\n### Install (Windows 10/11 x64)\n1. Download **MuseMux-Setup-${version}.exe** below.\n2. Run it. The installer is **not code-signed**, so SmartScreen may warn → **More info → Run anyway**.\n\n\`\`\`\nSHA-256  MuseMux-Setup-${version}.exe: ${sha}\nSize:    ${size} bytes\n\`\`\`\n`
    const rel = await api(`/repos/${PUBLIC_REPO}/releases`, {
      method: 'POST',
      body: JSON.stringify({ tag_name: tag, target_commitish: PUBLISH_BRANCH, name: `MuseMux ${tag}`, body, draft: false, prerelease: false })
    })
    if (rel.status !== 201 || !rel.json?.id) throw new Error(`Release create failed (${rel.status}): ${rel.text}`)
    console.log('[release] created release', rel.json.html_url)
    // Installer + metadata auto-update (latest.yml & blockmap) — electron-updater butuh ketiganya.
    const latestYml = join(ROOT, 'dist', 'latest.yml')
    if (!existsSync(latestYml)) throw new Error('dist/latest.yml was not generated — check build.publish config in package.json')
    const uploads = [
      { name: `MuseMux-Setup-${version}.exe`, file: installer, type: 'application/octet-stream' },
      { name: 'latest.yml', file: latestYml, type: 'text/yaml' }
    ]
    const blockmap = installer + '.blockmap'
    if (existsSync(blockmap)) uploads.push({ name: `MuseMux-Setup-${version}.exe.blockmap`, file: blockmap, type: 'application/octet-stream' })
    for (const a of uploads) {
      const sizeA = statSync(a.file).size
      const up = await fetch(`https://uploads.github.com/repos/${PUBLIC_REPO}/releases/${rel.json.id}/assets?name=${encodeURIComponent(a.name)}`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': a.type, 'Content-Length': String(sizeA), 'User-Agent': 'musemux-release' },
        body: createReadStream(a.file),
        duplex: 'half',
        signal: AbortSignal.timeout(300000)
      })
      const asset = await up.json().catch(() => ({}))
      if (up.status !== 201) throw new Error(`Asset upload failed for ${a.name} (${up.status}): ${JSON.stringify(asset)}`)
      console.log(`[release] uploaded ${asset.name} (${asset.size} bytes, ${asset.state})`)
    }
    console.log(`[release] done → ${rel.json.html_url}`)
    console.log(`[release] SHA-256 ${sha}`)
  } finally {
    try {
      rmSync(work, { recursive: true, force: true })
    } catch {
      /* noop */
    }
  }
}

main().catch((err) => {
  console.error('[release] ERROR:', err.message)
  process.exit(1)
})
