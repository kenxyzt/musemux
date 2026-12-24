import { useEffect, useRef, useState } from 'react'
import type { PanelAnswer, PublicAccount, TastePreset } from '../../../shared/types'
import { downloadTextFile, fileStamp, hueFor } from '../lib'
import { makeT } from '../i18n'
import { Icon } from './icons'
import { ImagePicker } from './ImagePicker'
import { MuseAvatar } from './MuseAvatar'

interface PanelModalProps {
  accounts: PublicAccount[]
  tastes: TastePreset[]
  onClose(): void
  onToast(text: string, tone?: 'ok' | 'err'): void
  onOpenBatch?(): void
  onOpenHistory?(): void
}

const MAX_PANEL_ACCOUNTS = 4

const EN: Record<string, string> = {
  'Panel lagi jalan — tunggu selesai dulu': 'Panel is running — wait for it to finish',
  'Maksimal {n} akun per panel': 'Max {n} accounts per panel',
  'Tulis prompt atau lampirin gambar dulu': 'Write a prompt or attach an image first',
  'Pilih minimal 1 akun': 'Pick at least 1 account',
  ' · juri kasih nilai': ' · judge scored it',
  ' · juri gagal': ' · judge failed',
  'Panel selesai · {ok}/{total} akun jawab{judge} · {sec} dtk': 'Panel done · {ok}/{total} accounts answered{judge} · {sec} s',
  'Jawaban {label} dicopy': 'Answer from {label} copied',
  'Penilaian juri dicopy': 'Judge evaluation copied',
  ' (gagal)': ' (failed)',
  'gagal': 'failed',
  '[Juri: {label}]': '[Judge: {label}]',
  'Semua jawaban panel dicopy': 'All panel answers copied',
  '(tanpa teks)': '(no text)',
  '**Gambar:** {n} lampiran': '**Images:** {n} attachment(s)',
  ' — {sec} dtk': ' — {sec} s',
  ' — gagal': ' — failed',
  '## Juri — {label}': '## Judge — {label}',
  ' ({sec} dtk)': ' ({sec} s)',
  'Markdown panel diexport': 'Panel Markdown exported',
  'Satu prompt (+ gambar) ke beberapa akun Muse — jawaban ditampilin berdampingan.': 'One prompt (+ images) to several Muse accounts — answers shown side by side.',
  'Tutup': 'Close',
  'Taste preset (opsional)': 'Taste preset (optional)',
  '— tanpa taste —': '— no taste —',
  'Prompt buat Muse': 'Prompt for Muse',
  'mis. Kritik scene ini: 3 hal yang udah bagus + 3 revisi paling penting.': 'e.g. Critique this scene: 3 things that already work + 3 most important revisions.',
  'Gambar (opsional)': 'Images (optional)',
  'Akun panel': 'Panel accounts',
  'Urutan klik = urutan ditanya (berurutan, aman buat akun).': 'Click order = ask order (sequential, safe for accounts).',
  'Belum ada akun.': 'No accounts yet.',
  'belum login': 'not logged in',
  'API dimatiin': 'API disabled',
  'khusus manual': 'manual only',
  'Urutan ke-{n}': 'Order #{n}',
  'Klik buat masukin panel': 'Click to add to panel',
  'Minta': 'Ask',
  'juri': 'judge',
  'nilai jawabannya': 'to score the answers',
  '(+1 request Muse)': '(+1 Muse request)',
  'Akun juri': 'Judge account',
  'Akun juri yang nilai semua jawaban (otomatis = peserta pertama yang jawab sukses)': 'Judge account that scores all answers (auto = first participant to answer successfully)',
  'Juri otomatis (pertama sukses)': 'Auto judge (first success)',
  'Riwayat': 'History',
  'Pilih pemenang': 'Pick winner',
  'Jadi pemenang': 'Make winner',
  'Pemenang': 'Winner',
  '{label} ditandai pemenang': '{label} marked as winner',
  'Pemenang dibersihkan': 'Winner cleared',
  'Pemenang: {label}': 'Winner: {label}',
  'Tandai akun ini pemenang (masuk leaderboard)': 'Mark this account as winner (counts on leaderboard)',
  'Juri: {label}': 'Judge: {label}',
  'Panel jalan…': 'Panel running…',
  'Jalankan panel': 'Run panel',
  '± {n} request Muse berurutan · ±{sec} dtk': '± {n} Muse request(s) in sequence · ±{sec} s',
  'Belum ada jawaban panel': 'No panel answers yet',
  'Pilih taste (opsional) & tulis prompt (lampirin gambar kalau ada), pilih 1–4 akun, lalu jalankan. Kalau opsi ': 'Pick a taste (optional) & write a prompt (attach images if any), pick 1–4 accounts, then run. If the ',
  'Juri': 'Judge',
  ' dicentang, satu akun bakal nilai semua jawaban: skor, pemenang, alasan, plus saran revisi — masuk ke salinan & export Markdown.': ' option is checked, one account scores all answers: scores, winner, reasons, plus revision suggestions — included in copy & Markdown export.',
  '{done}/{total} akun selesai': '{done}/{total} accounts done',
  ' — nunggu sisanya…': ' — waiting for the rest…',
  'Salin semua': 'Copy all',
  '{sec} dtk': '{sec} s',
  'Salin jawaban akun ini': "Copy this account's answer",
  'Gagal': 'Failed',
  'Penilaian juri': 'Judge evaluation',
  'Juri — {label}': 'Judge — {label}',
  'Salin penilaian juri': 'Copy judge evaluation',
  'Juri gagal': 'Judge failed',
  'Panel jalan — {done}/{total} akun selesai, nunggu akun berikutnya jawab…': 'Panel running — {done}/{total} accounts done, waiting for the next account to answer…'
}

