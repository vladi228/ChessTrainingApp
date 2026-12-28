import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  sans: string[];
  /** Number of plies played on the board (0 = start position). */
  cursor: number;
  startFen: string;
  onSelect: (cursor: number) => void;
  /** Optional marker after a move's SAN (ply index from 0). */
  annotate?: (ply: number) => ReactNode;
  /** Extra classes for the scroll area (height). */
  className?: string;
}

export function MoveList({ sans, cursor, startFen, onSelect, annotate, className = 'max-h-64 lg:max-h-none lg:flex-1' }: Props) {
  const { t } = useTranslation();
  const activeRef = useRef<HTMLButtonElement>(null);

  // Keep the current move visible by scrolling only the list itself (scrollIntoView would also
  // scroll the page, which makes the board jump).
  useEffect(() => {
    const el = activeRef.current;
    const box = el?.closest<HTMLElement>('[data-scroll]');
    if (!el || !box) return;
    const top = el.offsetTop; // relative to the list (it is the offsetParent)
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + el.offsetHeight - box.clientHeight;
  }, [cursor]);

  const [, turn, , , , fullmove] = startFen.split(' ');
  const blackStarts = turn === 'b';
  const firstNumber = Number(fullmove || 1);

  // Group plies into rows: move number, white ply index, black ply index.
  const rows: { number: number; white: number | null; black: number | null }[] = [];
  sans.forEach((_, i) => {
    const offset = i + (blackStarts ? 1 : 0);
    const number = firstNumber + Math.floor(offset / 2);
    let row = rows[rows.length - 1];
    if (!row || row.number !== number) {
      row = { number, white: null, black: null };
      rows.push(row);
    }
    if (offset % 2 === 0) row.white = i;
    else row.black = i;
  });

  const cell = (i: number) => {
    const active = cursor === i + 1;
    return (
      <button
        ref={active ? activeRef : undefined}
        type="button"
        onClick={() => onSelect(i + 1)}
        className={`flex items-center gap-1 rounded px-2 py-0.5 text-left ${active ? 'bg-emerald-700 text-white' : 'hover:bg-neutral-700'}`}
      >
        {sans[i]}
        {annotate?.(i)}
      </button>
    );
  };

  return (
    <section className="flex min-h-0 flex-col rounded-lg bg-neutral-800">
      <h2 className="border-b border-neutral-700 px-3 py-2 text-sm font-semibold">{t('moves.title')}</h2>
      {sans.length === 0 ? (
        <p className="px-3 py-3 text-sm text-neutral-400">{t('moves.empty')}</p>
      ) : (
        <ol data-scroll className={`relative overflow-y-auto p-1 font-mono text-sm ${className}`}>
          {rows.map((r) => (
            <li key={r.number} className="grid grid-cols-[3rem_1fr_1fr] items-center">
              <span className="pr-2 text-right text-neutral-500">{r.number}.</span>
              {r.white === null ? <span className="px-2 text-neutral-600">…</span> : cell(r.white)}
              {r.black === null ? <span /> : cell(r.black)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
