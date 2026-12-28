import { EXPLORER_RATINGS, EXPLORER_SPEEDS, type ExplorerResult } from '@chess/shared';
import { validateFen } from 'chess.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';
import { ApiError } from '../lib/errors';

const EXPLORER = 'https://explorer.lichess.ovh/lichess';
const CACHE_SIZE = 5000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const list = <T extends string>(allowed: readonly T[]) =>
  z
    .string()
    .max(200)
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(allowed)).min(1));

const Query = z.object({
  fen: z
    .string()
    .max(100)
    .refine((fen) => validateFen(fen).ok),
  speeds: list(EXPLORER_SPEEDS).optional(),
  ratings: list(EXPLORER_RATINGS.map(String) as [string, ...string[]]).optional(),
});

/**
 * The Lichess database of the opening explorer needs an API token, so logged-in users query it
 * through the server (LICHESS_TOKEN). Answers are cached, and requests go to Lichess one at a
 * time, as Lichess asks API clients to do. The masters database is open: the browser asks it directly.
 */
export const explorerRoutes: FastifyPluginAsync<{ token: string | undefined; fetchFn: typeof fetch }> = async (app, { token, fetchFn }) => {
  const cache = new Map<string, { at: number; data: ExplorerResult }>();
  let queue: Promise<unknown> = Promise.resolve();
  let pausedUntil = 0;

  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  app.get('/lichess', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    if (!token) throw new ApiError(503, 'not_configured');
    const q = Query.parse(req.query);
    const params = new URLSearchParams({ variant: 'standard', fen: q.fen, moves: '12', topGames: '0', recentGames: '0' });
    if (q.speeds) params.set('speeds', q.speeds.join(','));
    if (q.ratings) params.set('ratings', q.ratings.join(','));
    const key = params.toString();

    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

    const task = queue.then(async () => {
      if (Date.now() < pausedUntil) throw new ApiError(429, 'rate_limited');
      let res: Response;
      try {
        res = await fetchFn(`${EXPLORER}?${key}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
      } catch {
        throw new ApiError(502, 'upstream_unavailable');
      }
      if (res.status === 429) {
        pausedUntil = Date.now() + 60_000; // Lichess: after a 429, wait a full minute
        throw new ApiError(429, 'rate_limited');
      }
      if (!res.ok) {
        req.log.warn({ status: res.status }, 'lichess explorer error');
        throw new ApiError(502, 'upstream_unavailable');
      }
      const data = (await res.json()) as ExplorerResult;
      cache.set(key, { at: Date.now(), data });
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
      return data;
    });
    queue = task.catch(() => {});
    return task;
  });
};
