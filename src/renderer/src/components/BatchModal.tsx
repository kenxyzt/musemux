import { Fragment, useEffect, useRef, useState, type DragEvent } from 'react'
import type { BatchFileInfo, BatchSceneResult, PanelAnswer, PublicAccount, TastePreset } from '../../../shared/types'
import { makeT } from '../i18n'
import { downloadTextFile, fileStamp, hueFor } from '../lib'
import { Icon } from './icons'
import { MuseAvatar } from './MuseAvatar'

const L = makeT({
  'Batch scene': 'Batch scenes',
  'Banyak gambar dikritik berurutan: 1 prompt + taste + Juri yang sama buat tiap gambar.': 'Many images critiqued in sequence: same prompt + taste + Judge for each image.',
  Tutup: 'Close',
  'Batch: banyak gambar': 'Batch: many images',
  'Gambar scene': 'Scene images',
  'Pilih gambar…': 'Pick images…',
  'Pilih folder…': 'Pick folder…',
  Kosongkan: 'Clear',
  'Belum ada gambar. Pilih beberapa file atau satu folder (maks 40 gambar, 7MB per file).': 'No images yet. Pick several files or one folder (max 40 images, 7MB each).',
  'Atau tarik & lepas gambar ke sini.': 'Or drag & drop images here.',
  'Atur khusus': 'Override',
  'Prompt khusus gambar ini (kosong = pakai prompt batch)': 'Custom prompt for this image (blank = batch prompt)',
  'Taste khusus': 'Custom taste',
  'Sama dengan batch': 'Same as batch',
  'Hapus {name}': 'Remove {name}',
  'Taste preset (opsional)': 'Taste preset (optional)',
  '— tanpa taste —': '— no taste —',
  'Prompt buat Muse (dipakai buat semua gambar)': 'Prompt for Muse (used for every image)',
  'mis. Kritik scene ini: 3 hal yang udah bagus + 3 revisi paling penting.': 'e.g. Critique this scene: 3 things that already work + 3 most important revisions.',
  'Akun panel': 'Panel accounts',
  'Urutan klik = urutan ditanya (berurutan, aman buat akun).': 'Click order = ask order (sequential, safe for accounts).',
  'Minta juri nilai tiap gambar': 'Ask judge to score each image',
  'Juri otomatis (pertama sukses)': 'Auto judge (first success)',
  'Akun juri': 'Judge account',
  'Juri: {label}': 'Judge: {label}',
  'Jalankan batch': 'Run batch',
  'Stop batch': 'Stop batch',
  'Batch jalan…': 'Batch running…',
  '± {n} request Muse · ±{sec} dtk': '± {n} Muse request(s) · ±{sec} s',
  'Belum ada hasil batch': 'No batch results yet',
  'Pilih gambar + tulis prompt, pilih akun & taste, lalu jalankan. Tiap gambar diproses berurutan — hasilnya muncul di sini dan bisa diexport jadi satu Markdown.': 'Pick images + write a prompt, pick accounts & taste, then run. Each image runs sequentially — results show here and export as one Markdown file.',
  'Export .md': 'Export .md',
  '{done}/{total} gambar selesai': '{done}/{total} images done',
  'Lagi jalan: {name} ({index}/{total})': 'Running: {name} ({index}/{total})',
  'Gagal: {error}': 'Failed: {error}',
  'Juri — {label}': 'Judge — {label}',
  '{sec} dtk': '{sec} s',
  gagal: 'failed',
  'Batch selesai · {done}/{total} gambar · {sec} dtk': 'Batch finished · {done}/{total} images · {sec} s',
  'Batch dihentikan': 'Batch stopped',
  'Tunggu batch selesai dulu (atau klik Stop)': 'Wait for the batch to finish (or click Stop)',
  'Tulis prompt batch dulu': 'Write a batch prompt first',
  'Pilih minimal 1 gambar': 'Pick at least 1 image',
  'Pilih minimal 1 akun': 'Pick at least 1 account',
  'Maksimal {n} akun': 'At most {n} accounts',
  'Maksimal {n} gambar': 'At most {n} images',
  'Markdown batch diexport': 'Batch Markdown exported',
  'belum login': 'not logged in',
  'API dimatiin': 'API off',
  'khusus manual': 'manual only',
  'Prompt: {text}': 'Prompt: {text}',
  'Taste: {name}': 'Taste: {name}',
  'Gambar: {n}': 'Images: {n}',
  'Gambar {i} — {name}': 'Image {i} — {name}',
  '— selesai': '— done',
  '— dilewati': '— skipped'
})

