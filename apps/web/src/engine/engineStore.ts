import { type EngineResult, gameOverResult, type PositionEval, PV_LENGTH, type Score, SearchCollector, toWhitePov, winPercent } from '@chess/shared';
import { Chess } from 'chess.js';
import { create } from 'zustand';
import { type Settings, useSettings } from '../lib/settings';
import { canUseFlavor, Engine, type EngineFlavor } from './engine';
import { ServerEngineGone, serverEngineInfo, serverSearch } from './serverEngine';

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
/** Depths the review can search every position to. */
export const REVIEW_DEPTHS = [12, 14, 16, 18, 20, 22, 24] as const;
export const DEFAULT_REVIEW_DEPTH = 18;
/** Only a guard against a position that never finishes: normal searches end at their depth long before. */
const SAFETY_MOVETIME = 20_000;

/** Second look at positions around a big drop (expected-points loss of the mover, 0–100). */
const RECHECK_LOSS = 8;
/** The engine's best move "loses" this much by the next position's evaluation: search again without it. */
const REFUTED_LOSS = 8;
const MAX_RECHECKS = 30;

/** Opening-book positions: the move is known, the evaluation is only for the graph. */
const BOOK_LIMIT: SearchLimits = { depth: 12, movetime: 100 };

interface SearchLimits {
  depth: number;
  movetime?: number;
}

/**
 * How many engines review a game side by side. Short searches gain little from more threads
 * (2 threads reach about the same depth as 8 in 300 ms), so separate engines on separate
 * positions are faster. Each full engine needs about 350 MB while it runs (its own copy of the
 * network, hash and threads), so the count follows the device's memory (Chrome reports it, capped
 * at 8 GB; other browsers don't: 2).
 */
export function reviewParallelism(): number {
  const cores = navigator.hardwareConcurrency || 2;
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const byMemory = memoryGb === undefined ? 2 : memoryGb >= 8 ? 4 : memoryGb >= 4 ? 2 : 1;
  return Math.max(1, Math.min(byMemory, Math.floor(cores / 2)));
}

const LICHESS_CASTLING: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' };

/**
 * Lichess's cloud evaluation of a position (common positions, mostly openings, analysed very
 * deeply), or null if it has none. Scores are from White's point of view.
 */
