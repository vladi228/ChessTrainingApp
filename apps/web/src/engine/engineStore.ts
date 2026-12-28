import { type PositionEval, type Score, toWhitePov, winPercent } from '@chess/shared';
import { Chess } from 'chess.js';
import { create } from 'zustand';
import { type Settings, useSettings } from '../lib/settings';
import { canUseFlavor, Engine, type EngineFlavor } from './engine';

export interface EngineLine {
  multipv: number;
  depth: number;
  /** White's point of view. */
  score: Score;
  pv: string[];
}

interface EngineState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress: number;
  error: string | null;
  name: string;
  flavor: EngineFlavor | null;
  /** True when the requested flavor needed cross-origin isolation and we fell back. */
  fellBack: boolean;
  /** Position the lines belong to. */
  fen: string | null;
  lines: EngineLine[];
  depth: number;
  nps: number;
  thinking: boolean;
}

export const useEngineState = create<EngineState>()(() => ({
  status: 'idle',
  progress: 0,
  error: null,
  name: 'Stockfish',
  flavor: null,
  fellBack: false,
  fen: null,
  lines: [],
  depth: 0,
  nps: 0,
  thinking: false,
}));

class SupersededError extends Error {}

let engine: Engine | null = null;
let loading: Promise<Engine> | null = null;
let loadingFlavor: EngineFlavor | null = null;

function resolveFlavor(wanted: EngineFlavor): { flavor: EngineFlavor; fellBack: boolean } {
  if (canUseFlavor(wanted)) return { flavor: wanted, fellBack: false };
  return { flavor: 'full-single', fellBack: true };
}

