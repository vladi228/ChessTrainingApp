import type { Key } from '@lichess-org/chessground/types';
import { Chess, type Square } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function parseUci(uci: string): { from: Square; to: Square; promotion?: string } {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: uci.length > 4 ? uci.slice(4, 5) : undefined,
  };
}

/** Legal moves in chessground's format: from-square -> list of to-squares. */
export function legalDests(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from);
    if (list) list.push(m.to);
    else dests.set(m.from, [m.to]);
  }
  return dests;
}

/** Converts an engine line (UCI moves) to SAN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: string[], max = 14): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      out.push(chess.move(parseUci(uci)).san);
    } catch {
      break;
    }
  }
  return out;
}

/** "1. e4 e5 2. Nf3" style move number prefix for the n-th move of a line. */
export function moveNumberLabel(fen: string, index: number): string | null {
  const [, turn, , , , fullmove] = fen.split(' ');
  const whiteToMove = turn !== 'b';
  const ply = index + (whiteToMove ? 0 : 1);
  const number = Number(fullmove || 1) + Math.floor(ply / 2);
  if (ply % 2 === 0) return `${number}.`;
  return index === 0 ? `${number}...` : null;
}

export function isValidFen(fen: string): boolean {
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}
