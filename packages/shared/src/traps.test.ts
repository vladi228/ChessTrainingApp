import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { TRAPS, trapMoves } from './traps';

describe('traps', () => {
  it('have unique ids', () => {
    expect(new Set(TRAPS.map((t) => t.id)).size).toBe(TRAPS.length);
  });

  for (const trap of TRAPS) {
    it(`${trap.id}: legal line; the victim errs, the trapper moves last`, () => {
      const chess = new Chess();
      for (const san of trapMoves(trap)) chess.move(san);
      const moves = chess.history({ verbose: true });
      const sideOf = (ply: number) => moves[ply]!.color;
      expect(sideOf(trap.mistake)).not.toBe(trap.side[0]);
      expect(sideOf(moves.length - 1)).toBe(trap.side[0]);
      expect(trap.name.en && trap.name.ru && trap.idea.en && trap.idea.ru).toBeTruthy();
    });
  }
});
