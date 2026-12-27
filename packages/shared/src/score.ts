/** Engine evaluation. `cp` = centipawns, `mate` = moves to mate (negative = getting mated). */
export type Score = { type: 'cp'; value: number } | { type: 'mate'; value: number };

export type Color = 'w' | 'b';

/** UCI scores are from the side to move; flip them so positive always means White is better. */
export function toWhitePov(score: Score, sideToMove: Color): Score {
  return sideToMove === 'w' ? score : { type: score.type, value: -score.value };
}

/**
 * Winning chances (0–100) for White, from a White-POV score.
 * Same as Lichess (https://lichess.org/page/accuracy): centipawns are capped at ±1000, and a
 * mate counts as ±1000, so converting a mate into a crushing position isn't punished.
 */
export function winPercent(score: Score): number {
  const cp = score.type === 'mate' ? Math.sign(score.value) * 1000 : Math.max(-1000, Math.min(1000, score.value));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/**
 * Accuracy (0–100) of a single move, from the mover's win% before and after it.
 * Lichess formula, including its +1 "uncertainty bonus".
 */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (winBefore - winAfter)) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, raw));
}

/** "+0.35", "-1.20", "#3", "-#2" — always from White's point of view. */
export function formatScore(score: Score): string {
  if (score.type === 'mate') return score.value >= 0 ? `#${score.value}` : `-#${-score.value}`;
  const pawns = score.value / 100;
  return `${pawns > 0 ? '+' : pawns < 0 ? '-' : ''}${Math.abs(pawns).toFixed(2)}`;
}
