import type { GameResult, Side } from '@chess/shared';

/** Chess.com time controls: "180+2" → "3+2", "60" → "1+0", "1/86400" (daily) → "1d". */
export function formatTimeControl(tc: string): string {
  if (tc.includes('/')) {
    const seconds = Number(tc.split('/')[1]);
    return `${Math.round(seconds / 86400)}d`;
  }
  const [base = '0', inc = '0'] = tc.split('+');
  const minutes = Number(base) / 60;
  return `${Number.isInteger(minutes) ? minutes : minutes.toFixed(1)}+${inc}`;
}

export const resultBadge: Record<GameResult, { letter: string; className: string }> = {
  win: { letter: 'W', className: 'bg-emerald-700 text-white' },
  loss: { letter: 'L', className: 'bg-red-800 text-white' },
  draw: { letter: 'D', className: 'bg-neutral-600 text-white' },
};

export const formatAccuracy = (n: number) => n.toFixed(1);

export const opposite = (side: Side): Side => (side === 'white' ? 'black' : 'white');
