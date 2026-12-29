import { describe, expect, it } from 'vitest';
import { gameOverResult, isSafeFen, isUciMove, SearchCollector, searchCommands } from './engine';
import { parseInfoLine } from './uci';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('isSafeFen / isUciMove', () => {
  it('accepts real positions and moves', () => {
    expect(isSafeFen(START)).toBe(true);
    expect(isSafeFen('8/8/8/8/8/8/8/K6k b - - 12 80')).toBe(true);
    expect(isSafeFen('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3')).toBe(true);
    expect(isUciMove('e2e4')).toBe(true);
    expect(isUciMove('a7a8q')).toBe(true);
  });

  it('rejects anything that could add a UCI command', () => {
    expect(isSafeFen(`${START}\nsetoption name Threads value 64`)).toBe(false);
    expect(isSafeFen(`${START} moves e2e4`)).toBe(false);
    expect(isSafeFen('startpos')).toBe(false);
    expect(isUciMove('e2e4\nquit')).toBe(false);
    expect(isUciMove('e2e4 ')).toBe(false);
  });
});

describe('searchCommands', () => {
  it('sends the game history when there is one', () => {
    expect(searchCommands({ fen: 'x', startFen: START, moves: ['e2e4', 'e7e5'], depth: 18, movetime: 20000 })).toEqual([
      `position fen ${START} moves e2e4 e7e5`,
      'go depth 18 movetime 20000',
    ]);
    expect(searchCommands({ fen: START, depth: 12, searchmoves: ['d2d4', 'c2c4'] })).toEqual([`position fen ${START}`, 'go depth 12 searchmoves d2d4 c2c4']);
  });
});

describe('SearchCollector', () => {
  it('keeps the last exact score of both lines, from White’s point of view', () => {
    const c = SearchCollector.forFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    for (const line of [
      'info depth 10 multipv 1 score cp 20 pv e7e5',
      'info depth 10 multipv 2 score cp 5 pv c7c5',
      'info depth 11 multipv 1 score cp 30 pv e7e5',
      'info depth 11 multipv 1 score cp 90 lowerbound pv d7d5', // bound after an exact score of the same depth
    ]) {
      c.info(parseInfoLine(line)!);
    }
    // The bound at depth 11 (d7d5) is ignored, its line too.
    expect(c.result('e7e5')).toEqual({ score: { type: 'cp', value: -30 }, best: 'e7e5', second: { type: 'cp', value: -5 }, pv: ['e7e5'], depth: 11 });
  });
});

describe('gameOverResult', () => {
  it('knows mate and stalemate without searching', () => {
    expect(gameOverResult('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')?.score).toEqual({ type: 'mate', value: -1 });
    expect(gameOverResult('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')?.score).toEqual({ type: 'cp', value: 0 });
    expect(gameOverResult(START)).toBeNull();
  });
});
