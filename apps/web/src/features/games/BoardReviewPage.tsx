import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cachedReview, loadReviewSubject, reviewLocally } from '../../lib/boardReview';
import { Review } from './Review';

/** Review of the game from the analysis board (not stored on the server; works without an account). */
export function BoardReviewPage() {
  const { t } = useTranslation();
  const subject = useMemo(() => loadReviewSubject(), []);
  const analysis = useMemo(() => (subject ? cachedReview(subject.pgn) : null), [subject]);

  if (!subject) {
    return (
      <p className="p-4 text-sm text-neutral-400">
        {t('review.noBoardGame')}{' '}
        <Link to="/" className="text-emerald-400 hover:underline">
          {t('app.nav.analysis')}
        </Link>
      </p>
    );
  }
  return (
    <Review
      subject={subject}
      analysis={analysis}
      back={null}
      onAnalyzed={(evals, depth, engine) => reviewLocally(subject.pgn, evals, depth, engine)}
    />
  );
}
