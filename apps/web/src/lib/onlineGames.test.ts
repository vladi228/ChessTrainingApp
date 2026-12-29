import { describe, expect, it } from 'vitest';
import {
  chesscomArchives,
  chesscomMonth,
  fromLichess,
  isChesscomGameLink,
  type LichessGame,
  lichessGames,
  OnlineGamesError,
  outcomeFor,
  parseLichessGameId,
} from './onlineGames';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fakeFetch = (handler: (url: string) => Response) => (async (input: string | URL | Request) => handler(String(input))) as typeof fetch;

const PGN = '[Event "x"]\n\n1. e4 e5 1-0\n';
const lichess = (over: Partial<LichessGame> = {}): LichessGame => ({
  id: 'AbCd1234',
  variant: 'standard',
  speed: 'blitz',
  createdAt: 1_700_000_000_000,
  lastMoveAt: 1_700_000_300_000,
  status: 'resign',
  winner: 'black',
  clock: { initial: 180, increment: 2 },
  players: { white: { user: { name: 'PlayerA' }, rating: 1500 }, black: { user: { name: 'PlayerB' }, rating: 1600 } },
  pgn: PGN,
  ...over,
});

describe('parseLichessGameId', () => {
  it.each([
    ['https://lichess.org/AbCd1234', 'AbCd1234'],
    ['lichess.org/AbCd1234wxyz', 'AbCd1234'],
    ['https://lichess.org/AbCd1234/black', 'AbCd1234'],
    ['https://lichess.org/AbCd1234#32', 'AbCd1234'],
    ['https://lichess.org/game/export/AbCd1234', 'AbCd1234'],
  ])('%s', (input, id) => expect(parseLichessGameId(input)).toBe(id));

  it('ignores usernames and other pages', () => {
    expect(parseLichessGameId('AbCd1234')).toBeNull();
    expect(parseLichessGameId('https://lichess.org/@/someone')).toBeNull();
  });

  it('recognises Chess.com game links', () => {
    expect(isChesscomGameLink('https://www.chess.com/game/live/123')).toBe(true);
    expect(isChesscomGameLink('Hikaru')).toBe(false);
  });
});

describe('Lichess', () => {
  it('maps games and skips variants', () => {
    const g = fromLichess(lichess())!;
    expect(g).toMatchObject({ result: '0-1', timeControl: '180+2', url: 'https://lichess.org/AbCd1234', white: { name: 'PlayerA', rating: 1500 } });
    expect(outcomeFor(g, 'playerb')).toBe('win');
    expect(outcomeFor(g, 'PlayerA')).toBe('loss');
    expect(fromLichess(lichess({ variant: 'chess960' }))).toBeNull();
    expect(fromLichess(lichess({ winner: undefined, status: 'draw' }))!.result).toBe('1/2-1/2');
    expect(fromLichess(lichess({ clock: undefined, daysPerTurn: 3, speed: 'correspondence' }))!.timeControl).toBe('1/259200');
    expect(fromLichess(lichess({ players: { white: { aiLevel: 4 }, black: { user: { name: 'PlayerB' } } } }))!.white.name).toBe('Stockfish level 4');
  });

  it('reads ndjson and pages with until', async () => {
    let requested = '';
    const fetchFn = fakeFetch((url) => {
      requested = url;
      return new Response([lichess(), lichess({ id: 'Zz9876Yy', createdAt: 1_600_000_000_000, variant: 'atomic' })].map((g) => JSON.stringify(g)).join('\n') + '\n');
    });
    const page = await lichessGames('PlayerB', { max: 2, until: 1_800_000_000_000 }, fetchFn);
    expect(requested).toContain('until=1800000000000');
    expect(requested).toContain('max=2');
    expect(page.games).toHaveLength(1); // atomic skipped
    expect(page.oldest).toBe(1_600_000_000_000); // but still counts for paging
    expect(page.more).toBe(true);
  });

  it('turns HTTP errors into codes', async () => {
    const err = (status: number) => lichessGames('xy', {}, fakeFetch(() => new Response('', { status }))).catch((e: OnlineGamesError) => e.code);
    expect(await err(404)).toBe('user_not_found');
    expect(await err(429)).toBe('rate_limited');
    expect(await err(500)).toBe('unavailable');
  });
});