async function cloudEval(fen: string, signal: AbortSignal): Promise<{ eval: PositionEval; depth: number } | null> {
  let res: Response;
  try {
    res = await fetch(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=2`, { signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return null;
  }
  if (!res.ok) return null;
  type Pv = { moves: string; cp?: number; mate?: number };
  const data = (await res.json()) as { depth?: number; pvs?: Pv[] };
  const pvs = data.pvs ?? [];
  if (!pvs[0] || !data.depth) return null;
  const toScore = (pv: Pv): Score => (pv.mate !== undefined ? { type: 'mate', value: pv.mate } : { type: 'cp', value: pv.cp ?? 0 });
  const pv = normalizeCloudLine(fen, pvs[0].moves.split(' ').slice(0, PV_LENGTH));
  return { eval: { score: toScore(pvs[0]), best: pv[0] ?? null, second: pvs[1] ? toScore(pvs[1]) : null, pv }, depth: data.depth };
}

/**
 * Lichess writes castling as king-takes-rook (e1h1); the engine and the board use e1g1. Only
 * converted when it really is the king moving. Stops at the first move that isn't legal.
 */
function normalizeCloudLine(fen: string, line: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (let uci of line) {
    if (LICHESS_CASTLING[uci] && chess.get(uci.slice(0, 2) as never)?.type === 'k') uci = LICHESS_CASTLING[uci]!;
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    out.push(uci);
  }
  return out;
}

type History = { startFen: string; moves: string[] };

/** Something that evaluates one position for the review: a browser engine or one of the server's slots. */
interface Searcher {
  search: (fen: string, limits: SearchLimits, signal: AbortSignal, searchmoves?: string[], history?: History) => Promise<EngineResult>;
  server?: boolean;
  /** A server slot that failed: later passes leave it out. */
  gone?: boolean;
}

const localSearcher = (e: Engine): Searcher => ({
  search: (fen, limits, signal, searchmoves, history) => evaluatePosition(e, fen, limits, signal, searchmoves, history),
});

const serverSearcher = (): Searcher => ({
  server: true,
  search: async (fen, limits, signal, searchmoves, history) =>
    gameOverResult(fen) ??
    serverSearch({ fen, depth: limits.depth, movetime: limits.movetime, searchmoves, startFen: history?.startFen, moves: history?.moves }, signal),
});

/** At most this many positions go to the server at once, however many slots it has. */
const MAX_SERVER_SLOTS = 8;

/**
 * Runs `work` for every index, on several searchers at once. Each takes a contiguous run of
 * positions (neighbouring positions share search results in an engine's hash table); one that
 * finishes early takes positions from the end of the longest remaining run. A server slot that
 * fails (ServerEngineGone) hands its position back and stops; the others finish the work.
 */
async function runParallel<W extends Searcher>(workers: W[], indexes: number[], work: (w: W, i: number) => Promise<void>): Promise<void> {
  workers = workers.filter((w) => !w.gone);
  const size = Math.ceil(indexes.length / workers.length);
  const runs = workers.map((_, k) => indexes.slice(k * size, (k + 1) * size));
  const retry: number[] = [];
  let inFlight = 0;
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
          if (!(err instanceof ServerEngineGone)) throw err;
          w.gone = true;
          retry.push(i);
          return;
        } finally {
          inFlight--;
          for (const wake of waiting.splice(0)) wake();
        }
      }
    }),
  );
}

/**
 * Evaluates every position of a game for the review, with the two best lines (MultiPV 2: the gap
 * between them shows "only moves"):
 * 1. Lichess cloud evaluations from the start, while it has them (openings, very deep, instant).
 * 2. The rest on several engines side by side.
 * 3. A deeper second look around big drops, and a check of "best" moves the next position refutes.
 * The live analysis restores its own settings next time.
 * @param book positions that are in the opening book (searched briefly)
 * @param moves the moves played (UCI): moves[i] leads from fens[i] to fens[i + 1]
 */
export async function analyzeGame(
  fens: string[],
  /** Every position is searched to this depth. */
  depth: number,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
  book: boolean[] = [],
  moves: string[] = [],
): Promise<{ evals: PositionEval[]; engine: string; depth: number }> {
  requestId++; // cancels any live analysis still waiting for the engine
  // "go depth 0" never finishes: never send a nonsense depth (e.g. from a broken saved setting).
  if (!Number.isInteger(depth) || depth < 1 || depth > 40) depth = DEFAULT_REVIEW_DEPTH;
  const limits: SearchLimits = { depth, movetime: SAFETY_MOVETIME };
  const deep: SearchLimits = { depth: depth + 2, movetime: SAFETY_MOVETIME };
  const settings = useSettings.getState();
  const main = await getEngine(settings.flavor);
  const historyOf = (i: number) => (moves.length === fens.length - 1 ? { startFen: fens[0]!, moves: moves.slice(0, i) } : undefined);
  // Asked now, answered while the cloud evaluations load.
  const serverInfo = settings.serverEngines ? serverEngineInfo() : Promise.resolve({ slots: 0, name: null });

  const evals: (PositionEval | undefined)[] = new Array(fens.length);
  const depths: number[] = []; // reached by our engines
  const cloudDepths: number[] = [];
  let done = 0;
  let total = fens.length;
  const tick = () => onProgress(++done, total);
  const aborted = () => {
    if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
  };

  // 1. Cloud evaluations, one request at a time (as Lichess asks), until the first position it doesn't have.
  let cloudCount = 0;
  for (const fen of fens) {
    aborted();
    if (new Chess(fen).isGameOver()) break;
    const cloud = await cloudEval(fen, signal);
    if (!cloud || cloud.depth < limits.depth) break;
    evals[cloudCount++] = cloud.eval;
    cloudDepths.push(cloud.depth);
    tick();
  }

  // 2. The rest: browser engines and the server's engines side by side.
  const n = reviewParallelism();
  const helpers: Engine[] = [];
  try {
    const remaining = fens.map((_, i) => i).filter((i) => i >= cloudCount);
    if (remaining.length > 8 && n > 1) {
      const started = await Promise.allSettled(
        Array.from({ length: n - 1 }, async () => {
          const h = new Engine(main.flavor);
          await h.init();
          return h;
        }),
      );
      for (const r of started) if (r.status === 'fulfilled') helpers.push(r.value);
    }
    const engines = [main, ...helpers];
    const serverSlots = remaining.length > 0 ? Math.min(MAX_SERVER_SLOTS, (await serverInfo).slots) : 0;
    const searchers: Searcher[] = [...engines.map(localSearcher), ...Array.from({ length: serverSlots }, serverSearcher)];
    let serverCount = 0; // positions the server searched
    const countServer = (w: Searcher) => {
      if (w.server) serverCount++;
    };
    for (const e of engines) {
      e.setOptions({
        threads: Math.max(1, Math.floor(settings.threads / engines.length)),
        hashMb: Math.max(16, Math.floor(settings.hashMb / engines.length)),
        multiPv: 2,
      });
    }

    await runParallel(searchers, remaining, async (w, i) => {
      aborted();
      // The position after a book move is still worth a real search if it's the last book position.
      const quick = book[i] === true && book[i + 1] === true;
      const { depth: reached, ...result } = await w.search(fens[i]!, quick ? BOOK_LIMIT : limits, signal, undefined, historyOf(i));
      countServer(w);
      evals[i] = result;
      if (reached && !quick) depths.push(reached);
      tick();
    });
    const ev = evals as PositionEval[];

    // 3a. Second look: where the evaluation drops sharply between two positions, both are searched
    // again, deeper. Two quick, separate searches sometimes disagree (one sees a tactic, the next
    // doesn't); a mistake should only be reported if it's real.
    const recheck = new Set<number>();
    for (let i = cloudCount; i + 1 < fens.length && recheck.size < MAX_RECHECKS; i++) {
      if (book[i + 1]) continue;
      const moverIsWhite = fens[i]!.split(' ')[1] === 'w';
      const before = winPercent(ev[i]!.score);
      const after = winPercent(ev[i + 1]!.score);
      if ((moverIsWhite ? before - after : after - before) >= RECHECK_LOSS) {
        recheck.add(i);
        recheck.add(i + 1);
      }
    }
    total += recheck.size;
    await runParallel(searchers, [...recheck].sort((a, b) => a - b), async (w, i) => {
      aborted();
      const { depth: reached, ...result } = await w.search(fens[i]!, deep, signal, undefined, historyOf(i));
      countServer(w);
      ev[i] = result;
      if (reached) depths.push(reached);
      tick();
    });

    // 3b. Refuted "best" moves: the engine's choice was played, yet the next position (searched on
    // its own, one move deeper into that line) is clearly worse for the mover. The quick search
    // missed a tactic, so search again without that move: if another move is better, the played
    // move was really a mistake. From the end, so a correction also counts for the move before.
    for (let i = fens.length - 2; i >= cloudCount; i--) {
      if (book[i + 1] || !moves[i] || ev[i]!.best !== moves[i]) continue;
      const moverIsWhite = fens[i]!.split(' ')[1] === 'w';
      const pov = (s: Score) => (moverIsWhite ? winPercent(s) : 100 - winPercent(s));
      if (pov(ev[i]!.score) - pov(ev[i + 1]!.score) < REFUTED_LOSS) continue;
      const others = new Chess(fens[i]!).moves({ verbose: true }).map((m) => m.lan).filter((m) => m !== moves[i]);
      if (others.length === 0) continue;
      aborted();
      total++;
      const { depth: altDepth, ...alt } = await evaluatePosition(main, fens[i]!, deep, signal, others, historyOf(i));
      tick();
      if (altDepth) depths.push(altDepth);
      const played = ev[i + 1]!.score;
      ev[i] =
        pov(alt.score) > pov(played)
          ? { score: alt.score, best: alt.best, second: played, pv: alt.pv }
          : { score: played, best: moves[i]!, second: alt.score, pv: [moves[i]!, ...(ev[i + 1]!.pv ?? [])].slice(0, PV_LENGTH) };
    }

    // Typical depth: of our own searches, or of the cloud's when it had every position.
    const reported = (depths.length ? depths : cloudDepths).sort((a, b) => a - b);
    const engines_ = helpers.length ? ` ×${engines.length}` : '';
    const server = serverCount ? ` + server ×${serverSlots} (${serverCount})` : '';
    const cloud = cloudCount ? ` + Lichess cloud (${cloudCount})` : '';
    return { evals: ev, engine: `${main.name} · ${main.flavor}${engines_}${server}${cloud}`, depth: reported[reported.length >> 1] ?? depth };
  } finally {
    for (const h of helpers) h.terminate();
  }
}

/** Lines shown on request in a review (best line, refutation): deep enough to be right, quick to get. */
const LINE_LIMIT: SearchLimits = { depth: 18, movetime: 3000 };

/**
 * The engine's main line from a position (UCI), for reviews that don't have it yet (saved before,
 * or a position the review didn't search). Uses the browser's engine.
 */
export async function searchLine(fen: string, signal: AbortSignal): Promise<string[]> {
  const e = await getEngine(useSettings.getState().flavor);
  signal.throwIfAborted();
  return (await evaluatePosition(e, fen, LINE_LIMIT, signal)).pv ?? [];
}

/** How the trainers judge a move that isn't the expected one. */
const JUDGE_LIMIT: SearchLimits = { depth: 16, movetime: 2500 };

/**
 * The best move's evaluation and the given move's, from the same search settings, so the two can
 * be compared fairly (both White's point of view).
 */
export async function compareMove(fen: string, uci: string, signal: AbortSignal): Promise<{ best: EngineResult; move: EngineResult }> {
  const e = await getEngine(useSettings.getState().flavor);
  signal.throwIfAborted();
  const best = await evaluatePosition(e, fen, JUDGE_LIMIT, signal);
  const move = best.best === uci ? best : await evaluatePosition(e, fen, JUDGE_LIMIT, signal, [uci]);
  return { best, move };
}

function evaluatePosition(
  e: Engine,
  fen: string,
  limits: SearchLimits,
  signal: AbortSignal,
  searchmoves?: string[],
  history?: History,
): Promise<EngineResult> {
  // Game over: no engine needed (and Stockfish has no move to report).
  const over = gameOverResult(fen);
  if (over) return Promise.resolve(over);

  return new Promise((resolve, reject) => {
    const collector = SearchCollector.forFen(fen);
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
      history,
      onInfo: (info) => collector.info(info),
      onDone: (best) => {
        signal.removeEventListener('abort', onAbort);
        resolve(collector.result(best));
      },
    });
  });
}
