// i18n ringan tanpa dependency: kamus lokal per-komponen (ID sebagai bahasa sumber, EN sebagai terjemahan).
export type Lang = 'id' | 'en'
export type TranslationMap = Record<string, string>

// Catatan: pakai makeT({...}) di tiap komponen; ID = frase sumber, EN = terjemahan.

let current: Lang = 'id'

export function setLang(l: Lang): void {
  current = l === 'en' ? 'en' : 'id'
}

export function getLang(): Lang {
  return current
}

/** Terjemahin `phrase` (ID) pakai `map` kalau bahasa aktif EN; dukung placeholder {nama}. */
export function t(map: TranslationMap | undefined, phrase: string, vars?: Record<string, string | number>): string {
  let out = phrase
  if (current === 'en' && map && typeof map[phrase] === 'string') out = map[phrase]
  if (vars) {
    out = out.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] === undefined ? `{${k}}` : String(vars[k])))
  }
  return out
}

/** Bikin helper `L(phrase, vars?)` buat satu komponen dengan kamus EN-nya sendiri. */
export function makeT(map: TranslationMap = {}): (phrase: string, vars?: Record<string, string | number>) => string {
  return (phrase, vars) => t(map, phrase, vars)
}
