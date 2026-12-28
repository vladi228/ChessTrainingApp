import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { buildGameAnalysis, classify, type PositionEval, reviewGame } from './analysis';
import { parseClocks } from './pgn';

const cp = (value: number, best: string | null = 'e2e4'): PositionEval => ({ score: { type: 'cp', value }, best });

const fensOf = (start: string, ucis: string[]) => {
  const chess = new Chess(start);
  return [chess.fen(), ...ucis.map((u) => (chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), chess.fen()))];
};

describe('classify', () => {
  it('uses book first, then best, then the loss thresholds', () => {
    expect(classify(30, false, true)).toBe('book');
    expect(classify(3, true, false)).toBe('best');
    expect(classify(0.5, false, false)).toBe('best');
    expect(classify(3, false, false)).toBe('excellent');
    expect(classify(6, false, false)).toBe('good');
    expect(classify(10, false, false)).toBe('inaccuracy');
    expect(classify(15, false, false)).toBe('mistake');
    expect(classify(40, false, false)).toBe('blunder');
  });

  it('has special rules for mate scores', () => {
    const mate = (value: number) => ({ type: 'mate' as const, value });
    const c = (value: number) => ({ type: 'cp' as const, value });
    expect(classify(0, false, false, mate(3), mate(2))).toBe('best'); // one move closer
    expect(classify(0, false, false, mate(3), mate(5))).toBe('good'); // slower mate
    expect(classify(100, false, false, mate(3), mate(-2))).toBe('blunder'); // winning mate → getting mated
    expect(classify(0, false, false, mate(-3), mate(-3), true)).toBe('best'); // longest defence
    expect(classify(5, false, false, mate(4), c(900))).toBe('excellent'); // let the mate go, still crushing
    expect(classify(40, false, false, mate(4), c(100))).toBe('mistake');
    expect(classify(0, false, false, c(300), mate(2))).toBe('best'); // found a mate
    expect(classify(70, false, false, c(0), mate(-1))).toBe('blunder'); // walked into mate in 1
    // Black's point of view
    expect(classify(0, false, false, mate(-3), mate(-2), false)).toBe('best');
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

  it('grades letting a mate go by the advantage that is left', () => {
    const evals = [{ score: { type: 'mate' as const, value: 5 }, best: 'd1h5' }, cp(900, 'a7a6')];
    expect(reviewGame(evals, [{ uci: 'd1d2', book: false }]).moves[0]!.classification).toBe('excellent');
  });

  it('never charges the engine\'s best move (noisy evaluations)', () => {
    const review = reviewGame([cp(500, 'e2e4'), cp(100, 'e7e5')], [{ uci: 'e2e4', book: false }]);
    expect(review.moves[0]).toMatchObject({ classification: 'best', winLoss: 0, accuracy: 100 });
  });

  it('game accuracy is the plain mean of the move accuracies', () => {
    const review = reviewGame([cp(0, 'e2e4'), cp(0, 'e7e5'), cp(0, 'g1f3'), cp(-200, 'a7a6'), cp(-200, 'b8c6')], [
      { uci: 'e2e4', book: false },
      { uci: 'e7e5', book: false },
      { uci: 'd2d4', book: false },
      { uci: 'b8c6', book: false },
    ]);
    const white = review.moves.filter((_, i) => i % 2 === 0).map((m) => m.accuracy);
    expect(review.accuracy.white).toBeCloseTo((white[0]! + white[1]!) / 2);
  });
});

describe('buildGameAnalysis', () => {
  it('produces the API shape with colors, best moves and book flags', () => {
    const a = buildGameAnalysis({
      fens: fensOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'f7f6']),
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

describe('special labels', () => {

  it('brilliant: a best move that leaves a piece to be taken', () => {
    // White plays Bxh7+ (Greek gift): the bishop can be taken by the king.
    const start = 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R2QK2R w KQ - 0 1';
    const fens = fensOf(start, ['d3h7']);
    const evals = [cp(150, 'd3h7'), cp(180, 'g8h7')];
    const review = reviewGame(evals, [{ uci: 'd3h7', book: false }], true, fens);
    expect(review.moves[0]!.classification).toBe('brilliant');
  });

  it('not brilliant when already completely winning, or for an equal trade', () => {
    const start = 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R2QK2R w KQ - 0 1';
    const fens = fensOf(start, ['d3h7']);
    expect(reviewGame([cp(900, 'd3h7'), cp(900, 'g8h7')], [{ uci: 'd3h7', book: false }], true, fens).moves[0]!.classification).toBe('best');
    // Queen trade on d8: material is won back, no sacrifice.
    const trade = 'rnbqkbnr/ppp2ppp/8/3pp3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3';
    const tf = fensOf(trade, ['d4e5', 'd5e4', 'd1d8', 'e8d8']);
    const r = reviewGame([cp(20, 'd4e5'), cp(20, 'd5e4'), cp(20, 'd1d8'), cp(20, 'e8d8'), cp(20, 'b1c3')], tf.slice(1).map((_, i) => ({ uci: ['d4e5', 'd5e4', 'd1d8', 'e8d8'][i]!, book: false })), true, tf);
    expect(r.moves[2]!.classification).toBe('best');
  });

  it('great: the only good move', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const fens = fensOf(start, ['e2e4']);
    const evals: PositionEval[] = [{ score: { type: 'cp', value: 30 }, best: 'e2e4', second: { type: 'cp', value: -300 } }, cp(30, 'e7e5')];
    expect(reviewGame(evals, [{ uci: 'e2e4', book: false }], true, fens).moves[0]!.classification).toBe('great');
    // Without a big gap it's just the best move.
    evals[0]!.second = { type: 'cp', value: 0 };
    expect(reviewGame(evals, [{ uci: 'e2e4', book: false }], true, fens).moves[0]!.classification).toBe('best');
  });

  it('a mate in one is just the best move', () => {
    // Scholar's mate: Qxf7# (only move that mates; alternatives are much worse)
    const start = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const fens = fensOf(start, ['h5f7']);
    const evals: PositionEval[] = [{ score: { type: 'mate', value: 1 }, best: 'h5f7', second: { type: 'cp', value: 50 } }, { score: { type: 'mate', value: -1 }, best: null }];
    expect(reviewGame(evals, [{ uci: 'h5f7', book: false }], true, fens).moves[0]!.classification).toBe('best');
  });

  it('great is not given for recaptures', () => {
    const start = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const ucis = ['e4d5', 'd8d5'];
    const fens = fensOf(start, ucis);
    const evals: PositionEval[] = [cp(30, 'e4d5'), { score: { type: 'cp', value: 120 }, best: 'd8d5', second: { type: 'cp', value: 400 } }, cp(30, 'b1c3')];
    expect(reviewGame(evals, ucis.map((uci) => ({ uci, book: false })), true, fens).moves[1]!.classification).toBe('best');
  });

  it("miss: not punishing the opponent's blunder", () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const ucis = ['e2e4', 'd7d5', 'g1f3'];
    const fens = fensOf(start, ucis);
    // Black blunders (0 → +400), White gives much of it back (+400 → +200).
    const evals = [cp(0, 'e2e4'), cp(0, 'e7e5'), cp(400, 'e4d5'), cp(200, 'd5e4')];
    const r = reviewGame(evals, ucis.map((uci) => ({ uci, book: false })), true, fens);
    expect(r.moves.map((m) => m.classification)).toEqual(['best', 'blunder', 'miss']);
    // Playing the engine's best move is never a miss (even when shallow evaluations disagree).
    const bestReply = [cp(0, 'e2e4'), cp(0, 'e7e5'), cp(400, 'g1f3'), cp(200, 'd5e4')];
    expect(reviewGame(bestReply, ucis.map((uci) => ({ uci, book: false })), true, fens).moves[2]!.classification).not.toBe('miss');
  });
});
