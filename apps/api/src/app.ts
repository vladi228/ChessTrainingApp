import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { OpeningBook } from '@chess/shared';
import openingData from '@chess/shared/openings-data';
import { ZodError } from 'zod';
import { SESSION_COOKIE, validateSession } from './auth/session';
import { AutoImporter } from './chesscom/autoImport';
import { ChesscomImporter } from './chesscom/importer';
import { EngineServers } from './engine/servers';
import { fillMissingPhases } from './review/phases';
import { ReviewWorker } from './review/worker';
import { statsRoutes } from './routes/stats';
import type { Config } from './config';
import type { Db } from './db';
import type { User } from './db/schema';
import { ApiError } from './lib/errors';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { chesscomRoutes } from './routes/chesscom';
import { engineRoutes } from './routes/engine';
import { explorerRoutes } from './routes/explorer';
import { gamesRoutes } from './routes/games';
import { healthRoutes } from './routes/health';
import { meRoutes } from './routes/me';
import { puzzlesRoutes } from './routes/puzzles';
import { trainingRoutes } from './routes/training';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
    sessionToken: string | null;
  }
  interface FastifyInstance {
    config: Config;
    db: Db;
    setSessionCookie: (reply: FastifyReply, token: string, expiresAt: Date) => void;
    clearSessionCookie: (reply: FastifyReply) => void;
    importer: ChesscomImporter;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AppOptions {
  config: Config;
  db: Db;
  pingDb: () => Promise<void>;
  /** Replaces fetch for Chess.com requests (tests). */
  chesscomFetch?: typeof fetch;
  /** Replaces fetch for Lichess explorer requests (tests). */
  explorerFetch?: typeof fetch;
  /** Replaces the engine service's pods (tests). */
  engineServers?: EngineServers | null;
}

export async function buildApp({ config, db, pingDb, chesscomFetch, explorerFetch, engineServers }: AppOptions) {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL, redact: ['req.headers.cookie'] },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  });

  app.decorate('config', config);
  app.decorate('db', db);
  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', null);

  // JSON only: no text/plain parser means no "simple" cross-site form posts.
  app.removeContentTypeParser('text/plain');

  await app.register(cookie);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => ({ statusCode: 429, error: 'rate_limited' }),
  });

  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: config.COOKIE_SECURE };
  app.decorate('setSessionCookie', (reply: FastifyReply, token: string, expiresAt: Date) => {
    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
  });
  app.decorate('clearSessionCookie', (reply: FastifyReply) => {
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
  });

  // Defense in depth on top of SameSite=Lax: requests that change data must come from our own site.
  app.addHook('onRequest', async (req) => {
    if (!config.APP_ORIGIN || SAFE_METHODS.has(req.method)) return;
    if (req.headers.origin !== config.APP_ORIGIN) throw new ApiError(403, 'bad_origin');
  });

  // Load the logged-in user (if any) for every request.
  app.addHook('preHandler', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const session = await validateSession(db, token);
    if (!session) {
      app.clearSessionCookie(reply);
      return;
    }
    req.user = session.user;
    req.sessionToken = token;
    if (session.renewed) app.setSessionCookie(reply, token, session.expiresAt);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) return reply.status(err.statusCode).send({ error: err.code });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'invalid_input' });
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 429) return reply.status(429).send({ error: 'rate_limited' });
    if (status && status >= 400 && status < 500) return reply.status(status).send({ error: 'invalid_input' });
    req.log.error(err);
    return reply.status(500).send({ error: 'internal' });
  });

  const book = new OpeningBook(openingData);
  const importer = new ChesscomImporter(db, book, app.log, chesscomFetch ?? fetch, chesscomFetch ? 0 : 300);
  app.decorate('importer', importer);

  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'not_found' }));

  const servers = engineServers !== undefined ? engineServers : config.ENGINE_HOST ? new EngineServers(config.ENGINE_HOST, config.ENGINE_PORT) : null;
  // Background reviews on the engine service (not in tests: they drive a worker themselves).
  const worker = servers && config.REVIEW_WORKER && config.NODE_ENV !== 'test' ? new ReviewWorker(db, servers, book, app.log, config.REVIEW_WORKER_DEPTH) : null;
  if (config.NODE_ENV !== 'test') {
    app.addHook('onReady', async () => {
      void fillMissingPhases(db).then(
        (n) => n && app.log.info({ games: n }, 'game phases filled in'),
        (err) => app.log.warn({ err }, 'filling in game phases failed'),
      );
    });
  }
  if (worker) {
    app.addHook('onReady', async () => worker.start());
    app.addHook('onClose', async () => worker.stop());
  }
  const autoImportMinutes = config.AUTO_IMPORT_MINUTES || null;
  const autoImporter = autoImportMinutes && config.NODE_ENV !== 'test' ? new AutoImporter(db, importer, app.log, autoImportMinutes) : null;
  if (autoImporter) {
    app.addHook('onReady', async () => autoImporter.start());
    app.addHook('onClose', async () => autoImporter.stop());
  }

  await app.register(
    async (api) => {
      await api.register(healthRoutes, { pingDb });
      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(meRoutes, { prefix: '/me' });
      await api.register(adminRoutes, { prefix: '/admin' });
      await api.register(gamesRoutes, { prefix: '/games', importer, book, worker, autoImportMinutes });
      await api.register(chesscomRoutes, { prefix: '/chesscom', fetchFn: chesscomFetch ?? fetch });
      await api.register(explorerRoutes, { prefix: '/explorer', token: config.LICHESS_TOKEN, fetchFn: explorerFetch ?? fetch });
      await api.register(engineRoutes, { prefix: '/engine', servers });
      await api.register(trainingRoutes, { prefix: '/training' });
      await api.register(puzzlesRoutes, { prefix: '/puzzles' });
      await api.register(statsRoutes, { prefix: '/stats' });
    },
    { prefix: '/api' },
  );

  return app;
}

export function requireUser(req: FastifyRequest): User {
  if (!req.user) throw new ApiError(401, 'unauthorized');
  return req.user;
}

export function requireAdmin(req: FastifyRequest): User {
  const user = requireUser(req);
  if (!user.isAdmin) throw new ApiError(403, 'forbidden');
  return user;
}
