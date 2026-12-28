import { formatScore } from '@chess/shared';
import { useTranslation } from 'react-i18next';
import { useEngineState } from '../../engine/engineStore';
import { moveNumberLabel, pvToSan } from '../../lib/chess';
import { moveShare, useExplorerState } from '../../lib/explorer';
import { useSettings } from '../../lib/settings';

interface Props {
  fen: string;
  gameOverText: string | null;
  onPlay: (uci: string) => void;
}

function formatNps(nps: number): string {
  if (nps >= 1e6) return `${(nps / 1e6).toFixed(1)}M`;
  if (nps >= 1e3) return `${Math.round(nps / 1e3)}k`;
  return String(nps);
}

export function EngineLines({ fen, gameOverText, onPlay }: Props) {
  const { t } = useTranslation();
  const engine = useEngineState();
  const explorer = useExplorerState();
  const { analysisOn, update, multiPv } = useSettings();
  const lines = engine.fen === fen ? engine.lines : [];

  let status: string;
  if (!analysisOn) status = t('engine.off');
  else if (gameOverText) status = gameOverText;
  else if (engine.status === 'error') status = t('engine.error', { message: engine.error });
  else if (engine.status === 'loading')
    status = engine.progress < 1 ? t('engine.loading', { percent: Math.round(engine.progress * 100) }) : t('engine.starting');
  else
    status = [
      t('engine.depth', { depth: engine.depth }),
      engine.nps ? t('engine.nps', { value: formatNps(engine.nps) }) : null,
      engine.thinking ? t('engine.thinking') : t('engine.done'),
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <section className="rounded-lg bg-neutral-800">
      <header className="flex items-center gap-3 border-b border-neutral-700 px-3 py-2">
        <label className="flex cursor-pointer items-center gap-2" title={t('engine.toggle')}>
          <input
            type="checkbox"
            className="peer sr-only"
            checked={analysisOn}
            onChange={(e) => update({ analysisOn: e.target.checked })}
          />
          <span className="relative h-5 w-9 rounded-full bg-neutral-600 transition-colors after:absolute after:top-0.5 after:left-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-emerald-600 peer-checked:after:translate-x-4" />
        </label>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{engine.name}</div>
          <div className="truncate text-xs text-neutral-400">{status}</div>
        </div>
      </header>

      {engine.status === 'loading' && engine.progress < 1 && (
        <div className="h-1 bg-neutral-700">
          <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${engine.progress * 100}%` }} />
        </div>
      )}

      {engine.fellBack && <p className="px-3 py-2 text-xs text-amber-400">{t('engine.fallback')}</p>}

      {analysisOn && !gameOverText && (
        <ul className="divide-y divide-neutral-700/60 text-sm">
          {Array.from({ length: multiPv }, (_, i) => {
            const line = lines[i];
            if (!line) return <li key={i} className="h-8 px-3 py-1.5 text-neutral-600">…</li>;
            const sans = pvToSan(fen, line.pv);
            const share = explorer.fen === fen && line.pv[0] ? moveShare(explorer.result, line.pv[0]) : null;
            const positive = line.score.value >= 0;
            return (
              <li key={i} className="flex h-8 items-center gap-2 overflow-hidden px-3 py-1.5">
                <span
                  className={`w-14 shrink-0 rounded px-1 text-center font-mono text-xs font-bold ${
                    positive ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-950 text-neutral-100'
                  }`}
                >
                  {formatScore(line.score)}
                </span>
                {share !== null && (
                  <span className="w-9 shrink-0 text-right text-[11px] text-neutral-500" title={t('explorer.played')}>
                    {share < 1 && share > 0 ? '<1' : Math.round(share)}%
                  </span>
                )}
                <span className="truncate text-neutral-300">
                  {sans.map((san, j) => {
                    const num = moveNumberLabel(fen, j);
                    return (
                      <span key={j}>
                        {num && <span className="text-neutral-500">{num} </span>}
                        {j === 0 ? (
                          <button
                            type="button"
                            className="font-semibold text-neutral-100 hover:text-emerald-400"
                            onClick={() => onPlay(line.pv[0]!)}
                          >
                            {san}
                          </button>
                        ) : (
                          san
                        )}{' '}
                      </span>
                    );
                  })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
