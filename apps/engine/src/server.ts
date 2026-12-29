import { availableParallelism } from 'node:os';
import { createApp } from './app';
import { ProcessPool } from './pool';
import { StockfishProcess } from './stockfish';

/**
 * Engine service: native Stockfish for game reviews, called by the API only (inside the cluster).
 *   GET  /healthz  alive
 *   GET  /info     { slots, name }: how many searches it runs at once
 *   POST /search   EngineSearch → EngineResult
 */
const int = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v > 0 ? v : fallback;
};

const port = int('PORT', 3100);
const host = process.env.HOST ?? '0.0.0.0';
const stockfishPath = process.env.STOCKFISH_PATH ?? 'stockfish';
const hashMb = int('ENGINE_HASH_MB', 64);
const size = int('ENGINE_PROCS', Math.max(1, availableParallelism() - 1));

const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ time: Date.now(), msg, ...extra }));

let name: string | null = null;
const pool = new ProcessPool<StockfishProcess>({
  size,
  idleMs: int('ENGINE_IDLE_MS', 60_000),
  maxQueue: int('ENGINE_MAX_QUEUE', 200),
  start: async () => {
    const p = await StockfishProcess.start(stockfishPath, hashMb);
    name = p.name;
    log('engine started', { name: p.name, ...pool.stats() });
    return p;
  },
});

const server = createApp({ pool, name: () => name, log });

// Start one engine now to learn its name (and fail early if the binary is broken); with nothing to
// do it is stopped again after the idle time.
pool.run(async () => {}).catch((err: unknown) => log('engine failed to start', { error: String(err) }));

server.listen(port, host, () => log('listening', { port, slots: size, hashMb }));

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    pool.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
