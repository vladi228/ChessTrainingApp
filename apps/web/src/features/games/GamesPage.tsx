import type { GamesPage as GamesPageData, ImportStatus } from '@chess/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, Card } from '../../components/ui';
import { api, errorCode } from '../../lib/api';
import { fetchIfStale } from '../../lib/freshGames';
import { useAuth } from '../../lib/auth';
import { formatAccuracy, formatTimeControl, opposite, resultBadge } from '../../lib/format';
import { ReviewQueue } from './ReviewQueue';

const FILTERS = {
  timeClass: ['bullet', 'blitz', 'rapid', 'daily'],
  color: ['white', 'black'],
  result: ['win', 'loss', 'draw'],
  analyzed: ['yes', 'no'],
} as const;
type FilterKey = keyof typeof FILTERS;

function ImportCard({ onImported }: { onImported: () => void }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasUsername = !!user?.chesscomUsername;
  const load = useCallback(async () => {
    try {
      // New games since the last fetch a while ago: fetch them now (the server does too, now and then).
      setStatus(await fetchIfStale(await api<ImportStatus>('/games/import'), hasUsername));
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    }
  }, [t, hasUsername]);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll while an import runs, then refresh the list.
  const running = status?.state === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const s = await api<ImportStatus>('/games/import').catch(() => null);
      if (!s) return;
      setStatus(s);
      if (s.state !== 'running') onImported();
    }, 1000);
    return () => clearInterval(timer);
  }, [running, onImported]);

  const start = async () => {
    setError(null);
    try {
      setStatus(await api<ImportStatus>('/games/import', { method: 'POST' }));
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    }
  };

  if (!user?.chesscomUsername) {
    return (
      <Card>
        <p className="text-sm text-neutral-300">
          {t('games.needUsername')}{' '}
          <Link to="/settings" className="text-emerald-400 hover:underline">
            {t('app.nav.settings')}
          </Link>
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1 text-sm">
          <div>
            Chess.com: <span className="font-semibold">{user.chesscomUsername}</span>
            {status && <span className="text-neutral-400"> · {t('games.total', { count: status.totalGames })}</span>}
          </div>
          <div className="text-xs text-neutral-500">
            {status?.lastImportAt
              ? t('games.lastImport', { date: new Date(status.lastImportAt).toLocaleString(i18n.resolvedLanguage) })
              : t('games.neverImported')}
            {status?.autoImportMinutes && <span> · {t('games.autoImport', { count: status.autoImportMinutes })}</span>}
          </div>
        </div>
        <Button onClick={start} disabled={running}>
          {running ? t('games.importing') : status?.lastImportAt ? t('games.importNew') : t('games.importAll')}
        </Button>
      </div>
      {running && status && (
        <div className="mt-3 grid gap-1 text-xs text-neutral-400">
          <div className="h-1.5 overflow-hidden rounded bg-neutral-700">
            <div
              className="h-full bg-emerald-500 transition-[width]"
              style={{ width: `${status.monthsTotal ? (status.monthsDone / status.monthsTotal) * 100 : 5}%` }}
            />
          </div>
          {t('games.progress', { done: status.monthsDone, total: status.monthsTotal, count: status.imported })}
        </div>
      )}
      {status?.state === 'done' && (
        <p className="mt-2 text-xs text-emerald-400">
          {t('games.importDone', { count: status.imported })} <span className="text-neutral-500">{t('games.delayHint')}</span>
        </p>
      )}
      {status?.state === 'error' && status.error && (
        <div className="mt-3">
          <Alert kind="error">{t(`games.errors.${status.error}`)}</Alert>
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Alert kind="error">{error}</Alert>
        </div>
      )}
    </Card>
  );
}

