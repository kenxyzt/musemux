import { useEffect, useMemo, useState } from 'react'
import type { PanelHistoryEntry } from '../../../shared/types'
import { makeT } from '../i18n'
import { downloadTextFile, fileStamp, hueFor } from '../lib'
import { Icon } from './icons'
import { MuseAvatar } from './MuseAvatar'

const L = makeT({
  'Riwayat Panel': 'Panel history',
  'Arsip hasil Panel & Batch, pilih pemenang manual, lihat leaderboard akun.': 'Archive of Panel & Batch results, mark winners manually, see the account leaderboard.',
  Tutup: 'Close',
  Leaderboard: 'Leaderboard',
  'Belum ada pemenang ditandai': 'No winners marked yet',
  'Menang {wins}× dari {runs} jawaban': 'Won {wins}× of {runs} answers',
  'Mark pemenang di arsip di bawah — akun yang paling sering dipilih jadi juara.': 'Mark a winner in the archive below — the account picked most often tops the board.',
  'Arsip ({n})': 'Archive ({n})',
  'Memuat riwayat…': 'Loading history…',
  'Belum ada riwayat Panel': 'No Panel history yet',
  'Jalankan Panel atau Batch — hasilnya otomatis tersimpan di sini, bisa dibuka lagi, diexport, dan dinilai.': 'Run Panel or Batch — results are saved here automatically, can be reopened, exported and rated.',
  'Batch': 'Batch',
  Panel: 'Panel',
  'Pemenang: {label}': 'Winner: {label}',
  'Pilih pemenang': 'Pick winner',
  'Jadi pemenang': 'Make winner',
  Pemenang: 'Winner',
  'Pemenang dibersihkan': 'Winner cleared',
  '{label} ditandai pemenang': '{label} marked as winner',
  'Export .md': 'Export .md',
  Hapus: 'Delete',
  'Yakin hapus?': 'Delete?',
  'Arsip dihapus': 'Archive deleted',
  'Markdown diexport': 'Markdown exported',
  Lihat: 'Show',
  Sembunyikan: 'Hide',
  'Juri — {label}': 'Judge — {label}',
  gagal: 'failed',
  '{sec} dtk': '{sec} s',
  'Prompt: {text}': 'Prompt: {text}',
  'Taste: {name}': 'Taste: {name}',
  'Gambar: {n}': 'Images: {n}',
  'Scene: {name}': 'Scene: {name}',
  '(tanpa teks)': '(no text)',
  'Cari prompt, scene, taste, akun…': 'Search prompt, scene, taste, account…',
  Cari: 'Search',
  Semua: 'All',
  Favorit: 'Favorites',
  'Ada pemenang': 'Has winner',
  'Nggak ada yang cocok': 'No matches',
  'Catatan (opsional)': 'Note (optional)',
  'Catatan disimpan': 'Note saved',
  'Ditandai favorit': 'Marked favorite',
  'Dihapus dari favorit': 'Removed from favorites',
  'Tandai favorit': 'Toggle favorite',
  'Bandingkan': 'Compare',
  'Tutup perbandingan': 'Close compare',
  'Bandingkan 2 arsip': 'Compare 2 archives',
  'Maksimal 2 arsip buat dibandingin': 'Pick at most 2 archives to compare',
  'Pilih 2 arsip buat dibandingin': 'Pick 2 archives to compare',
  'Ulangi batch': 'Replay batch'
})

