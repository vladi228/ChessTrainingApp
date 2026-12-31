import { Chess } from 'chess.js';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { formatTimeControl, resultBadge } from '../../lib/format';
import {
  chesscomArchives,
  chesscomMonth,
  colorOf,
  isChesscomGameLink,
  lichessGame,
  lichessGames,
  type OnlineGame,
  OnlineGamesError,
  type OnlineSource,
  outcomeFor,
  parseLichessGameId,
} from '../../lib/onlineGames';
import { useMyGameLookup } from '../../lib/myGames';
import { useOpeningBook } from '../../lib/openings';
import { useSettings } from '../../lib/settings';
import { useGame } from './gameStore';

/** ".../games/2026/12" during December 2026 (UTC, like Chess.com's archives). */
function isCurrentMonth(archiveUrl: string): boolean {
  const now = new Date();
  return archiveUrl.endsWith(`/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`);
}

/** Where to continue when "Load older games" is pressed. */
type Cursor = { source: 'chesscom'; archives: string[]; next: number } | { source: 'lichess'; until: number } | null;

/** Search any Chess.com or Lichess player and load one of their games onto the board. */
export function OnlineGames({ source }: { source: OnlineSource }) {
  const { t, i18n } = useTranslation();
  const settings = useSettings();
  const user = useAuth((s) => s.user);
  const chesscomUsername = user?.chesscomUsername;
  const viaServer = !!user;
  const [query, setQuery] = useState(settings.onlineUsername || chesscomUsername || '');
  const [searched, setSearched] = useState('');
  const [games, setGames] = useState<OnlineGame[]>([]);
  const [cursor, setCursor] = useState<Cursor>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  /** When Chess.com last rebuilt the player's current month (newer games aren't in it yet). */
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Chess.com games that are imported games of mine: marked when they're reviewed already.
  const mine = useMyGameLookup(useMemo(() => (source === 'chesscom' ? games.map((g) => g.url) : []), [games, source]));

  // The account loads after the page: fill in your own Chess.com username if nothing was typed yet.
  useEffect(() => {
    if (chesscomUsername) setQuery((q) => q || chesscomUsername);
  }, [chesscomUsername]);

  const fail = (err: unknown) => {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    setError(t(`online.errors.${err instanceof OnlineGamesError ? err.code : 'unavailable'}`));
  };

  const open = (game: OnlineGame, player?: string) => {
    const g = useGame.getState();
    const ok = g.loadPgn(game.pgn, {
      atStart: true,
      meta: { white: game.white, black: game.black, result: game.result, url: game.url },
    });
    if (!ok) {
      setError(t('online.errors.bad_pgn'));
      return;
    }
    const color = player ? colorOf(game, player) : null;
    if (color && useGame.getState().orientation !== color) useGame.getState().flip();
    setLoadedId(game.id);
  };

  /** Chess.com: fetch months (newest first) until there are some games, at most 3 per press. */
  const loadChesscom = async (archives: string[], from: number, signal: AbortSignal) => {
    const found: OnlineGame[] = [];
    let next = from;
    while (next < archives.length && found.length === 0 && next - from < 3) {
      const month = await chesscomMonth(archives[next]!, viaServer, signal);
      if (next === 0 && isCurrentMonth(archives[0]!)) setUpdatedAt(month.updatedAt);
      found.push(...month.games);
      next++;
    }
    setGames((prev) => [...prev, ...found]);
    setCursor(next < archives.length ? { source: 'chesscom', archives, next } : null);
  };

  const loadLichess = async (username: string, until: number | undefined, signal: AbortSignal) => {
    const page = await lichessGames(username, { until, signal });
    setGames((prev) => [...prev, ...page.games]);
    setCursor(page.more && page.oldest ? { source: 'lichess', until: page.oldest - 1 } : null);
  };

  const run = async (task: (signal: AbortSignal) => Promise<void>) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      await task(controller.signal);
    } catch (err) {
      fail(err);
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const search = (e: FormEvent) => {
    e.preventDefault();
    const input = query.trim();
    if (!input) return;
    setGames([]);
    setCursor(null);
    setSearched('');
    setUpdatedAt(null);

    // A pasted game link loads that game directly.
    const lichessId = parseLichessGameId(input);
    if (lichessId) {
      void run(async (signal) => open(await lichessGame(lichessId, signal)));
      return;
    }
    if (isChesscomGameLink(input)) {
      setError(t('online.errors.chesscom_link'));
      return;
    }

    settings.update({ onlineSource: source, onlineUsername: input });
    setSearched(input);
    void run(async (signal) => {
      if (source === 'chesscom') await loadChesscom(await chesscomArchives(input, viaServer, signal), 0, signal);
      else await loadLichess(input, undefined, signal);
    });
  };

  const more = () => {
    if (!cursor) return;
    void run(async (signal) => {
      if (cursor.source === 'chesscom') await loadChesscom(cursor.archives, cursor.next, signal);
      else await loadLichess(searched, cursor.until, signal);
    });
  };

  // Opening names with our own book, the same as everywhere else in the app.
  const book = useOpeningBook();
  const openings = useMemo(() => {
    const names = new Map<string, string>();
    if (!book) return names;
    for (const g of games) {
      try {
        const chess = new Chess();
        chess.loadPgn(g.pgn);
        const history = chess.history({ verbose: true });
        const opening = history.length ? book.classify([history[0]!.before, ...history.map((m) => m.after)]).opening : null;
        if (opening) names.set(g.id, `${opening.eco} ${opening.name}`);
      } catch {
        // unreadable PGN: no name
      }
    }
    return names;
  }, [book, games]);

  const date = (ms: number) => new Date(ms).toLocaleDateString(i18n.resolvedLanguage, { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className="grid gap-2">
      <form onSubmit={search} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(source === 'chesscom' ? 'online.placeholderChesscom' : 'online.placeholderLichess')}
          aria-label={t('online.username')}
          className="min-w-0 flex-1 rounded bg-neutral-900 px-2 py-1.5"
        />
        <button type="submit" disabled={loading} className="rounded bg-emerald-700 px-3 py-1.5 font-semibold hover:bg-emerald-600 disabled:opacity-50">
          {t('online.search')}
        </button>
      </form>

      {error && <p className="text-xs text-red-400">{error}</p>}
      {searched && !loading && games.length === 0 && !error && <p className="text-xs text-neutral-400">{t('online.noGames')}</p>}

      {games.length > 0 && (
        <ul className="max-h-80 divide-y divide-neutral-700/60 overflow-y-auto rounded bg-neutral-900/50">
          {games.map((g) => {
            const outcome = outcomeFor(g, searched);
            const color = colorOf(g, searched);
            const opponent = color === 'white' ? g.black : color === 'black' ? g.white : null;
            return (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => open(g, searched)}
                  className={`grid w-full grid-cols-[1.75rem_1fr_auto] items-center gap-2 px-2 py-1.5 text-left hover:bg-neutral-700/50 ${loadedId === g.id ? 'bg-emerald-900/40' : ''}`}
                >
                  <span className={`grid h-6 w-6 place-items-center rounded text-[11px] font-bold ${outcome ? resultBadge[outcome].className : 'bg-neutral-700'}`}>
                    {outcome ? resultBadge[outcome].letter : '·'}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">
                      {opponent ? (
                        <>
                          {t('online.vs')} {opponent.name} <span className="text-neutral-500">({opponent.rating ?? '?'})</span>
                        </>
                      ) : (
                        `${g.white.name} – ${g.black.name}`
                      )}
                    </span>
                    <span className="block truncate text-xs text-neutral-500">
                      {mine[g.url]?.reviewed && (
                        <span className="mr-1.5 text-emerald-400" title={t('online.reviewedTitle')}>
                          ★ {t('online.reviewed')}
                        </span>
                      )}
                      {openings.get(g.id) ?? '—'}
                    </span>
                  </span>
                  <span className="text-right text-xs text-neutral-400">
                    <span className="block">{t(`games.values.timeClass.${g.speed}`, { defaultValue: g.speed })} {formatTimeControl(g.timeControl)}</span>
                    <span className="block text-neutral-500">{date(g.playedAt)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {updatedAt && !loading && (
        <p className="text-[11px] text-neutral-500">
          {t('online.chesscomUpdated', { minutes: Math.max(0, Math.round((Date.now() - updatedAt) / 60_000)) })}
        </p>
      )}
      {loading && <p className="text-xs text-neutral-400">{t('online.loading')}</p>}
      {cursor && !loading && (
        <button type="button" onClick={more} className="justify-self-center text-xs text-emerald-400 hover:underline">
          {t('online.more')}
        </button>
      )}
      <p className="text-[11px] text-neutral-500">{t('online.hint')}</p>
    </div>
  );
}
