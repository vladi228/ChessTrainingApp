import { movePhase, type OpeningBook, type PositionEval } from '@chess/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { analysisMoves, gameAnalyses, type GameRow, games } from '../db/schema';
import { buildReview } from './build';

/**
 * Stores a game's review, computed from the engine evaluations (one per position). By default it
 * replaces an existing review; `onlyIfMissing` keeps one that was saved meanwhile (the background
 * review never overwrites the user's own). Returns whether it was saved.
 */
export async function saveAnalysis(
  db: Db,
  game: Pick<GameRow, 'id' | 'pgn' | 'clocks'>,
  body: { evals: PositionEval[]; depth: number; engine: string },
  book: OpeningBook,
  { onlyIfMissing = false } = {},
): Promise<boolean> {
  const { history, review, whiteStarts } = buildReview(game.pgn, body.evals, book);
  return db.transaction(async (tx) => {
    // Locks the game row: two saves of one game wait for each other.
    await tx.select({ id: games.id }).from(games).where(eq(games.id, game.id)).for('update');
    if (onlyIfMissing) {
      const [existing] = await tx.select({ id: gameAnalyses.gameId }).from(gameAnalyses).where(eq(gameAnalyses.gameId, game.id));
      if (existing) return false;
    } else {
      await tx.delete(gameAnalyses).where(eq(gameAnalyses.gameId, game.id));
    }
    await tx.insert(gameAnalyses).values({
      gameId: game.id,
      depth: body.depth,
      engine: body.engine,
      startEval: body.evals[0]!.score,
      startBest: body.evals[0]!.best,
      accuracyWhite: review.accuracy.white,
      accuracyBlack: review.accuracy.black,
    });
    await tx.insert(analysisMoves).values(
      history.map((m, i) => ({
        gameId: game.id,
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
        phase: movePhase(m.before, i + 1),
      })),
    );
    await tx.update(games).set({ reviewClaimedUntil: null }).where(eq(games.id, game.id));
    return true;
  });
}
