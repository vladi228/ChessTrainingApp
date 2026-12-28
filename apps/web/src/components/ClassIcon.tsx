import type { Classification } from '@chess/shared';
import { useId } from 'react';
import { CLASS_STYLE } from '../lib/classification';

/** White symbol of each classification, drawn in a 100×100 box. */
function Glyph({ c, fill }: { c: Classification; fill: string }) {
  const text = (value: string, size: number, spacing = 0) => (
    <text
      x="50"
      y="54"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={size}
      fontWeight={900}
      letterSpacing={spacing}
      fontFamily="'Arial Black', 'Helvetica Neue', Arial, sans-serif"
      fill={fill}
    >
      {value}
    </text>
  );
  const stroke = { fill: 'none', stroke: fill, strokeWidth: 13, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (c) {
    case 'brilliant':
      return text('!!', 56, -1);
    case 'great':
      return text('!', 64);
    case 'inaccuracy':
      return text('?!', 52, -2);
    case 'mistake':
      return text('?', 64);
    case 'blunder':
      return text('??', 50, -3);
    case 'best':
      return <polygon points="50.0,22.0 57.6,42.5 79.5,43.4 62.4,57.0 68.2,78.1 50.0,66.0 31.8,78.1 37.6,57.0 20.5,43.4 42.4,42.5" fill={fill} strokeLinejoin="round" stroke={fill} strokeWidth={4} />;
    case 'excellent':
      return (
        <g fill={fill}>
          <rect x="22" y="45" width="13" height="31" rx="3" />
          <path d="M39 45 L50 25 C53 19 62 21 61 29 L59 40 L74 40 C80 40 83 46 81 51 L75 70 C74 74 71 76 67 76 L39 76 Z" />
        </g>
      );
    case 'good':
      return <path d="M28 52 L44 67 L73 36" {...stroke} />;
    case 'miss':
      return <path d="M33 34 L67 68 M67 34 L33 68" {...stroke} />;
    case 'book':
      return (
        <g>
          <path d="M50 35 C42 29 30 29 21 32 L21 72 C30 69 42 69 50 74 C58 69 70 69 79 72 L79 32 C70 29 58 29 50 35 Z" fill={fill} />
          <path d="M50 36 L50 72" stroke={CLASS_STYLE.book.color} strokeWidth={3} />
        </g>
      );
  }
}

/**
 * Round classification icon: coloured disc with a soft highlight and a white symbol.
 * Size it with the className (e.g. h-4 w-4) or by its parent (h-full w-full).
 */
export function ClassIcon({ c, className = 'h-4 w-4', title }: { c: Classification; className?: string; title?: string }) {
  const id = useId();
  const { color, symbol } = CLASS_STYLE[c];
  return (
    <svg viewBox="0 0 100 100" className={`inline-block shrink-0 ${className}`} role="img" aria-label={title ?? symbol}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill={color} />
      <circle cx="50" cy="50" r="48" fill={`url(#${id}-shade)`} />
      <circle cx="50" cy="50" r="46.5" fill="none" stroke="#000" strokeOpacity="0.18" strokeWidth="3" />
      <g transform="translate(0 3)" opacity="0.28">
        <Glyph c={c} fill="#000" />
      </g>
      <Glyph c={c} fill="#fff" />
    </svg>
  );
}
