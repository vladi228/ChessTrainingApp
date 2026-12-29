import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, parseSearch } from '../src/app';
import { PoolBusyError, ProcessPool } from '../src/pool';
import { StockfishProcess } from '../src/stockfish';

const FAKE = fileURLToPath(new URL('./fake-stockfish.mjs', import.meta.url));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('parseSearch', () => {
  it('accepts a review request', () => {
    expect(parseSearch({ fen: AFTER_E4, depth: 18, movetime: 20000, startFen: START, moves: ['e2e4'] })).toMatchObject({ fen: AFTER_E4, depth: 18 });
  });

  it('rejects requests that are not plain chess data', () => {
    expect(parseSearch({ fen: `${START}\nquit`, depth: 18 })).toBeNull();
    expect(parseSearch({ fen: START, depth: 0 })).toBeNull();
    expect(parseSearch({ fen: START, depth: 18.5 })).toBeNull();
    expect(parseSearch({ fen: START, depth: 99 })).toBeNull();
    expect(parseSearch({ fen: START, depth: 18, movetime: 10 ** 9 })).toBeNull();
    expect(parseSearch({ fen: START, depth: 18, searchmoves: ['e2e4 quit'] })).toBeNull();
    expect(parseSearch({ fen: START, depth: 18, moves: ['e2e4'] })).toBeNull(); // moves without a start position
    expect(parseSearch(null)).toBeNull();
  });
});

describe('StockfishProcess', () => {
  it('runs a search and reports White’s point of view', async () => {
    const p = await StockfishProcess.start(FAKE, 16);
    try {
      expect(p.name).toBe('FakeFish 1');
      // Black to move: the fake's +35 for the side to move is -35 for White.
      expect(await p.search({ fen: AFTER_E4, depth: 10 })).toEqual({
        score: { type: 'cp', value: -35 },
        best: 'e2e4',
        second: { type: 'cp', value: -10 },
        pv: ['e2e4', 'e7e5'],
        depth: 10,
      });
    } finally {
      p.kill();
    }
  });

  it('stops a search when asked and stays usable', async () => {
    const p = await StockfishProcess.start(FAKE, 16);
    try {
      const ctrl = new AbortController();
      const running = p.search({ fen: START, depth: 30 }, ctrl.signal); // the fake only stops when told
      ctrl.abort();
      await expect(running).resolves.toMatchObject({ best: 'e2e4' });
      await expect(p.search({ fen: START, depth: 5 })).resolves.toMatchObject({ depth: 5 });
    } finally {
      p.kill();
    }
  });

  it('fails cleanly when the binary does not exist', async () => {
    await expect(StockfishProcess.start('/nonexistent/stockfish', 16)).rejects.toThrow();
  });
});

describe('ProcessPool', () => {
  const fake = () => ({ busy: false, dead: false, lastUsed: 0, kill() { this.dead = true; } });

  it('starts processes only when needed and stops idle ones', async () => {
    let started = 0;
    const pool = new ProcessPool({ size: 2, idleMs: 1000, maxQueue: 10, start: async () => (started++, fake()) });
    expect(pool.stats().running).toBe(0);
    await Promise.all([1, 2, 3, 4].map(() => pool.run(() => new Promise((r) => setTimeout(r, 10)))));
    expect(started).toBe(2); // never more than `size`, the rest waited
    expect(pool.stats()).toEqual({ running: 2, busy: 0, queued: 0 });
    pool.reap(Date.now() + 1000);
    expect(pool.stats().running).toBe(0);
    pool.close();
  });

  it('refuses work beyond its queue', async () => {
    const pool = new ProcessPool({ size: 1, idleMs: 1000, maxQueue: 1, start: async () => fake() });
    let release!: () => void;
    const first = pool.run(() => new Promise<void>((r) => (release = r)));
    await new Promise((r) => setTimeout(r, 0));
    const second = pool.run(async () => {});
    await expect(pool.run(async () => {})).rejects.toBeInstanceOf(PoolBusyError);
    release();
    await Promise.all([first, second]);
    pool.close();
  });
});

describe('HTTP server', () => {
  const pool = new ProcessPool<StockfishProcess>({ size: 2, idleMs: 60_000, maxQueue: 10, start: () => StockfishProcess.start(FAKE, 16) });
  const server = createApp({ pool, name: () => 'FakeFish 1', log: () => {} });
  let base = '';

  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    pool.close();
    server.close();
  });

  it('answers /info and /search', async () => {
    expect(await (await fetch(`${base}/info`)).json()).toMatchObject({ slots: 2, name: 'FakeFish 1' });
    const res = await fetch(`${base}/search`, { method: 'POST', body: JSON.stringify({ fen: START, depth: 8 }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ score: { type: 'cp', value: 35 }, best: 'e2e4', second: { type: 'cp', value: 10 }, pv: ['e2e4', 'e7e5'], depth: 8 });
  });

  it('rejects bad requests', async () => {
    expect((await fetch(`${base}/search`, { method: 'POST', body: 'not json' })).status).toBe(400);
    expect((await fetch(`${base}/search`, { method: 'POST', body: JSON.stringify({ fen: `${START}\nquit`, depth: 8 }) })).status).toBe(400);
    expect((await fetch(`${base}/nothing`)).status).toBe(404);
  });

  it('frees the engine when the caller hangs up', async () => {
    const ctrl = new AbortController();
    // Depth 30: the fake searches until it is told to stop.
    const req = fetch(`${base}/search`, { method: 'POST', body: JSON.stringify({ fen: START, depth: 30 }), signal: ctrl.signal });
    for (let i = 0; i < 100 && pool.stats().busy === 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(pool.stats().busy).toBe(1);
    ctrl.abort();
    await req.catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
    expect(pool.stats().busy).toBe(0);
  });
});
