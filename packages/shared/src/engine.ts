import { Chess } from 'chess.js';
import type { PositionEval } from './analysis';
import type { Color, Score } from './score';
import { toWhitePov } from './score';
import type { UciInfo } from './uci';

/** One position for an engine to search, as the review asks for it. */
export interface EngineSearch {
  fen: string;
  /** How the game reached `fen`: its start position and the UCI moves since (the engine sees repetitions). */
  startFen?: string;
  moves?: string[];
  depth: number;
  /** Also stop after this many milliseconds. */
  movetime?: number;
  /** Only consider these moves (UCI). */
  searchmoves?: string[];
}

/** An engine's answer: the evaluation (White's point of view), the best move and the depth reached. */
export interface EngineResult extends PositionEval {
  depth: number;
}

/** GET /api/engine: the server's engines. `slots` is 0 when there are none. */
export interface ServerEngineInfo {
  slots: number;
  name: string | null;
}

export const ENGINE_MAX_DEPTH = 30;
export const ENGINE_MAX_MOVETIME = 30_000;
/** Moves of one game (both sides). Longer games exist, but are not worth a server search. */
export const ENGINE_MAX_MOVES = 600;
/** Moves of the main line kept with a result (to show the best line or the refutation). */
export const PV_LENGTH = 12;

const FEN_RE = /^[1-8pnbrqkPNBRQK/]{15,71} [wb] (-|[KQkq]{1,4}) (-|[a-h][36]) \d{1,3} \d{1,4}$/;
const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/**
 * Strict checks for everything that ends up in a UCI command line. Whatever passes contains only
 * the characters of a FEN or a move: no line breaks, so it cannot add commands of its own.
 */
export function isSafeFen(fen: string): boolean {
  return FEN_RE.test(fen);
}

export function isUciMove(move: string): boolean {
  return UCI_MOVE_RE.test(move);
}

/** Checkmate or stalemate: the evaluation is known, there is nothing to search. */
export function gameOverResult(fen: string): EngineResult | null {
  const chess = new Chess(fen);
  // The side to move is mated; a mate score's sign says who wins.
  if (chess.isCheckmate()) return { score: { type: 'mate', value: chess.turn() === 'w' ? -1 : 1 }, best: null, second: null, depth: 0 };
  if (chess.isStalemate()) return { score: { type: 'cp', value: 0 }, best: null, second: null, depth: 0 };
  return null;
}

/** The UCI commands for one search (position + go). */
export function searchCommands(req: EngineSearch): string[] {
  const position =
    req.startFen && req.moves && req.moves.length > 0 ? `position fen ${req.startFen} moves ${req.moves.join(' ')}` : `position fen ${req.fen}`;
  let go = `go depth ${req.depth}`;
  if (req.movetime) go += ` movetime ${req.movetime}`;
  if (req.searchmoves?.length) go += ` searchmoves ${req.searchmoves.join(' ')}`;
  return [position, go];
}

/**
 * Collects a search's info lines (MultiPV 2) into its result: the last exact score of each line is
 * kept; a bound only replaces an older or shallower result.
 */
export class SearchCollector {
  private readonly last = new Map<number, { score: Score; depth: number; exact: boolean }>();
  private pv: string[] = [];

  constructor(private readonly sideToMove: Color) {}

  static forFen(fen: string): SearchCollector {
    return new SearchCollector(fen.split(' ')[1] === 'b' ? 'b' : 'w');
  }

  info(info: UciInfo): void {
    if (info.multipv > 2 || !info.score) return;
    const prev = this.last.get(info.multipv);
    if (info.bound && prev?.exact && prev.depth >= info.depth) return;
    this.last.set(info.multipv, { score: toWhitePov(info.score, this.sideToMove), depth: info.depth, exact: !info.bound });
    if (info.multipv === 1 && info.pv.length > 0) this.pv = info.pv.slice(0, PV_LENGTH);
  }

  result(best: string | null): EngineResult {
    const main = this.last.get(1);
    // The main line belongs to the best move only if Stockfish's final answer agrees with it.
    const pv = best && this.pv[0] === best ? this.pv : best ? [best] : [];
    return { score: main?.score ?? { type: 'cp', value: 0 }, best, second: this.last.get(2)?.score ?? null, pv, depth: main?.depth ?? 0 };
  }
}
