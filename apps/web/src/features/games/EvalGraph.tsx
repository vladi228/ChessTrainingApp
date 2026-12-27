import { type Classification, type Score, winPercent } from '@chess/shared';
import { CLASS_STYLE } from '../../lib/classification';

interface Props {
  /** One score per position (start + after each ply), White POV. */
  scores: Score[];
  classifications: Classification[];
  cursor: number;
  onSelect: (cursor: number) => void;
}

const W = 600;
const H = 120;

/** White's winning chances over the game; click to jump to a position. */
export function EvalGraph({ scores, classifications, cursor, onSelect }: Props) {
  const n = Math.max(1, scores.length - 1);
  const x = (i: number) => (i / n) * W;
  const y = (s: Score) => H - (winPercent(s) / 100) * H;
  const points = scores.map((s, i) => `${x(i).toFixed(1)},${y(s).toFixed(1)}`);
  const area = `M0,${H} L${points.join(' L')} L${W},${H} Z`;

  const select = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onSelect(Math.round(((e.clientX - rect.left) / rect.width) * n));
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-24 w-full cursor-pointer rounded bg-neutral-700" onClick={select}>
      <path d={area} fill="#e5e5e5" />
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="#737373" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line x1={x(cursor)} x2={x(cursor)} y1={0} y2={H} stroke="#10b981" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      {classifications.map((c, i) =>
        c === 'mistake' || c === 'blunder' || c === 'inaccuracy' ? (
          <circle key={i} cx={x(i + 1)} cy={y(scores[i + 1]!)} r={c === 'inaccuracy' ? 3 : 4.5} fill={CLASS_STYLE[c].fill} stroke="#171717" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ) : null,
      )}
    </svg>
  );
}
