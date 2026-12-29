import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  ENGINE_MAX_DEPTH,
  ENGINE_MAX_MOVES,
  ENGINE_MAX_MOVETIME,
  type EngineResult,
  type EngineSearch,
  isSafeFen,
  isUciMove,
} from '@chess/shared';
import { PoolBusyError, type PooledProcess, type ProcessPool } from './pool';

export interface SearchingProcess extends PooledProcess {
  search(req: EngineSearch, signal?: AbortSignal): Promise<EngineResult>;
}

const MAX_BODY = 32 * 1024;

/** The API checks requests already; this check makes sure only chess data reaches Stockfish. */
export function parseSearch(body: unknown): EngineSearch | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  const moves = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every((m) => typeof m === 'string' && isUciMove(m));
  if (typeof b.fen !== 'string' || !isSafeFen(b.fen)) return null;
  if (!Number.isInteger(b.depth) || (b.depth as number) < 1 || (b.depth as number) > ENGINE_MAX_DEPTH) return null;
  if (b.movetime !== undefined && (!Number.isInteger(b.movetime) || (b.movetime as number) < 1 || (b.movetime as number) > ENGINE_MAX_MOVETIME)) return null;
  if (b.searchmoves !== undefined && !moves(b.searchmoves, 256)) return null;
  if ((b.startFen === undefined) !== (b.moves === undefined)) return null;
  if (b.startFen !== undefined && (typeof b.startFen !== 'string' || !isSafeFen(b.startFen) || !moves(b.moves, ENGINE_MAX_MOVES))) return null;
  return {
    fen: b.fen,
    depth: b.depth as number,
    movetime: b.movetime as number | undefined,
    searchmoves: b.searchmoves as string[] | undefined,
    startFen: b.startFen as string | undefined,
    moves: b.moves as string[] | undefined,
  };
}

function send(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createApp<P extends SearchingProcess>(deps: {
  pool: ProcessPool<P>;
  name: () => string | null;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}): Server {
  const { pool, name, log } = deps;
  return createServer(async (req, res) => {
    const path = req.url?.split('?')[0];
    if (req.method === 'GET' && path === '/healthz') return send(res, 200, { ok: true });
    if (req.method === 'GET' && path === '/info') return send(res, 200, { slots: pool.size, name: name(), ...pool.stats() });
    if (req.method !== 'POST' || path !== '/search') return send(res, 404, { error: 'not_found' });

    let search: EngineSearch | null;
    try {
      search = parseSearch(await readJson(req));
    } catch {
      search = null;
    }
    if (!search) return send(res, 400, { error: 'validation' });

    // The caller gave up (the review was cancelled): stop the search, free the process.
    const aborted = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) aborted.abort();
    });
    try {
      const result = await pool.run((p) => p.search(search, aborted.signal), aborted.signal);
      if (!aborted.signal.aborted) send(res, 200, result);
    } catch (err) {
      if (aborted.signal.aborted) return;
      if (err instanceof PoolBusyError) return send(res, 503, { error: 'busy' });
      log('search failed', { error: String(err) });
      send(res, 500, { error: 'engine' });
    }
  });
}
