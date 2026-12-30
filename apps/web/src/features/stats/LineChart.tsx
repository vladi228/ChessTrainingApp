import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface ChartPoint {
  /** ms since epoch */
  x: number;
  y: number;
  /** Extra line in the tooltip, e.g. "12 games". */
  note?: string;
}

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: ChartPoint[];
}

const PAD = { top: 12, right: 12, bottom: 24, left: 40 };
/** Room for the names at the line ends (several series). */
const END_LABELS = 64;
const SURFACE = '#262626';

/** Round tick values: about `count` steps of 1, 2 or 5 × 10^k. */
function ticks(min: number, max: number, count = 4): number[] {
  if (min === max) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** `n` values from `a` to `b`, evenly spaced. */
const evenly = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

/**
 * A line chart over time: thin lines, a legend and names at the line ends for several series,
 * a crosshair with the values on hover, and the same data as a table on request.
 */
export function LineChart({
  series,
  height = 220,
  yFormat = (v) => String(Math.round(v)),
  xFormat,
  yDomain,
}: {
  series: ChartSeries[];
  height?: number;
  yFormat?: (v: number) => string;
  xFormat: (ms: number) => string;
  /** Clamp the y axis to this range (e.g. accuracy 0–100). */
  yDomain?: [number, number];
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown = useMemo(() => series.filter((s) => s.points.length > 0), [series]);
  const multi = shown.length > 1;
  const right = PAD.right + (multi ? END_LABELS : 0);

  const scale = useMemo(() => {
    const xs = shown.flatMap((s) => s.points.map((p) => p.x));
    const ys = shown.flatMap((s) => s.points.map((p) => p.y));
    let x0 = Math.min(...xs);
    let x1 = Math.max(...xs);
    if (x0 === x1) {
      x0 -= 86_400_000;
      x1 += 86_400_000;
    }
    let y0 = Math.min(...ys);
    let y1 = Math.max(...ys);
    const pad = Math.max((y1 - y0) * 0.08, 1);
    y0 -= pad;
    y1 += pad;
    if (yDomain) {
      y0 = Math.max(yDomain[0], y0);
      y1 = Math.min(yDomain[1], y1);
    }
    const plotW = width - PAD.left - right;
    const plotH = height - PAD.top - PAD.bottom;
    return {
      x: (v: number) => PAD.left + ((v - x0) / (x1 - x0)) * plotW,
      y: (v: number) => PAD.top + (1 - (v - y0) / (y1 - y0)) * plotH,
      invertX: (px: number) => x0 + ((px - PAD.left) / plotW) * (x1 - x0),
      yTicks: ticks(y0, y1),
      xTicks: evenly(x0, x1, Math.max(2, Math.min(6, Math.floor(plotW / 110)))),
    };
  }, [shown, width, height, right, yDomain]);

  if (!shown.length) return null;

  // Names at the line ends, pushed apart so they don't overlap.
  const ends = multi
    ? shown
        .map((s) => ({ s, y: scale.y(s.points.at(-1)!.y) }))
        .sort((a, b) => a.y - b.y)
        .reduce<{ s: ChartSeries; y: number }[]>((out, e) => {
          const prev = out.at(-1);
          out.push({ s: e.s, y: prev && e.y - prev.y < 14 ? prev.y + 14 : e.y });
          return out;
        }, [])
    : [];

  // Hover: the point of each series nearest to the pointer's date.
  const hovered =
    hover === null
      ? null
      : shown.flatMap((s) => {
          const target = scale.invertX(hover);
          let best = s.points[0]!;
          for (const p of s.points) if (Math.abs(p.x - target) < Math.abs(best.x - target)) best = p;
          return Math.abs(scale.x(best.x) - hover) < 40 ? [{ s, p: best }] : [];
        });
  const crossX = hovered?.length ? scale.x(hovered[0]!.p.x) : null;
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    setHover(e.clientX - rect.left);
  };

  const dots = shown.every((s) => s.points.length <= 40);
  const dates = [...new Set(shown.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);

  return (
    <div className="grid min-w-0 gap-2">
      {multi && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-300">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="relative w-full min-w-0">
        {/* 100% wide, so the box (not the drawing) sets the width that is measured. */}
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" role="img" aria-label={shown.map((s) => s.label).join(', ')}>
          {scale.yTicks.map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - right} y1={scale.y(v)} y2={scale.y(v)} stroke="#3a3a3a" strokeWidth={1} />
              <text x={PAD.left - 6} y={scale.y(v)} dy="0.32em" textAnchor="end" className="fill-neutral-500 text-[11px]">
                {yFormat(v)}
              </text>
            </g>
          ))}
          {scale.xTicks.map((v, i) => (
            <text
              key={v}
              x={scale.x(v)}
              y={height - 6}
              textAnchor={i === 0 ? 'start' : i === scale.xTicks.length - 1 ? 'end' : 'middle'}
              className="fill-neutral-500 text-[11px]"
            >
              {xFormat(v)}
            </text>
          ))}
          {shown.map((s) => (
            <g key={s.id}>
              <path
                d={s.points.map((p, i) => `${i ? 'L' : 'M'}${scale.x(p.x).toFixed(1)},${scale.y(p.y).toFixed(1)}`).join('')}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {dots &&
                s.points.map((p) => <circle key={p.x} cx={scale.x(p.x)} cy={scale.y(p.y)} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />)}
            </g>
          ))}
          {ends.map(({ s, y }) => (
            <text key={s.id} x={width - right + 8} y={y} dy="0.32em" className="fill-neutral-300 text-[11px]">
              {s.label}
            </text>
          ))}
          {crossX !== null && (
            <g pointerEvents="none">
              <line x1={crossX} x2={crossX} y1={PAD.top} y2={height - PAD.bottom} stroke="#737373" strokeWidth={1} />
              {hovered!.map(({ s, p }) => (
                <circle key={s.id} cx={scale.x(p.x)} cy={scale.y(p.y)} r={5} fill={s.color} stroke={SURFACE} strokeWidth={2} />
              ))}
            </g>
          )}
          <rect
            x={PAD.left}
            y={0}
            width={Math.max(0, width - PAD.left - right)}
            height={height}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
        {crossX !== null && hovered && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-32 rounded-md bg-neutral-950/95 px-2.5 py-1.5 text-xs shadow-lg ring-1 ring-neutral-700"
            style={crossX > width / 2 ? { right: width - crossX + 10 } : { left: crossX + 10 }}
          >
            <div className="mb-1 text-neutral-400">{xFormat(hovered[0]!.p.x)}</div>
            {hovered.map(({ s, p }) => (
              <div key={s.id} className="flex items-center gap-1.5 text-neutral-100">
                {multi && <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />}
                {multi && <span className="text-neutral-400">{s.label}</span>}
                <span className="font-semibold">{yFormat(p.y)}</span>
                {p.note && <span className="text-neutral-500">· {p.note}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="text-xs text-neutral-400">
        <summary className="cursor-pointer select-none hover:text-neutral-200">{t('stats.charts.table')}</summary>
        <div className="mt-1 max-h-56 overflow-auto">
          <table className="w-full text-left">
            <thead className="text-neutral-500">
              <tr>
                <th className="py-0.5 pr-3 font-normal">{t('stats.charts.date')}</th>
                {shown.map((s) => (
                  <th key={s.id} className="py-0.5 pr-3 font-normal">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.map((x) => (
                <tr key={x} className="border-t border-neutral-700/50">
                  <td className="py-0.5 pr-3">{xFormat(x)}</td>
                  {shown.map((s) => {
                    const p = s.points.find((q) => q.x === x);
                    return (
                      <td key={s.id} className="py-0.5 pr-3 text-neutral-200">
                        {p ? yFormat(p.y) : ''}
                        {p?.note && <span className="text-neutral-500"> · {p.note}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
