// How a game review searches its positions: shared by the browser (its own engines plus the
// server's) and the server's background reviews, so both give the same review.

import { Chess } from 'chess.js';
import type { PositionEval } from './analysis';
import { type EngineResult, PV_LENGTH } from './engine';
import { type Score, winPercent } from './score';

export interface SearchLimits {
  depth: number;
  movetime?: number;
}

/** The game so far, so the engine knows about repetitions. */
export interface SearchHistory {
  startFen: string;
  moves: string[];
}

/** An AbortSignal (this package doesn't assume a browser or Node). */
export interface CancelSignal {
  readonly aborted: boolean;
  throwIfAborted(): void;
}

/** Something that evaluates one position: a browser engine or one of the server's engine slots. */
export interface ReviewSearcher<S extends CancelSignal = CancelSignal> {
  search: (fen: string, limits: SearchLimits, signal: S, searchmoves?: string[], history?: SearchHistory) => Promise<EngineResult>;
  server?: boolean;
  /** Failed with SearcherGone: later passes leave it out. */
  gone?: boolean;
}

/** A searcher that can't go on (e.g. the server's engines stopped answering): the others finish its work. */
export class SearcherGone extends Error {}

/** Only a guard against a position that never finishes: normal searches end at their depth long before. */
export const REVIEW_SAFETY_MOVETIME = 20_000;
/** Second look at positions around a big drop (expected-points loss of the mover, 0–100). */
const RECHECK_LOSS = 8;
/** The engine's best move "loses" this much by the next position's evaluation: search again without it. */
const REFUTED_LOSS = 8;
const MAX_RECHECKS = 30;
/** Opening-book positions: the move is known, the evaluation is only for the graph. */
export const BOOK_LIMIT: SearchLimits = { depth: 12, movetime: 100 };

/**
 * Runs `work` for every index, on several searchers at once. Each takes a contiguous run of
 * positions (neighbouring positions share search results in an engine's hash table); one that
 * finishes early takes positions from the end of the longest remaining run. A searcher that
 * fails with SearcherGone hands its position back and stops; the others finish the work.
 */
export async function runParallel<W extends { gone?: boolean }>(workers: W[], indexes: number[], work: (w: W, i: number) => Promise<void>): Promise<void> {
  workers = workers.filter((w) => !w.gone);
  if (!workers.length) throw new SearcherGone('no searcher left');
  const size = Math.ceil(indexes.length / workers.length);
  const runs = workers.map((_, k) => indexes.slice(k * size, (k + 1) * size));
  const retry: number[] = [];
  let inFlight = 0;
  let alive = workers.length;
  let waiting: (() => void)[] = [];
  const next = (k: number) => retry.shift() ?? runs[k]!.shift() ?? runs.reduce((a, r) => (r.length > a.length ? r : a)).pop();
  await Promise.all(
    workers.map(async (w, k) => {
      for (;;) {
        const i = next(k);
        if (i === undefined) {
          if (inFlight === 0) return;
          // Nothing left to take, but a search still running may fail and come back.
          await new Promise<void>((resolve) => waiting.push(resolve));
          continue;
        }
        inFlight++;
        try {
          await work(w, i);
        } catch (err) {
          if (!(err instanceof SearcherGone)) throw err;
          w.gone = true;
          retry.push(i);
          if (--alive === 0) throw err;
          return;
        } finally {
          inFlight--;
          for (const wake of waiting.splice(0)) wake();
        }
      }
    }),
  );
}

export interface GameSearch<S extends CancelSignal> {
  /** Every position of the game, from the start. */
  fens: string[];
  /** The moves played (UCI): moves[i] leads from fens[i] to fens[i + 1]. */
  moves: string[];
  /** Positions that are in the opening book (searched briefly). */
  book: boolean[];
  /** Every position is searched to this depth. */
  depth: number;
  /** Evaluations already known (e.g. Lichess cloud) for positions before `from`. */
  known?: PositionEval[];
  searchers: ReviewSearcher<S>[];
  /** Searches with a move left out (the refuted-best-move check). */
  refuter: ReviewSearcher<S>;
  signal: S;
  /** One more search done; `more` searches were added to the total. */
  onProgress?: (event: { done?: number; more?: number }) => void;
}

/**
 * Evaluates the positions of a game for its review:
 * 1. every position not known yet, on several searchers side by side;
 * 2. a deeper second look around big drops, and a check of "best" moves the next position refutes.
 * Returns the evaluations, the depths reached (for the review's "depth") and how many searches
 * the server's searchers did.
 */
