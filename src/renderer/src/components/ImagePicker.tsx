import { useRef, useState } from 'react'
import { makeT } from '../i18n'
import { fileToDataUrl } from '../lib'
import { Icon } from './icons'

const L = makeT({
  'Maksimal {n} gambar': 'At most {n} images',
  '{name} bukan gambar': '{name} is not an image',
  '{name} kegedean (maks 7,5MB)': '{name} is too large (max 7.5MB)',
  'Gagal baca gambar': 'Failed to read image',
  'Tambah gambar ({n}/{max})': 'Add image ({n}/{max})',
  'Hapus gambar {n}': 'Remove image {n}',
  'Lampiran {n}': 'Attachment {n}'
})

export interface ImagePickerProps {
  value: string[]
  onChange(next: string[]): void
  max?: number
  disabled?: boolean
  onError(msg: string): void
}

/** Pemilih lampiran gambar kecil (data URL) buat Panel & Ruang Grup. */
export function ImagePicker({ value, onChange, max = 4, disabled, onError }: ImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const add = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return
    const room = max - value.length
    if (room <= 0) {
      onError(L('Maksimal {n} gambar', { n: max }))
      return
    }
    setBusy(true)
    try {
      const next = [...value]
      for (const f of Array.from(files).slice(0, room)) {
        if (!f.type.startsWith('image/')) {
          onError(L('{name} bukan gambar', { name: f.name }))
          continue
        }
        if (f.size > 7.5 * 1024 * 1024) {
          onError(L('{name} kegedean (maks 7,5MB)', { name: f.name }))
          continue
        }
        next.push(await fileToDataUrl(f))
      }
      onChange(next.slice(0, max))
    } catch (err) {
      onError(err instanceof Error ? err.message : L('Gagal baca gambar'))
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="imgpick">
      <div className="imgpick-list">
        {value.map((src, i) => (
          <div className="imgpick-item" key={i}>
            <img src={src} alt={L('Lampiran {n}', { n: i + 1 })} />
            <button
              type="button"
              className="imgpick-x"
              aria-label={L('Hapus gambar {n}', { n: i + 1 })}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              disabled={disabled}
            >
              <Icon name="x" size={11} />
            </button>
          </div>
        ))}
        {value.length < max && (
          <button
            type="button"
            className="imgpick-add"
            onClick={() => inputRef.current?.click()}
            disabled={disabled || busy}
            title={L('Tambah gambar ({n}/{max})', { n: value.length, max })}
          >
            <Icon name="plus" size={14} />
            <span>{busy ? '…' : `${value.length}/${max}`}</span>
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => void add(e.target.files)} />
    </div>
  )
}
