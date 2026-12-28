import { buildGameAnalysis, type GameAnalysis, parseClocks, type PositionEval } from '@chess/shared';
import { Chess } from 'chess.js';
import type { GameMeta } from '../features/analysis/gameStore';
import type { ReviewSubject } from '../features/games/Review';
import { loadOpeningBook } from './openings';

// Reviews of games that aren't stored on the server (loaded from Lichess/Chess.com, pasted, played
// on the board). The game travels in sessionStorage (survives a reload); finished reviews are
// cached in localStorage so reopening the same game doesn't analyse it again.

const GAME_KEY = 'chess-trainer:review-game';
const CACHE_KEY = 'chess-trainer:reviews';
const CACHE_SIZE = 30;

export interface BoardGame {
  startFen: string;
  plies: { san: string; uci: string }[];
  meta: GameMeta | null;
  orientation: 'white' | 'black';
}

const urlLabel = (url: string | null) => (url?.includes('lichess.org') ? 'Lichess' : url?.includes('chess.com') ? 'Chess.com' : null);

/** PGN for the moves on the board: the original game's PGN if the moves are unchanged (keeps clocks). */
export function boardPgn(game: BoardGame): string {
  if (game.meta?.pgn) {
    try {
      const original = new Chess();
      original.loadPgn(game.meta.pgn);
      const ucis = original.history({ verbose: true }).map((m) => m.lan);
      if (ucis.length === game.plies.length && ucis.every((u, i) => u === game.plies[i]!.uci)) return game.meta.pgn;
    } catch {
      // fall through and rebuild
    }
  }
  const chess = new Chess(game.startFen);
  for (const p of game.plies) chess.move(p.san);
  if (game.meta) {
    chess.setHeader('White', game.meta.white.name);
    chess.setHeader('Black', game.meta.black.name);
  }
  if (game.meta?.result && game.plies.length === game.meta.plies) chess.setHeader('Result', game.meta.result);
  return chess.pgn();
}

export function subjectFromBoard(game: BoardGame, headline: (result: string) => string): ReviewSubject {
  const pgn = boardPgn(game);
  const unchanged = pgn === game.meta?.pgn;
  const result = unchanged && game.meta ? game.meta.result : '*';
  return {
    pgn,
    white: game.meta?.white ?? { name: 'White', rating: null },
    black: game.meta?.black ?? { name: 'Black', rating: null },
    orientation: game.orientation,
    you: null,
    headline: headline(result),
    details: null,
    reason: null,
    url: game.meta?.url ?? null,
    urlLabel: urlLabel(game.meta?.url ?? null),
    clocks: unchanged ? parseClocks(pgn, game.plies.length) : null,
    externalAccuracy: null,
    result,
  };
}

export function saveReviewSubject(subject: ReviewSubject) {
  sessionStorage.setItem(GAME_KEY, JSON.stringify(subject));
}

export function loadReviewSubject(): ReviewSubject | null {
  try {
    const raw = sessionStorage.getItem(GAME_KEY);
    return raw ? (JSON.parse(raw) as ReviewSubject) : null;
  } catch {
    return null;
  }
}

/** Cache key: the moves, not the headers (same game from another source = same review). */
function cacheKey(pgn: string): string {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const history = chess.history({ verbose: true });
  return [history[0]?.before ?? chess.fen(), ...history.map((m) => m.lan)].join(' ');
}

type Cache = { key: string; analysis: GameAnalysis }[];
const readCache = (): Cache => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]') as Cache;
  } catch {
    return [];
  }
};

export function cachedReview(pgn: string): GameAnalysis | null {
  const key = cacheKey(pgn);
  return readCache().find((e) => e.key === key)?.analysis ?? null;
}

/** Builds the review in the browser (same code as the server) and caches it. */
export async function reviewLocally(pgn: string, evals: PositionEval[], depth: number, engine: string): Promise<GameAnalysis> {
  const book = await loadOpeningBook();
  const chess = new Chess();
  chess.loadPgn(pgn);
  const history = chess.history({ verbose: true });
  const fens = [history[0]?.before ?? chess.fen(), ...history.map((m) => m.after)];
  const analysis = buildGameAnalysis({
    fens,
    moves: history.map((m) => ({ san: m.san, uci: m.lan })),
    book: book.classify(fens).book,
    evals,
    depth,
    engine,
  });
  const key = cacheKey(pgn);
  const cache = [{ key, analysis }, ...readCache().filter((e) => e.key !== key)].slice(0, CACHE_SIZE);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage full: the review still shows, it just isn't cached
  }
  return analysis;
}
