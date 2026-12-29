import { isLearned, MISTAKE_DECK, type MistakePosition, type TrainingCard, winPercent } from '@chess/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ClassIcon } from '../../components/ClassIcon';
import { Alert, Button } from '../../components/ui';
import { compareMove } from '../../engine/engineStore';
import { errorCode } from '../../lib/api';
import { moveNumberLabel, pvToSan } from '../../lib/chess';
import { CLASS_STYLE } from '../../lib/classification';
import { fetchMistakes, saveResult } from '../../lib/training';
import { Counters, NextReview, Panel } from './parts';
import { TrainerBoard, TrainerLayout, uciShape } from './TrainerBoard';

/** A move counts as found when it keeps the position almost as good as the best one ("excellent"). */
const GOOD_ENOUGH_LOSS = 4.5;
/** Positions per session. */
const SESSION = 20;

type Verdict = { kind: 'best' | 'good' | 'same' | 'bad'; uci: string; san: string };

export function MistakesTab() {
  const { t } = useTranslation();
  const [list, setList] = useState<MistakePosition[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<MistakePosition[] | null>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    fetchMistakes().then(setList, (err) => setError(t(`errors.${errorCode(err)}`)));
  }, [t]);

  const now = Date.now();
  const groups = useMemo(() => {
    const all = list ?? [];
    const due = all.filter((m) => m.card && Date.parse(m.card.dueAt) <= now).sort((a, b) => Date.parse(a.card!.dueAt) - Date.parse(b.card!.dueAt));
    const fresh = all.filter((m) => !m.card);
    const learned = all.filter((m) => m.card && isLearned(m.card)).length;
    return { all, due, fresh, learned };
  }, [list, now]);

  const start = (practice = false) => {
    const q = practice
      ? [...groups.all].sort((a, b) => (a.card?.reps ?? 0) - (b.card?.reps ?? 0) || (a.card?.ease ?? 0) - (b.card?.ease ?? 0))
      : [...groups.due, ...groups.fresh];
    setQueue(q.slice(0, SESSION));
    setIndex(0);
  };

  const onSaved = useCallback((id: string, card: TrainingCard) => {
    setList((l) => l?.map((m) => (m.id === id ? { ...m, card } : m)) ?? l);
  }, []);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!list) return <p className="text-sm text-neutral-400">{t('training.loading')}</p>;

  if (queue && index < queue.length) {
    return (
      <MistakeRun
        key={queue[index]!.id}
        m={queue[index]!}
        position={index + 1}
        of={queue.length}
        onSaved={onSaved}
        onNext={() => setIndex((i) => i + 1)}
        onStop={() => setQueue(null)}
      />
    );
  }

  return (
    <div className="grid max-w-2xl gap-3">
      <Panel title={t('training.mistakes.title')}>
        <p className="text-sm text-neutral-400">{t('training.mistakes.intro')}</p>
        {list.length === 0 ? (
          <p className="text-sm text-neutral-300">
            {t('training.mistakes.none')}{' '}
            <Link to="/games" className="text-emerald-400 hover:underline">
              {t('app.nav.games')}
            </Link>
          </p>
        ) : (
          <>
            <Counters
              items={[
                { label: t('training.stats.positions'), value: list.length },
                { label: t('training.stats.new'), value: groups.fresh.length, tone: 'text-sky-300' },
                { label: t('training.stats.due'), value: groups.due.length, tone: 'text-amber-300' },
                { label: t('training.stats.learned'), value: groups.learned, tone: 'text-emerald-300' },
              ]}
            />
            {queue && <p className="text-sm text-emerald-300">✓ {t('training.mistakes.sessionDone')}</p>}
            <div className="flex gap-2">
              {groups.due.length + groups.fresh.length > 0 ? (
                <Button onClick={() => start()}>{t('training.mistakes.start', { count: Math.min(SESSION, groups.due.length + groups.fresh.length) })}</Button>
              ) : (
                <span className="text-sm text-neutral-300">{t('training.mistakes.caughtUp')}</span>
              )}
              <Button variant="secondary" onClick={() => start(true)}>
                {t('training.mistakes.practice')}
              </Button>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function MistakeRun({
  m,
  position,
  of,
  onSaved,
  onNext,
  onStop,
}: {
  m: MistakePosition;
  position: number;
  of: number;
  onSaved: (id: string, card: TrainingCard) => void;
  onNext: () => void;
  onStop: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [checking, setChecking] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState<TrainingCard | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const san = (uci: string) => pvToSan(m.fen, [uci], 1)[0] ?? uci;
  const moveNo = `${moveNumberLabel(m.fen, 0) ?? ''}${m.played.san}`;
  const bestSan = m.best ? san(m.best) : null;

  const finish = async (v: Verdict) => {
    setVerdict(v);
    const correct = v.kind === 'best' || v.kind === 'good';
    try {
      const card = await saveResult({ kind: 'mistake', deck: MISTAKE_DECK, key: m.id, color: m.color }, correct);
      setSaved(card);
      onSaved(m.id, card);
    } catch {
      // The drill still works; the result just isn't kept.
    }
  };

  const play = async (uci: string) => {
    if (verdict || checking) return;
    const moveSan = san(uci);
    if (uci === m.best) return finish({ kind: 'best', uci, san: moveSan });
    if (uci === m.played.uci) {
      setRevision((r) => r + 1);
      return finish({ kind: 'same', uci, san: moveSan });
    }
    // Not the engine's move from the review: ask the engine whether it is about as good.
    setChecking(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const { best, move } = await compareMove(m.fen, uci, controller.signal);
      const mover = (s: typeof best.score) => (m.color === 'white' ? winPercent(s) : 100 - winPercent(s));
      const loss = mover(best.score) - mover(move.score);
      if (loss >= GOOD_ENOUGH_LOSS) setRevision((r) => r + 1);
      await finish({ kind: loss < GOOD_ENOUGH_LOSS ? 'good' : 'bad', uci, san: moveSan });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setRevision((r) => r + 1);
        await finish({ kind: 'bad', uci, san: moveSan });
      }
    } finally {
      setChecking(false);
    }
  };

  const shapes = verdict
    ? [
        ...(m.best ? [uciShape(m.best)] : []),
        ...(verdict.kind === 'good' ? [uciShape(verdict.uci, 'blue')] : verdict.kind === 'best' ? [] : [uciShape(verdict.uci, 'red')]),
      ]
    : [uciShape(m.played.uci, 'red')];
  const date = new Date(m.playedAt).toLocaleDateString(i18n.resolvedLanguage);

  return (
    <TrainerLayout
      board={
        <TrainerBoard
          fen={m.fen}
          orientation={m.color}
          interactive={!verdict && !checking}
          shapes={shapes}
          revision={revision}
          onMove={(uci) => void play(uci)}
        />
      }
    >
      <Panel
        title={t('training.mistakes.positionOf', { n: position, total: of })}
        right={
          <button type="button" className="shrink-0 text-xs text-neutral-400 hover:text-white" onClick={onStop}>
            {t('training.mistakes.stop')}
          </button>
        }
      >
        <p className="text-xs text-neutral-400">
          {t('training.mistakes.game', { opponent: m.opponent, date })}
          {m.opening ? ` · ${m.opening}` : ''} ·{' '}
          <Link to={`/games/${m.gameId}`} className="hover:text-white">
            {t('training.mistakes.openGame')}
          </Link>
        </p>
        <p className="flex items-center gap-2 text-sm">
          <ClassIcon c={m.classification} className="h-5 w-5" />
          <span>
            {t('training.mistakes.youPlayed')}{' '}
            <span className="font-semibold" style={{ color: CLASS_STYLE[m.classification].color }}>
              {moveNo}
            </span>{' '}
            ({t(`review.class.${m.classification}`)})
          </span>
        </p>
        <div className="flex min-h-12 items-center text-sm">
          {checking ? (
            <span className="text-neutral-400">{t('training.mistakes.checking')}</span>
          ) : !verdict ? (
            <span className="text-neutral-300">{t('training.mistakes.findBetter')}</span>
          ) : verdict.kind === 'best' ? (
            <span className="font-semibold text-emerald-400">✓ {t('training.mistakes.best', { move: verdict.san })}</span>
          ) : verdict.kind === 'good' ? (
            <span className="font-semibold text-emerald-400">✓ {t('training.mistakes.good', { move: verdict.san, best: bestSan ?? '' })}</span>
          ) : verdict.kind === 'same' ? (
            <span className="font-semibold text-red-400">✗ {t('training.mistakes.same', { best: bestSan ?? '?' })}</span>
          ) : (
            <span className="font-semibold text-red-400">✗ {t('training.mistakes.bad', { move: verdict.san, best: bestSan ?? '?' })}</span>
          )}
        </div>
        {saved && <NextReview card={saved} />}
        <div className="flex gap-2">
          {verdict && <Button onClick={onNext}>{position < of ? t('training.mistakes.next') : t('training.mistakes.finish')}</Button>}
          {!verdict && (
            <Button variant="secondary" onClick={onNext} disabled={checking}>
              {t('training.skip')}
            </Button>
          )}
        </div>
      </Panel>
    </TrainerLayout>
  );
}