export async function searchGame<S extends CancelSignal>(g: GameSearch<S>): Promise<{ evals: PositionEval[]; depths: number[]; serverCount: number }> {
  const { fens, moves, book, signal } = g;
  const limits: SearchLimits = { depth: g.depth, movetime: REVIEW_SAFETY_MOVETIME };
  const deep: SearchLimits = { depth: g.depth + 2, movetime: REVIEW_SAFETY_MOVETIME };
  const from = g.known?.length ?? 0;
  const evals: (PositionEval | undefined)[] = new Array(fens.length);
  g.known?.forEach((e, i) => (evals[i] = e));
  const historyOf = (i: number): SearchHistory | undefined => (moves.length === fens.length - 1 ? { startFen: fens[0]!, moves: moves.slice(0, i) } : undefined);
  const depths: number[] = [];
  let serverCount = 0;
  const count = (w: ReviewSearcher<S>) => {
    if (w.server) serverCount++;
  };
  const tick = () => g.onProgress?.({ done: 1 });
  // Throws the signal's reason: an AbortError, as the callers expect.
  const aborted = () => signal.throwIfAborted();

  const remaining = fens.map((_, i) => i).filter((i) => i >= from);
  await runParallel(g.searchers, remaining, async (w, i) => {
    aborted();
    // The position after a book move is still worth a real search if it's the last book position.
    const quick = book[i] === true && book[i + 1] === true;
    const { depth: reached, ...result } = await w.search(fens[i]!, quick ? BOOK_LIMIT : limits, signal, undefined, historyOf(i));
    count(w);
    evals[i] = result;
    if (reached && !quick) depths.push(reached);
    tick();
  });
  const ev = evals as PositionEval[];

  // Second look: where the evaluation drops sharply between two positions, both are searched
  // again, deeper. Two quick, separate searches sometimes disagree (one sees a tactic, the next
  // doesn't); a mistake should only be reported if it's real.
  const recheck = new Set<number>();
  for (let i = from; i + 1 < fens.length && recheck.size < MAX_RECHECKS; i++) {
    if (book[i + 1]) continue;
    const moverIsWhite = fens[i]!.split(' ')[1] === 'w';
    const before = winPercent(ev[i]!.score);
    const after = winPercent(ev[i + 1]!.score);
    if ((moverIsWhite ? before - after : after - before) >= RECHECK_LOSS) {
      recheck.add(i);
      recheck.add(i + 1);
    }
  }
  g.onProgress?.({ more: recheck.size });
  await runParallel(g.searchers, [...recheck].sort((a, b) => a - b), async (w, i) => {
    aborted();
    const { depth: reached, ...result } = await w.search(fens[i]!, deep, signal, undefined, historyOf(i));
    count(w);
    ev[i] = result;
    if (reached) depths.push(reached);
    tick();
  });

  // Refuted "best" moves: the engine's choice was played, yet the next position (searched on its
  // own, one move deeper into that line) is clearly worse for the mover. The quick search missed
  // a tactic, so search again without that move: if another move is better, the played move was
  // really a mistake. From the end, so a correction also counts for the move before.
  for (let i = fens.length - 2; i >= from; i--) {
    if (book[i + 1] || !moves[i] || ev[i]!.best !== moves[i]) continue;
    const moverIsWhite = fens[i]!.split(' ')[1] === 'w';
    const pov = (s: Score) => (moverIsWhite ? winPercent(s) : 100 - winPercent(s));
    if (pov(ev[i]!.score) - pov(ev[i + 1]!.score) < REFUTED_LOSS) continue;
    const others = new Chess(fens[i]!)
      .moves({ verbose: true })
      .map((m) => m.lan)
      .filter((m) => m !== moves[i]);
    if (others.length === 0) continue;
    aborted();
    g.onProgress?.({ more: 1 });
    const { depth: altDepth, ...alt } = await g.refuter.search(fens[i]!, deep, signal, others, historyOf(i));
    count(g.refuter);
    tick();
    if (altDepth) depths.push(altDepth);
    const played = ev[i + 1]!.score;
    ev[i] =
      pov(alt.score) > pov(played)
        ? { score: alt.score, best: alt.best, second: played, pv: alt.pv }
        : { score: played, best: moves[i]!, second: alt.score, pv: [moves[i]!, ...(ev[i + 1]!.pv ?? [])].slice(0, PV_LENGTH) };
  }

  return { evals: ev, depths, serverCount };
}

/** The typical depth of a review: the median of the depths reached. */
export function medianDepth(depths: readonly number[], fallback: number): number {
  const sorted = [...depths].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? fallback;
}
