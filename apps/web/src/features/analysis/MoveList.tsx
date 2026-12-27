import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useGame } from './gameStore';

export function MoveList() {
  const { t } = useTranslation();
  const { plies, cursor, startFen, goTo } = useGame();
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const [, turn, , , , fullmove] = startFen.split(' ');
  const blackStarts = turn === 'b';
  const firstNumber = Number(fullmove || 1);

  // Group plies into rows: [number, white ply index | null, black ply index | null]
  const rows: { number: number; white: number | null; black: number | null }[] = [];
  plies.forEach((_, i) => {
    const offset = i + (blackStarts ? 1 : 0);
    const number = firstNumber + Math.floor(offset / 2);
    const isWhite = offset % 2 === 0;
    let row = rows[rows.length - 1];
    if (!row || row.number !== number) {
      row = { number, white: null, black: null };
      rows.push(row);
    }
    if (isWhite) row.white = i;
    else row.black = i;
  });

  const cell = (i: number) => {
    const active = cursor === i + 1;
    return (
      <button
        ref={active ? activeRef : undefined}
        type="button"
        onClick={() => goTo(i + 1)}
        className={`rounded px-2 py-0.5 text-left ${active ? 'bg-emerald-700 text-white' : 'hover:bg-neutral-700'}`}
      >
        {plies[i]!.san}
      </button>
    );
  };

  return (
    <section className="rounded-lg bg-neutral-800">
      <h2 className="border-b border-neutral-700 px-3 py-2 text-sm font-semibold">{t('moves.title')}</h2>
      {plies.length === 0 ? (
        <p className="px-3 py-3 text-sm text-neutral-400">{t('moves.empty')}</p>
      ) : (
        <ol className="max-h-72 overflow-y-auto p-1 font-mono text-sm">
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