describe('Chess.com', () => {
  it('goes through our API when logged in', async () => {
    let requested = '';
    const fetchFn = fakeFetch((url) => ((requested = url), json({ archives: [] })));
    await chesscomArchives('PlayerA', true, undefined, fetchFn);
    expect(requested).toBe('/api/chesscom/player/playera/games/archives');
    await chesscomArchives('PlayerA', false, undefined, fetchFn);
    expect(requested).toBe('https://api.chess.com/pub/player/playera/games/archives');
  });

  it('rejects impossible usernames without a request', async () => {
    const never = fakeFetch(() => {
      throw new Error('should not fetch');
    });
    expect(await chesscomArchives('a'.repeat(26), true, undefined, never).catch((e: OnlineGamesError) => e.code)).toBe('user_not_found');
    expect(await chesscomArchives('bad name', true, undefined, never).catch((e: OnlineGamesError) => e.code)).toBe('user_not_found');
    expect(await lichessGames('x', {}, never).catch((e: OnlineGamesError) => e.code)).toBe('user_not_found');
  });

  it('explains when Chess.com blocks the browser', async () => {
    const blocked = fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await chesscomArchives('xyz', false, undefined, blocked).catch((e: OnlineGamesError) => e.code)).toBe('chesscom_blocked');
    expect(await chesscomArchives('xyz', true, undefined, blocked).catch((e: OnlineGamesError) => e.code)).toBe('unavailable');
  });

  it('lists archives newest first and maps a month, newest game first', async () => {
    const fetchFn = fakeFetch((url) => {
      if (url.endsWith('/archives')) return json({ archives: ['https://a/2026/11', 'https://a/2026/12'] });
      return json({
        games: [
          { url: 'https://www.chess.com/game/live/1', pgn: PGN, time_control: '600', time_class: 'rapid', end_time: 100, rules: 'chess', white: { username: 'PlayerA', rating: 1200, result: 'win' }, black: { username: 'PlayerB', rating: 1300, result: 'resigned' } },
          { url: 'https://www.chess.com/game/live/2', pgn: PGN, time_control: '60', time_class: 'bullet', end_time: 200, rules: 'chess', white: { username: 'PlayerB', result: 'agreed' }, black: { username: 'PlayerA', result: 'agreed' } },
          { url: 'https://www.chess.com/game/live/3', pgn: PGN, time_control: '60', time_class: 'bullet', end_time: 300, rules: 'bughouse', white: { username: 'PlayerB', result: 'win' }, black: { username: 'PlayerA', result: 'lose' } },
        ],
      });
    });
    expect(await chesscomArchives(' PlayerA ', false, undefined, fetchFn)).toEqual(['https://a/2026/12', 'https://a/2026/11']);
    const { games, updatedAt } = await chesscomMonth('https://a/2026/12', false, undefined, fetchFn);
    expect(updatedAt).toBeNull(); // no Last-Modified header
    expect(games.map((g) => g.id)).toEqual(['2', '1']);
    expect(games[0]).toMatchObject({ result: '1/2-1/2', speed: 'bullet' });
    expect(outcomeFor(games[1]!, 'playera')).toBe('win');
  });

  it("reads when Chess.com last rebuilt the month (its own date format)", async () => {
    const fetchFn = fakeFetch(() => new Response(JSON.stringify({ games: [] }), { headers: { 'last-modified': 'Tuesday, 29-Dec-2026 18:30:23 GMT+0000' } }));
    const { updatedAt } = await chesscomMonth('https://a/2026/12', false, undefined, fetchFn);
    expect(new Date(updatedAt!).toISOString()).toBe('2026-12-29T18:30:23.000Z');
  });
});

import { moveShare, normalizeCastling } from './explorer';

describe('explorer helpers', () => {
  it('converts castling to the engine notation', () => {
    expect(normalizeCastling('O-O', 'e1h1')).toBe('e1g1');
    expect(normalizeCastling('O-O-O', 'e8a8')).toBe('e8c8');
    expect(normalizeCastling('O-O+', 'e1h1')).toBe('e1g1');
    expect(normalizeCastling('Nf3', 'g1f3')).toBe('g1f3');
  });
  it('computes how often a move is played', () => {
    const r = { white: 50, draws: 30, black: 20, moves: [{ uci: 'e2e4', san: 'e4', white: 30, draws: 10, black: 10 }] };
    expect(moveShare(r, 'e2e4')).toBe(50);
    expect(moveShare(r, 'a2a3')).toBe(0);
    expect(moveShare(null, 'e2e4')).toBeNull();
  });
});
