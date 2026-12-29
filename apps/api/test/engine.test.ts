import { describe, expect, it } from 'vitest';
import { EngineServers } from '../src/engine/servers';
import { ORIGIN, registerUser, useTestApp } from './helpers';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const MATED = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
const RESULT = { score: { type: 'cp', value: 31 }, best: 'e2e4', second: { type: 'cp', value: 20 }, depth: 18 };

/** Two fake engine pods with 2 slots each; searches finish when the test says so. */
function fakePods() {
  const calls: { url: string; body: unknown }[] = [];
  const pending: (() => void)[] = [];
  let failing: string | null = null;
  let hold = false;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (failing && url.startsWith(failing)) throw new Error('connection refused');
    if (url.endsWith('/info')) return new Response(JSON.stringify({ slots: 2, name: 'Stockfish 19' }));
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    if (hold) await new Promise<void>((r) => pending.push(r));
    return new Response(JSON.stringify(RESULT));
  }) as typeof fetch;
  const servers = new EngineServers('engine.test', 3100, fetchFn, async () => ['10.0.0.1', '10.0.0.2']);
  return {
    servers,
    calls,
    pending,
    hold: (v: boolean) => (hold = v),
    fail: (prefix: string | null) => (failing = prefix),
  };
}

describe('server engines', () => {
  const pods = fakePods();
  const ctx = useTestApp({}, { engineServers: pods.servers });
  const search = (cookie: string | undefined, body: unknown) =>
    ctx.app.inject({ method: 'POST', url: '/api/engine/search', headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) }, payload: body as object });

  it('reports the slots of every pod and searches on them', async () => {
    const cookie = await registerUser(ctx, 'engine1');
    const info = await ctx.app.inject({ url: '/api/engine', headers: { cookie } });
    expect(info.json()).toEqual({ slots: 4, name: 'Stockfish 19' });

    const res = await search(cookie, { fen: START, depth: 18, movetime: 20000, startFen: START, moves: [] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(RESULT);
    expect(pods.calls[0]!.url).toMatch(/^http:\/\/10\.0\.0\.[12]:3100\/search$/);
  });

  it('answers finished games itself and validates input', async () => {
    const cookie = await registerUser(ctx, 'engine2');
    const before = pods.calls.length;
    expect((await search(cookie, { fen: MATED, depth: 18 })).json().score).toEqual({ type: 'mate', value: -1 });
    expect(pods.calls.length).toBe(before);

    expect((await search(cookie, { fen: `${START}\nquit`, depth: 18 })).statusCode).toBe(400);
    expect((await search(cookie, { fen: START, depth: 99 })).statusCode).toBe(400);
    expect((await search(cookie, { fen: START, depth: 18, moves: ['e2e4'] })).statusCode).toBe(400); // moves without startFen
    expect((await search(cookie, { fen: START, depth: 18, searchmoves: ['e2e4;quit'] })).statusCode).toBe(400);
    expect((await search(undefined, { fen: START, depth: 18 })).statusCode).toBe(401);
  });

  it('spreads searches over the pods and never gives a pod more than its slots', async () => {
    const cookie = await registerUser(ctx, 'engine3');
    pods.calls.length = 0;
    pods.hold(true);
    const running = Array.from({ length: 6 }, () => search(cookie, { fen: START, depth: 12 }));
    for (let i = 0; i < 100 && pods.calls.length < 4; i++) await new Promise((r) => setTimeout(r, 5));
    expect(pods.calls.length).toBe(4); // 2 pods × 2 slots; 2 searches wait
    const perPod = (ip: string) => pods.calls.filter((c) => c.url.includes(ip)).length;
    expect([perPod('10.0.0.1'), perPod('10.0.0.2')]).toEqual([2, 2]);
    pods.hold(false);
    while (pods.calls.length < 6 || pods.pending.length) {
      pods.pending.shift()?.();
      await new Promise((r) => setTimeout(r, 5));
    }
    for (const r of await Promise.all(running)) expect(r.statusCode).toBe(200);
  });

  it('stops using a pod that fails', async () => {
    const cookie = await registerUser(ctx, 'engine4');
    pods.fail('http://10.0.0.1');
    const results = await Promise.all(Array.from({ length: 4 }, () => search(cookie, { fen: START, depth: 12 })));
    // At most the first search per slot of the broken pod fails; after that only the healthy pod is used.
    expect(results.filter((r) => r.statusCode === 200).length).toBeGreaterThanOrEqual(2);
    expect(results.every((r) => r.statusCode === 200 || r.statusCode === 502)).toBe(true);
    const after = await search(cookie, { fen: START, depth: 12 });
    expect(after.statusCode).toBe(200);
    pods.fail(null);
  });
});

describe('without an engine service', () => {
  const ctx = useTestApp();
  it('has no slots, and searches say so', async () => {
    const cookie = await registerUser(ctx, 'noengine');
    expect((await ctx.app.inject({ url: '/api/engine', headers: { cookie } })).json()).toEqual({ slots: 0, name: null });
    const res = await ctx.app.inject({ method: 'POST', url: '/api/engine/search', headers: { cookie, origin: ORIGIN }, payload: { fen: START, depth: 12 } });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'not_configured' });
  });
});
