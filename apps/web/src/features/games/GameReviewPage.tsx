import type { GameAnalysis, GameDetail } from '@chess/shared';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Alert } from '../../components/ui';
import { api, errorCode } from '../../lib/api';
import { formatTimeControl } from '../../lib/format';
import { Review, type ReviewSubject } from './Review';

type Data = { game: GameDetail; analysis: GameAnalysis | null };

/** Review of one of my imported games; the review is saved on the server. */
export function GameReviewPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    api<Data>(`/games/${id}`)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(t(`errors.${errorCode(err)}`)));
    return () => {
      alive = false;
    };
  }, [id, t]);

  const subject = useMemo<ReviewSubject | null>(() => {
    if (!data) return null;
    const { game } = data;
    const date = new Date(game.playedAt).toLocaleString(i18n.resolvedLanguage, { dateStyle: 'medium', timeStyle: 'short' });
    const whiteWon = (game.result === 'win') === (game.myColor === 'white');
    return {
      pgn: game.pgn,
      white: game.white,
      black: game.black,
      orientation: game.myColor,
      you: game.myColor,
      headline: t(`games.values.result.${game.result}`),
      details: `${t(`games.values.timeClass.${game.timeClass}`)} ${formatTimeControl(game.timeControl)} · ${date}`,
      reason: game.resultReason ? t(`review.reason.${game.resultReason}`, { defaultValue: game.resultReason }) : null,
      url: game.url,
      urlLabel: 'Chess.com',
      clocks: game.clocks,
      externalAccuracy: game.chesscomAccuracy,
      result: game.result === 'draw' ? '1/2-1/2' : whiteWon ? '1-0' : '0-1',
    };
  }, [data, t, i18n.resolvedLanguage]);

  if (error && !data) {
    return (
      <div className="mx-auto max-w-xl p-4">
        <Alert kind="error">{error}</Alert>
      </div>
    );
  }
  if (!data || !subject) return <p className="p-4 text-sm text-neutral-400">{t('review.loading')}</p>;

  return (
    <Review
      key={data.game.id}
      subject={subject}
      analysis={data.analysis}
      back={{ to: '/games', label: t('review.back') }}
      onAnalyzed={async (evals, depth, engine) => {
        const saved = await api<Data>(`/games/${data.game.id}/analysis`, { method: 'PUT', body: { depth, engine, evals } });
        return saved.analysis!;
      }}
    />
  );
}
