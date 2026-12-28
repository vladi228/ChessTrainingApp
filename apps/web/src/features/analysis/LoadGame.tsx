import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../lib/settings';
import { useGame } from './gameStore';
import { LoadPosition } from './LoadPosition';
import { OnlineGames } from './OnlineGames';

type Tab = 'chesscom' | 'lichess' | 'paste';

/** Everything that puts a game on the board, in one collapsible card with tabs. */
export function LoadGame({ fen }: { fen: string }) {
  const { t } = useTranslation();
  const onlineSource = useSettings((s) => s.onlineSource);
  const [tab, setTab] = useState<Tab>(onlineSource);
  // Open when the board is empty; afterwards it stays as the user leaves it.
  const [startOpen] = useState(() => useGame.getState().plies.length === 0);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'chesscom', label: 'Chess.com' },
    { id: 'lichess', label: 'Lichess' },
    { id: 'paste', label: t('load.paste') },
  ];

  return (
    <details className="rounded-lg bg-neutral-800" open={startOpen}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold select-none">{t('load.gameTitle')}</summary>
      <div className="grid gap-3 border-t border-neutral-700 px-3 py-3 text-sm">
        <div className="flex overflow-hidden rounded border border-neutral-700 text-xs">
          {tabs.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setTab(x.id)}
              className={`flex-1 px-2 py-1.5 ${tab === x.id ? 'bg-neutral-700 font-semibold' : 'hover:bg-neutral-700/50'}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        {tab === 'paste' ? <LoadPosition fen={fen} /> : <OnlineGames source={tab} />}
      </div>
    </details>
  );
}
