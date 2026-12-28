import type { Classification, Side } from '@chess/shared';
import { CLASS_STYLE } from '../../lib/classification';

/**
 * The move's classification on the board: a round badge on the top-right corner of the square the
 * piece moved to (kept inside the board on the edges). Sized in container units of the board.
 */
export function MoveBadge({ square, classification, orientation }: { square: string; classification: Classification; orientation: Side }) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  const radius = 2.7; // % of the board
  const x = Math.min((col + 1) * 12.5, 100 - radius);
  const y = Math.max(row * 12.5, radius);
  const style = CLASS_STYLE[classification];
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      <div
        key={`${square}-${classification}`}
        className="move-badge absolute flex items-center justify-center rounded-full font-bold text-white shadow-md ring-2 ring-white/80"
        style={{
          left: `${x}%`,
          top: `${y}%`,
          width: `${radius * 2}%`,
          height: `${radius * 2}%`,
          backgroundColor: style.badge,
          fontSize: classification === 'brilliant' || classification === 'blunder' || classification === 'inaccuracy' ? '2.4cqw' : '2.9cqw',
        }}
      >
        {style.symbol}
      </div>
    </div>
  );
}
