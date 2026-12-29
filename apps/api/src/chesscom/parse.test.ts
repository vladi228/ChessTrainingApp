import { OpeningBook } from '@chess/shared';
import openingData from '@chess/shared/openings-data';
import { describe, expect, it } from 'vitest';
import { makeGame } from '../../test/chesscom-fixtures';
import { isSettledMonth } from './importer';
import { gameFromChesscom } from './parse';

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

describe('isSettledMonth', () => {
  const url = (m: string) => `https://api.chess.com/pub/player/x/games/${m}`;
  it('is final only once the month has been over for 3 days', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(isSettledMonth(url('2026/11'), now)).toBe(true);
    expect(isSettledMonth(url('2025/12'), now)).toBe(true);
    expect(isSettledMonth(url('2026/12'), now)).toBe(false);
    // Right after the month ends, Chess.com's copy may still miss its last games.
    expect(isSettledMonth(url('2026/11'), new Date('2026-12-01T00:10:00Z'))).toBe(false);
    expect(isSettledMonth(url('2026/11'), new Date('2026-12-03T23:59:00Z'))).toBe(false);
    expect(isSettledMonth(url('2026/11'), new Date('2026-12-04T00:00:00Z'))).toBe(true);
    expect(isSettledMonth(url('2026/12'), new Date('2027-01-05T00:00:00Z'))).toBe(true);
  });
});