export function GamesPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<GamesPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const page = Number(params.get('page') ?? 1);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    // Filters can change while a request is in flight: only the latest response counts.
    const request = ++requestRef.current;
    try {
      const result = await api<GamesPageData>(`/games?${params.toString()}`);
      if (request === requestRef.current) setData(result);
    } catch (err) {
      if (request === requestRef.current) setError(t(`errors.${errorCode(err)}`));
    }
  }, [params, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const setFilter = (key: FilterKey | 'page', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.resolvedLanguage, { day: 'numeric', month: 'short', year: 'numeric' });
  const from = data ? (data.page - 1) * data.pageSize + 1 : 0;
  const to = data ? Math.min(data.total, data.page * data.pageSize) : 0;

  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-4">
      <h1 className="text-xl font-bold">{t('games.title')}</h1>
      <ImportCard onImported={load} />
      <ReviewQueue onReviewed={load} />

      <div className="flex flex-wrap gap-2 text-sm">
        {(Object.keys(FILTERS) as FilterKey[]).map((key) => (
          <select
            key={key}
            value={params.get(key) ?? ''}
            onChange={(e) => setFilter(key, e.target.value)}
            className="rounded bg-neutral-800 px-2 py-1.5"
          >
            <option value="">{t(`games.filters.${key}`)}</option>
            {FILTERS[key].map((v) => (
              <option key={v} value={v}>
                {t(`games.values.${key}.${v}`)}
              </option>
            ))}
          </select>
        ))}
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <section className="overflow-hidden rounded-lg bg-neutral-800">
        {data && data.games.length === 0 ? (
          <p className="p-4 text-sm text-neutral-400">{t('games.empty')}</p>
        ) : (
          <ul className="divide-y divide-neutral-700/70">
            {data?.games.map((g) => {
              const opp = g[opposite(g.myColor)];
              const badge = resultBadge[g.result];
              const myAccuracy = g.accuracy?.[g.myColor];
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/games/${g.id}`)}
                    className="grid w-full grid-cols-[2rem_6.5rem_1fr_auto] items-center gap-3 px-3 py-2 text-left text-sm hover:bg-neutral-700/50 sm:grid-cols-[2rem_6.5rem_5rem_1fr_minmax(0,16rem)_4.5rem]"
                  >
                    <span className={`grid h-7 w-7 place-items-center rounded text-xs font-bold ${badge.className}`} title={t(`games.values.result.${g.result}`)}>
                      {badge.letter}
                    </span>
                    <span className="text-xs text-neutral-400">{date(g.playedAt)}</span>
                    <span className="hidden text-xs text-neutral-400 sm:block">
                      {t(`games.values.timeClass.${g.timeClass}`)} {formatTimeControl(g.timeControl)}
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`h-3 w-3 shrink-0 rounded-sm border border-neutral-500 ${g.myColor === 'white' ? 'bg-neutral-100' : 'bg-neutral-950'}`}
                        title={t(`games.values.color.${g.myColor}`)}
                      />
                      <span className="truncate">
                        {opp.name} <span className="text-neutral-500">({opp.rating ?? '?'})</span>
                      </span>
                    </span>
                    <span className="hidden truncate text-xs text-neutral-400 sm:block" title={g.opening ?? undefined}>
                      {g.eco && <span className="mr-1 font-mono text-neutral-500">{g.eco}</span>}
                      {g.opening ?? '—'}
                    </span>
                    <span className="text-right text-xs">
                      {myAccuracy != null ? (
                        <span className="font-semibold text-emerald-300">{formatAccuracy(myAccuracy)}%</span>
                      ) : (
                        <span className="text-neutral-600">{t('games.notAnalyzed')}</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {data && data.total > 0 && (
        <div className="flex items-center justify-between text-sm text-neutral-400">
          <span>{t('games.range', { from, to, total: data.total })}</span>
          <span className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setFilter('page', String(page - 1))}>
              ←
            </Button>
            <Button variant="secondary" disabled={to >= data.total} onClick={() => setFilter('page', String(page + 1))}>
              →
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
