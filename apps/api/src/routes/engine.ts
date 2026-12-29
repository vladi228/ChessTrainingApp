import { ENGINE_MAX_DEPTH, ENGINE_MAX_MOVES, ENGINE_MAX_MOVETIME, type EngineSearch, gameOverResult, isSafeFen, isUciMove, type ServerEngineInfo } from '@chess/shared';
import { validateFen } from 'chess.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';
import type { EngineServers } from '../engine/servers';
import { ApiError } from '../lib/errors';

const Fen = z
  .string()
  .max(100)
  .refine((fen) => isSafeFen(fen) && validateFen(fen).ok);
const Move = z.string().refine(isUciMove);

const Search = z
  .object({
    fen: Fen,
    depth: z.int().min(1).max(ENGINE_MAX_DEPTH),
    movetime: z.int().min(1).max(ENGINE_MAX_MOVETIME).optional(),
    searchmoves: z.array(Move).min(1).max(256).optional(),
    startFen: Fen.optional(),
    moves: z.array(Move).max(ENGINE_MAX_MOVES).optional(),
  })
  .refine((s) => (s.startFen === undefined) === (s.moves === undefined));

/**
 * The server's engines for game reviews (logged-in users). The browser asks how many searches the
 * server runs at once and sends that many positions side by side, next to its own engines.
 */
export const engineRoutes: FastifyPluginAsync<{ servers: EngineServers | null }> = async (app, { servers }) => {
  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  app.get('/', async (): Promise<ServerEngineInfo> => (servers ? servers.info() : { slots: 0, name: null }));

  // A 60-move review with second looks is about 150 searches.
  app.post('/search', { config: { rateLimit: { max: 1200, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!servers) throw new ApiError(503, 'not_configured');
    const search: EngineSearch = Search.parse(req.body);
    const over = gameOverResult(search.fen);
    if (over) return over;

    // The browser gave up (review cancelled): stop the search on the engine too.
    const ctrl = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) ctrl.abort();
    });
    return servers.search(search, ctrl.signal);
  });
};
