import type { Classification, Side } from '@chess/shared';
import { ClassIcon } from '../../components/ClassIcon';

/**
 * The move's classification on the board: a round icon on the top-right corner of the square the
 * piece moved to (kept inside the board on the edges).
 */
export function MoveBadge({ square, classification, orientation }: { square: string; classification: Classification; orientation: Side }) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  const radius = 2.9; // % of the board
  const x = Math.min((col + 1) * 12.5, 100 - radius);
  const y = Math.max(row * 12.5, radius);
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      <div
        key={`${square}-${classification}`}
        className="move-badge absolute drop-shadow-md"
        style={{ left: `${x}%`, top: `${y}%`, width: `${radius * 2}%`, height: `${radius * 2}%` }}
      >
        <ClassIcon c={classification} className="h-full w-full" />
      </div>
    </div>
  );
}