async function getEngine(wanted: EngineFlavor): Promise<Engine> {
  const { flavor, fellBack } = resolveFlavor(wanted);
  if (engine?.flavor === flavor) return engine;
  if (loading && loadingFlavor === flavor) return loading;

  engine?.terminate();
  engine = null;
  loadingFlavor = flavor;
  useEngineState.setState({ status: 'loading', progress: 0, error: null, flavor, fellBack, lines: [], thinking: false });

  const e = new Engine(flavor);
  const superseded = () => loadingFlavor !== flavor; // user switched flavor while this one loaded
  const promise: Promise<Engine> = e
    .init((progress) => {
      if (!superseded()) useEngineState.setState({ progress });
    })
    .then(() => {
      if (superseded()) throw new SupersededError();
      engine = e;
      loading = null;
      loadingFlavor = null;
      useEngineState.setState({ status: 'ready', name: e.name });
      return e;
    })
    .catch((err: unknown) => {
      e.terminate();
      if (err instanceof SupersededError || superseded()) throw new SupersededError();
      loading = null;
      loadingFlavor = null;
      useEngineState.setState({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      throw err;
    });
  loading = promise;
  return promise;
}

// Info lines arrive many times per second; batch them into one store update per frame.
let pending: { fen: string; lines: Map<number, EngineLine>; depth: number; nps: number } | null = null;
let frame = 0;
function flush() {
  frame = 0;
  if (!pending) return;
  const { fen, lines, depth, nps } = pending;
  useEngineState.setState({ fen, lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv), depth, nps });
}

let requestId = 0;

export async function analyzePosition(fen: string, settings: Settings): Promise<void> {
  const id = ++requestId;
  let e: Engine;
  try {
    e = await getEngine(settings.flavor);
  } catch {
    return;
  }
  if (id !== requestId) return; // superseded while the engine was loading

  e.setOptions({ threads: settings.threads, hashMb: settings.hashMb, multiPv: settings.multiPv });
  const lines = new Map<number, EngineLine>();
  pending = { fen, lines, depth: 0, nps: 0 };
  useEngineState.setState({ fen, lines: [], depth: 0, nps: 0, thinking: true });

  e.analyze({
    fen,
    depth: settings.depth,
    onInfo: (info, sideToMove) => {
      if (!info.score || info.multipv > settings.multiPv) return;
      if (info.bound && lines.has(info.multipv)) return; // keep the last exact score
      lines.set(info.multipv, {
        multipv: info.multipv,
        depth: info.depth,
        score: toWhitePov(info.score, sideToMove),
        pv: info.pv,
      });
      if (pending?.fen === fen) {
        pending.depth = Math.max(pending.depth, info.depth);
        if (info.nps) pending.nps = info.nps;
      }
      if (!frame) frame = requestAnimationFrame(flush);
    },
    onDone: () => {
      if (id === requestId) useEngineState.setState({ thinking: false });
    },
  });
}

export function stopAnalysis(): void {
  requestId++;
  engine?.stop();
  useEngineState.setState({ thinking: false });
}

/** Load the engine without analysing anything yet (e.g. when the user changes flavor). */
export function preloadEngine(flavor: EngineFlavor): void {
  getEngine(flavor).catch(() => {});
}

/**
 * Review speed: a maximum depth plus a time limit per position (whichever comes first). A fixed
 * depth alone can take many seconds in some endgame positions; the time limit keeps a whole
 * review predictable, while most positions still reach the full depth.
 */
export const REVIEW_PRESETS = {
  fast: { depth: 14, movetime: 100 },
  standard: { depth: 18, movetime: 300 },
  deep: { depth: 22, movetime: 1000 },
} as const;
export type ReviewPreset = keyof typeof REVIEW_PRESETS;

/** Second look at positions around a big drop (expected-points loss of the mover, 0–100). */
const RECHECK_LOSS = 8;
/** The engine's best move "loses" this much by the next position's evaluation: search again without it. */
const REFUTED_LOSS = 8;
const MAX_RECHECKS = 30;

/** Opening-book positions: the move is known, the evaluation is only for the graph. */
const BOOK_LIMIT = { depth: 12, movetime: 100 };

/**
 * Evaluates every position of a game, one after another (for game review), with the two best
 * lines (MultiPV 2: the gap between them shows "only moves"). The live analysis restores its own
 * settings next time.
 * @param book positions that are in the opening book (searched briefly)
 */
export async function analyzeGame(
  fens: string[],
  preset: ReviewPreset,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
  book: boolean[] = [],
  /** The moves played (UCI), one per position transition: moves[i] leads from fens[i] to fens[i + 1]. */
  moves: string[] = [],
): Promise<{ evals: PositionEval[]; engine: string; depth: number }> {
  requestId++; // cancels any live analysis still waiting for the engine
  const limits = REVIEW_PRESETS[preset] ?? REVIEW_PRESETS.standard;
  const settings = useSettings.getState();
  const e = await getEngine(settings.flavor);
  e.setOptions({ threads: settings.threads, hashMb: settings.hashMb, multiPv: 2 });

  const evals: PositionEval[] = [];
  const depths: number[] = [];
  for (const [i, fen] of fens.entries()) {
    if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
    // The position after a book move is still worth a real search if it's the last book position.
    const quick = book[i] === true && book[i + 1] === true;
    const { depth, ...result } = await evaluatePosition(e, fen, quick ? BOOK_LIMIT : limits, signal);
    evals.push(result);
    if (depth && !quick) depths.push(depth);
    onProgress(evals.length, fens.length);
  }
  // Second look: where the evaluation drops sharply between two positions, both are searched again,
  // deeper (the hash table from the first pass helps). Two quick, separate searches sometimes
  // disagree (one sees a tactic, the next doesn't); a mistake should only be reported if it's real.
  const deep = { depth: limits.depth + 4, movetime: limits.movetime * 4 };
  const recheck = new Set<number>();
  for (let i = 0; i + 1 < fens.length && recheck.size < MAX_RECHECKS; i++) {
    if (book[i + 1]) continue;
    const moverIsWhite = fens[i]!.split(' ')[1] === 'w';
    const before = winPercent(evals[i]!.score);
    const after = winPercent(evals[i + 1]!.score);
    const loss = moverIsWhite ? before - after : after - before;
    if (loss >= RECHECK_LOSS) {
      recheck.add(i);
      recheck.add(i + 1);
    }
  }
  let done = fens.length;
  for (const i of [...recheck].sort((a, b) => a - b)) {
    if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
    const { depth, ...result } = await evaluatePosition(e, fens[i]!, deep, signal);
    evals[i] = result;
    if (depth) depths.push(depth);
    onProgress(++done, fens.length + recheck.size);
  }

  // Refuted "best" moves: the engine's choice was played, yet the next position (searched on its
  // own, one move deeper into that line) is clearly worse for the mover. The quick search missed a
  // tactic, so search again without that move: if another move is better, the played move was
  // really a mistake. Done from the end, so a correction also counts for the move before.
  const refuted: number[] = [];
  for (let i = fens.length - 2; i >= 0; i--) {
    if (book[i + 1] || !moves[i] || evals[i]!.best !== moves[i]) continue;
    const moverIsWhite = fens[i]!.split(' ')[1] === 'w';
    const pov = (s: Score) => (moverIsWhite ? winPercent(s) : 100 - winPercent(s));
    if (pov(evals[i]!.score) - pov(evals[i + 1]!.score) < REFUTED_LOSS) continue;
    const others = new Chess(fens[i]!).moves({ verbose: true }).map((m) => m.lan).filter((m) => m !== moves[i]);
    if (others.length === 0) continue;
    if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
    refuted.push(i);
    onProgress(++done, fens.length + recheck.size + refuted.length);
    const { depth: altDepth, ...alt } = await evaluatePosition(e, fens[i]!, deep, signal, others);
    if (altDepth) depths.push(altDepth);
    const played = evals[i + 1]!.score;
    evals[i] =
      pov(alt.score) > pov(played)
        ? { score: alt.score, best: alt.best, second: played }
        : { score: played, best: moves[i]!, second: alt.score };
  }

  // Typical depth reached (the time limit stops some searches before the preset's maximum).
  depths.sort((a, b) => a - b);
  return { evals, engine: `${e.name} · ${e.flavor}`, depth: depths[depths.length >> 1] ?? limits.depth };
}

function evaluatePosition(
  e: Engine,
  fen: string,
  limits: { depth: number; movetime: number },
  signal: AbortSignal,
  searchmoves?: string[],
): Promise<PositionEval & { depth: number }> {
  // Game over: no engine needed (and Stockfish has no move to report).
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    // The side to move is mated; a mate score's sign says who wins.
    return Promise.resolve({ score: { type: 'mate', value: chess.turn() === 'w' ? -1 : 1 }, best: null, second: null, depth: 0 });
  }
  if (chess.isStalemate()) return Promise.resolve({ score: { type: 'cp', value: 0 }, best: null, second: null, depth: 0 });

  return new Promise((resolve, reject) => {
    const last = new Map<number, { score: Score; depth: number; exact: boolean }>();
    const onAbort = () => {
      e.stop();
      reject(new DOMException('Analysis cancelled', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    e.analyze({
      fen,
      depth: limits.depth,
      movetime: limits.movetime,
      searchmoves,
      onInfo: (info, sideToMove) => {
        if (info.multipv > 2 || !info.score) return;
        // Prefer exact scores; a bound only replaces an older/shallower result.
        const prev = last.get(info.multipv);
        if (info.bound && prev?.exact && prev.depth >= info.depth) return;
        last.set(info.multipv, { score: toWhitePov(info.score, sideToMove), depth: info.depth, exact: !info.bound });
      },
      onDone: (best) => {
        signal.removeEventListener('abort', onAbort);
        const main = last.get(1);
        resolve({ score: main?.score ?? { type: 'cp', value: 0 }, best, second: last.get(2)?.score ?? null, depth: main?.depth ?? 0 });
      },
    });
  });
}
