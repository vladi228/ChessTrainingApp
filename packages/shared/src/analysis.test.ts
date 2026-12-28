import { describe, expect, it } from 'vitest';
import { buildGameAnalysis, classify, type PositionEval, reviewGame } from './analysis';
import { parseClocks } from './pgn';

const cp = (value: number, best: string | null = 'e2e4'): PositionEval => ({ score: { type: 'cp', value }, best });

describe('classify', () => {
  it('uses book first, then best, then the loss thresholds', () => {
    expect(classify(30, false, true)).toBe('book');
    expect(classify(3, true, false)).toBe('best');
    expect(classify(1, false, false)).toBe('excellent');
    expect(classify(3, false, false)).toBe('good');
    expect(classify(7, false, false)).toBe('inaccuracy');
    expect(classify(15, false, false)).toBe('mistake');
    expect(classify(40, false, false)).toBe('blunder');
  });
});

describe('reviewGame', () => {
  it('requires one evaluation per position', () => {
    expect(() => reviewGame([cp(0)], [{ uci: 'e2e4', book: false }])).toThrow();
  });

  it('classifies a quiet game and a blunder from the right side', () => {
    // White plays the best move, Black blunders a piece, White keeps the advantage.
    const evals = [cp(20, 'e2e4'), cp(25, 'e7e5'), cp(350, 'g1f3'), cp(340, 'b8c6')];
    const moves = [
      { uci: 'e2e4', book: false },
      { uci: 'f7f6', book: false },
      { uci: 'g1f3', book: false },
    ];
    const review = reviewGame(evals, moves);
    expect(review.moves.map((m) => m.classification)).toEqual(['best', 'blunder', 'best']);
    expect(review.counts.black.blunder).toBe(1);
    expect(review.accuracy.white).toBeGreaterThan(95);
    expect(review.accuracy.black).toBeLessThan(40);
  });

  it('marks book moves', () => {
    const review = reviewGame([cp(20), cp(25), cp(20)], [
      { uci: 'e2e4', book: true },
      { uci: 'e7e5', book: true },
    ]);
    expect(review.moves.every((m) => m.classification === 'book')).toBe(true);
    expect(review.accuracy.white).toBe(100);
  });

  it('handles games where Black moves first', () => {
    const review = reviewGame([cp(0, 'e7e5'), cp(-400, 'a2a3')], [{ uci: 'e7e5', book: false }], false);
    expect(review.moves[0]!.classification).toBe('best');
    expect(review.counts.black.best).toBe(1);
    expect(review.counts.white.best).toBe(0);
  });

  it('does not punish converting a mate into a winning position', () => {
    const evals = [{ score: { type: 'mate' as const, value: 5 }, best: 'd1h5' }, cp(900, 'a7a6')];
    const review = reviewGame(evals, [{ uci: 'd1d2', book: false }]);
    expect(review.moves[0]!.winLoss).toBeLessThan(2);
  });
});

describe('buildGameAnalysis', () => {
  it('produces the API shape with colors, best moves and book flags', () => {
    const a = buildGameAnalysis({
      fens: ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'x b', 'x w'],
      moves: [
        { san: 'e4', uci: 'e2e4' },
        { san: 'f6', uci: 'f7f6' },
      ],
      book: [false, true, false],
      evals: [cp(20, 'e2e4'), cp(25, 'e7e5'), cp(120, 'd2d4')],
      depth: 12,
      engine: 'test',
    });
    expect(a.moves.map((m) => [m.color, m.classification, m.bestBefore])).toEqual([
      ['white', 'book', 'e2e4'],
      ['black', 'inaccuracy', 'e7e5'],
    ]);
    expect(a.startBest).toBe('e2e4');
    expect(a.moves[1]!.evalAfter).toEqual({ type: 'cp', value: 120 });
  });
});

describe('parseClocks', () => {
  it('reads [%clk] comments, or null when incomplete', () => {
    expect(parseClocks('1. e4 {[%clk 0:02:59.9]} 1... e5 {[%clk 1:00:00]}', 2)).toEqual([179_900, 3_600_000]);
    expect(parseClocks('1. e4 {[%clk 0:02:59.9]} 1... e5', 2)).toBeNull();
  });
});
