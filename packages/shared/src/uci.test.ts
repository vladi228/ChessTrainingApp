import { describe, expect, it } from 'vitest';
import { parseBestMove, parseInfoLine } from './uci';

describe('parseInfoLine', () => {
  it('parses a full info line', () => {
    const info = parseInfoLine(
      'info depth 22 seldepth 30 multipv 2 score cp -35 nodes 1234567 nps 987654 hashfull 120 tbhits 0 time 1250 pv e7e5 g1f3 b8c6',
    );
    expect(info).toEqual({
      depth: 22,
      seldepth: 30,
      multipv: 2,
      score: { type: 'cp', value: -35 },
      nodes: 1234567,
      nps: 987654,
      hashfull: 120,
      timeMs: 1250,
      pv: ['e7e5', 'g1f3', 'b8c6'],
    });
  });

  it('parses mate scores and bounds', () => {
    const info = parseInfoLine('info depth 10 score mate -3 upperbound nodes 10 pv h7h8');
    expect(info?.score).toEqual({ type: 'mate', value: -3 });
    expect(info?.bound).toBe('upper');
    expect(info?.multipv).toBe(1);
  });

  it('ignores info strings and non-info lines', () => {
    expect(parseInfoLine('info string NNUE evaluation using nn-1234.nnue')).toBeNull();
    expect(parseInfoLine('readyok')).toBeNull();
  });

  it('keeps currmove lines without score', () => {
    const info = parseInfoLine('info depth 5 currmove e2e4 currmovenumber 1');
    expect(info?.depth).toBe(5);
    expect(info?.score).toBeUndefined();
  });
});

describe('parseBestMove', () => {
  it('parses a move', () => expect(parseBestMove('bestmove e2e4 ponder e7e5')).toEqual({ move: 'e2e4' }));
  it('handles no legal move', () => expect(parseBestMove('bestmove (none)')).toEqual({ move: null }));
  it('ignores other lines', () => expect(parseBestMove('info depth 1')).toBeNull());
});
