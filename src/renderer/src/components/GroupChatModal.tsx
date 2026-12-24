import { useEffect, useMemo, useRef, useState } from 'react'
import type { GroupChatFinal, GroupChatTurn, PublicAccount } from '../../../shared/types'
import { downloadTextFile, fileStamp, hueFor } from '../lib'
import { makeT } from '../i18n'
import { Icon } from './icons'
import { ImagePicker } from './ImagePicker'
import { MuseAvatar } from './MuseAvatar'

const EN: Record<string, string> = {
  'Ruang Grup': 'Group Chat',
  'Tutup': 'Close',
  'Topik diskusi': 'Discussion topic',
  'mis. Rencana konten YouTube bulan depan — pilih 3 ide terbaik dan alesan singkatnya.':
    'e.g. YouTube content plan for next month — pick the 3 best ideas and a short reason for each.',
  'Diskusi bergiliran antar akun Muse · tiap giliran = 1 request Muse asli (±9 dtk); antrean, jeda & limit akun tetap dijaga.':
    'Turn-based discussion between Muse accounts · each turn = 1 real Muse request (±9s); account queue, pacing & limits still apply.',
  'Download transkrip diskusi sebagai Markdown': 'Download discussion transcript as Markdown',
  'Gambar (opsional)': 'Images (optional)',
  'Peserta': 'Participants',
  'Urutan klik = urutan giliran bicara.': 'Click order = speaking turn order.',
  'Belum ada akun.': 'No accounts yet.',
  'belum login': 'not logged in',
  'API dimatiin': 'API disabled',
  'Giliran ke-{n}': 'Turn #{n}',
  'Klik buat masukin giliran': 'Click to add to the turn order',
  'Putaran': 'Rounds',
  'Jumlah putaran': 'Number of rounds',
  'Rangkum di akhir': 'Summarize at the end',
  '(1 request tambahan)': '(1 extra request)',
  'Mulai diskusi': 'Start discussion',
  '± {requests} request Muse · ±{sec} dtk': '± {requests} Muse requests · ±{sec}s',
  ' · 1 peserta = refleksi diri': ' · 1 participant = self-reflection',
  'Belum ada diskusi': 'No discussion yet',
  'Tulis topik, pilih akun peserta, lalu mulai. Tiap akun Muse jawab bergiliran dan saling menanggapi — hasilnya satu transkrip plus rangkuman akhir.':
    'Write a topic, pick participant accounts, then start. Each Muse account answers in turn and responds to the others — you get one transcript plus a final summary.',
  'putaran {n}': 'round {n}',
  '{sec} dtk': '{sec}s',
  'gagal': 'failed',
  'Gagal': 'Failed',
  'Giliran': 'Turn:',
  '· putaran {round}/{rounds} — lagi mikir…': '· round {round}/{rounds} — thinking…',
  'Nyusun rangkuman akhir…': 'Writing final summary…',
  'Rangkuman akhir': 'Final summary',
  'oleh {label} · {sec} dtk': 'by {label} · {sec}s',
  'Rangkuman gagal: {err}': 'Summary failed: {err}',
  'Diskusi dihentikan sebelum selesai.': 'Discussion stopped before finishing.',
  'Maksimal {n} peserta per diskusi': 'Maximum {n} participants per discussion',
  'Topik diskusi masih kosong': 'Discussion topic is still empty',
  'Pilih minimal 1 akun peserta': 'Select at least 1 participant account',
  'Diskusi dihentikan': 'Discussion stopped',
  'Diskusi selesai · {turns} giliran · {sec} dtk': 'Discussion finished · {turns} turns · {sec}s',
  'Transkrip diexport ke Markdown': 'Transcript exported to Markdown',
  '# Ruang Grup MuseMux': '# MuseMux Group Chat',
  '**Topik:** {topic}': '**Topic:** {topic}',
  '**Peserta:** {names}': '**Participants:** {names}',
  '**Putaran:** {n}': '**Rounds:** {n}',
  '## Putaran {round} — {label}{status}': '## Round {round} — {label}{status}',
  ' ({sec} dtk)': ' ({sec}s)',
  ' — gagal': ' — failed',
  '## Rangkuman akhir — {label} ({sec} dtk)': '## Final summary — {label} ({sec}s)'
}
const L = makeT(EN)

