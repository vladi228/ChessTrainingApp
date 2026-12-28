import type { ExplorerResult } from '@chess/shared';
import { create } from 'zustand';
import { api, ApiError } from './api';

export type ExplorerDb = 'masters' | 'lichess';
export interface ExplorerFilters {
  speeds: string[];
  ratings: number[];
}

/**
 * Lichess opening explorer. Masters games: asked directly from the browser (open API).
 * Lichess games: through our API, which holds the Lichess token (logged-in users only).
 */
const cache = new Map<string, ExplorerResult>();

export class ExplorerError extends Error {
  constructor(readonly code: 'login' | 'not_configured' | 'rate_limited' | 'unavailable') {
    super(code);
  }
}

export async function fetchExplorer(db: ExplorerDb, fen: string, filters: ExplorerFilters, signal?: AbortSignal): Promise<ExplorerResult> {
  const params = new URLSearchParams({ fen });
  if (db === 'lichess') {
    if (filters.speeds.length) params.set('speeds', filters.speeds.join(','));
    if (filters.ratings.length) params.set('ratings', filters.ratings.join(','));
  } else {
    params.set('moves', '12');
    params.set('topGames', '0');
  }
  const key = `${db}?${params}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let result: ExplorerResult;
  if (db === 'lichess') {
    try {
      result = await api<ExplorerResult>(`/explorer/lichess?${params}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) throw new ExplorerError('login');
        if (err.code === 'not_configured') throw new ExplorerError('not_configured');
        if (err.status === 429) throw new ExplorerError('rate_limited');
      }
      throw new ExplorerError('unavailable');
    }
  } else {
    let res: Response;
    try {
      res = await fetch(`https://explorer.lichess.ovh/masters?${params}`, { signal });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new ExplorerError('unavailable');
    }
    if (res.status === 429) throw new ExplorerError('rate_limited');
    if (!res.ok) throw new ExplorerError('unavailable');
    result = (await res.json()) as ExplorerResult;
  }
  result = { ...result, moves: result.moves.map((m) => ({ ...m, uci: normalizeCastling(m.san, m.uci) })) };
  cache.set(key, result);
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return result;
}

/** The explorer writes castling as king-takes-rook (e1h1); the engine and board use e1g1. */
export function normalizeCastling(san: string, uci: string): string {
  if (!san.startsWith('O-O')) return uci;
  const rank = uci[1];
  return `e${rank}${san.startsWith('O-O-O') ? 'c' : 'g'}${rank}`;
}

/** The explorer result for the position on the analysis board (also read by the engine lines). */
export const useExplorerState = create<{ fen: string | null; result: ExplorerResult | null }>(() => ({ fen: null, result: null }));

export const totalGames = (r: { white: number; draws: number; black: number }) => r.white + r.draws + r.black;

/** Share of games (0–100) in which this move was played in the position, or null if unknown. */
export function moveShare(result: ExplorerResult | null, uci: string): number | null {
  if (!result) return null;
  const total = totalGames(result);
  const move = result.moves.find((m) => m.uci === uci);
  if (!total) return null;
  return move ? (totalGames(move) / total) * 100 : 0;
}
