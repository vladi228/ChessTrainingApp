import {
  isUciMove,
  MISTAKE_DECK,
  type MistakePosition,
  scheduleReview,
  type Score,
  TRAINING_KINDS,
  type TrainingDeck,
  TRAP_DECK,
  TRAPS,
} from '@chess/shared';
import { Chess } from 'chess.js';
import { and, desc, eq, inArray, max, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';
import { analysisMoves, gameAnalyses, games, trainingCards } from '../db/schema';
import { ApiError } from '../lib/errors';
import { toTrainingCard } from '../lib/serialize';

/** Moves of a reviewed game that become drills. */
const MISTAKE_CLASSES = ['mistake', 'blunder', 'miss'] as const;
/** Most recent own mistakes offered as drills. */
const MAX_MISTAKES = 300;
/** Cards a user can have: plenty for real use, and a bound on what one account can store. */
const MAX_CARDS = 20_000;

const trapIds = new Set(TRAPS.map((t) => t.id));
const MISTAKE_KEY = /^[0-9a-f-]{36}:\d{1,4}$/;

const Side = z.enum(['white', 'black']);
const DeckQuery = z.object({ kind: z.enum(TRAINING_KINDS), deck: z.string().min(1).max(200), color: Side.optional() });
const ResultBody = z
  .object({
    kind: z.enum(TRAINING_KINDS),
    deck: z.string().min(1).max(200),
    key: z.string().min(1).max(600),
    color: Side,
    correct: z.boolean(),
  })
  .superRefine((b, ctx) => {
    const ok =
      b.kind === 'opening'
        ? b.key.split(' ').every(isUciMove) && b.key.split(' ').length <= 60
        : b.kind === 'trap'
          ? b.deck === TRAP_DECK && trapIds.has(b.key)
          : b.deck === MISTAKE_DECK && MISTAKE_KEY.test(b.key);
    if (!ok) ctx.addIssue({ code: 'custom', message: 'bad card' });
  });

export const trainingRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  /** Every deck the user has trained, with how much is due. */
  app.get('/decks', async (req) => {
    const rows = await db
      .select({
        kind: trainingCards.kind,
        deck: trainingCards.deck,
        color: trainingCards.color,
        cards: sql<number>`count(*)::int`,
        due: sql<number>`(count(*) filter (where ${trainingCards.dueAt} <= now()))::int`,
        learned: sql<number>`(count(*) filter (where ${trainingCards.reps} >= 2))::int`,
        reviewedAt: max(trainingCards.reviewedAt),
      })
      .from(trainingCards)
      .where(eq(trainingCards.userId, req.user!.id))
      .groupBy(trainingCards.kind, trainingCards.deck, trainingCards.color)
      .orderBy(desc(max(trainingCards.reviewedAt)));
    const decks: TrainingDeck[] = rows.map((r) => ({ ...r, reviewedAt: r.reviewedAt?.toISOString() ?? null }));
    return { decks };
  });

  app.get('/cards', async (req) => {
    const q = DeckQuery.parse(req.query);
    const rows = await db
      .select()
      .from(trainingCards)
      .where(
        and(
          eq(trainingCards.userId, req.user!.id),
          eq(trainingCards.kind, q.kind),
          eq(trainingCards.deck, q.deck),
          q.color ? eq(trainingCards.color, q.color) : undefined,
        ),
      );
    return { cards: rows.map(toTrainingCard) };
  });

  /** Records an answer and schedules the card's next review. */
  app.post('/result', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req) => {
    const userId = req.user!.id;
    const b = ResultBody.parse(req.body);
    const where = and(
      eq(trainingCards.userId, userId),
      eq(trainingCards.kind, b.kind),
      eq(trainingCards.key, b.key),
      eq(trainingCards.color, b.color),
    );
    const [prev] = await db.select().from(trainingCards).where(where).limit(1);
    if (!prev) {
      if (b.kind === 'mistake') await requireOwnMistake(userId, b.key);
      const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(trainingCards).where(eq(trainingCards.userId, userId));
      if ((n?.n ?? 0) >= MAX_CARDS) throw new ApiError(400, 'invalid_input');
    }
    const now = new Date();
    const next = scheduleReview(prev ?? null, b.correct, now);
    const values = { ...next, deck: b.deck, lastResult: b.correct, reviewedAt: now };
    const [row] = await db
      .insert(trainingCards)
      .values({ userId, kind: b.kind, key: b.key, color: b.color, ...values })
      .onConflictDoUpdate({ target: [trainingCards.userId, trainingCards.kind, trainingCards.key, trainingCards.color], set: values })
      .returning();
    return { card: toTrainingCard(row!) };
  });

  /** Forgets a deck's progress. */
  app.delete('/cards', async (req, reply) => {
    const q = DeckQuery.parse(req.query);
    await db
      .delete(trainingCards)
      .where(
        and(
          eq(trainingCards.userId, req.user!.id),
          eq(trainingCards.kind, q.kind),
          eq(trainingCards.deck, q.deck),
          q.color ? eq(trainingCards.color, q.color) : undefined,
        ),
      );
    return reply.status(204).send();
  });

  async function requireOwnMistake(userId: string, key: string) {
    const [gameId, ply] = key.split(':');
    const [row] = await db
      .select({ ply: analysisMoves.ply })
      .from(analysisMoves)
      .innerJoin(games, eq(games.id, analysisMoves.gameId))
      .where(and(eq(games.userId, userId), eq(analysisMoves.gameId, gameId!), eq(analysisMoves.ply, Number(ply))))
      .limit(1);
    if (!row) throw new ApiError(404, 'not_found');
  }

  /** The user's own mistakes, blunders and misses from reviewed games: positions to find a better move. */
  app.get('/mistakes', async (req) => {
    const userId = req.user!.id;
    const prev = alias(analysisMoves, 'prev');
    const rows = await db
      .select({
        gameId: analysisMoves.gameId,
        ply: analysisMoves.ply,
        color: analysisMoves.color,
        san: analysisMoves.san,
        uci: analysisMoves.uci,
        best: analysisMoves.bestBefore,
        classification: analysisMoves.classification,
        prevEval: prev.evalAfter,
        startEval: gameAnalyses.startEval,
        pgn: games.pgn,
        opening: games.opening,
        playedAt: games.playedAt,
        whiteName: games.whiteName,
        blackName: games.blackName,
      })
      .from(analysisMoves)
      .innerJoin(games, eq(games.id, analysisMoves.gameId))
      .innerJoin(gameAnalyses, eq(gameAnalyses.gameId, analysisMoves.gameId))
      .leftJoin(prev, and(eq(prev.gameId, analysisMoves.gameId), eq(prev.ply, sql`${analysisMoves.ply} - 1`)))
      .where(
        and(eq(games.userId, userId), eq(analysisMoves.color, games.myColor), inArray(analysisMoves.classification, [...MISTAKE_CLASSES])),
      )
      .orderBy(desc(games.playedAt), analysisMoves.ply)
      .limit(MAX_MISTAKES);

    const cards = await db
      .select()
      .from(trainingCards)
      .where(and(eq(trainingCards.userId, userId), eq(trainingCards.kind, 'mistake')));
    const cardOf = new Map(cards.map((c) => [`${c.key}|${c.color}`, c]));

    // Positions before each move: replay every game once.
    const fensOf = new Map<string, string[]>();
    const mistakes: MistakePosition[] = [];
    for (const r of rows) {
      let fens = fensOf.get(r.gameId);
      if (!fens) {
        const chess = new Chess();
        try {
          chess.loadPgn(r.pgn);
        } catch {
          continue;
        }
        const history = chess.history({ verbose: true });
        fens = history.length ? [history[0]!.before, ...history.map((m) => m.after)] : [];
        fensOf.set(r.gameId, fens);
      }
      const fen = fens[r.ply - 1];
      if (!fen) continue;
      const id = `${r.gameId}:${r.ply}`;
      const card = cardOf.get(`${id}|${r.color}`);
      mistakes.push({
        id,
        gameId: r.gameId,
        ply: r.ply,
        fen,
        color: r.color,
        played: { uci: r.uci, san: r.san },
        best: r.best,
        classification: r.classification,
        scoreBefore: (r.ply === 1 ? r.startEval : (r.prevEval ?? r.startEval)) as Score,
        opening: r.opening,
        playedAt: r.playedAt.toISOString(),
        opponent: r.color === 'white' ? r.blackName : r.whiteName,
        card: card ? toTrainingCard(card) : null,
      });
    }
    return { mistakes };
  });
};
