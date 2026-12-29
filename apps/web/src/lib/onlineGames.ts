// Loads games of any player straight from the Chess.com and Lichess public APIs (both allow
// requests from any website), so the analysis board works without logging in.

export type OnlineSource = 'chesscom' | 'lichess';
export type PgnResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface OnlinePlayer {
  name: string;
  rating: number | null;
}

export interface OnlineGame {
  source: OnlineSource;
  id: string;
  url: string;
  pgn: string;
  white: OnlinePlayer;
  black: OnlinePlayer;
  result: PgnResult;
  /** ms since epoch */
  playedAt: number;
  /** bullet, blitz, rapid, daily, ultraBullet, classical, correspondence */
  speed: string;
  /** "180+2" style, or "1/86400" for daily games (same format as Chess.com). */
  timeControl: string;
}

export type OnlineErrorCode = 'user_not_found' | 'game_not_found' | 'rate_limited' | 'unavailable' | 'chesscom_link' | 'chesscom_blocked';

export class OnlineGamesError extends Error {
  constructor(readonly code: OnlineErrorCode) {
    super(code);
  }
}

import { CHESSCOM_USERNAME_PATTERN } from '@chess/shared';

type Fetch = typeof fetch;

// Usernames that can't exist are "not found" without asking (and Lichess ids/links never get here).
const LICHESS_USERNAME_PATTERN = /^[A-Za-z0-9_-]{2,30}$/;
function checkUsername(username: string, pattern: RegExp) {
  if (!pattern.test(username.trim())) throw new OnlineGamesError('user_not_found');
}

async function request(fetchFn: Fetch, url: string, init: RequestInit, notFound: OnlineErrorCode): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(url, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new OnlineGamesError('unavailable');
  }
  if (res.status === 404) throw new OnlineGamesError(notFound);
  if (res.status === 429) throw new OnlineGamesError('rate_limited');
  if (!res.ok) throw new OnlineGamesError('unavailable');
  return res;
}

/** The player's color in a game, or null if they didn't play in it. */
export function colorOf(game: OnlineGame, username: string): 'white' | 'black' | null {
  const u = username.trim().toLowerCase();
  if (game.white.name.toLowerCase() === u) return 'white';
  if (game.black.name.toLowerCase() === u) return 'black';
  return null;
}

/** "W", "L" or "D" from the player's point of view (null for unfinished games / other players). */
export function outcomeFor(game: OnlineGame, username: string): 'win' | 'loss' | 'draw' | null {
  const color = colorOf(game, username);
  if (!color || game.result === '*') return null;
  if (game.result === '1/2-1/2') return 'draw';
  return (game.result === '1-0') === (color === 'white') ? 'win' : 'loss';
}

// ---- Chess.com --------------------------------------------------------------

interface ChesscomGame {
  url: string;
  pgn?: string;
  time_control: string;
  time_class: string;
  end_time: number;
  rules: string;
  white: { username: string; rating?: number; result: string };
  black: { username: string; rating?: number; result: string };
}

export function fromChesscom(g: ChesscomGame): OnlineGame | null {
  if (g.rules !== 'chess' || !g.pgn) return null;
  const result: PgnResult = g.white.result === 'win' ? '1-0' : g.black.result === 'win' ? '0-1' : '1/2-1/2';
  return {
    source: 'chesscom',
    id: g.url.split('/').pop() ?? g.url,
    url: g.url,
    pgn: g.pgn,
    white: { name: g.white.username, rating: g.white.rating ?? null },
    black: { name: g.black.username, rating: g.black.rating ?? null },
    result,
    playedAt: g.end_time * 1000,
    speed: g.time_class,
    timeControl: g.time_control,
  };
}

/**
 * Chess.com's bot protection sometimes blocks requests from browsers, so logged-in users go
 * through our API (`/api/chesscom/...`, same paths); logged-out users try Chess.com directly.
 */
export function chesscomUrl(url: string, viaServer: boolean): string {
  return viaServer ? url.replace('https://api.chess.com/pub/', '/api/chesscom/') : url;
}

async function chesscomRequest(url: string, viaServer: boolean, signal: AbortSignal | undefined, fetchFn: Fetch) {
  try {
    return await request(fetchFn, chesscomUrl(url, viaServer), { signal }, 'user_not_found');
  } catch (err) {
    if (!viaServer && err instanceof OnlineGamesError && err.code === 'unavailable') throw new OnlineGamesError('chesscom_blocked');
    throw err;
  }
}

