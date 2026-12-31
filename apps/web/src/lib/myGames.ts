import type { GameLookup } from '@chess/shared';
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from './api';
import { useAuth } from './auth';

// Which Chess.com games on the analysis board are imported games of mine (and reviewed), so the
// board opens their saved review instead of reviewing them again.

/** Asked again after this long: the server's background review may have finished meanwhile. */
const FRESH_MS = 60_000;
const LOOKUP_BATCH = 200;

interface Entry {
  game: GameLookup | null;
  at: number;
}

interface MyGames {
  known: Record<string, Entry>;
  lookup: (urls: string[]) => Promise<void>;
}

const isChesscomGame = (url: string) => /^https:\/\/www\.chess\.com\/game\//.test(url);

export const useMyGames = create<MyGames>((set, get) => ({
  known: {},
  lookup: async (urls) => {
    const now = Date.now();
    const ask = [...new Set(urls)].filter((u) => isChesscomGame(u) && !(now - (get().known[u]?.at ?? 0) < FRESH_MS));
    // A month of Chess.com games can be a thousand: ask in parts (the API takes 200 at a time).
    for (let i = 0; i < ask.length; i += LOOKUP_BATCH) {
      const part = ask.slice(i, i + LOOKUP_BATCH);
      const res = await api<{ games: GameLookup[] }>('/games/lookup', { method: 'POST', body: { urls: part } }).catch(() => null);
      if (!res) return;
      const found = new Map(res.games.map((g) => [g.url, g]));
      set((s) => ({ known: { ...s.known, ...Object.fromEntries(part.map((u) => [u, { game: found.get(u) ?? null, at: now }])) } }));
    }
  },
}));

/** My imported game with these links (logged in only); looks them up when they change. */
export function useMyGameLookup(urls: string[]): Record<string, GameLookup | null> {
  const loggedIn = useAuth((s) => !!s.user);
  const key = urls.join(' ');
  useEffect(() => {
    if (loggedIn && key) void useMyGames.getState().lookup(key.split(' '));
  }, [loggedIn, key]);
  const known = useMyGames((s) => s.known);
  if (!loggedIn) return {};
  return Object.fromEntries(urls.map((u) => [u, known[u]?.game ?? null]));
}
