import type { Classification } from '@chess/shared';

/** Symbol and colors per move classification (same scheme everywhere). */
/** Icon colour and a text symbol (for titles and screen readers) per classification. */
export const CLASS_STYLE: Record<Classification, { symbol: string; color: string }> = {
  book: { symbol: '≡', color: '#a88764' },
  brilliant: { symbol: '!!', color: '#1baaa6' },
  great: { symbol: '!', color: '#5b8baf' },
  best: { symbol: '★', color: '#96bc4b' },
  excellent: { symbol: '👍', color: '#96bc4b' },
  good: { symbol: '✓', color: '#97af8b' },
  inaccuracy: { symbol: '?!', color: '#f0c03f' },
  mistake: { symbol: '?', color: '#e58f2a' },
  miss: { symbol: '✗', color: '#ee6b55' },
  blunder: { symbol: '??', color: '#ca3431' },
};

export const ERROR_CLASSES: Classification[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];
/** Shown as dots on the evaluation graph. */
export const GRAPH_CLASSES: Classification[] = ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'];
