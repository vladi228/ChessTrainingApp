import type { PositionEval } from '@chess/shared';
import { describe, expect, it } from 'vitest';
import { OpeningBook } from '@chess/shared';
import openingData from '@chess/shared/openings-data';
import { AutoImporter } from '../src/chesscom/autoImport';
import { ChesscomImporter } from '../src/chesscom/importer';
import { makeGame, mockFetch } from './chesscom-fixtures';
import { ORIGIN, registerUser, useTestApp } from './helpers';

const API = 'https://api.chess.com/pub/player/testplayer/games';
const now = new Date();
const thisMonth = `${API}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
const pastMonth = `${API}/2024/03`;

const routes: Record<string, unknown> = {
  [`${API}/archives`]: { archives: [pastMonth, thisMonth] },
  [pastMonth]: {
    games: [
      makeGame({ sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], endTime: 1_710_000_000 }),
      makeGame({ sans: ['d4', 'd5'], white: 'opponent_c', black: 'TestPlayer', whiteResult: 'resigned', blackResult: 'win', timeClass: 'rapid', endTime: 1_710_000_100 }),
      makeGame({ sans: ['e4'], rules: 'crazyhouse' }),
    ],
  },
  [thisMonth]: { games: [makeGame({ sans: ['c4', 'e5', 'Nc3'], whiteResult: 'agreed', blackResult: 'agreed', endTime: 1_800_000_000 })] },
};
const fetchMock = mockFetch(routes);

describe('games', () => {
  const ctx = useTestApp({}, { chesscomFetch: fetchMock.fn });
  const req = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, cookie: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });

  async function importAs(cookie: string) {
    await req('POST', '/api/games/import', cookie);
    // The import runs in the background; wait for it.
    for (let i = 0; i < 100; i++) {
      const s = (await req('GET', '/api/games/import', cookie)).json();
      if (s.state !== 'running') return s;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('import did not finish');
  }

  it('needs a Chess.com username', async () => {
    const cookie = await registerUser(ctx, 'nouser');
    const s = await importAs(cookie);
    expect(s).toMatchObject({ state: 'error', error: 'no_chesscom_username' });
  });

  it('imports once and later only fetches the current month', async () => {
    const cookie = await registerUser(ctx, 'importer');
    await req('PATCH', '/api/me', cookie, { chesscomUsername: 'TestPlayer' });

    const first = await importAs(cookie);
    expect(first).toMatchObject({ state: 'done', monthsTotal: 2, monthsDone: 2, imported: 3, totalGames: 3, error: null });
    expect(first.lastImportAt).toBeTruthy();

    fetchMock.calls.length = 0;
    const second = await importAs(cookie);
    expect(second).toMatchObject({ state: 'done', monthsTotal: 1, imported: 0, totalGames: 3 });
    expect(fetchMock.calls).toEqual([`${API}/archives`, thisMonth]);
  });

  it('fetches new games of everyone with a Chess.com username by itself', async () => {
    const cookie = await registerUser(ctx, 'auto1');
    await registerUser(ctx, 'auto2'); // no Chess.com username: skipped
    await req('PATCH', '/api/me', cookie, { chesscomUsername: 'TestPlayer' });
    const auto = new AutoImporter(ctx.db, ctx.app.importer, ctx.app.log, 30);
    expect(await auto.importAll()).toEqual({ users: 1, rateLimited: false });
    expect((await req('GET', '/api/games/import', cookie)).json()).toMatchObject({ state: 'done', totalGames: 3, autoImportMinutes: 10 });
  });

  it('stops a round when Chess.com says too many requests', async () => {
    for (const name of ['limited1', 'limited2']) {
      const c = await registerUser(ctx, name);
      await req('PATCH', '/api/me', c, { chesscomUsername: 'TestPlayer' });
    }
    let calls = 0;
    const limited = (async () => (calls++, new Response('', { status: 429 }))) as unknown as typeof fetch;
    const importer = new ChesscomImporter(ctx.db, new OpeningBook(openingData), ctx.app.log, limited, 0);
    const auto = new AutoImporter(ctx.db, importer, ctx.app.log, 10);
    expect(await auto.importAll()).toEqual({ users: 1, rateLimited: true });
    expect(calls).toBe(3); // one request, retried twice, then nobody else this round
  });

  it('reports unknown Chess.com users', async () => {
    const cookie = await registerUser(ctx, 'unknown');
    await req('PATCH', '/api/me', cookie, { chesscomUsername: 'nobody_here' });
    expect(await importAs(cookie)).toMatchObject({ state: 'error', error: 'chesscom_user_not_found' });
  });

  it('lists and filters games, newest first', async () => {
    const cookie = await registerUser(ctx, 'lister');
    await req('PATCH', '/api/me', cookie, { chesscomUsername: 'TestPlayer' });
    await importAs(cookie);

    const all = (await req('GET', '/api/games', cookie)).json();
    expect(all.total).toBe(3);
    expect(all.games.map((g: { result: string }) => g.result)).toEqual(['draw', 'win', 'win']);
    expect(all.games[2]).toMatchObject({ myColor: 'white', opening: expect.stringMatching(/^Ruy Lopez/), accuracy: null });

    const rapid = (await req('GET', '/api/games?timeClass=rapid', cookie)).json();
    expect(rapid.games).toHaveLength(1);
    expect(rapid.games[0].myColor).toBe('black');
    expect((await req('GET', '/api/games?color=white&result=draw', cookie)).json().total).toBe(1);
    expect((await req('GET', '/api/games?pageSize=2&page=2', cookie)).json().games).toHaveLength(1);
    expect((await req('GET', '/api/games?timeClass=hyper', cookie)).statusCode).toBe(400);
  });

  it('saves an analysis, computes the review and keeps games private', async () => {
    const cookie = await registerUser(ctx, 'analyst');
    await req('PATCH', '/api/me', cookie, { chesscomUsername: 'TestPlayer' });
    await importAs(cookie);
    const games = (await req('GET', '/api/games?timeClass=blitz', cookie)).json().games;
    const ruy = games.find((g: { plies: number }) => g.plies === 5);

    const detail = (await req('GET', `/api/games/${ruy.id}`, cookie)).json();
    expect(detail.analysis).toBeNull();
    expect(detail.game.pgn).toContain('Bb5');

    // 6 positions: start + 5 plies. Last move (Bb5) is book; pretend the engine liked it.
    const cp = (value: number, best: string | null): PositionEval => ({ score: { type: 'cp', value }, best });
    const evals = [cp(20, 'e2e4'), cp(25, 'e7e5'), cp(30, 'g1f3'), cp(25, 'b8c6'), cp(30, 'f1b5'), cp(35, 'a7a6')];
    expect((await req('PUT', `/api/games/${ruy.id}/analysis`, cookie, { depth: 18, engine: 'test', evals: evals.slice(1) })).statusCode).toBe(400);

    const saved = await req('PUT', `/api/games/${ruy.id}/analysis`, cookie, { depth: 18, engine: 'Stockfish test', evals });
    expect(saved.statusCode).toBe(200);
    const analysis = saved.json().analysis;
    expect(analysis.moves).toHaveLength(5);
    expect(analysis.moves.every((m: { classification: string }) => m.classification === 'book')).toBe(true);
    expect(analysis.moves[0]).toMatchObject({ ply: 1, san: 'e4', uci: 'e2e4', color: 'white', bestBefore: 'e2e4' });
    expect(analysis.accuracy.white).toBeGreaterThan(99); // Nf3 drops 5 cp: tiny loss

    // Re-analysing replaces the old review.
    // Second-best scores (MultiPV 2) are accepted; a malformed one isn't.
    const withSecond = evals.map((e) => ({ ...e, second: { type: 'cp', value: e.score.value - 40 } }));
    expect((await req('PUT', `/api/games/${ruy.id}/analysis`, cookie, { depth: 22, engine: 'x', evals: withSecond.map((e) => ({ ...e, second: { type: 'cp' } })) })).statusCode).toBe(400);
    const again = await req('PUT', `/api/games/${ruy.id}/analysis`, cookie, { depth: 22, engine: 'Stockfish test', evals: withSecond });
    expect(again.statusCode).toBe(200);
    expect(again.json().analysis.depth).toBe(22);
    expect((await req('GET', `/api/games?analyzed=yes`, cookie)).json().games[0].accuracy.white).toBeGreaterThan(99);

    const other = await registerUser(ctx, 'snoop');
    expect((await req('GET', `/api/games/${ruy.id}`, other)).statusCode).toBe(404);
    expect((await req('PUT', `/api/games/${ruy.id}/analysis`, other, { depth: 18, engine: 'x', evals })).statusCode).toBe(404);
  });

  it('requires login', async () => {
    expect((await ctx.app.inject({ url: '/api/games' })).statusCode).toBe(401);
  });
});

describe('chess.com pass-through', () => {
  const MONTH = { games: [makeGame({ sans: ['e4', 'e5'] })] };
  const fetchMock2 = mockFetch({
    'https://api.chess.com/pub/player/someplayer/games/archives': { archives: ['https://api.chess.com/pub/player/someplayer/games/2024/03'] },
    'https://api.chess.com/pub/player/someplayer/games/2024/03': MONTH,
  });
  const ctx = useTestApp({}, { chesscomFetch: fetchMock2.fn });
  const get = (url: string, cookie?: string) => ctx.app.inject({ url, headers: cookie ? { cookie } : {} });

  it('passes archives and months through for logged-in users', async () => {
    const cookie = await registerUser(ctx, 'proxyuser');
    const archives = await get('/api/chesscom/player/SomePlayer/games/archives', cookie);
    expect(archives.statusCode).toBe(200);
    expect(archives.json().archives).toHaveLength(1);
    const month = await get('/api/chesscom/player/someplayer/games/2024/03', cookie);
    expect(month.json().games).toHaveLength(1);
    expect(month.headers['cache-control']).toBe('private, max-age=86400');
  });

  it('maps errors and rejects anything else', async () => {
    const cookie = await registerUser(ctx, 'proxyuser2');
    expect((await get('/api/chesscom/player/nobody/games/archives', cookie)).statusCode).toBe(404);
    expect((await get('/api/chesscom/player/some%2Fplayer/games/archives', cookie)).statusCode).toBe(400);
    expect((await get('/api/chesscom/player/someplayer/games/2024/13', cookie)).statusCode).toBe(400);
    expect((await get('/api/chesscom/player/someplayer/stats', cookie)).statusCode).toBe(404);
    expect((await get('/api/chesscom/player/someplayer/games/archives')).statusCode).toBe(401);
  });
});
