import { puzzleRatingChange, type PuzzleAttemptResult, type PuzzleOpening, type PuzzleStats } from '@chess/shared';
import { and, between, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';
import { puzzleAttempts, puzzles, users } from '../db/schema';
import { ApiError } from '../lib/errors';
import { toPuzzle } from '../lib/serialize';

const Tag = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const OpeningsQuery = z.object({ family: Tag.optional() });
const NextQuery = z.object({ opening: Tag.optional() });
const IdParams = z.object({ id: z.string().regex(/^[A-Za-z0-9]{1,12}$/) });
const AttemptBody = z.object({ solved: z.boolean() });

/** Rating windows tried in turn when looking for a puzzle near the user's rating. */
const WINDOWS = [100, 250, 500, 5000];
const OPENINGS_CACHE_MS = 10 * 60_000;

export const puzzlesRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  const openingsCache = new Map<string, { at: number; list: PuzzleOpening[] }>();

  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  app.get('/stats', async (req) => {
    const user = req.user!;
    const [mine] = await db
      .select({ attempts: sql<number>`count(*)::int`, solved: sql<number>`(count(*) filter (where ${puzzleAttempts.solved}))::int` })
      .from(puzzleAttempts)
      .where(eq(puzzleAttempts.userId, user.id));
    // Planner's estimate: exact counts of a big table are slow, and only "is it empty?" matters much.
    const [est] = await db.execute<{ n: number }>(sql`select greatest(reltuples, 0)::int as n from pg_class where relname = 'puzzles'`).then((r) => r.rows);
    let available = est?.n ?? 0;
    if (available < 10_000) available = (await db.select({ n: sql<number>`count(*)::int` }).from(puzzles))[0]?.n ?? 0;
    const stats: PuzzleStats = { rating: user.puzzleRating, attempts: mine?.attempts ?? 0, solved: mine?.solved ?? 0, available };
    return stats;
  });

  /** Openings that have puzzles: the families, or one family's variations. */
  app.get('/openings', async (req) => {
    const { family } = OpeningsQuery.parse(req.query);
    const key = family ?? '';
    const cached = openingsCache.get(key);
    if (cached && Date.now() - cached.at < OPENINGS_CACHE_MS) return { openings: cached.list };
    const rows = family
      ? await db.execute<{ tag: string; count: number }>(
          sql`select tag, count(*)::int as count from (select unnest(${puzzles.openingTags}) as tag from ${puzzles} where ${puzzles.family} = ${family}) t group by tag order by count desc limit 200`,
        )
      : await db.execute<{ tag: string; count: number }>(
          sql`select ${puzzles.family} as tag, count(*)::int as count from ${puzzles} group by ${puzzles.family} order by count desc`,
        );
    const list = rows.rows;
    openingsCache.set(key, { at: Date.now(), list });
    return { openings: list };
  });

  /** A puzzle near the user's rating that they haven't tried, from one opening or any. */
  app.get('/next', async (req) => {
    const user = req.user!;
    const { opening } = NextQuery.parse(req.query);
    const notTried = sql`not exists (select 1 from ${puzzleAttempts} where ${puzzleAttempts.userId} = ${user.id} and ${puzzleAttempts.puzzleId} = ${puzzles.id})`;
    const inOpening = opening ? sql`${puzzles.openingTags} @> array[${opening}]::text[]` : undefined;
    for (const w of WINDOWS) {
      const [row] = await db
        .select()
        .from(puzzles)
        .where(and(inOpening, between(puzzles.rating, user.puzzleRating - w, user.puzzleRating + w), notTried))
        .orderBy(sql`random()`)
        .limit(1);
      if (row) return { puzzle: toPuzzle(row) };
    }
    throw new ApiError(404, 'not_found');
  });

  app.get('/:id', async (req) => {
    const { id } = IdParams.parse(req.params);
    const [row] = await db.select().from(puzzles).where(eq(puzzles.id, id)).limit(1);
    if (!row) throw new ApiError(404, 'not_found');
    return { puzzle: toPuzzle(row) };
  });

  /** The first try of a puzzle changes the rating; later tries are only practice. */
  app.post('/:id/attempt', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req) => {
    const userId = req.user!.id;
    const { id } = IdParams.parse(req.params);
    const { solved } = AttemptBody.parse(req.body);
    return db.transaction(async (tx) => {
      const [puzzle] = await tx.select({ rating: puzzles.rating }).from(puzzles).where(eq(puzzles.id, id)).limit(1);
      if (!puzzle) throw new ApiError(404, 'not_found');
      // Lock the user row so two answers at once can't both use the old rating.
      const [user] = await tx.select({ rating: users.puzzleRating }).from(users).where(eq(users.id, userId)).for('update');
      const [before] = await tx.select({ n: sql<number>`count(*)::int` }).from(puzzleAttempts).where(eq(puzzleAttempts.userId, userId));
      const change = puzzleRatingChange(user!.rating, puzzle.rating, solved, before?.n ?? 0);
      const inserted = await tx
        .insert(puzzleAttempts)
        .values({ userId, puzzleId: id, solved, ratingChange: change })
        .onConflictDoNothing()
        .returning({ id: puzzleAttempts.puzzleId });
      if (!inserted.length) {
        const result: PuzzleAttemptResult = { rating: user!.rating, change: 0, counted: false };
        return result;
      }
      const [updated] = await tx
        .update(users)
        .set({ puzzleRating: sql`${users.puzzleRating} + ${change}` })
        .where(eq(users.id, userId))
        .returning({ rating: users.puzzleRating });
      const result: PuzzleAttemptResult = { rating: updated!.rating, change, counted: true };
      return result;
    });
  });
};
