import { describe, expect, it } from 'vitest';
import { registerUser, useTestApp } from './helpers';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const RESULT = { white: 10, draws: 5, black: 7, moves: [{ uci: 'e2e4', san: 'e4', white: 6, draws: 2, black: 3 }] };

describe('explorer without a token', () => {
  const ctx = useTestApp();
  it('says it is not configured', async () => {
    const cookie = await registerUser(ctx, 'notoken');
    const res = await ctx.app.inject({ url: `/api/explorer/lichess?fen=${encodeURIComponent(START)}`, headers: { cookie } });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'not_configured' });
  });
});

describe('explorer with a token', () => {
  const calls: { url: string; auth: string | null }[] = [];
  let status = 200;
  const ctx = useTestApp({ LICHESS_TOKEN: 'test-token' }, {
    explorerFetch: (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
      return status === 200 ? new Response(JSON.stringify(RESULT)) : new Response('', { status });
    }) as typeof fetch,
  });
  const get = (query: string, cookie?: string) => ctx.app.inject({ url: `/api/explorer/lichess?${query}`, headers: cookie ? { cookie } : {} });

  it('forwards with the token, filters, and caches', async () => {
    const cookie = await registerUser(ctx, 'explorer1');
    const q = `fen=${encodeURIComponent(START)}&speeds=blitz,rapid&ratings=1600,1800`;
    const first = await get(q, cookie);
    expect(first.statusCode).toBe(200);
    expect(first.json().moves[0].san).toBe('e4');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.auth).toBe('Bearer test-token');
    expect(calls[0]!.url).toContain('speeds=blitz%2Crapid');
    expect(calls[0]!.url).toContain('ratings=1600%2C1800');
    await get(q, cookie);
    expect(calls).toHaveLength(1); // cached
  });

  it('validates input, needs login and backs off after a 429', async () => {
    const cookie = await registerUser(ctx, 'explorer2');
    expect((await get('fen=not-a-fen', cookie)).statusCode).toBe(400);
    expect((await get(`fen=${encodeURIComponent(START)}&speeds=hyperbullet`, cookie)).statusCode).toBe(400);
    expect((await get(`fen=${encodeURIComponent(START)}&ratings=1500`, cookie)).statusCode).toBe(400);
    expect((await get(`fen=${encodeURIComponent(START)}`)).statusCode).toBe(401);

    status = 429;
    const other = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect((await get(`fen=${encodeURIComponent(other)}`, cookie)).statusCode).toBe(429);
    const before = calls.length;
    status = 200;
    expect((await get(`fen=${encodeURIComponent(other)}&speeds=rapid`, cookie)).statusCode).toBe(429); // paused for a minute
    expect(calls.length).toBe(before);
  });
});
