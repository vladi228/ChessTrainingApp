import {
  type Advice,
  formatScore,
  type ImportStatus,
  type MoveStats,
  type Phase,
  type Side,
  type Stats,
  STATS_PERIODS,
  type StatsPeriod,
  type TimeClass,
  type WDL,
  wdlScore,
  workOn,
} from '@chess/shared';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Alert } from '../../components/ui';
import { api, errorCode } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fetchIfStale } from '../../lib/freshGames';
import { ReviewQueue } from '../games/ReviewQueue';
import { type ChartSeries, LineChart } from './LineChart';

const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];
/** Fixed per time class (validated for color vision deficiency on the card surface). */
const CLASS_COLOR: Record<TimeClass, string> = { bullet: '#338ced', blitz: '#e76624', rapid: '#00a888', daily: '#d28e05' };
const ACCURACY_COLOR = '#338ced';
const RESULT_COLOR: Record<keyof WDL, string> = { win: '#0aac23', draw: '#737373', loss: '#dc3c3d' };

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)}%`);
const fixed = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '–' : v.toFixed(digits));
const per100 = (count: number, moves: number) => (moves ? ((count / moves) * 100).toFixed(1) : '–');
const isPeriod = (v: string | null): v is StatsPeriod => (STATS_PERIODS as readonly string[]).includes(v ?? '');
const isClass = (v: string | null): v is TimeClass => (TIME_CLASSES as readonly string[]).includes(v ?? '');

export function StatsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const period: StatsPeriod = isPeriod(params.get('period')) ? (params.get('period') as StatsPeriod) : '1y';
  const timeClass = isClass(params.get('timeClass')) ? (params.get('timeClass') as TimeClass) : null;
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ period, ...(timeClass ? { timeClass } : {}) });
    api<Stats>(`/stats?${q}`).then(
      (s) => live && (setStats(s), setError(null)),
      (err) => live && setError(t(`errors.${errorCode(err)}`)),
    );
    return () => {
      live = false;
    };
  }, [period, timeClass, reload, t]);

  // New Chess.com games since the last fetch a while ago: fetch them (the figures follow on the next load).
  const hasUsername = useAuth((st) => !!st.user?.chesscomUsername);
  useEffect(() => {
    if (!hasUsername) return;
    void api<ImportStatus>('/games/import')
      .then((s) => fetchIfStale(s, true))
      .catch(() => {});
  }, [hasUsername]);

  // Reviews finished in this browser: the figures follow, at most every half minute.
  const [lastReload, setLastReload] = useState(0);
  const onReviewed = () => {
    if (Date.now() - lastReload < 30_000) return;
    setLastReload(Date.now());
    setReload((n) => n + 1);
  };

  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const pill = (active: boolean) =>
    `rounded px-2.5 py-1 text-sm ${active ? 'bg-neutral-600 font-semibold text-white' : 'text-neutral-400 hover:bg-neutral-700 hover:text-white'}`;

  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-4">
      <h1 className="text-xl font-bold">{t('stats.title')}</h1>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg bg-neutral-800 p-1">
          <button type="button" className={pill(!timeClass)} onClick={() => set('timeClass', null)}>
            {t('stats.filters.all')}
          </button>
          {TIME_CLASSES.map((c) => (
            <button key={c} type="button" className={pill(timeClass === c)} onClick={() => set('timeClass', c)}>
              {t(`games.values.timeClass.${c}`)}
            </button>
          ))}
        </div>
        <div className="flex gap-1 rounded-lg bg-neutral-800 p-1">
          {STATS_PERIODS.map((p) => (
            <button key={p} type="button" className={pill(period === p)} onClick={() => set('period', p)}>
              {t(`stats.filters.period.${p}`)}
            </button>
          ))}
        </div>
      </div>

      <ReviewQueue onReviewed={onReviewed} />
      {error && <Alert kind="error">{error}</Alert>}
      {!stats ? (
        !error && <p className="text-sm text-neutral-400">{t('training.loading')}</p>
      ) : stats.games === 0 ? (
        <p className="text-sm text-neutral-400">{t('stats.noGames')}</p>
      ) : (
        <StatsBody stats={stats} period={period} />
      )}
    </div>
  );
}

function Section({ title, hint, children, className = '' }: { title: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 rounded-lg bg-neutral-800 p-4 ${className}`}>
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-neutral-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function StatsBody({ stats, period }: { stats: Stats; period: StatsPeriod }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const all: WDL = {
    win: stats.results.white.win + stats.results.black.win,
    draw: stats.results.white.draw + stats.results.black.draw,
    loss: stats.results.white.loss + stats.results.black.loss,
  };
  const advice = useMemo(() => workOn(stats), [stats]);
  const reviewed = stats.reviewed > 0;

  const monthFormat = (ms: number) => new Date(ms).toLocaleDateString(lang, { month: 'short', year: 'numeric' });
  const dayFormat = (ms: number) => new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: period === '3m' ? undefined : 'numeric' });

  const accuracySeries = useMemo<ChartSeries[]>(
    () => [
      {
        id: 'accuracy',
        label: t('stats.tiles.accuracy'),
        color: ACCURACY_COLOR,
        points: stats.accuracyHistory.map((b) => ({ x: Date.parse(b.start), y: b.accuracy, note: t('stats.charts.games', { count: b.games }) })),
      },
    ],
    [stats, t],
  );
  const ratingSeries = useMemo<ChartSeries[]>(
    () =>
      TIME_CLASSES.flatMap((c) => {
        const h = stats.ratingHistory.find((r) => r.timeClass === c);
        return h ? [{ id: c, label: t(`games.values.timeClass.${c}`), color: CLASS_COLOR[c], points: h.points.map((p) => ({ x: Date.parse(p.date), y: p.rating })) }] : [];
      }),
    [stats, t],
  );

  return (
    <>
      <p className="text-xs text-neutral-500">
        {t('stats.note', { reviewed: stats.reviewed.toLocaleString(lang), games: stats.games.toLocaleString(lang) })}
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label={t('stats.tiles.games')} value={stats.games.toLocaleString(lang)}>
          <ResultBar r={all} />
        </Tile>
        <Tile label={t('stats.tiles.score')} value={pct(wdlScore(all))}>
          <span className="text-xs text-neutral-500">
            {t('games.values.color.white')} {pct(wdlScore(stats.results.white))} · {t('games.values.color.black')} {pct(wdlScore(stats.results.black))}
          </span>
        </Tile>
        <Tile label={t('stats.tiles.accuracy')} value={stats.accuracy === null ? '–' : `${stats.accuracy.toFixed(1)}%`} />
        <Tile label={t('stats.tiles.blunders')} value={fixed(stats.perGame?.blunders, 2)} />
        <Tile label={t('stats.tiles.mistakes')} value={fixed(stats.perGame?.mistakes, 2)}>
          <span className="text-xs text-neutral-500">
            {t('stats.tiles.inaccuracies')}: {fixed(stats.perGame?.inaccuracies, 2)}
          </span>
        </Tile>
      </div>

      <Section title={t('stats.workOn.title')}>
        {advice.length ? (
          <ul className="grid gap-2 md:grid-cols-3">
            {advice.map((a) => (
              <AdviceCard key={a.kind} advice={a} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-400">{t(reviewed ? 'stats.workOn.none' : 'stats.noReviews')}</p>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t('stats.charts.accuracy')} hint={t(`stats.charts.accuracyHint_${stats.bucket}`)}>
          {stats.accuracyHistory.length ? (
            <LineChart series={accuracySeries} xFormat={stats.bucket === 'week' ? dayFormat : monthFormat} yFormat={(v) => `${Math.round(v)}%`} yDomain={[0, 100]} />
          ) : (
            <p className="text-sm text-neutral-500">{t('stats.noReviews')}</p>
          )}
        </Section>
        <Section title={t('stats.charts.rating')}>
          {ratingSeries.length ? <LineChart series={ratingSeries} xFormat={dayFormat} /> : <p className="text-sm text-neutral-500">–</p>}
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t('stats.timeClasses.title')}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="pb-1 font-normal">{t('stats.timeClasses.class')}</th>
                <th className="pb-1 text-right font-normal">{t('stats.tiles.games')}</th>
                <th className="w-1/4 pb-1 pl-3 font-normal">{t('stats.tiles.score')}</th>
                <th className="pb-1 text-right font-normal">{t('stats.tiles.accuracy')}</th>
                <th className="pb-1 text-right font-normal">{t('stats.timeClasses.blunders')}</th>
              </tr>
            </thead>
            <tbody>
              {stats.byTimeClass.map((c) => (
                <tr key={c.timeClass} className="border-t border-neutral-700/60">
                  <td className="py-1.5">
                    <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: CLASS_COLOR[c.timeClass] }} />
                    {t(`games.values.timeClass.${c.timeClass}`)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{c.games.toLocaleString(lang)}</td>
                  <td className="py-1.5 pl-3">
                    <div className="flex items-center gap-2">
                      <span className="w-9 tabular-nums">{pct(wdlScore(c.results))}</span>
                      <ResultBar r={c.results} compact />
                    </div>
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{c.accuracy === null ? '–' : `${c.accuracy.toFixed(1)}%`}</td>
                  <td className="py-1.5 text-right tabular-nums">{fixed(c.blundersPerGame, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section title={t('stats.phases.title')} hint={t('stats.phases.hint')}>
          <PhaseTable rows={stats.phases.map((p) => ({ label: t(`stats.phase.${p.phase}`), m: p }))} />
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title={t('stats.pressure.title')} hint={t('stats.pressure.hint')}>
          {stats.pressure ? (
            <PhaseTable
              compact
              rows={[
                { label: t('stats.pressure.normal'), m: stats.pressure.normal },
                { label: t('stats.pressure.pressure'), m: stats.pressure.pressure },
              ]}
            />
          ) : (
            <p className="text-sm text-neutral-500">{t('stats.pressure.none')}</p>
          )}
        </Section>

        <Section title={t('stats.endings.title')}>
          <Endings stats={stats} />
        </Section>

        <Section title={t('stats.advantage.title')} hint={t('stats.advantage.hint')}>
          {stats.advantage.games ? (
            <>
              <p className="text-sm">{t('stats.advantage.summary', { games: stats.advantage.games, won: stats.advantage.won })}</p>
              {stats.advantage.missed.length > 0 && (
                <ul className="flex flex-col gap-1 text-sm">
                  {stats.advantage.missed.map((g) => (
                    <li key={g.id}>
                      <Link to={`/games/${g.id}`} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-neutral-700">
                        <span className={`grid h-5 w-5 place-items-center rounded text-[10px] font-bold ${g.result === 'loss' ? 'bg-red-800' : 'bg-neutral-600'}`}>
                          {t(`stats.advantage.letter_${g.result}`)}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {t('online.vs')} {g.opponent}
                          {g.opponentRating && <span className="text-neutral-500"> ({g.opponentRating})</span>}
                        </span>
                        <span className="shrink-0 text-xs text-neutral-500">
                          {g.best >= 10000 ? t('stats.advantage.mate') : formatScore({ type: 'cp', value: g.best })} ·{' '}
                          {new Date(g.playedAt).toLocaleDateString(lang, { day: 'numeric', month: 'short' })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-neutral-500">{t(reviewed ? 'stats.advantage.none' : 'stats.noReviews')}</p>
          )}
        </Section>
      </div>

      <Openings stats={stats} />
    </>
  );
}

function Tile({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-neutral-800 p-3">
      <span className="text-xs text-neutral-400">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      {children}
    </div>
  );
}

/** Wins, draws and losses as one bar, with the numbers spelled out. */
function ResultBar({ r, compact = false }: { r: WDL; compact?: boolean }) {
  const { t } = useTranslation();
  const n = r.win + r.draw + r.loss;
  if (!n) return null;
  const title = t('stats.wdl', { win: r.win, draw: r.draw, loss: r.loss });
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1" title={title}>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded">
        {(['win', 'draw', 'loss'] as const).map((k) =>
          r[k] ? <div key={k} style={{ width: `${(r[k] / n) * 100}%`, background: RESULT_COLOR[k] }} className="min-w-0.5 first:rounded-l last:rounded-r" /> : null,
        )}
      </div>
      {!compact && <span className="text-xs text-neutral-500">{title}</span>}
    </div>
  );
}

/** Accuracy and errors per 100 moves for a few groups of moves (phases, clock). */
function PhaseTable({ rows, compact = false }: { rows: { label: string; m: MoveStats }[]; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-neutral-500">
        <tr>
          <th className="pb-1 font-normal" />
          <th className="pb-1 text-right font-normal">{t('stats.tiles.accuracy')}</th>
          <th className="pb-1 text-right font-normal" title={t('stats.phases.per100')}>
            {t('stats.phases.blunders')}
          </th>
          <th className="pb-1 text-right font-normal" title={t('stats.phases.per100')}>
            {t('stats.phases.mistakes')}
          </th>
          <th className="pb-1 text-right font-normal">{t('stats.phases.moves')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, m }) => (
          <tr key={label} className="border-t border-neutral-700/60">
            <td className="py-1.5">{label}</td>
            <td className="py-1.5 text-right">
              <div className="flex items-center justify-end gap-2">
                {m.accuracy !== null && !compact && (
                  <div className="hidden h-1.5 w-16 overflow-hidden rounded bg-neutral-700 sm:block">
                    <div className="h-full rounded" style={{ width: `${m.accuracy}%`, background: ACCURACY_COLOR }} />
                  </div>
                )}
                <span className="w-12 tabular-nums">{m.accuracy === null ? '–' : `${m.accuracy.toFixed(1)}%`}</span>
              </div>
            </td>
            <td className="py-1.5 pl-2 text-right tabular-nums">{per100(m.blunders, m.moves)}</td>
            <td className="py-1.5 pl-2 text-right tabular-nums">{per100(m.mistakes, m.moves)}</td>
            <td className="py-1.5 pl-2 text-right tabular-nums text-neutral-500">{m.moves.toLocaleString(i18n.resolvedLanguage)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={5} className="pt-1 text-xs text-neutral-500">
            {t('stats.phases.per100Note')}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function Endings({ stats }: { stats: Stats }) {
  const { t } = useTranslation();
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      {(['win', 'draw', 'loss'] as const).map((result) => {
        const rows = stats.endings.filter((e) => e.result === result);
        const n = rows.reduce((s, e) => s + e.count, 0);
        if (!n) return null;
        return (
          <div key={result} className="min-w-0">
            <h3 className="mb-1 text-xs font-semibold text-neutral-400">{t(`stats.endings.${result}`)}</h3>
            <ul className="flex flex-col gap-0.5">
              {rows.slice(0, 4).map((e) => (
                <li key={e.reason} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{t(`stats.endings.reasons.${e.reason}`, { defaultValue: e.reason })}</span>
                  <span className="w-10 text-right tabular-nums text-neutral-400">{pct(e.count / n)}</span>
                  <span className="w-14 text-right tabular-nums text-neutral-500">{e.count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Openings({ stats }: { stats: Stats }) {
  const { t, i18n } = useTranslation();
  const [side, setSide] = useState<Side>('white');
  const [sort, setSort] = useState<'played' | 'worst'>('played');
  const rows = useMemo(() => {
    const list = stats.openings.filter((o) => o.color === side);
    if (sort === 'worst') return list.filter((o) => o.games >= 5).sort((a, b) => wdlScore(a.results)! - wdlScore(b.results)! || b.games - a.games);
    return list;
  }, [stats, side, sort]);
  const pill = (active: boolean) => `rounded px-2 py-0.5 text-xs ${active ? 'bg-neutral-600 font-semibold' : 'text-neutral-400 hover:text-white'}`;

  return (
    <Section title={t('stats.openings.title')} hint={t('stats.openings.hint')}>
      <div className="flex flex-wrap gap-3">
        <div className="flex gap-1">
          {(['white', 'black'] as const).map((s) => (
            <button key={s} type="button" className={pill(side === s)} onClick={() => setSide(s)}>
              {t(`games.values.color.${s}`)}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {(['played', 'worst'] as const).map((s) => (
            <button key={s} type="button" className={pill(sort === s)} onClick={() => setSort(s)}>
              {t(`stats.openings.sort.${s}`)}
            </button>
          ))}
        </div>
      </div>
      {rows.length ? (
        <div className="max-h-[28rem] overflow-y-auto pr-2">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-neutral-800 text-left text-xs text-neutral-500">
              <tr>
                <th className="pb-1 font-normal">{t('stats.openings.opening')}</th>
                <th className="pb-1 text-right font-normal">{t('stats.tiles.games')}</th>
                <th className="w-1/4 pb-1 pl-3 font-normal">{t('stats.tiles.score')}</th>
                <th className="pb-1 text-right font-normal">{t('stats.tiles.accuracy')}</th>
                <th className="pb-1" />
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.name} className="border-t border-neutral-700/60">
                  <td className="max-w-0 truncate py-1.5 pr-2">{o.name}</td>
                  <td className="py-1.5 text-right tabular-nums">{o.games.toLocaleString(i18n.resolvedLanguage)}</td>
                  <td className="py-1.5 pl-3">
                    <div className="flex items-center gap-2" title={t('stats.wdl', { ...o.results })}>
                      <span className="w-9 tabular-nums">{pct(wdlScore(o.results))}</span>
                      <ResultBar r={o.results} compact />
                    </div>
                  </td>
                  <td className="py-1.5 text-right tabular-nums" title={o.reviewed ? t('stats.openings.reviewed', { count: o.reviewed }) : undefined}>
                    {o.accuracy === null ? '–' : `${o.accuracy.toFixed(1)}%`}
                  </td>
                  <td className="py-1.5 pl-2 text-right">
                    <Link to={`/training/openings?deck=${encodeURIComponent(o.name)}`} className="text-xs text-emerald-400 hover:underline">
                      {t('stats.openings.open')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-neutral-500">{t('stats.openings.none')}</p>
      )}
    </Section>
  );
}

const ADVICE_LINK: Partial<Record<Advice['kind'] | `phase_${Phase}`, string>> = {
  phase_opening: '/training/openings',
  phase_middlegame: '/training/puzzles',
  phase_endgame: '/training/mistakes',
  missedWins: '/training/mistakes',
  blunders: '/training/puzzles',
};

function AdviceCard({ advice: a }: { advice: Advice }) {
  const { t } = useTranslation();
  let text: string;
  let link: { to: string; label: string } | null = null;
  switch (a.kind) {
    case 'phase':
      text = t('stats.workOn.phase', {
        phase: t(`stats.phase.${a.phase}`).toLowerCase(),
        accuracy: a.accuracy.toFixed(1),
        bestAccuracy: a.bestAccuracy.toFixed(1),
        bestIn: t(`stats.phaseIn.${a.best}`),
      });
      link = { to: ADVICE_LINK[`phase_${a.phase}`]!, label: t(`stats.workOn.go.phase_${a.phase}`) };
      break;
    case 'pressure':
      text = t('stats.workOn.pressure', { times: a.times.toFixed(1), pressure: (a.pressureRate * 100).toFixed(1), normal: (a.normalRate * 100).toFixed(1) });
      break;
    case 'timeouts':
      text = t('stats.workOn.timeouts', { share: Math.round(a.share * 100), count: a.count });
      break;
    case 'opening':
      text = t('stats.workOn.opening', { context: a.color, name: a.name, score: Math.round(a.score * 100), games: a.games });
      link = { to: `/training/openings?deck=${encodeURIComponent(a.name)}`, label: t('stats.workOn.go.opening') };
      break;
    case 'missedWins':
      text = t('stats.workOn.missedWins', { count: a.count, games: a.games });
      link = { to: ADVICE_LINK.missedWins!, label: t('stats.workOn.go.mistakes') };
      break;
    case 'blunders':
      text = t('stats.workOn.blunders', { perGame: a.perGame.toFixed(1) });
      link = { to: ADVICE_LINK.blunders!, label: t('stats.workOn.go.puzzles') };
      break;
  }
  return (
    <li className="flex flex-col gap-2 rounded-md bg-neutral-900/60 p-3 text-sm">
      <span className="text-xs font-semibold uppercase tracking-wide text-amber-300">⚑ {t(`stats.workOn.kind.${a.kind}`)}</span>
      <p className="flex-1 text-neutral-200">{text}</p>
      {link && (
        <Link to={link.to} className="text-emerald-400 hover:underline">
          {link.label} →
        </Link>
      )}
    </li>
  );
}