interface GroupChatModalProps {
  accounts: PublicAccount[]
  onClose(): void
  onToast(text: string, tone?: 'ok' | 'err'): void
}

const MAX_PARTICIPANTS = 6
const ROUND_CHOICES = [1, 2, 3, 4]

function cleanErr(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

/**
 * Ruang Grup — diskusi bergiliran antar akun Muse.
 * Tiap giliran = 1 request Muse asli lewat scheduler gateway (antrean/jeda/limit akun tetap jalan).
 */
export function GroupChatModal({ accounts, onClose, onToast }: GroupChatModalProps) {
  const eligible = useMemo(() => accounts.filter((a) => a.runtime.loggedIn && a.allowApi !== false), [accounts])
  const [topic, setTopic] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>(() => eligible.slice(0, Math.min(3, eligible.length)).map((a) => a.id))
  const [rounds, setRounds] = useState(2)
  const [summarize, setSummarize] = useState(true)
  const [running, setRunning] = useState(false)
  const [turns, setTurns] = useState<GroupChatTurn[]>([])
  const [final, setFinal] = useState<GroupChatFinal | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [aborted, setAborted] = useState(false)
  const runningRef = useRef(false)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const topicRef = useRef<HTMLTextAreaElement>(null)

  // event live dari main process: giliran & rangkuman muncul satu-satu
  useEffect(() => {
    const off = window.musemux.onGroup((ev) => {
      if (ev.type === 'turn' && ev.turn) setTurns((prev) => [...prev, ev.turn as GroupChatTurn])
      else if (ev.type === 'final' && ev.final) setFinal(ev.final)
    })
    return off
  }, [])

  useEffect(() => {
    topicRef.current?.focus()
  }, [])

  useEffect(() => {
    const el = transcriptRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns.length, final, running, error])

  const handleClose = (): void => {
    if (runningRef.current) void window.musemux.groupCancel()
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (runningRef.current) void window.musemux.groupCancel()
        onClose()
      }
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
    if (selected.length >= MAX_PARTICIPANTS) {
      onToast(L('Maksimal {n} peserta per diskusi', { n: MAX_PARTICIPANTS }), 'err')
      return
    }
    setSelected([...selected, id])
  }

  const start = async (): Promise<void> => {
    const t = topic.trim()
    if (!t) {
      onToast(L('Topik diskusi masih kosong'), 'err')
      topicRef.current?.focus()
      return
    }
    if (selected.length === 0) {
      onToast(L('Pilih minimal 1 akun peserta'), 'err')
      return
    }
    setTurns([])
    setFinal(null)
    setError(null)
    setSummaryError(null)
    setAborted(false)
    setRunning(true)
    runningRef.current = true
    try {
      const res = await window.musemux.groupStart({
        topic: t,
        accountIds: selected,
        rounds,
        summarize,
        images: images.length > 0 ? images : undefined
      })
      setTurns(res.turns)
      setFinal(res.final)
      setSummaryError(res.summaryError ?? null)
      setAborted(Boolean(res.aborted))
      if (res.aborted) onToast(L('Diskusi dihentikan'))
      else onToast(L('Diskusi selesai · {turns} giliran · {sec} dtk', { turns: res.turns.length, sec: (res.ms / 1000).toFixed(0) }))
    } catch (err) {
      setError(cleanErr(err))
    } finally {
      setRunning(false)
      runningRef.current = false
    }
  }

  const stop = (): void => {
    void window.musemux.groupCancel()
  }

  const estRequests = selected.length * rounds + (summarize ? 1 : 0)
  const selectedAccounts = selected.map((id) => accounts.find((a) => a.id === id)).filter((a): a is PublicAccount => Boolean(a))
  const anyOk = turns.some((t) => t.ok)
  let nextUp: { label: string; round: number } | null = null
  if (running && selected.length > 0 && turns.length < selected.length * rounds) {
    const idx = turns.length % selected.length
    nextUp = { label: selectedAccounts[idx]?.label ?? '…', round: Math.floor(turns.length / selected.length) + 1 }
  }
  const waitingSummary = running && !nextUp && summarize && anyOk

  const exportMd = (): void => {
    if (turns.length === 0) return
    const names = selected.map((id) => accounts.find((a) => a.id === id)?.label ?? id).join(', ')
    const lines: string[] = [
      L('# Ruang Grup MuseMux'),
      '',
      L('**Topik:** {topic}', { topic: topic.trim() }),
      '',
      L('**Peserta:** {names}', { names }),
      L('**Putaran:** {n}', { n: rounds }),
      ''
    ]
    for (const t of turns) {
      const status = t.ok ? L(' ({sec} dtk)', { sec: (t.ms / 1000).toFixed(1) }) : L(' — gagal')
      lines.push(L('## Putaran {round} — {label}{status}', { round: t.round, label: t.label, status }), '')
      lines.push(t.ok ? t.text : `_${t.error ?? L('gagal')}_`, '')
    }
    if (final) {
      lines.push(
        L('## Rangkuman akhir — {label} ({sec} dtk)', { label: final.label, sec: (final.ms / 1000).toFixed(1) }),
        '',
        final.text,
        ''
      )
    }
    downloadTextFile(`ruang-grup-${fileStamp()}.md`, lines.join('\n'))
    onToast(L('Transkrip diexport ke Markdown'))
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
    >
      <div className="modal gmodal" role="dialog" aria-modal="true" aria-label={L('Ruang Grup')}>
        <header className="modal-head gmodal-head">
          <div className="gmodal-title">
            <span className="gmodal-badge" aria-hidden="true">
              <Icon name="chat" size={17} />
            </span>
            <div>
              <h2>{L('Ruang Grup')}</h2>
              <p className="gmodal-sub">
                {L(
                  'Diskusi bergiliran antar akun Muse · tiap giliran = 1 request Muse asli (±9 dtk); antrean, jeda & limit akun tetap dijaga.'
                )}
              </p>
            </div>
          </div>
          <div className="gmodal-head-actions">
            {turns.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={exportMd}
                title={L('Download transkrip diskusi sebagai Markdown')}
              >
                <Icon name="folder-open" size={12} /> Export .md
              </button>
            )}
            <button type="button" className="iconbtn" aria-label={L('Tutup')} onClick={handleClose}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </header>

        <div className="gmodal-body">
          <aside className="gmodal-side">
            <label className="field-label" htmlFor="gtopic">
              {L('Topik diskusi')}
            </label>
            <textarea
              id="gtopic"
              ref={topicRef}
              className="input gtopic"
              rows={3}
              placeholder={L('mis. Rencana konten YouTube bulan depan — pilih 3 ide terbaik dan alesan singkatnya.')}
              value={topic}
              maxLength={2000}
              disabled={running}
              onChange={(e) => setTopic(e.target.value)}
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
              <span className="field-label">{L('Peserta')}</span>
              <span className="gside-count">
                {selected.length}/{MAX_PARTICIPANTS}
              </span>
            </div>
            <p className="gmodal-hint">{L('Urutan klik = urutan giliran bicara.')}</p>
            <div className="gpeople">
              {accounts.length === 0 && <p className="gmodal-hint">{L('Belum ada akun.')}</p>}
              {accounts.map((a) => {
                const okLogin = a.runtime.loggedIn
                const okApi = a.allowApi !== false
                const usable = okLogin && okApi
                const order = selected.indexOf(a.id)
                const reason = !okLogin ? L('belum login') : !okApi ? L('API dimatiin') : null
                const hue = hueFor(a.id)
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`gperson${order >= 0 ? ' is-on' : ''}${usable ? '' : ' is-off'}`}
                    onClick={() => toggle(a.id)}
                    disabled={running || !usable}
                    title={reason ?? (order >= 0 ? L('Giliran ke-{n}', { n: order + 1 }) : L('Klik buat masukin giliran'))}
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

            <span className="field-label">{L('Putaran')}</span>
            <div className="gseg" role="group" aria-label={L('Jumlah putaran')}>
              {ROUND_CHOICES.map((n) => (
                <button key={n} type="button" className={`gseg-btn${rounds === n ? ' is-on' : ''}`} onClick={() => setRounds(n)} disabled={running}>
                  {n}×
                </button>
              ))}
            </div>

            <label className="gcheck">
              <input type="checkbox" checked={summarize} onChange={(e) => setSummarize(e.target.checked)} disabled={running} />
              <span>
                {L('Rangkum di akhir')} <em>{L('(1 request tambahan)')}</em>
              </span>
            </label>

            <div className="gmodal-foot">
              {running ? (
                <button type="button" className="btn gbtn-stop" onClick={stop}>
                  <Icon name="square" size={12} /> Stop
                </button>
              ) : (
                <button type="button" className="btn btn-primary gbtn-go" onClick={() => void start()} disabled={selected.length === 0 || !topic.trim()}>
                  <Icon name="chat" size={15} /> {L('Mulai diskusi')}
                </button>
              )}
              <p className="gmodal-est">
                {L('± {requests} request Muse · ±{sec} dtk', { requests: estRequests, sec: estRequests * 9 })}
                {selected.length < 2 ? L(' · 1 peserta = refleksi diri') : ''}
              </p>
            </div>
          </aside>

          <div className="gmodal-main" ref={transcriptRef} aria-live="polite">
            {turns.length === 0 && !running && !error && (
              <div className="gempty">
                <span className="gempty-ico" aria-hidden="true">
                  <Icon name="chat" size={26} />
                </span>
                <strong>{L('Belum ada diskusi')}</strong>
                <p>
                  {L(
                    'Tulis topik, pilih akun peserta, lalu mulai. Tiap akun Muse jawab bergiliran dan saling menanggapi — hasilnya satu transkrip plus rangkuman akhir.'
                  )}
                </p>
              </div>
            )}
            {error && (
              <div className="gbanner err">
                <Icon name="alert-triangle" size={14} /> <span>{error}</span>
              </div>
            )}
            {turns.map((t, i) => {
              const hue = hueFor(t.accountId)
              return (
                <article key={`${t.round}:${t.accountId}:${i}`} className={`gturn${t.ok ? '' : ' is-err'}`}>
                  <div className="gturn-head">
                    <MuseAvatar hue={hue} className="gturn-avatar" />
                    <strong className="gturn-name">{t.label}</strong>
                    <span className="gturn-round">{L('putaran {n}', { n: t.round })}</span>
                    <span className="gturn-ms">{t.ok ? L('{sec} dtk', { sec: (t.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                  </div>
                  {t.ok ? <p className="gturn-text">{t.text}</p> : <p className="gturn-text err">{t.error ?? L('Gagal')}</p>}
                </article>
              )
            })}
            {running && nextUp && (
              <div className="gthink">
                <span className="gthink-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  {L('Giliran')} <strong>{nextUp.label}</strong> {L('· putaran {round}/{rounds} — lagi mikir…', { round: nextUp.round, rounds })}
                </span>
              </div>
            )}
            {waitingSummary && (
              <div className="gthink">
                <span className="gthink-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>{L('Nyusun rangkuman akhir…')}</span>
              </div>
            )}
            {final && (
              <section className="gfinal" aria-label={L('Rangkuman akhir')}>
                <header>
                  <span className="gfinal-badge" aria-hidden="true">
                    <Icon name="check" size={13} />
                  </span>
                  <strong>{L('Rangkuman akhir')}</strong>
                  <span className="gfinal-by">
                    {L('oleh {label} · {sec} dtk', { label: final.label, sec: (final.ms / 1000).toFixed(1) })}
                  </span>
                </header>
                <p className="gturn-text">{final.text}</p>
              </section>
            )}
            {summaryError && !running && (
              <div className="gbanner warn">
                <Icon name="alert-triangle" size={14} /> <span>{L('Rangkuman gagal: {err}', { err: summaryError })}</span>
              </div>
            )}
            {aborted && !running && (
              <div className="gbanner">
                <Icon name="square" size={12} /> <span>{L('Diskusi dihentikan sebelum selesai.')}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
