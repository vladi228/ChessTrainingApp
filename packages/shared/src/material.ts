// Material and exchanges, for spotting sacrifices ("brilliant" moves).
import { Chess, type Move, type Square } from 'chess.js';

export const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * Static exchange evaluation: how much the side to move wins by starting a capture sequence on
 * `square` (each side recaptures with its least valuable piece and may stop at any time).
 */
export function exchangeGain(chess: Chess, square: Square): number {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured && !m.isEnPassant());
  if (captures.length === 0) return 0;
  const cheapest = captures.reduce((a, b) => (PIECE_VALUES[a.piece]! <= PIECE_VALUES[b.piece]! ? a : b));
  chess.move(cheapest);
  const promotion = cheapest.promotion ? PIECE_VALUES[cheapest.promotion]! - 1 : 0;
  const gain = PIECE_VALUES[cheapest.captured!]! + promotion - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/**
 * Material (in pawns) the mover gives up with this move: what the opponent can win on the
 * destination square, minus what the move captured. 0 or less = no sacrifice.
 */
export function sacrificedMaterial(fenBefore: string, uci: string): number {
  const chess = new Chess(fenBefore);
  let move: Move;
  try {
    move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return 0;
  }
  if (chess.isCheckmate()) return 0;
  const captured = move.captured ? PIECE_VALUES[move.captured]! : 0;
  return exchangeGain(chess, move.to) - captured;
}
