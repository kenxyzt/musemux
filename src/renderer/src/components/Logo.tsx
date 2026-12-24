/** Logomark MuseMux — konsep "M Tiga Panel" (Muse): dua panel amber + chevron krem + hub dot. */
export function LogoMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} aria-hidden="true" focusable="false">
      <rect x="16" y="16" width="480" height="480" rx="112" fill="#141416" />
      <rect x="17" y="17" width="478" height="478" rx="111" fill="none" stroke="#2b2b30" strokeWidth="2" />
      <rect x="112" y="140" width="64" height="232" rx="16" fill="#f5a524" />
      <rect x="336" y="140" width="64" height="232" rx="16" fill="#f5a524" />
      <polygon points="184,140 256,268 328,140 274,140 256,198 238,140" fill="#f6e7ce" />
      <circle cx="256" cy="330" r="26" fill="#f5a524" />
    </svg>
  )
}
