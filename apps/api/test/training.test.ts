import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { analysisMoves, gameAnalyses, games, users } from '../src/db/schema';
import { ORIGIN, registerUser, useTestApp } from './helpers';

const ITALIAN = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5';

describe('training', () => {
  const ctx = useTestApp();
  const req = (method: 'GET' | 'POST' | 'DELETE', url: string, cookie: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });
  const result = (cookie: string, body: object) => req('POST', '/api/training/result', cookie, body);

  it('needs a login', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/api/training/decks' })).statusCode).toBe(401);
  });

  it('schedules cards and sums up decks', async () => {
    const cookie = await registerUser(ctx, 'trainee');
    const card = { kind: 'opening', deck: 'Italian Game', key: ITALIAN, color: 'white' };
    let res = await result(cookie, { ...card, correct: true });
    expect(res.statusCode).toBe(200);
    expect(res.json().card).toMatchObject({ ...card, reps: 1, intervalDays: 1, lapses: 0, lastResult: true });
    res = await result(cookie, { ...card, correct: true });
    expect(res.json().card).toMatchObject({ reps: 2, intervalDays: 3 });
    res = await result(cookie, { ...card, correct: false });
    expect(res.json().card).toMatchObject({ reps: 0, intervalDays: 0, lapses: 1, lastResult: false });

    await result(cookie, { kind: 'trap', deck: 'traps', key: 'legals-mate', color: 'white', correct: true });

    const decks = (await req('GET', '/api/training/decks', cookie)).json().decks;
    expect(decks).toHaveLength(2);
    expect(decks).toContainEqual(expect.objectContaining({ kind: 'opening', deck: 'Italian Game', color: 'white', cards: 1, due: 0, learned: 0 }));
    expect(decks).toContainEqual(expect.objectContaining({ kind: 'trap', deck: 'traps', cards: 1, learned: 0 }));

    const cards = (await req('GET', '/api/training/cards?kind=opening&deck=Italian%20Game', cookie)).json().cards;
    expect(cards).toHaveLength(1);
    // Other users see nothing.
    const other = await registerUser(ctx, 'other');
    expect((await req('GET', '/api/training/decks', other)).json().decks).toEqual([]);

    expect((await req('DELETE', '/api/training/cards?kind=opening&deck=Italian%20Game', cookie)).statusCode).toBe(204);
    expect((await req('GET', '/api/training/decks', cookie)).json().decks).toHaveLength(1);
  });

  it('rejects cards that are not real lines, traps or own mistakes', async () => {
    const cookie = await registerUser(ctx, 'strict');
    const bad = [
      { kind: 'opening', deck: 'Italian Game', key: 'e2e4 hello', color: 'white', correct: true },
      { kind: 'trap', deck: 'traps', key: 'no-such-trap', color: 'white', correct: true },
      { kind: 'trap', deck: 'Italian Game', key: 'legals-mate', color: 'white', correct: true },
      { kind: 'mistake', deck: 'mistakes', key: 'abc:3', color: 'white', correct: true },
    ];
    for (const b of bad) expect((await result(cookie, b)).statusCode).toBe(400);
    const notMine = { kind: 'mistake', deck: 'mistakes', key: '00000000-0000-0000-0000-000000000000:3', color: 'white', correct: true };
    expect((await result(cookie, notMine)).statusCode).toBe(404);
  });

  it('turns own mistakes from reviewed games into drills', async () => {
    const cookie = await registerUser(ctx, 'blunderer');
    const [user] = await ctx.db.select().from(users).where(eq(users.username, 'blunderer'));
    // 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7#: I'm Black, my 3...Nf6 is the blunder.
    const [game] = await ctx.db
      .insert(games)
      .values({
        userId: user!.id,
        url: 'https://www.chess.com/game/live/1',
        pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
        playedAt: new Date('2026-01-02'),
        timeClass: 'blitz',
        timeControl: '180',
        rated: true,
        whiteName: 'opponent',
        blackName: 'blunderer',
        myColor: 'black',
        result: 'loss',
        plies: 7,
        opening: "King's Pawn Game",
      })
      .returning();
    const cp = (value: number) => ({ type: 'cp' as const, value });
    await ctx.db.insert(gameAnalyses).values({ gameId: game!.id, depth: 18, engine: 'test', startEval: cp(20), accuracyWhite: 90, accuracyBlack: 40 });
    const ucis = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
    const sans = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
    const evals = [cp(30), cp(25), cp(10), cp(15), cp(20), { type: 'mate' as const, value: 1 }, { type: 'mate' as const, value: 0 }];
    await ctx.db.insert(analysisMoves).values(
      ucis.map((uci, i) => ({
        gameId: game!.id,
        ply: i + 1,
        color: (i % 2 ? 'black' : 'white') as 'white' | 'black',
        san: sans[i]!,
        uci,
        evalAfter: evals[i]!,
        bestBefore: i === 5 ? 'g7g6' : uci,
        winLoss: i === 5 ? 60 : 0,
        accuracy: i === 5 ? 5 : 100,
        classification: (i === 5 ? 'blunder' : 'best') as 'blunder' | 'best',
        isBook: false,
      })),
    );

    const list = (await req('GET', '/api/training/mistakes', cookie)).json().mistakes;
    expect(list).toEqual([
      {
        id: `${game!.id}:6`,
        gameId: game!.id,
        ply: 6,
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
        color: 'black',
        played: { uci: 'g8f6', san: 'Nf6' },
        best: 'g7g6',
        classification: 'blunder',
        scoreBefore: cp(20),
        opening: "King's Pawn Game",
        playedAt: '2026-01-02T00:00:00.000Z',
        opponent: 'opponent',
        card: null,
      },
    ]);

    const card = { kind: 'mistake', deck: 'mistakes', key: `${game!.id}:6`, color: 'black', correct: true };
    expect((await result(cookie, card)).statusCode).toBe(200);
    expect((await req('GET', '/api/training/mistakes', cookie)).json().mistakes[0].card).toMatchObject({ reps: 1 });
    // Someone else can't make cards from my games.
    const other = await registerUser(ctx, 'snoop');
    expect((await result(other, card)).statusCode).toBe(404);
  });
});
