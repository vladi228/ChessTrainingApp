import type { GameDetail, ReviewStatus } from '@chess/shared';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card } from '../../components/ui';
import { analyzeGame, DEFAULT_REVIEW_DEPTH, REVIEW_DEPTHS } from '../../engine/engineStore';
import { api, errorCode } from '../../lib/api';
import { useOpeningBook } from '../../lib/openings';
import { useSettings } from '../../lib/settings';

/** Stops after this many games in a row that couldn't be reviewed (something is wrong). */
const MAX_FAILURES = 3;

const fetchStatus = () => api<ReviewStatus>('/games/review-status');

/**
 * "Review all": reviews the user's rated games one after another, newest first, in this browser
 * (its engines plus the server's), while the server's background review works on others.
 */
export function ReviewQueue({ onReviewed }: { onReviewed?: () => void }) {
  const { t, i18n } = useTranslation();
  const book = useOpeningBook();
  const savedDepth = useSettings((s) => s.reviewDepth);
  const depth = (REVIEW_DEPTHS as readonly number[]).includes(savedDepth) ? savedDepth : DEFAULT_REVIEW_DEPTH;
  const [status, setStatus] = useState<ReviewStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<{ game: GameDetail; done: number; total: number } | null>(null);
  const [reviewedHere, setReviewedHere] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onReviewedRef = useRef(onReviewed);
  useEffect(() => {
    onReviewedRef.current = onReviewed;
  }, [onReviewed]);

  const refresh = useCallback(() => fetchStatus().then(setStatus, () => {}), []);

  // The server's background review moves on by itself: look again now and then.
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  // Leaving the page stops the queue (the game in progress goes back to the queue).
  useEffect(() => () => abortRef.current?.abort(), []);

  const start = async () => {
    if (!book) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError(null);
    let failures = 0;
    try {
      while (!controller.signal.aborted) {
        const { game } = await api<{ game: GameDetail | null }>('/games/review-next', { method: 'POST' });
        if (!game) break;
        try {
          const chess = new Chess();
          chess.loadPgn(game.pgn);
          const history = chess.history({ verbose: true });
          const fens = [history[0]?.before ?? chess.fen(), ...history.map((m) => m.after)];
          setCurrent({ game, done: 0, total: fens.length });
          const result = await analyzeGame(
            fens,
            depth,
            (done, total) => setCurrent({ game, done, total }),
            controller.signal,
            book.classify(fens).book,
            history.map((m) => m.lan),
          );
          await api(`/games/${game.id}/analysis`, { method: 'PUT', body: { depth: result.depth, engine: result.engine, evals: result.evals } });
          failures = 0;
          setReviewedHere((n) => n + 1);
          onReviewedRef.current?.();
          void refresh();
        } catch (err) {
          if (controller.signal.aborted) {
            await api(`/games/${game.id}/claim`, { method: 'DELETE' }).catch(() => {});
            break;
          }
          // This game stays claimed for a while, so the next one comes up.
          setError(t('reviewQueue.failed', { reason: t(`errors.${errorCode(err)}`) }));
          if (++failures >= MAX_FAILURES) break;
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(t(`errors.${errorCode(err)}`));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
      setCurrent(null);
      void refresh();
    }
  };

  const stop = () => abortRef.current?.abort();

  if (!status || status.rated === 0) return null;
  const opponent = current && (current.game.myColor === 'white' ? current.game.black : current.game.white);
  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.resolvedLanguage, { day: 'numeric', month: 'short', year: 'numeric' });
  const share = status.rated ? Math.round((status.reviewed / status.rated) * 100) : 0;

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1 text-sm">
          <div>
            {t('reviewQueue.counts', { reviewed: status.reviewed.toLocaleString(i18n.resolvedLanguage), rated: status.rated.toLocaleString(i18n.resolvedLanguage) })}
            <span className="text-neutral-500"> · {share}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded bg-neutral-700">
            <div className="h-full bg-emerald-600" style={{ width: `${share}%` }} />
          </div>
        </div>
        {status.pending > 0 &&
          (running ? (
            <Button variant="secondary" onClick={stop}>
              {t('reviewQueue.stop')}
            </Button>
          ) : (
            <Button onClick={() => void start()} disabled={!book}>
              {t('reviewQueue.start')}
            </Button>
          ))}
      </div>

      <div className="mt-2 grid gap-1 text-xs text-neutral-400">
        {status.pending === 0 ? (
          <p className="text-emerald-400">{t('reviewQueue.allDone')}</p>
        ) : running && current && opponent ? (
          <p>
            {t('reviewQueue.current', { opponent: opponent.name, date: date(current.game.playedAt), done: current.done, total: current.total })}
          </p>
        ) : (
          !running && <p>{t('reviewQueue.hint')}</p>
        )}
        {reviewedHere > 0 && <p>{t('reviewQueue.reviewedHere', { count: reviewedHere })}</p>}
        {status.server.available && !status.server.enabled && status.pending > 0 && <p className="text-neutral-500">{t('reviewQueue.serverOff')}</p>}
        {status.server.enabled && status.pending > 0 && (
          <p className="text-neutral-500">
            {status.server.reviewingYours && status.server.progress
              ? t('reviewQueue.serverYours', { done: status.server.progress.done, total: status.server.progress.total })
              : t('reviewQueue.server')}
          </p>
        )}
        {error && <p className="text-red-400">{error}</p>}
      </div>
    </Card>
  );
}
