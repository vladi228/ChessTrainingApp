import { useTranslation } from 'react-i18next';
import { useGame } from './gameStore';

/** Players and result of a game loaded from Chess.com, Lichess or "My games". */
export function GameMetaBar({ bare = false }: { bare?: boolean }) {
  const { t } = useTranslation();
  const meta = useGame((s) => s.meta);
  if (!meta) return null;
  const player = (p: { name: string; rating: number | null }) => (
    <span className="flex min-w-0 items-baseline gap-1">
      <span className="truncate" title={p.name}>
        {p.name}
      </span>
      <span className="shrink-0 text-neutral-500">({p.rating ?? '?'})</span>
    </span>
  );
  return (
    <div className={`flex items-center gap-2 text-sm ${bare ? 'border-b border-neutral-700 px-3 py-1.5' : 'rounded-lg bg-neutral-800 px-3 py-2'}`}>
      <span className="h-3 w-3 shrink-0 rounded-sm border border-neutral-500 bg-neutral-100" />
      {player(meta.white)}
      <span className="shrink-0 font-mono text-xs text-neutral-300">{meta.result === '1/2-1/2' ? '½-½' : meta.result}</span>
      <span className="h-3 w-3 shrink-0 rounded-sm border border-neutral-500 bg-neutral-950" />
      {player(meta.black)}
      {meta.url && (
        <a href={meta.url} target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-xs text-emerald-400 hover:underline" title={t('online.original')}>
          ↗
        </a>
      )}
    </div>
  );
}
