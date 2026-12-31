import type { GameLookup, ImportStatus, OpeningBook, ReviewStatus } from '@chess/shared';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../app';
import type { ChesscomImporter } from '../chesscom/importer';
import { analysisMoves, gameAnalyses, games } from '../db/schema';
import { ApiError } from '../lib/errors';
import { toGameAnalysis, toGameDetail, toGameSummary } from '../lib/games';
import { GamesQuery, IdParams, LookupBody, SaveAnalysisBody } from '../lib/validation';
import { claimNextGame, reviewCounts, setClaim } from '../review/queue';
import { saveAnalysis } from '../review/save';
import type { ReviewWorker } from '../review/worker';

export const gamesRoutes: FastifyPluginAsync<{
  importer: ChesscomImporter;
  book: OpeningBook;
  worker: ReviewWorker | null;
  autoImportMinutes: number | null;
}> = async (app, { importer, book, worker, autoImportMinutes }) => {
  const { db } = app;

  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  const importStatus = async (userId: string): Promise<ImportStatus> => ({ ...(await importer.status(userId)), autoImportMinutes });

  app.get('/import', async (req) => importStatus(req.user!.id));

  app.post('/import', async (req, reply) => {
    void importer.start(req.user!.id, req.user!.chesscomUsername);
    return reply.status(202).send(await importStatus(req.user!.id));
  });

  /** Review progress of the user's rated games, and what the server's background review is doing. */
  app.get('/review-status', async (req): Promise<ReviewStatus> => {
    const counts = await reviewCounts(db, req.user!.id);
    const current = worker?.status().current;
    return {
      ...counts,
      server: { available: !!worker, enabled: !!worker && req.user!.serverReview, reviewingYours: !!current && current.userId === req.user!.id, progress: current?.userId === req.user!.id ? { done: current.done, total: current.total } : null },
    };
  });

  /** The browser's review queue: claims the user's next rated game without a review (null: none left). */
  app.post('/review-next', async (req) => {
    const game = await claimNextGame(db, { userId: req.user!.id });
    return { game: game ? toGameDetail(game, null) : null };
  });

  /** The browser stopped before reviewing a claimed game: someone else may take it. */
  app.delete('/:id/claim', async (req, reply) => {
    await setClaim(db, IdParams.parse(req.params).id, null, req.user!.id);
    return reply.status(204).send();
  });

  /** Which of these game links (the analysis board's lists) are imported games of mine, and reviewed. */
  app.post('/lookup', async (req): Promise<{ games: GameLookup[] }> => {
    const { urls } = LookupBody.parse(req.body);
    if (urls.length === 0) return { games: [] };
    const rows = await db
      .select({ url: games.url, id: games.id, reviewed: gameAnalyses.gameId })
      .from(games)
      .leftJoin(gameAnalyses, eq(gameAnalyses.gameId, games.id))
      .where(and(eq(games.userId, req.user!.id), inArray(games.url, urls)));
    return { games: rows.map((r) => ({ url: r.url, id: r.id, reviewed: r.reviewed !== null })) };
  });

  app.get('/', async (req) => {
    const q = GamesQuery.parse(req.query);
    const filters: SQL[] = [eq(games.userId, req.user!.id)];
    if (q.timeClass) filters.push(eq(games.timeClass, q.timeClass));
    if (q.color) filters.push(eq(games.myColor, q.color));
    if (q.result) filters.push(eq(games.result, q.result));
    if (q.analyzed === 'yes') filters.push(isNotNull(gameAnalyses.gameId));
    if (q.analyzed === 'no') filters.push(isNull(gameAnalyses.gameId));
    const where = and(...filters);

    const rows = await db
      .select({ game: games, accuracyWhite: gameAnalyses.accuracyWhite, accuracyBlack: gameAnalyses.accuracyBlack })
      .from(games)
      .leftJoin(gameAnalyses, eq(gameAnalyses.gameId, games.id))
      .where(where)
      .orderBy(desc(games.playedAt), desc(games.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const [total] = await db
      .select({ n: count() })
      .from(games)
      .leftJoin(gameAnalyses, eq(gameAnalyses.gameId, games.id))
      .where(where);

    return {
      games: rows.map((r) =>
        toGameSummary(r.game, r.accuracyWhite != null ? { accuracyWhite: r.accuracyWhite, accuracyBlack: r.accuracyBlack! } : null),
      ),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  });

  async function loadGame(userId: string, id: string) {
    const [row] = await db
      .select({ game: games, analysis: gameAnalyses })
      .from(games)
      .leftJoin(gameAnalyses, eq(gameAnalyses.gameId, games.id))
      .where(and(eq(games.id, id), eq(games.userId, userId)))
      .limit(1);
    if (!row) throw new ApiError(404, 'not_found');
    const moves = row.analysis
      ? await db.select().from(analysisMoves).where(eq(analysisMoves.gameId, id)).orderBy(asc(analysisMoves.ply))
      : [];
    return {
      game: toGameDetail(row.game, row.analysis),
      analysis: row.analysis ? toGameAnalysis(row.analysis, moves) : null,
    };
  }

  app.get('/:id', async (req) => loadGame(req.user!.id, IdParams.parse(req.params).id));

  /**
   * Saves a review. The browser sends the raw engine evaluations; classifications and accuracy
   * are computed here with the shared code, so stored reviews are always consistent.
   */
  app.put('/:id/analysis', { bodyLimit: 512 * 1024 }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = SaveAnalysisBody.parse(req.body);
    const [game] = await db
      .select()
      .from(games)
      .where(and(eq(games.id, id), eq(games.userId, req.user!.id)))
      .limit(1);
    if (!game) throw new ApiError(404, 'not_found');

    await saveAnalysis(db, game, body, book);

    return loadGame(req.user!.id, id);
  });
};
