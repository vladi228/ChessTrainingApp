import { movePhase, type Phase } from '@chess/shared';
import { Chess } from 'chess.js';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { analysisMoves, games } from '../db/schema';

/** The phase of each move of a game (see movePhase). */
export function movePhaseOf(pgn: string): Phase[] {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return chess.history({ verbose: true }).map((m, i) => movePhase(m.before, i + 1));
}

/** Reviews saved before game phases existed get them (once, at startup; new reviews are saved with them). */
export async function fillMissingPhases(db: Db): Promise<number> {
  let filled = 0;
  for (;;) {
    const rows = await db
      .selectDistinct({ id: analysisMoves.gameId, pgn: games.pgn })
      .from(analysisMoves)
      .innerJoin(games, eq(games.id, analysisMoves.gameId))
      .where(isNull(analysisMoves.phase))
      .limit(50);
    if (!rows.length) return filled;
    for (const row of rows) {
      let phases: Phase[] = [];
      try {
        phases = movePhaseOf(row.pgn);
      } catch {
        // unreadable PGN: its moves are marked below, so they aren't picked up again
      }
      await db.transaction(async (tx) => {
        for (const [i, phase] of phases.entries()) {
          await tx
            .update(analysisMoves)
            .set({ phase })
            .where(and(eq(analysisMoves.gameId, row.id), eq(analysisMoves.ply, i + 1)));
        }
        await tx.execute(sql`update analysis_moves set phase = 'middlegame' where game_id = ${row.id} and phase is null`);
      });
      filled++;
    }
  }
}
