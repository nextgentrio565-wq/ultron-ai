import React from 'react';

interface UltronEmblemProps {
  size?: 'sm' | 'lg';
  glowColor?: string;
}

export const UltronEmblem: React.FC<UltronEmblemProps> = ({ size = 'lg', glowColor }) => {
  const accent = glowColor || 'var(--core-glow, #F43F5E)';

  if (size === 'sm') {
    return (
      <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
        <div
          className="absolute inset-0.5 rounded-full blur-md opacity-40 pointer-events-none"
          style={{ backgroundColor: accent }}
          aria-hidden="true"
        />
        <svg viewBox="0 0 36 36" className="w-7 h-7 relative z-10" fill="none" aria-hidden="true">
          <circle cx="18" cy="18" r="15" stroke="var(--border-strong)" strokeWidth="1.2" />
          <path
            d="M18 4.5 A13.5 13.5 0 0 1 31.5 18"
            stroke={accent}
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M18 31.5 A13.5 13.5 0 0 1 4.5 18"
            stroke="var(--accent-secondary)"
            strokeOpacity="0.8"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <polygon
            points="18,10.5 25.5,18 18,25.5 10.5,18"
            stroke={accent}
            strokeWidth="1.3"
            fill="var(--bg-surface-solid)"
          />
          <circle cx="18" cy="18" r="2.6" fill={accent} />
        </svg>
      </div>
    );
  }

  return (
    <div className="relative w-24 h-24 flex items-center justify-center mx-auto select-none">
      {/* Layered soft breathing glow */}
      <div
        className="absolute inset-0 rounded-full blur-2xl animate-ultron-breathe pointer-events-none"
        style={{ backgroundColor: accent, opacity: 0.28 }}
        aria-hidden="true"
      />
      <div
        className="absolute inset-3 rounded-full blur-xl animate-ultron-breathe pointer-events-none"
        style={{ backgroundColor: 'var(--accent-secondary)', opacity: 0.2 }}
        aria-hidden="true"
      />

      <svg viewBox="0 0 120 120" className="w-24 h-24 relative z-10" fill="none" aria-hidden="true">
        {/* Outer rotating orbital ring */}
        <g className="origin-center animate-ultron-orbit">
          <circle cx="60" cy="60" r="52" stroke="var(--border-strong)" strokeWidth="1" />
          <path
            d="M60 8 A52 52 0 0 1 112 60"
            stroke={accent}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M60 112 A52 52 0 0 1 8 60"
            stroke="var(--accent-secondary)"
            strokeOpacity="0.7"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="112" cy="60" r="2.8" fill={accent} />
          <circle cx="8" cy="60" r="2.2" fill="var(--accent-secondary)" />
        </g>

        {/* Inner counter-rotating precision ring */}
        <g className="origin-center animate-ultron-orbit-reverse">
          <circle
            cx="60"
            cy="60"
            r="38"
            stroke="var(--border-strong)"
            strokeWidth="1.1"
            strokeDasharray="4 6"
          />
          <path
            d="M33.1 33.1 A38 38 0 0 1 86.9 33.1"
            stroke={accent}
            strokeOpacity="0.85"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </g>

        {/* Neural 4-point geometric core */}
        <polygon
          points="60,29 86,60 60,91 34,60"
          fill="var(--bg-surface-solid)"
          stroke={accent}
          strokeWidth="1.6"
        />
        <path
          d="M60 39 L65.5 54.5 L81 60 L65.5 65.5 L60 81 L54.5 65.5 L39 60 L54.5 54.5 Z"
          fill={accent}
          fillOpacity="0.22"
          stroke="var(--accent-secondary)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="60" cy="60" r="4.2" fill={accent} />
        <circle cx="60" cy="60" r="1.8" fill="#FFFFFF" />
      </svg>
    </div>
  );
};
