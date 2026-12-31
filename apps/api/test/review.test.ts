import { OpeningBook, type Stats } from '@chess/shared';
import openingData from '@chess/shared/openings-data';
import { Chess } from 'chess.js';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { analysisMoves, gameAnalyses, games, users } from '../src/db/schema';
import { EngineServers } from '../src/engine/servers';
import { saveAnalysis } from '../src/review/save';
import { ReviewWorker } from '../src/review/worker';
import { ORIGIN, registerUser, useTestApp } from './helpers';

const book = new OpeningBook(openingData);
const cp = (value: number, best: string | null = null) => ({ score: { type: 'cp' as const, value }, best, second: null });

// 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7#
const MATE_PGN = '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0';
const MATE_EVALS = [cp(20, 'e2e4'), cp(25, 'e7e5'), cp(30, 'g1f3'), cp(-20, 'b8c6'), cp(-10, 'g8f6'), cp(-15, 'd8e7'), { score: { type: 'mate' as const, value: 1 }, best: 'h5f7', second: null }, { score: { type: 'mate' as const, value: 1 }, best: null, second: null }];
const SHORT_PGN = '1. d4 d5 2. c4 e6 1/2-1/2';

const silentLog = { info: () => {}, warn: () => {}, error: () => {} } as never;

describe('review queue, background review and stats', () => {
  const ctx = useTestApp();
  const req = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, cookie: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });

  async function addGames(username: string) {
    const [user] = await ctx.db.select().from(users).where(eq(users.username, username));
    const base = {
      userId: user!.id,
      timeClass: 'blitz' as const,
      timeControl: '180',
      whiteName: username,
      blackName: 'opponent',
      blackRating: 1500,
      whiteRating: 1490,
      myColor: 'white' as const,
    };
    return ctx.db
      .insert(games)
      .values([
        // newest rated: a win by mate, with clocks (the last moves under time pressure)
        { ...base, url: 'https://www.chess.com/game/live/1', pgn: MATE_PGN, playedAt: new Date('2026-12-20'), rated: true, result: 'win', resultReason: 'checkmated', plies: 7, opening: "King's Pawn Game: Wayward Queen Attack", clocks: [175000, 176000, 170000, 171000, 20000, 165000, 15000] },
        { ...base, url: 'https://www.chess.com/game/live/2', pgn: SHORT_PGN, playedAt: new Date('2026-12-10'), rated: true, result: 'draw', resultReason: 'agreed', plies: 4, opening: "Queen's Gambit Declined" },
        { ...base, url: 'https://www.chess.com/game/live/3', pgn: SHORT_PGN, playedAt: new Date('2026-12-25'), rated: false, result: 'draw', resultReason: 'agreed', plies: 4, opening: "Queen's Gambit Declined" },
      ])
      .returning();
  }

  it('hands out rated games one at a time, newest first, and counts them', async () => {
    const cookie = await registerUser(ctx, 'queue1');
    const [mate, short] = await addGames('queue1');

    const first = (await req('POST', '/api/games/review-next', cookie)).json().game;
    expect(first.id).toBe(mate!.id);
    expect(first.pgn).toBe(MATE_PGN);
    // Claimed: the next request gets the other rated game, then none (the unrated one never comes).
    expect((await req('POST', '/api/games/review-next', cookie)).json().game.id).toBe(short!.id);
    expect((await req('POST', '/api/games/review-next', cookie)).json().game).toBeNull();

    // Given back: it comes again.
    expect((await req('DELETE', `/api/games/${mate!.id}/claim`, cookie)).statusCode).toBe(204);
    expect((await req('POST', '/api/games/review-next', cookie)).json().game.id).toBe(mate!.id);

    // Saving the review ends the claim and counts it.
    expect((await req('PUT', `/api/games/${mate!.id}/analysis`, cookie, { depth: 18, engine: 'test', evals: MATE_EVALS })).statusCode).toBe(200);
    const status = (await req('GET', '/api/games/review-status', cookie)).json();
    expect(status).toEqual({ rated: 2, reviewed: 1, pending: 1, server: { available: false, enabled: false, reviewingYours: false, progress: null } });

    // The analysis board finds my imported games by their links.
    const found = (await req('POST', '/api/games/lookup', cookie, { urls: ['https://www.chess.com/game/live/1', 'https://www.chess.com/game/live/2', 'https://www.chess.com/game/live/99'] })).json();
    expect(found.games.sort((x: { url: string }, y: { url: string }) => x.url.localeCompare(y.url))).toEqual([
      { url: 'https://www.chess.com/game/live/1', id: mate!.id, reviewed: true },
      { url: 'https://www.chess.com/game/live/2', id: short!.id, reviewed: false },
    ]);
    const [row] = await ctx.db.select().from(games).where(eq(games.id, mate!.id));
    expect(row!.reviewClaimedUntil).toBeNull();

    // Phases are stored with the moves.
    const moves = await ctx.db.select().from(analysisMoves).where(eq(analysisMoves.gameId, mate!.id));
    expect(moves.every((m) => m.phase === 'opening')).toBe(true);

    // Someone else's games are never handed out.
    const other = await registerUser(ctx, 'queue2');
    expect((await req('POST', '/api/games/review-next', other)).json().game).toBeNull();
    expect((await req('POST', '/api/games/lookup', other, { urls: ['https://www.chess.com/game/live/1'] })).json().games).toEqual([]);
  });

  it("keeps a review saved meanwhile when asked to (the background review never overwrites)", async () => {
    await registerUser(ctx, 'keeper');
    const [mate] = await addGames('keeper');
    expect(await saveAnalysis(ctx.db, mate!, { evals: MATE_EVALS, depth: 18, engine: 'browser' }, book)).toBe(true);
    expect(await saveAnalysis(ctx.db, mate!, { evals: MATE_EVALS, depth: 12, engine: 'server' }, book, { onlyIfMissing: true })).toBe(false);
    const [a] = await ctx.db.select().from(gameAnalyses).where(eq(gameAnalyses.gameId, mate!.id));
    expect(a!.engine).toBe('browser');
  });

  it('computes stats over rated games', async () => {
    const cookie = await registerUser(ctx, 'stats1');
    const [mate] = await addGames('stats1');
    await req('PUT', `/api/games/${mate!.id}/analysis`, cookie, { depth: 18, engine: 'test', evals: MATE_EVALS });

    const res = await req('GET', '/api/stats?period=all', cookie);
    expect(res.statusCode).toBe(200);
    const s = res.json() as Stats;
    expect(s.games).toBe(2); // the unrated game doesn't count
    expect(s.reviewed).toBe(1);
    expect(s.results.white).toEqual({ win: 1, draw: 1, loss: 0 });
    expect(s.byTimeClass).toMatchObject([{ timeClass: 'blitz', games: 2, reviewed: 1 }]);
    expect(s.accuracy).toBeGreaterThan(50);
    expect(s.endings).toEqual(
      expect.arrayContaining([
        { result: 'win', reason: 'checkmated', count: 1 },
        { result: 'draw', reason: 'agreed', count: 1 },
      ]),
    );
    expect(s.openings).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "King's Pawn Game", color: 'white', games: 1, reviewed: 1 }), expect.objectContaining({ name: "Queen's Gambit Declined", games: 1, reviewed: 0, accuracy: null })]),
    );
    // My own moves outside the book: in the opening phase; the last ones had little time left.
    const opening = s.phases.find((p) => p.phase === 'opening')!;
    expect(opening.moves).toBeGreaterThan(0);
    expect(s.pressure!.pressure.moves).toBeGreaterThan(0);
    // Winning (mate) and won.
    expect(s.advantage).toMatchObject({ games: 1, won: 1, missedCount: 0 });
    expect(s.ratingHistory[0]).toMatchObject({ timeClass: 'blitz' });
    expect(s.accuracyHistory).toHaveLength(1);

    // Filters.
    expect((await req('GET', '/api/stats?timeClass=rapid&period=all', cookie)).json().games).toBe(0);
    expect((await req('GET', '/api/stats?period=forever', cookie)).statusCode).toBe(400);
    expect((await ctx.app.inject({ url: '/api/stats' })).statusCode).toBe(401);
  });

  it('reviews games in the background on free engines, and makes way for people', async () => {
    const cookie = await registerUser(ctx, 'bg1');
    const [mate, short] = await addGames('bg1');
    const searched: unknown[] = [];
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/info')) return new Response(JSON.stringify({ slots: 3, name: 'Stockfish 19' }));
      const body = JSON.parse(String(init?.body)) as { fen: string };
      searched.push(body);
      // A plausible answer: any legal move, an even score.
      const move = new Chess(body.fen).moves({ verbose: true })[0]!;
      return new Response(JSON.stringify({ score: { type: 'cp', value: 10 }, best: move.lan, second: null, depth: 12 }));
    }) as typeof fetch;
    const servers = new EngineServers('engine.test', 3100, fetchFn, async () => ['10.0.0.1']);
    const worker = new ReviewWorker(ctx.db, servers, book, silentLog, 12);

    // Only games of users an admin turned server reviews on for.
    expect(await worker.reviewNext()).toBeGreaterThan(0);
    expect(searched).toHaveLength(0);
    const admin = await registerUser(ctx, 'bgadmin', { admin: true });
    const [bg1] = await ctx.db.select().from(users).where(eq(users.username, 'bg1'));
    expect((await req('PATCH', `/api/admin/users/${bg1!.id}`, cookie, { serverReview: true })).statusCode).toBe(403);
    const patched = await req('PATCH', `/api/admin/users/${bg1!.id}`, admin, { serverReview: true });
    expect(patched.json().user).toMatchObject({ username: 'bg1', serverReview: true });
    const listed = (await req('GET', '/api/admin/users', admin)).json().users;
    // Admins have it on from the start.
    expect(listed.find((u: { username: string }) => u.username === 'bgadmin').serverReview).toBe(true);

    expect(await worker.reviewNext()).toBe(0);
    const [a] = await ctx.db.select().from(gameAnalyses).where(eq(gameAnalyses.gameId, mate!.id));
    expect(a!.engine).toContain('background');
    expect(searched.length).toBeGreaterThanOrEqual(7); // every position of the newest game but the final mate

    // A person just searched: the worker waits.
    await servers.search({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 10 }, AbortSignal.timeout(5000));
    expect(servers.busyWithPeople()).toBe(true);
    expect(await worker.reviewNext()).toBeGreaterThan(0);
    const [b] = await ctx.db.select().from(gameAnalyses).where(eq(gameAnalyses.gameId, short!.id));
    expect(b).toBeUndefined();
  });
});

describe('engine slots for background work', () => {
  it('a background search waits while a person needs the engines and keeps one slot free', async () => {
    const pending: (() => void)[] = [];
    let calls = 0;
    const fetchFn = (async (input: string | URL | Request) => {
      if (String(input).endsWith('/info')) return new Response(JSON.stringify({ slots: 2, name: 'x' }));
      calls++;
      await new Promise<void>((r) => pending.push(r));
      return new Response(JSON.stringify({ score: { type: 'cp', value: 0 }, best: 'e2e4', second: null, depth: 10 }));
    }) as typeof fetch;
    const servers = new EngineServers('engine.test', 3100, fetchFn, async () => ['10.0.0.1']);
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const signal = AbortSignal.timeout(10_000);

    const person = servers.search({ fen, depth: 10 }, signal);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBe(1);
    // One slot left: that one stays free for people.
    const background = servers.search({ fen, depth: 10 }, signal, { background: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBe(1);
    // A second person still gets it.
    const person2 = servers.search({ fen, depth: 10 }, signal);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBe(2);
    for (const done of pending.splice(0)) done();
    await Promise.all([person, person2]);
    // Both slots free again: the background search goes ahead.
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBe(3);
    for (const done of pending.splice(0)) done();
    await background;
  });
});
