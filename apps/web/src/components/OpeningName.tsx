import type { Opening } from '@chess/shared';
import { useTranslation } from 'react-i18next';

export function OpeningName({
  opening,
  inBook,
  atStart,
  bare = false,
}: {
  opening: Opening | null;
  inBook?: boolean;
  atStart?: boolean;
  /** No card of its own (inside another card's header). */
  bare?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={`flex min-h-9 min-w-0 items-center gap-2 text-sm ${bare ? 'flex-1' : 'rounded-lg bg-neutral-800 px-3 py-2'}`}
      title={opening ? `${opening.eco} ${opening.name}` : undefined}
    >
      {opening ? (
        <>
          <span className="rounded bg-neutral-700 px-1.5 font-mono text-xs text-neutral-300">{opening.eco}</span>
          <span className="truncate">{opening.name}</span>
          {inBook && <span className="ml-auto shrink-0 text-xs text-amber-600">≡ {t('openings.book')}</span>}
        </>
      ) : (
        <span className="text-neutral-500">{t(atStart ? 'openings.start' : 'openings.unknown')}</span>
      )}
    </div>
  );
}
