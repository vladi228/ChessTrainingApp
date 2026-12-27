import type { Classification } from '@chess/shared';

/** Symbol and colors per move classification (same scheme everywhere). */
export const CLASS_STYLE: Record<Classification, { symbol: string; text: string; fill: string }> = {
  book: { symbol: '≡', text: 'text-amber-600', fill: '#b7791f' },
  best: { symbol: '★', text: 'text-emerald-400', fill: '#34d399' },
  excellent: { symbol: '!', text: 'text-emerald-300', fill: '#6ee7b7' },
  good: { symbol: '✓', text: 'text-teal-300', fill: '#5eead4' },
  inaccuracy: { symbol: '?!', text: 'text-yellow-400', fill: '#facc15' },
  mistake: { symbol: '?', text: 'text-orange-400', fill: '#fb923c' },
  blunder: { symbol: '??', text: 'text-red-500', fill: '#ef4444' },
};

export const ERROR_CLASSES: Classification[] = ['inaccuracy', 'mistake', 'blunder'];
