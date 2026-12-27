import type { OpeningBook } from '@chess/shared';
import { and, asc, count, desc, eq, isNotNull, isNull, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../app';
import type { ChesscomImporter } from '../chesscom/importer';
import { analysisMoves, gameAnalyses, games } from '../db/schema';
import { ApiError } from '../lib/errors';
import { toGameAnalysis, toGameDetail, toGameSummary } from '../lib/games';
import { GamesQuery, IdParams, SaveAnalysisBody } from '../lib/validation';
import { buildReview } from '../review/build';

export const gamesRoutes: FastifyPluginAsync<{ importer: ChesscomImporter; book: OpeningBook }> = async (app, { importer, book }) => {
  const { db } = app;

  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  app.get('/import', async (req) => importer.status(req.user!.id));

  app.post('/import', async (req, reply) => {
    void importer.start(req.user!.id, req.user!.chesscomUsername);
    return reply.status(202).send(await importer.status(req.user!.id));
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

    const { history, review, whiteStarts } = buildReview(game.pgn, body.evals, book);

    await db.transaction(async (tx) => {
      await tx.delete(gameAnalyses).where(eq(gameAnalyses.gameId, id));
      await tx.insert(gameAnalyses).values({
        gameId: id,
        depth: body.depth,
        engine: body.engine,
        startEval: body.evals[0]!.score,
        startBest: body.evals[0]!.best,
        accuracyWhite: review.accuracy.white,
        accuracyBlack: review.accuracy.black,
      });
      await tx.insert(analysisMoves).values(
        history.map((m, i) => ({
          gameId: id,
          ply: i + 1,
          color: ((i % 2 === 0) === whiteStarts ? 'white' : 'black') as 'white' | 'black',
          san: m.san,
          uci: m.lan,
          evalAfter: body.evals[i + 1]!.score,
          bestBefore: body.evals[i]!.best,
          winLoss: review.moves[i]!.winLoss,
          accuracy: review.moves[i]!.accuracy,
          classification: review.moves[i]!.classification,
          isBook: review.moves[i]!.classification === 'book',
          clockMs: game.clocks?.[i] ?? null,
        })),
      );
    });

    return loadGame(req.user!.id, id);
  });
};
