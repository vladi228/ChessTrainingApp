import type { OpeningBook } from '@chess/shared';
import { Chess } from 'chess.js';
import type { NewGame } from '../db/schema';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
const TIME_CLASSES = new Set(['bullet', 'blitz', 'rapid', 'daily']);

export interface ChesscomPlayer {
  username: string;
  rating?: number;
  result: string;
}

/** The fields we use from https://api.chess.com/pub/player/{user}/games/{yyyy}/{mm}. */
export interface ChesscomGame {
  url: string;
  pgn?: string;
  time_control: string;
  time_class: string;
  end_time: number;
  rated: boolean;
  rules: string;
  initial_setup?: string;
  accuracies?: { white?: number; black?: number };
  white: ChesscomPlayer;
  black: ChesscomPlayer;
}

/** Remaining time in ms after each ply, from `{[%clk 0:02:57.6]}` comments; null if missing or incomplete. */
export function parseClocks(pgn: string, plies: number): number[] | null {
  const clocks = [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map(
    ([, h, m, s]) => Math.round(((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000),
  );
  return clocks.length === plies && plies > 0 ? clocks : null;
}

/** Converts one Chess.com game into a row, or null if we skip it (variants, custom start, no moves). */
export function gameFromChesscom(g: ChesscomGame, myUsername: string, userId: string, book: OpeningBook): NewGame | null {
  if (g.rules !== 'chess' || !g.pgn || !TIME_CLASSES.has(g.time_class)) return null;
  if (g.initial_setup && g.initial_setup !== START_FEN) return null;

  const me = myUsername.toLowerCase();
  const myColor = g.white.username.toLowerCase() === me ? 'white' : g.black.username.toLowerCase() === me ? 'black' : null;
  if (!myColor) return null;

  const chess = new Chess();
  try {
    chess.loadPgn(g.pgn);
  } catch {
    return null;
  }
  const history = chess.history({ verbose: true });
  if (history.length === 0) return null;

  const fens = [history[0]!.before, ...history.map((m) => m.after)];
  const { opening } = book.classify(fens);

  const mine = myColor === 'white' ? g.white : g.black;
  const theirs = myColor === 'white' ? g.black : g.white;
  const result = mine.result === 'win' ? 'win' : DRAW_CODES.has(mine.result) ? 'draw' : 'loss';

  return {
    userId,
    url: g.url,
    pgn: g.pgn,
    playedAt: new Date(g.end_time * 1000),
    timeClass: g.time_class as NewGame['timeClass'],
    timeControl: g.time_control,
    rated: g.rated,
    whiteName: g.white.username,
    whiteRating: g.white.rating ?? null,
    blackName: g.black.username,
    blackRating: g.black.rating ?? null,
    myColor,
    result,
    resultReason: result === 'win' ? theirs.result : mine.result,
    plies: history.length,
    clocks: parseClocks(g.pgn, history.length),
    eco: opening?.eco ?? null,
    opening: opening?.name ?? null,
    chesscomAccuracyWhite: g.accuracies?.white ?? null,
    chesscomAccuracyBlack: g.accuracies?.black ?? null,
  };
}
