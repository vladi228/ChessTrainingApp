import { CHESSCOM_USERNAME_PATTERN } from '@chess/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';
import { CHESSCOM_API, ChesscomError, chesscomGet } from '../chesscom/client';
import { ApiError } from '../lib/errors';

const Username = z.string().regex(CHESSCOM_USERNAME_PATTERN);
const ArchivesParams = z.object({ username: Username });
const MonthParams = z.object({ username: Username, year: z.string().regex(/^\d{4}$/), month: z.string().regex(/^(0[1-9]|1[0-2])$/) });

/**
 * Chess.com game lists for the analysis board's "load a game" search. Browsers are sometimes
 * blocked by Chess.com's bot protection, so logged-in users get them through the server.
 * Only these two read-only endpoints are passed through: this is not a general proxy.
 */
export const chesscomRoutes: FastifyPluginAsync<{ fetchFn: typeof fetch }> = async (app, { fetchFn }) => {
  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });
  const limit = { rateLimit: { max: 60, timeWindow: '1 minute' } };

  const pass = async <T>(url: string): Promise<T> => {
    try {
      return await chesscomGet<T>(url, fetchFn, 1000);
    } catch (err) {
      if (err instanceof ChesscomError && err.code === 'chesscom_user_not_found') throw new ApiError(404, 'not_found');
      if (err instanceof ChesscomError && err.code === 'chesscom_rate_limited') throw new ApiError(429, 'rate_limited');
      throw new ApiError(502, 'upstream_unavailable');
    }
  };

  app.get('/player/:username/games/archives', { config: limit }, async (req, reply) => {
    const { username } = ArchivesParams.parse(req.params);
    reply.header('cache-control', 'private, max-age=300');
    return pass(`${CHESSCOM_API}/${username.toLowerCase()}/games/archives`);
  });

  app.get('/player/:username/games/:year/:month', { config: limit }, async (req, reply) => {
    const { username, year, month } = MonthParams.parse(req.params);
    const now = new Date();
    const past = Number(year) * 12 + Number(month) < now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;
    // Finished months never change.
    reply.header('cache-control', past ? 'private, max-age=86400' : 'private, max-age=60');
    return pass(`${CHESSCOM_API}/${username.toLowerCase()}/games/${year}/${month}`);
  });
};
