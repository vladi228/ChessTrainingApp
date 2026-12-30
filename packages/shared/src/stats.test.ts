import { describe, expect, it } from 'vitest';
import { baseSeconds, type MoveStats, movePhase, pressureThresholdMs, type Stats, workOn } from './stats';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('movePhase', () => {
  it('divides a game like Lichess', () => {
    expect(movePhase(START, 1)).toBe('opening');
    expect(movePhase(START, 31)).toBe('middlegame'); // after move 15
    // Castled and developed: the back ranks thin out.
    expect(movePhase('r4rk1/ppp2ppp/2n2n2/3pp3/3PP3/2N2N2/PPP2PPP/R4RK1 w - - 0 10', 19)).toBe('middlegame');
    // Rook and minor piece each: 4 pieces.
    expect(movePhase('6k1/5ppp/8/8/3n4/8/r4PPP/R2B2K1 w - - 0 40', 80)).toBe('endgame');
  });

  it('knows time controls', () => {
    expect(baseSeconds('180+2')).toBe(180);
    expect(baseSeconds('1/86400')).toBeNull();
    expect(pressureThresholdMs('60')).toBe(9000);
    expect(pressureThresholdMs('600+5')).toBe(30_000);
  });
});

const moves = (n: number, blunders = 0, accuracy: number | null = 90): MoveStats => ({ moves: n, accuracy, inaccuracies: 0, mistakes: 0, blunders });
const base: Stats = {
  games: 100,
  reviewed: 40,
  results: { white: { win: 25, draw: 5, loss: 20 }, black: { win: 20, draw: 5, loss: 25 } },
  accuracy: 85,
  perGame: { inaccuracies: 2, mistakes: 1, blunders: 0.5 },
  byTimeClass: [],
  accuracyHistory: [],
  bucket: 'month',
  ratingHistory: [],
  phases: [
    { phase: 'opening', ...moves(500, 2, 92) },
    { phase: 'middlegame', ...moves(800, 10, 88) },
    { phase: 'endgame', ...moves(300, 8, 80) },
  ],
  pressure: { normal: moves(1400, 10), pressure: moves(200, 10) },
  endings: [
    { result: 'loss', reason: 'resigned', count: 30 },
    { result: 'loss', reason: 'timeout', count: 15 },
  ],
  advantage: { games: 20, won: 14, missedCount: 6, missed: [] },
  openings: [
    { name: 'Sicilian Defense', color: 'black', games: 12, results: { win: 2, draw: 1, loss: 9 }, reviewed: 3, accuracy: 80 },
    { name: 'Italian Game', color: 'white', games: 30, results: { win: 20, draw: 2, loss: 8 }, reviewed: 10, accuracy: 88 },
  ],
};

describe('workOn', () => {
  it('names the biggest weaknesses first', () => {
    const advice = workOn(base, 6);
    expect(advice.map((a) => a.kind)).toEqual(expect.arrayContaining(['phase', 'pressure', 'timeouts', 'opening', 'missedWins']));
    expect(advice.find((a) => a.kind === 'phase')).toMatchObject({ phase: 'endgame', best: 'opening' });
    expect(advice.find((a) => a.kind === 'opening')).toMatchObject({ name: 'Sicilian Defense', color: 'black' });
    // Pressure: 5% vs 0.7% of moves are blunders, about 7 times as often: the strongest signal.
    expect(advice[0]!.kind).toBe('pressure');
    expect(workOn(base)).toHaveLength(3);
  });

  it('says nothing without enough data', () => {
    const few: Stats = {
      ...base,
      reviewed: 2,
      phases: base.phases.map((p) => ({ ...p, moves: 20 })),
      pressure: { normal: moves(30), pressure: moves(5, 3) },
      endings: [{ result: 'loss', reason: 'timeout', count: 3 }],
      advantage: { games: 2, won: 0, missedCount: 2, missed: [] },
      openings: base.openings.map((o) => ({ ...o, games: 3 })),
    };
    expect(workOn(few)).toEqual([]);
  });
});
