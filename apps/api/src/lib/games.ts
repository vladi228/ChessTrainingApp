import type { AnalysisMove, GameAnalysis, GameDetail, GameSummary } from '@chess/shared';
import type { analysisMoves, gameAnalyses, GameRow } from '../db/schema';

type AnalysisRow = typeof gameAnalyses.$inferSelect;
type MoveRow = typeof analysisMoves.$inferSelect;

export function toGameSummary(g: GameRow, a: Pick<AnalysisRow, 'accuracyWhite' | 'accuracyBlack'> | null): GameSummary {
  return {
    id: g.id,
    url: g.url,
    playedAt: g.playedAt.toISOString(),
    timeClass: g.timeClass,
    timeControl: g.timeControl,
    rated: g.rated,
    white: { name: g.whiteName, rating: g.whiteRating },
    black: { name: g.blackName, rating: g.blackRating },
    myColor: g.myColor,
    result: g.result,
    resultReason: g.resultReason,
    plies: g.plies,
    eco: g.eco,
    opening: g.opening,
    accuracy: a ? { white: a.accuracyWhite, black: a.accuracyBlack } : null,
    chesscomAccuracy:
      g.chesscomAccuracyWhite != null && g.chesscomAccuracyBlack != null
        ? { white: g.chesscomAccuracyWhite, black: g.chesscomAccuracyBlack }
        : null,
  };
}

export function toGameDetail(g: GameRow, a: AnalysisRow | null): GameDetail {
  return { ...toGameSummary(g, a), pgn: g.pgn, clocks: g.clocks };
}

export function toGameAnalysis(a: AnalysisRow, moves: MoveRow[]): GameAnalysis {
  return {
    depth: a.depth,
    engine: a.engine,
    createdAt: a.createdAt.toISOString(),
    startEval: a.startEval,
    startBest: a.startBest,
    accuracy: { white: a.accuracyWhite, black: a.accuracyBlack },
    moves: moves.map(
      (m): AnalysisMove => ({
        ply: m.ply,
        san: m.san,
        uci: m.uci,
        color: m.color,
        evalAfter: m.evalAfter,
        bestBefore: m.bestBefore,
        winLoss: m.winLoss,
        accuracy: m.accuracy,
        classification: m.classification,
        isBook: m.isBook,
      }),
    ),
  };
}
