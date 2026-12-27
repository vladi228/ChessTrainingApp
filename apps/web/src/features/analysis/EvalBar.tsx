import { formatScore, type Score, winPercent } from '@chess/shared';

interface Props {
  score: Score | null;
  /** Set when the game ended in checkmate. */
  winner?: 'white' | 'black';
  orientation: 'white' | 'black';
}

/** Vertical bar; the white part grows with White's winning chances. */
export function EvalBar({ score, winner, orientation }: Props) {
  const white = winner ? (winner === 'white' ? 100 : 0) : score ? winPercent(score) : 50;
  const whiteOnBottom = orientation === 'white';
  const label = winner ? (winner === 'white' ? '1-0' : '0-1') : score ? formatScore(score).replace('+', '') : '';
  const whiteAhead = white >= 50;

  return (
    <div
      className={`relative w-6 shrink-0 self-stretch overflow-hidden rounded-sm bg-neutral-700 ${whiteOnBottom ? '' : 'rotate-180'}`}
      title={score ? formatScore(score) : undefined}
    >
      <div className="absolute inset-x-0 bottom-0 bg-neutral-100 transition-[height] duration-500 ease-out" style={{ height: `${white}%` }} />
      <div className="absolute inset-x-0 top-1/2 h-px bg-red-500/60" />
      {label && (
        <span
          className={`absolute inset-x-0 text-center text-[10px] font-semibold ${whiteOnBottom ? '' : 'rotate-180'} ${
            whiteAhead === whiteOnBottom ? 'bottom-1' : 'top-1'
          } ${whiteAhead ? 'text-neutral-800' : 'text-neutral-100'}`}
        >
          {label}
        </span>
      )}
    </div>
  );
}
