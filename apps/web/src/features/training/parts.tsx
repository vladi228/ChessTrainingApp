import type { Side, TrainingCard } from '@chess/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { moveNumberLabel, START_FEN } from '../../lib/chess';
import type { DrillFeedback } from './useLineDrill';

/** "1. e4 e5 2. Nf3" — the moves played so far. */
export function MoveTrail({ sans, startFen = START_FEN, highlight }: { sans: readonly string[]; startFen?: string; highlight?: number }) {
  const { t } = useTranslation();
  if (!sans.length) return <p className="text-xs text-neutral-500">{t('training.noMovesYet')}</p>;
  return (
    <p className="flex flex-wrap gap-x-1 gap-y-0.5 font-mono text-sm leading-6">
      {sans.map((san, i) => (
        <span key={i} className={i === highlight ? 'rounded bg-red-900/60 px-0.5 text-red-200' : undefined}>
          {moveNumberLabel(startFen, i) && <span className="text-neutral-500">{moveNumberLabel(startFen, i)}</span>}
          {san}
        </span>
      ))}
    </p>
  );
}

/** What the trainer says about the last move (fixed height, so nothing jumps). */
export function FeedbackLine({ feedback, idle }: { feedback: DrillFeedback | null; idle: ReactNode }) {
  const { t } = useTranslation();
  const body = !feedback ? (
    <span className="text-neutral-400">{idle}</span>
  ) : feedback.kind === 'good' ? (
    <span className="font-semibold text-emerald-400">✓ {t('training.feedback.good', { move: feedback.san })}</span>
  ) : feedback.kind === 'wrong' ? (
    <span className="font-semibold text-red-400">✗ {t('training.feedback.wrong', { move: feedback.san, expected: feedback.expectedSan })}</span>
  ) : feedback.kind === 'other' ? (
    <span className="font-semibold text-amber-400">≡ {t('training.feedback.other', { move: feedback.san })}</span>
  ) : (
    <span className="font-semibold text-sky-400">💡 {t('training.feedback.hint', { expected: feedback.expectedSan })}</span>
  );
  return <div className="flex min-h-10 items-center text-sm">{body}</div>;
}

export function SideBadge({ side }: { side: Side }) {
  const { t } = useTranslation();
  return (
    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${side === 'white' ? 'bg-neutral-200 text-neutral-900' : 'bg-neutral-950 text-neutral-100 ring-1 ring-neutral-600'}`}>
      {t(`training.side.${side}`)}
    </span>
  );
}

export function Panel({ title, children, right }: { title?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-lg bg-neutral-800">
      {title && (
        <div className="flex items-center gap-2 border-b border-neutral-700 px-3 py-2">
          <h2 className="min-w-0 flex-1 truncate font-semibold">{title}</h2>
          {right}
        </div>
      )}
      <div className="flex flex-col gap-2 p-3">{children}</div>
    </section>
  );
}

/** Small counters: new / due / learned. */
export function Counters({ items }: { items: { label: string; value: number; tone?: string }[] }) {
  return (
    <div className="flex gap-3 text-xs">
      {items.map((it) => (
        <span key={it.label} className="flex items-baseline gap-1">
          <span className={`text-base font-semibold ${it.tone ?? 'text-neutral-100'}`}>{it.value}</span>
          <span className="text-neutral-400">{it.label}</span>
        </span>
      ))}
    </div>
  );
}

/** When the card comes back. */
export function NextReview({ card }: { card: TrainingCard }) {
  const { t } = useTranslation();
  const ms = Date.parse(card.dueAt) - Date.now();
  return (
    <p className="text-xs text-neutral-400">
      {ms < 3_600_000 ? t('training.backSoon') : t('training.backInDays', { count: Math.max(1, Math.round(ms / 86_400_000)) })}
    </p>
  );
}
