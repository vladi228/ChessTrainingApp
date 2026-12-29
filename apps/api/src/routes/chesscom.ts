import { CHESSCOM_USERNAME_PATTERN } from '@chess/shared';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';
import { CHESSCOM_API, ChesscomError, chesscomGetWithHeaders } from '../chesscom/client';
import { isSettledMonth } from '../chesscom/importer';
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

  const pass = async <T>(url: string, reply: FastifyReply): Promise<T> => {
    try {
      const { data, headers } = await chesscomGetWithHeaders<T>(url, fetchFn, 1000);
      // When Chess.com last rebuilt the list: the page tells the user how fresh it is.
      const modified = Date.parse(headers.get('last-modified') ?? '');
      if (Number.isFinite(modified)) reply.header('last-modified', new Date(modified).toUTCString());
      return data;
    } catch (err) {
      if (err instanceof ChesscomError && err.code === 'chesscom_user_not_found') throw new ApiError(404, 'not_found');
      if (err instanceof ChesscomError && err.code === 'chesscom_rate_limited') throw new ApiError(429, 'rate_limited');
      throw new ApiError(502, 'upstream_unavailable');
    }
  };

  app.get('/player/:username/games/archives', { config: limit }, async (req, reply) => {
    const { username } = ArchivesParams.parse(req.params);
    reply.header('cache-control', 'private, max-age=60');
    return pass(`${CHESSCOM_API}/${username.toLowerCase()}/games/archives`, reply);
  });

  app.get('/player/:username/games/:year/:month', { config: limit }, async (req, reply) => {
    const { username, year, month } = MonthParams.parse(req.params);
    // Months that are over (and settled on Chess.com's side) never change.
    reply.header('cache-control', isSettledMonth(`/${year}/${month}`) ? 'private, max-age=86400' : 'private, max-age=60');
    return pass(`${CHESSCOM_API}/${username.toLowerCase()}/games/${year}/${month}`, reply);
  });
};
