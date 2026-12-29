import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { puzzles, users } from '../src/db/schema';
import { DEFAULT_FILTER, importPuzzles, parsePuzzleRow } from '../src/puzzles/import';
import { ORIGIN, registerUser, useTestApp } from './helpers';

const HEADER = 'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags';
const SCHOLAR = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
const CARO = 'r1bqkbnr/pp1npppp/2p5/8/3PN3/8/PPP1QPPP/R1B1KBNR b KQkq - 2 5';
const LEGAL = 'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P1b1/2N5/PPPP1PPP/R1BQK2R b KQkq - 0 5';
const CSV = [
  HEADER,
  `aaa01,${SCHOLAR},g8f6 h5f7,1000,75,95,5000,mate mateIn1 opening short,https://lichess.org/abc#5,Italian_Game Italian_Game_Other`,
  `aaa02,${CARO},g8f6 e4d6,1450,75,90,3000,mate mateIn1 opening smotheredMate,https://lichess.org/def#9,Caro-Kann_Defense Caro-Kann_Defense_Karpov_Variation`,
  `aaa03,${LEGAL},g4d1 c4f7 e8e7 c3d5,1900,80,88,4000,mate mateIn2 opening,https://lichess.org/ghi#9,Philidor_Defense`,
  // Left out: no opening tags; middlegame; unpopular; few plays; uncertain rating; broken moves.
  `bbb01,${SCHOLAR},g8f6 h5f7,1000,75,95,5000,mate opening,https://lichess.org/x,`,
  `bbb02,${SCHOLAR},g8f6 h5f7,1000,75,95,5000,mate middlegame,https://lichess.org/x,Italian_Game`,
  `bbb03,${SCHOLAR},g8f6 h5f7,1000,75,10,5000,mate opening,https://lichess.org/x,Italian_Game`,
  `bbb04,${SCHOLAR},g8f6 h5f7,1000,75,95,50,mate opening,https://lichess.org/x,Italian_Game`,
  `bbb05,${SCHOLAR},g8f6 h5f7,1000,300,95,5000,mate opening,https://lichess.org/x,Italian_Game`,
  `bbb06,${SCHOLAR},g8f6 quit,1000,75,95,5000,mate opening,https://lichess.org/x,Italian_Game`,
].join('\n');

describe('puzzle import', () => {
  it('keeps opening-phase puzzles with tags, popular and well rated', () => {
    const kept = CSV.split('\n').slice(1).map((l) => parsePuzzleRow(l, DEFAULT_FILTER));
    expect(kept.map((p) => p?.id ?? null)).toEqual(['aaa01', 'aaa02', 'aaa03', null, null, null, null, null, null]);
    expect(kept[1]).toMatchObject({ family: 'Caro-Kann_Defense', openingTags: ['Caro-Kann_Defense', 'Caro-Kann_Defense_Karpov_Variation'], moves: 'g8f6 e4d6' });
    expect(parsePuzzleRow(CSV.split('\n')[5]!, { ...DEFAULT_FILTER, openingPhase: false })?.id).toBe('bbb02');
  });
});

describe('puzzles', () => {
  const ctx = useTestApp();
  const req = (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });

  beforeEach(async () => {
    await ctx.db.delete(puzzles);
    expect(await importPuzzles(ctx.db, Readable.from(CSV))).toEqual({ read: 9, kept: 3 });
  });

  it('needs a login', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/api/puzzles/next' })).statusCode).toBe(401);
  });

  it('lists openings and their variations', async () => {
    const cookie = await registerUser(ctx, 'puzzler');
    const families = (await req('GET', '/api/puzzles/openings', cookie)).json().openings;
    expect(families).toHaveLength(3);
    expect(families).toContainEqual({ tag: 'Caro-Kann_Defense', count: 1 });
    const caro = (await req('GET', '/api/puzzles/openings?family=Caro-Kann_Defense', cookie)).json().openings;
    expect(caro.map((o: { tag: string }) => o.tag).sort()).toEqual(['Caro-Kann_Defense', 'Caro-Kann_Defense_Karpov_Variation']);
  });

  it('gives puzzles near the rating, from the chosen opening, each once', async () => {
    const cookie = await registerUser(ctx, 'solver');
    const stats = (await req('GET', '/api/puzzles/stats', cookie)).json();
    expect(stats).toEqual({ rating: 1500, attempts: 0, solved: 0, available: 3 });

    const first = (await req('GET', '/api/puzzles/next', cookie)).json().puzzle;
    expect(first.id).toBe('aaa02'); // 1450 is the only one within 100 of 1500
    expect(first).toMatchObject({ fen: CARO, moves: ['g8f6', 'e4d6'], rating: 1450 });

    const solved = (await req('POST', `/api/puzzles/${first.id}/attempt`, cookie, { solved: true })).json();
    expect(solved).toEqual({ rating: 1517, change: 17, counted: true }); // an easier puzzle (1450): less than +20
    // A second try is practice only.
    expect((await req('POST', `/api/puzzles/${first.id}/attempt`, cookie, { solved: false })).json()).toEqual({ rating: 1517, change: 0, counted: false });

    const italian = (await req('GET', '/api/puzzles/next?opening=Italian_Game_Other', cookie)).json().puzzle;
    expect(italian.id).toBe('aaa01');
    await req('POST', '/api/puzzles/aaa01/attempt', cookie, { solved: false });
    expect((await req('GET', '/api/puzzles/next?opening=Italian_Game', cookie)).statusCode).toBe(404);

    const [user] = await ctx.db.select().from(users).where(eq(users.username, 'solver'));
    expect(user!.puzzleRating).toBeLessThan(1517);
    expect((await req('GET', '/api/puzzles/stats', cookie)).json()).toMatchObject({ attempts: 2, solved: 1, rating: user!.puzzleRating });
  });

  it('rejects bad ids and tags', async () => {
    const cookie = await registerUser(ctx, 'badinput');
    expect((await req('GET', "/api/puzzles/next?opening=x'y", cookie)).statusCode).toBe(400);
    expect((await req('POST', '/api/puzzles/nope/attempt', cookie, { solved: true })).statusCode).toBe(404);
  });
});
