import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const PATHS = {
  first: 'M6 5h2v14H6zM20 5v14L9 12z',
  back: 'M17 5v14L6 12z',
  forward: 'M7 5v14l11-7z',
  last: 'M16 5h2v14h-2zM4 5v14l11-7z',
  flip: 'M7 3 3 7h3v9h2V7h3zm10 18 4-4h-3V8h-2v9h-3z',
  reset: 'M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
} as const;

function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" className="mx-auto h-6 w-6 fill-current" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

function NavButton({ title, onClick, disabled, children }: { title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className="h-12 flex-1 rounded-md bg-neutral-700 text-neutral-100 hover:bg-neutral-600 active:bg-neutral-500 disabled:opacity-35 disabled:hover:bg-neutral-700"
    >
      {children}
    </button>
  );
}

/** Big move navigation under the board: always in the same place, whatever the side panel shows. */
export function NavButtons(props: {
  atStart: boolean;
  atEnd: boolean;
  onFirst: () => void;
  onBack: () => void;
  onForward: () => void;
  onLast: () => void;
  onFlip: () => void;
  onReset?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-1.5">
      <NavButton title={t('board.first')} onClick={props.onFirst} disabled={props.atStart}><Icon name="first" /></NavButton>
      <NavButton title={t('board.back')} onClick={props.onBack} disabled={props.atStart}><Icon name="back" /></NavButton>
      <NavButton title={t('board.forward')} onClick={props.onForward} disabled={props.atEnd}><Icon name="forward" /></NavButton>
      <NavButton title={t('board.last')} onClick={props.onLast} disabled={props.atEnd}><Icon name="last" /></NavButton>
      <NavButton title={t('board.flip')} onClick={props.onFlip}><Icon name="flip" /></NavButton>
      {props.onReset && <NavButton title={t('board.reset')} onClick={props.onReset}><Icon name="reset" /></NavButton>}
    </div>
  );
}
