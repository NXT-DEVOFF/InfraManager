export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" role="img" aria-label="InfraManager" className="brand-mark">
      <defs>
        <linearGradient id="bm-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1B1517" />
          <stop offset="1" stopColor="#0B0B0D" />
        </linearGradient>
        <linearGradient id="bm-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F6B1B3" />
          <stop offset="1" stopColor="#E5484D" />
        </linearGradient>
        <linearGradient id="bm-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#D87C80" />
          <stop offset="1" stopColor="#9C3338" />
        </linearGradient>
        <linearGradient id="bm-c" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9A9AA4" />
          <stop offset="1" stopColor="#4A4A52" />
        </linearGradient>
        <linearGradient id="bm-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.24" />
          <stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0.04" />
          <stop offset="1" stopColor="#E5484D" stopOpacity="0.35" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="240" height="240" rx="60" fill="url(#bm-bg)" />
      <rect x="9.5" y="9.5" width="237" height="237" rx="58.5" fill="none" stroke="url(#bm-rim)" strokeWidth="3" />
      <path d="M128 142 L184 173.5 L128 205 L72 173.5 Z" fill="url(#bm-c)" opacity="0.96" />
      <path d="M128 146 L178 173.5 L128 201 L78 173.5 Z" fill="none" stroke="#0B0B0D" strokeWidth="8" strokeLinejoin="round" />
      <path d="M128 86 L184 117.5 L128 149 L72 117.5 Z" fill="url(#bm-b)" opacity="0.97" />
      <path d="M128 90 L178 117.5 L128 145 L78 117.5 Z" fill="none" stroke="#0B0B0D" strokeWidth="8" strokeLinejoin="round" />
      <path d="M128 30 L184 61.5 L128 93 L72 61.5 Z" fill="url(#bm-a)" />
      <path d="M128 34 L178 61.5 L128 89 L78 61.5 Z" fill="none" stroke="#0B0B0D" strokeWidth="8" strokeLinejoin="round" />
      <circle cx="190" cy="56" r="17" fill="#63B391" stroke="#0B0B0D" strokeWidth="7" />
      <circle cx="190" cy="56" r="6.5" fill="#F2F7F4" />
    </svg>
  );
}