function cleanErr(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

function entryMarkdown(e: PanelHistoryEntry): string {
  const lang = document.documentElement.lang === 'en' ? 'en-US' : 'id-ID'

  const lines = [`# Panel — MuseMux`, '', `_${new Date(e.at).toLocaleString(lang)}_`, '', `**${L('Prompt: {text}', { text: e.prompt })}**`, '']
  if (e.tasteName) lines.push(L('Taste: {name}', { name: e.tasteName }), '')
  if (e.sceneName) lines.push(L('Scene: {name}', { name: e.sceneName }), '')
  if (e.imageCount) lines.push(L('Gambar: {n}', { n: e.imageCount }), '')
  if (e.winnerLabel) lines.push(`**${L('Pemenang: {label}', { label: e.winnerLabel })}**`, '')
  e.answers.forEach((a) => {
    lines.push(`## ${a.label}${a.ok ? ` — ${(a.ms / 1000).toFixed(1)} s` : ` — ${L('gagal')}`}`, '', a.ok ? a.text || `_${L('(tanpa teks)')}_` : `_${a.error ?? ''}_`, '')
  })
  if (e.judge) {
    lines.push(`## ${L('Juri — {label}', { label: e.judge.label })}${e.judge.ok ? ` — ${(e.judge.ms / 1000).toFixed(1)} s` : ''}`, '', e.judge.ok ? e.judge.text || `_${L('(tanpa teks)')}_` : `_${e.judge.error ?? ''}_`, '')
  }
  return lines.join('\n')
}

/** Riwayat Panel + pemenang manual + leaderboard akun. */
export function HistoryModal({ onClose, onToast, onReplay }: { onClose(): void; onToast(text: string, tone?: 'ok' | 'err'): void; onReplay?(seed: { name: string; path: string; prompt: string; tasteName?: string | null }): void }) {
  const [entries, setEntries] = useState<PanelHistoryEntry[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [armedId, setArmedId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'fav' | 'win'>('all')
  const [compareIds, setCompareIds] = useState<string[]>([])

  const toggleCompare = (id: string): void => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 2) {
        onToast(L('Maksimal 2 arsip buat dibandingin'), 'err')
        return prev
      }
      return [...prev, id]
    })
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (entries ?? []).filter((e) => {
      if (filter === 'fav' && !e.favorite) return false
      if (filter === 'win' && !e.winnerLabel) return false
      if (!needle) return true
      const hay = [e.prompt, e.sceneName ?? '', e.tasteName ?? '', e.winnerLabel ?? '', e.note ?? '', ...e.answers.map((a) => a.label)].join(' ').toLowerCase()
      return hay.includes(needle)
    })
  }, [entries, q, filter])

  const updateEntry = async (id: string, patch: { favorite?: boolean; note?: string | null }, okMsg: string): Promise<void> => {
    setBusyId(id)
    try {
      setEntries(await window.musemux.panelHistoryUpdate(id, patch))
      onToast(okMsg)
    } catch (err) {
      onToast(cleanErr(err), 'err')
    } finally {
      setBusyId(null)
    }
  }

  useEffect(() => {
    let alive = true
    window.musemux
      .panelHistoryList()
      .then((list) => {
        if (alive) setEntries(list)
      })
      .catch((err) => {
        if (alive) {
          setEntries([])
          onToast(cleanErr(err), 'err')
        }
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const board = useMemo(() => {
    const map = new Map<string, { label: string; wins: number; runs: number }>()
    for (const e of entries ?? []) {
      for (const a of e.answers) {
        if (!a.ok) continue
        const row = map.get(a.label) ?? { label: a.label, wins: 0, runs: 0 }
        row.runs += 1
        map.set(a.label, row)
      }
      if (e.winnerLabel) {
        const row = map.get(e.winnerLabel) ?? { label: e.winnerLabel, wins: 0, runs: 0 }
        row.wins += 1
        map.set(e.winnerLabel, row)
      }
    }
    return [...map.values()].filter((r) => r.runs > 0 || r.wins > 0).sort((a, b) => b.wins - a.wins || b.runs - a.runs || a.label.localeCompare(b.label))
  }, [entries])

  const lang = document.documentElement.lang === 'en' ? 'en-US' : 'id-ID'

  const markWinner = async (entryId: string, label: string, current: string | null | undefined): Promise<void> => {
    setBusyId(entryId)
    try {
      const next = current === label ? null : label
      const list = await window.musemux.panelHistoryWinner(entryId, next)
      setEntries(list)
      onToast(next ? L('{label} ditandai pemenang', { label }) : L('Pemenang dibersihkan'))
    } catch (err) {
      onToast(cleanErr(err), 'err')
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (entry: PanelHistoryEntry): Promise<void> => {
    if (armedId !== entry.id) {
      setArmedId(entry.id)
      return
    }
    setBusyId(entry.id)
    try {
      const list = await window.musemux.panelHistoryDelete(entry.id)
      setEntries(list)
      setArmedId(null)
      if (openId === entry.id) setOpenId(null)
      onToast(L('Arsip dihapus'))
    } catch (err) {
      onToast(cleanErr(err), 'err')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal hmodal" role="dialog" aria-modal="true" aria-label={L('Riwayat Panel')}>
        <header className="modal-head gmodal-head">
          <div className="gmodal-title">
            <span className="gmodal-badge" aria-hidden="true">
              <Icon name="history" size={17} />
            </span>
            <div>
              <h2>{L('Riwayat Panel')}</h2>
              <p className="gmodal-sub">{L('Arsip hasil Panel & Batch, pilih pemenang manual, lihat leaderboard akun.')}</p>
            </div>
          </div>
          <button type="button" className="iconbtn" aria-label={L('Tutup')} onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="hmodal-body">
          {compareIds.length > 0 && (
            <section className="compare-box" aria-label={L('Bandingkan 2 arsip')}>
              <header className="compare-head">
                <strong>{L('Bandingkan 2 arsip')}</strong>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCompareIds([])}>
                  {L('Tutup perbandingan')}
                </button>
              </header>
              {compareIds.length < 2 ? (
                <p className="gmodal-hint">{L('Pilih 2 arsip buat dibandingin')}</p>
              ) : (
                <div className="compare-grid">
                  {compareIds.map((id) => {
                    const e = entries?.find((x) => x.id === id)
                    if (!e) return null
                    return (
                      <div className="compare-col" key={id}>
                        <div className="hentry-meta">
                          <span className="hentry-date">{new Date(e.at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                          {e.winnerLabel && <span className="hentry-chip is-win">★ {L('Pemenang: {label}', { label: e.winnerLabel })}</span>}
                        </div>
                        <p className="compare-prompt">{e.prompt}</p>
                        <div className="compare-ans">
                          {e.answers.map((a) => (
                            <div key={a.accountId} className="compare-ans-row">
                              <strong>{a.label}</strong>
                              <span>{a.ok ? a.text : a.error ?? 'error'}</span>
                            </div>
                          ))}
                        </div>
                        {e.judge && <p className="compare-judge"><strong>{L('Juri — {label}', { label: e.judge.label })}:</strong> {e.judge.ok ? e.judge.text : e.judge.error ?? 'error'}</p>}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}
          <section className="hboard" aria-label={L('Leaderboard')}>
            <div className="hboard-title">
              <Icon name="check" size={13} /> <strong>{L('Leaderboard')}</strong>
            </div>
            {board.length === 0 ? (
              <div className="hboard-empty">
                <strong>{L('Belum ada pemenang ditandai')}</strong>
                <p>{L('Mark pemenang di arsip di bawah — akun yang paling sering dipilih jadi juara.')}</p>
              </div>
            ) : (
              <div className="hboard-rows">
                {board.slice(0, 8).map((r, i) => (
                  <div className="hboard-row" key={r.label}>
                    <span className={`hboard-rank${i === 0 && r.wins > 0 ? ' is-top' : ''}`}>{i + 1}</span>
                    <MuseAvatar hue={hueFor(r.label)} className="gturn-avatar" />
                    <span className="hboard-name">{r.label}</span>
                    <span className="hboard-wins">{'★'.repeat(Math.min(5, r.wins))}{r.wins > 5 ? ` +${r.wins - 5}` : ''}</span>
                    <span className="hboard-meta">{L('Menang {wins}× dari {runs} jawaban', { wins: r.wins, runs: r.runs })}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="hlist" aria-label={L('Arsip ({n})', { n: entries?.length ?? 0 })}>
            <div className="hlist-head">{L('Arsip ({n})', { n: entries?.length ?? 0 })}</div>
            <div className="htools">
              <div className="hsearch">
                <Icon name="search" size={13} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Cari prompt, scene, taste, akun…')} aria-label={L('Cari')} />
              </div>
              <div className="hfilters">
                {([
                  ['all', L('Semua')],
                  ['fav', L('Favorit')],
                  ['win', L('Ada pemenang')]
                ] as const).map(([k, label]) => (
                  <button key={k} type="button" className={`hfilter${filter === k ? ' is-on' : ''}`} onClick={() => setFilter(k)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {entries === null && <p className="gmodal-hint">{L('Memuat riwayat…')}</p>}
            {entries !== null && entries.length === 0 && (
              <div className="gempty">
                <span className="gempty-ico" aria-hidden="true">
                  <Icon name="history" size={26} />
                </span>
                <strong>{L('Belum ada riwayat Panel')}</strong>
                <p>{L('Jalankan Panel atau Batch — hasilnya otomatis tersimpan di sini, bisa dibuka lagi, diexport, dan dinilai.')}</p>
              </div>
            )}
            {entries !== null && entries.length > 0 && filtered.length === 0 && <p className="gmodal-hint">{L('Nggak ada yang cocok')}</p>}
            {filtered.map((e) => {
              const open = openId === e.id
              return (
                <article className={`hentry${open ? ' is-open' : ''}`} key={e.id}>
                  <header className="hentry-head">
                    <div className="hentry-meta">
                      <span className="hentry-date">{new Date(e.at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                      {e.source === 'batch' && <span className="hentry-chip">{L('Batch')}</span>}
                      {e.tasteName && <span className="hentry-chip">{e.tasteName}</span>}
                      {e.imageCount ? <span className="hentry-chip">{L('Gambar: {n}', { n: e.imageCount })}</span> : null}
                      {e.winnerLabel && <span className="hentry-chip is-win">★ {L('Pemenang: {label}', { label: e.winnerLabel })}</span>}
                    </div>
                    <div className="hentry-actions">
                      {onReplay && e.scenePath && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onReplay({ name: e.sceneName || e.scenePath!.split(/[\\/]/).pop() || 'scene', path: e.scenePath!, prompt: e.prompt, tasteName: e.tasteName })}
                          title={L('Ulangi batch')}
                        >
                          <Icon name="refresh-cw" size={11} /> {L('Ulangi batch')}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn btn-ghost btn-sm hentry-cmp${compareIds.includes(e.id) ? ' is-on' : ''}`}
                        onClick={() => toggleCompare(e.id)}
                        aria-pressed={compareIds.includes(e.id)}
                      >
                        {L('Bandingkan')}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-ghost btn-sm hentry-star${e.favorite ? ' is-on' : ''}`}
                        disabled={busyId === e.id}
                        title={L('Tandai favorit')}
                        aria-label={L('Tandai favorit')}
                        onClick={() => void updateEntry(e.id, { favorite: !e.favorite }, e.favorite ? L('Dihapus dari favorit') : L('Ditandai favorit'))}
                      >
                        {e.favorite ? '★' : '☆'}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenId(open ? null : e.id)}>
                        {open ? L('Sembunyikan') : L('Lihat')}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { downloadTextFile(`panel-${fileStamp(new Date(e.at))}.md`, entryMarkdown(e)); onToast(L('Markdown diexport')) }}>
                        <Icon name="folder-open" size={12} /> {L('Export .md')}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-ghost btn-sm hentry-del${armedId === e.id ? ' is-armed' : ''}`}
                        disabled={busyId === e.id}
                        onClick={() => void remove(e)}
                        onBlur={() => armedId === e.id && setArmedId(null)}
                      >
                        <Icon name="trash-2" size={12} /> {armedId === e.id ? L('Yakin hapus?') : L('Hapus')}
                      </button>
                    </div>
                  </header>
                  {e.sceneName && <div className="hentry-scene">{L('Scene: {name}', { name: e.sceneName })}</div>}
                  <p className="hentry-prompt">{e.prompt}</p>
                  {open && (
                    <div className="hentry-body">
                      <input
                        key={`${e.id}:${e.note ?? ''}`}
                        className="input hentry-note"
                        defaultValue={e.note ?? ''}
                        placeholder={L('Catatan (opsional)')}
                        onBlur={(ev) => {
                          const v = ev.target.value.trim()
                          if (v !== (e.note ?? '')) void updateEntry(e.id, { note: v || null }, L('Catatan disimpan'))
                        }}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur()
                        }}
                      />
                      <div className="panswers">
                        {e.answers.map((a) => {
                          const isWin = e.winnerLabel === a.label
                          return (
                            <article key={a.accountId} className={`pcard${a.ok ? '' : ' is-err'}${isWin ? ' is-winner' : ''}`}>
                              <header className="pcard-head">
                                <MuseAvatar hue={hueFor(a.accountId)} className="gturn-avatar" />
                                <strong className="gturn-name">{a.label}</strong>
                                <span className="gturn-ms">{a.ok ? L('{sec} dtk', { sec: (a.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                                {a.ok && (
                                  <button
                                    type="button"
                                    className={`btn btn-ghost btn-sm pcard-pick${isWin ? ' is-on' : ''}`}
                                    disabled={busyId === e.id}
                                    onClick={() => void markWinner(e.id, a.label, e.winnerLabel)}
                                    title={isWin ? L('Pemenang dibersihkan') : L('Jadi pemenang')}
                                  >
                                    <Icon name="check" size={11} /> {isWin ? L('Pemenang') : L('Jadi pemenang')}
                                  </button>
                                )}
                              </header>
                              {a.ok ? <p className="gturn-text">{a.text || L('(tanpa teks)')}</p> : <p className="gturn-text err">{a.error ?? 'error'}</p>}
                            </article>
                          )
                        })}
                      </div>
                      {e.judge && (
                        <section className={`pjudge${e.judge.ok ? '' : ' is-err'}`}>
                          <header className="pcard-head">
                            <span className="pjudge-badge" aria-hidden="true">
                              <Icon name="check" size={13} />
                            </span>
                            <strong>{L('Juri — {label}', { label: e.judge.label })}</strong>
                            <span className="gturn-ms">{e.judge.ok ? L('{sec} dtk', { sec: (e.judge.ms / 1000).toFixed(1) }) : L('gagal')}</span>
                          </header>
                          {e.judge.ok ? <p className="gturn-text">{e.judge.text}</p> : <p className="gturn-text err">{e.judge.error ?? 'error'}</p>}
                        </section>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        </div>
      </div>
    </div>
  )
}
