// Game review: move classifications and accuracy, computed the same way in the browser
// and on the server (the server recomputes from the raw evaluations before storing).
import { Chess } from 'chess.js';
import { sacrificedMaterial } from './material';
import { moveAccuracy, type Score, winPercent } from './score';

export const CLASSIFICATIONS = [
  'book',
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

/** Engine result for one position, White's point of view. `best` is null when the game is over. */
export interface PositionEval {
  score: Score;
  best: string | null;
  /** Score of the engine's second-best move (MultiPV 2), to spot "only moves". */
  second?: Score | null;
  /** The engine's main line from this position (UCI, starting with `best`), when known. */
  pv?: string[];
}

export interface ReviewMoveInput {
  uci: string;
  /** The ply is in the opening book (see OpeningBook.classify). */
  book: boolean;
}

export interface MoveReview {
  classification: Classification;
  /** Accuracy of this move for the player who made it (0–100). */
  accuracy: number;
  /** How much the mover's winning chances dropped, in percentage points (0–100). */
  winLoss: number;
}

export interface GameReview {
  moves: MoveReview[];
  accuracy: { white: number; black: number };
  /** Number of moves per classification, per side. */
  counts: { white: Record<Classification, number>; black: Record<Classification, number> };
}

/**
 * Classification from the mover's loss of expected points (percentage points), with special
 * cases for mate scores. Thresholds and mate rules follow WintrChess.
 * @param before score before the move, after score after it (both White's point of view)
 */
export function classify(winLoss: number, isBest: boolean, book: boolean, before?: Score, after?: Score, whiteMoved = true): Classification {
  if (book) return 'book';
  if (isBest) return 'best';
  if (before && after) {
    const pov = (s: Score) => (whiteMoved ? s.value : -s.value);
    const b = pov(before);
    const a = pov(after);
    if (before.type === 'mate' && after.type === 'mate') {
      if (b > 0 && a < 0) return a < -3 ? 'mistake' : 'blunder'; // a winning mate became a losing one
      // Moves the mate gets further from the mover's best result. The winning side should get one
      // move closer (-1); the losing side's best is to keep the mate as far away as it was (0).
      const mateLoss = a - b;
      if (mateLoss < 0 || (mateLoss === 0 && a < 0)) return 'best';
      return mateLoss < 2 ? 'excellent' : mateLoss < 7 ? 'good' : 'inaccuracy';
    }
    if (before.type === 'mate' && after.type === 'cp') {
      if (b < 0) return 'best'; // escaped a mate
      // Let a forced mate go: graded by how much advantage is left.
      return a >= 800 ? 'excellent' : a >= 400 ? 'good' : a >= 200 ? 'inaccuracy' : a >= 0 ? 'mistake' : 'blunder';
    }
    if (before.type === 'cp' && after.type === 'mate') {
      if (a > 0) return 'best'; // found a forced mate
      return a >= -2 ? 'blunder' : a >= -5 ? 'mistake' : 'inaccuracy'; // walked into one
    }
  }
  if (winLoss < 1) return 'best';
  if (winLoss < 4.5) return 'excellent';
  if (winLoss < 8) return 'good';
  if (winLoss < 12) return 'inaccuracy';
  if (winLoss < 22) return 'mistake';
  return 'blunder';
}

const emptyCounts = () => Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as Record<Classification, number>;

// Extra labels, in the spirit of Chess.com's (their exact rules aren't public):
/** Brilliant: a (near) best move that sacrifices at least this much material… */
const BRILLIANT_MIN_SACRIFICE = 2;
/** Great: the best move, when the second-best move is worse by at least this many win% points. */
const GREAT_MIN_GAP = 15;

/**
 * Reviews a game.
 * @param evals one per position: evals[0] = start position, evals[i] = after ply i
 * @param moves one per ply
 * @param whiteStarts false when the game starts with Black to move
 * @param fens positions (start + after each ply); needed for brilliant / great / miss
 */
export function reviewGame(evals: PositionEval[], moves: ReviewMoveInput[], whiteStarts = true, fens?: string[]): GameReview {
  if (evals.length !== moves.length + 1) throw new Error('need one evaluation per position');
  const wins = evals.map((e) => winPercent(e.score)); // White's winning chances per position
  const isWhite = (ply: number) => (ply % 2 === 0) === whiteStarts;

  const reviews: MoveReview[] = [];
  moves.forEach((move, i) => {
    const whiteMoved = isWhite(i);
    const pov = (w: number) => (whiteMoved ? w : 100 - w);
    const before = pov(wins[i]!);
    const after = pov(wins[i + 1]!);
    const isBest = move.uci === evals[i]!.best;
    // The engine's own choice loses nothing: when two separate searches disagree a little, the
    // best move would otherwise look like an error.
    const winLoss = isBest ? 0 : Math.max(0, before - after);
    let classification = classify(winLoss, isBest, move.book, evals[i]!.score, evals[i + 1]!.score, whiteMoved);

    if (fens && classification !== 'book') {
      const fenBefore = fens[i]!;
      const second = evals[i]!.second;
      const previous = reviews[i - 1];
      const scoreAfter = evals[i + 1]!.score;
      const mates = scoreAfter.type === 'mate' && scoreAfter.value !== 0 && scoreAfter.value > 0 === whiteMoved; // forced mate for the mover
      const delivered = new Chess(fens[i + 1]!).isCheckmate();
      if (
        winLoss <= 1.5 &&
        after >= 50 &&
        // Sacrifices in a position that's already won are only brilliant when they force mate.
        (before <= 95 || (mates && !delivered)) &&
        sacrificedMaterial(fenBefore, move.uci) >= BRILLIANT_MIN_SACRIFICE
      ) {
        classification = 'brilliant';
      } else if (
        isBest &&
        !delivered && // a mate in one is just the best move
        second &&
        before - pov(winPercent(second)) >= GREAT_MIN_GAP &&
        !isForcedOrRecapture(fenBefore, move.uci, moves[i - 1]?.uci, fens[i - 1])
      ) {
        classification = 'great';
      } else if (
        !isBest &&
        previous &&
        (previous.classification === 'mistake' || previous.classification === 'blunder') && // the opponent just erred…
        winLoss >= Math.max(5, Math.min(10, previous.winLoss / 2)) && // …and this move didn't punish it
        winLoss < 22
      ) {
        classification = 'miss';
      }
    }
    reviews.push({ classification, accuracy: moveAccuracy(before, before - winLoss), winLoss });
  });

  // Game accuracy, as WintrChess computes it: the plain mean of the side's move accuracies.
  const sideAccuracy = (white: boolean) => {
    const items = reviews.filter((_, i) => isWhite(i) === white);
    return items.length ? items.reduce((a, r) => a + r.accuracy, 0) / items.length : 100;
  };

  const counts = { white: emptyCounts(), black: emptyCounts() };
  reviews.forEach((r, i) => counts[isWhite(i) ? 'white' : 'black'][r.classification]++);

  return { moves: reviews, accuracy: { white: sideAccuracy(true), black: sideAccuracy(false) }, counts };
}

/**
 * Obvious moves aren't "great": the only legal move, or taking back a piece the opponent just
 * captured (their last move took something on the square this move captures on).
 */
function isForcedOrRecapture(fenBefore: string, uci: string, previousUci: string | undefined, fenPrevious: string | undefined): boolean {
  const chess = new Chess(fenBefore);
  if (chess.moves().length <= 1) return true;
  const square = uci.slice(2, 4);
  if (!previousUci || !fenPrevious || previousUci.slice(2, 4) !== square) return false;
  const capturesNow = !!chess.get(square as never);
  const capturedBefore = !!new Chess(fenPrevious).get(square as never);
  return capturesNow && capturedBefore;
}

/**
 * A complete review in the API's shape, computed locally (used for games that aren't stored,
 * e.g. loaded from Lichess). Stored games get the same result from the server.
 * @param fens start position + position after each ply
 * @param book "in book" per position (OpeningBook.classify().book)
 */
export function buildGameAnalysis(input: {
  fens: string[];
  moves: { san: string; uci: string }[];
  book: boolean[];
  evals: PositionEval[];
  depth: number;
  engine: string;
  createdAt?: Date;
}): import('./api').GameAnalysis {
  const { fens, moves, book, evals } = input;
  const whiteStarts = fens[0]!.split(' ')[1] !== 'b';
  const review = reviewGame(
    evals,
    moves.map((m, i) => ({ uci: m.uci, book: book[i + 1] ?? false })),
    whiteStarts,
    fens,
  );
  return {
    depth: input.depth,
    engine: input.engine,
    createdAt: (input.createdAt ?? new Date()).toISOString(),
    startEval: evals[0]!.score,
    startBest: evals[0]!.best,
    accuracy: review.accuracy,
    moves: moves.map((m, i) => ({
      ply: i + 1,
      san: m.san,
      uci: m.uci,
      color: (i % 2 === 0) === whiteStarts ? 'white' : 'black',
      evalAfter: evals[i + 1]!.score,
      bestBefore: evals[i]!.best,
      winLoss: review.moves[i]!.winLoss,
      accuracy: review.moves[i]!.accuracy,
      classification: review.moves[i]!.classification,
      isBook: review.moves[i]!.classification === 'book',
    })),
  };
}