/** Monthly archive URLs of a Chess.com player, newest first. */
export async function chesscomArchives(username: string, viaServer: boolean, signal?: AbortSignal, fetchFn: Fetch = fetch): Promise<string[]> {
  checkUsername(username, CHESSCOM_USERNAME_PATTERN);
  const url = `https://api.chess.com/pub/player/${encodeURIComponent(username.trim().toLowerCase())}/games/archives`;
  const res = await chesscomRequest(url, viaServer, signal, fetchFn);
  const { archives } = (await res.json()) as { archives: string[] };
  return [...archives].reverse();
}

/**
 * Games of one Chess.com monthly archive, newest first, and when Chess.com last rebuilt it (ms):
 * it does that only now and then (seen: every half hour), so a game that just ended may not be in it yet.
 */
export async function chesscomMonth(
  archiveUrl: string,
  viaServer: boolean,
  signal?: AbortSignal,
  fetchFn: Fetch = fetch,
): Promise<{ games: OnlineGame[]; updatedAt: number | null }> {
  const res = await chesscomRequest(archiveUrl, viaServer, signal, fetchFn);
  const { games } = (await res.json()) as { games: ChesscomGame[] };
  const updatedAt = Date.parse(res.headers.get('last-modified') ?? '');
  return {
    games: games
      .map(fromChesscom)
      .filter((g): g is OnlineGame => g !== null)
      .sort((a, b) => b.playedAt - a.playedAt),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : null,
  };
}

// ---- Lichess ----------------------------------------------------------------

interface LichessPlayer {
  user?: { name: string };
  aiLevel?: number;
  rating?: number;
}

export interface LichessGame {
  id: string;
  variant: string;
  speed: string;
  createdAt: number;
  lastMoveAt?: number;
  status: string;
  winner?: 'white' | 'black';
  clock?: { initial: number; increment: number };
  daysPerTurn?: number;
  players: { white: LichessPlayer; black: LichessPlayer };
  pgn?: string;
}

const lichessName = (p: LichessPlayer) => p.user?.name ?? (p.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous');
const UNFINISHED = new Set(['created', 'started']);

export function fromLichess(g: LichessGame): OnlineGame | null {
  if ((g.variant !== 'standard' && g.variant !== 'fromPosition') || !g.pgn) return null;
  const result: PgnResult = UNFINISHED.has(g.status) ? '*' : g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2';
  const timeControl = g.clock ? `${g.clock.initial}+${g.clock.increment}` : g.daysPerTurn ? `1/${g.daysPerTurn * 86400}` : '-';
  return {
    source: 'lichess',
    id: g.id,
    url: `https://lichess.org/${g.id}`,
    pgn: g.pgn,
    white: { name: lichessName(g.players.white), rating: g.players.white.rating ?? null },
    black: { name: lichessName(g.players.black), rating: g.players.black.rating ?? null },
    result,
    playedAt: g.lastMoveAt ?? g.createdAt,
    speed: g.speed,
    timeControl,
  };
}

/** Recent Lichess games of a player, newest first; `until` (ms) pages back in time. */
export async function lichessGames(
  username: string,
  options: { max?: number; until?: number; signal?: AbortSignal } = {},
  fetchFn: Fetch = fetch,
): Promise<{ games: OnlineGame[]; oldest: number | null; more: boolean }> {
  checkUsername(username, LICHESS_USERNAME_PATTERN);
  const max = options.max ?? 30;
  const params = new URLSearchParams({ max: String(max), pgnInJson: 'true', clocks: 'true', opening: 'false' });
  if (options.until) params.set('until', String(options.until));
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(username.trim())}?${params}`;
  const res = await request(fetchFn, url, { signal: options.signal, headers: { accept: 'application/x-ndjson' } }, 'user_not_found');
  const raw = (await res.text())
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as LichessGame);
  return {
    games: raw.map(fromLichess).filter((g): g is OnlineGame => g !== null),
    oldest: raw.length ? Math.min(...raw.map((g) => g.createdAt)) : null,
    more: raw.length === max,
  };
}

/** Game id from a Lichess link: lichess.org/abcdEFGH, …/abcdEFGHwxyz (player link), …/abcdEFGH/black. */
export function parseLichessGameId(input: string): string | null {
  const m = /lichess\.org\/(?:game\/export\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:[/?#]|$)/.exec(input.trim());
  return m ? m[1]! : null;
}

export async function lichessGame(id: string, signal?: AbortSignal, fetchFn: Fetch = fetch): Promise<OnlineGame> {
  const res = await request(fetchFn, `https://lichess.org/game/export/${id}?pgnInJson=true&clocks=true`, { signal, headers: { accept: 'application/json' } }, 'game_not_found');
  const game = fromLichess((await res.json()) as LichessGame);
  if (!game) throw new OnlineGamesError('game_not_found');
  return game;
}

export const isChesscomGameLink = (input: string) => /chess\.com\/(?:[a-z]{2}\/)?(?:game|analysis|live)/i.test(input);
