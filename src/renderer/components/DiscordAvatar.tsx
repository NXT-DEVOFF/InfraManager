import { useState } from 'react';
import { initials } from '../lib/format';

export function DiscordAvatar({
  url,
  name,
  size = 32,
  className = '',
}: {
  url?: string;
  name: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        className={`dg-avatar ${className}`.trim()}
        style={{ width: size, height: size }}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className={`dg-avatar dg-avatar-fallback ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.34)) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
