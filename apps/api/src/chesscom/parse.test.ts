import { OpeningBook } from '@chess/shared';
import openingData from '@chess/shared/openings-data';
import { describe, expect, it } from 'vitest';
import { makeGame } from '../../test/chesscom-fixtures';
import { isPastMonth } from './importer';
import { gameFromChesscom, parseClocks } from './parse';

const book = new OpeningBook(openingData);
const SICILIAN = ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3'];

describe('gameFromChesscom', () => {
  it('maps a game from my point of view', () => {
    const g = makeGame({ sans: SICILIAN, white: 'opponent_b', black: 'TestPlayer', whiteResult: 'win', blackResult: 'resigned' });
    const row = gameFromChesscom(g, 'testplayer', 'user-1', book)!;
    expect(row).toMatchObject({
      myColor: 'black',
      result: 'loss',
      resultReason: 'resigned',
      plies: 11,
      timeClass: 'blitz',
      eco: 'B90',
      opening: 'Sicilian Defense: Najdorf Variation, English Attack',
    });
    expect(row.clocks).toHaveLength(11);
    expect(row.clocks![0]).toBe(180_000);
  });

  it('detects draws and wins', () => {
    const draw = makeGame({ sans: ['e4', 'e5'], whiteResult: 'agreed', blackResult: 'agreed' });
    expect(gameFromChesscom(draw, 'TestPlayer', 'u', book)!.result).toBe('draw');
    const win = makeGame({ sans: ['e4', 'e5'], whiteResult: 'win', blackResult: 'timeout' });
    expect(gameFromChesscom(win, 'TestPlayer', 'u', book)).toMatchObject({ result: 'win', resultReason: 'timeout' });
  });

  it('skips variants, games without moves and games of other players', () => {
    expect(gameFromChesscom(makeGame({ sans: ['e4'], rules: 'chess960' }), 'TestPlayer', 'u', book)).toBeNull();
    expect(gameFromChesscom(makeGame({ sans: [] }), 'TestPlayer', 'u', book)).toBeNull();
    expect(gameFromChesscom(makeGame({ sans: ['e4'] }), 'someone_else', 'u', book)).toBeNull();
  });
});

describe('parseClocks', () => {
  it('reads [%clk] comments', () => {
    expect(parseClocks('1. e4 {[%clk 0:02:59.9]} 1... e5 {[%clk 1:00:00]}', 2)).toEqual([179_900, 3_600_000]);
  });
  it('returns null when clocks are missing or incomplete', () => {
    expect(parseClocks('1. e4 1... e5', 2)).toBeNull();
    expect(parseClocks('1. e4 {[%clk 0:02:59.9]} 1... e5', 2)).toBeNull();
  });
});

describe('isPastMonth', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  it('compares with the current UTC month', () => {
    expect(isPastMonth('https://api.chess.com/pub/player/x/games/2026/11', now)).toBe(true);
    expect(isPastMonth('https://api.chess.com/pub/player/x/games/2025/12', now)).toBe(true);
    expect(isPastMonth('https://api.chess.com/pub/player/x/games/2026/12', now)).toBe(false);
  });
});