const L = makeT(EN)

function cleanErr(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

/**
 * Panel — Best-of-N: satu prompt (+ gambar) dikirim ke beberapa akun Muse,
 * jawabannya ditampilin berdampingan buat dibandingin.
 */
export function PanelModal({ accounts, tastes, onClose, onToast, onOpenBatch, onOpenHistory }: PanelModalProps) {
  const eligible = accounts.filter((a) => a.runtime.loggedIn && a.allowApi !== false && !a.reservedManual)
  const [prompt, setPrompt] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [tasteId, setTasteId] = useState('')
  const [selected, setSelected] = useState<string[]>(() => eligible.slice(0, Math.min(2, eligible.length)).map((a) => a.id))
  const [answers, setAnswers] = useState<PanelAnswer[]>([])
  const [judge, setJudge] = useState(true)
  const [judgeId, setJudgeId] = useState('')
  const [judgeAns, setJudgeAns] = useState<PanelAnswer | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [winnerLabel, setWinnerLabel] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const runningRef = useRef(false)
  const resultsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    promptRef.current?.focus()
  }, [])

  // event live: tiap akun yang selesai langsung muncul di kartunya
  useEffect(() => {
    const off = window.musemux.onPanel((ev) => {
      if (ev.type === 'answer') setAnswers((prev) => [...prev, ev.answer])
      else if (ev.type === 'judge') setJudgeAns(ev.answer)
    })
    return off
  }, [])

  useEffect(() => {
    const el = resultsRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [answers.length])

  const handleClose = (): void => {
    if (runningRef.current) {
      onToast(L('Panel lagi jalan — tunggu selesai dulu'), 'err')
      return
    }
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggle = (id: string): void => {
    if (running) return
    if (selected.includes(id)) {
      setSelected(selected.filter((x) => x !== id))
      return
    }
    if (selected.length >= MAX_PANEL_ACCOUNTS) {
      onToast(L('Maksimal {n} akun per panel', { n: MAX_PANEL_ACCOUNTS }), 'err')
      return
    }
    setSelected([...selected, id])
  }

  const start = async (): Promise<void> => {
    if (!prompt.trim() && images.length === 0) {
      onToast(L('Tulis prompt atau lampirin gambar dulu'), 'err')
      promptRef.current?.focus()
      return
    }
    if (selected.length === 0) {
      onToast(L('Pilih minimal 1 akun'), 'err')
      return
    }
    const taste = tastes.find((t) => t.id === tasteId)
    setAnswers([])
    setJudgeAns(null)
    setHistoryId(null)
    setWinnerLabel(null)
    setError(null)
    setRunning(true)
    runningRef.current = true
    try {
      const res = await window.musemux.panelRun({
        prompt: prompt.trim(),
        images: images.length > 0 ? images : undefined,
        accounts: selected,
        system: taste?.prompt,
        tasteName: taste?.name,
        judge,
        judgeAccount: judge ? judgeId || undefined : undefined
      })
      setAnswers(res.answers)
      setJudgeAns(res.judge ?? null)
      setHistoryId(res.historyId ?? null)
      setWinnerLabel(res.winnerLabel ?? null)
      const okCount = res.answers.filter((a) => a.ok).length
      const judgeNote = res.judge ? (res.judge.ok ? L(' · juri kasih nilai') : L(' · juri gagal')) : ''
      onToast(
        L('Panel selesai · {ok}/{total} akun jawab{judge} · {sec} dtk', {
          ok: okCount,
          total: res.answers.length,
          judge: judgeNote,
          sec: (res.ms / 1000).toFixed(1)
        })
      )
    } catch (err) {
      setError(cleanErr(err))
    } finally {
      setRunning(false)
      runningRef.current = false
    }
  }

  const copyOne = async (a: PanelAnswer): Promise<void> => {
    if (!a.ok) return
    await window.musemux.copyText(a.text)
    onToast(L('Jawaban {label} dicopy', { label: a.label }))
  }

  const copyJudge = async (): Promise<void> => {
    if (!judgeAns?.ok) return
    await window.musemux.copyText(judgeAns.text)
    onToast(L('Penilaian juri dicopy'))
  }

  const copyAll = async (): Promise<void> => {
    if (answers.length === 0) return
    const text = answers.map((a) => `[${a.label}]${a.ok ? '' : L(' (gagal)')}\n${a.ok ? a.text : a.error ?? ''}`).join('\n\n')
    await window.musemux.copyText(judgeAns ? `${text}\n\n${L('[Juri: {label}]', { label: judgeAns.label })}\n${judgeAns.ok ? judgeAns.text : judgeAns.error ?? L('gagal')}` : text)
    onToast(L('Semua jawaban panel dicopy'))
  }

  const markWinner = async (label: string): Promise<void> => {
    if (!historyId) return
    const next = winnerLabel === label ? null : label
    try {
      await window.musemux.panelHistoryWinner(historyId, next)
      setWinnerLabel(next)
      onToast(next ? L('{label} ditandai pemenang', { label }) : L('Pemenang dibersihkan'))
    } catch (err) {
      onToast(cleanErr(err), 'err')
    }
  }

  const buildMarkdown = (): string => {
    const taste = tastes.find((t) => t.id === tasteId)
    const lines: string[] = ['# Panel MuseMux — Best-of-N', '']
    if (taste) lines.push(`**Taste:** ${taste.name}`, '')
    lines.push(`**Prompt:** ${prompt.trim() || L('(tanpa teks)')}`, '')
    if (winnerLabel) lines.push(`**${L('Pemenang: {label}', { label: winnerLabel })}**`, '')
    if (images.length > 0) lines.push(L('**Gambar:** {n} lampiran', { n: images.length }), '')
    answers.forEach((a, i) => {
      lines.push(`## ${i + 1}. ${a.label}${a.ok ? L(' — {sec} dtk', { sec: (a.ms / 1000).toFixed(1) }) : L(' — gagal')}`, '')
      lines.push(a.ok ? a.text : `_${a.error ?? L('gagal')}_`, '')
    })
    if (judgeAns) {
      lines.push(`${L('## Juri — {label}', { label: judgeAns.label })}${judgeAns.ok ? L(' ({sec} dtk)', { sec: (judgeAns.ms / 1000).toFixed(1) }) : L(' — gagal')}`, '')
      lines.push(judgeAns.ok ? judgeAns.text : `_${judgeAns.error ?? L('gagal')}_`, '')
    }
    return lines.join('\n')
  }

  const exportMd = (): void => {
    if (answers.length === 0) return
    downloadTextFile(`panel-${fileStamp()}.md`, buildMarkdown())
    onToast(L('Markdown panel diexport'))
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
    >
      <div className="modal pmodal" role="dialog" aria-modal="true" aria-label="Panel Best-of-N">
        <header className="modal-head gmodal-head">
          <div className="gmodal-title">
            <span className="gmodal-badge" aria-hidden="true">
              <Icon name="columns" size={17} />
            </span>
            <div>
              <h2>Panel — Best-of-N</h2>
              <p className="gmodal-sub">
                {L('Satu prompt (+ gambar) ke beberapa akun Muse — jawaban ditampilin berdampingan.')}
              </p>
            </div>
          </div>
          <div className="gmodal-head-actions">
            {onOpenBatch && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenBatch} disabled={running} title={L('Batch scene')}>
                <Icon name="stack" size={12} /> {L('Batch')}
              </button>
            )}
            {onOpenHistory && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenHistory} disabled={running} title={L('Riwayat Panel')}>
                <Icon name="history" size={12} /> {L('Riwayat')}
              </button>
            )}
            <button type="button" className="iconbtn" aria-label={L('Tutup')} onClick={handleClose}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </header>

        <div className="pmodal-body">
          <aside className="pmodal-side">
            <label className="field-label" htmlFor="ptaste">
              {L('Taste preset (opsional)')}
            </label>
            <select id="ptaste" className="input" value={tasteId} onChange={(e) => setTasteId(e.target.value)} disabled={running}>
              <option value="">{L('— tanpa taste —')}</option>
              {tastes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <label className="field-label" htmlFor="pprompt">
              {L('Prompt buat Muse')}
            </label>
            <textarea
              id="pprompt"
              ref={promptRef}
              className="input gtopic"
              rows={3}
              placeholder={L('mis. Kritik scene ini: 3 hal yang udah bagus + 3 revisi paling penting.')}
              value={prompt}
              maxLength={4000}
              disabled={running}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void start()
              }}
            />

            <div className="gside-label-row">
              <span className="field-label">{L('Gambar (opsional)')}</span>
              <span className="gside-count">{images.length}/4</span>
            </div>
            <ImagePicker value={images} onChange={setImages} max={4} disabled={running} onError={(m) => onToast(m, 'err')} />

            <div className="gside-label-row">
              <span className="field-label">{L('Akun panel')}</span>
              <span className="gside-count">
                {selected.length}/{MAX_PANEL_ACCOUNTS}
              </span>
            </div>
            <p className="gmodal-hint">{L('Urutan klik = urutan ditanya (berurutan, aman buat akun).')}</p>
            <div className="gpeople">
              {accounts.length === 0 && <p className="gmodal-hint">{L('Belum ada akun.')}</p>}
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
                    title={reason ?? (order >= 0 ? L('Urutan ke-{n}', { n: order + 1 }) : L('Klik buat masukin panel'))}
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
              <span>
                {L('Minta')} <strong>{L('juri')}</strong> {L('nilai jawabannya')} <em>{L('(+1 request Muse)')}</em>
              </span>
            </label>
            {judge && (
              <select
                className="input"
                value={judgeId}
                onChange={(e) => setJudgeId(e.target.value)}
                disabled={running}
                aria-label={L('Akun juri')}
                title={L('Akun juri yang nilai semua jawaban (otomatis = peserta pertama yang jawab sukses)')}
              >
                <option value="">{L('Juri otomatis (pertama sukses)')}</option>
                {eligible.map((a) => (
                  <option key={a.id} value={a.id}>
                    {L('Juri: {label}', { label: a.label })}
                  </option>
                ))}
              </select>
            )}

            <div className="gmodal-foot">
              <button
                type="button"
                className="btn btn-primary gbtn-go"
                onClick={() => void start()}
                disabled={running || selected.length === 0 || (!prompt.trim() && images.length === 0)}
              >
                <Icon name="columns" size={15} /> {running ? L('Panel jalan…') : L('Jalankan panel')}
              </button>
              <p className="gmodal-est">
                {L('± {n} request Muse berurutan · ±{sec} dtk', {
                  n: selected.length + (judge ? 1 : 0),
                  sec: (selected.length + (judge ? 1 : 0)) * 9
                })}
              </p>
            </div>
          </aside>

          <div className="pmodal-main" ref={resultsRef} aria-live="polite">
            {error && (
              <div className="gbanner err">
                <Icon name="alert-triangle" size={14} /> <span>{error}</span>
              </div>
            )}
            {answers.length === 0 && !running && !error && (
              <div className="gempty">
                <span className="gempty-ico" aria-hidden="true">
                  <Icon name="columns" size={26} />
                </span>
                <strong>{L('Belum ada jawaban panel')}</strong>
                <p>
                  {L('Pilih taste (opsional) & tulis prompt (lampirin gambar kalau ada), pilih 1–4 akun, lalu jalankan. Kalau opsi ')}
                  <strong>{L('Juri')}</strong>
                  {L(' dicentang, satu akun bakal nilai semua jawaban: skor, pemenang, alasan, plus saran revisi — masuk ke salinan & export Markdown.')}
                </p>
              </div>
            )}
            {answers.length > 0 && (
              <>
                <div className="panswers-bar">
                  <span className="gmodal-hint">
                    {L('{done}/{total} akun selesai', { done: answers.length, total: selected.length })}
                    {running ? L(' — nunggu sisanya…') : ''}
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyAll()}>
                    <Icon name="copy" size={12} /> {L('Salin semua')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={exportMd}>
                    <Icon name="folder-open" size={12} /> Export .md
                  </button>
                </div>
                <div className="panswers">
                  {answers.map((a) => {
                    const hue = hueFor(a.accountId)
                    return (
                      <article key={a.accountId} className={`pcard${a.ok ? '' : ' is-err'}${winnerLabel === a.label ? ' is-winner' : ''}`}>
                        <header className="pcard-head">
                          <MuseAvatar hue={hue} className="gturn-avatar" />
                          <strong className="gturn-name">{a.label}</strong>
                          <span className="gturn-ms">{a.ok ? L('{sec} dtk', { sec: (a.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                          {a.ok && historyId && (
                            <button
                              type="button"
                              className={`btn btn-ghost btn-sm pcard-pick${winnerLabel === a.label ? ' is-on' : ''}`}
                              onClick={() => void markWinner(a.label)}
                              title={L('Tandai akun ini pemenang (masuk leaderboard)')}
                            >
                              <Icon name="check" size={11} /> {winnerLabel === a.label ? L('Pemenang') : L('Pilih pemenang')}
                            </button>
                          )}
                          {a.ok && (
                            <button type="button" className="btn btn-ghost btn-sm pcard-copy" onClick={() => void copyOne(a)} title={L('Salin jawaban akun ini')}>
                              <Icon name="copy" size={12} />
                            </button>
                          )}
                        </header>
                        {a.ok ? <p className="gturn-text">{a.text}</p> : <p className="gturn-text err">{a.error ?? L('Gagal')}</p>}
                      </article>
                    )
                  })}
                </div>
                {judgeAns && (
                  <section className={`pjudge${judgeAns.ok ? '' : ' is-err'}`} aria-label={L('Penilaian juri')}>
                    <header className="pcard-head">
                      <span className="pjudge-badge" aria-hidden="true">
                        <Icon name="check" size={13} />
                      </span>
                      <strong>{L('Juri — {label}', { label: judgeAns.label })}</strong>
                      <span className="gturn-ms">{judgeAns.ok ? L('{sec} dtk', { sec: (judgeAns.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                      {judgeAns.ok && (
                        <button type="button" className="btn btn-ghost btn-sm pcard-copy" onClick={() => void copyJudge()} title={L('Salin penilaian juri')}>
                          <Icon name="copy" size={12} />
                        </button>
                      )}
                    </header>
                    {judgeAns.ok ? <p className="gturn-text">{judgeAns.text}</p> : <p className="gturn-text err">{judgeAns.error ?? L('Juri gagal')}</p>}
                  </section>
                )}
              </>
            )}
            {running && (
              <div className="gthink">
                <span className="gthink-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  {L('Panel jalan — {done}/{total} akun selesai, nunggu akun berikutnya jawab…', { done: answers.length, total: selected.length })}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
