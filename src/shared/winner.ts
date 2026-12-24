/** Tebak akun pemenang dari jawaban Juri ("Pemenang: Jawaban N (label)" / "Winner: ..."). */
export function detectWinner(judgeText: string | null | undefined, labels: string[]): string | null {
  if (!judgeText || labels.length === 0) return null
  const lines = judgeText.split(/\r?\n/)
  const pickFrom = (texts: string[]): string | null => {
    for (const line of texts) {
      const lower = line.toLowerCase()
      for (const label of labels) {
        if (label && lower.includes(label.toLowerCase())) return label
      }
      const m = lower.match(/jawaban\s*(?:ke[- ]?)?(\d+)/)
      if (m) {
        const idx = Number(m[1]) - 1
        if (idx >= 0 && idx < labels.length) return labels[idx]
      }
    }
    return null
  }
  const winLines = lines.filter((l) => /pemenang|winner/i.test(l))
  const found = pickFrom(winLines) ?? pickFrom([lines.find((l) => /pemenang|winner/i.test(l)) ?? ''])
  if (found) return found
  // fallback: sebelum kata "pemenang/winner" di teks (biasanya nama muncul setelahnya)
  const idx = judgeText.search(/pemenang|winner/i)
  if (idx >= 0) {
    const seg = judgeText.slice(idx, idx + 240)
    for (const label of labels) if (seg.toLowerCase().includes(label.toLowerCase())) return label
  }
  return null
}
