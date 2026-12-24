import museAvatar from '../assets/muse-avatar.webp'

/** Avatar karakter Muse (maskot resmi muse.ai) + ring warna per akun. */
export function MuseAvatar({ hue, className }: { hue: number; className?: string }) {
  return (
    <img
      src={museAvatar}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`muse-ava ${className ?? ''}`}
      style={{ boxShadow: `0 0 0 1.5px hsl(${hue} 58% 42%)` }}
    />
  )
}
