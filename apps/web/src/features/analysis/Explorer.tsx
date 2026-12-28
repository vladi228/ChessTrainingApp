import { EXPLORER_RATINGS, type ExplorerResult, formatScore, type Score } from '@chess/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEngineState } from '../../engine/engineStore';
import { ExplorerError, fetchExplorer, totalGames, useExplorerState } from '../../lib/explorer';
import { useSettings } from '../../lib/settings';

const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'];
const RATINGS = EXPLORER_RATINGS.filter((r) => r >= 1000);

/** Moves shown before "show all". */
const TOP_MOVES = 8;
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

function ResultBar({ white, draws, black }: { white: number; draws: number; black: number }) {
  const total = white + draws + black || 1;
  const part = (n: number) => (n / total) * 100;
  const label = (n: number) => (part(n) >= 12 ? `${Math.round(part(n))}%` : '');
  return (
    <div className="flex h-4 w-full overflow-hidden rounded text-[10px] leading-4 font-semibold">
      <div className="bg-neutral-100 text-center text-neutral-900" style={{ width: `${part(white)}%` }}>{label(white)}</div>
      <div className="bg-neutral-500 text-center text-white" style={{ width: `${part(draws)}%` }}>{label(draws)}</div>
      <div className="bg-neutral-950 text-center text-neutral-100" style={{ width: `${part(black)}%` }}>{label(black)}</div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`rounded px-1.5 py-0.5 ${on ? 'bg-emerald-800 text-white' : 'bg-neutral-700 text-neutral-400 hover:text-white'}`}>
      {children}
    </button>
  );
}

/** Most played moves in this position (Lichess opening explorer), next to the engine's view. */
export function Explorer({ fen, onPlay }: { fen: string; onPlay: (uci: string) => void }) {
  const { t } = useTranslation();
  const s = useSettings();
  const engine = useEngineState();
  const [result, setResult] = useState<ExplorerResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const filters = { speeds: s.explorerSpeeds, ratings: s.explorerRatings };
  const filterKey = `${s.explorerDb}|${filters.speeds.join()}|${filters.ratings.join()}`;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    // Small delay: stepping quickly through moves shouldn't send a request per position.
    const timer = setTimeout(() => {
      fetchExplorer(s.explorerDb, fen, filters, controller.signal)
        .then((r) => {
          setResult(r);
          useExplorerState.setState({ fen, result: r });
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setResult(null);
          useExplorerState.setState({ fen, result: null });
          setError(t(`explorer.errors.${err instanceof ExplorerError ? err.code : 'unavailable'}`));
        })
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, filterKey, t]);

  // Engine evaluation of the explorer's moves, when they are among the engine lines.
  const engineScores = new Map<string, Score>();
  if (engine.fen === fen) for (const l of engine.lines) if (l.pv[0]) engineScores.set(l.pv[0], l.score);
  const bestEngineMove = engine.fen === fen ? engine.lines[0]?.pv[0] : undefined;

  const total = result ? totalGames(result) : 0;
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  return (
    <details className="rounded-lg bg-neutral-800" open>
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold select-none">{t('explorer.title')}</summary>
      <div className="grid gap-2 border-t border-neutral-700 px-3 py-3 text-sm">
        <div className="flex items-center gap-2">
          <div className="flex flex-1 overflow-hidden rounded border border-neutral-700 text-xs">
            {(['masters', 'lichess'] as const).map((db) => (
              <button
                key={db}
                type="button"
                onClick={() => s.update({ explorerDb: db })}
                className={`flex-1 px-2 py-1.5 ${s.explorerDb === db ? 'bg-neutral-700 font-semibold' : 'hover:bg-neutral-700/50'}`}
              >
                {t(`explorer.db.${db}`)}
              </button>
            ))}
          </div>
          {s.explorerDb === 'lichess' && (
            <button type="button" className="text-xs text-neutral-400 hover:text-white" onClick={() => setShowFilters((v) => !v)}>
              {t('explorer.filters')}
            </button>
          )}
        </div>

        {s.explorerDb === 'lichess' && showFilters && (
          <div className="grid gap-1.5 text-xs">
            <div className="flex flex-wrap gap-1">
              {SPEEDS.map((sp) => (
                <Chip key={sp} on={s.explorerSpeeds.includes(sp)} onClick={() => s.update({ explorerSpeeds: toggle(s.explorerSpeeds, sp) })}>
                  {t(`games.values.timeClass.${sp}`)}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {RATINGS.map((r) => (
                <Chip key={r} on={s.explorerRatings.includes(r)} onClick={() => s.update({ explorerRatings: toggle(s.explorerRatings, r).sort((a, b) => a - b) })}>
                  {r}
                </Chip>
              ))}
            </div>
          </div>
        )}

        {error ? (
          <p className="text-xs text-neutral-400">{error}</p>
        ) : result && result.moves.length === 0 ? (
          <p className="text-xs text-neutral-400">{t('explorer.noGames')}</p>
        ) : result ? (
          <table className={`w-full text-xs ${loading ? 'opacity-60' : ''}`}>
            <thead className="text-neutral-500">
              <tr>
                <th className="text-left font-normal">{t('explorer.move')}</th>
                <th className="text-right font-normal">{t('explorer.games')}</th>
                <th className="w-10 text-right font-normal">%</th>
                <th className="w-14 text-right font-normal">{t('explorer.engine')}</th>
                <th className="w-[38%] pl-2 font-normal" />
              </tr>
            </thead>
            <tbody>
              {result.moves.slice(0, showAll ? undefined : TOP_MOVES).map((m) => {
                const games = totalGames(m);
                const score = engineScores.get(m.uci);
                return (
                  <tr key={m.uci} className="cursor-pointer hover:bg-neutral-700/50" onClick={() => onPlay(m.uci)}>
                    <td className="py-1 font-mono font-semibold">
                      {m.san}
                      {m.uci === bestEngineMove && <span className="ml-1 text-emerald-400" title={t('explorer.engineBest')}>★</span>}
                    </td>
                    <td className="text-right text-neutral-400">{compact.format(games)}</td>
                    <td className="text-right">{total ? Math.round((games / total) * 100) : 0}%</td>
                    <td className="text-right font-mono text-neutral-300">{score ? formatScore(score) : ''}</td>
                    <td className="pl-2">
                      <ResultBar white={m.white} draws={m.draws} black={m.black} />
                    </td>
                  </tr>
                );
              })}
              {result.moves.length > TOP_MOVES && (
                <tr>
                  <td colSpan={5} className="py-0.5 text-center">
                    <button type="button" className="text-neutral-400 hover:text-white" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? t('explorer.showLess') : t('explorer.showAll', { count: result.moves.length })}
                    </button>
                  </td>
                </tr>
              )}
              <tr className="border-t border-neutral-700 text-neutral-400">
                <td className="py-1">Σ</td>
                <td className="text-right">{compact.format(total)}</td>
                <td />
                <td />
                <td className="pl-2">
                  <ResultBar white={result.white} draws={result.draws} black={result.black} />
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="text-xs text-neutral-500">{t('explorer.loading')}</p>
        )}
      </div>
    </details>
  );
}
