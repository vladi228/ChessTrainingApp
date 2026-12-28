import { type Color, parseBestMove, parseInfoLine, type UciInfo } from '@chess/shared';

export type EngineFlavor = 'full' | 'full-single' | 'lite';

export interface EngineOptions {
  threads: number;
  hashMb: number;
  multiPv: number;
}

export interface SearchRequest {
  fen: string;
  depth: number;
  /** Also stop after this many milliseconds (whichever limit comes first). */
  movetime?: number;
  /** Only consider these moves (UCI), e.g. "everything except the move that was played". */
  searchmoves?: string[];
  /** How the game reached `fen` (start position + UCI moves), so the engine sees repetitions. */
  history?: { startFen: string; moves: string[] };
  onInfo: (info: UciInfo, sideToMove: Color) => void;
  onDone?: (bestMove: string | null) => void;
}

/** Multi-threaded builds need SharedArrayBuffer, which needs a cross-origin isolated page. */
export function needsIsolation(flavor: EngineFlavor): boolean {
  return flavor === 'full';
}

export function canUseFlavor(flavor: EngineFlavor): boolean {
  return !needsIsolation(flavor) || globalThis.crossOriginIsolated === true;
}

/**
 * Downloads the engine's .wasm with progress reporting so the UI can show a progress bar.
 * The worker then requests the same URL and gets it from the HTTP cache.
 */
async function prefetchWithProgress(url: string, onProgress: (fraction: number) => void): Promise<void> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Failed to download engine (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    loaded += value.byteLength;
    if (total) onProgress(Math.min(1, loaded / total));
  }
  onProgress(1);
}

/**
 * A thin UCI client around one Stockfish Web Worker.
 *
 * Only one search runs at a time. Starting a new search while one is running sends
 * `stop`, ignores output until the old search's `bestmove`, then starts the new one.
 */
export class Engine {
  readonly flavor: EngineFlavor;
  name = 'Stockfish';

  private worker: Worker | null = null;
  private waiters: { match: (line: string) => boolean; resolve: () => void }[] = [];
  private current: (SearchRequest & { sideToMove: Color }) | null = null;
  private next: SearchRequest | null = null;
  private searching = false;
  private stopping = false;
  private pendingOptions: string[] = [];
  private appliedOptions: Partial<EngineOptions> = {};

  constructor(flavor: EngineFlavor) {
    this.flavor = flavor;
  }

  async init(onProgress: (fraction: number) => void = () => {}): Promise<void> {
    const base = `/engine/${this.flavor}`;
    await prefetchWithProgress(`${base}.wasm`, onProgress);

    const worker = new Worker(`${base}.js`);
    this.worker = worker;
    worker.onmessage = (e: MessageEvent) => {
      if (typeof e.data === 'string') this.onLine(e.data);
    };

    const failed = new Promise<never>((_, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'Engine failed to start'));
    });

    this.send('uci');
    await Promise.race([this.waitFor((l) => l === 'uciok'), failed]);
    this.send('isready');
    await Promise.race([this.waitFor((l) => l === 'readyok'), failed]);
  }

  /** Options are applied while the engine is idle (before the next search starts). */
  setOptions(options: EngineOptions): void {
    const effectiveThreads = needsIsolation(this.flavor) ? options.threads : 1;
    const wanted: [keyof EngineOptions, string, number][] = [
      ['threads', 'Threads', effectiveThreads],
      ['hashMb', 'Hash', options.hashMb],
      ['multiPv', 'MultiPV', options.multiPv],
    ];
    for (const [key, uciName, value] of wanted) {
      if (this.appliedOptions[key] === value) continue;
      this.appliedOptions[key] = value;
      this.pendingOptions.push(`setoption name ${uciName} value ${value}`);
    }
    if (!this.searching) this.flushOptions();
  }

  /** Start analysing a position, replacing whatever was running. */
  analyze(request: SearchRequest): void {
    this.next = request;
    if (this.searching) this.requestStop();
    else this.startNext();
  }

  stop(): void {
    this.next = null;
    if (this.searching) this.requestStop();
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.searching = false;
    this.current = null;
    this.next = null;
  }

  private requestStop(): void {
    if (this.stopping) return;
    this.stopping = true;
    this.send('stop');
  }

  private flushOptions(): void {
    for (const cmd of this.pendingOptions) this.send(cmd);
    this.pendingOptions = [];
  }

  private startNext(): void {
    const req = this.next;
    this.next = null;
    if (!req) return;
    this.flushOptions();
    const sideToMove = (req.fen.split(' ')[1] === 'b' ? 'b' : 'w') as Color;
    this.current = { ...req, sideToMove };
    this.searching = true;
    this.stopping = false;
    this.send(
      req.history && req.history.moves.length > 0
        ? `position fen ${req.history.startFen} moves ${req.history.moves.join(' ')}`
        : `position fen ${req.fen}`,
    );
    let go = `go depth ${req.depth}`;
    if (req.movetime) go += ` movetime ${req.movetime}`;
    if (req.searchmoves?.length) go += ` searchmoves ${req.searchmoves.join(' ')}`;
    this.send(go);
  }

  private onLine(line: string): void {
    if (line.startsWith('id name ')) this.name = line.slice('id name '.length);

    for (const w of [...this.waiters]) {
      if (w.match(line)) {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        w.resolve();
      }
    }

    const best = parseBestMove(line);
    if (best) {
      const finished = this.current;
      const wasStopped = this.stopping;
      this.searching = false;
      this.stopping = false;
      this.current = null;
      if (finished && !wasStopped) finished.onDone?.(best.move);
      this.flushOptions();
      this.startNext();
      return;
    }

    if (this.stopping || !this.current) return;
    const info = parseInfoLine(line);
    if (info && info.score && info.pv.length > 0) this.current.onInfo(info, this.current.sideToMove);
  }

  private waitFor(match: (line: string) => boolean): Promise<void> {
    return new Promise((resolve) => this.waiters.push({ match, resolve }));
  }

  private send(cmd: string): void {
    this.worker?.postMessage(cmd);
  }
}
