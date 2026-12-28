import type { Classification } from '@chess/shared';

/** Symbol and colors per move classification (same scheme everywhere). */
export const CLASS_STYLE: Record<Classification, { symbol: string; text: string; fill: string; badge: string }> = {
  book: { symbol: '≡', text: 'text-amber-600', fill: '#b7791f', badge: '#a16207' },
  brilliant: { symbol: '!!', text: 'text-cyan-300', fill: '#22d3ee', badge: '#0891b2' },
  great: { symbol: '!', text: 'text-sky-400', fill: '#38bdf8', badge: '#2563eb' },
  best: { symbol: '★', text: 'text-emerald-400', fill: '#34d399', badge: '#16a34a' },
  excellent: { symbol: '✦', text: 'text-emerald-300', fill: '#6ee7b7', badge: '#059669' },
  good: { symbol: '✓', text: 'text-teal-300', fill: '#5eead4', badge: '#0d9488' },
  inaccuracy: { symbol: '?!', text: 'text-yellow-400', fill: '#facc15', badge: '#ca8a04' },
  mistake: { symbol: '?', text: 'text-orange-400', fill: '#fb923c', badge: '#ea580c' },
  miss: { symbol: '✗', text: 'text-rose-400', fill: '#fb7185', badge: '#e11d48' },
  blunder: { symbol: '??', text: 'text-red-500', fill: '#ef4444', badge: '#dc2626' },
};

export const ERROR_CLASSES: Classification[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];
/** Shown as dots on the evaluation graph. */
export const GRAPH_CLASSES: Classification[] = ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'];