const MAX_ACCOUNTS = 4
const MAX_FILES = 40

function cleanErr(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

function fmtBytes(n: number): string {
  if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(n / 1024))}KB`
}

/** Batch scene: banyak gambar dikritik berurutan (Panel + Juri per gambar). */
export function BatchModal({
  accounts,
  tastes,
  onClose,
  onToast,
  seed
}: {
  accounts: PublicAccount[]
  tastes: TastePreset[]
  onClose(): void
  onToast(text: string, tone?: 'ok' | 'err'): void
  seed?: { files: BatchFileInfo[]; prompt: string; tasteId?: string; judge?: boolean } | null
}) {
  const eligible = accounts.filter((a) => a.runtime.loggedIn && a.allowApi !== false && !a.reservedManual)
  const [files, setFiles] = useState<BatchFileInfo[]>(seed?.files ?? [])
  const [prompt, setPrompt] = useState(seed?.prompt ?? '')
  const [tasteId, setTasteId] = useState(seed?.tasteId ?? '')
  const [selected, setSelected] = useState<string[]>(() => eligible.slice(0, Math.min(2, eligible.length)).map((a) => a.id))
  const [judge, setJudge] = useState(true)
  const [judgeId, setJudgeId] = useState('')
  const [running, setRunning] = useState(false)
  const [scenes, setScenes] = useState<BatchSceneResult[]>([])
  const [live, setLive] = useState<{ index: number; total: number; name: string; answers: PanelAnswer[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aborted, setAborted] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [overrides, setOverrides] = useState<Record<string, { prompt?: string; tasteId?: string }>>({})
  const [ovOpen, setOvOpen] = useState<string | null>(null)
  const runningRef = useRef(false)
  const resultsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const off = window.musemux.onBatch((ev) => {
      if (ev.type === 'scene-start') setLive({ index: ev.index, total: ev.total, name: ev.name, answers: [] })
      else if (ev.type === 'answer') setLive((prev) => (prev && prev.index === ev.index ? { ...prev, answers: [...prev.answers, ev.answer] } : prev))
      else if (ev.type === 'judge') setLive((prev) => (prev && prev.index === ev.index ? prev : prev))
      else if (ev.type === 'scene-done') {
        setScenes((prev) => {
          const next = [...prev]
          next[ev.index] = ev.scene
          return next
        })
        setLive((prev) => (prev && prev.index === ev.index ? null : prev))
      } else if (ev.type === 'done') {
        setScenes(ev.scenes)
        setLive(null)
        setAborted(ev.aborted)
      }
    })
    return off
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const el = resultsRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [scenes.length, live?.answers.length])

  const handleClose = (): void => {
    if (runningRef.current) {
      void window.musemux.batchCancel()
    }
    onClose()
  }

  const pick = async (folder: boolean): Promise<void> => {
    try {
      const res = folder ? await window.musemux.batchPickFolder() : await window.musemux.batchPickFiles()
      if (!res.files.length) return
      setFiles((prev) => {
        const seen = new Set(prev.map((f) => f.path))
        const merged = [...prev, ...res.files.filter((f) => !seen.has(f.path))]
        if (merged.length > MAX_FILES) onToast(L('Maksimal {n} gambar', { n: MAX_FILES }), 'err')
        return merged.slice(0, MAX_FILES)
      })
    } catch (err) {
      onToast(cleanErr(err), 'err')
    }
  }

  const addFiles = (incoming: BatchFileInfo[]): void => {
    if (incoming.length === 0) return
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => f.path))
      const merged = [...prev, ...incoming.filter((f) => !seen.has(f.path))]
      if (merged.length > MAX_FILES) onToast(L('Maksimal {n} gambar', { n: MAX_FILES }), 'err')
      return merged.slice(0, MAX_FILES)
    })
  }

  const onDropFiles = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault()
    setDragOver(false)
    if (running) return
    const dropped = Array.from(e.dataTransfer.files || [])
    const mapped: BatchFileInfo[] = dropped
      .filter((f) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name))
      .map((f) => ({ name: f.name, path: window.musemux.batchPathForFile(f), size: f.size }))
      .filter((f) => f.path)
    if (mapped.length === 0) onToast(L('Pilih gambar scene'), 'err')
    else addFiles(mapped)
  }

  const toggle = (id: string): void => {
    if (running) return
    if (selected.includes(id)) {
      setSelected(selected.filter((x) => x !== id))
      return
    }
    if (selected.length >= MAX_ACCOUNTS) {
      onToast(L('Maksimal {n} akun', { n: MAX_ACCOUNTS }), 'err')
      return
    }
    setSelected([...selected, id])
  }

  const start = async (): Promise<void> => {
    if (!prompt.trim()) {
      onToast(L('Tulis prompt batch dulu'), 'err')
      return
    }
    if (files.length === 0) {
      onToast(L('Pilih minimal 1 gambar'), 'err')
      return
    }
    if (selected.length === 0) {
      onToast(L('Pilih minimal 1 akun'), 'err')
      return
    }
    setScenes([])
    setLive(null)
    setError(null)
    setAborted(false)
    setRunning(true)
    runningRef.current = true
    try {
      const ovPayload: Record<string, { prompt?: string; tasteId?: string }> = {}
      for (const f of files) {
        const ov = overrides[f.path]
        if (!ov) continue
        const entry: { prompt?: string; tasteId?: string } = {}
        if (ov.prompt?.trim()) entry.prompt = ov.prompt.trim()
        if (ov.tasteId) entry.tasteId = ov.tasteId
        if (entry.prompt || entry.tasteId) ovPayload[f.path] = entry
      }
      const res = await window.musemux.batchStart({
        files: files.map((f) => f.path),
        prompt: prompt.trim(),
        tasteId: tasteId || undefined,
        accounts: selected,
        judge,
        judgeAccount: judge ? judgeId || undefined : undefined,
        overrides: Object.keys(ovPayload).length ? ovPayload : undefined
      })
      setScenes(res.scenes)
      setAborted(res.aborted)
      const okCount = res.scenes.filter((s) => s.result).length
      onToast(
        res.aborted
          ? L('Batch dihentikan')
          : L('Batch selesai · {done}/{total} gambar · {sec} dtk', { done: okCount, total: files.length, sec: Math.max(1, Math.round(res.scenes.reduce((a, s) => a + (s.result?.ms ?? 0), 0) / 1000)) })
      )
    } catch (err) {
      setError(cleanErr(err))
    } finally {
      setRunning(false)
      runningRef.current = false
    }
  }

  const stop = (): void => {
    void window.musemux.batchCancel()
  }

  const buildMarkdown = (list: BatchSceneResult[]): string => {
    const taste = tastes.find((t) => t.id === tasteId)
    const lines: string[] = ['# Batch Scene — MuseMux', '']
    lines.push(L('Prompt: {text}', { text: prompt.trim() }), '')
    if (taste) lines.push(L('Taste: {name}', { name: taste.name }), '')
    lines.push(L('Gambar: {n}', { n: files.length }), '')
    list.forEach((s, i) => {
      lines.push(`## ${i + 1}. ${s.name}`, '')
      if (!s.result) {
        lines.push(`_${L('Gagal: {error}', { error: s.error ?? 'error' })}_`, '')
        return
      }
      s.result.answers.forEach((a) => {
        lines.push(`### ${a.label}${a.ok ? ` — ${(a.ms / 1000).toFixed(1)} s` : ` — ${L('gagal')}`}`, '')
        lines.push(a.ok ? a.text : `_${a.error ?? ''}_`, '')
      })
      if (s.result.judge) {
        lines.push(`### ${L('Juri — {label}', { label: s.result.judge.label })}${s.result.judge.ok ? ` — ${(s.result.judge.ms / 1000).toFixed(1)} s` : ''}`, '')
        lines.push(s.result.judge.ok ? s.result.judge.text : `_${s.result.judge.error ?? ''}_`, '')
      }
    })
    return lines.join('\n')
  }

  const exportMd = (): void => {
    const done = scenes.filter(Boolean)
    if (done.length === 0) return
    downloadTextFile(`batch-scene-${fileStamp()}.md`, buildMarkdown(done))
    onToast(L('Markdown batch diexport'))
  }

  const doneCount = scenes.filter(Boolean).length
  const showResults = doneCount > 0 || live !== null || error !== null
  const estReq = files.length * (selected.length + (judge ? 1 : 0))

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
    >
      <div
        className={`modal pmodal${dragOver ? ' is-drop' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={L('Batch scene')}
        onDragOver={(e) => {
          if (running) return
          if (Array.from(e.dataTransfer.types || []).includes('Files')) {
            e.preventDefault()
            setDragOver(true)
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOver(false)
        }}
        onDrop={onDropFiles}
      >
        <header className="modal-head gmodal-head">
          <div className="gmodal-title">
            <span className="gmodal-badge" aria-hidden="true">
              <Icon name="stack" size={17} />
            </span>
            <div>
              <h2>{L('Batch scene')}</h2>
              <p className="gmodal-sub">{L('Banyak gambar dikritik berurutan: 1 prompt + taste + Juri yang sama buat tiap gambar.')}</p>
            </div>
          </div>
          <button type="button" className="iconbtn" aria-label={L('Tutup')} onClick={handleClose}>
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="pmodal-body">
          <aside className="pmodal-side">
            <div className="gside-label-row">
              <span className="field-label">{L('Gambar scene')}</span>
              <span className="gside-count">
                {files.length}/{MAX_FILES}
              </span>
            </div>
            <div className="batch-pick-row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void pick(false)} disabled={running}>
                <Icon name="plus" size={12} /> {L('Pilih gambar…')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void pick(true)} disabled={running}>
                <Icon name="folder-open" size={12} /> {L('Pilih folder…')}
              </button>
              {files.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFiles([])} disabled={running}>
                  {L('Kosongkan')}
                </button>
              )}
            </div>
            {files.length === 0 ? (
              <p className="gmodal-hint">
                {L('Belum ada gambar. Pilih beberapa file atau satu folder (maks 40 gambar, 7MB per file).')} {L('Atau tarik & lepas gambar ke sini.')}
              </p>
            ) : (
              <div className="batch-files">
                {files.map((f) => {
                  const ov = overrides[f.path] ?? {}
                  const hasOv = Boolean(ov.prompt?.trim() || ov.tasteId)
                  return (
                    <Fragment key={f.path}>
                      <div className="batch-file">
                        <span className="batch-file-name" title={f.path}>
                          {f.name}
                        </span>
                        <span className="batch-file-size">{fmtBytes(f.size)}</span>
                        <button
                          type="button"
                          className={`btn btn-ghost btn-sm batch-ov-btn${hasOv ? ' is-on' : ''}`}
                          title={L('Atur khusus')}
                          aria-label={L('Atur khusus')}
                          onClick={() => setOvOpen(ovOpen === f.path ? null : f.path)}
                          disabled={running}
                        >
                          <Icon name="sliders" size={11} />
                        </button>
                        <button
                          type="button"
                          className="imgpick-x batch-file-x"
                          aria-label={L('Hapus {name}', { name: f.name })}
                          onClick={() => setFiles(files.filter((x) => x.path !== f.path))}
                          disabled={running}
                        >
                          <Icon name="x" size={10} />
                        </button>
                      </div>
                      {ovOpen === f.path && (
                        <div className="batch-ov">
                          <textarea
                            className="input"
                            rows={2}
                            placeholder={L('Prompt khusus gambar ini (kosong = pakai prompt batch)')}
                            value={ov.prompt ?? ''}
                            maxLength={4000}
                            disabled={running}
                            onChange={(e) => setOverrides((prev) => ({ ...prev, [f.path]: { ...prev[f.path], prompt: e.target.value } }))}
                          />
                          <select
                            className="input"
                            value={ov.tasteId ?? ''}
                            disabled={running}
                            aria-label={L('Taste khusus')}
                            onChange={(e) => setOverrides((prev) => ({ ...prev, [f.path]: { ...prev[f.path], tasteId: e.target.value } }))}
                          >
                            <option value="">{L('Sama dengan batch')}</option>
                            {tastes.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </Fragment>
                  )
                })}
              </div>
            )}

            <label className="field-label" htmlFor="btaste">
              {L('Taste preset (opsional)')}
            </label>
            <select id="btaste" className="input" value={tasteId} onChange={(e) => setTasteId(e.target.value)} disabled={running}>
              <option value="">{L('— tanpa taste —')}</option>
              {tastes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <label className="field-label" htmlFor="bprompt">
              {L('Prompt buat Muse (dipakai buat semua gambar)')}
            </label>
            <textarea
              id="bprompt"
              className="input gtopic"
              rows={3}
              placeholder={L('mis. Kritik scene ini: 3 hal yang udah bagus + 3 revisi paling penting.')}
              value={prompt}
              maxLength={4000}
              disabled={running}
              onChange={(e) => setPrompt(e.target.value)}
            />

            <div className="gside-label-row">
              <span className="field-label">{L('Akun panel')}</span>
              <span className="gside-count">
                {selected.length}/{MAX_ACCOUNTS}
              </span>
            </div>
            <p className="gmodal-hint">{L('Urutan klik = urutan ditanya (berurutan, aman buat akun).')}</p>
            <div className="gpeople">
              {accounts.length === 0 && <p className="gmodal-hint">Belum ada akun.</p>}
              {accounts.map((a) => {
                const reason = !a.runtime.loggedIn ? L('belum login') : a.allowApi === false ? L('API dimatiin') : a.reservedManual ? L('khusus manual') : null
                const order = selected.indexOf(a.id)
                const hue = hueFor(a.id)
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`gperson${order >= 0 ? ' is-on' : ''}${reason ? ' is-off' : ''}`}
                    onClick={() => toggle(a.id)}
                    disabled={running || Boolean(reason)}
                    title={reason ?? (order >= 0 ? `Urutan ke-${order + 1}` : 'Klik buat masukin batch')}
                  >
                    <MuseAvatar hue={hue} className="gperson-avatar" />
                    <span className="gperson-name">{a.label}</span>
                    {order >= 0 ? (
                      <span className="gperson-order">{order + 1}</span>
                    ) : reason ? (
                      <span className="gperson-why">{reason}</span>
                    ) : (
                      <span className="gperson-add" aria-hidden="true">
                        <Icon name="plus" size={12} />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            <label className="gcheck">
              <input type="checkbox" checked={judge} onChange={(e) => setJudge(e.target.checked)} disabled={running} />
              <span>{L('Minta juri nilai tiap gambar')}</span>
            </label>
            {judge && (
              <select className="input" value={judgeId} onChange={(e) => setJudgeId(e.target.value)} disabled={running} aria-label={L('Akun juri')}>
                <option value="">{L('Juri otomatis (pertama sukses)')}</option>
                {eligible.map((a) => (
                  <option key={a.id} value={a.id}>
                    {L('Juri: {label}', { label: a.label })}
                  </option>
                ))}
              </select>
            )}

            <div className="gmodal-foot">
              {running ? (
                <button type="button" className="btn gbtn-stop" onClick={stop}>
                  <Icon name="square" size={12} /> {L('Stop batch')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary gbtn-go"
                  onClick={() => void start()}
                  disabled={selected.length === 0 || files.length === 0 || !prompt.trim()}
                >
                  <Icon name="stack" size={15} /> {L('Jalankan batch')}
                </button>
              )}
              <p className="gmodal-est">{L('± {n} request Muse · ±{sec} dtk', { n: estReq, sec: estReq * 9 })}</p>
            </div>
          </aside>

          <div className="pmodal-main" ref={resultsRef} aria-live="polite">
            {error && (
              <div className="gbanner err">
                <Icon name="alert-triangle" size={14} /> <span>{error}</span>
              </div>
            )}
            {!showResults && (
              <div className="gempty">
                <span className="gempty-ico" aria-hidden="true">
                  <Icon name="stack" size={26} />
                </span>
                <strong>{L('Belum ada hasil batch')}</strong>
                <p>
                  {L('Pilih gambar + tulis prompt, pilih akun & taste, lalu jalankan. Tiap gambar diproses berurutan — hasilnya muncul di sini dan bisa diexport jadi satu Markdown.')}
                </p>
              </div>
            )}
            {showResults && (
              <div className="panswers-bar">
                <span className="gmodal-hint">
                  {L('{done}/{total} gambar selesai', { done: doneCount, total: files.length || doneCount })}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={exportMd} disabled={doneCount === 0}>
                  <Icon name="folder-open" size={12} /> {L('Export .md')}
                </button>
              </div>
            )}
            {scenes.map((s, i) =>
              s ? (
                <section className="batch-scene" key={`${s.path}:${i}`}>
                  <header className="batch-scene-head">
                    <strong>
                      {L('Gambar {i} — {name}', { i: i + 1, name: s.name })}
                    </strong>
                    <span className="gturn-ms">{s.result ? L('— selesai') : L('— dilewati')}</span>
                  </header>
                  {!s.result && <p className="gturn-text err">{s.error ?? 'error'}</p>}
                  {s.result && (
                    <>
                      <div className="panswers">
                        {s.result.answers.map((a) => (
                          <article key={a.accountId} className={`pcard${a.ok ? '' : ' is-err'}`}>
                            <header className="pcard-head">
                              <MuseAvatar hue={hueFor(a.accountId)} className="gturn-avatar" />
                              <strong className="gturn-name">{a.label}</strong>
                              <span className="gturn-ms">{a.ok ? L('{sec} dtk', { sec: (a.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                            </header>
                            {a.ok ? <p className="gturn-text">{a.text}</p> : <p className="gturn-text err">{a.error ?? 'error'}</p>}
                          </article>
                        ))}
                      </div>
                      {s.result.judge && (
                        <section className={`pjudge${s.result.judge.ok ? '' : ' is-err'}`}>
                          <header className="pcard-head">
                            <span className="pjudge-badge" aria-hidden="true">
                              <Icon name="check" size={13} />
                            </span>
                            <strong>{L('Juri — {label}', { label: s.result.judge.label })}</strong>
                            <span className="gturn-ms">{s.result.judge.ok ? L('{sec} dtk', { sec: (s.result.judge.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                          </header>
                          {s.result.judge.ok ? <p className="gturn-text">{s.result.judge.text}</p> : <p className="gturn-text err">{s.result.judge.error ?? 'error'}</p>}
                        </section>
                      )}
                    </>
                  )}
                </section>
              ) : null
            )}
            {live && !scenes[live.index] && (
              <section className="batch-scene batch-live">
                <header className="batch-scene-head">
                  <strong>{L('Lagi jalan: {name} ({index}/{total})', { name: live.name, index: live.index + 1, total: live.total })}</strong>
                </header>
                <div className="panswers">
                  {live.answers.map((a) => (
                    <article key={a.accountId} className={`pcard${a.ok ? '' : ' is-err'}`}>
                      <header className="pcard-head">
                        <MuseAvatar hue={hueFor(a.accountId)} className="gturn-avatar" />
                        <strong className="gturn-name">{a.label}</strong>
                        <span className="gturn-ms">{a.ok ? L('{sec} dtk', { sec: (a.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                      </header>
                      {a.ok ? <p className="gturn-text">{a.text}</p> : <p className="gturn-text err">{a.error ?? 'error'}</p>}
                    </article>
                  ))}
                </div>
                <div className="gthink">
                  <span className="gthink-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>{L('Batch jalan…')}</span>
                </div>
              </section>
            )}
            {aborted && !running && (
              <div className="gbanner">
                <Icon name="square" size={12} /> <span>{L('Batch dihentikan')}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
