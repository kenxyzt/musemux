// Orkestrator Ruang Grup: diskusi bergiliran antar akun Muse (1 akun = 1 peserta, tiap giliran = 1 request Muse).
// Modul murni tanpa Electron — function `ask` di-inject biar gampang dites & dipakai dari gateway / main.
import type { ChatMessage } from './gateway'
import type { GroupChatFinal, GroupChatResult, GroupChatTurn } from '../shared/types'

export interface GroupParticipant {
  id: string
  label: string
}

export interface GroupChatDeps {
  /** urutan giliran bicara */
  participants: GroupParticipant[]
  /** tanya satu akun; throw kalau gagal */
  ask(accountId: string, messages: ChatMessage[], signal?: AbortSignal): Promise<{ text: string; ms: number }>
  onTurn?(turn: GroupChatTurn): void
  onFinal?(final: GroupChatFinal): void
  signal?: AbortSignal
}

export interface GroupChatOptions {
  topic: string
  rounds: number
  /** rangkum di akhir (dikerjain peserta pertama yang jawabannya sukses) */
  summarize?: boolean
  system?: string
  /** lampiran gambar (data URL / http, maks 4) yang ikut di tiap giliran */
  images?: string[]
}

const MAX_TOPIC = 2000
export const GROUP_MAX_PARTICIPANTS = 6
export const GROUP_MAX_ROUNDS = 4

export function cleanGroupOptions(input: GroupChatOptions): { topic: string; rounds: number; summarize: boolean; system?: string; images: string[] } {
  const topic = String(input?.topic ?? '').trim().slice(0, MAX_TOPIC)
  if (!topic) throw new Error('Topik diskusi wajib diisi')
  const r = Math.floor(Number(input?.rounds ?? 1))
  const rounds = Number.isFinite(r) ? Math.max(1, Math.min(GROUP_MAX_ROUNDS, r)) : 1
  const system = input?.system ? String(input.system).trim().slice(0, 2000) : undefined
  const images: string[] = []
  if (Array.isArray(input?.images)) {
    for (const x of input.images) {
      if (typeof x === 'string' && x.trim()) images.push(x.trim())
      if (images.length >= 4) break
    }
  }
  return { topic, rounds, summarize: input?.summarize !== false, system: system || undefined, images }
}

function namesOf(participants: GroupParticipant[]): string {
  return participants.map((p) => `"${p.label}"`).join(', ')
}

function transcriptText(turns: GroupChatTurn[]): string {
  return turns.map((t) => `[Putaran ${t.round}] ${t.label}: ${t.ok ? t.text : `(gagal: ${t.error ?? 'error'})`}`).join('\n\n')
}

export async function runGroupChat(opts: GroupChatOptions, deps: GroupChatDeps): Promise<GroupChatResult> {
  const { topic, rounds, summarize, system, images } = cleanGroupOptions(opts)
  const started = Date.now()
  const turns: GroupChatTurn[] = []
  let final: GroupChatFinal | null = null
  let summaryError: string | null = null
  let aborted = false
  const names = namesOf(deps.participants)
  const dead = new Set<string>()

  outer: for (let round = 1; round <= rounds; round++) {
    let okInRound = 0
    for (const p of deps.participants) {
      if (dead.has(p.id)) continue
      if (deps.signal?.aborted) {
        aborted = true
        break outer
      }
      const prev = transcriptText(turns)
      const isFirst = turns.length === 0
      const instruction = isFirst
        ? `Kamu "${p.label}" — salah satu peserta diskusi grup (${names}). Topik: "${topic}". Buka diskusi dengan pendapat/pendekatan kamu sendiri. Ringkas (maks ±150 kata), langsung isi, tanpa basa-basi.`
        : `Kamu "${p.label}" — salah satu peserta diskusi grup (${names}). Topik: "${topic}".\n\nTranskrip diskusi sejauh ini:\n${prev}\n\nSekarang giliran kamu (putaran ${round} dari ${rounds}). Tanggapi pembicaraan terakhir — tambah ide baru, koreksi atau sepakati kalau perlu, jangan mengulang yang sudah disepakati. Ringkas (maks ±150 kata).`
      const messages: ChatMessage[] = []
      if (system) messages.push({ role: 'system', content: system })
      messages.push(images.length > 0 ? { role: 'user', content: instruction, images } : { role: 'user', content: instruction })

      let turn: GroupChatTurn
      try {
        const res = await deps.ask(p.id, messages, deps.signal)
        turn = { round, accountId: p.id, label: p.label, text: String(res.text ?? '').trim(), ms: Math.max(0, Math.floor(res.ms ?? 0)), ok: true }
      } catch (err) {
        turn = { round, accountId: p.id, label: p.label, text: '', ms: 0, ok: false, error: err instanceof Error ? err.message : String(err) }
        dead.add(p.id)
      }
      turns.push(turn)
      deps.onTurn?.(turn)
      if (turn.ok) okInRound++
    }
    // semua peserta yang tersisa gagal di putaran ini → berhenti, nggak usah lanjut putaran berikutnya
    if (okInRound === 0) break
  }

  if (summarize && !aborted && !deps.signal?.aborted && turns.some((t) => t.ok)) {
    const mod = deps.participants.find((p) => turns.some((t) => t.ok && t.accountId === p.id)) ?? deps.participants[0]
    const messages: ChatMessage[] = []
    if (system) messages.push({ role: 'system', content: system })
    const summaryPrompt = `Kamu "${mod.label}". Diskusi grup tentang "${topic}" sudah selesai. Berikut transkripnya:\n\n${transcriptText(turns)}\n\nTulis rangkuman akhir buat pembaca: poin yang disepakati, perbedaan penting, dan jawaban/rekomendasi akhir yang jelas. Ringkas (maks ±250 kata).`
    messages.push(images.length > 0 ? { role: 'user', content: summaryPrompt, images } : { role: 'user', content: summaryPrompt })
    try {
      const res = await deps.ask(mod.id, messages, deps.signal)
      final = { accountId: mod.id, label: mod.label, text: String(res.text ?? '').trim(), ms: Math.max(0, Math.floor(res.ms ?? 0)) }
      deps.onFinal?.(final)
    } catch (err) {
      summaryError = err instanceof Error ? err.message : String(err)
    }
  }
  if (deps.signal?.aborted) aborted = true

  return { topic, rounds, participants: deps.participants, turns, final, summaryError, ms: Date.now() - started, aborted }
}
