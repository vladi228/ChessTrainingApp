/** Engine evaluation. `cp` = centipawns, `mate` = moves to mate (negative = getting mated). */
export type Score = { type: 'cp'; value: number } | { type: 'mate'; value: number };

export type Color = 'w' | 'b';

/** UCI scores are from the side to move; flip them so positive always means White is better. */
export function toWhitePov(score: Score, sideToMove: Color): Score {
  return sideToMove === 'w' ? score : { type: score.type, value: -score.value };
}

/**
 * White's expected points (0–100: 100 = certain win) from a White-POV score, as WintrChess
 * computes them: a logistic curve over centipawns, and a forced mate counts as a sure result.
 * The eval bar, the graph and the accuracy all use this, so they always agree.
 * A mate score of 0 (the side to move is mated) isn't produced: the engine store scores a
 * checkmate as mate ±1.
 */
export function winPercent(score: Score): number {
  if (score.type === 'mate') return score.value > 0 ? 100 : score.value < 0 ? 0 : 50;
  return 100 / (1 + Math.exp(-0.0035 * score.value));
}

/**
 * Accuracy (0–100) of a single move, from the mover's expected points before and after it
 * (WintrChess formula, with the loss in points 0–1).
 */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  const loss = Math.max(0, winBefore - winAfter) / 100;
  if (loss === 0) return 100; // the formula gives 99.99
  return Math.max(0, Math.min(100, 103.16 * Math.exp(-4 * loss) - 3.17));
}

/** "+0.35", "-1.20", "#3", "-#2" — always from White's point of view. */
export function formatScore(score: Score): string {
  if (score.type === 'mate') return score.value >= 0 ? `#${score.value}` : `-#${-score.value}`;
  const pawns = score.value / 100;
  return `${pawns > 0 ? '+' : pawns < 0 ? '-' : ''}${Math.abs(pawns).toFixed(2)}`;
}
