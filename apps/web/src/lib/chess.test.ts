import { describe, expect, it } from 'vitest';
import { moveNumberLabel, pvToSan, START_FEN } from './chess';

describe('pvToSan', () => {
  it('converts a line', () => expect(pvToSan(START_FEN, ['e2e4', 'e7e5', 'g1f3'])).toEqual(['e4', 'e5', 'Nf3']));
  it('stops at an illegal move', () => expect(pvToSan(START_FEN, ['e2e4', 'e2e4'])).toEqual(['e4']));
  it('handles promotion', () => expect(pvToSan('8/P7/8/8/8/8/8/k6K w - - 0 1', ['a7a8q'])).toEqual(['a8=Q+']));
});

describe('moveNumberLabel', () => {
  it('numbers white moves', () => {
    expect(moveNumberLabel(START_FEN, 0)).toBe('1.');
    expect(moveNumberLabel(START_FEN, 1)).toBeNull();
    expect(moveNumberLabel(START_FEN, 2)).toBe('2.');
  });
  it('uses "..." when black starts', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(moveNumberLabel(fen, 0)).toBe('1...');
    expect(moveNumberLabel(fen, 1)).toBe('2.');
  });
});
